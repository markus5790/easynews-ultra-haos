import { readFileSync } from 'node:fs';

let options = {};
try {
  options = JSON.parse(readFileSync('/data/options.json', 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

process.env.PORT = '7000';
process.env.DATA_DIR = '/data';
process.env.MAX_PAGES = String(options.max_pages ?? 3);
process.env.CHECK_MS = String(options.check_ms ?? 4000);
process.env.CHECK_FILES = String(options.check_files ?? 20);
process.env.CACHE_ENTRIES = String(options.cache_entries ?? 150);
process.env.PREFETCH = String(options.prefetch ?? true);
if (options.public_url) process.env.PUBLIC_URL = options.public_url;

const { createApp } = await import('./src/server.js');
const { secret } = await import('./src/config.js');
secret();
createApp().listen(7000, '0.0.0.0', () => {
  console.log('Easynews Ultra is listening on port 7000');
});
