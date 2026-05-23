import express, {
  type Express,
  type Request,
  type Response,
  type NextFunction,
  type ErrorRequestHandler,
} from 'express';
import helmet from 'helmet';
import cors, { type CorsOptions } from 'cors';
import rateLimit from 'express-rate-limit';

import type { Config } from './config';
import { TextMatcher } from './TextMatcher';
import { requestId } from './middleware/requestId';
import { logger } from './logger';
import { ERROR_CODES } from './errors';

interface CompareBody {
  source?: unknown;
  candidate?: unknown;
}

const isString = (v: unknown): v is string => typeof v === 'string';

class CorsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorsError';
  }
}

const buildCorsOptions = (allowed: readonly string[]): CorsOptions => ({
  origin: (origin, callback) => {
    // No Origin header → server-to-server / curl. Allow.
    if (!origin) {
      callback(null, true);
      return;
    }
    if (allowed.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new CorsError('cors_rejected'));
  },
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset'],
  maxAge: 86400,
  credentials: false,
});

export const createApp = (config: Config): Express => {
  const app = express();
  const matcher = new TextMatcher({
    shortExactThreshold: config.shortExactThreshold,
    shingleSize: config.shingleSize,
  });

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestId);
  app.use(helmet());
  app.use(cors(buildCorsOptions(config.corsOrigins)));

  const limiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    handler: (req, res) => {
      res.status(429).json({ error: ERROR_CODES.RATE_LIMITED, requestId: req.id });
    },
  });
  app.use(limiter);

  app.use(express.json({ limit: config.jsonLimit, strict: true }));

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/version', (_req: Request, res: Response) => {
    res.status(200).json({ version: '1.0.0' });
  });

  app.post('/compare', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as CompareBody;

    if (!isString(body.source) || !isString(body.candidate)) {
      res.status(400).json({
        error: ERROR_CODES.INVALID_REQUEST,
        message: 'Both "source" and "candidate" must be strings.',
        requestId: req.id,
      });
      return;
    }

    if (body.source.length > config.maxInputLength || body.candidate.length > config.maxInputLength) {
      res.status(400).json({
        error: ERROR_CODES.INPUT_TOO_LONG,
        message: `Each field must be at most ${config.maxInputLength} characters.`,
        requestId: req.id,
      });
      return;
    }

    const result = matcher.compare(body.source, body.candidate);
    res.status(200).json(result);
  });

  // 404 for unknown routes.
  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: ERROR_CODES.NOT_FOUND, requestId: req.id });
  });

  // Centralized error handler. Never leaks internals.
  const errorHandler: ErrorRequestHandler = (err, req, res, _next: NextFunction) => {
    if (res.headersSent) {
      return;
    }

    if (err instanceof CorsError) {
      res.status(403).json({ error: ERROR_CODES.CORS_REJECTED, requestId: req.id });
      return;
    }

    // body-parser errors expose .type and .status.
    const e = err as { type?: string; status?: number; statusCode?: number; message?: string };
    if (e.type === 'entity.too.large') {
      res.status(413).json({ error: ERROR_CODES.PAYLOAD_TOO_LARGE, requestId: req.id });
      return;
    }
    if (e.type === 'entity.parse.failed' || e.status === 400 || e.statusCode === 400) {
      res.status(400).json({ error: ERROR_CODES.INVALID_JSON, requestId: req.id });
      return;
    }

    logger.error('unhandled_error', {
      requestId: req.id,
      err: e.message ?? String(err),
    });
    res.status(500).json({ error: ERROR_CODES.INTERNAL_SERVER_ERROR, requestId: req.id });
  };
  app.use(errorHandler);

  return app;
};
