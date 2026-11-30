import fs from 'node:fs';
import path from 'node:path';
import { fetchLiveOfficialManifest } from '../packages/env-manager/dist/index.js';

const REGISTRY_PATH = path.resolve(process.cwd(), 'registry/manifest.json');

async function main() {
  let prev;
  if (fs.existsSync(REGISTRY_PATH)) {
    prev = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  }
  const manifest = await fetchLiveOfficialManifest(prev);
  fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  for (const mod of manifest.modules) {
    console.log(`${mod.id}: ${mod.versions.length} versions`);
  }
}

void main();
