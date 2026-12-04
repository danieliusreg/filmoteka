// Shared helpers for the end-to-end tests. All movie data is synthetic.

export const FAKE_KEY = "e2e-fake-token-" + "x".repeat(48); // never a real key

/** Synthetic movies "Film 01".."Film NN"; the true preference is the number. */
export function makeMovies(n, start = 1) {
  return Array.from({ length: n }, (_, i) => {
    const k = start + i;
    return { id: `e2e-${k}`, title: `Film ${String(k).padStart(2, "0")}`, year: 1990 + k, addedAt: `2025-01-${String((k % 28) + 1).padStart(2, "0")}T10:00:00Z` };
  });
}

export async function seed(page, { movies = [], ranking = null, settings = {} } = {}) {
  await page.goto("/");
  await page.evaluate(
    ([movies, ranking, settings]) => {
      localStorage.clear();
      localStorage.setItem("filmoteka:v3:data", JSON.stringify({ schema: 3, movies, ranking }));
      localStorage.setItem("filmoteka:v3:settings", JSON.stringify({ theme: "dark", lang: "en", ...settings }));
    },
    [movies, ranking, settings],
  );
  await page.reload();
}

export const numberOf = (title) => Number(title.match(/(\d+)/)[1]);

/** Answers the current duel like a user whose favourite is the lowest number. */
export async function answerOnce(page) {
  const left = await page.getByTestId("choice-left").locator(".choice__title").innerText();
  const right = await page.getByTestId("choice-right").locator(".choice__title").innerText();
  const side = numberOf(left) < numberOf(right) ? "left" : "right";
  await page.getByTestId(`choice-${side}`).click();
  // wait for the double-click guard to release
  await page.waitForTimeout(360);
  return { left, right };
}

export async function rankToEnd(page, max = 200) {
  for (let i = 0; i < max; i++) {
    if (await page.getByTestId("ranking-done").isVisible()) return i;
    await answerOnce(page);
  }
  throw new Error("ranking did not finish");
}

export async function readDownload(download) {
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

/** 1×1 PNG used as a "user uploaded poster". */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Opens the "Add movie" dialog on desktop (sidebar) or phone (top bar + menu). */
export async function openAddMovie(page) {
  if (page.viewportSize().width < 640) {
    await page.getByRole("banner").getByRole("button", { name: "Add" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Add movie/ }).click();
  } else {
    await page.getByRole("complementary").getByRole("button", { name: "Add movie" }).click();
  }
  await page.locator("input[name=title]").waitFor();
}

/** Opens the Ranking page and starts a mode with its default options. */
export async function startMode(page, mode) {
  await page.goto("/#/ranking");
  const picker = page.getByTestId(`mode-${mode}`);
  if (!(await picker.isVisible())) await page.getByTestId("new-ranking").click();
  await page.getByTestId(`mode-${mode}`).click();
  await page.getByTestId("start-ranking").click();
  await page.getByTestId("choice-left").waitFor();
}

/** Synthetic movies with star ratings: `ratings` is an array of numbers. */
export function makeRatedMovies(ratings) {
  return ratings.map((rating, i) => ({ ...makeMovies(1, i + 1)[0], rating, ratingSource: "letterboxd" }));
}
