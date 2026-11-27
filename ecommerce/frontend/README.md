# Aurelo Storefront

Next.js 16 App Router, React 19, TypeScript, and Tailwind 4 storefront for Aurelo.

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Run the development server:
   ```bash
   npm run dev
   ```

## Quality Gates

Run all quality checks before committing:

- Unit tests: `npm test`
- Type check: `npm run typecheck`
- Lint: `npm run lint`
- Format check: `npm run format:check`
- Production build: `npm run build`

Mock vs real API: see ../plan/02-ARCHITECTURE.md §4.1.

## Checking a backend against the contract

```bash
npm run contract:check                                              # the built-in mock
CONTRACT_BASE_URL=https://api.example.com/v1 npm run contract:check  # a real backend (creates a test user and an order)
CONTRACT_READONLY=1 CONTRACT_BASE_URL=https://api.example.com/v1 npm run contract:check  # read-only
```

When it is green, set `API_BASE_URL` in `.env.local` to the same base URL and restart.

## Admin panel

The back-office admin panel is at `/admin`.

### Mock staff logins

- **Admin**: `admin@aurelo.test` / `admin-pass-123` (full read-write access)
- **Viewer**: `viewer@aurelo.test` / `viewer-pass-123` (view-only access)

### Checking the admin API contract

```bash
npm run contract:check:admin                                                          # the built-in mock
CONTRACT_BASE_URL=https://api.example.com/v1 npm run contract:check:admin              # a real backend
CONTRACT_READONLY=1 CONTRACT_BASE_URL=https://api.example.com/v1 npm run contract:check:admin # read-only
```
