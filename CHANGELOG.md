# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
