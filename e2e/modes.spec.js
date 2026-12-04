import { test, expect } from "@playwright/test";
import { seed, makeMovies, makeRatedMovies, startMode, answerOnce, numberOf, readDownload, FAKE_KEY } from "./helpers.js";

// Fake TMDB with a few synthetic-but-realistic fixtures. Never the real API.
const TMDB = {
  movie: [
    { q: "Hit Man", id: 11, title: "Hit Man", release_date: "2023-03-01", poster_path: null, vote_count: 3 },
    { q: "Hit Man", id: 12, title: "Hit Man", release_date: "2023-09-05", poster_path: "/hitman2023.jpg", vote_count: 2100, genre_ids: [35] },
    { q: "The Day of the Jackal", id: 4909, title: "The Day of the Jackal", release_date: "1973-05-16", poster_path: "/jackal1973.jpg", vote_count: 700 },
    { q: "Twins", id: 31, title: "Twins", release_date: "2000-01-01", poster_path: "/t1.jpg", vote_count: 10 },
    { q: "Twins", id: 32, title: "Twins", release_date: "2000-06-01", poster_path: "/t2.jpg", vote_count: 12 },
  ],
  tv: [{ q: "The Day of the Jackal", id: 222766, name: "The Day of the Jackal", first_air_date: "2024-11-07", poster_path: "/jackal2024.jpg", vote_count: 500, genre_ids: [80] }],
};

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.tmdbRequests = [];
  await page.route("**/api.themoviedb.org/**", (route) => {
    const u = new URL(route.request().url());
    testInfo.tmdbRequests.push(u.pathname);
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname.endsWith("/configuration")) return json({ images: {} });
    if (u.pathname.includes("/genre/")) return json({ genres: [{ id: 35, name: "Comedy" }, { id: 80, name: "Crime" }] });
    const isTv = u.pathname.endsWith("/search/tv");
    if (!isTv && !u.pathname.endsWith("/search/movie")) return json({});
    const q = u.searchParams.get("query");
    const y = u.searchParams.get(isTv ? "first_air_date_year" : "year");
    const results = (isTv ? TMDB.tv : TMDB.movie).filter((r) => r.q === q && (!y || (isTv ? r.first_air_date : r.release_date).startsWith(y)));
    return json({ results });
  });
  await page.route("**/image.tmdb.org/**", (route) => route.fulfill({ status: 404 }));
  page.on("pageerror", (e) => {
    throw e;
  });
});

async function finish(page, max = 400) {
  for (let i = 0; i < max; i++) {
    if (await page.getByTestId("ranking-done").isVisible()) return i;
    await answerOnce(page);
  }
  throw new Error("not finished");
}

test("mode picker shows estimates; Quick Ranking compares only within chosen rating groups", async ({ page }) => {
  // 4 × 5★, 4 × 4★, 4 × 3★ (better numbers get better stars, like a real user)
  await seed(page, { movies: makeRatedMovies([5, 5, 5, 5, 4, 4, 4, 4, 3, 3, 3, 3]) });
  await page.goto("/#/ranking");
  for (const m of ["quick", "top10", "full"]) await expect(page.getByTestId(`mode-${m}`)).toBeVisible();
  await page.getByTestId("mode-full").click();
  await expect(page.getByTestId("mode-estimate")).toContainText("at most 33 choices"); // merge sort bound for 12
  await page.getByTestId("mode-quick").click();
  // default groups: 4★ and up → two groups of 4 → at most 5 + 5
  await expect(page.getByTestId("mode-estimate")).toContainText("8 movies · at most 10 choices");
  await page.getByTestId("start-ranking").click();
  const asked = await finish(page);
  expect(asked).toBeLessThanOrEqual(10);
  await page.getByRole("button", { name: "View results" }).click();
  await expect(page.getByText("Approximate ranking")).toBeVisible();
  const titles = await page.locator(".quick-group .rank-row__title").allInnerTexts();
  // groups 5★ and 4★ are in true order, the 3★ group follows unsorted
  expect(titles.slice(0, 8).map(numberOf)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(new Set(titles.map(numberOf))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
});

test("Quick Ranking without ratings suggests importing them or another mode", async ({ page }) => {
  await seed(page, { movies: makeMovies(5) });
  await page.goto("/#/ranking");
  await page.getByTestId("mode-quick").click();
  await expect(page.getByText("None of your movies has a star rating yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import ratings.csv" })).toBeVisible();
  await expect(page.getByTestId("start-ranking")).toHaveCount(0);
});

test("Top 10 needs far fewer choices; candidate filter is explained; modes keep their progress", async ({ page }) => {
  const ratings = Array.from({ length: 40 }, (_, i) => (i < 15 ? 4.5 : 3));
  await seed(page, { movies: makeRatedMovies(ratings) });
  await page.goto("/#/ranking");
  await page.getByTestId("mode-top10").click();
  await page.getByTestId("min-4.5").click();
  await expect(page.getByText("Only movies rated ★★★★½ or higher take part")).toBeVisible();
  await expect(page.getByTestId("mode-estimate")).toContainText("15 movies · at most 50 choices"); // 14 + 9·4
  await page.getByTestId("start-ranking").click();
  const asked = await finish(page);
  expect(asked).toBeLessThanOrEqual(50);
  await page.getByRole("button", { name: "View results" }).click();
  await expect(page.getByTestId("top10-selection-note")).toBeVisible();
  const top = await page.locator(".podium__title, .rank-row__title").allInnerTexts();
  expect(top.map(numberOf)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  // start a full ranking: previous answers are reused, Top 10 stays finished
  await page.goto("/#/ranking");
  await page.getByTestId("new-ranking").click();
  await page.getByTestId("mode-full").click();
  await expect(page.getByText("Answers you already gave in other modes are reused")).toBeVisible();
  await page.getByTestId("start-ranking").click();
  await answerOnce(page);
  await page.reload();
  await expect(page.getByTestId("switch-top10")).toContainText("✓");
  await expect(page.getByTestId("progress-text")).toContainText("1 done");
  await page.getByTestId("switch-top10").click();
  await page.goto("/#/ranking/results");
  expect((await page.locator(".podium__title, .rank-row__title").allInnerTexts()).map(numberOf)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  await page.getByTestId("switch-full").click();
  await page.goto("/#/ranking");
  await expect(page.getByTestId("progress-text")).toContainText("1 done");
});

test("skip defers a question without choosing; a skipped-only question offers a tie; undo still works", async ({ page }) => {
  await seed(page, { movies: makeMovies(6) });
  await startMode(page, "full");
  const pairOf = async () => [await page.getByTestId("choice-left").locator(".choice__title").innerText(), await page.getByTestId("choice-right").locator(".choice__title").innerText()].sort().join("|");
  const first = await pairOf();
  await page.getByTestId("skip").click();
  await page.waitForTimeout(350);
  expect(await pairOf()).not.toBe(first);
  await expect(page.getByTestId("progress-text")).toContainText("0 done");
  await answerOnce(page);
  await expect(page.getByTestId("progress-text")).toContainText("1 done");
  await page.getByTestId("undo").click();
  await expect(page.getByTestId("progress-text")).toContainText("0 done");
  // skipping survives a reload
  await page.reload();
  expect(await pairOf()).not.toBe(first);

  // two movies: skipping leaves only the skipped question → tie button
  await seed(page, { movies: makeMovies(2) });
  await startMode(page, "full");
  await page.getByTestId("skip").click();
  await expect(page.getByTestId("only-skipped")).toBeVisible();
  await page.waitForTimeout(350);
  await page.getByTestId("skip").click(); // skipping again is allowed, nothing breaks
  await page.waitForTimeout(350);
  await page.getByTestId("tie").click();
  await expect(page.getByTestId("ranking-done")).toBeVisible();
});

test("manual order: buttons, keyboard and drag; persists after reload; new movies do not override it", async ({ page }) => {
  await seed(page, { movies: makeMovies(5) });
  await startMode(page, "full");
  await finish(page);
  await page.goto("/#/ranking/results");
  await page.getByTestId("adjust-order").click();
  const list = page.getByTestId("reorder-list");
  const order = async () => (await list.locator(".rank-row__title").allInnerTexts()).map(numberOf);
  expect(await order()).toEqual([1, 2, 3, 4, 5]);
  // button: move Film 01 down
  await page.getByRole("button", { name: "Move Film 01 down" }).click();
  expect(await order()).toEqual([2, 1, 3, 4, 5]);
  // keyboard: focus handle of position 5 and press Home
  await page.getByTestId("handle-5").focus();
  await page.keyboard.press("Home");
  expect(await order()).toEqual([5, 2, 1, 3, 4]);
  await page.keyboard.press("ArrowDown");
  expect(await order()).toEqual([2, 5, 1, 3, 4]);
  // drag: handle of position 1 to below position 3
  const handle = await page.getByTestId("handle-1").boundingBox();
  const target = await list.locator(".reorder__row").nth(2).boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, target.y + target.height * 0.8, { steps: 8 });
  await page.mouse.up();
  expect(await order()).toEqual([5, 1, 2, 3, 4]);
  await page.getByTestId("reorder-save").click();

  await page.reload();
  const shown = async () => (await page.locator(".podium__title, .rank-row__title").allInnerTexts()).map(numberOf);
  expect(await shown()).toEqual([5, 1, 2, 3, 4]);
  await expect(page.getByText("Includes your manual changes.")).toBeVisible();

  // a new movie is placed by the algorithm without moving the manual positions
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem("filmoteka:v3:data"));
    d.movies.push({ id: "e2e-0", title: "Film 00", year: 1990, addedAt: "2025-03-01T00:00:00Z" });
    localStorage.setItem("filmoteka:v3:data", JSON.stringify(d));
  });
  await page.goto("/#/ranking");
  await page.reload();
  await page.getByRole("button", { name: "Include them" }).click();
  await finish(page);
  await page.goto("/#/ranking/results");
  expect(await shown()).toEqual([0, 5, 1, 2, 3, 4]);
  // reset to the algorithm order
  await page.getByTestId("reset-manual").click();
  await page.getByTestId("confirm").click();
  expect(await shown()).toEqual([0, 1, 2, 3, 4, 5]);
});

test("ratings.csv: updates existing movies without duplicates, keeps manual ratings, sort and filter", async ({ page }) => {
  await seed(page, {
    movies: [
      { id: "a", title: "Alpha", year: 2001, addedAt: "2025-01-01T00:00:00Z", letterboxdUri: "https://boxd.it/aa" },
      { id: "b", title: "Beta", year: 2002, addedAt: "2025-01-02T00:00:00Z" },
      { id: "c", title: "Gamma", year: 2003, addedAt: "2025-01-03T00:00:00Z", rating: 2, ratingSource: "manual" },
    ],
  });
  const csv = [
    "Date,Name,Year,Letterboxd URI,Rating",
    "2024-01-01,Alpha (alt title),2001,https://boxd.it/aa,4.5", // matched by link
    "2024-01-02,Beta,2002,https://boxd.it/bb,3", // matched by title + year
    "2024-01-03,Gamma,2003,https://boxd.it/cc,5", // manual rating → kept
    "2024-01-04,Delta,2004,https://boxd.it/dd,0.5", // new movie
  ].join("\n");
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByTestId("csv-input").setInputFiles({ name: "ratings.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByTestId("count-new")).toHaveText("1");
  await expect(page.getByTestId("count-dup")).toHaveText("3");
  await expect(page.getByTestId("ratings-summary")).toContainText("2 movies in your library get a new rating");
  await expect(page.getByTestId("overwrite-manual")).not.toBeChecked();
  await page.getByTestId("do-import").click();
  await expect(page.getByTestId("ratings-done")).toContainText("Ratings updated: 2 · kept your own: 1");
  await page.getByRole("button", { name: "Done" }).click();

  await page.goto("/#/library");
  await expect(page.locator(".tile")).toHaveCount(4);
  await page.getByRole("radio", { name: "List" }).click();
  await page.getByLabel("Sort").selectOption("rating-desc");
  const rows = page.locator("[data-testid=library-list] tbody tr");
  await expect(rows.nth(0)).toContainText("Alpha");
  await expect(rows.nth(0)).toContainText("★★★★½");
  await expect(rows.nth(1)).toContainText("Beta");
  await expect(rows.nth(2)).toContainText("Gamma");
  await expect(rows.nth(2)).toContainText("★★");
  await expect(rows.nth(3)).toContainText("Delta");
  await page.getByTestId("rating-filter").selectOption("min-3");
  await expect(rows).toHaveCount(2);

  // manual edit of a rating
  await page.getByTestId("rating-filter").selectOption("all");
  await page.getByRole("button", { name: "Edit Delta" }).click();
  await page.getByTestId("rating-select").selectOption("4");
  await page.getByTestId("save-movie").click();
  await page.getByTestId("rating-filter").selectOption("min-3");
  await expect(rows).toHaveCount(3);
  await page.reload();
  await page.getByTestId("rating-filter").selectOption("min-4");
  await expect(rows).toHaveCount(2);
});

test("TMDB: manual search finds movies and series; a chosen poster is not replaced by automatic lookups", async ({ page }) => {
  await seed(page, {
    movies: [
      // wrong match made by the old automatic lookup
      { id: "j", title: "The Day of the Jackal", year: 2024, addedAt: "2025-01-01T00:00:00Z", tmdbId: 4909, posterPath: "/jackal1973.jpg" },
      { id: "h", title: "Hit Man", year: 2023, addedAt: "2025-01-02T00:00:00Z" },
      { id: "t", title: "Twins", year: 2000, addedAt: "2025-01-03T00:00:00Z" },
      { id: "m", title: "Chosen By Me", year: 2010, addedAt: "2025-01-04T00:00:00Z", tmdbId: 99, posterPath: "/mine.jpg", posterSource: "manual" },
    ],
  });
  await page.evaluate((k) => localStorage.setItem("filmoteka:v3:tmdb", k), FAKE_KEY);
  await page.reload();

  // missing posters: Hit Man is matched, Twins is ambiguous → review
  await page.goto("/#/library");
  await page.getByRole("button", { name: "Find posters & details" }).click();
  await page.getByTestId("posters-start").click();
  await expect(page.getByTestId("posters-result")).toContainText("Checked 2: 1 reliable matches");
  await expect(page.getByTestId("review-list")).toContainText("Twins");
  await page.getByRole("button", { name: "Done" }).click();

  // re-check automatic matches: the Jackal is corrected to the 2024 series; the manual one is untouched
  await page.getByRole("button", { name: "Find posters & details" }).click();
  await expect(page.getByText("1 poster you chose or uploaded yourself is never changed.")).toBeVisible();
  await page.getByTestId("scope-recheck").check();
  await page.getByTestId("posters-start").click();
  await expect(page.getByTestId("posters-result")).toContainText("1 changed");
  await page.getByRole("button", { name: "Done" }).click();
  const data = await page.evaluate(() => JSON.parse(localStorage.getItem("filmoteka:v3:data")).movies);
  const byId = Object.fromEntries(data.map((m) => [m.id, m]));
  expect(byId.j).toMatchObject({ tmdbId: 222766, tmdbType: "tv", posterPath: "/jackal2024.jpg", posterSource: "auto" });
  expect(byId.h).toMatchObject({ tmdbId: 12, posterPath: "/hitman2023.jpg" });
  expect(byId.t).toMatchObject({ matchStatus: "unsure", posterPath: null });
  expect(byId.m).toMatchObject({ tmdbId: 99, posterPath: "/mine.jpg", posterSource: "manual" });

  // review Twins manually: filter, open, pick the right one by type/year
  await page.getByTestId("status-filter").selectOption("review");
  await expect(page.locator(".tile")).toHaveCount(1);
  await page.getByRole("button", { name: /Twins.*open details/ }).click();
  await expect(page.getByText("The automatic search was not sure")).toBeVisible();
  await page.getByTestId("tmdb-search").click();
  await expect(page.getByTestId("tmdb-results").locator("li")).toHaveCount(2);
  await page.getByTestId("tmdb-results").getByRole("button").filter({ hasText: "Twins" }).nth(1).click();
  await expect(page.getByTestId("tmdb-current")).toContainText("chosen by you");
  await page.getByTestId("save-movie").click();
  const twins = await page.evaluate(() => JSON.parse(localStorage.getItem("filmoteka:v3:data")).movies.find((m) => m.id === "t"));
  expect(twins).toMatchObject({ posterSource: "manual", matchStatus: null });

  // series search for a title
  await page.getByTestId("status-filter").selectOption("all");
  await page.getByRole("button", { name: /Hit Man.*open details/ }).click();
  await page.getByTestId("tmdb-query").fill("The Day of the Jackal");
  await page.getByRole("radio", { name: "TV series" }).click();
  await page.locator("input[name=year]").fill("");
  await page.getByTestId("tmdb-search").click();
  await expect(page.getByTestId("tmdb-results")).toContainText("2024 · TV series");
});

test("data saved by the first redesign keeps its ranking progress", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    const movies = ["1", "2", "3", "4"].map((n) => ({ id: `e2e-${n}`, title: `Film 0${n}`, year: 2000, addedAt: "2025-01-01T00:00:00Z" }));
    localStorage.setItem(
      "filmoteka:v3:data",
      JSON.stringify({ schema: 3, movies, ranking: { version: 1, order: movies.map((m) => m.id), inserts: [], decisions: [{ w: "e2e-1", l: "e2e-2" }] } }),
    );
  });
  await page.reload();
  await page.goto("/#/ranking");
  await expect(page.getByTestId("switch-full")).toBeVisible();
  await expect(page.getByTestId("progress-text")).toContainText("1 done");
});

test("ranking export reflects the active mode and manual order", async ({ page }) => {
  await seed(page, { movies: makeRatedMovies([5, 5, 4]) });
  await startMode(page, "full");
  await finish(page);
  await page.goto("/#/ranking/results");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-ranking").click()]);
  expect(dl.suggestedFilename()).toMatch(/^filmoteka-full-/);
  const text = await readDownload(dl);
  expect(text).toContain("Position,Title,Year,Rating");
  expect(text).toContain("1,Film 01,1991,5");
});
