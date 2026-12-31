import { createHash } from 'node:crypto';
import { Cache, limiter } from './cache.js';

const BASE = process.env.EASYNEWS_URL || 'https://members.easynews.com';
const TIMEOUT = 15_000;
export const PAGE_SIZE = 1000; // the 2.0 search accepts 1000 per page; clients usually ask for 250

const HOUR = 3_600_000;
const cache = new Cache({ max: Number(process.env.CACHE_ENTRIES) || 150, ttl: 6 * HOUR });
const playCache = new Cache({ max: 500, ttl: 60_000 });
const limits = new Cache({ max: 1000, ttl: 24 * HOUR });

export class AuthError extends Error {}

const basic = ({ username, password }) =>
  'Basic ' + Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
const accountId = c => createHash('sha256').update(`${c.username}\0${c.password}`).digest('hex').slice(0, 24);

/** Easynews answers at most two searches per account at the same time. */
function slot(account) {
  let run = limits.get(account);
  if (!run) limits.set(account, (run = limiter(2)));
  return run;
}

const list = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
  .map(s => String(s).trim().toLowerCase()).filter(s => s && !s.startsWith('array('));
const uniq = a => [...new Set(a)];

function seconds(raw) {
  if (Number(raw.runtime) > 0) return Number(raw.runtime);
  const m = /^(?:(\d+)h)?:?(?:(\d+)m)?:?(?:(\d+)s)?/.exec(raw['14'] ?? '');
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

const ENTITIES = {
  quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  Atilde: 'Ã', Acirc: 'Â', curren: '¤', para: '¶', frac14: '¼', frac12: '½', frac34: '¾',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', Eacute: 'É',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', aring: 'å',
  oacute: 'ó', ograve: 'ò', ocirc: 'ô', otilde: 'õ', oslash: 'ø',
  uacute: 'ú', ugrave: 'ù', ucirc: 'û', iacute: 'í', igrave: 'ì', icirc: 'î', iuml: 'ï',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', yacute: 'ý', yuml: 'ÿ',
  ordf: 'ª', ordm: 'º', deg: '°', copy: '©', reg: '®', plusmn: '±', sect: '§',
  laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿', macr: '¯', middot: '·', ndash: '–', mdash: '—',
};
const MOJIBAKE = /[\u00c2-\u00df][\u0080-\u00bf]|\u00e2[\u0080-\u00bf]{2}/;

export function decode(input) {
  let s = String(input ?? '');
  for (let i = 0; i < 2 && s.includes('&'); i++) {
    s = s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z0-9]+));/gi, (all, dec, hex, named) =>
      dec ? String.fromCodePoint(+dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[named] ?? ENTITIES[named?.toLowerCase()] ?? all);
  }
  s = s.replace(/(?:\u00c3\u00c2)+(?=[\u00a0-\u00bf])/g, '\u00c3');
  for (let i = 0; i < 3 && MOJIBAKE.test(s); i++) {
    const next = s.replace(/[\u0080-\u00ff]{2,}/g, chunk => {
      const utf8 = Buffer.from(chunk, 'latin1').toString('utf8');
      return utf8.includes('\ufffd') ? chunk : utf8;
    });
    if (next === s) break;
    s = next;
  }
  return s;
}

const NOT_VIDEO = /^\.(?:ezset|webp|jpe?g|png|gif|bmp|rar|zip|7z|par2?|nzb|nfo|txt|srt|ass|ssa|sub|idx|vtt|mp3|flac|ac3|aac|mka|ogg|wav|iso|exe|apk|\d{3}|r\d{2}|part)$/i;

export function parseItem(raw) {
  const hash = String(raw['0'] ?? raw.hash ?? '');
  const ext = String(raw['11'] ?? raw.extension ?? '').toLowerCase();
  if (!/^[a-z0-9]+$/i.test(hash) || !/^\.[a-z0-9]{2,5}$/.test(ext) || NOT_VIDEO.test(ext)) return null;
  return {
    hash,
    ext,
    name: decode(raw['10'] ?? raw.fn),
    subject: decode(raw['6'] ?? raw.subject),
    sig: String(raw.sig ?? ''),
    size: Number(raw.rawSize ?? raw.size) || 0,
    seconds: seconds(raw),
    posted: Number(raw.ts ?? raw.timestamp) || 0,
    width: Number(raw.xres ?? raw.width) || 0,
    height: Number(raw.yres ?? raw.height) || 0,
    vcodec: String(raw.vcodec ?? raw['12'] ?? '').toUpperCase(),
    acodec: String(raw.acodec ?? raw['18'] ?? '').toUpperCase(),
    audio: uniq(list(raw.audio_tracks ?? raw.alangs ?? raw.alang)),
    subs: uniq(list(raw.subtitle_tracks ?? raw.slangs ?? raw.slang)),
    bad: Boolean(raw.passwd || raw.password || raw.virus),
    video: String(raw.type ?? 'VIDEO').toUpperCase() === 'VIDEO',
  };
}

async function request(creds, query, page, perPage, field = 'gps') {
  const params = new URLSearchParams({
    fly: '2', sb: '1', st: 'adv', safeO: '0', u: '1', gx: '1',
    'fty[]': 'VIDEO',
    s1: 'relevance', s1d: '-', s2: 'dsize', s2d: '-', s3: 'dtime', s3d: '-',
    pby: String(perPage), pno: String(page),
    [field]: query,
  });
  const res = await fetch(`${BASE}/2.0/search/solr-search/advanced?${params}`, {
    headers: { Authorization: basic(creds), Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (res.status === 401 || res.status === 403) throw new AuthError('Easynews rejected the login');
  if (!res.ok) throw new Error(`Easynews answered ${res.status}`);
  const text = await res.text();
  if (!text) return null; // happens when the account is over its search limit
  const json = JSON.parse(text);
  return {
    fetched: Date.now(),
    total: Number(json.results) || 0,
    pages: Number(json.numPages) || 1,
    farm: String(json.dlFarm ?? 'auto'),
    port: String(json.dlPort ?? '443'),
    items: (json.data ?? []).map(parseItem).filter(i => i && i.video && !i.bad),
  };
}

/** One page of results. Cached, shared between identical requests, retried once. */
export function search(creds, query, { page = 1, perPage = PAGE_SIZE, field = 'gps' } = {}) {
  const account = accountId(creds);
  return cache.wrap(`${account}|${perPage}|${page}|${field}|${query}`, () => slot(account)(async () => {
    for (let attempt = 0; ; attempt++) {
      let failure;
      try {
        const result = await request(creds, query, page, perPage, field);
        if (result) return result;
        failure = new Error('Easynews sent an empty answer');
      } catch (error) {
        if (error instanceof AuthError) throw error;
        failure = error;
      }
      if (attempt >= 1) throw failure;
      await new Promise(r => setTimeout(r, 400));
    }
  }), r => (r.items.length ? 6 * HOUR : HOUR / 6));
}

/** Throws AuthError for a wrong login. One retry, because single requests do fail now and then. */
export async function verify(creds) {
  try {
    await request(creds, 'test', 1, 1);
  } catch (error) {
    if (error instanceof AuthError) throw error;
    await new Promise(r => setTimeout(r, 400));
    await request(creds, 'test', 1, 1);
  }
}

/** A short reason without private data: "timeout", "ENOTFOUND", "HTTP 503". */
export function reason(error) {
  if (error.name === 'TimeoutError') return 'timeout';
  const status = /^Easynews answered (\d{3})$/.exec(error.message)?.[1];
  if (status) return `HTTP ${status}`;
  if (error instanceof SyntaxError) return 'unexpected answer';
  const code = error.cause?.code ?? error.code;
  return /^[A-Z_]{3,40}$/.test(code) ? code : '';
}

class Missing extends Error {}
/** An answer without usable data. Mostly the file is broken, but it can also be a hiccup. */
class Broken extends Missing {}

/** Follows the redirects with the login and returns an address that works without it. */
async function follow(creds, { farm, port, file, name, sig }, read = 0) {
  let url = new URL(`${BASE}/dl/${[farm, port, file, name].map(encodeURIComponent).join('/')}`);
  if (sig) url.searchParams.set('sig', sig);
  const home = new URL(BASE).hostname;
  for (let hop = 0; hop < 6; hop++) {
    const ours = url.hostname === home || url.hostname.endsWith('.easynews.com');
    if (!ours) return url.href; // never send the login anywhere else
    const res = await fetch(url, {
      headers: { Authorization: basic(creds), Range: `bytes=0-${read}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    let head;
    if (read && res.ok) head = await firstBytes(res);
    else await res.body?.cancel();
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    if (res.status === 401) throw new AuthError('Easynews rejected the login');
    if ([400, 403, 404, 410].includes(res.status)) throw new Missing(`Easynews answered ${res.status}`);
    if (!res.ok) throw new Error(`Easynews answered ${res.status}`);
    if (read && !head.length) throw new Broken('Easynews sent no data');
    if (read && !looksLikeVideo(head)) throw new Broken(`Easynews sent something else than a video (${head.subarray(0, 8).toString('hex')})`);
    return url.href;
  }
  throw new Error('Too many redirects');
}

async function firstBytes(res) {
  let head = Buffer.alloc(0);
  try {
    for await (const chunk of res.body) {
      head = Buffer.concat([head, chunk]);
      if (head.length >= 16) break;
    }
  } catch {
    // the connection was cut; what has arrived decides
  }
  return head;
}

/** Every container format starts with known bytes. Damaged files often start with zeros. */
export function looksLikeVideo(head) {
  const hex = head.subarray(0, 4).toString('hex');
  const text = head.subarray(0, 12).toString('latin1');
  return hex === '1a45dfa3' // mkv, webm
    || /^.{4}(?:ftyp|moov|mdat|free|skip|wide|pnot)/s.test(text) // mp4, m4v, mov, 3gp
    || text.startsWith('RIFF') || text.startsWith('FLV') || text.startsWith('OggS') || hex === '3026b275' // avi, flv, ogm, wmv
    || hex.startsWith('000001') || head[0] === 0x47 || head[4] === 0x47; // mpg, ts, m2ts
}

/**
 * The search index still lists files that the storage no longer has, and the storage
 * answers "206 Partial Content" to the first request even for those. Only when it has
 * tried to read the data does it switch to 404. So a file has to pass several rounds:
 * real data at once, a second request shortly after, and a last one in the background.
 * Results: true (there), false (gone), undefined (not known).
 */
const presence = new Cache({ max: 50_000, ttl: 24 * HOUR });
const checkLimits = new Cache({ max: 1000, ttl: 24 * HOUR });
const ROUNDS = (process.env.CHECK_ROUNDS || '0,1200,8000').split(',').map(Number);
const wait = ms => new Promise(r => setTimeout(r, ms).unref());

export { presence as presenceForTests };
export const known = file => presence.get(file.hash);

const running = new Map();
const checker = creds => {
  const account = accountId(creds);
  let run = checkLimits.get(account);
  if (!run) checkLimits.set(account, (run = limiter(16)));
  return run;
};

function check(creds, file, priority = 0) {
  if (known(file) !== undefined) return Promise.resolve();
  const account = accountId(creds);
  const run = checker(creds);
  const target = { farm: file.farm, port: file.port, file: file.hash + file.ext, name: file.name + file.ext, sig: file.sig };
  let renewed = false;
  const round = async (n, urgency) => {
    await wait(ROUNDS[n]);
    try {
      return await run(() => follow(creds, target, n === 0 ? 4095 : 0), urgency);
    } catch (error) {
      if (!(error instanceof Missing)) return undefined; // busy or slow: says nothing about the file
      const soft = error instanceof Broken;
      // An unchecked file played later may fail only because its search signature grew old.
      if (!soft && n === 0 && priority < 0 && !renewed) {
        renewed = true;
        const sig = await freshSignature(creds, target).catch(() => '');
        if (sig && sig !== target.sig) {
          target.sig = file.sig = sig;
          file.fetched = Date.now();
          return round(0, urgency);
        }
      }
      presence.set(file.hash, false, soft ? HOUR : 24 * HOUR);
      console.log(`gone in round ${n}: ${file.name.slice(0, 80)}: ${error.message}`);
      if (soft) secondChance();
      return false;
    }
  };
  // Broken answers are asked again when the rush is over, so a hiccup does not hide a good file.
  const secondChance = async () => {
    await wait(ROUNDS[3] ?? 25_000);
    try {
      await run(() => follow(creds, target, 4095), 20_000);
      await wait(ROUNDS[1]);
      await run(() => follow(creds, target, 4095), 20_000);
      presence.set(file.hash, true, 24 * HOUR);
      console.log(`back: ${file.name.slice(0, 80)}`);
    } catch (error) {
      console.log(`still gone: ${file.name.slice(0, 60)}: ${error.message}`);
    }
  };
  let job = running.get(file.hash);
  if (!job) {
    job = (async () => {
      // The second round goes before first rounds of files further down the list.
      const first = await round(0, priority);
      if (!first) return;
      const url = await round(1, priority - 1000);
      if (!url) return;
      if (priority < 0) playCache.set(`${account}|${target.file}|${target.sig}`, { url, how: renewed ? 'renewed' : 'ok' });
      presence.set(file.hash, true, 7 * 24 * HOUR);
      if (ROUNDS.length > 2) round(2, 10_000);
    })().finally(() => running.delete(file.hash));
    running.set(file.hash, job);
  }
  return job;
}

/** Checks files in the given order, but waits no longer than `budget`. The rest goes on in the background. */
export async function checkFiles(creds, files, budget = 4000) {
  // Signatures may grow old, so only fresh results allow a verdict.
  const open = files.filter(f => known(f) === undefined && Date.now() - f.fetched < 20 * 60_000);
  const all = Promise.allSettled(open.map((f, i) => check(creds, f, i)));
  let timer;
  await Promise.race([all, new Promise(r => { timer = setTimeout(r, budget); })]);
  clearTimeout(timer);
  // Do not return `all`: an async function would wait for it and ignore the budget.
}

/** For the moment of playing: a clear answer about one file, before anything else in the queue. */
export async function isThere(creds, file, budget = 6000) {
  let timer;
  await Promise.race([check(creds, file, -5000), new Promise(r => { timer = setTimeout(r, budget); })]);
  clearTimeout(timer);
  return known(file) !== false;
}

/** Easynews signs every search result anew, so a fresh search brings a fresh signature. */
async function freshSignature(creds, { file, name }) {
  const stem = name.replace(/\.[^.]+$/, '');
  const plain = stem.split(/[^'\u2019`´\p{L}\p{N}]+/u).filter(w => w && !/['’`´]/.test(w)).join(' ');
  const query = (plain.length >= 8 ? plain : stem.replace(/[^\p{L}\p{N}]+/gu, ' ')).trim();
  if (!query) return '';
  const result = await slot(accountId(creds))(() => request(creds, query, 1, 250, 'fil'));
  return result?.items.find(i => i.hash + i.ext === file)?.sig ?? '';
}

/**
 * Turns a search result into a playable address. Many files answer 404 without
 * the signature from the search result, or with one that has grown old.
 * `how` tells what was needed: "ok" or "renewed".
 */
export function resolve(creds, target) {
  return playCache.wrap(`${accountId(creds)}|${target.file}|${target.sig}`, async () => {
    try {
      return { url: await follow(creds, target), how: 'ok' };
    } catch (error) {
      if (!(error instanceof Missing)) throw error;
      const sig = await freshSignature(creds, target).catch(() => '');
      if (!sig || sig === target.sig) throw error;
      try {
        return { url: await follow(creds, { ...target, sig }), how: 'renewed' };
      } catch (again) {
        // Refused even with a fresh signature: the file is gone, so stop listing it.
        if (again instanceof Missing) presence.set(target.file.replace(/\.[^.]+$/, ''), false);
        throw again;
      }
    }
  });
}
