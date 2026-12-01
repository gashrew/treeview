import type { Person } from "./data";
import { PACK_CATEGORY_FIELDS } from "./pack";

export const NEUTRAL_COLOUR = "#94a3b8";

const MONARCH_COLOUR = "#d5a525";
const PALETTE = [
  "#2776d0",
  "#078bb4",
  "#7c63ba",
  "#329478",
  "#c26772",
  "#b47738",
  "#596fc1",
  "#428b92",
  "#aa62a0",
  "#697f42",
  "#b85f42",
  "#657a98",
];

// Code-point ordering is deterministic across browsers and locales.
const compareValues = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/**
 * Only type and populated extra CSV columns are category fields. Built-in
 * identity, relationships, dates, notes, sources and uncertainty are not offered.
 * Extra headers are intentionally not filtered or normalized: even an extra
 * named "notes" is independent of the built-in notes property.
 */
export function colourFields(
  people: Person[]
): { key: string; label: string }[] {
  const headers = new Set<string>();
  // Pack data has many free-text and internal fields; offer only real categories.
  const pack = people.some(person => "record_status" in person.extra);
  for (const person of people) {
    for (const [header, value] of Object.entries(person.extra)) {
      if (value.trim() && (!pack || PACK_CATEGORY_FIELDS.has(header))) headers.add(header);
    }
  }
  return [
    ...(people.some(person => person.type.trim())
      ? [{ key: "type", label: "Type" }]
      : []),
    ...[...headers].sort(compareValues).map(header => ({
      key: `extra:${header}`,
      label: header,
    })),
  ];
}

/** Preserve the actual value's meaning and case; only surrounding space is removed. */
export function categoryValue(person: Person, field: string): string {
  if (field === "type") return person.type.trim();
  if (!field.startsWith("extra:")) return "";
  const header = field.slice(6);
  // Object prototype properties must never become accidental categories.
  return Object.prototype.hasOwnProperty.call(person.extra, header)
    ? person.extra[header].trim()
    : "";
}

/** Restrict overrides to opaque CSS hex colours and normalize for native inputs. */
function hexColour(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value))
    return undefined;
  const hex = value.slice(1).toLowerCase();
  return `#${hex.length === 3 ? [...hex].map(digit => digit + digit).join("") : hex}`;
}

/**
 * The parent owns per-field overrides; this function receives only the active
 * field's category-to-colour record. Map keys are categoryValue() results.
 * Assignment is stable for the same category set, irrespective of row order.
 * No selected/recognized field yields an empty map. Missing values are always
 * neutral (including when an override for the empty string was supplied).
 */
export function categoryColours(
  people: Person[],
  field: string,
  overrides: Record<string, string>
): Map<string, string> {
  if (field !== "type" && !field.startsWith("extra:")) return new Map();

  const categories = [
    ...new Set(people.map(person => categoryValue(person, field))),
  ];
  const colours = new Map<string, string>();
  let paletteIndex = 0;
  for (const category of categories.filter(Boolean).sort(compareValues)) {
    const monarch = field === "type" && category.toLowerCase() === "monarch";
    const fallback = monarch
      ? MONARCH_COLOUR
      : (PALETTE[paletteIndex++ % PALETTE.length] ?? NEUTRAL_COLOUR);
    const override = Object.prototype.hasOwnProperty.call(overrides, category)
      ? hexColour(overrides[category])
      : undefined;
    colours.set(category, override ?? fallback);
  }
  if (categories.includes("")) colours.set("", NEUTRAL_COLOUR);
  return colours;
}
