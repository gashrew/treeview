import { repairTextEncoding } from "./encoding";

export type ChildrenStatus = "unknown" | "none" | "recorded";

export interface Person {
  id: string;
  name: string;
  parentIds: string[];
  birth: string;
  death: string;
  aliases: string[];
  notes: string;
  sources: string[];
  type: string;
  uncertainty: string;
  childrenStatus: ChildrenStatus;
  extra: Record<string, string>;
}

export interface FamilyDataset {
  people: Person[];
  warnings: string[];
}

export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
  delimiter: string;
  encodingRepairs: number;
}

export interface ColumnMapping {
  name: string;
  id: string;
  parents: string[];
}

const CANONICAL_HEADERS = [
  "id",
  "name",
  "parent_ids",
  "birth",
  "death",
  "type",
  "aliases",
  "notes",
  "sources",
  "children_status",
  "uncertainty",
];

const normalizeHeader = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const METADATA_HEADERS = {
  birth: ["birth", "birthdate", "dateofbirth", "born", "dob"],
  death: ["death", "deathdate", "dateofdeath", "died", "dod"],
  type: ["type", "persontype", "recordtype", "kind"],
  aliases: ["aliases", "alias", "alternativenames", "othernames", "knownas"],
  notes: ["notes", "note", "description", "biography"],
  sources: ["sources", "source", "references", "citations"],
  childrenStatus: ["childrenstatus", "childstatus", "statusofchildren"],
  uncertainty: ["uncertainty", "uncertaintynotes", "uncertain"],
} satisfies Record<string, string[]>;

type MetadataKey = keyof typeof METADATA_HEADERS;

/** Count separators only in the first logical record, never inside quoted headers. */
function detectDelimiter(text: string): string {
  const counts = new Map([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  let quoted = false;
  text = text.replace(/^(?: *(?:\r\n|\r|\n))+/, "");
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (character === '"') {
      if (quoted && text[i + 1] === '"') i += 1;
      else quoted = !quoted;
    } else if (!quoted) {
      if (character === "\r" || character === "\n") break;
      if (counts.has(character))
        counts.set(character, counts.get(character)! + 1);
    }
  }
  return [...counts].reduce((best, candidate) =>
    candidate[1] > best[1] ? candidate : best
  )[0];
}

/** Strict CSV parsing with multiline quoted fields and preserved cell contents. */
export function parseCSV(text: string): CsvTable {
  const input = text.replace(/^(?:\uFEFF|ï»¿)/, "");
  const delimiter = detectDelimiter(input);
  const records: { cells: string[]; line: number }[] = [];
  let cells: string[] = [];
  let value = "";
  let state: "start" | "plain" | "quoted" | "closed" = "start";
  let line = 1;
  let recordLine = 1;
  let recordTouched = false;

  const finishField = () => {
    cells.push(value);
    value = "";
    state = "start";
  };
  const finishRecord = () => {
    finishField();
    // Ignore genuinely blank physical lines, not rows containing empty CSV cells.
    if (recordTouched || cells.length > 1 || cells[0].trim() !== "") {
      records.push({ cells, line: recordLine });
    }
    cells = [];
    recordTouched = false;
  };
  const malformed = (message: string): never => {
    throw new Error(`Malformed CSV quoting at line ${line}: ${message}`);
  };

  for (let i = 0; i < input.length; i += 1) {
    const character = input[i];
    if (state === "quoted") {
      if (character === '"') {
        if (input[i + 1] === '"') {
          value += '"';
          i += 1;
        } else state = "closed";
      } else {
        value += character;
        if (character === "\n" || (character === "\r" && input[i + 1] !== "\n"))
          line += 1;
      }
      continue;
    }
    if (character === delimiter) {
      finishField();
      recordTouched = true;
    } else if (character === "\r" || character === "\n") {
      finishRecord();
      if (character === "\r" && input[i + 1] === "\n") i += 1;
      line += 1;
      recordLine = line;
    } else if (character === '"') {
      if (state !== "start")
        malformed('a quote must start a field; escape embedded quotes as "".');
      state = "quoted";
      recordTouched = true;
    } else {
      if (state === "closed")
        malformed("unexpected text after a closing quote.");
      value += character;
      state = "plain";
      if (character.trim() !== "") recordTouched = true;
    }
  }
  if (state === "quoted") malformed("unterminated quoted field.");
  if (
    recordTouched ||
    cells.length > 0 ||
    value.length > 0 ||
    state === "closed"
  )
    finishRecord();
  if (records.length === 0)
    throw new Error("CSV is empty; a header row is required.");

  let encodingRepairs = text.startsWith("ï»¿") ? 1 : 0;
  const repair = (value: string): string => {
    const restored = repairTextEncoding(value);
    encodingRepairs += restored.repairs;
    return restored.text;
  };
  const headers = records[0].cells.map(header => repair(header).trim());
  const seen = new Set<string>();
  for (const header of headers) {
    if (!header) throw new Error("CSV has an empty column header.");
    const key = header.toLowerCase();
    if (seen.has(key))
      throw new Error(`Duplicate CSV header ${JSON.stringify(header)}.`);
    seen.add(key);
  }
  const rows = records.slice(1).map(({ cells: row, line: rowLine }) => {
    if (row.length !== headers.length) {
      throw new Error(
        `CSV row width mismatch at line ${rowLine}: expected ${headers.length} fields, found ${row.length}.`
      );
    }
    return Object.fromEntries(
      headers.map((header, index) => [header, repair(row[index])])
    );
  });
  return { headers, rows, delimiter, encodingRepairs };
}

/** Suggestions are optional: importing always validates the user's actual mapping. */
export function suggestMapping(headers: string[]): ColumnMapping {
  const find = (candidates: string[]): string => {
    for (const candidate of candidates) {
      const header = headers.find(item => normalizeHeader(item) === candidate);
      if (header !== undefined) return header;
    }
    return "";
  };
  const combinedIds = find(["parentids", "parentid"]);
  const fatherId = find(["fatherid", "dadid"]);
  const motherId = find(["motherid", "momid"]);
  const combinedNames = find([
    "parents",
    "parent",
    "parentnames",
    "parentname",
  ]);
  const father = find(["fatherid", "father", "fathername", "dadid", "dad"]);
  const mother = find(["motherid", "mother", "mothername", "momid", "mom"]);
  const parents = combinedIds
    ? [combinedIds]
    : fatherId || motherId
      ? [fatherId || father, motherId || mother].filter(Boolean)
      : combinedNames
        ? [combinedNames]
        : [father, mother].filter(Boolean);
  return {
    name: find(["name", "personname", "fullname"]),
    id: find(["id", "personid", "uniqueid"]),
    parents,
  };
}

const splitValues = (value: string): string[] => [
  ...new Set(
    value
      .split(/[|;]/)
      .map(item => item.trim())
      .filter(Boolean)
  ),
];

// Metadata arrays use the canonical pipe separator. Semicolons can legitimately
// occur inside a source URL or an alias and must not be silently split there.
const splitMetadataValues = (value: string): string[] => [
  ...new Set(
    value
      .split("|")
      .map(item => item.trim())
      .filter(Boolean)
  ),
];

// Hex code points make reserved, whitespace and case-colliding extra headers
// reversible while keeping the actual data cells untouched.
const encodeExtraHeader = (key: string): string =>
  `extra:${[...key].map(character => character.codePointAt(0)!.toString(16)).join("-")}`;

function decodeExtraHeader(header: string): string {
  if (!/^extra:(?:[0-9a-f]+(?:-[0-9a-f]+)*)?$/.test(header)) return header;
  const encoded = header.slice(6);
  if (!encoded) return "";
  const points = encoded.split("-").map(point => Number.parseInt(point, 16));
  if (points.some(point => point > 0x10ffff)) return header;
  return points.map(point => String.fromCodePoint(point)).join("");
}

function addLookup(
  map: Map<string, Person[]>,
  key: string,
  person: Person
): void {
  const entries = map.get(key) ?? [];
  if (!entries.includes(person)) entries.push(person);
  map.set(key, entries);
}

/** Iterative DFS: genealogy depth is not constrained by the JavaScript call stack. */
function assertAcyclic(people: Person[], byId: Map<string, Person>): void {
  const color = new Map<string, number>();
  for (const person of people) {
    if (color.get(person.id) === 2) continue;
    const stack = [{ person, next: 0 }];
    color.set(person.id, 1);
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (frame.next >= frame.person.parentIds.length) {
        color.set(frame.person.id, 2);
        stack.pop();
        continue;
      }
      const parentId = frame.person.parentIds[frame.next++];
      const parent = byId.get(parentId);
      if (!parent || color.get(parentId) === 2) continue;
      if (color.get(parentId) === 1) {
        const start = stack.findIndex(item => item.person.id === parentId);
        const cycle = [
          ...stack.slice(start).map(item => item.person.id),
          parentId,
        ];
        throw new Error(`Ancestry cycle detected: ${cycle.join(" -> ")}.`);
      }
      color.set(parentId, 1);
      stack.push({ person: parent, next: 0 });
    }
  }
}

export function importFamilyCSV(
  text: string,
  mapping: ColumnMapping
): FamilyDataset {
  const { headers, rows, encodingRepairs } = parseCSV(text);
  if (!mapping.name) throw new Error("Select a name column before importing.");
  if (!mapping.parents?.length)
    throw new Error(
      "Select at least one parent-reference column (blank values are allowed for roots)."
    );
  const mappedHeaders = [
    mapping.name,
    ...(mapping.id ? [mapping.id] : []),
    ...mapping.parents,
  ];
  for (const header of mappedHeaders) {
    if (!headers.includes(header))
      throw new Error(
        `Mapped column ${JSON.stringify(header)} was not found in the CSV.`
      );
  }
  if (new Set(mappedHeaders).size !== mappedHeaders.length) {
    throw new Error(
      "Name, ID and parent mappings must use distinct columns; parent columns cannot be repeated."
    );
  }
  const used = new Set(mappedHeaders);
  const metadata: Partial<Record<MetadataKey, string>> = {};
  for (const key of Object.keys(METADATA_HEADERS) as MetadataKey[]) {
    for (const candidate of METADATA_HEADERS[key]) {
      const header = headers.find(
        item => !used.has(item) && normalizeHeader(item) === candidate
      );
      if (header !== undefined) {
        metadata[key] = header;
        used.add(header);
        break;
      }
    }
  }
  const warnings: string[] = [];
  if (encodingRepairs) {
    warnings.push(
      `Repaired ${encodingRepairs} garbled text ${encodingRepairs === 1 ? "sequence" : "sequences"} caused by a character-encoding mismatch. The original file was not changed; export the loaded CSV to save the repaired text.`
    );
  }
  const byId = new Map<string, Person>();
  const names = new Map<string, Person[]>();
  const foldedNames = new Map<string, Person[]>();
  const aliases = new Map<string, Person[]>();
  const foldedAliases = new Map<string, Person[]>();
  const rawParents = new Map<string, string[]>();
  const people = rows.map((row, index): Person => {
    const rowNumber = index + 2;
    const name = row[mapping.name].trim();
    if (!name) throw new Error(`Missing name at CSV row ${rowNumber}.`);
    const id = mapping.id ? row[mapping.id].trim() : `row-${index + 1}`;
    if (!id)
      throw new Error(
        `Missing ID at CSV row ${rowNumber}; fill the ID or deselect the ID mapping to synthesize row IDs.`
      );
    if (/[|;]/.test(id))
      throw new Error(
        `ID ${JSON.stringify(id)} at CSV row ${rowNumber} contains a reserved parent separator (| or ;). Choose an ID column without these characters, or omit the ID mapping to generate row IDs.`
      );
    if (byId.has(id))
      throw new Error(
        `Duplicate ID ${JSON.stringify(id)} at CSV row ${rowNumber}; IDs must be unique.`
      );
    const get = (key: MetadataKey): string =>
      metadata[key] === undefined ? "" : row[metadata[key]!];
    const status = get("childrenStatus").trim().toLowerCase() || "unknown";
    if (status !== "unknown" && status !== "none" && status !== "recorded") {
      throw new Error(
        `Invalid children_status ${JSON.stringify(status)} at CSV row ${rowNumber}; use unknown, none or recorded.`
      );
    }
    const extraEntries = headers
      .filter(header => !used.has(header))
      .map(header => {
        // Canonical exports namespace reserved extra headers losslessly.
        const key = decodeExtraHeader(header);
        return [key, row[header]] as const;
      });
    const extraKeys = new Set<string>();
    for (const [key] of extraEntries) {
      if (extraKeys.has(key))
        throw new Error(
          `Duplicate extra field ${JSON.stringify(key)} at CSV row ${rowNumber}.`
        );
      extraKeys.add(key);
    }
    const person: Person = {
      id,
      name,
      parentIds: [],
      birth: get("birth"),
      death: get("death"),
      aliases: splitMetadataValues(get("aliases")),
      notes: get("notes"),
      sources: splitMetadataValues(get("sources")),
      type: get("type"),
      uncertainty: get("uncertainty"),
      childrenStatus: status,
      extra: Object.fromEntries(extraEntries),
    };
    byId.set(id, person);
    addLookup(names, name, person);
    addLookup(foldedNames, name.toLowerCase(), person);
    for (const alias of person.aliases) {
      addLookup(aliases, alias, person);
      addLookup(foldedAliases, alias.toLowerCase(), person);
    }
    rawParents.set(id, [
      ...new Set(mapping.parents.flatMap(header => splitValues(row[header]))),
    ]);
    return person;
  });

  for (const [name, matches] of foldedNames) {
    if (matches.length < 2) continue;
    if (!mapping.id) {
      throw new Error(
        `Duplicate or ambiguous name ${JSON.stringify(name)}; map a unique ID column to distinguish these people.`
      );
    }
    warnings.push(
      `Duplicate/ambiguous name ${JSON.stringify(matches[0].name)} belongs to IDs ${matches.map(person => person.id).join(", ")}; use IDs for parent references.`
    );
  }
  for (const [alias, matches] of foldedAliases) {
    if (matches.length > 1)
      warnings.push(
        `Ambiguous alias ${JSON.stringify(alias)} belongs to multiple people; use IDs for parent references.`
      );
  }
  if (!mapping.id && people.length)
    warnings.push(
      "No ID column mapped; stable row IDs were synthesized for this import. Name and alias references were resolved where unambiguous."
    );

  const resolve = (reference: string, child: Person): string => {
    if (byId.has(reference)) return reference;
    const matches =
      names.get(reference) ??
      foldedNames.get(reference.toLowerCase()) ??
      aliases.get(reference) ??
      foldedAliases.get(reference.toLowerCase());
    if (matches && matches.length > 1) {
      throw new Error(
        `Ambiguous parent reference ${JSON.stringify(reference)} for ${JSON.stringify(child.name)} (${child.id}); use a unique ID instead.`
      );
    }
    if (matches?.length === 1) return matches[0].id;
    warnings.push(
      `Missing parent ${JSON.stringify(reference)} referenced by ${JSON.stringify(child.name)} (${child.id}); the raw parent ID was retained.`
    );
    return reference;
  };
  for (const person of people) {
    person.parentIds = [
      ...new Set(
        rawParents.get(person.id)!.map(reference => resolve(reference, person))
      ),
    ];
    if (person.parentIds.includes(person.id)) {
      throw new Error(
        `Self-parent link for ${JSON.stringify(person.name)} (${person.id}); a person cannot be their own parent.`
      );
    }
  }
  assertAcyclic(people, byId);
  for (const child of people) {
    for (const parentId of child.parentIds) {
      const parent = byId.get(parentId);
      if (!parent) continue;
      if (parent.childrenStatus === "none") {
        warnings.push(
          `${JSON.stringify(parent.name)} (${parent.id}) was marked children_status=none but has a linked child; status was changed to recorded.`
        );
      }
      parent.childrenStatus = "recorded";
    }
  }
  return { people, warnings };
}

function csvCell(value: string): string {
  // Quote all supported separators so extra headers never confuse auto-detection.
  return /[",;\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Canonical comma CSV. Values (including formula-like IDs) are never formula-escaped. */
export function exportFamilyCSV(people: Person[]): string {
  const extraKeys = [
    ...new Set(people.flatMap(person => Object.keys(person.extra))),
  ].sort();
  const reserved = new Set(CANONICAL_HEADERS.map(normalizeHeader));
  for (const equivalents of Object.values(METADATA_HEADERS)) {
    for (const header of equivalents) reserved.add(header);
  }
  const counts = new Map<string, number>();
  for (const key of extraKeys) {
    const folded = key.toLowerCase();
    counts.set(folded, (counts.get(folded) ?? 0) + 1);
  }
  // Ordinary extra fields keep their original headers; reserved names are encoded.
  const extraHeaders = extraKeys.map(key =>
    reserved.has(normalizeHeader(key)) ||
    key.startsWith("extra:") ||
    !key.trim() ||
    key !== key.trim() ||
    (counts.get(key.toLowerCase()) ?? 0) > 1
      ? encodeExtraHeader(key)
      : key
  );
  const rows = people.map(person => [
    person.id,
    person.name,
    person.parentIds.join("|"),
    person.birth,
    person.death,
    person.type,
    person.aliases.join("|"),
    person.notes,
    person.sources.join("|"),
    person.childrenStatus,
    person.uncertainty,
    ...extraKeys.map(key => person.extra[key] ?? ""),
  ]);
  return (
    [[...CANONICAL_HEADERS, ...extraHeaders], ...rows]
      .map(row => row.map(csvCell).join(","))
      .join("\r\n") + "\r\n"
  );
}

export function createFamilyIndex(people: Person[]): {
  byId: Map<string, Person>;
  childrenOf: (id: string) => Person[];
  parentsOf: (id: string) => Person[];
  siblingsOf: (id: string) => Person[];
} {
  const byId = new Map(people.map(person => [person.id, person]));
  const children = new Map<string, Person[]>();
  for (const person of people) {
    for (const parentId of new Set(person.parentIds)) {
      if (byId.has(parentId)) addLookup(children, parentId, person);
    }
  }
  const parentsOf = (id: string): Person[] =>
    [...new Set(byId.get(id)?.parentIds ?? [])]
      .map(parentId => byId.get(parentId))
      .filter((person): person is Person => person !== undefined);
  return {
    byId,
    childrenOf: id => [...(children.get(id) ?? [])],
    parentsOf,
    siblingsOf: id => {
      const siblingIds = new Set(
        parentsOf(id).flatMap(parent =>
          (children.get(parent.id) ?? []).map(person => person.id)
        )
      );
      return people.filter(
        person => person.id !== id && siblingIds.has(person.id)
      );
    },
  };
}

/**
 * Where the explorer starts: the person with no recorded parents who has the
 * most recorded descendants (ties keep file order). For William I's pack that is
 * William I; for the Dickens pack, the earliest Dickens ancestor rather than
 * whoever happens to be first in the file.
 */
export function initialPersonId(people: Person[]): string {
  const byId = new Set(people.map(person => person.id));
  if (byId.has("william-i")) return "william-i"; // the original sample's natural start
  const children = new Map<string, string[]>();
  for (const person of people)
    for (const parent of person.parentIds)
      if (byId.has(parent)) children.set(parent, [...(children.get(parent) ?? []), person.id]);
  const descendants = (id: string): number => {
    const seen = new Set<string>();
    const stack = [...(children.get(id) ?? [])];
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push(...(children.get(next) ?? []));
    }
    return seen.size;
  };
  let best = "";
  let bestCount = -1;
  for (const person of people) {
    if (person.parentIds.some(id => byId.has(id))) continue;
    const count = descendants(person.id);
    if (count > bestCount) {
      best = person.id;
      bestCount = count;
    }
  }
  return best || people[0]?.id || "";
}
