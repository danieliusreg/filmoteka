# Filmoteka

A personal movie collection and pairwise ranking prototype built with React, with AI-assisted development. Supports manual movie entry, Letterboxd CSV import and browser-local storage.

## Running

Use Node.js 22.12+ (or another Vite-compatible version). Run `npm install` then `npm run dev`. Optional poster lookup requires a development key in `.env.local` (see `.env.example`). Vite environment variables are visible in browser bundles; do not use a private key in a public deployment. Poster lookup is disabled without a key.

## Review status

This private baseline wraps the original JSX in a Vite project and removes the hard-coded poster API key. Ranking is known to have state and comparison algorithm issues; CSV parsing and storage need review. Dependencies and build have not been verified in this environment. No project-wide license is asserted. Review external poster usage and API terms before public deployment.
