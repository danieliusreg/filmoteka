# Third-party notices

Filmoteka is bundled with the following third-party software and fonts. All of
them are installed from npm; no third-party files are copied into this
repository by hand. Full license texts are included in each package under
`node_modules/<package>/LICENSE` after `npm install`.

## Fonts (shipped in the built app)

| Font | Package | License | Copyright |
| --- | --- | --- | --- |
| Fraunces (variable) | `@fontsource-variable/fraunces` | SIL Open Font License 1.1 | © 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces) |
| IBM Plex Sans | `@fontsource/ibm-plex-sans` | SIL Open Font License 1.1 | © 2019 IBM Corp. |
| IBM Plex Mono | `@fontsource/ibm-plex-mono` | SIL Open Font License 1.1 | © 2017 IBM Corp. |

The fonts are self-hosted (bundled by Vite), so no requests are made to Google
Fonts or any other font CDN. The SIL Open Font License 1.1 allows bundling and
redistributing the fonts with software; the fonts themselves may not be sold on
their own. License text: https://openfontlicense.org

## JavaScript libraries (shipped in the built app)

| Library | License | Copyright |
| --- | --- | --- |
| React, React DOM, scheduler | MIT | © Meta Platforms, Inc. and affiliates |
| Lucide (`lucide-react`) icons | ISC (some icons derived from Feather: MIT, © 2013-present Cole Bemis) | © Lucide Icons and Contributors |

## Development-only tools (not shipped)

Vite, `@vitejs/plugin-react`, Vitest, jsdom and Playwright are used for
building and testing only. Each is distributed under its own open-source
license (MIT or Apache-2.0); see their packages for details.

## Data and images: TMDB

When a user adds their own TMDB key, movie details and poster images are
requested from The Movie Database (TMDB) at runtime and displayed directly from
TMDB's servers. They are not stored in this repository or redistributed.

> This product uses the TMDB API but is not endorsed or certified by TMDB.

The TMDB logo in `src/assets/tmdb-logo.svg` is an approved attribution logo
provided by TMDB. It is a trademark of TMDB, used only to attribute the data
source as required by TMDB, and is not covered by any license of this project.

TMDB data and images are subject to the
[TMDB API Terms of Use](https://www.themoviedb.org/api-terms-of-use). TMDB's
free API is intended for non-commercial use with attribution.

## Letterboxd

Letterboxd is a trademark of Letterboxd Limited. Filmoteka only reads CSV files
that a user exports from their own Letterboxd account; it does not use the
Letterboxd API, website content, design or branding.
