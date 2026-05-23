# Quetext Text Matcher

Text similarity module + Express HTTP API, written in TypeScript.

Compares two strings and returns a similarity score with per-strategy breakdown,
matched tokens, and processing time.

## Quick start

```bash
npm install
cp .env.example .env       # optional, defaults are fine for local
npm run dev                # starts on http://localhost:5010
npm test                   # run all tests
```

Or build and run the compiled output:

```bash
npm run build
npm start
```

## API

### `GET /health`

```bash
curl -i http://localhost:5010/health
# { "status": "ok" }
```

### `POST /compare`

```bash
curl -X POST http://localhost:5010/compare \
  -H 'Content-Type: application/json' \
  -d '{
    "source": "The quick brown fox jumps over the lazy dog",
    "candidate": "The quick brown fox leaps over the lazy dog"
  }'
```

Response:

```json
{
  "score": 0.91,
  "strategies": {
    "exact": 0.93,
    "tokenOverlap": 0.88
  },
  "matchedTokens": ["quick", "brown", "fox", "over", "lazy", "dog"],
  "processingMs": 0.42
}
```

- `score` - average of `strategies.exact` and `strategies.tokenOverlap`, in `[0, 1]`.
- `strategies.exact` - character-level similarity on normalized text.
- `strategies.tokenOverlap` - Jaccard similarity over stop-word-filtered token sets.
- `matchedTokens` - deduplicated tokens present in both inputs (stop words excluded).
- `processingMs` - wall-clock time for the comparison.

Error responses:

| Status | Body                                                       | Cause                                  |
| ------ | ---------------------------------------------------------- | -------------------------------------- |
| 400    | `{ error: "invalid_request", ... }`                        | Missing or non-string `source`/`candidate` |
| 400    | `{ error: "input_too_long", ... }`                         | A field exceeds `MAX_INPUT_LENGTH`     |
| 400    | `{ error: "invalid_json", ... }`                           | Malformed JSON body                    |
| 403    | `{ error: "cors_rejected", ... }`                          | Origin not in `CORS_ORIGIN` allowlist  |
| 404    | `{ error: "not_found", ... }`                              | Unknown route                          |
| 413    | `{ error: "payload_too_large", ... }`                      | Body exceeds JSON size limit (1 MB)    |
| 429    | `{ error: "rate_limited", ... }`                           | Per-IP rate limit exceeded             |
| 500    | `{ error: "internal_server_error", ... }`                  | Unexpected error (details in logs)     |

Every response (including errors) includes an `X-Request-Id` header.

## Environment variables

| Variable                 | Default  | Description                                                                     |
| ------------------------ | -------- | ------------------------------------------------------------------------------- |
| `PORT`                   | `5010`   | HTTP port                                                                       |
| `NODE_ENV`               | `development` | `development` / `production` / `test`                                      |
| `CORS_ORIGIN`            | *(empty)* | Comma-separated allowlist of browser origins. **Empty = no cross-origin browser requests allowed.** Non-browser callers (no `Origin` header) are always allowed. |
| `RATE_LIMIT_WINDOW_MS`   | `60000`  | Rate limit window                                                               |
| `RATE_LIMIT_MAX`         | `60`     | Max requests per window per IP (excluding `/health`)                            |
| `MAX_INPUT_LENGTH`       | `200000` | Maximum characters per `source`/`candidate` field                               |
| `SHORT_EXACT_THRESHOLD`  | `1000`   | Use Levenshtein for inputs at or below this length; shingle Jaccard above       |
| `SHINGLE_SIZE`           | `5`      | Character n-gram size for the long-input exact strategy                         |
| `TRUST_PROXY`            | `false`  | `true`, `false`, or a number of proxy hops. Required behind a load balancer.    |

## Running tests

```bash
npm test            # all tests
npm run test:ci     # with coverage (CI mode)
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
```

Tests cover the `TextMatcher` class (unit) and the Express server (integration with
supertest), including security headers, strict CORS, rate limiting, request-ID
propagation, malformed-body handling, oversized-body rejection, and the tiered
exact-similarity strategy at the boundary.

## Architecture

```
src/
  types.ts                  MatchResult / MatchStrategies / options
  config.ts                 env parsing + validation
  logger.ts                 structured JSON logger (silent in tests)
  TextMatcher.ts            scoring logic
  middleware/requestId.ts   X-Request-Id propagation / generation
  server.ts                 createApp(config) - Express factory
  index.ts                  entrypoint: loads config, listens, graceful shutdown
```

`TextMatcher.compare(source, candidate)`:

1. Type-check inputs; return zeroed result on non-strings or empty/whitespace inputs.
2. Normalize both strings: lowercase, strip non-letter/non-digit characters, collapse whitespace.
3. If normalized strings are equal, short-circuit to `score: 1.0`.
4. Compute `strategies.exact` - Levenshtein ratio for short inputs, char n-gram (shingle)
   Jaccard for longer inputs. See **Tradeoffs** below.
5. Compute `strategies.tokenOverlap` - Jaccard similarity over stop-word-filtered token sets.
6. `score = (exact + tokenOverlap) / 2`. Return with deduplicated `matchedTokens`.

Express middleware order: `requestId` → `helmet` → `cors` → `rate limit` → `express.json`
→ routes → 404 → error handler.

## Assumptions

- The spec's `MatchResult` shape is canonical and is **not** extended. The chosen
  exact-similarity algorithm (Levenshtein vs. shingle) is logged server-side rather
  than surfaced in the response.
- "Character-level similarity after normalization" is interpreted as a tiered
  strategy: Levenshtein ratio for short inputs, character n-gram (shingle) Jaccard
  for longer inputs. Both operate on normalized characters.
- `exact` and `tokenOverlap` are weighted equally (spec: weights need not be
  configurable).
- The stop-word list is hardcoded and a superset of the spec's examples
  (`the, a, an, is, are, was, were, of, in, on, at, to, for, and, or, but, it,
  this, that`). It is configurable via constructor options but not via the API.
- The spec's example shows `module.exports = TextMatcher`. We preserve that by
  combining `export default` with a CommonJS shim, so both
  `const TextMatcher = require('./TextMatcher')` and
  `import TextMatcher from './TextMatcher'` work.
- Empty-string handling overrides the "identical → 1.0" rule:
  empty/empty returns `score: 0.0`.
- Single-instance deployment is assumed (in-memory rate limiter).
- HTTPS is terminated upstream. Helmet sets HSTS, but it only takes effect over
  HTTPS.
- Non-browser callers (no `Origin` header - curl, server-to-server) are allowed
  through CORS. Only browser cross-origin requests are gated by `CORS_ORIGIN`.
- Inputs are expected to be human-language text. The stop-word list is
  English-only.

## Tradeoffs

- **No worker threads.** The tiered algorithm keeps single-request CPU in the
  low-millisecond range under the configured input caps. Worker threads would
  add serialization, lifecycle, and backpressure complexity for no latency win
  at this scale. *Revisit if p99 CPU per request exceeds ~20ms or the workload
  shifts to corpus-style N-vs-many comparisons.*

- **Tiered exact strategy** (Levenshtein ≤ `SHORT_EXACT_THRESHOLD`, shingle
  Jaccard above) instead of pure Levenshtein. Pure Levenshtein is O(n·m) and
  becomes unusable past ~1k chars (multi-second event-loop blocks on multi-kb
  inputs). Shingle Jaccard is O(n) and stays character-level. *Cost: two
  algorithms to maintain and a small score discontinuity at the threshold,
  covered by boundary tests.*

- **In-memory `express-rate-limit`** rather than a Redis-backed store. Zero
  infra, fast, predictable for single-instance deploys. *For multi-instance
  setups, swap in a shared store (Redis / Memcached).*

- **Strict CORS by default** - empty allowlist denies all cross-origin browser
  requests. Safer default at the cost of an explicit configuration step in
  production. *Set `CORS_ORIGIN` before serving browser traffic.*

- **CommonJS output** for spec interop (`module.exports = TextMatcher`) and
  simpler `ts-jest` defaults, at the cost of not being ESM-native.

- **Hand-rolled Levenshtein and shingle Jaccard**, zero scoring dependencies.
  Auditable, no supply-chain surface for the scoring logic, at the cost of
  in-repo maintenance vs. a vetted library.

- **Hardcoded English stop-word list.** Keeps the codebase obvious and
  dependency-free; not localized.

- **JSON body limit 1 MB, per-field cap 200 000 chars.** Covers realistic
  document sizes while bounding memory and CPU. *Raise + re-benchmark if the
  domain requires multi-MB inputs.*

- **GitHub Actions pinned by tag (`@v4`), not by SHA.** Readable and
  conventional. *Switch to SHA-pinning in stricter supply-chain environments.*

- **No deploy workflow.** Out of scope for this assignment.

## Production hardening checklist

**Included:**

- `helmet` security headers, `x-powered-by` disabled
- Strict CORS (deny-by-default), configurable allowlist
- Per-IP rate limiting with standard `RateLimit-*` headers (`/health` excluded)
- JSON body limit + per-field length cap
- Type-guarded request bodies; never trust client types
- Request-ID propagation / generation (`X-Request-Id`)
- Centralized error handler - never leaks stack traces or internal messages
- Structured JSON logging
- Graceful shutdown on `SIGTERM` / `SIGINT`
- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)
- CI: lint + typecheck + build + test on Node 20 & 22; dependency review on PRs

**Deferred (out of scope for this assignment):**

- Redis-backed rate limiting for multi-instance deploys
- Authentication / API keys
- HTTPS termination (assumed upstream)
- Dockerfile / deploy workflow
- CodeQL / SHA-pinned actions
- Worker pool for CPU-heavy comparisons (only needed if input domain grows)
