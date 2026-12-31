/**
 * Decides whether a file really is the requested film or episode.
 *
 * Easynews splits "S01E02" into loose tokens, so a search also returns S02E01,
 * S02E04 and unrelated posts. Precision therefore has to come from here.
 */

const UMLAUTS = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', å: 'a', ł: 'l', đ: 'd' };
const strip = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

/** Lower-case words: accents, apostrophes and separators no longer matter. */
export function words(text, { plainUmlauts = false } = {}) {
  let s = String(text ?? '').normalize('NFC').toLowerCase();
  if (!plainUmlauts) s = s.replace(/[äöüßæøœåłđ]/g, c => UMLAUTS[c]);
  return strip(s)
    .replace(/[ßæøœłđ]/g, c => UMLAUTS[c])
    .replace(/['’`´]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().split(' ').filter(Boolean);
}

const ARTICLES = new Set(['the', 'a', 'an', 'der', 'die', 'das', 'le', 'la', 'les', 'el', 'il', 'los']);
const CONNECT = new Set(['and', 'und', 'et', 'y', 'e', 'en']);

/** Words that may follow a title in a release name. */
const RELEASE_WORDS = new Set(`
2160p 1080p 1080i 720p 576p 576i 480p 480i 360p 540p 4k 8k uhd hd fhd sd hdr hdr10 hdr10plus hdr10p dv dovi hlg sdr 10bit 12bit 8bit 3d hsbs sbs
bluray blu uhdbd bdrip brrip bdremux uhdremux remux bd bdmux bd9 bd25 bd50 dvd dvdrip dvd5 dvd9 dvdr dvdscr web webrip webdl webhd webhdrip microhd hdlight hdtv hdrip hdtvrip pdtv dsr satrip tvrip vhsrip vhs cam ts telesync hdts hdcam
x264 x265 h264 h265 h 264 265 hevc avc av1 xvid divx vc1 mpeg2 mpeg pal ntsc
aac aac20 aac51 ac3 ac3d ac3ld ac3md eac3 eac3d dd dd20 dd51 ddp ddp20 ddp51 dd5 ddp5 dts dtsd dtshd dtsma dtshdma dtses dtsx truehd atmos lpcm flac mp3 opus ld md dl ml dubbed dub dubs subbed sub subs msubs hcsubs subforced multi dual audio dualaudio multiaudio
german deutsch ger deu de english englisch eng en french francais fre fra fr vf vff vfq vfi vo vost vostfr truefrench spanish castellano espanol spa es ita italian it dutch nl nld nordic swedish danish norwegian finnish polish pl russian rus ru japanese jpn ja korean kor hindi portuguese por
extended extralarge extra large xxl unrated uncut remastered remaster restored theatrical directors director final special ultimate collectors anniversary criterion imax open matte edition cut version ver see ee dc proper repack rerip real internal limited complete anime fs ws ssdvd read nfo retail hybrid custom regraded despecialized
amzn nf netflix dsnp hmax max atvp hulu pcok pmtp itunes it ma cr bbc hbo sky adn
mkv mp4 avi m4v wmv
`.trim().split(/\s+/));

const YEAR = /^(19[0-9]{2}|20[0-4][0-9])$/;

/** Season/episode tags. Returns { season, episodes:[from,to], index } or null. */
export function episodeTag(text) {
  const s = ` ${String(text ?? '').replace(/_/g, ' ')} `;
  const hit = (season, from, to, index, sure = true) => {
    const a = +from;
    const b = to === undefined ? a : +to;
    return { season: season === null ? null : +season, from: a, to: b >= a && b - a < 60 ? b : a, index: Math.max(index - 1, 0), sure };
  };
  let m;
  // S01E02, S01.E02, s1ep2, S01E02E03, S01E02-E03, S01E02-03, S01E01 a E05
  if ((m = /(?<![a-z0-9])s(?:eason)?[ .-]?(\d{1,2})[ .\-[\]]{0,3}(?:e|ep|episode|x)[ .-]?(\d{1,4})(?:[ .-]?(?:e|ep|-e?|\s(?:a|to|bis)\s+e?)(\d{1,4})(?![\dp]))*(?!\d)/i.exec(s))) return hit(m[1], m[2], m[3], m.index);
  // scene abbreviations glue the tag to the name: "rsg-breakingbadxvid-s02e01", "bbs01e02"
  if ((m = /s(\d{2})e(\d{2,3})(?:-?e(\d{2,3}))?(?!\d)/i.exec(s))) return hit(m[1], m[2], m[3], m.index);
  // S5 VOL2 E01
  if ((m = /\bs(\d{1,2})[ .-]+(?:vol|part|pt)[ .-]?\d[ .-]+e(\d{1,3})(?!\d)/i.exec(s))) return hit(m[1], m[2], undefined, m.index);
  // 1x02
  if ((m = /(?<![\dx])(\d{1,2})x(\d{2,3})(?:-(\d{2,3}))?(?![\dx])/i.exec(s))) return hit(m[1], m[2], m[3], m.index);
  // Season 1 Episode 2, Staffel 1 Folge 2, Saison 1 Épisode 2
  if ((m = /\b(?:season|staffel|saison|temporada|stagione|series)[ ._-]*(\d{1,2})\b.{0,12}?\b(?:episode|folge|épisode|episodio|ep|e|f)[ ._-]*(\d{1,3})\b/i.exec(s))) return hit(m[1], m[2], undefined, m.index);
  // E02, Ep 02, Folge 2 without a season
  if ((m = /(?<![a-z0-9])(?:e|ep|episode|folge|épisode|part|teil|pt)[ ._-]?(\d{1,4})(?![\dp])/i.exec(s))) return hit(null, m[1], undefined, m.index, false);
  return null;
}

/** "[Group] Name - 07 [1080p]" or "Name.-.07.-.1080p" as used for anime. */
export function absoluteTag(text) {
  const s = String(text ?? '').replace(/\.(?:mkv|mp4|avi|m4v|wmv|mpg|mpeg|ts|ogm)$/i, '').replace(/[._]/g, ' ');
  const m = /(?<!\b(?:x|h|hi|ac|eac|mpeg|vc|av|vp|divx|mp|utf|part|pt|vol|volume|season|staffel|saison|movie|film|ova|special|x264|x265|h264|h265|hevc|avc|av1|xvid|aac|ac3|eac3|dts|flac|opus|web|webdl|webrip|bluray|bdrip|dvdrip|hdtv|\d{3,4}p))(?:\s*-\s*|\s#|\s)(\d{2,4})(?:v\d|\s*\[v\d\])?(?=\s*(?:[[(]|$|\s-\s(?!\d{2,4}\b)|[\s-](?:\d{3,4}p|bd|web|hd|sd|end|final|raw|dvd|dvdrip|dvdremux|bluray|bdrip|remux|hdtv|x264|x265|h264|h265|hevc|av1|aac|ac3|flac|r[12])\b))/i.exec(s);
  return m && !YEAR.test(m[1]) ? { number: +m[1], index: m.index } : null;
}

/** Drops "[group]", "[tmdbid=...]", "www.site.tld -" and list numbers in front of a name. */
function dropPrefix(name) {
  let s = String(name ?? '').replace(/_/g, ' ')
    .replace(/\s*[[{(]\s*(?:tmdb|imdb|tvdb)(?:id)?\s*[=:-]\s*[a-z0-9]+\s*[\]})]/gi, '');
  for (let i = 0; i < 4; i++) {
    const before = s;
    s = s.replace(/^\s*[[({][^\])}]{1,60}[\])}][\s.\-]*/, '')
      .replace(/^\s*(?:www\.)?[a-z0-9-]+\.(?:com|net|org|info|to|cc|me|tv|biz|ws)\b[\s.\-–:]*/i, '')
      .replace(/^\s*(?:uploader[ .\-]+presents[ .\-]*|tvarchiv[.\-]|(?:season|staffel|saison)\s*\d{1,2}\s*(?:[[(][^)\]]*[\])]\s*|[/\-]\s*))/i, '')
      .replace(/^\d{2}\s?-\s?(?=\p{L})/u, '')
      .replace(/^[\s.\-–]+/, '');
    if (s === before || !s) break;
  }
  return s || String(name ?? '');
}

const PART_WORDS = new Set(['part', 'teil', 'partie', 'parte', 'chapter', 'kapitel']);
const PART_NUMS = { one: '1', two: '2', three: '3', four: '4', five: '5', ii: '2', iii: '3', iv: '4', '2': '2', '3': '3', '4': '4', '5': '5' };

/** All spellings that count as the title, each as a list of words. */
export function titleForms(titles) {
  const forms = new Map();
  const add = w => {
    if (w.length) forms.set(w.join(' '), w);
  };
  const variants = [
    title => words(title, { plainUmlauts: false }),
    title => words(title, { plainUmlauts: true }),
    title => (/[äöü]/i.test(title) ? words(title.replace(/[äöü]/gi, ''), { plainUmlauts: true }) : []),
  ];
  for (const title of titles) {
    for (const make of variants) {
      const w = make(title);
      if (make === variants[2] && w.join('').length < 6) continue;
      add(w);
      if (w.length > 1 && ARTICLES.has(w[0])) add(w.slice(1));
      if (w.some(x => CONNECT.has(x))) add(w.filter(x => !CONNECT.has(x)));
      const digit = w.length >= 3 && PART_WORDS.has(w.at(-2)) ? PART_NUMS[w.at(-1)] : undefined;
      if (digit) {
        add([...w.slice(0, -1), digit]);
        if (digit !== '1') add([...w.slice(0, -2), digit]);
      }
    }
  }
  return [...forms.values()].sort((a, b) => b.length - a.length);
}

/**
 * Second parts of titles: "A Beautiful Mind – Genie und Wahnsinn" is also posted as
 * "Genie und Wahnsinn". Too vague alone, so year and running time have to agree as well.
 */
export function looseForms(titles) {
  const parts = titles.flatMap(t => t.split(/\s*:\s+|\s+[–—-]\s+/).slice(1));
  return titleForms(parts.filter(p => words(p).length >= 2 && words(p).join('').length >= 8));
}

const startsWith = (list, form, at = 0) => form.every((w, i) => list[at + i] === w);
/** "SpiderMan" and "Spider Man" (or "dune2" and "Dune 2") are the same title. */
function prefixLength(list, form) {
  if (startsWith(list, form)) return form.length;
  const target = form.join('');
  if (target.length < (form.length > 1 ? 5 : 6)) return 0;
  let joined = '';
  for (let i = 0; i < list.length && joined.length < target.length; i++) {
    joined += list[i];
    if (joined === target) return i + 1;
  }
  return 0;
}

const COUNTRY = { us: 'us', usa: 'us', uk: 'uk', gb: 'uk', au: 'au', nz: 'nz', ca: 'ca' };

/** Words between title and tag that say nothing against a match. */
function harmless(rest, want) {
  for (const w of rest) {
    if (w === 'special' && want.type === 'series' && want.season > 0) return false;
    if (YEAR.test(w)) {
      if (want.type === 'series' && !yearFits(+w, want)) return false;
    } else if (COUNTRY[w]) {
      if (want.country && COUNTRY[w] !== want.country) return false;
    } else if (!RELEASE_WORDS.has(w)) return false;
  }
  return true;
}

function yearFits(year, want) {
  if (!want.year) return true;
  if (want.type === 'movie') return Math.abs(year - want.year) <= 1;
  return year >= want.year - 1 && year <= (want.endYear ?? 2100) + 1;
}

const GENERIC = /^(?:(?:episode|folge|teil|part|chapter|kapitel|pilot|finale|tba) ?)+(?:\d+|[ivx]+)?$/;
const contains = (list, part) => list.some((_, i) => startsWith(list, part, i));
function named(list, title) {
  const w = words(title);
  if (ARTICLES.has(w[0])) w.shift();
  return w.join('').length >= 4 && !GENERIC.test(w.join(' ')) && contains(list, w);
}

/**
 * Two shows can share a name: "Merlin" is a miniseries from 1998 and a BBC series from 2008.
 * The year decides, then the title of the episode, then the running time. Without any of
 * these the file stays in the list.
 */
export function fromNamesake(text, seconds, want) {
  if (!want.namesakes?.length) return false;
  const title = new Set(want.forms.flat());
  const list = words(text);
  const years = list.filter(w => YEAR.test(w) && !title.has(w)).map(Number);
  if (years.some(y => yearFits(y, want))) return false;
  if (years.some(y => want.namesakes.some(n => yearFits(y, { type: 'series', ...n })))) return true;
  // A namesake without this episode cannot be the source of the file.
  const others = want.namesakes.filter(n => n.hasEpisode !== false);
  if (want.episodeTitle && named(list, want.episodeTitle)) return false;
  if (others.some(n => n.episodeTitle && named(list, n.episodeTitle))) return true;
  const near = (a, share) => a && Math.abs(seconds - a) <= a * share;
  return Boolean(seconds && want.seconds && !near(want.seconds, 0.35) && others.some(n => near(n.seconds, 0.15)));
}

/** Does the name begin with one of these titles? */
export const hasTitle = (name, forms) => forms.some(form => prefixLength(words(name), form) > 0);

const EXTENDED_CUT = /\b(?:extended|ext|see|ee|unrated|uncut|extralarge|xxl|directors?[ ._-]*cut|dc|ultimate[ ._-]*(?:cut|edition)|final[ ._-]*cut)\b/i;

function movieRuntimeFits(text, seconds, wantSeconds) {
  const diff = seconds - wantSeconds;
  if (Math.abs(diff) <= Math.max(wantSeconds * 0.12, 420)) return true;
  return diff > 0 && diff <= wantSeconds * 0.38 && EXTENDED_CUT.test(text);
}

/** The year of a film if its file name has none but the running time fits. */
export function missingYear(name, seconds, want) {
  if (want.type !== 'movie' || !want.year || !want.seconds || !seconds) return undefined;
  if (!movieRuntimeFits(name, seconds, want.seconds)) return undefined;
  const title = new Set(want.forms.flat());
  return words(name).some(w => YEAR.test(w) && !title.has(w)) ? undefined : want.year;
}

/** Garbage names such as "a8f3e01b9c" or "abc.xyz" say nothing about the content. */
export function isObfuscated(name) {
  const s = String(name ?? '').trim();
  if (!s) return true;
  if (/[ ._]/.test(s)) return false;
  if (/s\d{2}e\d{2}/i.test(s)) return false;
  return /^[a-z0-9-]{12,}$/i.test(s) || s.length < 5;
}

/** Scene files put the group first: "airtv-breaking.bad.s01e02", "FiLMTiCK-Fack.ju.Goehte.2013". */
const sceneName = name => (/^[a-z0-9]{2,14}-[a-z0-9]+[._-][a-z0-9._-]+$/i.test(name) ? name.slice(name.indexOf('-') + 1) : null);

function matchSeries(name, want) {
  const clean = dropPrefix(name);
  const tag = episodeTag(clean);
  const hasSeasonForms = Boolean(want.seasonForms?.length);
  let index = -1;
  let okMain = false;
  let okSeason = false;
  if (tag && tag.season !== null) {
    index = tag.index;
    const inRange = want.episode >= tag.from && want.episode <= tag.to;
    okMain = tag.season === want.season && inRange;
    // anime is often numbered through while keeping "S01" or the season number ("S03E106")
    if (!okMain && want.absolute && want.anime && (tag.season === 1 || tag.season === want.season) && tag.from === want.absolute && tag.from === tag.to) okMain = true;
    if (hasSeasonForms) {
      okSeason = ((tag.season === want.season || (want.anime && tag.season === 1)) && inRange)
        || Boolean(want.absolute && want.anime && (tag.season === 1 || tag.season === want.season) && tag.from === want.absolute && tag.from === tag.to);
    }
  } else {
    const absolute = want.anime ? absoluteTag(clean) : null;
    if (tag) {
      index = tag.index;
      okMain = want.season === 1 || want.anime ? want.episode === tag.from && (want.season === 1 || want.onlySeason) : false;
      if (!okMain && want.anime && want.absolute === tag.from) okMain = true;
      if (hasSeasonForms) okSeason = tag.from === want.episode || Boolean(want.anime && tag.from === want.absolute);
    } else if (absolute) {
      index = absolute.index;
      okMain = absolute.number === want.absolute || (want.season === 1 && absolute.number === want.episode);
      if (hasSeasonForms) okSeason = absolute.number === want.episode || absolute.number === want.absolute;
    }
  }
  if (index < 0) return { ok: false, why: 'no-episode' };
  if (!okMain && !okSeason) return { ok: false, why: 'other-episode' };
  const head = clean.slice(0, index);
  if (okMain && titleFits(head, want)) return { ok: true };
  if (okSeason && titleFits(head, want, want.seasonForms)) return { ok: true };
  if (!okMain) return { ok: false, why: 'other-episode' };
  return { ok: false, why: words(head).length ? 'other-title' : 'no-title' };
}

function titleFits(head, want, forms = want.forms) {
  for (const list of [words(head), words(head, { plainUmlauts: true })]) {
    for (const form of forms) {
      const used = prefixLength(list, form);
      if (used && harmless(list.slice(used), want)) return true;
    }
  }
  return false;
}

function matchMovie(name, want, seconds) {
  const clean = dropPrefix(name);
  if (/(?<![a-z0-9])s\d{1,2}[ .]?e\d{1,3}(?!\d)/i.test(clean)) return { ok: false, why: 'episode' };
  const runtimeFits = want.seconds && seconds ? movieRuntimeFits(clean, seconds, want.seconds) : null;
  let why = 'other-title';
  for (const list of [words(clean), words(clean, { plainUmlauts: true })]) {
    for (const form of want.forms) {
      let used = prefixLength(list, form);
      if (!used) continue;
      const rest = list.slice(used);
      const yearAt = rest.findIndex(w => YEAR.test(w));
      const year = yearAt >= 0 ? +rest[yearAt] : 0;
      if (year && !yearFits(year, want)) {
        why = 'other-year';
        continue;
      }
      // Between title and year may stand another known title: "Le Fabuleux destin (Amelie) 2001"
      const between = yearAt >= 0 ? rest.slice(0, yearAt) : rest;
      const next = between[0];
      const cleanEnd = !next || RELEASE_WORDS.has(next) || want.forms.some(f => startsWith(between, f));
      if (cleanEnd && year) return { ok: true };
      if (cleanEnd && !year) {
        // Without a year only the running time tells remakes and sequels apart.
        if (runtimeFits === true) return { ok: true };
        if (runtimeFits === null && form.join('').length >= 6) return { ok: true };
        why = 'other-runtime';
        continue;
      }
      if (year === want.year && runtimeFits === true) return { ok: true };
    }
  }
  if (runtimeFits === true && want.year) {
    const list = words(clean);
    const year = list.findIndex((w, i) => i > 0 && YEAR.test(w) && yearFits(+w, want));
    if (year > 0) {
      // "Harry Potter 1 Der Stein der Weisen 2001": the number of the part is not in the title.
      const head = list.slice(0, year).filter(w => !/^(?:\d{1,2}|teil|part|episode)$/.test(w));
      const fits = form => startsWith(head, form) && harmless(head.slice(form.length), want);
      if (want.forms.some(f => f.length > 1 && fits(f)) || want.loose?.some(fits)) return { ok: true };
    }
  }
  if (want.imdb && /^tt\d{6,}$/.test(want.imdb) && new RegExp(`(?:^|[^a-z0-9])${want.imdb}(?:$|[^0-9])`, 'i').test(name)) {
    const years = words(clean).filter(w => YEAR.test(w)).map(Number);
    if (!years.length || years.some(y => yearFits(y, want))) return { ok: true };
  }
  if (want.prefixForms?.length && want.prefixStem && want.year && want.seconds && seconds && Math.abs(seconds - want.seconds) <= Math.max(want.seconds * 0.06, 180)) {
    const list = words(clean);
    for (const form of want.prefixForms) {
      const used = prefixLength(list, form);
      if (!used) continue;
      const rest = list.slice(used);
      const years = rest.filter(w => YEAR.test(w)).map(Number);
      if (years.some(y => yearFits(y, want)) && rest.some(w => w.startsWith(want.prefixStem))) return { ok: true };
    }
  }
  return { ok: false, why };
}

function cleanCandidate(text) {
  return text
    .replace(/\s*\([^()]*\bAutoUnRAR\)\s*$/i, '')
    .replace(/\s*\(\d+\/\d+\)\s*$/, '')
    .replace(/\.(?:part\d+\.)?(?:rar|r\d+|mkv|avi|mp4|m4v|wmv|par2?|nzb|nfo|\d{3})$/i, '')
    .trim();
}

/** Subjects carry the real name when the file name is garbage or abbreviated. */
function subjectCandidates(subject) {
  const out = [];
  const s = String(subject ?? '');
  for (const m of s.matchAll(/"([^"]{6,})"/g)) out.push(m[1]);
  for (const m of s.matchAll(/[[(]\s*([^\][()]{8,})\s*[\])]/g)) out.push(m[1]);
  for (const part of s.split(/"[^"]*"|\byEnc\b|[[\]<>|]/)) out.push(part);
  for (const part of s.split(/"[^"]*"|\byEnc\b|[[\]<>|]| - /)) out.push(part);
  return [...new Set(out.map(cleanCandidate).filter(x => x.length >= 6))];
}

const PACK_SPLIT = /(?<![a-z0-9])(?:s\d{1,2}[ ._-]?e\d{1,3}\s*(?:-|a|to|bis)\s*e?\d{1,3}|s\d{1,2}(?!\d|[ ._-]?e\d)|(?:\d+[.ªº]?\s*)?(?:seasons?|staffeln?|saisons?|temporadas?|stagioni)|complete|komplett|integrale|e\d{1,4}\s*-\s*e?\d{1,4}|\[\s*\d{1,3}\s*-\s*\d{2,4}\s*\])/i;
const PACK_SEASON = /(?<![a-z0-9])(?:s(\d{1,2})(?!\d|[ ._-]?e\d|-s?\d)|(?:season|staffel|saison|temporada|stagione)\s*(\d{1,2})(?!\s*(?:und|and|&|-|\+|\/)\s*\d)|(\d{1,2})[.ªº]?\s*(?:season|staffel|saison|temporada|stagione))/i;

/**
 * want: { type, forms, seasonForms, year, endYear, season, episode, absolute, anime, country, seconds }
 * Returns { ok, via, label, why }.
 */
export function matchFile(file, want) {
  const result = matchName(file, want);
  if (result.ok && want.type === 'series' && fromNamesake(`${file.name} ${result.label}`, file.seconds, want)) return { ok: false, why: 'other-show' };
  return result;
}

function matchName(file, want) {
  const { name, subject, seconds } = file;
  if ((/(?:^|[^a-z])(?:samples?|trailers?|teasers?|ncop\d*|nced\d*)(?:[^a-z]|$)/i.test(name) || /\btextless[ ._-]*(?:opening|ending|op|ed)\b/i.test(name)) && (!seconds || seconds < 600)) return { ok: false, why: 'sample' };
  // Films posted in halves (cd1, cd2) are as useless as samples.
  const shortest = !want.seconds ? 60 : want.type === 'movie' ? want.seconds * 0.65 : Math.min(want.seconds * 0.4, 1500);
  if (seconds && seconds < shortest) return { ok: false, why: 'too-short' };
  if (file.size && file.size < 15 * 1024 * 1024) return { ok: false, why: 'too-small' };

  const test = text => (want.type === 'series' ? matchSeries(text, want) : matchMovie(text, want, seconds));
  const direct = test(name);
  const scene = sceneName(name);
  if (direct.ok || (scene && test(scene).ok)) return { ok: true, via: 'name', label: name };

  const garbage = isObfuscated(name);
  const own = want.type === 'series' ? episodeTag(name) : null;
  if (want.type === 'series') {
    // A readable file name with its own episode always beats the subject.
    if (direct.why === 'other-episode' && !garbage) return direct;
    if (!garbage && own?.season == null && direct.why === 'other-title') return direct;
    if (!garbage && direct.why === 'other-title' && words(name.slice(0, own.index)).length > 1 && !/^[a-z0-9]+-[a-z0-9.-]+$/i.test(name)) return direct;
  } else {
    // Abbreviated scene names are all lower case ("d-manitu-1080p") or a single short token ("fugoeSMY").
    const abbreviated = /^[a-z0-9._-]+$/.test(name) || /^[a-z0-9-]{1,16}$/i.test(name);
    if (!garbage && (!abbreviated || direct.why === 'other-year')) return direct;
    if (want.seconds && seconds && Math.abs(seconds - want.seconds) > want.seconds * 0.15 && !movieRuntimeFits(`${name} ${subject}`, seconds, want.seconds)) return direct;
  }

  // "BrBa.S01E02" or "S01E02" inside a post called "Breaking.Bad.S01.720p": number from the file, title from the post.
  const numbered = want.type === 'series' && (direct.why === 'other-title' || direct.why === 'no-title');
  let leadNum = 0;
  if (want.type === 'series' && direct.why === 'no-episode' && !/\b(?:movie|film|ova|special|ncop|nced|opening|ending|ost|pv|trailers?)\b/i.test(name)) {
    const bare = String(name ?? '').replace(/^\s*(?:\[[^\]]{1,40}\]\s*)+/, '');
    const m = /^0*(\d{1,4})(?:\s*[-._]\s*|\s+)(?!\d|of\b|\/)/i.exec(bare);
    if (m && !YEAR.test(m[1])) leadNum = +m[1];
  }
  const fitsPack = head => titleFits(head, want) || (Boolean(want.seasonForms?.length) && titleFits(head, want, want.seasonForms));

  for (const candidate of subjectCandidates(subject)) {
    if (candidate === name) continue;
    if (numbered || leadNum > 0) {
      const pack = dropPrefix(candidate).split(PACK_SPLIT);
      if (numbered && (pack.length > 1 || (own?.season != null && direct.why === 'no-title' && !episodeTag(candidate) && !(want.anime && absoluteTag(candidate)))) && fitsPack(pack[0])) {
        return { ok: true, via: 'subject', label: `${pack[0].replace(/[\s.-]+$/, '')} - ${name}` };
      }
      if (leadNum > 0 && pack.length > 1 && fitsPack(pack[0])) {
        const ps = PACK_SEASON.exec(candidate);
        const packSeason = ps ? +(ps[1] || ps[2] || ps[3]) : null;
        if ((packSeason === want.season && leadNum === want.episode)
          || (want.anime && leadNum === want.absolute && (!packSeason || packSeason === want.season))) {
          return { ok: true, via: 'subject', label: `${pack[0].replace(/[\s.-]+$/, '')} - ${name}` };
        }
      }
    }
    if (want.type === 'series') {
      const st = episodeTag(candidate);
      if (st && st.to - st.from > 1) continue;
    }
    if (test(candidate).ok) return { ok: true, via: 'subject', label: candidate };
  }
  return direct;
}
