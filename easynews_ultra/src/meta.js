import { Cache } from './cache.js';
import { looseForms, titleForms, words } from './match.js';

const DAY = 86_400_000;
const cache = new Cache({ max: 2000, ttl: 7 * DAY });
const UA = 'easynews-ultra (https://github.com/consti75/easynews-ultra)';

export class NotFound extends Error {}

async function getJson(url, timeout = 6000, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

async function wikidata(query) {
  const url = `https://query.wikidata.org/sparql?${new URLSearchParams({ query })}`;
  const headers = { Accept: 'application/sparql-results+json' };
  const json = await getJson(url, 2500, headers).catch(() => getJson(url, 3500, headers));
  return json.results.bindings;
}

const TITLE_LANGS = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'da', 'no', 'nb', 'fi', 'tr', 'cs', 'hu', 'ro', 'mul'];

/** Translated titles, original title, aliases, named seasons and manga adaptations. Free, no API key. */
function translations(imdb) {
  return cache.wrap(`wd:${imdb}`, async () => {
    const langs = TITLE_LANGS.map(l => `"${l}"`).join(',');
    const rows = await wikidata(`SELECT ?t (LANG(?t) AS ?l) ?k ?o WHERE { ?i wdt:P345 "${imdb}".
      { ?i rdfs:label ?t BIND("label" AS ?k) FILTER(LANG(?t) IN (${langs})) } UNION
      { ?i skos:altLabel ?t BIND("alias" AS ?k) FILTER(LANG(?t) IN (${langs})) } UNION
      { ?i wdt:P1476 ?t BIND("original" AS ?k) } UNION
      { ?s p:P179 ?st; wdt:P31/wdt:P279* wd:Q3464665. ?st ps:P179 ?i; pq:P1545 ?o
        { ?s rdfs:label ?t BIND("slabel" AS ?k) FILTER(LANG(?t) IN (${langs})) } UNION
        { ?s skos:altLabel ?t BIND("salias" AS ?k) FILTER(LANG(?t) IN (${langs})) } } UNION
      { ?i wdt:P144 ?m. ?m wdt:P31/wdt:P279* wd:Q8274
        { ?m rdfs:label ?t BIND("manga" AS ?k) FILTER(LANG(?t) IN (${langs})) } UNION
        { ?m skos:altLabel ?t BIND("manga" AS ?k) FILTER(LANG(?t) IN (${langs})) } } }`);
    return rows.map(r => ({
      title: r.t.value,
      lang: r.l.value === 'nb' ? 'no' : r.l.value,
      kind: r.k.value,
      season: Number(r.o?.value) || undefined,
    }));
  });
}

const cinemeta = (type, imdb, timeout) => cache.wrap(`cm:${imdb}`, async () => {
  const { meta } = await getJson(`https://v3-cinemeta.strem.io/meta/${type}/${imdb}.json`, timeout);
  if (!meta?.name) throw new NotFound(imdb);
  return meta;
}, () => DAY);

const imdbSuggest = (type, imdb) => cache.wrap(`im:${imdb}`, async () => {
  const json = await getJson(`https://v2.sg.media-imdb.com/suggestion/t/${imdb}.json`);
  const hit = json.d?.find(x => x.id === imdb);
  if (!hit) throw new NotFound(imdb);
  return { name: hit.l, year: String(hit.y ?? ''), videos: [] };
}, () => DAY);

const kitsu = id => cache.wrap(`kt:${id}`, async () => {
  const { meta } = await getJson(`https://anime-kitsu.strem.fun/meta/series/kitsu:${id}.json`);
  if (!meta?.name) throw new NotFound(id);
  return meta;
}, () => DAY);

async function tmdbToImdb(type, id) {
  const prop = type === 'series' ? 'P4983' : 'P4947';
  const rows = await cache.wrap(`tm:${type}:${id}`, () => wikidata(`SELECT ?x WHERE { ?i wdt:${prop} "${id}"; wdt:P345 ?x } LIMIT 1`));
  if (!rows.length) throw new NotFound(`tmdb:${id}`);
  return rows[0].x.value;
}

/** First and last year. A single year means that it ended in the same year, unless there are more seasons. */
function period(meta) {
  const text = String(meta.releaseInfo ?? meta.year ?? '');
  const years = text.match(/\d{4}/g)?.map(Number) ?? [];
  const seasons = new Set((meta.videos ?? []).map(v => v.season).filter(s => s > 0));
  const single = /^\s*\d{4}\s*$/.test(text) && seasons.size === 1;
  return { year: years[0], endYear: years[1] ?? (single ? years[0] : undefined) };
}

const episodeOf = (meta, season, episode) => (meta.videos ?? []).find(v => v.season === season && (v.episode ?? v.number) === episode);
const isAnime = meta => /japan/i.test(meta?.country ?? '') && (meta?.genres ?? meta?.genre ?? []).some(g => /animation|anime/i.test(g));

/** Duplicate IMDb entries for localized anime dubs share TVDB ids, air dates or overlapping run years. */
export function sameShow(base, other, season, episode) {
  const tvdb = new Set((base.videos ?? []).map(v => v.tvdb_id).filter(Boolean));
  if (tvdb.size && (other.videos ?? []).some(v => tvdb.has(v.tvdb_id))) return true;
  const airA = episodeOf(base, season, episode)?.firstAired?.slice(0, 10);
  const airB = episodeOf(other, season, episode)?.firstAired?.slice(0, 10);
  if (airA && airA === airB) return true;
  if (isAnime(base) && isAnime(other)) {
    const a = period(base);
    const b = period(other);
    if (a.year && b.year && a.year <= (b.endYear ?? 2100) && b.year <= (a.endYear ?? 2100)) return true;
  }
  return false;
}

/** Extra information must not hold up the list. It goes on loading for the next time. */
const within = (ms, promise, otherwise) => Promise.race([promise.catch(() => otherwise), new Promise(r => setTimeout(r, ms, otherwise).unref())]);

/** Other series with exactly the same name, for example "Merlin" from 1998 and from 2008. */
async function namesakes(base, imdb, season, episode) {
  const id = words(base.name).join(' ');
  if (!id) return [];
  const found = await cache.wrap(`ns:${id}`, async () => {
    const { metas = [] } = await getJson(`https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(base.name)}.json`, 2500);
    return metas.filter(m => words(m.name).join(' ') === id && /\d{4}/.test(m.releaseInfo ?? '')).map(m => m.id);
  });
  const metas = await Promise.all(found.filter(x => x !== imdb).slice(0, 4).map(x => cinemeta('series', x, 2500).catch(() => null)));
  return metas.filter(m => m && !sameShow(base, m, season, episode)).map(m => {
    const video = episodeOf(m, season, episode);
    return { ...period(m), seconds: validSeconds(m.runtime, 5), hasEpisode: m.videos?.length ? Boolean(video) : undefined, episodeTitle: video?.name ?? video?.title };
  }).filter(n => n.year);
}

const minutes = text => {
  const h = /(\d+)\s*h/.exec(text ?? '')?.[1];
  const m = /(\d+)\s*m/.exec(text ?? '')?.[1];
  return (+h || 0) * 60 + (+m || 0);
};
const validSeconds = (text, minMinutes = 5) => {
  const mins = minutes(text);
  return mins >= minMinutes ? mins * 60 : undefined;
};

const latin = title => /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{Z}]+$/u.test(title);

/** Orders titles by usefulness: main title, original, the user's languages, the rest. */
export function pickTitles(main, rows, languages) {
  const rank = r => {
    const mine = languages.indexOf(r.lang);
    if (r.kind === 'original') return 0;
    if (r.kind === 'label') return mine >= 0 ? 1 + mine : r.lang === 'en' ? 1 : 20;
    return mine >= 0 ? 10 + mine : r.lang === 'en' || r.lang === 'mul' ? 18 : 40;
  };
  const seen = new Set();
  const out = [];
  for (const row of [{ title: main }, ...[...rows].sort((a, b) => rank(a) - rank(b))]) {
    const title = row.title.replace(/\s*\([^)]*\)\s*$/, '') || row.title; // "Shingeki no Kyojin (anime)"
    const id = words(title).join('');
    // Initials such as "LCDP" or "AoT" match far too much.
    if (!latin(title) || !id || seen.has(id) || (id.length < 5 && title !== main && row.kind === 'alias')) continue;
    seen.add(id);
    out.push(title);
  }
  return out;
}

/** Titles that prove a chosen language: not the main, English or original title, nor the beginning of one. */
export function ownTitles(main, rows, languages) {
  const id = t => words(t).join('');
  const others = [main, ...rows.filter(r => !languages.includes(r.lang) && (r.lang === 'en' || r.kind === 'original')).map(r => r.title)].map(id);
  return rows.filter(r => languages.includes(r.lang) && latin(r.title) && id(r.title).length >= 5 && !others.some(o => o.startsWith(id(r.title)))).map(r => r.title);
}

const GENERIC_SEASON = /(?:^|[^\p{L}\p{N}])(?:season|staffel|saison|temporada|stagione|seizoen|sezon|sezonul|sezonu|säsong|sæson|sesong|kausi|évad|řada|anexo|episodios|épisodes|episodes|episodenliste)(?=$|[^\p{L}\p{N}])/iu;
const FINAL_SEASON = /(?:^|[^\p{L}\p{N}])(?:final\s+season|temporada\s+final)(?=$|[^\p{L}\p{N}])/iu;

/** Season-specific titles such as "Sailor Moon S" or "Attack on Titan: The Final Season". */
export function pickSeasonTitles(baseName, titles, seasonRows, season, languages, anime) {
  if (!(season > 0) || !seasonRows.length) return { seasonTitles: [], seasonForms: [] };
  const mainIds = new Set(titles.map(t => words(t).join('')));
  const rows = seasonRows
    .filter(r => r.season === season && !(GENERIC_SEASON.test(r.title) && !FINAL_SEASON.test(r.title)))
    .map(r => ({ ...r, kind: r.kind === 'slabel' ? 'label' : 'alias' }));
  const raw = pickTitles(baseName, rows, languages).slice(1).filter(t => !mainIds.has(words(t).join('')));
  const seasonTitles = [];
  for (const t of raw) {
    seasonTitles.push(t);
    const split = t.replace(/([a-z])([A-Z])\b/g, '$1 $2');
    if (split !== t && !seasonTitles.includes(split)) seasonTitles.push(split);
  }
  const expanded = [...seasonTitles];
  const baseWords = words(baseName).join(' ');
  const prefixRe = baseName ? new RegExp(`^${baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[:,-]?\\s+(.+)$`, 'i') : null;
  if (prefixRe && baseWords) {
    const targets = titles.filter((t, i) => {
      const w = words(t).join(' ');
      return w !== baseWords && (w.endsWith(` ${baseWords}`) || (anime && i < 4));
    });
    for (const st of seasonTitles) {
      const suffix = prefixRe.exec(st)?.[1];
      if (suffix) for (const t of targets) expanded.push(`${t} ${suffix}`);
    }
  }
  if (anime) {
    for (const st of seasonTitles) {
      for (const part of st.split(/\s*:\s+/).slice(1)) {
        if (words(part).length >= 2 && words(part).join('').length >= 8 && !mainIds.has(words(part).join(''))) expanded.push(part);
      }
    }
  }
  return { seasonTitles, seasonForms: titleForms(expanded) };
}

const country = c => ({ 'united states': 'us', usa: 'us', 'united kingdom': 'uk', uk: 'uk' })[String(c ?? '').split(',')[0].trim().toLowerCase()];

/** Turns a Stremio id into everything needed for searching and matching. */
export async function lookup(type, id, languages = []) {
  const parts = id.split(':');
  let imdb;
  let base;
  let rows = [];
  let season;
  let episode;
  let anime = false;
  let incomplete = false;
  let others = [];

  if (parts[0] === 'kitsu') {
    base = await kitsu(parts[1]);
    anime = true;
    episode = type === 'movie' ? undefined : Number(parts[2] ?? 1);
    season = 1;
    const video = base.videos?.find(v => v.id === id);
    rows = (base.aliases ?? []).map(title => ({ title, lang: 'en', kind: 'label' }));
    if (/^tt\d+$/.test(base.imdb_id ?? '')) imdb = base.imdb_id;
    // Kitsu lists every season as its own show; the mapping gives the usual numbering.
    if (video?.imdbSeason) season = Number(video.imdbSeason);
    if (video?.imdbEpisode) episode = Number(video.imdbEpisode);
    if (imdb) rows.push(...await translations(imdb).catch(() => []));
  } else {
    if (parts[0] === 'tmdb') {
      imdb = await tmdbToImdb(type, parts[1]);
      [season, episode] = parts.slice(2).map(Number);
    } else {
      imdb = parts[0];
      [season, episode] = parts.slice(1).map(Number);
    }
    if (!/^tt\d+$/.test(imdb)) throw new NotFound(id);
    const info = cinemeta(type, imdb).catch(() => imdbSuggest(type, imdb));
    // Only needs the Cinemeta entry, so it does not wait for the translated titles.
    if (type === 'series' && episode >= 0 && season >= 0) {
      others = info.then(b => within(3000, namesakes(b, imdb, season, episode), [])).catch(() => []);
    }
    [base, rows] = await Promise.all([
      info,
      translations(imdb).catch(error => {
        console.error(`no translated titles for ${imdb}: ${error.message}`);
        incomplete = true;
        return [];
      }),
    ]);
    anime = isAnime(base);
  }

  if (type === 'series' && !(episode >= 0 && season >= 0)) throw new NotFound(id);
  const seasonRows = rows.filter(r => r.season > 0);
  const mangaRows = rows.filter(r => r.kind === 'manga');
  rows = rows.filter(r => !r.season && r.kind !== 'manga');
  const { year, endYear } = period(base);
  const own = episodeOf(base, season, episode);
  const regular = (base.videos ?? []).filter(v => v.season > 0)
    .sort((a, b) => a.season - b.season || (a.episode ?? a.number) - (b.episode ?? b.number));
  const position = regular.findIndex(v => v.season === season && (v.episode ?? v.number) === episode);
  const onlySeason = new Set(regular.map(v => v.season)).size <= 1;
  // "Beyblade G Revolution" is an alias of "Beyblade", but means a later season with its own numbers.
  const main = words(base.name).join(' ');
  if (anime && main) {
    for (const r of mangaRows) {
      const w = words(r.title).join(' ');
      if (` ${w} `.includes(` ${main} `) && !w.startsWith(`${main} `)) rows.push({ ...r, kind: 'alias' });
    }
  }
  if (type === 'series' && anime && !onlySeason) {
    rows = rows.filter(r => r.kind !== 'alias' || !words(r.title).join(' ').startsWith(`${main} `));
  }
  const titles = pickTitles(base.name, rows, languages);
  const { seasonTitles, seasonForms } = type === 'series' ? pickSeasonTitles(base.name, titles, seasonRows, season, languages, anime) : { seasonTitles: [], seasonForms: [] };
  const partsSplit = base.name.split(/\s*:\s+|\s+[–—-]\s+/);
  const firstPart = partsSplit[0]?.trim();
  const subPart = partsSplit.slice(1).join(' ');
  const subStop = /^(?:the|a|an|of|at|in|on|to|der|die|das|de|la|le|les|el|part|teil)$/i;
  const subWord = words(subPart).find(w => w.length >= 4 && !subStop.test(w));
  const hasPrimary = languages.length && rows.some(r => r.lang === languages[0] && (r.kind === 'label' || r.kind === 'alias'));
  const prefixTitles = type === 'movie' && !hasPrimary && firstPart && subWord && words(firstPart).length >= 2 && words(firstPart).join('').length >= 10 ? [firstPart] : [];
  return {
    id, type, imdb, anime, season, episode, titles, seasonTitles, seasonForms, prefixTitles,
    prefixForms: prefixTitles.length ? titleForms(prefixTitles) : [],
    prefixStem: prefixTitles.length ? subWord.slice(0, 4) : '',
    incomplete,
    localTitles: titles.filter(t => t === base.name || rows.some(r => r.title === t && r.kind === 'label' && languages.includes(r.lang))),
    name: base.name,
    forms: titleForms(titles),
    ownForms: titleForms(ownTitles(base.name, rows, languages)),
    originalIsChosen: rows.some(r => r.kind === 'original' && languages.includes(r.lang)),
    loose: looseForms(titles),
    year,
    endYear: type === 'series' ? endYear : undefined,
    episodeTitle: own?.name ?? own?.title,
    namesakes: await others,
    absolute: position >= 0 ? position + 1 : undefined,
    onlySeason,
    country: country(base.country),
    seconds: validSeconds(base.runtime, type === 'movie' ? 20 : 5),
    next: position >= 0 ? regular[position + 1]?.id : undefined,
  };
}
