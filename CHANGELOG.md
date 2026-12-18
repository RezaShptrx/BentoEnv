# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.3] - 2026-12-18

### Fixed
- **Nginx PHP VHost `fastcgi_params` Resolution**:
  - Inlined standard FastCGI parameters directly inside Nginx `.test` VHost blocks (`vhost-manager.ts`) instead of using relative `include fastcgi_params;` (which failed with `CreateFile() ".../sites/fastcgi_params" failed` on `phpmyadmin.test` and PHP `.test` sites).
  - Auto-synced `fastcgi_params` into `~/.bentoenv/sites/fastcgi_params` in `writeNginxMainConf` so pre-existing site `.conf` files also reload cleanly.

## [0.3.2] - 2026-12-18

### Changed & Optimized
- **FlyEnv-Style phpMyAdmin Integration inside MySQL & MariaDB**:
  - Removed `phpMyAdmin` from the top-level module sidebar & overview list; integrated it cleanly inside MySQL and MariaDB via **Buka di phpMyAdmin**.
  - On click, BentoEnv enforces active **PHP (FastCGI)** + **Nginx or Apache**, auto-downloads official verified phpMyAdmin into `~/.bentoenv/tools/phpmyadmin` if absent, enables required PHP extensions (`mysqli`, `mbstring`, `openssl`, `pdo_mysql`), configures `phpmyadmin.test` virtual host + Windows `hosts`, reloads the web server, and opens `http://phpmyadmin.test`.
- **Streamlined Startup-Only App Update Notification**:
  - Removed manual **Cek Update** buttons from `EnvSidebar` and the system tray menu, along with the redundant inline update banner.
  - Updates are checked silently on startup and presented directly through `EnvStartupUpdateModal` (with release link, download & installer actions) and a Windows tray notification balloon.

## [0.3.1] - 2026-12-14

### Added
- **Classic phpMyAdmin Option for MySQL & MariaDB**:
  - Added **phpMyAdmin** (`:8090`) as an installable BentoEnv module synced from official phpMyAdmin releases (`version.json` + SHA-256 verification), running via BentoEnv's active PHP CLI server with automatic `mysqli`/`mbstring`/`openssl`/`pdo_mysql` extension enabling and `config.inc.php` port synchronization.
  - Added **Buka di phpMyAdmin** action alongside **Buka DB di Browser** on running MySQL and MariaDB detail pages, plus a quick-open button on the Overview header and `config.inc.php` editor support.

## [0.3.0] - 2026-12-14

### Added
- **Startup GitHub Update Pop-Up & Tray Notification**:
  - Added automatic startup update modal (`EnvStartupUpdateModal`) and Windows system tray balloon alert linking directly to the latest GitHub Release page.
- **Zero-Disconnect Config Reload & Fast Restart**:
  - Added **Simpan & Reload / Restart Service** inside `EnvConfigEditor` and `reloadOrRestartService` (`nginx -s reload`, `httpd -k graceful` with fallback clean restart), plus automatic Nginx/Apache reload on Virtual Host changes.
- **CPU/RAM Process Telemetry & Windows Auto-Launch**:
  - Added live per-service `CPU %` and `RAM (MB)` monitoring across overview cards and module detail headers.
  - Added **Jalankan BentoEnv Saat Windows Startup** toggle (`app.setLoginItemSettings`) in Desktop settings.
- **Scheduled Local Database Auto-Backup**:
  - Added periodic automated `.sql` backups into `~/.bentoenv/backups/` for running MySQL, MariaDB, and PostgreSQL services with configurable interval (`6h`–`72h`), retention pruning, manual **Backup Sekarang**, download, and delete controls.
- **Quick Open Folder, Active-PATH Terminal & VS Code per Site**:
  - Added one-click desktop buttons on Virtual Host rows in `EnvSitesPanel` to open the project folder, launch Windows Terminal with BentoEnv's `active` bin directory prepended to `PATH`, or open VS Code directly.
- **Redis Key-Value Browser**:
  - Added zero-dependency Node `net.Socket` RESP2 client, `/api/redis/:connId/*` endpoints, connection support in `ConnectionPage` & `BentoEnvManager` auto-connect, and full `RedisWorkspace` (`SCAN` filter, cursor pagination, TTL editor, String/Hash/List/Set/ZSet inspection, Delete, and `FLUSHDB` safeguard).
- **Command Palette (`Ctrl+K`) & Enhanced Multi-Tab SQL**:
  - Added global keyboard-driven `CommandPaletteModal` (`Ctrl+K`) across both `EnvironmentManager` and `WorkspaceLayout`.
  - Added `localStorage` tab persistence, double-click tab renaming, and `Ctrl+Alt+T` / `Ctrl+Alt+W` shortcuts in `SqlWorkspace`.

### Changed & Improved
- **Modular Refactor & Lazy `xlsx` Loading**:
  - Refactored oversized client components (`TableBuilder.tsx`, `DataBrowser.tsx`, `SchemaDesigner.tsx`, `SqlBlockBuilder.tsx`) into cohesive submodules under `table-builder/`, `data-browser/`, `schema-designer/`, and `sql-builder/`.
  - Switched `xlsx` in `ImportExportModal.tsx` to dynamic `import('xlsx')`, cutting the initial `ImportExportModal` chunk to `4.96 kB` (`xlsx` loaded only on `.xlsx`/`.xls` selection).
  - Expanded test coverage (`86` passing tests across `8` workspace packages).

## [0.2.1] - 2026-12-02

### Fixed
- **Desktop In-App Auto-Updater (`SHA256SUMS.txt` Matching)**:
  - Normalized spaces/dots when looking up `SHA256SUMS.txt` entries in `@bentoenv/desktop`, fixing update downloads from older versions.
  - Updated GitHub Release workflow to write dotted asset names matching GitHub Releases directly into `SHA256SUMS.txt`.

### Included from v0.2.0
- New stack modules: **Redis** (`:6379`), **Mailpit** (`:1025` / `:8025` Webmail), and **Composer** (`.phar` + active PHP shim).
- Local **HTTPS `.test`** virtual hosts with pure `node:crypto` **BentoEnv Local Root CA** (`CurrentUser\Root`).
- In-app config file editor (`php.ini`, `my.ini`, `postgresql.conf`, `nginx.main.conf`, `httpd.main.conf`, `redis.windows.conf`) & PHP extensions toggle.
- 1-Click Stack Presets (`LEMP`, `LAMP`, `Node + PostgreSQL`, `Full Web Stack`), auto-start on launch, and Database Version Migration Wizard.
- Modular UI overhaul (Dark/Light toggle in Environment Manager, WCAG 1.4.11 contrast), Vite code-splitting (`0` warnings > 500 kB), and frontend Vitest suite.

## [0.2.0] - 2026-12-02

### Added
- **New Stack Modules (`Redis`, `Mailpit`, `Composer`)**:
  - Added **Redis** (`:6379` cache daemon + `redis-cli` shim), **Mailpit** (`:1025` SMTP + `:8025` Webmail UI link), and **Composer** (`.phar` installer & PHP-linked `composer.cmd` shim) to catalog and live manifest sync.
- **Local HTTPS `.test` & Windows Root CA**:
  - Added pure `node:crypto` X.509 v3 DER **BentoEnv Local Root CA** + per-site SAN leaf certificates (`ssl-manager.ts`) with 1-click trust installation to Windows `CurrentUser\Root`.
  - Extended Nginx and Apache Virtual Hosts with `:443` SSL server blocks (`sslEnabled` toggle).
- **Config File Editor & PHP Extensions Manager**:
  - Added in-app editor for `php.ini`, `my.ini`, `postgresql.conf`, `nginx.main.conf`, `httpd.main.conf`, and `redis.windows.conf`.
  - Dynamic PHP extension scanner & 1-click enable/disable toggles (`pdo_mysql`, `mysqli`, `pgsql`, `gd`, `intl`, `zip`, `opcache`, etc.).
- **1-Click Stack Presets & Auto-Start**:
  - Added built-in **LEMP**, **LAMP**, **Node + PostgreSQL**, and **Full Web Stack** presets plus `autoStartOnLaunch` and `autoStartModules` settings.
- **Database Version Migration Wizard**:
  - Added safe dump & restore workflow across isolated `majorMinor` data directories for MySQL, MariaDB, and PostgreSQL.
- **Frontend Testing**:
  - Added Vitest + React Testing Library (`jsdom`) unit tests for `apps/web`.

### Changed & Improved
- **UI/UX Overhaul & Modular Architecture**:
  - Refined dark surface depth (`#0B1120` / `#131C2E` / `#2A364F`), WCAG 1.4.11 compliant control borders (`3.58:1`), mobile drawer navigation, overview KPI cards, Dark/Light theme toggle inside Environment Manager, and smart default module sub-tabs.
  - Refactored monolithic `EnvironmentManager.tsx` into modular panels under `apps/web/src/components/env/*`.
- **Vite Code-Splitting & Startup Speed**:
  - Converted routes & tabs to `React.lazy` + `Suspense` with `manualChunks` (`36.00 kB` entry JS, zero Vite `> 500 kB` chunk warnings).
  - Parallelized system binary discovery via direct `PATH` lookup and targeted `certutil -verifystore` checks.

## [0.1.1] - 2026-12-01

### Added
- **Desktop GitHub Release Updater (`@bentoenv/desktop`)**:
  - Automatic startup check & manual check via sidebar button and System Tray menu against GitHub Releases (`releases/latest`).
  - Verified installer/portable `.exe` downloader validating official GitHub hosts, byte size, and `SHA256SUMS.txt` checksums before launching after clean `stopAllManagedServices()`.
- **Release Checksums & Documentation**:
  - `SHA256SUMS.txt` generation in `.github/workflows/release.yml`.
  - Release/CI/download badges, direct `.exe` download instructions, and real UI screenshots in `README.md`.

## [0.1.0] - 2026-11-30

### Added
- **Desktop Environment & Stack Manager (`@bentoenv/desktop`, `@simpledb/env-manager`)**:
  - Electron desktop app (`?mode=env`) with System Tray background lifecycle and clean `Quit All Services & Exit`.
  - FlyEnv-style sidebar layout for managing **MySQL**, **MariaDB**, **PostgreSQL**, **Nginx**, **Apache HTTPD**, **PHP (FastCGI)**, and **Node.js**.
  - 1-click multi-version downloader with SHA256/MD5/Size verification, Zip-Slip path traversal protection, and auto-unwrapping for Apache Lounge archives.
  - Dynamic live manifest updater (`scripts/update-manifest.mjs` & GitHub Actions workflow) synced with official release feeds and archives.
  - Isolated per-version binary directories (`~/.bentoenv/bin/<module>/<version>`) and DB data directories (`~/.bentoenv/data/<engine>/<major.minor>`).
  - Windows port conflict detection (`Get-NetTCPConnection` + `Win32_Service`) supporting Confirm Takeover, Auto-Takeover, and Auto-Shift modes.
  - Windows User `PATH` shim prioritization and `.test` Virtual Host / `hosts` generator.
  - Standalone Windows x64 NSIS installer & Portable `.exe` build via `esbuild` + `electron-builder`.
- **Browser Database Client (`@simpledb/server`, `@simpledb/web`, `@simpledb/core`, adapters)**:
  - Dedicated browser DB client with 1-click launch (`?autoConnId=...`) from BentoEnv desktop.
  - Multi-engine adapters for MySQL/MariaDB, PostgreSQL, and Node built-in SQLite (`node:sqlite`).
  - Full-page phpMyAdmin-style Create Table, Add Column, and Modify Column workflows.
  - Separated Table SQL (`validateTableScopedSql`) and Database SQL workspaces, Visual SQL Puzzle Builder, ERD Schema Designer, Data Browser, Seeder, Import/Export, and Gemini AI Agent.
