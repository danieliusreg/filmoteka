import en from "./en.js";
import lt from "./lt.js";

export const LANGUAGES = { en, lt };
const plural = {
  en: new Intl.PluralRules("en"),
  lt: new Intl.PluralRules("lt"),
};

/**
 * Returns a translate function.
 *   t("nav.library")
 *   t("count.movies", { n: 3 })   // plural forms: { one, few, many, other }
 * Missing keys fall back to English, then to the key itself.
 */
export function makeT(lang) {
  const dict = LANGUAGES[lang] || en;
  const rules = plural[lang] || plural.en;
  return function t(key, vars) {
    let entry = dict[key] ?? en[key];
    if (entry === undefined) return key;
    if (typeof entry === "object") {
      const n = vars?.n ?? 0;
      const form = rules.select(n);
      entry = entry[form] ?? entry.other;
    }
    if (vars) entry = entry.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
    return entry;
  };
}

export function formatDate(iso, lang) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return "";
  return new Intl.DateTimeFormat(lang === "lt" ? "lt-LT" : "en-GB", { year: "numeric", month: "short", day: "numeric" }).format(d);
}
