# Contributing

Thank you for your interest in contributing to quetext-text-matcher!

## Development setup

```bash
git clone <repo-url>
cd quetext-text-matcher
npm install
cp .env.example .env
```

## Running locally

```bash
npm run dev        # starts on http://localhost:5010
```

## Running tests

```bash
npm test           # all tests
npm run test:ci    # with coverage (CI mode)
npm run typecheck  # type-check without emitting
npm run lint       # ESLint
```

## Making changes

1. Create a branch from `main`.
2. Make your changes with appropriate test coverage.
3. Ensure `npm run typecheck`, `npm run lint`, and `npm test` all pass.
4. Submit a pull request with a clear description.

## Commit style

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` for new features
- `fix:` for bug fixes
- `docs:` for documentation changes
- `test:` for adding or updating tests
- `chore:` for tooling or dependency updates
- `refactor:` for code restructuring without behaviour change

## Code style

- TypeScript strict mode is enforced (see `tsconfig.json`).
- ESLint and Prettier are configured; run `npm run format` to auto-format.
- No `any` types unless absolutely unavoidable and explicitly justified.
