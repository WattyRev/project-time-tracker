# Software Lifecycle, Publishing & Home Server Deployment

This guide covers the complete lifecycle from making a code change locally, to automated Docker image publishing via GitHub Actions, to consuming updates on your Ubuntu Server (Intel i7 / `linux/amd64`) with a single button click.

```
Local Dev -> Push to master (or v* tag) -> GitHub Actions (CI + Build) -> GHCR -> One-Click Update on Ubuntu Server
```

---

## 1. Local Development

Prerequisites: Node.js 26 (LTS) and npm. The repo pins this in `.nvmrc`, so `nvm use` picks it up automatically.

```bash
npm install
npm run dev
```

- Fastify API server runs on `http://localhost:3000` (using `./data/tracker.db`).
- React/Vite web UI runs on `http://localhost:5173` and proxies `/api/*` to port `3000`.
- Before pushing changes, verify everything locally:

```bash
npm run typecheck
npm test
npm run build
```

---

## 2. Automated Publishing (GitHub Actions -> GHCR)

Two GitHub Actions workflows automate verification and publishing:

- **`.github/workflows/ci.yml`**: Runs `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` on every pull request and push to `master`.
- **`.github/workflows/publish.yml`**: Runs on every push to `master` and on semver git tags (`v*`). After the verification job succeeds, it builds a native `linux/amd64` Docker image and pushes it to GitHub Container Registry:

  `ghcr.io/wattyrev/project-time-tracker`

### How to publish a change

- **Standard release (every merge/push to `master`)**:
  ```bash
  git push origin master
  ```
  GitHub Actions publishes:
  - `ghcr.io/wattyrev/project-time-tracker:latest`
  - `ghcr.io/wattyrev/project-time-tracker:sha-<short-commit>` (immutable tag for rollbacks)

- **Versioned milestone release (optional semver tag)**:
  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```
  GitHub Actions publishes `:1.0.0`, `:1.0`, `:1`, `:latest`, and `:sha-<short-commit>`.

No extra GitHub secrets are required — the workflow authenticates to GHCR automatically with the built-in `GITHUB_TOKEN`.

### Confirming which version is running

Every published image bakes its `APP_VERSION` and `GIT_SHA` into the container. You can check the live version at any time in the Web UI footer or via:

```bash
curl http://<server-ip>:3000/api/health
```

---

## 3. Initial Setup on Ubuntu Server (Intel i7)

### Step A: Grant GHCR pull access (one-time)

Choose whichever you prefer:
- **Public package (easiest)**: After your first push to `master`, go to GitHub -> your profile -> **Packages** -> `project-time-tracker` -> **Package settings** -> **Change visibility** -> **Public**. Then your Ubuntu server needs no login at all.
- **Private package**: Create a GitHub Personal Access Token (classic) with `read:packages` scope, then run once on your Ubuntu Server:
  ```bash
  echo "<YOUR_GITHUB_PAT>" | docker login ghcr.io -u WattyRev --password-stdin
  ```

### Step B: Create the deployment directory on your server

```bash
mkdir -p ~/project-time-tracker
cd ~/project-time-tracker
```

Copy `docker-compose.prod.yml` and `.env.example` (as `.env`) from this repo into `~/project-time-tracker/`, then edit `.env`:

```env
PORT=3000
API_KEY=your-optional-ha-secret
IMAGE_TAG=latest

# Only needed if you enable the one-click Home Assistant update button (Option A below)
WATCHTOWER_PORT=8080
WATCHTOWER_API_TOKEN=replace-with-a-random-long-token
```

Start the service:

```bash
# Without the one-click HTTP updater:
docker compose -f docker-compose.prod.yml up -d

# OR with the one-click HTTP updater enabled:
docker compose -f docker-compose.prod.yml --profile updater up -d
```

Your SQLite database lives on the host at `~/project-time-tracker/data/tracker.db`. Container updates never erase this directory, and any new schema migrations run automatically on startup.

---

## 4. Consuming Updates with a Single Button Click

Updates are **never automatic** — you trigger them whenever you are ready.

The Web UI footer automatically checks GHCR (cached every 15 minutes) and displays an **Update available** badge next to the version/SHA whenever a newer image is published.

### Option A: One-Click Button in the Web UI or Home Assistant (Recommended)

When you run Compose with `--profile updater` and set `WATCHTOWER_API_TOKEN` in `.env`, the **Update available** badge in the Web UI footer becomes a clickable button. Clicking it triggers Watchtower over the internal Docker network, pulls the newest image, restarts the container, and automatically reloads the page once the new version is up.

Because you already run Home Assistant, the `--profile updater` sidecar (`nickfedor/watchtower`, the maintained fork of the archived `containrrr/watchtower`) runs strictly in **HTTP-API-only mode**:
- Periodic polling is disabled (`WATCHTOWER_HTTP_API_PERIODIC_POLLS=false`).
- It is scoped exclusively to `project-time-tracker` via Docker label (`WATCHTOWER_LABEL_ENABLE=true`).
- It only pulls `:latest` and recreates the container when you press your dashboard button.

1. Start Compose with `--profile updater`:
   ```bash
   docker compose -f docker-compose.prod.yml --profile updater up -d
   ```

2. Add a `rest_command` to Home Assistant's `configuration.yaml` (store the matching token in `secrets.yaml` as `project_tracker_watchtower_token`):
   ```yaml
   rest_command:
     update_project_time_tracker:
       url: "http://192.168.1.50:8080/v1/update"
       method: POST
       headers:
         Authorization: !secret project_tracker_watchtower_token
   ```
   *(In `secrets.yaml`, set `project_tracker_watchtower_token: "Bearer <same-value-as-WATCHTOWER_API_TOKEN>"`.)*

3. Add a **Button card** to any Home Assistant dashboard:
   - **Tap action**: Perform action -> `rest_command.update_project_time_tracker`
   - **Name**: `Update Time Tracker`
   - **Icon**: `mdi:cloud-download`

Clicking that button pulls the newest image from GHCR, restarts `project-time-tracker` cleanly (~5 seconds downtime), and removes the old image. Refresh the web UI footer to see the new commit SHA immediately.

### Option B: Dockge or Portainer Web UI

If you manage Docker stacks with **Dockge** or **Portainer**:
1. Paste `docker-compose.prod.yml` into a new stack (you do not need the `updater` profile).
2. Whenever GitHub Actions finishes publishing a new image, click the stack's **Update** / **Pull and redeploy** button in Dockge or Portainer.

### Option C: Manual CLI Update

```bash
cd ~/project-time-tracker
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

---

## 5. Backups & Rollbacks

### Safe online SQLite backup

Because SQLite runs in WAL mode, use SQLite's online `.backup` API (or copy while the container is stopped) so you never capture a partial transaction:

```bash
mkdir -p ~/project-time-tracker/backups
docker exec project-time-tracker node -e "
  const Database = require('better-sqlite3');
  const db = new Database('/data/tracker.db', { readonly: true });
  db.backup('/data/backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db')
    .then(() => { db.close(); console.log('Backup complete'); });
"
```

*(Backups written to `/data/backup-*.db` appear immediately in `~/project-time-tracker/data/` on the host.)*

### Instant rollback to a previous commit or version

Every build published by GitHub Actions has an immutable `:sha-<short-commit>` tag (and semver tags for releases). To roll back:

1. Edit `IMAGE_TAG` in `~/project-time-tracker/.env`:
   ```env
   IMAGE_TAG=sha-abc1234
   ```
2. Pull and restart:
   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```
