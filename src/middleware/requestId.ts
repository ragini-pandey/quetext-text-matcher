import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id: string;
    }
  }
}

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const requestId = (req: Request, res: Response, next: NextFunction): void => {
  const incoming = req.header('X-Request-Id');
  const id = incoming && SAFE_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
};
