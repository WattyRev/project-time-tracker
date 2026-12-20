# Project Time Tracker

A lightweight, self-hosted project time tracking service built for workshop builds and Home Assistant voice control.

- **Stack**: TypeScript monorepo (`shared`, `server`, `web`) — Fastify + SQLite (`better-sqlite3`, WAL mode) + React/Vite/Tailwind CSS packaged into a single Docker container.
- **Voice-first Home Assistant API**: Create, start, stop, and complete projects by name (case-insensitive) via Home Assistant Assist automations.
- **Concurrent timers & name reuse**: Run multiple projects simultaneously (great for batching builds). Completing a project auto-stops any running timer, archives its history, and immediately frees the project name for reuse.
- **Workshop Web UI**: Live ticking active timers banner, filterable Active/Completed project views, and full time-log editing so forgotten timer stops or missed sessions can be corrected cleanly.

## Quick Start (Local Development)

```bash
npm install
npm run dev
```

- Web UI: `http://localhost:5173`
- API Server: `http://localhost:3000`
- Local SQLite DB: `./data/tracker.db`

Run verification checks:

```bash
npm run typecheck
npm test
npm run build
```

## API Overview

### Home Assistant Voice Commands (`/api/ha/*`)

Accepts JSON `{ "name": "essentials" }`. Optionally protected by `API_KEY` via `X-API-Key` or `Authorization: Bearer <key>`.

- `POST /api/ha/create` — Create a new active project (`409` if active name exists)
- `POST /api/ha/start` — Start a timer (`404` if missing/completed, `409` if already running)
- `POST /api/ha/stop` — Stop a running timer (`404` if missing/completed, `409` if not running)
- `POST /api/ha/complete` — Auto-stop any active timer, mark completed, and free the project name

### Web UI Management API (`/api/*`)

- `GET /api/health` — Healthcheck + running version/commit SHA
- `GET /api/projects?status=active|completed|all` — List projects with accumulated durations
- `POST /api/projects` — Create a project
- `GET /api/projects/:id` — Get project details and time log entries
- `PATCH /api/projects/:id` — Rename, edit notes, complete, or reopen a project
- `DELETE /api/projects/:id` — Delete a project and its time entries
- `POST /api/projects/:id/start` | `stop` | `complete` — Trigger lifecycle actions by ID
- `POST /api/projects/:id/entries` — Add a manual time entry
- `PATCH /api/time-entries/:id` — Edit start time, end time, or note on any entry
- `DELETE /api/time-entries/:id` — Delete an entry

## Documentation

- [Home Assistant Voice Setup Guide](docs/home-assistant.md) — `rest_command` and Assist automation YAML
- [Software Lifecycle, CI/CD & Home Server Deployment](docs/lifecycle.md) — GitHub Actions publishing to GHCR, Ubuntu Server setup, one-click updates, backups, and rollbacks
