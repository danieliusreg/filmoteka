import { test, expect } from "@playwright/test";
import { startMode, makeRatedMovies, openAddMovie, seed, makeMovies, answerOnce, rankToEnd, readDownload, numberOf, TINY_PNG, FAKE_KEY } from "./helpers.js";

// No test may talk to the real TMDB API. Requests are counted and stubbed.
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.tmdbRequests = [];
  await page.route("**/api.themoviedb.org/**", (route) => {
    testInfo.tmdbRequests.push(route.request());
    return route.fulfill({ status: 401, body: "{}" });
  });
  await page.route("**/image.tmdb.org/**", (route) => route.fulfill({ status: 404 }));
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("collection: add, edit, duplicate warning and delete with confirmation", async ({ page }) => {
  await seed(page);
  await expect(page.getByRole("heading", { name: "Start your collection" })).toBeVisible();

  await openAddMovie(page);
  await page.locator("input[name=title]").fill("Synthetic Movie, \"Quoted\"");
  await page.locator("input[name=year]").fill("2001");
  await page.getByTestId("save-movie").click();
  await expect(page.getByText("Added “Synthetic Movie, \"Quoted\"”.")).toBeVisible();
  await expect(page.getByTestId("stat-total")).toHaveText("1");

  // duplicate warning requires a second click
  await page.goto("/#/library");
  await openAddMovie(page);
  await page.locator("input[name=title]").fill("synthetic movie quoted");
  await page.locator("input[name=year]").fill("2001");
  await page.getByTestId("save-movie").click();
  await expect(page.getByRole("alert")).toContainText("Already in your library");
  await expect(page.getByTestId("save-movie")).toHaveText("Add anyway");
  await page.getByRole("button", { name: "Cancel" }).click();

  // edit
  await page.getByRole("button", { name: /Synthetic Movie.*open details/ }).click();
  await expect(page.locator("input[name=title]")).toBeFocused();
  await page.locator("input[name=year]").fill("2002");
  await page.getByTestId("save-movie").click();
  await expect(page.locator(".tile__year")).toHaveText("2002");

  // delete needs confirmation; cancel keeps it
  await page.getByRole("button", { name: /Synthetic Movie.*open details/ }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog", { name: "Edit movie" })).toBeVisible(); // back to the form
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByTestId("confirm").click();
  await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeVisible();
});

test("Letterboxd CSV import: quotes, commas, BOM, duplicates, failures and replace confirmation", async ({ page }) => {
  await seed(page, { movies: makeMovies(2) });
  const csv =
    "﻿Date,Name,Year,Letterboxd URI\r\n" +
    '2024-01-01,"Comma, Movie",2000,https://boxd.it/x1\r\n' +
    '2024-01-02,"The ""Quoted"" One",2001,https://boxd.it/x2\r\n' +
    "2024-01-03,Film 01,1991,\r\n" + // duplicate of existing
    '2024-01-04,"Comma, Movie",2000,\r\n' + // duplicate inside file
    "2024-01-05,,2005,\r\n" + // no title
    "2024-01-06,Ąžuolas,2010,\r\n";
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByTestId("csv-input").setInputFiles({ name: "watched.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByTestId("count-new")).toHaveText("3");
  await expect(page.getByTestId("count-dup")).toHaveText("2");
  await expect(page.getByTestId("count-failed")).toHaveText("1");

  // replace mode needs explicit confirmation
  await page.getByText("Replace my library").click();
  await expect(page.getByTestId("do-import")).toBeDisabled();
  await page.getByText("Add to my library").click();
  await page.getByTestId("do-import").click();
  await expect(page.getByText("3 movies imported.")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();

  await page.goto("/#/library");
  for (const title of ["Comma, Movie", 'The "Quoted" One', "Ąžuolas", "Film 01", "Film 02"]) {
    await expect(page.locator(".tile__title", { hasText: title }).first()).toBeVisible();
  }
  await expect(page.locator(".tile")).toHaveCount(5);
});

test("invalid CSV files are rejected with a clear message", async ({ page }) => {
  await seed(page);
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByTestId("csv-input").setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.from("foo,bar\n1,2\n") });
  await expect(page.getByRole("alert")).toContainText("no “Name” or “Title” column");
});

test("ranking: correct order, undo, double-click guard, resume after reload, export", async ({ page }) => {
  const movies = makeMovies(7);
  movies[3].title = "=Film 04"; // formula-like title must be neutralised in CSV
  await seed(page, { movies });
  await startMode(page, "full");

  // Undo
  const first = await answerOnce(page);
  await expect(page.getByTestId("progress-text")).toContainText("1 done");
  await page.getByTestId("undo").click();
  await expect(page.getByTestId("progress-text")).toContainText("0 done");
  await expect(page.getByTestId("choice-left").locator(".choice__title")).toHaveText(first.left);

  // Double click records only one choice
  await page.getByTestId("choice-left").dblclick();
  await page.waitForTimeout(400);
  await expect(page.getByTestId("progress-text")).toContainText("1 done");
  await page.getByTestId("undo").click();
  await page.waitForTimeout(50);

  // Answer a few, reload, same question is shown
  await answerOnce(page);
  await answerOnce(page);
  const before = await page.getByTestId("choice-left").locator(".choice__title").innerText();
  await page.reload();
  await expect(page.getByTestId("choice-left").locator(".choice__title")).toHaveText(before);
  await expect(page.getByTestId("progress-text")).toContainText("2 done");

  await rankToEnd(page);
  await page.getByRole("button", { name: "View results" }).click();
  const titles = await page.locator(".podium__title, .rank-row__title").allInnerTexts();
  // podium is displayed 2-1-3 visually but the DOM order is 1-2-3
  expect(titles.map(numberOf)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(new Set(titles).size).toBe(7);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-ranking").click()]);
  const text = await readDownload(download);
  expect(text.startsWith("﻿Position,Title,Year")).toBe(true);
  expect(text).toContain("4,'=Film 04,1994");
});

test("ranking survives collection changes without losing answers", async ({ page }) => {
  await seed(page, { movies: makeMovies(6) });
  await startMode(page, "full");
  for (let i = 0; i < 4; i++) await answerOnce(page);

  // delete one movie mid-ranking, add a new one
  await page.goto("/#/library");
  await page.getByRole("button", { name: /Film 03.*open details/ }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toContainText("removed from your library and your ranking");
  await page.getByTestId("confirm").click();
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem("filmoteka:v3:data"));
    d.movies.push({ id: "e2e-0", title: "Film 00", year: 1990, addedAt: "2025-02-01T00:00:00Z" });
    localStorage.setItem("filmoteka:v3:data", JSON.stringify(d));
  });
  await page.goto("/#/ranking");
  await page.reload();
  await expect(page.getByTestId("progress-text")).toContainText("4 done"); // answers kept
  await expect(page.getByTestId("new-movies-banner")).toContainText("1 movie");
  await page.getByRole("button", { name: "Include them" }).click();
  await rankToEnd(page);
  await page.goto("/#/ranking/results");
  const titles = await page.locator(".podium__title, .rank-row__title").allInnerTexts();
  expect(titles.map(numberOf)).toEqual([0, 1, 2, 4, 5, 6]);

  // deleting from a finished ranking keeps it finished
  await page.goto("/#/library");
  await page.getByRole("button", { name: /Film 05.*open details/ }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByTestId("confirm").click();
  await page.goto("/#/ranking/results");
  expect((await page.locator(".podium__title, .rank-row__title").allInnerTexts()).map(numberOf)).toEqual([0, 1, 2, 4, 6]);
});

test("edge cases: 0 and 1 movies cannot start a ranking", async ({ page }) => {
  await seed(page);
  await page.goto("/#/ranking");
  await expect(page.getByText("You need at least two movies")).toBeVisible();
  await seed(page, { movies: makeMovies(1) });
  await page.goto("/#/ranking");
  await expect(page.getByText("You need at least two movies")).toBeVisible();
  await expect(page.getByTestId("start-ranking")).toHaveCount(0);
});

test("backup includes uploaded posters, never the TMDB key, and restores", async ({ page }, testInfo) => {
  await seed(page, { movies: makeMovies(2) });
  // Save a (stubbed) key
  await page.unroute("**/api.themoviedb.org/**");
  await page.route("**/api.themoviedb.org/**", (route) => {
    testInfo.tmdbRequests.push(route.request());
    return route.fulfill({ status: 200, contentType: "application/json", body: '{"images":{}}' });
  });
  await page.goto("/#/settings");
  await page.getByTestId("tmdb-key").fill(FAKE_KEY);
  await page.getByRole("button", { name: "Check & save" }).click();
  await expect(page.getByText("TMDB key saved")).toBeVisible();
  // key is sent as a header, never in the URL
  const req = testInfo.tmdbRequests.at(-1);
  expect(req.url()).not.toContain(FAKE_KEY);
  expect(req.headers()["authorization"]).toBe(`Bearer ${FAKE_KEY}`);
  // the key is never rendered
  expect(await page.content()).not.toContain(FAKE_KEY);

  // upload a poster
  await page.goto("/#/library");
  await page.getByRole("button", { name: /Film 01.*open details/ }).click();
  await page.locator("input[type=file][accept='image/*']").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: TINY_PNG });
  await page.getByTestId("save-movie").click();
  await expect(page.getByText("Movie updated.")).toBeVisible();

  await page.goto("/#/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("backup").click()]);
  const text = await readDownload(download);
  expect(text).not.toContain(FAKE_KEY);
  const backup = JSON.parse(text);
  expect(backup.kind).toBe("filmoteka-backup");
  expect(backup.posters["e2e-1"]).toMatch(/^data:image\/jpeg;base64,/);

  // collection CSV export must not contain the key either
  const [csvDl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-collection").click()]);
  expect(await readDownload(csvDl)).not.toContain(FAKE_KEY);

  // wipe everything, then restore
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByTestId("confirm")).toBeDisabled();
  await page.getByTestId("wipe-check").check();
  await page.getByTestId("confirm").click();
  await expect(page.getByText("All data deleted.")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("tmdb")))).toEqual([]);

  await page.getByTestId("restore-input").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.getByTestId("confirm").click();
  await expect(page.getByText("Restored 2 movies.")).toBeVisible();
  await page.goto("/#/library");
  await expect(page.locator(".tile")).toHaveCount(2);
  await expect(page.locator(".tile", { hasText: "Film 01" }).locator("img[src^='blob:']")).toHaveCount(1);
  await expect(page.locator(".tile", { hasText: "Film 02" }).locator("img")).toHaveCount(0);
  // key is not restored
  await page.goto("/#/settings");
  await expect(page.getByTestId("tmdb-key")).toBeVisible();
});

test("works without an API key and never calls TMDB", async ({ page }, testInfo) => {
  await seed(page, { movies: makeMovies(3) });
  for (const r of ["/#/", "/#/library", "/#/ranking", "/#/stats", "/#/settings"]) {
    await page.goto(r);
    await expect(page.locator("main h1")).toBeVisible();
  }
  await page.goto("/#/library");
  await page.getByRole("button", { name: /Film 01.*open details/ }).click();
  await expect(page.getByText("Add your TMDB key in")).toBeVisible();
  // TMDB attribution: notice + official logo, large enough to read
  await page.keyboard.press("Escape");
  await page.goto("/#/settings");
  await expect(page.getByText("This product uses the TMDB API but is not endorsed or certified by TMDB.")).toBeVisible();
  const logo = page.getByTestId("tmdb-logo");
  await expect(logo).toBeVisible();
  expect((await logo.boundingBox()).height).toBeGreaterThanOrEqual(48);
  expect(testInfo.tmdbRequests).toHaveLength(0);
});

test("language and theme persist after reload", async ({ page }) => {
  await seed(page, { movies: makeMovies(3), settings: { theme: "system" } });
  await page.goto("/#/settings");
  await page.getByRole("radio", { name: "Lietuvių" }).click();
  await page.getByRole("radio", { name: "Šviesi" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveAttribute("lang", "lt");
  await expect(page.getByRole("heading", { name: "Nustatymai" })).toBeVisible();
  await page.goto("/#/library");
  await expect(page.locator(".page-subtitle")).toHaveText("3 filmai");
  await page.goto("/#/settings");
  await page.getByRole("radio", { name: "Tamsi" }).click();
  await page.getByRole("radio", { name: "English" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("no horizontal overflow on any page", async ({ page }) => {
  const movies = makeMovies(14);
  movies[0].title = "An Extremely Long Synthetic Movie Title That Keeps Going And Going Without Stopping";
  await seed(page, { movies });
  for (const r of ["/#/", "/#/library", "/#/ranking", "/#/ranking/results", "/#/stats", "/#/settings"]) {
    await page.goto(r);
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, r).toBeLessThanOrEqual(0);
  }
  await startMode(page, "full");
  await page.evaluate(() => window.scrollTo(0, 0));
  // both choices and the undo button fit in the first screen
  await expect(page.getByTestId("choice-left")).toBeInViewport();
  await expect(page.getByTestId("choice-right")).toBeInViewport();
  await expect(page.getByTestId("undo")).toBeInViewport();
  await expect(page.getByTestId("skip")).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("migrates data from the original version", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem(
      "filmoteka_movies_v2",
      JSON.stringify([
        { id: 1700000000000.5, title: "Legacy One", year: "1999", poster: null },
        { id: 1700000000001.5, title: "Legacy Two", year: "", poster: null },
      ]),
    );
  });
  await page.reload();
  await expect(page.getByText("Your movies from the previous version were imported.")).toBeVisible();
  await expect(page.getByTestId("stat-total")).toHaveText("2");
  expect(await page.evaluate(() => localStorage.getItem("filmoteka_movies_v2"))).not.toBeNull();
});
