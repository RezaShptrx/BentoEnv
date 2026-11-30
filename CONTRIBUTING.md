# Contributing to BentoEnv

Thank you for considering contributing to **BentoEnv**!

## Development Workflow

### Prerequisites
- Node.js 22+
- pnpm 10+
- Windows 10/11 x64 (for Electron tray, port priority, and Windows binary testing)

### Common Commands

```powershell
pnpm install       # Install all monorepo packages
pnpm dev           # Start Hono API server (:3001) + Vite web UI (:5173)
pnpm build         # Build all workspace packages
pnpm typecheck     # Run tsc --noEmit across all packages
pnpm test          # Run Vitest unit & integration suites
pnpm desktop       # Launch Electron Environment Manager (uses built server/web dist)
```

## Coding & Security Standards

1. **No Secrets or Personal Paths**: Never commit `.data/`, `.env`, `.key`, `connections.json`, API keys, or machine-specific user paths.
2. **Validate All OS Inputs**: Any identifier, domain name, port, version, PID, or file path passed to child processes or config files must be strictly validated and use parameterized `execFile` / `spawn` argument arrays (never shell string interpolation).
3. **Preserve Archive Verification**: Manifest additions in `packages/env-manager/src/live-manifest.ts` must verify `https://` URLs and provide integrity metadata (`sha256`, `md5`, or verified `sizeBytes`).
4. **Tests Required**: Run `pnpm build`, `pnpm typecheck`, and `pnpm test` before opening a Pull Request, and include unit tests for any new parser, SQL builder, or security check.

## Pull Request Process

1. Fork the repository and create a feature branch (`feat/add-redis-module` or `fix/nginx-reload`).
2. Keep commits focused using Conventional Commits (e.g., `feat(env-manager): add redis service support`).
3. Ensure CI checks pass and describe manual Windows verification steps clearly in the PR template.
