/**
 * Pack format (docs/DATA-FORMAT.md) → the app's Person model.
 *
 * A pack is converted into the canonical single-table form and then passed
 * through the existing importer, so every existing validation (unique IDs,
 * cycles, missing parents, children status) and view keeps working. Pack-only
 * columns travel in `person.extra`; relationship details travel as JSON extras.
 */
import {
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
  type FamilyDataset,
  type Person,
} from "./data";

export type Row = Record<string, string>;

export interface PackInput {
  /** File or folder label, shown in notices. */
  label: string;
  meta: Record<string, unknown>;
  people: Row[];
  relationships: Row[];
  conflicts: Row[];
  periods: Row[];
}

export interface ParentLink {
  status: string;
  legitimate: string;
  note: string;
  sources: string[];
  record_status: string;
}

export interface OtherLink {
  type: string;
  with: string;
  status: string;
  start: string;
  end: string;
  end_reason: string;
  note: string;
  sources: string[];
}

export interface Conflict {
  related_id: string;
  field: string;
  values: { value: string; source: string }[];
  chosen: string;
  reason: string;
  checked_by: string;
  checked_on: string;
}

/** People columns carried as extras, in display order. */
export const PACK_PERSON_FIELDS = [
  "summary", "sex", "birth_name", "birth_from", "birth_to", "death_from", "death_to",
  "birth_order", "birth_place", "death_place", "burial_place", "died_young", "living",
  "public_figure", "house", "titles", "occupation", "further_reading", "portrait",
  "portrait_licence", "wikidata", "record_status", "checked_by", "checked_on",
] as const;

/** Internal JSON extras written by this adapter. */
export const PACK_JSON_FIELDS = ["parent_links", "other_links", "conflicts", "pack"] as const;

/** Extras that make sensible colour categories. */
export const PACK_CATEGORY_FIELDS = new Set([
  "house", "record_status", "sex", "died_young", "living", "public_figure", "occupation",
]);

const PARENT_TYPES = new Set(["parent", "adoptive_parent", "step_parent"]);
const RELATIONSHIP_TYPES = new Set([...PARENT_TYPES, "spouse", "partner", "sibling"]);
const STATUS_RANK: Record<string, number> = {
  user_verified: 4, researched: 3, needs_source: 2, imported: 1, "": 0,
};

const split = (value: string | undefined): string[] =>
  (value || "").split("|").map(item => item.trim()).filter(Boolean);
const get = (row: Row, key: string): string => (row[key] ?? "").trim();

/** Turn one or more packs into a dataset. Later packs add to earlier ones. */
export function buildPackDataset(packs: PackInput[]): FamilyDataset {
  const warnings: string[] = [];
  const people = new Map<string, Row & { _pack: string }>();

  for (const pack of packs) {
    for (const [index, row] of pack.people.entries()) {
      const id = get(row, "id");
      const name = get(row, "name");
      if (!id || !name) {
        warnings.push(`${pack.label}: people row ${index + 2} has no id or name and was skipped.`);
        continue;
      }
      const existing = people.get(id);
      if (existing) {
        const keep = STATUS_RANK[get(existing, "record_status")] ?? 0;
        const challenger = STATUS_RANK[get(row, "record_status")] ?? 0;
        warnings.push(
          `${id} appears in both ${existing._pack} and ${pack.label}; the ${challenger > keep ? pack.label : existing._pack} record was kept (stronger or earlier record status).`
        );
        if (challenger <= keep) continue;
      }
      people.set(id, { ...row, _pack: pack.label });
    }
  }

  const parents = new Map<string, Map<string, ParentLink>>();
  const others = new Map<string, OtherLink[]>();
  const spouses = new Map<string, Record<string, unknown>>();
  const seenPairs = new Set<string>();

  for (const pack of packs) {
    for (const [index, row] of pack.relationships.entries()) {
      const from = get(row, "from_id");
      const to = get(row, "to_id");
      const type = get(row, "type");
      const where = `${pack.label}: relationships row ${index + 2}`;
      if (!from || !to || !RELATIONSHIP_TYPES.has(type)) {
        warnings.push(`${where} is incomplete or has an unknown type "${type}" and was skipped.`);
        continue;
      }
      if (from === to) {
        warnings.push(`${where} links ${from} to themselves and was skipped.`);
        continue;
      }
      for (const id of [from, to])
        if (!people.has(id))
          warnings.push(`${where} refers to ${id}, who is not in the open packs (perhaps in another pack).`);
      const sources = split(row.sources);
      if (type === "parent") {
        const links = parents.get(to) ?? new Map<string, ParentLink>();
        links.set(from, {
          status: get(row, "status") || "secure",
          legitimate: get(row, "legitimate"),
          note: get(row, "note"),
          sources,
          record_status: get(row, "record_status"),
        });
        parents.set(to, links);
        continue;
      }
      const pair = `${type}:${[from, to].sort().join("|")}`;
      if (seenPairs.has(pair)) {
        warnings.push(`${where} repeats an existing ${type} link between ${from} and ${to}; the first was kept.`);
        continue;
      }
      seenPairs.add(pair);
      const base = {
        status: get(row, "status"), start: get(row, "start"), end: get(row, "end"),
        end_reason: get(row, "end_reason"), note: get(row, "note"), sources,
      };
      if (type === "spouse") {
        for (const [a, b] of [[from, to], [to, from]]) {
          const record = spouses.get(a) ?? {};
          // The map understands married / annulled / uncertain.
          const status = base.status === "married" || base.status === "annulled" ? base.status : "uncertain";
          record[b] = {
            status, start: base.start, end: base.end, sources,
            notes: [base.status === "betrothed" ? "Betrothal only." : "", base.note, base.end_reason ? `Ended by ${base.end_reason}.` : ""]
              .filter(Boolean).join(" "),
          };
          spouses.set(a, record);
        }
      }
      // Directed parent types stay one-way; the rest are symmetric.
      const pairs = PARENT_TYPES.has(type) ? [[to, from]] : [[from, to], [to, from]];
      for (const [a, b] of pairs) {
        const list = others.get(a) ?? [];
        list.push({ type, with: b, ...base });
        others.set(a, list);
      }
    }
  }

  const conflicts = new Map<string, Conflict[]>();
  for (const pack of packs) {
    for (const row of pack.conflicts) {
      const id = get(row, "person_id");
      if (!id) continue;
      const values = ["a", "b", "c", "d"]
        .map(letter => ({ value: get(row, `value_${letter}`), source: get(row, `source_${letter}`) }))
        .filter(item => item.value || item.source);
      const list = conflicts.get(id) ?? [];
      list.push({
        related_id: get(row, "related_id"), field: get(row, "field"), values,
        chosen: get(row, "chosen"), reason: get(row, "reason"),
        checked_by: get(row, "checked_by"), checked_on: get(row, "checked_on"),
      });
      conflicts.set(id, list);
    }
  }

  const draft: Person[] = [...people.values()].map(row => {
    const id = get(row, "id");
    const parentLinks = parents.get(id) ?? new Map();
    const extra: Record<string, string> = {};
    for (const field of PACK_PERSON_FIELDS) extra[field] = get(row, field);
    extra.parent_links = parentLinks.size ? JSON.stringify(Object.fromEntries(parentLinks)) : "";
    extra.other_links = others.has(id) ? JSON.stringify(others.get(id)) : "";
    extra.conflicts = conflicts.has(id) ? JSON.stringify(conflicts.get(id)) : "";
    extra.spouse_ids = spouses.has(id) ? Object.keys(spouses.get(id)!).join("|") : "";
    extra.spouse_details = spouses.has(id) ? JSON.stringify(spouses.get(id)) : "";
    extra.pack = row._pack;
    return {
      id,
      name: get(row, "name"),
      parentIds: [...parentLinks.keys()],
      birth: get(row, "birth"),
      death: get(row, "death"),
      aliases: split(row.aliases),
      notes: get(row, "notes"),
      sources: split(row.sources),
      type: get(row, "type"),
      uncertainty: get(row, "uncertainty"),
      childrenStatus: "unknown",
      extra,
    };
  });

  // Round-trip through the canonical importer for its validation and derived fields.
  const csv = exportFamilyCSV(draft);
  const dataset = importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers));
  return { people: dataset.people, warnings: [...warnings, ...dataset.warnings] };
}

/** Accessors used by the views. All tolerate people loaded from old-style CSVs. */
const json = <T,>(person: Person, key: string, fallback: T): T => {
  try {
    const raw = person.extra[key];
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
export const parentLinks = (person: Person): Record<string, ParentLink> =>
  json(person, "parent_links", {});
export const otherLinks = (person: Person): OtherLink[] => json(person, "other_links", []);
export const personConflicts = (person: Person): Conflict[] => json(person, "conflicts", []);
export const extraValue = (person: Person, key: string): string => (person.extra[key] ?? "").trim();
export const recordStatus = (person: Person): string => extraValue(person, "record_status");
export const diedYoung = (person: Person): boolean =>
  ["infant", "child"].includes(extraValue(person, "died_young").toLowerCase());
export const isPackPerson = (person: Person): boolean => "record_status" in person.extra;

/** True only when a parent link is explicitly disputed or legal-only. Never inferred from prose. */
export function parentageQualified(person: Person): "disputed" | "legal" | "" {
  const statuses = Object.values(parentLinks(person)).map(link => link.status);
  if (statuses.includes("disputed")) return "disputed";
  if (statuses.includes("legal")) return "legal";
  return "";
}

export const STATUS_LABELS: Record<string, string> = {
  secure: "secure",
  probable: "probable",
  disputed: "disputed",
  legal: "legal parent (biological parentage questioned)",
  user_verified: "Verified by you",
  researched: "Researched",
  needs_source: "Needs a source",
  imported: "Imported, not checked",
};

// ---------------------------------------------------------------- file reading

export interface PackFile {
  name: string;
  /** CSV or JSON text, or Excel sheets keyed by lower-case sheet name. */
  text?: string;
  sheets?: Record<string, Row[]>;
}

const base = (name: string): string =>
  name.split(/[\\/]/).pop()!.toLowerCase().replace(/\.(csv|json|tsv)$/, "");

/** Group selected files into a pack. Files are recognised by name: people, relationships, conflicts, periods, pack.json. */
export function packFromFiles(files: PackFile[], label: string): PackInput {
  const pack: PackInput = { label, meta: {}, people: [], relationships: [], conflicts: [], periods: [] };
  const tables = ["people", "relationships", "conflicts", "periods"] as const;
  for (const file of files) {
    if (file.sheets) {
      for (const table of tables) if (file.sheets[table]) pack[table].push(...file.sheets[table]);
      const metaRows = file.sheets.pack;
      if (metaRows) for (const row of metaRows) Object.assign(pack.meta, row);
      continue;
    }
    const name = base(file.name);
    if (name === "pack" && file.text !== undefined) {
      try {
        pack.meta = JSON.parse(file.text);
      } catch {
        throw new Error(`${file.name} is not valid JSON.`);
      }
      continue;
    }
    const table = tables.find(t => name === t || name.endsWith(`-${t}`) || name.endsWith(`_${t}`));
    if (!table || file.text === undefined) continue;
    pack[table].push(...parseCSV(file.text).rows);
  }
  if (!pack.people.length)
    throw new Error("No people found. A pack needs a people.csv file (or a 'people' sheet in a workbook).");
  if (typeof pack.meta.title === "string" && pack.meta.title) pack.label = pack.meta.title;
  return pack;
}

/** Convert one Excel sheet (array of rows, first row headers) into records. */
export function sheetRows(data: unknown[][]): Row[] {
  const [header = [], ...rows] = data;
  const keys = header.map(cell => String(cell ?? "").trim());
  return rows
    .filter(row => row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== ""))
    .map(row =>
      Object.fromEntries(keys.map((key, i) => [key, cellText(row[i])]).filter(([key]) => key))
    );
}

function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell);
}

/**
 * Whether to show the warning marker on a person. For pack data this is only an
 * explicitly disputed or legal-only parent link. Old single-CSV data has no such
 * field, so any uncertainty text is used, as before.
 */
export function flagged(person: Person): boolean {
  return isPackPerson(person) ? parentageQualified(person) !== "" : Boolean(person.uncertainty);
}

/** Parent-edge qualification for the relationship map. */
export function parentEdgeStatus(child: Person, parentId: string): { uncertain: boolean; label: string; notes: string } {
  if (!isPackPerson(child)) {
    return {
      uncertain: Boolean(child.uncertainty),
      label: child.uncertainty ? "Recorded parent (qualification in record)" : "Recorded parent",
      notes: child.uncertainty,
    };
  }
  const link = parentLinks(child)[parentId];
  const status = link?.status || "secure";
  const uncertain = status === "disputed" || status === "legal" || status === "probable";
  return {
    uncertain,
    label: uncertain ? `Recorded parent (${STATUS_LABELS[status] ?? status})` : "Recorded parent",
    notes: link?.note ?? "",
  };
}

export function flagLabel(person: Person): string {
  if (!isPackPerson(person)) return "Uncertain information";
  return parentageQualified(person) === "legal" ? "Parentage questioned" : "Disputed parentage";
}
