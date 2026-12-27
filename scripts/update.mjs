import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const addon = join(root, 'easynews_ultra');
const statePath = join(root, 'upstream.json');
const state = JSON.parse(readFileSync(statePath, 'utf8'));
const args = process.argv.slice(2);
const sourceArg = args.indexOf('--source');
const origin = sourceArg < 0 ? state.repository : resolve(args[sourceArg + 1]);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const replaceOnce = (file, old, replacement) => {
  const text = readFileSync(file, 'utf8');
  if (text.split(old).length !== 2) throw new Error('HAOS adaptation needs review: ' + file);
  writeFileSync(file, text.replace(old, () => replacement));
};
const parts = version => {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(\d+))?$/.exec(version);
  if (!m) throw new Error('Unsupported version: ' + version);
  return m.slice(1).map(x => Number(x || 0));
};
const newer = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] > b[2];
const temp = mkdtempSync(join(tmpdir(), 'easynews-update-'));
try {
  const source = join(temp, 'source');
  git(root, 'clone', '--quiet', '--depth', '1', '--branch', state.branch, origin, source);
  const commit = git(source, 'rev-parse', 'HEAD');
  if (commit === state.commit && !args.includes('--force')) {
    console.log('Original project unchanged.');
  } else {
    const version = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).version;
    const incoming = parts(version);
    const streams = readFileSync(join(source, 'src/streams.js'), 'utf8');
    const hasNativeAio = newer(incoming, [1, 4, 99]) &&
      /service:\s*['"]easynews['"]/.test(streams) &&
      /cached:\s*true/.test(streams) && /folderName:\s*folderName\(/.test(streams) &&
      /function languageLine\(/.test(streams);
    if (hasNativeAio) {
      console.log('Original project includes the AIOStreams changes.');
    } else {
      const patch = join(root, 'patches/fork-aiostreams.patch');
      const check = spawnSync('git', ['apply', '--check', patch], { cwd: source });
      if (check.status === 0) {
        git(source, 'apply', patch);
      } else {
        const reverse = spawnSync('git', ['apply', '--reverse', '--check', patch], { cwd: source });
        if (reverse.status !== 0) throw new Error('AIOStreams patch conflicts with upstream; manual review required.');
        console.log('Original project already contains the AIOStreams patch.');
      }
    }
    replaceOnce(join(source, 'src/server.js'), "token: config ? parts[0] : '', version });",
      "token: config ? parts[0] : '', version, publicUrl: (process.env.PUBLIC_URL || '').replace(new RegExp('/+$'), '') });");
    replaceOnce(join(source, 'src/page.js'), "const a=location.origin+'/'",
      "const a=(S.publicUrl||location.origin)+'/'");
    execFileSync(process.execPath, [join(root, 'scripts/smoke.mjs'), source], { stdio: 'inherit' });
    let config = readFileSync(join(addon, 'config.yaml'), 'utf8');
    const match = /^version: "([^"]+)"$/m.exec(config);
    if (!match) throw new Error('HAOS version missing.');
    const current = parts(match[1]);
    const next = newer(incoming, current) ? incoming.slice(0, 3).join('.') + '-1'
      : current.slice(0, 3).join('.') + '-' + (current[3] + 1);
    config = config.replace(match[0], 'version: "' + next + '"');
    rmSync(join(addon, 'src'), { recursive: true });
    cpSync(join(source, 'src'), join(addon, 'src'), { recursive: true });
    for (const name of ['package.json', 'LICENSE']) cpSync(join(source, name), join(addon, name));
    writeFileSync(join(addon, 'config.yaml'), config);
    writeFileSync(statePath, JSON.stringify({ ...state, commit, version }, null, 2) + '\n');
    console.log('Imported ' + version + ' (' + commit + '); HAOS version ' + next);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
