<div align="center">

<img src="./assets/logo.svg" alt="BentoEnv Logo" width="96" height="96" />

# BentoEnv

**Desktop Local Environment & Stack Manager + Browser-Based SQL Database Client**

[![GitHub Release](https://img.shields.io/github/v/release/RezaShptrx/BentoEnv?color=22C55E)](https://github.com/RezaShptrx/BentoEnv/releases/latest)
[![CI](https://github.com/RezaShptrx/BentoEnv/actions/workflows/ci.yml/badge.svg)](https://github.com/RezaShptrx/BentoEnv/actions/workflows/ci.yml)
[![GitHub Downloads](https://img.shields.io/github/downloads/RezaShptrx/BentoEnv/total?color=38BDF8)](https://github.com/RezaShptrx/BentoEnv/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E.svg)](./LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%20x64-0F172A.svg)](#download-windows-x64)
[![Node.js: 22+](https://img.shields.io/badge/Node.js-22%2B-339933.svg)](https://nodejs.org/)
[![Built with TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![Electron](https://img.shields.io/badge/Electron-45-47848F.svg)](https://www.electronjs.org/)

*Isolated multi-version compartments for your local dev stack, paired with a full-page SQL & Schema Studio in your browser.*

[Download](#download-windows-x64) • [Preview](#preview) • [Features](#features) • [Architecture](#architecture) • [Quick Start](#quick-start) • [Build .exe](#building-windows-exe) • [Security](#security) • [Contributing](./CONTRIBUTING.md)

</div>

---

## Why BentoEnv?

Traditional local server bundles lock you into fixed PHP/MySQL versions and bundle heavy browser frames inside every tool. **BentoEnv** separates concerns cleanly:

1. **Native Desktop App (`apps/desktop`)**: A focused Electron + System Tray control center dedicated solely to managing local services, versions, ports, CLI PATH shims, and virtual hosts.
2. **Browser Database Client (`apps/web`)**: Launches directly in your default browser on `127.0.0.1` so you get native browser tabs, DevTools, bookmarks, and zero Chromium memory duplication for querying MySQL, MariaDB, PostgreSQL, and SQLite.

---

## Preview

| Desktop Environment & Stack Manager (`?mode=env`) | Browser Database Client |
| :---: | :---: |
| ![BentoEnv Environment Manager](./assets/preview-env-manager.png) | ![BentoEnv Database Client](./assets/preview-db-client.png) |

---

## Features

### Desktop Environment & Stack Manager (Electron + Tray)
- **10 Supported Stack Modules**: **MySQL**, **MariaDB**, **PostgreSQL**, **Redis**, **Mailpit** (`:8025` Webmail), **Nginx**, **Apache HTTPD**, **PHP (FastCGI)**, **Composer**, and **Node.js**.
- **1-Click Stack Presets & Auto-Start**: Launch **LEMP**, **LAMP**, **Node + PostgreSQL**, or **Full Web Stack** in one click, or enable background auto-start on launch.
- **1-Click Multi-Version Installer**: Ships with a verified multi-version catalog (`registry/manifest.json`) synced automatically from official upstream releases (`dev.mysql.com`, MariaDB REST API, `nodejs.org`, `windows.php.net`, `nginx.org`, EnterpriseDB/Scoop, Apache Lounge, Redis, Mailpit, Composer). Click **Refresh** anytime to fetch new releases directly.
- **In-App Config Editor & PHP Extensions**: Edit `php.ini`, `my.ini`, `postgresql.conf`, `nginx.main.conf`, and `httpd.main.conf` directly, and toggle PHP extensions (`pdo_mysql`, `gd`, `intl`, `zip`, `opcache`, etc.) via checkboxes.
- **Database Version Migration Wizard**: Safely dump & restore user databases when upgrading across isolated `major.minor` branches for MySQL, MariaDB, or PostgreSQL.
- **Strict Per-Version Isolation**:
  - Binaries stored under `~/.bentoenv/bin/<module>/<version>/`
  - Database `datadir` isolated by engine & major branch under `~/.bentoenv/data/<engine>/<major.minor>/` (safe switching between MySQL 8.0, 8.4, 9.x, 26.x, and MariaDB)
- **Port Conflict & Priority Resolver**:
  - Detects processes or Windows Services (`MySQL80`, `W3SVC`, etc.) holding ports `80`, `443`, `3306`, `5432`, or `6379` directly without slow external spawns.
  - Choose between **Confirm Takeover** (explicit UAC prompt when needed), **Auto-Takeover**, or **Auto-Shift Port** (moves to the next free port and syncs DB connection settings).
- **Windows User PATH Priority**: Prepends `~/.bentoenv/bin/active` `.cmd` shims (`php`, `composer`, `node`, `mysql`, `psql`, `redis-cli`, `mailpit`) to User `PATH` with one toggle without Admin privileges.
- **System Tray Background Lifecycle & Built-In Update Checker**: Closing the window minimizes to Windows System Tray while keeping services alive, plus automatic GitHub Release update checking with SHA-256 verification.
- **Virtual Host Manager (`.test` + Local HTTPS)**: Generates Nginx/Apache vhosts (`php`, `static`, `node_proxy`), manages `# BEGIN BENTOENV MANAGED HOSTS` in Windows `hosts`, and issues local SAN SSL certs signed by a 1-click **BentoEnv Local Root CA** (`CurrentUser\Root`).

### Browser Database Client (`MySQL`, `MariaDB`, `PostgreSQL`, `SQLite`)
- **Full-Page Schema Builder & Alter Table**: phpMyAdmin-style full-page table creation, multi-column alter, column position move (`FIRST` / `AFTER`), indexes (`PRIMARY`, `UNIQUE`, `INDEX`, `FULLTEXT`, `SPATIAL`), collations, attributes, comments, and Foreign Key relations.
- **Directory-Scoped SQL Execution**: Clear separation between table-level **SQL Tabel** (guarded to single-table queries) and database-level **SQL Database** (cross-table queries & DDL), plus an interactive visual SQL Puzzle Builder and SVG charts.
- **Visual ERD Designer**: Drag-to-position tables and inspect/manage foreign key relationships.
- **Data Browser, Seeder & Import/Export**: Inline row editing, visual filters, password hashing (`bcrypt`/`SHA-256`/`MD5`), dummy data generator, and `.csv` / `.json` / `.sql` / `.xml` / `.md` / `.php` export & import.
- **Built-In Gemini AI Assistant**: Schema-aware SQL assistant using your own Gemini API Key (stored encrypted locally with AES-256-GCM) with Safe Guard approval before running write or destructive operations.

---

## Architecture

```mermaid
flowchart LR
    Tray["Electron Desktop Shell<br/>System Tray & Native Dialogs"] -->|"Loads ?mode=env"| UIEnv["Environment Manager UI"]
    Tray -->|"Open DB Client"| Browser["Default Web Browser"]
    Browser -->|"Full DB Workspace"| UIDb["Database Client UI"]
    UIEnv -->|"/api/env/*"| API["Local Hono API Server<br/>127.0.0.1:3001"]
    UIDb -->|"/api/connections & /api/db/*"| API
    API --> EnvMgr["@simpledb/env-manager<br/>Port, Process, SHA256 Downloader, PATH, VHost"]
    API --> Adapters["DB Adapters<br/>mysql2 · pg · node:sqlite"]
```

### Monorepo Structure

```text
bentoenv/
├── apps/
│   ├── desktop/            # Electron shell, CommonJS preload, tray, server CJS bundler & NSIS/portable build
│   ├── server/             # Hono HTTP server, AES-256-GCM crypto, Gemini AI agent & /api/env routes
│   └── web/                # React + Vite + Tailwind frontend (EnvironmentManager & Database Client)
├── packages/
│   ├── core/               # Shared types, SQL safeguards, type mappers & dummy data seeder
│   ├── env-manager/        # Process/port manager, SHA256/Zip-Slip downloader, DB bootstrapper, PATH & VHosts
│   ├── adapter-mysql/      # MySQL / MariaDB adapter + DDL builder
│   ├── adapter-postgres/   # PostgreSQL adapter
│   └── adapter-sqlite/     # Built-in Node SQLite adapter
├── registry/
│   └── manifest.json       # Multi-version package manifest (auto-updated via GitHub Actions)
└── scripts/
    └── update-manifest.mjs # Official release & archive catalog generator
```

---

## Quick Start

### Download (Windows x64)

End users do not need Node.js or pnpm installed. Download the latest prebuilt Windows binary from [**GitHub Releases**](https://github.com/RezaShptrx/BentoEnv/releases/latest):

- **Installer (Recommended)**: `BentoEnv.Setup.<version>.exe` — standard NSIS installer with Start Menu & desktop shortcuts.
- **Portable**: `BentoEnv.<version>.exe` — run directly from any folder with zero installation.
- **Verify Integrity** *(starting from upcoming releases)*: Compare `(Get-FileHash .\BentoEnv*.exe -Algorithm SHA256).Hash` against `SHA256SUMS.txt` attached to the release.

### Prerequisites (Development)
- **Windows 10 / 11 (x64)** (primary target; backend adapters also run on Linux/macOS in browser dev mode)
- **Node.js 22+**
- **pnpm 10+** (`corepack enable` or `npm i -g pnpm`)

### Development Setup

```powershell
# 1. Clone the repository
git clone https://github.com/RezaShptrx/BentoEnv.git
cd BentoEnv

# 2. Install workspace dependencies
pnpm install

# 3. Copy optional environment config
Copy-Item .env.example .env

# 4. Build packages & launch the Electron Desktop Environment Manager
pnpm build
pnpm desktop
```

Want to run only the web server & frontend in browser hot-reload mode (`http://localhost:5173`)?

```powershell
pnpm dev
```

### Refreshing the Package Catalog Locally

```powershell
pnpm --filter @simpledb/env-manager build
node scripts/update-manifest.mjs
```

---

## Building Windows `.exe`

BentoEnv bundles the backend into a standalone CommonJS artifact (`esbuild`) and packages both an **NSIS Installer** and a **Portable `.exe`** using `electron-builder` (with Electron's embedded Node runtime via `ELECTRON_RUN_AS_NODE=1` so end users do not need Node.js installed):

```powershell
pnpm build
pnpm desktop:dist
```

Outputs are generated in `apps/desktop/release/`:
- `BentoEnv Setup <version>.exe` (NSIS installer)
- `BentoEnv <version>.exe` (Portable executable)

---

## Testing & Quality Checks

```powershell
# TypeScript check across all workspace packages
pnpm typecheck

# Run full Vitest suite across core, adapters, env-manager, and server
pnpm test
```

---

## Security

BentoEnv executes local OS binaries and manages ports on your machine with strict defensive boundaries:
- **Archive Integrity & Zip-Slip Protection**: Downloads enforce HTTPS (except local test fixtures), validate `SHA256` / `MD5` / `Content-Length`, and inspect archive entries via `tar -tf` to reject path traversal (`..`, absolute paths, drive prefixes) before extracting.
- **Process & Shell Safety**: PIDs, ports, domains, and Windows service names are strictly validated before parameterized `execFile` execution.
- **Sandboxed Electron Preload**: `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` with a strictly scoped CommonJS preload bridge (`preload.cts` -> `preload.cjs`).
- **Encrypted Local Credentials**: Saved DB passwords and Gemini API keys are encrypted at rest with `AES-256-GCM` using a local `.key` stored inside user data.

See [SECURITY.md](./SECURITY.md) for reporting vulnerabilities.

---

## Roadmap

- [ ] Code signing configuration for Windows installer releases
- [x] Built-in DB data migration wizard UI (SQL dump & restore between MySQL/MariaDB/PostgreSQL versions)
- [ ] macOS (`darwin-arm64`) and Linux (`linux-x64`) manifest & service manager support
- [x] Local self-signed Root CA & HTTPS `.test` vhost automation

---

## Contributing

Contributions, bug reports, and pull requests are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) and our [Code of Conduct](./CODE_OF_CONDUCT.md) before opening a PR.

## License

Licensed under the [MIT License](./LICENSE).
