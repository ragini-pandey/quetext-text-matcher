import request from 'supertest';
import type { Express } from 'express';
import { createApp } from './server';
import type { Config } from './config';

const baseConfig = (overrides: Partial<Config> = {}): Config => ({
  port: 0,
  nodeEnv: 'test',
  corsOrigins: [],
  rateLimit: { windowMs: 60_000, max: 1000 },
  jsonLimit: '1mb',
  maxInputLength: 200_000,
  shortExactThreshold: 1000,
  shingleSize: 5,
  trustProxy: false,
  ...overrides,
});

describe('Express server', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp(baseConfig());
  });

  describe('GET /health', () => {
    it('returns 200 with { status: "ok" }', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body).toEqual({ status: 'ok' });
    });
  });

  describe('GET /version', () => {
    it('returns 200 with a version field', async () => {
      const res = await request(app).get('/version');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body).toEqual(expect.objectContaining({ version: expect.any(String) }));
    });
  });

  describe('POST /compare', () => {
    it('returns 200 and the full MatchResult shape', async () => {
      const res = await request(app)
        .post('/compare')
        .send({ source: 'hello world', candidate: 'hello there' });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body).toEqual(
        expect.objectContaining({
          score: expect.any(Number),
          strategies: expect.objectContaining({
            exact: expect.any(Number),
            tokenOverlap: expect.any(Number),
          }),
          matchedTokens: expect.any(Array),
          processingMs: expect.any(Number),
        }),
      );
    });

    it('returns 400 when source is missing', async () => {
      const res = await request(app).post('/compare').send({ candidate: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('invalid_request');
      expect(res.body.requestId).toEqual(expect.any(String));
    });

    it('returns 400 when candidate is missing', async () => {
      const res = await request(app).post('/compare').send({ source: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('invalid_request');
    });

    it('returns 400 when fields are non-string', async () => {
      const res = await request(app)
        .post('/compare')
        .send({ source: 1, candidate: ['x'] });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('invalid_request');
    });

    it('returns 400 for malformed JSON (does not crash)', async () => {
      const res = await request(app)
        .post('/compare')
        .set('Content-Type', 'application/json')
        .send('not-json-{{{');
      expect(res.status).toBe(400);
      // Server still responsive afterwards.
      const ok = await request(app).get('/health');
      expect(ok.status).toBe(200);
    });

    it('returns 400 when a field exceeds maxInputLength', async () => {
      const tightApp = createApp(baseConfig({ maxInputLength: 10 }));
      const res = await request(tightApp)
        .post('/compare')
        .send({ source: 'a'.repeat(20), candidate: 'b' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('input_too_long');
    });

    it('returns 413 when payload exceeds json limit', async () => {
      const tightApp = createApp(baseConfig({ jsonLimit: '1kb' }));
      const big = 'x'.repeat(5000);
      const res = await request(tightApp)
        .post('/compare')
        .send({ source: big, candidate: 'y' });
      expect(res.status).toBe(413);
      expect(res.body.error).toBe('payload_too_large');
    });
  });

  describe('unknown routes', () => {
    it('returns 404 JSON', async () => {
      const res = await request(app).get('/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('not_found');
    });
  });

  describe('security headers', () => {
    it('sets helmet headers and removes x-powered-by', async () => {
      const res = await request(app).get('/health');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('CORS (strict by default)', () => {
    it('rejects preflight from a disallowed origin', async () => {
      const res = await request(app)
        .options('/compare')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('allows preflight from an allowlisted origin', async () => {
      const allowed = createApp(baseConfig({ corsOrigins: ['https://good.example'] }));
      const res = await request(allowed)
        .options('/compare')
        .set('Origin', 'https://good.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(res.headers['access-control-allow-origin']).toBe('https://good.example');
    });

    it('allows requests with no Origin header (server-to-server / curl)', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
    });
  });

  describe('rate limiting', () => {
    it('returns 429 after exceeding the limit', async () => {
      const limited = createApp(baseConfig({ rateLimit: { windowMs: 60_000, max: 2 } }));
      const r1 = await request(limited).post('/compare').send({ source: 'a', candidate: 'b' });
      const r2 = await request(limited).post('/compare').send({ source: 'a', candidate: 'b' });
      const r3 = await request(limited).post('/compare').send({ source: 'a', candidate: 'b' });
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
      expect(r3.body.error).toBe('rate_limited');
      expect(r3.headers['ratelimit-limit']).toBeDefined();
    });

    it('does not rate-limit /health', async () => {
      const limited = createApp(baseConfig({ rateLimit: { windowMs: 60_000, max: 1 } }));
      await request(limited).post('/compare').send({ source: 'a', candidate: 'b' });
      await request(limited).post('/compare').send({ source: 'a', candidate: 'b' });
      const health = await request(limited).get('/health');
      expect(health.status).toBe(200);
    });
  });

  describe('request id', () => {
    it('echoes back a valid incoming X-Request-Id', async () => {
      const res = await request(app).get('/health').set('X-Request-Id', 'abc-123');
      expect(res.headers['x-request-id']).toBe('abc-123');
    });

    it('generates a UUID when the incoming X-Request-Id is unsafe', async () => {
      const res = await request(app).get('/health').set('X-Request-Id', 'has spaces & symbols!');
      expect(res.headers['x-request-id']).toEqual(expect.any(String));
      expect(res.headers['x-request-id']).not.toBe('has spaces & symbols!');
    });

    it('includes requestId in error responses', async () => {
      const res = await request(app).post('/compare').send({});
      expect(res.body.requestId).toEqual(expect.any(String));
      expect(res.headers['x-request-id']).toBe(res.body.requestId);
    });
  });
});
