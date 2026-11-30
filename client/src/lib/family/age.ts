/**
 * Age at death, as honestly as the dates allow.
 * - Both dates given to the day: an exact age ("56").
 * - Otherwise: the range implied by the earliest/latest possible years ("56–61"),
 *   allowing for an unknown birthday within the year.
 * - Either date missing or open-ended: no age.
 */
import type { Person } from "./data";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december"];

/**
 * Parse "25 April 1284", "1 Feb 1352", "June 1239" or "1332-07-06". d is 0 when
 * only the month is known. Anything approximate returns undefined.
 */
export function exactDate(text: string): { y: number; m: number; d: number } | undefined {
  const t = text.trim();
  if (/\b(c\.|c(?=\d)|about|circa|before|after|or|probably|possibly)\b|\?|[–/]/i.test(t)) return undefined;
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return { y: +iso[1], m: +iso[2], d: +iso[3] };
  const dmy = t.match(/^(?:(\d{1,2})\s+)?([A-Za-z]+)\.?\s+(\d{4})$/);
  if (!dmy || dmy[2].length < 3) return undefined;
  const m = MONTHS.findIndex(name => name.startsWith(dmy[2].toLowerCase().slice(0, 3)));
  return m < 0 ? undefined : { y: +dmy[3], m: m + 1, d: dmy[1] ? +dmy[1] : 0 };
}

function yearRange(text: string, from?: string, to?: string): [number, number] | undefined {
  const lo = Number.parseInt(from ?? "", 10);
  const hi = Number.parseInt(to ?? "", 10);
  if (Number.isFinite(lo) && Number.isFinite(hi)) return [lo, hi];
  if (from !== undefined || to !== undefined) {
    // Pack data with one side open ("before 1113") gives no reliable range.
    if (Number.isFinite(lo) || Number.isFinite(hi)) return undefined;
  }
  // Old-style CSVs: read years from the text.
  if (/\b(before|after)\b/i.test(text)) return undefined;
  const years = [...text.matchAll(/(?<!\d)(\d{4})(?!\d)/g)].map(match => +match[1]);
  if (!years.length) return undefined;
  const approximate = /\b(c\.|c(?=\d)|about|circa)|\?/i.test(text) && years.length === 1;
  return approximate ? [years[0] - 2, years[0] + 2] : [Math.min(...years), Math.max(...years)];
}

/** "56", "56–61", or "" when it cannot be worked out. */
export function ageAtDeath(person: Person): string {
  if (!person.birth.trim() || !person.death.trim()) return "";
  // A date recorded as unknown ("?", "? (possibly c. 1086)") gives no age, whatever the guess.
  if ([person.birth, person.death].some(text => /^\s*\?/.test(text))) return "";
  const born = exactDate(person.birth);
  const died = exactDate(person.death);
  // Exact when the days are known, or the months differ (so the birthday's side is certain).
  if (born && died && ((born.d && died.d) || born.m !== died.m)) {
    let age = died.y - born.y;
    if (died.m < born.m || (died.m === born.m && died.d < born.d)) age -= 1;
    return age >= 0 ? String(age) : "";
  }
  const extra = person.extra ?? {};
  const b = yearRange(person.birth, extra.birth_from, extra.birth_to);
  const d = yearRange(person.death, extra.death_from, extra.death_to);
  if (!b || !d) return "";
  const low = Math.max(0, d[0] - b[1] - 1);
  const high = d[1] - b[0];
  if (high < 0) return "";
  return low === high ? String(low) : `${low}–${high}`;
}

/** "aged 56" / "aged 56–61" / "". */
export const agedLabel = (person: Person): string => {
  const age = ageAtDeath(person);
  return age ? `aged ${age}` : "";
};
