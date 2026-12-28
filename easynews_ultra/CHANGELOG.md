# Changelog

## 1.5.1

- **Fixed: "Hide files that are only in other languages" let many files through** ([#8](https://github.com/consti75/easynews-ultra/issues/8), thanks to Screamio). Files whose audio language Easynews does not know were always shown. The add-on now recognises 26 languages in the file name instead of 6. If the name says nothing either, the file is treated as English, unless its title is the one in your language.
- "The Italian Job" and similar titles are no longer taken for Italian files.
- The README explains what to do if AIOStreams hides the results next to other Usenet add-ons ([#7](https://github.com/consti75/easynews-ultra/issues/7)).

## 1.5.0

- **Far fewer requests to Easynews.** Only files in your first language are checked in advance, at most 20 per title. Before, every match was checked.
- **Dead files in other languages are replaced when you play them** by the most similar one: same language, same resolution if possible, about the same size.
- The next episode is no longer prepared in advance. `PREFETCH=true` turns this on again.
- New setting `CHECK_FILES`.
- **Works properly with AIOStreams** (all reported by Don-Zee, thank you!):
  - Streams are marked as Easynews and playable at once, so "Exclude uncached" no longer removes them ([#2](https://github.com/consti75/easynews-ultra/issues/2)).
  - Audio languages have a flag, so the language filter recognises them ([#3](https://github.com/consti75/easynews-ultra/issues/3)).
  - The resolution is passed on if the file name does not contain it ([#4](https://github.com/consti75/easynews-ultra/issues/4)).
  - The year of a film is passed on if the file name has none and the running time fits. The check in advance is cut short after a slow search, because AIOStreams stops waiting after 7 seconds ([#5](https://github.com/consti75/easynews-ultra/issues/5)).
- The README explains how to use the add-on in AIOStreams ([#6](https://github.com/consti75/easynews-ultra/issues/6)).
- The README now explains what the terms of Easynews mean for add-ons.

## 1.4.3

- **Fixed: series with the same name were mixed up** ([#1](https://github.com/consti75/easynews-ultra/issues/1), thanks to Don-Zee). "Merlin" from 1998 showed the episodes of the BBC series from 2008. The add-on now looks up other series with the same name and compares the year, the title of the episode and the running time.
- **Fixed: miniseries** posted as "Merlin.Episode.1.1998" or "Part 1" are now found.
- A series that ran for only one year is no longer treated as still running.

## 1.4.2

- **Fixed: misleading message on the set-up page.** If the add-on cannot save its key in the data folder, the page now says so and how to solve it. Before, it said that Easynews did not answer.
- If Easynews cannot be reached, the reason is shown (for example `ENOTFOUND` or `timeout`).
- The login check is repeated once if it fails for a technical reason.
- New section "Problems" in the README.

## 1.4.1

- First public version.
