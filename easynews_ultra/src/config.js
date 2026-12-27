import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULTS = {
  languages: ['de', 'en'], // preferred audio languages, best first
  languageOnly: false, // hide files that are known to be in other languages only
  sort: 'quality', // after the language: quality | size | date
  qualities: ['2160p', '1080p', '720p', '576p', '480p'],
  perQuality: 50, // 0 = unlimited
  maxSizeGB: 0, // 0 = unlimited
  ui: 'en',
};

const SORTS = ['quality', 'size', 'date'];

/** The key for the links could not be read or saved, for example in a folder without write access. */
export class StorageError extends Error {}

let key;
/** The key comes from SECRET, or is generated once and kept in DATA_DIR. */
export function secret() {
  if (key) return key;
  let raw = process.env.SECRET;
  if (!raw) {
    const dir = process.env.DATA_DIR || 'data';
    const file = join(dir, 'secret.key');
    try {
      if (existsSync(file)) raw = readFileSync(file, 'utf8').trim();
      if (!raw) { // no file yet, or an empty one from a full disk
        raw = randomBytes(32).toString('hex');
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, raw, { mode: 0o600 });
      }
    } catch (error) {
      throw new StorageError(`Cannot read or write ${file} (${error.code}). Set SECRET to a long random text, or make the folder writable for user id ${process.getuid?.() ?? 'of this process'}.`);
    }
  }
  key = createHash('sha256').update(raw).digest();
  return key;
}

const num = (v, max) => Math.min(Math.max(Number(v) || 0, 0), max);

export function normalizeConfig(c = {}) {
  const languages = (Array.isArray(c.languages) ? c.languages : DEFAULTS.languages)
    .filter(l => typeof l === 'string' && /^[a-z]{2}$/.test(l)).slice(0, 6);
  const qualities = (Array.isArray(c.qualities) ? c.qualities : DEFAULTS.qualities)
    .filter(q => DEFAULTS.qualities.includes(q));
  return {
    username: String(c.username ?? '').trim().slice(0, 200),
    password: String(c.password ?? '').slice(0, 200),
    languages,
    languageOnly: c.languageOnly === true,
    sort: SORTS.includes(c.sort) ? c.sort : DEFAULTS.sort,
    qualities: qualities.length ? qualities : DEFAULTS.qualities,
    perQuality: Math.round(num(c.perQuality ?? DEFAULTS.perQuality, 500)),
    maxSizeGB: num(c.maxSizeGB, 500),
    ui: c.ui === 'de' ? 'de' : 'en',
  };
}

export function sealConfig(config) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(normalizeConfig(config)), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** Returns null for anything that this server did not create. */
export function openConfig(token) {
  try {
    const raw = Buffer.from(token, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', secret(), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    return normalizeConfig(JSON.parse(text));
  } catch {
    return null;
  }
}
