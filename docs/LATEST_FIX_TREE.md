# Estate CRM — Latest Fix Tree

Recommended folder structure for **admin** + **backend** only.  
**`web/` is deferred** — keep as empty placeholder; build later.  
Main entry file names stay unchanged (`server.js`, `app.js`, `main.jsx`, `App.jsx`, `package.json`, etc.).

---

## Scope

| App | Status |
|-----|--------|
| `admin/` | Active — restructure now |
| `backend/` | Active — restructure now |
| `web/` | Deferred — empty placeholder only |
| `docs/` | Keep as documentation |

---

## Principles

- Organize by **business module**, not only by technical layer.
- Keep top-level package names: `admin`, `backend`.
- Normalize folder names to **kebab-case** (`follow-ups`, `audit-logs`, `site-visits`).
- Split `insights` into `dashboard`, `reports`, `audit-logs`.
- Do **not** rename main entry files.

---

## Recommended folder structure

```text
Estate CRM/
├── admin/                          # Staff CRM (React + Vite)
│   ├── public/
│   │   ├── icons/
│   │   └── images/
│   ├── src/
│   │   ├── main.jsx                # KEEP name
│   │   ├── App.jsx                 # KEEP name
│   │   ├── app/
│   │   │   ├── providers.jsx
│   │   │   └── router.jsx
│   │   ├── layouts/
│   │   ├── components/             # shared only
│   │   │   ├── ui/
│   │   │   ├── navigation/
│   │   │   ├── forms/
│   │   │   └── charts/
│   │   ├── features/               # one folder per domain module
│   │   │   ├── auth/
│   │   │   ├── users/
│   │   │   ├── roles/
│   │   │   ├── teams/
│   │   │   ├── settings/
│   │   │   ├── companies/
│   │   │   ├── leads/
│   │   │   ├── follow-ups/         # rename from followups
│   │   │   ├── notifications/
│   │   │   ├── dashboard/          # split out of insights
│   │   │   ├── reports/            # split out of insights
│   │   │   ├── audit-logs/         # split out of insights
│   │   │   ├── projects/           # Phase 2
│   │   │   ├── properties/         # Phase 2
│   │   │   ├── site-visits/        # Phase 2
│   │   │   ├── bookings/           # Phase 2
│   │   │   ├── payments/           # Phase 2
│   │   │   ├── communications/     # Phase 3
│   │   │   └── website/            # CRM-side template/content admin
│   │   │       # each feature uses:
│   │   │       ├── api/
│   │   │       ├── components/
│   │   │       ├── hooks/
│   │   │       └── constants/      # optional
│   │   ├── pages/                  # route screens only; mirror features names
│   │   │   ├── auth/
│   │   │   ├── dashboard/
│   │   │   ├── leads/
│   │   │   ├── follow-ups/
│   │   │   ├── users/
│   │   │   ├── teams/
│   │   │   ├── roles/
│   │   │   ├── settings/
│   │   │   ├── notifications/
│   │   │   ├── reports/
│   │   │   ├── audit-logs/
│   │   │   ├── companies/
│   │   │   ├── projects/
│   │   │   ├── properties/
│   │   │   ├── site-visits/
│   │   │   ├── bookings/
│   │   │   ├── payments/
│   │   │   ├── communications/
│   │   │   ├── website/
│   │   │   ├── errors/
│   │   │   └── _shared/
│   │   ├── lib/                    # shared infra only
│   │   │   ├── api/
│   │   │   ├── auth/
│   │   │   ├── permissions/
│   │   │   ├── query/
│   │   │   ├── realtime/
│   │   │   └── utils/
│   │   ├── hooks/
│   │   ├── constants/
│   │   ├── store/
│   │   ├── styles/
│   │   ├── theme/
│   │   └── test/
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
├── backend/                        # Express API
│   ├── src/
│   │   ├── server.js               # KEEP name
│   │   ├── app.js                  # KEEP name
│   │   ├── config/
│   │   ├── db/
│   │   ├── middlewares/            # shared middleware only
│   │   ├── utils/
│   │   ├── helpers/                # shared helpers only
│   │   ├── constants/
│   │   ├── realtime/
│   │   ├── jobs/                   # shared job bootstrap
│   │   ├── scripts/
│   │   ├── routes/
│   │   │   └── index.js            # KEEP name — mounts modules only
│   │   └── modules/                # domain homes
│   │       ├── auth/
│   │       ├── users/
│   │       ├── roles/
│   │       ├── teams/
│   │       ├── settings/
│   │       ├── companies/
│   │       ├── leads/
│   │       ├── follow-ups/
│   │       ├── notifications/
│   │       ├── dashboard/
│   │       ├── reports/
│   │       ├── audit-logs/
│   │       ├── projects/
│   │       ├── properties/
│   │       ├── site-visits/
│   │       ├── bookings/
│   │       ├── payments/
│   │       ├── communications/
│   │       ├── integrations/
│   │       ├── public/
│   │       └── website/
│   │           # each module uses:
│   │           ├── *.routes.js
│   │           ├── *.controller.js
│   │           ├── *.service.js
│   │           ├── *.model.js
│   │           ├── *.validator.js
│   │           └── jobs/           # optional
│   ├── tests/
│   ├── package.json
│   └── vitest.config.js
│
├── web/                            # DEFERRED — empty placeholder (build later)
│
└── docs/
    ├── LATEST_FIX_TREE.md          # this file
    ├── ARCHITECTURE_REVIEW.md
    ├── DATA_ARCHITECTURE.md
    ├── MODULE_MATRIX.md
    └── reference/
        ├── requirements-extracted.txt
        ├── Estate_CRM_Professional_Requirements_v1.2.docx
        └── acredesk-extracted/     # reference only — not app code
```

---

## What to change (folders only)

| Area | Change |
|------|--------|
| Backend | Move domain files from flat `controllers/`, `services/`, `routes/`, `models/`, `validators/` into `modules/<name>/` |
| Backend | Split `insights` into `dashboard`, `reports`, `audit-logs` |
| Backend | Add empty Phase 2/3 module folders so the map matches requirements |
| Admin | Rename `features/followups` → `features/follow-ups` |
| Admin | Split `features/insights` → `features/dashboard`, `features/reports`, `features/audit-logs` |
| Admin | Add missing `features/*` for every existing `pages/*` domain |
| Admin | Keep `pages/` as thin route screens; put logic in matching `features/` |
| Root | Keep `admin` / `backend` names; leave `web/` empty |
| Web | Out of scope now — no `web/src` scaffold |
| Main files | Do **not** rename `server.js`, `app.js`, `main.jsx`, `App.jsx`, `routes/index.js`, `package.json` |

---

## Requirements module → folders

| Requirements module | Backend | Admin |
|---------------------|---------|-------|
| Auth / users / roles (§3) | `modules/auth`, `users`, `roles` | `features` + `pages` same names |
| Teams / settings / company | `modules/teams`, `settings`, `companies` | same |
| Leads / assignment / pipeline (§4.3–4.5, 4.8) | `modules/leads` | `features/leads`, `pages/leads` |
| Follow-ups (§4.6) | `modules/follow-ups` | `features/follow-ups`, `pages/follow-ups` |
| Dashboard / reports / audit (§4.2, 4.12, §8) | three modules | three features/pages |
| Projects / properties (§4.9) | `modules/projects`, `properties` | matching features/pages |
| Site visits / bookings / payments (§4.10–4.11) | three modules | matching features/pages |
| Communications / integrations (§4.7, §6) | `modules/communications`, `integrations` | matching |
| Website admin settings (§4.1, CRM side) | `modules/website` (later) | `features/website`, `pages/website` |
| Public website / customer portal (§4.1) | — | **`web/` later — not now** |
