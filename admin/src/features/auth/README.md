# Auth — simple map

Login flow ek seedhi line mein:

```
UI (pages) → session (actions) → auth.api / http → backend
                ↓
         accessToken (memory)
                ↓
           auth.store (React state)
                ↓
        ProtectedRoute / GuestRoute
```

## Kaun si file kya karti hai

| File | Role (ek line) |
|---|---|
| `pages/auth/*` | Screen / form UI (Login, Forgot, Reset, Verify) |
| `layouts/AuthLayout.jsx` | Unlogged screens ka wrapper (brand + card) |
| `features/auth/api/auth.api.js` | Sirf HTTP endpoints (`/auth/login`, `/me`, …) |
| `lib/auth/session.js` | Login / logout / bootstrap — business flow |
| `lib/auth/accessToken.js` | Access token sirf memory mein (localStorage nahi) |
| `store/auth.store.js` | App-wide user + permissions + status |
| `lib/permissions/ProtectedRoute.jsx` | Logged-in route guard |
| `lib/permissions/can.js` | UI hide/show permission check |
| `lib/api/http.js` | Shared fetch + Bearer + refresh retry; refresh 401 = session khatam |
| `lib/auth/sessionEvents.js` | http.js se store ko "session expired" batata hai (cycle se bachne ke liye) |
| `pages/auth/SessionExpiredPage.jsx` | "Your session has ended" screen; sign in ke baad wapas usi page par |
| `lib/permissions/returnPath.js` | Sign-in ke baad safe return path (sirf in-app paths) |
| `components/SessionsPanel.jsx` | Active sessions + sign-in history (Profile aur User detail) |

## Kab kaun si file kholo

- Button / form change → `pages/auth/...`
- Naya auth API endpoint → `features/auth/api/auth.api.js`
- Login ke baad kya hona chahiye → `lib/auth/session.js`
- “User logged in hai ya nahi?” → `store/auth.store.js`
- Token kaise attach hota hai → `lib/auth/accessToken.js` + `lib/api/http.js`
- Route block → `lib/permissions/ProtectedRoute.jsx`

## Session khatam hone par

`http.js` ko refresh par 401 mile → `notifySessionExpired()` → store `status = expired` (user/permissions saaf) → `ProtectedRoute` `/session-expired` par bhejta hai (`state.from` = current page). 429/500/network error ko session end nahi maante.

## Rule

- **Pages** API directly mat call karo — hamesha `session.js` use karo.
- **session.js** hamesha `authApi` call karta hai (inline `http.js` nahi).
- **Token** kabhi `localStorage` mein mat rakho — sirf `accessToken.js`.
- **Store** sirf state hold karta hai; network calls `session` / `auth.api` mein rehti hain.

## Local backend

```bash
cd backend
npm install
npm run dev:memory   # no Mongo install needed
# or: start mongod, then npm run seed && npm run dev
```

Admin `.env`: `VITE_API_BASE_URL=http://localhost:5000/api/v1`  
Seed login: `admin@estate.local` / `Admin@12345`
