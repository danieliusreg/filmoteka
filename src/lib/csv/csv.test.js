import { describe, it, expect } from "vitest";
import { parseCSV, csvCell, toCSV } from "./csv.js";
import { parseLetterboxdCSV, planImport, rankingToCSV, collectionToCSV } from "./letterboxd.js";

// Synthetic, anonymised test data only.
const LB_HEADER = "Date,Name,Year,Letterboxd URI";

describe("parseCSV", () => {
  it("handles quotes, escaped quotes, commas and newlines in fields", () => {
    const rows = parseCSV('a,b,c\r\n"x, y","say ""hi""","multi\nline"\r\n');
    expect(rows.map((r) => r.fields)).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "multi\nline"],
    ]);
  });

  it("supports LF, CRLF and CR line endings and a BOM", () => {
    for (const nl of ["\n", "\r\n", "\r"]) {
      const rows = parseCSV(`﻿Name,Year${nl}Alpha,2001${nl}Beta,2002${nl}`);
      expect(rows.map((r) => r.fields)).toEqual([["Name", "Year"], ["Alpha", "2001"], ["Beta", "2002"]]);
    }
  });

  it("keeps empty fields and skips blank lines", () => {
    expect(parseCSV("a,,c\n\n,b,\n").map((r) => r.fields)).toEqual([["a", "", "c"], ["", "b", ""]]);
  });

  it("reports the starting line of an unterminated quote", () => {
    expect(() => parseCSV('a\n"oops,1\n2')).toThrowError(/unterminatedQuote/);
  });

  it("tracks line numbers across multi-line fields", () => {
    const rows = parseCSV('h\n"one\ntwo"\nthree\n');
    expect(rows.map((r) => r.line)).toEqual([1, 2, 4]);
  });
});

describe("csvCell / toCSV", () => {
  it("quotes special characters", () => {
    expect(csvCell('He said "no", twice')).toBe('"He said ""no"", twice"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(" padded")).toBe('" padded"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
    expect(csvCell(NaN)).toBe("");
  });

  it("neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\tcmd")).toBe("'\tcmd");
    expect(csvCell(-2)).toBe("-2"); // real numbers are fine
  });

  it("produces CRLF output with BOM that parses back", () => {
    const out = toCSV(["A", "B"], [["x,y", '"q"'], ["=1+1", 3]]);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out.endsWith("\r\n")).toBe(true);
    expect(parseCSV(out).map((r) => r.fields)).toEqual([["A", "B"], ["x,y", '"q"'], ["'=1+1", "3"]]);
  });
});

describe("parseLetterboxdCSV", () => {
  it("reads a Letterboxd-style export", () => {
    const csv = [
      LB_HEADER,
      '2024-01-01,"Comma, The Movie",2000,https://boxd.it/aaa1',
      '2024-01-02,"The ""Quoted"" Film",2001,https://boxd.it/aaa2',
      "2024-01-03,Ünicode Ąčęėįšųūž,2010,https://boxd.it/aaa3",
      '2024-01-04,"Two\nLines",1999,',
    ].join("\r\n");
    const r = parseLetterboxdCSV("﻿" + csv);
    expect(r.ok).toBe(true);
    expect(r.entries.map((e) => [e.title, e.year])).toEqual([
      ["Comma, The Movie", 2000],
      ['The "Quoted" Film', 2001],
      ["Ünicode Ąčęėįšųūž", 2010],
      ["Two\nLines", 1999],
    ]);
    expect(r.entries[0].letterboxdUri).toBe("https://boxd.it/aaa1");
    expect(r.failed).toEqual([]);
  });

  it("works when Name is the first column (BOM must not break the header)", () => {
    const r = parseLetterboxdCSV("﻿Name,Year\nAlpha,2001\n");
    expect(r.ok).toBe(true);
    expect(r.entries[0].title).toBe("Alpha");
  });

  it("rejects files without a name/title column", () => {
    expect(parseLetterboxdCSV("foo,bar\n1,2\n")).toEqual({ ok: false, error: "missingNameColumn" });
    expect(parseLetterboxdCSV("")).toEqual({ ok: false, error: "empty" });
    expect(parseLetterboxdCSV("Name,Year\n")).toEqual({ ok: false, error: "noRows" });
    expect(parseLetterboxdCSV('Name\n"broken').ok).toBe(false);
  });

  it("reports rows without a title and invalid years", () => {
    const r = parseLetterboxdCSV("Name,Year\n,2001\nGood,abcd\nOld,1200\n");
    expect(r.failed).toEqual([{ line: 2, reason: "missingTitle" }]);
    expect(r.entries.map((e) => [e.title, e.year, e.invalidYear])).toEqual([
      ["Good", null, true],
      ["Old", null, true],
    ]);
  });

  it("round-trips the collection export including formula-like titles", () => {
    const movies = [
      { id: "1", title: "-ing", year: 2020, addedAt: "2024-01-01T00:00:00Z" },
      { id: "2", title: 'A "b", c', year: null, addedAt: "2024-01-01T00:00:00Z" },
    ];
    const r = parseLetterboxdCSV(collectionToCSV(movies));
    expect(r.entries.map((e) => [e.title, e.year])).toEqual([["-ing", 2020], ['A "b", c', null]]);
  });
});

describe("planImport", () => {
  const existing = [
    { id: "a", title: "Dune", year: 1984 },
    { id: "b", title: "Heat", year: null },
  ];
  it("detects duplicates by title and year, also inside the file", () => {
    const entries = [
      { title: "Dune", year: 2021 }, // different movie
      { title: "dune", year: 1984 }, // duplicate (case-insensitive)
      { title: "Heat", year: 1995 }, // existing has no year → duplicate
      { title: "New One", year: 2000 },
      { title: "New  One!", year: 2000 }, // duplicate inside the file
    ];
    const { fresh, duplicates } = planImport(entries, existing);
    expect(fresh.map((e) => `${e.title}|${e.year}`)).toEqual(["Dune|2021", "New One|2000"]);
    expect(duplicates).toHaveLength(3);
  });

  it("ignores the existing collection in replace mode", () => {
    const { fresh } = planImport([{ title: "Dune", year: 1984 }], existing, { replace: true });
    expect(fresh).toHaveLength(1);
  });
});

describe("rankingToCSV", () => {
  it("writes positions", () => {
    const out = rankingToCSV([{ title: "B", year: 2000, rating: 4.5 }, { title: "=A", year: null }]);
    expect(parseCSV(out).map((r) => r.fields)).toEqual([
      ["Position", "Title", "Year", "Rating", "Letterboxd URI"],
      ["1", "B", "2000", "4.5", ""],
      ["2", "'=A", "", "", ""],
    ]);
  });
});

describe("ratings.csv", () => {
  const RATINGS = [
    "Date,Name,Year,Letterboxd URI,Rating",
    "2024-01-01,Alpha,2001,https://boxd.it/a1,4.5",
    "2024-01-02,Beta,2002,https://boxd.it/b2,3",
    "2024-01-03,Gamma,2003,https://boxd.it/c3,0.5",
    "2024-01-04,Delta,2004,https://boxd.it/d4,7",
    "2024-01-05,Epsilon,2005,https://boxd.it/e5,",
  ].join("\n");

  it("reads half-star ratings and rejects invalid ones", () => {
    const r = parseLetterboxdCSV(RATINGS);
    expect(r.hasRatings).toBe(true);
    expect(r.entries.map((e) => [e.title, e.rating, e.invalidRating])).toEqual([
      ["Alpha", 4.5, false],
      ["Beta", 3, false],
      ["Gamma", 0.5, false],
      ["Delta", null, true],
      ["Epsilon", null, false],
    ]);
    expect(parseLetterboxdCSV("Name,Year\nX,2000").hasRatings).toBe(false);
  });

  it("matches existing movies by Letterboxd link or title + year and never duplicates", () => {
    const existing = [
      { id: "1", title: "Alpha (renamed)", year: 2001, letterboxdUri: "https://boxd.it/a1", rating: null, ratingSource: null },
      { id: "2", title: "beta", year: 2002, letterboxdUri: null, rating: 2, ratingSource: "letterboxd" },
      { id: "3", title: "Gamma", year: 2003, letterboxdUri: null, rating: 2, ratingSource: "manual" },
    ];
    const { entries } = parseLetterboxdCSV(RATINGS);
    const plan = planImport(entries, existing);
    expect(plan.fresh.map((e) => e.title)).toEqual(["Delta", "Epsilon"]);
    expect(plan.duplicates).toHaveLength(3);
    expect(plan.ratingUpdates.map((u) => [u.movie.id, u.rating])).toEqual([
      ["1", 4.5],
      ["2", 3],
    ]);
    // a rating the user changed by hand is not overwritten unless asked
    expect(plan.ratingConflicts.map((u) => [u.movie.id, u.rating])).toEqual([["3", 0.5]]);
    const forced = planImport(entries, existing, { overwriteManual: true });
    expect(forced.ratingUpdates.map((u) => u.movie.id)).toEqual(["1", "2", "3"]);
    expect(forced.ratingConflicts).toEqual([]);
  });

  it("does not report unchanged ratings and keeps the last rating for repeated rows", () => {
    const existing = [{ id: "1", title: "Alpha", year: 2001, rating: 4.5, ratingSource: "letterboxd" }];
    const plan = planImport(
      [
        { title: "Alpha", year: 2001, rating: 4.5 },
        { title: "New", year: 2000, rating: 3 },
        { title: "New", year: 2000, rating: 3.5 },
      ],
      existing,
    );
    expect(plan.ratingUpdates).toEqual([]);
    expect(plan.fresh).toEqual([expect.objectContaining({ title: "New", rating: 3.5 })]);
  });
});
