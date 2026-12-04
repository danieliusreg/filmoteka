/** Collection statistics, computed only from the user's real data. */

export function decadeOf(year) {
  return Number.isInteger(year) ? Math.floor(year / 10) * 10 : null;
}

export function collectionStats(movies, { result = null, rankedIds = new Set() } = {}) {
  const total = movies.length;
  const withYear = movies.filter((m) => Number.isInteger(m.year));
  const byDecadeMap = new Map();
  for (const m of withYear) {
    const d = decadeOf(m.year);
    byDecadeMap.set(d, (byDecadeMap.get(d) || 0) + 1);
  }
  const decades = [...byDecadeMap.entries()].sort((a, b) => a[0] - b[0]).map(([decade, count]) => ({ decade, count }));

  const genreCounts = new Map();
  let withGenres = 0;
  for (const m of movies) {
    if (m.genreIds?.length) {
      withGenres++;
      for (const g of m.genreIds) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
    }
  }
  const genres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id, count]) => ({ id, count }));

  const years = withYear.map((m) => m.year);
  return {
    total,
    ranked: result ? result.length : 0,
    inRanking: rankedIds.size,
    withYear: withYear.length,
    withoutYear: total - withYear.length,
    oldest: years.length ? Math.min(...years) : null,
    newest: years.length ? Math.max(...years) : null,
    decades,
    withGenres,
    genres,
  };
}
