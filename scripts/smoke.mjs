import { readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const app = resolve(process.argv[2] || 'easynews_ultra');
for (const name of readdirSync(join(app, 'src'))) {
  if (!name.endsWith('.js')) continue;
  const result = spawnSync(process.execPath, ['--check', join(app, 'src', name)], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Syntax check failed: ' + name);
}
process.env.PUBLIC_URL = 'http://example.test:7000';
const { createApp } = await import(pathToFileURL(join(app, 'src/server.js')));
const server = createApp();
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
try {
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const route of ['/health', '/configure', '/manifest.json']) {
    const response = await fetch(base + route);
    if (!response.ok) throw new Error(route + ': HTTP ' + response.status);
    const body = await response.text();
    if (route === '/configure' && !body.includes(process.env.PUBLIC_URL)) {
      throw new Error('public_url missing from configuration page');
    }
    if (route === '/manifest.json' && JSON.parse(body).id !== 'community.easynews-ultra') {
      throw new Error('Unexpected manifest');
    }
    console.log(route, response.status);
  }
} finally {
  server.close();
}
