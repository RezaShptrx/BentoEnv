import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const monorepoRoot = path.resolve(desktopDir, '..', '..');
const entry = path.join(monorepoRoot, 'apps', 'server', 'src', 'index.ts');
const outFile = path.join(desktopDir, 'dist-resources', 'server', 'index.cjs');

fs.mkdirSync(path.dirname(outFile), { recursive: true });

await build({
  entryPoints: [entry],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  minify: true,
  external: ['pg-native'],
});

console.log(`Server bundle created: ${outFile}`);
