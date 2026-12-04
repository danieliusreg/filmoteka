# Filmoteka

A personal movie collection and ranking app. Add movies by hand or import your
Letterboxd export, then rank them **two at a time** — Filmoteka turns your
choices into a complete personal order using an interactive merge sort.

It is not a streaming or watching platform: it is about your collection and
your own ranking. No account, no server — everything stays in your browser.

![Dashboard (dark theme)](docs/screenshots/dashboard-dark.png)

| Ranking (light theme) | Results | Library on a phone (Lithuanian) |
| --- | --- | --- |
| ![Ranking](docs/screenshots/ranking-light.png) | ![Results](docs/screenshots/results-dark.png) | ![Library on mobile](docs/screenshots/library-mobile-lt.png) |

_Screenshots use made-up movie titles; posters are the app's generated fallbacks._

## Features

- **Dashboard** — collection size, ranked movies, ranking progress, top 5,
  recently added, quick add, start/continue ranking.
- **My Library** — poster grid or list view, search, sorting (added date,
  title, year, your rank), filters (decade, genre, ranked/unranked, possible
  duplicates, missing poster), add/edit/delete with confirmation, duplicate
  warnings (title + year, so remakes are not merged).
- **Ranking** — pick the movie you prefer; undo, keyboard shortcuts
  (← / → / Backspace), protection against accidental double clicks, progress
  with an honest "about X–Y left" estimate, resume after reload, restart with
  confirmation.
- **Results** — top 3, top 10 and the full list; CSV export.
- **Statistics** — movies by decade, top genres (only when real genre data
  exists), favourite 10. Nothing is invented.
- **Settings** — theme (system / dark / light), language (English /
  Lithuanian), optional TMDB key, CSV import, CSV exports, JSON backup and
  restore, delete everything.
- **Letterboxd import** — robust CSV parsing (quotes, commas and line breaks
  inside fields, CRLF/LF/CR, UTF-8 BOM), duplicate detection against the
  library and inside the file, a preview with new / duplicate / failed counts,
  and "add" vs. "replace" modes (replace needs explicit confirmation).
- **Fully bilingual** — English (default) and Lithuanian, including plural
  forms. Movie titles are never translated.
- **Responsive** — sidebar on desktop, icon rail on tablets, top bar + bottom
  navigation on phones.

## How the ranking works

The ranking is a resumable, interactive **merge sort**
([`src/lib/ranking/engine.js`](src/lib/ranking/engine.js)).

The whole ranking is derived from a tiny piece of data:

```js
{ order: [...ids],          // order in which movies enter the sort (shuffled once)
  inserts: [...ids],        // movies added after the ranking started
  decisions: [{ w, l }] }   // every answer: winner, loser
```

Each time the state changes, the engine replays a balanced top-down merge sort
and answers every comparison from `decisions`. The first comparison without an
answer is the next question. Because of this:

- comparison pairs are always generated from the current, real state — there
  are no pre-planned pairs, no `null` placeholders and no missing or duplicated
  movies;
- the number of questions is bounded by merge sort's worst case
  (`n·⌈log₂n⌉ − 2^⌈log₂n⌉ + 1`, e.g. at most 25 for 10 movies, 573 for 100)
  instead of all `n(n−1)/2` pairs;
- **undo** removes the last decision and replays;
- **double clicks** are harmless: an answer is accepted only if it matches the
  current pair, and the UI ignores a second click within 320 ms;
- the state is plain JSON, so it is saved after every choice and resumes after
  a reload.

**When the collection changes:**

- _Deleting a movie_ never loses answers. Recorded answers about it are still
  used, so the replay follows the same path and a finished ranking stays
  finished. If the sort reaches a comparison with a deleted movie that was never
  answered, that movie is simply dropped (removing an item from a sorted run
  keeps it sorted).
- _Adding movies_ does not reset anything. The app shows how many movies are
  not part of the ranking yet; with one click they are placed by binary
  insertion, about `log₂n` extra choices each.

The engine has its own unit tests (0, 1, 2, 3, 5, 10, 17, 50, 200 movies,
random "true" orders, inconsistent answers, undo, JSON round trip, deletions
and additions mid-ranking and after completion).

## Getting started

Requirements: **Node.js 20.19+ or 22.12+** (needed by Vite 7) and npm.

```bash
npm install
npm run dev        # development server → http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the production build locally
```

No environment variables are needed.

## Tests

```bash
npm test                      # unit tests (Vitest): ranking, CSV, storage, backup, TMDB client, i18n
npx playwright install chromium   # once, downloads the browser for end-to-end tests
npm run test:e2e              # end-to-end tests (Playwright) on desktop and phone viewports
```

The end-to-end tests build the app, start `vite preview` on port 4317 and run
each scenario at 1280×800 and on a Pixel 7 viewport. They use synthetic data
only, stub every request to TMDB, and have traces, screenshots and videos
turned off. To use an already installed Chrome instead of downloading
Chromium: `PW_CHROMIUM_PATH=/path/to/chrome npm run test:e2e`.

## Posters and movie details (TMDB)

Everything works without an API key: movies get a generated poster, and you can
upload an image or paste an image URL for any movie.

Optionally, Filmoteka can look up posters, release years and genres on
[The Movie Database (TMDB)](https://www.themoviedb.org):

1. Create a free account on themoviedb.org.
2. In _Settings → API_, request a key for personal, non-commercial use.
3. Copy the **API Read Access Token** and paste it in Filmoteka's _Settings_.

How the key is handled:

- It is entered by the user and stored **only in that browser's
  localStorage** (`filmoteka:v3:tmdb`). It is never written into the source code,
  the build, `.env` files, CSV exports or JSON backups.
- A Read Access Token is sent in the `Authorization` header, not in the URL.
- Anyone with access to the browser profile can read localStorage — do not save
  a key on shared computers.
- Poster images are displayed directly from TMDB's image CDN; they are not
  downloaded into the app or this repository.
- Errors are handled explicitly: invalid key, rate limiting (one automatic
  retry), offline, and server errors.

### TMDB attribution

TMDB requires attribution in an "About" or "Credits" section. Filmoteka shows
the required notice in _Settings → About_:

> This product uses the TMDB API but is not endorsed or certified by TMDB.

TMDB also asks apps to display one of its approved logos. The logo file is
**not included yet**, because it has to be downloaded from TMDB's
[logos & attribution page](https://www.themoviedb.org/about/logos-attribution).
Save an approved logo as `src/assets/tmdb-logo.svg` and it will appear next to
the notice automatically. Do this before making the app public with TMDB
enabled.

TMDB's free API is for non-commercial use; see the
[TMDB API Terms of Use](https://www.themoviedb.org/api-terms-of-use).

## Data and privacy

- Library, ranking progress and settings: `localStorage` (versioned schema
  `filmoteka:v3:*`). Uploaded posters: IndexedDB (resized to 400 px wide), so
  images do not fill up localStorage.
- Data from the original version (`filmoteka_movies_v2`) is migrated
  automatically on first load. The old keys are left untouched. The old ranking
  result is not migrated, because it was produced by the broken algorithm.
- Unreadable saved data is kept under a separate `…:corrupt-<time>` key and the
  app starts with an empty library instead of crashing. Storage-full errors are
  shown to the user.
- **Backup** (_Settings → Data_) creates a JSON file with the library, ranking
  progress, theme/language and uploaded posters. The TMDB key is never
  included. Restoring validates the file and asks for confirmation.
- CSV exports escape quotes, commas and line breaks and neutralise
  spreadsheet formulas (cells starting with `=`, `+`, `-`, `@`, tab or carriage
  return get a leading apostrophe).

## Project structure

```
src/
  lib/
    ranking/engine.js     interactive merge sort (pure JS, no React)
    csv/csv.js            RFC 4180 reader/writer, formula-injection guard
    csv/letterboxd.js     Letterboxd parsing, import planning, CSV exports
    storage/storage.js    localStorage schema, migration, corruption handling
    storage/backup.js     JSON backup format and validation
    storage/posters.js    IndexedDB poster store, image resizing
    api/tmdb.js           TMDB client (user-supplied key)
    movies.js, stats.js   model helpers, duplicate detection, statistics
  i18n/                   en.js, lt.js, translate function with plural rules
  state/AppContext.jsx    app state, persistence, actions
  components/             shell (sidebar, top bar, bottom nav), posters, UI primitives
  dialogs/                add/edit movie, CSV import, poster lookup
  pages/                  Dashboard, Library, Ranking (+ Results), Statistics, Settings
  styles/                 tokens.css (both themes), app.css
e2e/                      Playwright tests
```

## Design notes

- **Concept: "projection room"** — warm graphite surfaces, posters as the only
  loud element, one restrained tungsten-amber accent (`#E3A64B` dark /
  `#9A5A0B` light). Text and accent colours meet WCAG AA contrast.
- **Type**: Fraunces (display serif with optical sizing) for headings and rank
  numbers, IBM Plex Sans for the interface, IBM Plex Mono for years and counts.
  Fonts are self-hosted.
- Small radii (4–8 px), hairline borders instead of shadows, short motion
  (140–220 ms) and `prefers-reduced-motion` support.
- Accessible by default: native `<dialog>` (focus trap, Escape), real buttons
  and links, visible focus, skip link, labelled controls, keyboard ranking.

## Known limitations / ideas for later

- Data lives in one browser; there is no sync between devices (by design for
  now — use backup/restore to move data).
- The official TMDB logo still has to be added (see above).
- Letterboxd star ratings are not imported; they could be used as an optional
  starting order for the ranking.
- Bulk selection (delete or re-rank several movies at once) is not available.
- Very large libraries (several thousand movies) work, but the grid is not
  virtualised.

## AI assistance

This project was designed and developed by Danielius with the help of AI tools.
The redesign (analysis of the original code, ranking algorithm rewrite, CSV and
storage modules, UI implementation, translations and tests) was carried out
with Anthropic’s Claude. The author reviews and tests the changes before they are merged.

## License

No open-source license has been chosen for Filmoteka's own code yet, so all
rights are reserved by the author. Third-party fonts and libraries keep their
own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
