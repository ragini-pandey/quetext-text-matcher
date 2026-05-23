# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `/version` endpoint returning the current API version
- Named error code constants in `src/errors.ts`
- `.nvmrc` to pin the Node.js version to 20
- `CONTRIBUTING.md` with development guidelines

### Changed
- Server now uses named `ERROR_CODES` constants instead of inline strings

## [1.0.0] - 2026-05-23

### Added
- Initial release
- `TextMatcher` class with tiered exact-similarity (Levenshtein / shingle Jaccard) and token-overlap strategies
- Express HTTP API with `/health` and `/compare` endpoints
- Strict CORS, per-IP rate limiting, Helmet security headers
- Request-ID propagation via `X-Request-Id`
- Structured JSON logging (silent in tests)
- Graceful shutdown on `SIGTERM` / `SIGINT`
- Full unit and integration test suite
