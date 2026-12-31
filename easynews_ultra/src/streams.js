import { Cache } from './cache.js';
import { PAGE_SIZE, checkFiles, known, search } from './easynews.js';
import { lookup } from './meta.js';
import { episodeTag, hasTitle, matchFile, missingYear } from './match.js';

const pad = n => String(n).padStart(2, '0');
const pad3 = n => String(n).padStart(3, '0');

/** Easynews treats | as OR and quotes as a phrase; other operators must go. */
const phrase = title => `"${title.replace(/['’`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}"`;

/** "Don't" is posted as "Dont" and "Don.t"; "Spider-Man" as "Spider.Man" and "SpiderMan". */
function spellings(title) {
  const base = /['’`´]/.test(title) ? [title, title.replace(/['’`´]/g, ' ')] : [title];
  return base.flatMap(t => (/\b\p{L}{1,6}-\p{L}{2,8}\b/u.test(t) ? [t, t.replace(/(\b\p{L}{1,6})-(\p{L}{2,8}\b)/gu, '$1$2')] : [t]));
}

function anyOf(terms) {
  const list = [...new Set(terms)];
  return list.length > 1 ? `(${list.join(' | ')})` : list[0];
}

const MAX_TITLES = 8;
const CHECK_FILES = Number(process.env.CHECK_FILES ?? 20);
/** With this many files in the first language, the extra searches are not needed. */
const ENOUGH = 20;

const LANG_QUERY = {
  de: '(German | Deutsch)',
  fr: '(French | TrueFrench | VFF | VF)',
  es: '(Spanish | Castellano | Latino)',
  it: '(Italian | ITA)',
  nl: '(Dutch | NL)',
  pt: '(Portuguese | Dublado)',
  pl: '(Polish | Lektor | PLDUB)',
  ru: '(Russian | RUS)',
  tr: '(Turkish | Turkce)',
  cs: '(Czech | CZ)',
  hu: '(Hungarian | HUN)',
  ro: '(Romanian | RO)',
};

/**
 * "Harry Potter 1 Der Stein der Weisen" does not contain the phrase "Harry Potter und der
 * Stein der Weisen". So titles with a joint are also searched by their main words, in any order.
 */
function looseQueries(want) {
  const small = /^(?:the|a|an|of|der|die|das|des|dem|den|ein|eine|und|and|et|y|e|von|im|in|le|la|les|el|il)$/i;
  const joint = /(?:\s(?:und|and|et|y|e|&)\s|:|\s[–—-]\s)/i;
  return (want.localTitles ?? []).filter(t => joint.test(t)).slice(0, 2)
    .map(t => phrase(t).slice(1, -1).split(' ').filter(w => !small.test(w)))
    .filter(w => w.length >= 3)
    .map(w => ({ text: w.join(' '), field: 'fil', extra: true }));
}

function phraseGroup(rawTitles, limit = MAX_TITLES) {
  const seen = new Set();
  const names = [];
  for (const title of rawTitles) {
    const forms = title.includes('&') ? [title.replace(/&/g, ' '), title.replace(/&/g, 'and')] : [title];
    for (const f of forms.flatMap(spellings)) {
      const p = phrase(f);
      const key = p.toLowerCase();
      if (p.length > 3 && !seen.has(key)) {
        seen.add(key);
        names.push(p);
      }
    }
  }
  // "Die Matrix" adds nothing when "Matrix" is searched as well.
  const inner = names.map(n => n.slice(1, -1).toLowerCase());
  const needed = names.filter((_, i) => !inner.some((other, j) => j !== i && other !== inner[i] && ` ${inner[i]} `.includes(` ${other} `)));
  return anyOf(needed.slice(0, limit));
}

/**
 * Returns [{ text, field, extra }]. `field` is gps (everything) or fil (file names only).
 * `extra` searches only run if the others find too little.
 */
export function buildQueries(want, languages = []) {
  const titles = phraseGroup(want.titles);
  const langTag = LANG_QUERY[languages[0]];
  const langExtra = langTag ? [{ text: `${titles} ${langTag}`, field: 'gps', extra: true }] : [];
  if (want.type === 'movie') {
    const prefixExtra = want.year && want.prefixTitles?.length ? [{ text: `${phraseGroup(want.prefixTitles)} ${want.year}`, field: 'gps', extra: true }] : [];
    // Without a year the poster name would match too ("John_Matrix"), so only file names count.
    return [...(want.year ? [{ text: `${titles} ${want.year}`, field: 'gps' }] : []), { text: titles, field: 'fil' }, ...looseQueries(want), ...prefixExtra, ...langExtra];
  }
  // Only single words work inside a second OR group; phrases make Easynews ignore the group.
  const { season: s, episode: e, absolute } = want;
  const sTags = [`S${pad(s)}E${pad(e)}`];
  if (want.anime) {
    if (absolute && (s > 1 || absolute !== e)) {
      sTags.push(`S01E${pad(absolute)}`, `S01E${pad3(absolute)}`, `S${pad(s)}E${pad(absolute)}`, `S${pad(s)}E${pad3(absolute)}`);
    } else if (e < 100) {
      sTags.push(`S${pad(s)}E${pad3(e)}`);
    }
  }
  const other = [`${s}x${pad(e)}`];
  if (s < 10 && (want.anime || languages.length)) other.push(`0${s}x${pad(e)}`);
  if (s === 1) other.push(`E${pad(e)}`); // old series are often posted without a season
  if (want.anime) {
    for (const n of [absolute, s === 1 ? e : undefined]) {
      if (n) other.push(pad(n), `E${pad(n)}`, `E${pad3(n)}`);
    }
  }
  const animeFil = [];
  if (want.anime) {
    const filNums = [];
    for (const n of [absolute, s === 1 ? e : undefined]) {
      if (n) filNums.push(pad3(n), `E${pad3(n)}`, pad(n));
    }
    if (filNums.length) animeFil.push({ text: `${titles} ${anyOf(filNums)}`, field: 'fil' });
    if (want.seasonTitles?.length) {
      const seasonGroup = phraseGroup(want.seasonTitles, 4);
      const seasonNums = [`S${pad(s)}E${pad(e)}`, `S01E${pad(e)}`, `E${pad(e)}`, pad(e)];
      if (absolute) seasonNums.push(pad(absolute), pad3(absolute), `E${pad(absolute)}`);
      if (seasonGroup) animeFil.push({ text: `${seasonGroup} ${anyOf(seasonNums)}`, field: 'gps' });
    }
  }
  // Miniseries are often posted as "Merlin.Episode.1.1998" or "Merlin.1998.Part.1".
  const miniseries = s === 1 && want.onlySeason && want.year && want.endYear === want.year
    ? [{ text: `${titles} ${want.year} (Episode | Part | Teil | Folge)`, field: 'gps' }] : [];
  return [{ text: `${titles} ${anyOf(sTags)}`, field: 'gps' }, { text: `${titles} ${anyOf(other)}`, field: 'gps' }, ...animeFil, ...miniseries, ...langExtra];
}

/** Reads on only while the end of a page still brings usable files. */
async function searchDeep(creds, { text, field }, want, maxPages) {
  const files = [];
  let first;
  for (let page = 1; page <= maxPages; page++) {
    const result = await search(creds, text, { page, field });
    first ??= result;
    files.push(...result.items.map(i => ({ ...i, fetched: result.fetched })));
    const tail = result.items.slice(-Math.ceil(PAGE_SIZE / 5));
    if (page >= result.pages || !tail.some(f => matchFile(f, want).ok)) break;
  }
  return { files, total: first.total, farm: first.farm, port: first.port };
}

export function resolution({ width, height, name }) {
  if (width || height) {
    if (width >= 2800 || height >= 1700) return '2160p';
    if (width >= 1700 || height >= 900) return '1080p';
    if (width >= 1100 || height >= 650) return '720p';
    if (height >= 540) return '576p';
    return '480p';
  }
  const m = /\b(2160|1080|720|576|480)[pi]\b/i.exec(name);
  return m ? `${m[1]}p` : /\b(?:4k|uhd)\b/i.test(name) ? '2160p' : '480p';
}

const LANG = {
  de: ['ger', 'deu', 'de'], en: ['eng', 'en'], fr: ['fre', 'fra', 'fr'], es: ['spa', 'es'], it: ['ita', 'it'],
  nl: ['dut', 'nld', 'nl'], pt: ['por', 'pt'], pl: ['pol', 'pl'], ru: ['rus', 'ru'], ja: ['jpn', 'ja'], ko: ['kor', 'ko'],
  zh: ['chi', 'zho', 'zh'], sv: ['swe', 'sv'], da: ['dan', 'da'], no: ['nor', 'nob', 'no'], fi: ['fin', 'fi'],
  tr: ['turkish', 'tur', 'tr'], cs: ['cze', 'ces', 'cs'], hu: ['hun', 'hu'], ar: ['ara', 'ar'], hi: ['hin', 'hi'], uk: ['ukr', 'uk'], el: ['gre', 'ell', 'el'], ro: ['rum', 'ron', 'ro'], he: ['heb', 'he'], th: ['tha', 'th'],
};
const TO2 = new Map(Object.entries(LANG).flatMap(([two, all]) => all.map(c => [c, two])));
const two = codes => [...new Set(codes.map(c => TO2.get(c) ?? c).filter(c => c && c !== 'und' && c !== 'zxx' && /^[a-z]{2,3}$/.test(c)))];

const NAME_LANG = Object.entries({
  de: 'german|deutsch|staffel', en: 'english|englisch', fr: 'french|truefrench|vff|vfq|vfi|vf2', es: 'spanish|castellano', it: 'italian|ita',
  nl: 'dutch', pt: 'portuguese|dublado', pl: 'polish|pldub|lektor', ru: 'russian|rus', ja: 'japanese', ko: 'korean',
  zh: 'chinese|mandarin|cantonese', sv: 'swedish', da: 'danish', no: 'norwegian', fi: 'finnish', tr: 'turkish', cs: 'czech',
  hu: 'hungarian', ar: 'arabic', hi: 'hindi', uk: 'ukrainian|ukr', el: 'greek', ro: 'romanian', he: 'hebrew', th: 'thai',
}).map(([code, all]) => [code, new RegExp(`(?<!\\bsub(?:s|bed|titles?|titled)?[\\s:._-]*)\\b(?:${all})\\b(?![\\s._-]*sub(?:s|bed|titles?|titled)?\\b)`, 'i')]);

/**
 * Tracks are often labelled wrong or not at all, so the release name adds to them.
 * Words of the title itself do not count: "The Italian Job" says nothing about the audio.
 */
export function languagesOf(file, label, titles = []) {
  const audio = two(file.audio);
  let text = label.replace(/[._]/g, ' ');
  for (const title of titles.flatMap(spellings)) {
    const clean = title.replace(/['’`´]/g, '');
    if (!NAME_LANG.some(([, re]) => re.test(clean))) continue;
    const parts = clean.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    text = text.replace(new RegExp(parts.join('[^\\p{L}\\p{N}]+'), 'giu'), ' ');
  }
  for (const [code, re] of NAME_LANG) if (!audio.includes(code) && re.test(text)) audio.push(code);
  return audio;
}

/**
 * For "hide files that are only in other languages". Releases without any language in
 * their name are in English as a rule. They only stay for users of English, for titles
 * made in a chosen language, or if the title in the name is the one in that language.
 */
export function inChosenLanguage(file, config, want) {
  if (file.languages.length) return file.languages.some(l => config.languages.includes(l));
  return config.languages.includes('en') || Boolean(want.originalIsChosen || want.incomplete) || [file.label, file.name].some(n => hasTitle(n, want.ownForms ?? []));
}

export function details(label, file) {
  const t = label.replace(/[._]/g, ' ');
  const source = /\bremux\b/i.test(t) || /(?:bd|uhd)remux/i.test(t) ? 'REMUX'
    : /\b(?:blu-?ray|uhdbd|bdrip|brrip|bdmux|bd)\b/i.test(t) ? 'BluRay'
    : /\bweb-?dl\b/i.test(t) ? 'WEB-DL' : /\bweb-?rip\b/i.test(t) ? 'WEBRip' : /\bweb\b/i.test(t) ? 'WEB'
    : /\bhdtv\b/i.test(t) ? 'HDTV' : /\bdvd(?:rip|r|5|9)?\b/i.test(t) ? 'DVD'
    : /\b(?:cam|telesync|hdcam|hdts)\b/i.test(t) ? 'CAM' : '';
  const hdr = [/\b(?:dv|dovi|dolby ?vision)\b/i.test(t) && 'DV', /\bhdr10(?:\+|plus|p\b)/i.test(t) ? 'HDR10+' : /\bhdr(?:10)?\b/i.test(t) ? 'HDR' : /\bhlg\b/i.test(t) && 'HLG'].filter(Boolean).join('/');
  const v = file.vcodec;
  const video = /HEVC|H265|HVC/.test(v) ? 'HEVC' : /AV1|AV01/.test(v) ? 'AV1' : /264|AVC/.test(v) ? 'H.264' : v && v !== 'UNKNOWN' ? v : '';
  const a = file.acodec;
  let audio = { DCA: 'DTS', EAC3: 'DD+', AC3: 'DD', MPG123: 'MP3', UNKNOWN: '' }[a] ?? a;
  if (/\batmos\b/i.test(t)) audio += ' Atmos';
  return { source, hdr, video, audio: audio.trim() };
}

const gb = bytes => (bytes >= 1e9 ? `${(bytes / 1073741824).toFixed(1)} GB` : `${Math.round(bytes / 1048576)} MB`);
const clock = s => (s >= 3600 ? `${Math.floor(s / 3600)}h${pad(Math.floor((s % 3600) / 60))}` : `${Math.round(s / 60)} min`);
const age = ts => {
  const days = Math.max(0, Math.floor((Date.now() / 1000 - ts) / 86400));
  return days > 730 ? `${Math.floor(days / 365)}y` : `${days}d`;
};
const RES = ['2160p', '1080p', '720p', '576p', '480p'];

/**
 * The chosen languages always come first, in the chosen order. Then files without
 * language information, then all other languages. `sort` orders within each block.
 */
function compare(config) {
  const lang = f => {
    const ranks = f.languages.map(l => config.languages.indexOf(l)).filter(i => i >= 0);
    return ranks.length ? Math.min(...ranks) : f.languages.length ? 99 : 50;
  };
  const by = {
    language: (a, b) => lang(a) - lang(b),
    quality: (a, b) => RES.indexOf(a.res) - RES.indexOf(b.res),
    size: (a, b) => b.size - a.size,
    date: (a, b) => b.posted - a.posted,
  };
  const order = { quality: ['quality', 'size'], size: ['size'], date: ['date', 'quality'] }[config.sort];
  const steps = ['language', ...order].map(k => by[k]);
  return (a, b) => {
    for (const step of steps) {
      const d = step(a, b);
      if (d) return d;
    }
    return 0;
  };
}

const FLAGS = { de: '🇩🇪', en: '🇬🇧', fr: '🇫🇷', es: '🇪🇸', it: '🇮🇹', nl: '🇳🇱', pt: '🇵🇹', pl: '🇵🇱', ru: '🇷🇺', ja: '🇯🇵', ko: '🇰🇷', zh: '🇨🇳', sv: '🇸🇪', da: '🇩🇰', no: '🇳🇴', fi: '🇫🇮', tr: '🇹🇷', cs: '🇨🇿', hu: '🇭🇺', ar: '🇸🇦', hi: '🇮🇳', uk: '🇺🇦', el: '🇬🇷', ro: '🇷🇴', he: '🇮🇱', th: '🇹🇭' };
const flagged = code => [code.toUpperCase(), FLAGS[code]].filter(Boolean).join(' ');

/** "⭐ DE 🇩🇪 · ⭐ EN 🇬🇧 · RU 🇷🇺": chosen languages first and marked. AIOStreams reads the flags. */
function languageLine(found, chosen) {
  const mine = chosen.filter(l => found.includes(l)).map(l => `⭐ ${flagged(l)}`);
  return [...mine, ...found.filter(l => !chosen.includes(l)).map(flagged)].join(' · ');
}

/** Same name and same size: a repost of the identical file. Prefer one not known to be gone. */
function unique(files) {
  const seen = new Set();
  const ordered = [...files.filter(f => known(f) !== false), ...files.filter(f => known(f) === false)];
  return ordered.filter(f => {
    const keys = [f.hash, `${f.label.toLowerCase()}|${f.size}`];
    if (keys.some(k => seen.has(k))) return false;
    keys.forEach(k => seen.add(k));
    return true;
  });
}

/** Which list a file was shown in, to find a replacement when it turns out to be gone. */
const lists = new Cache({ max: 20_000, ttl: 24 * 3_600_000 });
const bestLanguage = (file, chosen) => chosen.find(l => file.languages.includes(l));

/**
 * The most similar files of the same film or episode: same language, same resolution
 * (otherwise the next lower one), and about the same size.
 */
export function replacements(hash, chosen) {
  const list = lists.get(hash) ?? [];
  const file = list.find(f => f.hash === hash);
  if (!file) return { file: undefined, others: [] };
  const language = bestLanguage(file, chosen) ?? file.languages[0];
  const same = list.filter(f => f !== file && known(f) !== false && (language ? f.languages.includes(language) : !f.languages.length));
  const score = f => {
    const step = RES.indexOf(f.res) - RES.indexOf(file.res);
    const size = Math.abs(Math.log((f.size || 1) / (file.size || 1)));
    // Among files of similar size one that is known to work wins.
    return (step < 0 ? 5 - step * 10 : step * 10) + Math.min(size, 4) - (known(f) ? 0.2 : 0);
  };
  return { file, others: same.map(f => [score(f), f]).sort((a, b) => a[0] - b[0]).map(x => x[1]) };
}

/** Search, match, filter and sort. `report` receives numbers for the test page. */
export async function findFiles(config, type, id, report = {}) {
  const started = Date.now();
  const want = await lookup(type, id, config.languages);
  report.title = want.name;
  report.incomplete = want.incomplete;
  report.titles = want.titles.slice(0, MAX_TITLES);
  report.metaMs = Date.now() - started;

  const queries = buildQueries(want, config.languages);
  const allTitles = [...want.titles, ...(want.seasonTitles ?? [])];
  const pages = Number(process.env.MAX_PAGES) || 3;
  const settled = [];
  const rejected = {};
  const read = new Set();
  const matched = [];
  const fits = f => config.qualities.includes(f.res) && !(config.maxSizeGB && f.size > config.maxSizeGB * 1073741824);
  const run = async list => {
    const results = await Promise.allSettled(list.map(q => searchDeep(config, q, want, q === queries[0] ? pages : 1)));
    results.forEach((result, i) => settled.push({ ...result, query: list[i].text }));
    for (const { files, farm, port } of results.flatMap(r => r.value ?? [])) {
      for (const file of files) {
        if (read.has(file.hash)) continue;
        read.add(file.hash);
        const m = matchFile(file, want);
        if (!m.ok) {
          rejected[m.why] = (rejected[m.why] ?? 0) + 1;
          continue;
        }
        matched.push({ ...file, farm, port, label: m.label, via: m.via, year: missingYear(m.via === 'subject' ? m.label : file.name, file.seconds, want), res: resolution(file), languages: languagesOf(file, `${m.label} ${file.name} ${file.subject}`, allTitles) });
      }
    }
  };
  await run(queries.filter(q => !q.extra));
  const extra = queries.filter(q => q.extra);
  if (extra.length) {
    const found = unique(matched).filter(f => known(f) !== false && f.languages.includes(config.languages[0]) && fits(f)).length;
    if (found < ENOUGH) await run(extra);
  }
  if (!settled.some(s => s.status === 'fulfilled')) throw settled[0].reason;
  report.queries = settled.map(s => ({ query: s.query, total: s.value?.total ?? null, error: s.reason?.message }));
  report.searchMs = Date.now() - started - report.metaMs;

  const all = unique(matched);
  const wanted = all.filter(f => {
    if (!fits(f)) return false;
    if (config.languageOnly && !inChosenLanguage(f, config, want)) {
      rejected['other-language'] = (rejected['other-language'] ?? 0) + 1;
      return false;
    }
    return true;
  }).sort(compare(config));

  const checkStarted = Date.now();
  const budget = Number(process.env.CHECK_MS ?? 4000);
  // Only the first chosen language is checked in advance, everything else when it is played.
  const inAdvance = budget > 0 ? wanted.filter(f => known(f) !== false && f.languages.includes(config.languages[0])).slice(0, CHECK_FILES) : [];
  // AIOStreams gives up after 7 seconds, so a slow search leaves less time for the check.
  await checkFiles(config, inAdvance, Math.max(Math.min(budget, 6000 - (checkStarted - started)), Math.min(budget, 800)));
  report.checkMs = Date.now() - checkStarted;
  const gone = wanted.filter(f => known(f) === false);
  if (gone.length) rejected.gone = gone.length;

  const count = {};
  const shown = wanted.filter(f => known(f) !== false).filter(f => {
    count[f.res] = (count[f.res] ?? 0) + 1;
    return !config.perQuality || count[f.res] <= config.perQuality;
  });
  for (const f of shown) lists.set(f.hash, shown);
  report.unchecked = inAdvance.filter(f => known(f) === undefined).length;
  Object.assign(report, { read: read.size, matched: all.length, shown: shown.length, rejected, perQuality: count, totalMs: Date.now() - started });
  const summary = {};
  for (const f of shown) {
    const l = bestLanguage(f, config.languages) ?? (f.languages.length ? 'other' : '?');
    (summary[l] ??= {})[f.res] = (summary[l][f.res] ?? 0) + 1;
  }
  console.log(`${id} "${want.name}": ${read.size} read, ${all.length} matching, ${gone.length} gone, ${report.unchecked} unchecked, ${shown.length} shown, search ${report.searchMs} ms, check ${report.checkMs} ms, ${JSON.stringify(summary)}`);
  return { want, files: shown };
}

const IN_NAME = /(?:^|[^a-z0-9])(?:\d{3,4}[pi]|\d{3,4}x\d{3,4}|[48]k|uhd|fhd|(?<!dts[- ._])hd)(?![a-z0-9])/i;

/**
 * AIOStreams reads resolution and year from file and folder names only. What Easynews
 * itself knows is passed on as a folder name if the file name does not contain it.
 */
function folderName(file, stem) {
  const extra = [file.year, (file.width || file.height) && !IN_NAME.test(stem) && file.res].filter(Boolean);
  return extra.length ? `${stem} ${extra.join(' ')}` : undefined;
}

export function toStream(file, base, chosen = []) {
  const d = details(`${file.label} ${file.name}`, file);
  const line = (...parts) => parts.filter(Boolean).join(' · ');
  const mbit = file.seconds ? `${((file.size * 8) / file.seconds / 1e6).toFixed(1)} Mbit/s` : '';
  const subs = two(file.subs).map(l => l.toUpperCase());
  const path = [file.farm, file.port, file.sig || '-', file.hash + file.ext, file.name + file.ext].map(encodeURIComponent).join('/');
  const stem = file.via === 'subject' ? file.label : file.name;
  const filename = stem + file.ext;
  return {
    name: `Easynews Ultra\n${file.res === '2160p' ? '4K' : file.res}${d.hdr ? ` ${d.hdr}` : ''}`,
    description: [
      `📄 ${filename}`,
      line(d.source, d.video, d.audio) && `🎬 ${line(d.source, d.video, d.audio)}`,
      `🌐 ${languageLine(file.languages, chosen) || '?'}${subs.length ? ` · 💬 ${subs.slice(0, 6).join(' ')}${subs.length > 6 ? ` +${subs.length - 6}` : ''}` : ''}`,
      `📦 ${line(gb(file.size), mbit, file.seconds && `⏱ ${clock(file.seconds)}`, file.posted && `📅 ${age(file.posted)}`)}`,
    ].filter(Boolean).join('\n'),
    url: `${base}/play/${path}`,
    behaviorHints: {
      notWebReady: true,
      filename,
      folderName: folderName(file, stem),
      service: 'easynews', // for AIOStreams: playable at once, nothing to be cached first
      cached: true,
      videoSize: file.size || undefined,
      bingeGroup: ['easynews-ultra', file.res, d.source, d.video, file.languages[0]].filter(Boolean).join('|'),
    },
  };
}
export { episodeTag };
