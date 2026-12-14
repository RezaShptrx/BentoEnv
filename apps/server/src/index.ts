import dns from 'node:dns';
import { serve } from '@hono/node-server';
import { BentoEnvManager } from '@simpledb/env-manager';
import { createServerApp } from './app.js';

dns.setDefaultResultOrder('ipv4first');

const envManager = new BentoEnvManager(process.env.BENTOENV_HOME);
const app = createServerApp({ envManager });
const port = Number(process.env.PORT || 3001);

const shutdown = async () => {
  await envManager.stopAll();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`BentoEnv Server berjalan di http://127.0.0.1:${port}`);
  envManager.startAutoBackupScheduler();
  void envManager.runAutoStart().catch((err) => {
    console.warn('Auto-start service BentoEnv gagal sebagian:', err);
  });
});
