export interface RateLimitConfig {
  windowMs: number;
  max: number;
}

export interface Config {
  port: number;
  nodeEnv: 'development' | 'production' | 'test';
  corsOrigins: readonly string[];
  rateLimit: RateLimitConfig;
  jsonLimit: string;
  maxInputLength: number;
  shortExactThreshold: number;
  shingleSize: number;
  trustProxy: boolean | number;
}

const parseInteger = (raw: string | undefined, fallback: number, name: string): number => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
    throw new Error(`Invalid integer for ${name}: ${raw}`);
  }
  return n;
};

const parseTrustProxy = (raw: string | undefined): boolean | number => {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  const n = Number(raw);
  if (Number.isFinite(n) && Number.isInteger(n) && n >= 0) return n;
  throw new Error(`Invalid TRUST_PROXY: ${raw}`);
};

const parseOrigins = (raw: string | undefined): readonly string[] => {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
};

const parseNodeEnv = (raw: string | undefined): Config['nodeEnv'] => {
  if (raw === 'production' || raw === 'test') return raw;
  return 'development';
};

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  return {
    port: parseInteger(env.PORT, 5010, 'PORT'),
    nodeEnv: parseNodeEnv(env.NODE_ENV),
    corsOrigins: parseOrigins(env.CORS_ORIGIN),
    rateLimit: {
      windowMs: parseInteger(env.RATE_LIMIT_WINDOW_MS, 60_000, 'RATE_LIMIT_WINDOW_MS'),
      max: parseInteger(env.RATE_LIMIT_MAX, 60, 'RATE_LIMIT_MAX'),
    },
    jsonLimit: '1mb',
    maxInputLength: parseInteger(env.MAX_INPUT_LENGTH, 200_000, 'MAX_INPUT_LENGTH'),
    shortExactThreshold: parseInteger(env.SHORT_EXACT_THRESHOLD, 1000, 'SHORT_EXACT_THRESHOLD'),
    shingleSize: parseInteger(env.SHINGLE_SIZE, 5, 'SHINGLE_SIZE'),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
  };
};
