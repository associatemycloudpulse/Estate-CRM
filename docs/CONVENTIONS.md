# Estate CRM — Coding conventions

Short rules the whole team (and Claude) follows. Folder layout is in [LATEST_FIX_TREE.md](LATEST_FIX_TREE.md).

## Stack
- Plain JavaScript / JSX everywhere (admin, backend, later web). **No TypeScript.**
- Admin: React + Vite, React Router, TanStack Query, Zustand, Bootstrap components.
- Backend: Express (ES modules), MongoDB + Mongoose, Zod, Socket.IO.

## Styling (admin)
- **No Tailwind-style utility classes** (`flex-grow-1`, `flex-shrink-0`, …) and **no inline `style={{…}}` for layout.**
- Component styles live in a CSS file **next to the component** (`Foo.jsx` + `Foo.css`), classes prefixed `crm-`.
- Only tiny shared helpers go in `admin/src/styles/index.css` (`crm-grow`, `crm-min-0`, `crm-prewrap`).
- Data-driven values (a stage colour, a bar width) are passed from JSX as CSS custom properties, e.g.
  `style={{ '--crm-bar-size': '40%' }}`, and read in the CSS file with `var(--crm-bar-size)`.
- Bootstrap components and simple spacing helpers (`d-flex`, `gap-2`, `vstack`) are fine.

## Comments
- Explain **why**, not what: business rules, concurrency guards, security decisions, non-obvious workarounds.
- Every service function with a rule worth knowing gets a short doc comment (e.g. "a lead becomes Won only when its booking is confirmed").
- Every route line has a one-line comment saying what the endpoint does.

## Backend module shape
`modules/<name>/` holds `*.model.js`, `*.service.js`, `*.controller.js`, `*.routes.js`, `*.validator.js` and optional `jobs/`.
Routes only mount in `routes/index.js`. Tests live in `backend/tests/` (one file per module group).

## Quality gate for every part
Backend tests, admin tests, admin lint and `npm run build` must all pass before a part is reported done.
