# Filmoteka

A personal movie collection and ranking app. Add movies by hand or import your
Letterboxd export (including star ratings), then rank them **two at a time** —
quickly within rating groups, just your Top 10, or the whole collection.
Filmoteka turns your choices into a personal order and lets you fine-tune it by
hand.

It is not a streaming or watching platform: it is about your collection and
your own ranking. No account, no server — everything stays in your browser.

![Dashboard (dark theme)](docs/screenshots/dashboard-dark.png)

| Ranking (light theme) | Results | Library on a phone (Lithuanian) |
| --- | --- | --- |
| ![Ranking](docs/screenshots/ranking-light.png) | ![Results](docs/screenshots/results-dark.png) | ![Library on mobile](docs/screenshots/library-mobile-lt.png) |

![Choosing a ranking mode](docs/screenshots/ranking-modes-dark.png)

_Screenshots use made-up movie titles; posters are the app's generated fallbacks._

## Features

- **Dashboard** — collection size, ranked movies, ranking progress, top 5,
  recently added, quick add, start/continue ranking.
- **My Library** — poster grid or list view, search, sorting (added date,
  title, year, star rating, your rank), filters (decade, genre, rating,
  ranked/unranked, possible duplicates, missing poster, poster needs review),
  add/edit/delete with confirmation, duplicate warnings (title + year, so
  remakes are not merged), star ratings on cards and in the list.
- **Three ranking modes** (see below): Quick Ranking, Top 10 and Full Ranking.
  Every mode keeps its own progress; switching modes never loses anything.
- **Ranking screen** — pick the movie you prefer; **Skip** when you can't
  decide, undo, keyboard shortcuts (← / → / S / Backspace), protection against
  accidental double clicks, honest "about X–Y left" estimate, resume after
  reload.
- **Results** — top 3, top 10 and the full list (grouped by stars in Quick
  Ranking); **manual adjustments** by drag & drop, ↑/↓ buttons or keyboard;
  CSV export.
- **Statistics** — movies by decade, top genres (only when real genre data
  exists), favourite 10. Nothing is invented.
- **Settings** — theme (system / dark / light), language (English /
  Lithuanian), optional TMDB key, CSV import, CSV exports, JSON backup and
  restore, delete everything.
- **Letterboxd import** — `watched.csv`, `diary.csv`, `watchlist.csv` and
  **`ratings.csv`** (½–5 stars). Robust CSV parsing (quotes, commas and line
  breaks inside fields, CRLF/LF/CR, UTF-8 BOM), matching by Letterboxd link or
  title + year so nothing is duplicated, a preview with new / duplicate /
  failed / rating-update counts, and "add" vs. "replace" modes. Ratings you
  changed by hand are only overwritten if you tick a box.
- **Posters from TMDB** (optional) — automatic lookup that only assigns
  reliable matches, a manual picker for movies *and* TV series, and posters you
  chose yourself are never replaced.
- **Fully bilingual** — English (default) and Lithuanian, including plural
  forms. Movie titles are never translated.
- **Responsive** — sidebar on desktop, icon rail on tablets, top bar + bottom
  navigation on phones.

## Ranking modes

| Mode | How it works | Questions (worst case) for 74 / 200 / 500 movies |
| --- | --- | --- |
| **Quick Ranking** | Groups movies by their Letterboxd star rating (half-star steps). Only the groups you pick are sorted, with merge sort *inside* each group; groups are ordered by rating. Approximate by design. | Sum of merge sort inside the chosen groups — e.g. 74 movies, of which 44 are rated ≥ 4★ (groups of 3, 14 and 27): ≤ 148. 200 movies, all groups (typical spread over 9 groups): ≈ 800; only ≥ 4★ (75 movies): ≈ 300. |
| **Top 10** | Knockout tournament: the winner takes n−1 comparisons, each next place only replays the previous winner's path (≤ ⌈log₂n⌉). Candidates can be pre-selected by rating — the result then only covers those movies, which the app says clearly. | ≤ 136 / 271 / 580 (e.g. 15 candidates: ≤ 50) |
| **Full Ranking** | Balanced merge sort of the whole collection; the most detailed result. | ≤ 391 / 1 345 / 3 989 |

Before starting, the picker shows the number of movies, the worst case, the
expected range for *you* (answers you already gave are reused) and a rough
time estimate (~5 s per choice).

**Shared answers.** All modes use one answer log. A pair you compared in one
mode is never asked again in another, so a Quick Ranking or Top 10 makes a
later Full Ranking shorter. Undo only removes answers from the current mode;
restarting a mode keeps answers that another mode still relies on.

### How it works

The engine ([`src/lib/ranking/engine.js`](src/lib/ranking/engine.js)) is a set
of pure functions of *(movie ids, recorded answers)*. Each time something
changes it replays the algorithm and answers every comparison from the log.
Comparisons without an answer form a **frontier** — every question that can be
asked right now (independent merges, other rating groups, other tournament
branches). The modes and their saved state live in
[`src/lib/ranking/store.js`](src/lib/ranking/store.js):

```js
{ version: 2, active: "quick",
  answers: [{ w, l, m: "quick" }],      // winner, loser, mode it was given in
  skipped: [pairKey],                   // deferred questions, oldest first
  sessions: { quick: { order, inserts, manual, ratings: [5, 4.5, 4] },
              top10: { order, inserts, manual, minRating: 4 },
              full:  { order, inserts, manual } } }
```

- **No invalid pairs**: questions come from the replayed algorithm, never from
  a pre-built list, so there are no `null`s or missing/duplicated movies.
- **Skip** moves a question to the back of the frontier. It never picks a
  winner. When only skipped questions are left (e.g. the last merge), the one
  skipped longest ago is shown again with a **"They're equal"** button, so the
  ranking can always finish.
- **Undo** removes the last answer of the current mode; **double clicks** are
  ignored (answers must match the current question, plus a 320 ms guard).
- **Collection changes**: deleting a movie keeps every answer (a finished
  ranking stays finished); new movies are added with binary insertion
  (~log₂n choices each) after you confirm.
- **Manual order** is stored separately (`session.manual`) and laid over the
  algorithm's result. The algorithm never moves your manual positions; a movie
  that is new to the result is placed right after its algorithmic predecessor.
  "Reset to algorithm order" removes the overlay.

The engine and modes are covered by unit tests with 0–500 movies, random
"true" preferences, inconsistent answers, skipping, ties, undo, mode switching,
restarts, manual order, deletions/additions and data migration.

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
npm test                      # unit tests (Vitest): ranking modes, CSV/ratings, storage, backup, TMDB matching, i18n
npx playwright install chromium   # once, downloads the browser for end-to-end tests
npm run test:e2e              # end-to-end tests (Playwright) on desktop and phone viewports
```

The end-to-end tests build the app, start `vite preview` on port 4317 and run
each scenario at 1280×800 and on a Pixel 7 viewport (mode picker, Quick /
Top 10 / Full rankings, skip and tie, drag & drop / keyboard / button
reordering, ratings import, TMDB picker and re-check with a mocked API, data
migration, backups, themes, languages, layout overflow). They use synthetic
data only, stub every request to TMDB, and have traces, screenshots and videos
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

**Matching rules** ([`matchTitle`](src/lib/api/tmdb.js)). A poster is assigned
automatically only when the match is reliable:

1. a movie with the same (or same original) title and the same year — if
   several share title and year, only a clearly dominant one (≥ 5× the votes);
2. otherwise a **TV series** with the same title whose first season started
   that year (Letterboxd lists can contain series);
3. otherwise a movie with the same title released one year earlier or later,
   only if it is the single candidate.

Everything else is marked **"needs review"** instead of guessing. "Find
posters & details" can look up missing posters or **re-check earlier automatic
matches** with these rules (useful for matches made by earlier, less strict
versions).
Posters you uploaded, linked or picked in the TMDB search are never changed by
automatic lookups. In the movie dialog you can search TMDB by any query, filter
by movies / TV series, see title, year, type and poster, and pick the right
one.

### TMDB attribution

TMDB requires attribution in an "About" or "Credits" section. Filmoteka shows
the required notice in _Settings → About_:

> This product uses the TMDB API but is not endorsed or certified by TMDB.

Next to the notice, the app shows the official TMDB logo
([`src/assets/tmdb-logo.svg`](src/assets/tmdb-logo.svg)), an approved version
from TMDB's [logos & attribution page](https://www.themoviedb.org/about/logos-attribution),
used unaltered and less prominent than Filmoteka's own name. The About section
also links to https://www.themoviedb.org.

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
- **Backup** (_Settings → Data_) creates a JSON file (format version 2) with
  the library including star ratings and TMDB links, all ranking modes with
  their answers, skipped questions and manual orders, theme/language and
  uploaded posters. The TMDB key is never included. Version 1 backups are still
  accepted. Restoring validates the file and asks for confirmation.
- Ranking data from the first redesign (a single full ranking) is migrated
  into the Full Ranking mode with all its answers.
- CSV exports escape quotes, commas and line breaks and neutralise
  spreadsheet formulas (cells starting with `=`, `+`, `-`, `@`, tab or carriage
  return get a leading apostrophe).

## Project structure

```
src/
  lib/
    ranking/engine.js     merge sort, top-k tournament, frontier/skip, manual overlay (pure JS)
    ranking/store.js      quick / top10 / full modes, shared answers, migration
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
  assets/tmdb-logo.svg    official TMDB attribution logo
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
- Quick Ranking assumes your star ratings are right between groups; a movie
  can only move within its group (or by manual adjustment).
- Top 10 could be extended to "Top N" with a configurable N.
- Bulk selection (delete or re-rank several movies at once) is not available.
- Very large libraries (several thousand movies) work, but the grid is not
  virtualised.

## AI assistance

This project was designed and developed by Danielius with the help of AI tools.
The redesign (analysis of the original code, ranking algorithm rewrite, CSV and
storage modules, UI implementation, translations and tests) was carried out
with Anthropic’s Claude. The author reviewed the changes and tested the app with
a real 74-movie Letterboxd collection and the TMDB API before merging.

## License

No open-source license has been chosen for Filmoteka's own code yet, so all
rights are reserved by the author. Third-party fonts and libraries keep their
own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
