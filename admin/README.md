# Estate CRM admin

The staff web app: React 19, Vite, React Query, Zustand, React Bootstrap. It talks to the backend API and to Socket.IO for live updates.

## Run

```bash
npm install
cp .env.sample .env     # VITE_API_BASE_URL=http://localhost:5000/api/v1
npm run dev             # http://localhost:5173
```

| Script | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production bundle in `dist/` |
| `npm run preview` | Serve the built bundle locally |
| `npm run lint` | ESLint (React hooks rules included) |
| `npm test` | Vitest + Testing Library |

`VITE_API_BASE_URL` is read at **build time**; it is public, so never put secrets in it. See [../docs/ENVIRONMENT.md](../docs/ENVIRONMENT.md).

## Layout

```
src/
  App.jsx, main.jsx         router and providers
  pages/                    one folder per screen (leads, inbox, bookings, reports, settings, ...)
  features/<name>/          api (HTTP calls), hooks (React Query), components for that feature
  components/               shared UI (ui kit, forms, navigation, layout)
  lib/api/http.js           authenticated fetch: Bearer token in memory, one refresh-and-retry on 401
  lib/query/                React Query client defaults (30 s stale time, no refetch on focus)
  lib/realtime/             Socket.IO client; invalidates queries when the server signals a change
  store/                    auth and UI state
  theme/                    design tokens and themes
```

## Behaviour worth knowing

- The access token lives in memory only; the refresh token is an httpOnly cookie handled by the API. A reload signs in again through `/auth/refresh`.
- What a person sees follows their permissions and data scope; the same rules are enforced by the API, so hiding a button is never the only protection.
- In development React StrictMode runs effects twice, so the Network tab shows duplicate requests; the production build does not.

## Deploy

`npm run build`, publish `dist/` behind HTTPS, and make unknown paths fall back to `index.html`. Full steps: [../docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md). The main bundle is about 1.35 MB (351 kB gzip); route-level code splitting is a known optimisation not yet done.
