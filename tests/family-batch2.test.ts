import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createFamilyIndex,
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
  type CsvTable,
  type FamilyDataset,
} from "../client/src/lib/family/data";
import { collectDescendants } from "../client/src/lib/family/descendants";
import {
  explorerReducer,
  initialExplorerState,
} from "../client/src/lib/family/explorerState";

interface AcceptedRecord {
  id: string;
  type: "relative";
  parent_ids: string[];
  display_overrides?: { name?: string; birth?: string; death?: string };
  sources?: string[];
}

interface ParentPatch {
  child_id: string;
  parent_id: string;
  research_id: string;
  url: string;
}

interface BatchManifest {
  version: number;
  base_csv: string;
  records_directory: string;
  research_date: string;
  records: AcceptedRecord[];
  existing_parent_links: ParentPatch[];
  omitted_candidates: (string | { id: string })[];
}

interface Evidence {
  url: string;
  title: string;
  support: string;
}

interface ResearchRecord {
  id: string;
  name: string;
  parent_ids: string[];
  birth: string;
  death: string;
  type: string;
  aliases: string[];
  notes: string;
  sources: string[];
  children_status: string;
  uncertainty: string;
  father_name: string;
  mother_name: string;
  coverage_note: string;
  research_path: string;
  verified: boolean;
  evidence: Evidence[];
  parent_links: {
    parent_id: string;
    url: string;
    support: string;
    verified: boolean;
  }[];
  child_links: {
    child_id: string;
    url: string;
    support: string;
    verified: boolean;
  }[];
}

const readData = (path: string) =>
  readFileSync(new URL(`../data/${path}`, import.meta.url), "utf8");
const load = (text: string) =>
  importFamilyCSV(text, suggestMapping(parseCSV(text).headers));
const values = (cell: string) => (cell ? cell.split("|") : []);
const canonicalHeaders = [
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
const mainPath = [
  "william-i",
  "henry-i",
  "empress-matilda",
  "henry-ii",
  "john",
  "henry-iii",
  "edward-i",
  "edward-ii",
  "edward-iii",
  "john-of-gaunt",
  "henry-iv",
  "henry-v",
  "henry-vi",
];
const baselineText = readData("seed-v2-41.csv");
const baselineTable = parseCSV(baselineText);
const baseline = load(baselineText);
const baselineById = new Map(
  baseline.people.map(person => [person.id, person])
);

let manifest: BatchManifest;
let currentText: string;
let currentTable: CsvTable;
let current: FamilyDataset;
let index: ReturnType<typeof createFamilyIndex>;
let research: Map<string, ResearchRecord>;
let expectedParents: Map<string, string[]>;
let orderedIds: string[];

const expectedChildren = (parentId: string) =>
  orderedIds.filter(id => expectedParents.get(id)!.includes(parentId));
const expectedSiblings = (id: string) => {
  const parents = expectedParents.get(id)!;
  return orderedIds.filter(
    other =>
      other !== id &&
      expectedParents.get(other)!.some(parent => parents.includes(parent))
  );
};
const children = (id: string) => index.childrenOf(id).map(person => person.id);
const parents = (id: string) => index.parentsOf(id).map(person => person.id);
const siblings = (id: string) => index.siblingsOf(id).map(person => person.id);

function assertSavedSupport(
  record: ResearchRecord,
  url: string,
  support: string
) {
  expect(record.verified, record.id).toBe(true);
  expect(url, record.id).toMatch(/^https?:\/\//);
  expect(support.trim().length, `${record.id}: ${url}`).toBeGreaterThan(0);
  const evidence = record.evidence.find(source => source.url === url);
  expect(
    evidence,
    `${record.id}: missing saved evidence for ${url}`
  ).toBeDefined();
  expect(evidence!.title.trim().length).toBeGreaterThan(0);
  expect(evidence!.support.trim().length).toBeGreaterThan(0);
}

// Read real deliverables only. Missing manifest, evidence or queue is a failure,
// not a reason to synthesize a fixture or silently skip the batch assertions.
beforeAll(() => {
  manifest = JSON.parse(readData("extension-v2.json"));
  // Freeze this layer's acceptance evidence; extension-v3 tests cover the live master.
  currentText = readData("seed-v3-75.csv");
  currentTable = parseCSV(currentText);
  current = load(currentText);
  index = createFamilyIndex(current.people);
  research = new Map(
    manifest.records.map(record => [
      record.id,
      JSON.parse(readData(`${manifest.records_directory}/${record.id}.json`)),
    ])
  );
  expectedParents = new Map(
    baseline.people.map(person => [person.id, [...person.parentIds]])
  );
  for (const record of manifest.records) {
    expectedParents.set(record.id, [...record.parent_ids]);
  }
  for (const patch of manifest.existing_parent_links) {
    const previous = expectedParents.get(patch.child_id);
    if (!previous) throw new Error(`Unresolved patch child: ${patch.child_id}`);
    if (!previous.includes(patch.parent_id)) previous.push(patch.parent_id);
  }
  orderedIds = [
    ...baseline.people.map(person => person.id),
    ...manifest.records.map(record => record.id),
  ];
});

describe("extension-v2 accepted broader-family batch", () => {
  it("derives the exact current count and IDs from accepted records, not the candidate count", () => {
    expect(manifest).toMatchObject({
      version: 2,
      base_csv: "seed-v2-41.csv",
      records_directory: "research/extension-v2",
      research_date: "2026-11-29",
    });
    expect(baseline.people).toHaveLength(41);
    expect(
      baseline.people.reduce(
        (count, person) => count + person.parentIds.length,
        0
      )
    ).toBe(49);
    expect(manifest.records.length).toBeGreaterThan(0);
    expect(new Set(manifest.records.map(record => record.id)).size).toBe(
      manifest.records.length
    );
    for (const record of manifest.records) {
      expect(baselineById.has(record.id), record.id).toBe(false);
      expect(record.type, record.id).toBe("relative");
    }
    expect(current.people).toHaveLength(
      baseline.people.length + manifest.records.length
    );
    expect(current.people.map(person => person.id)).toEqual(orderedIds);
    for (const omitted of manifest.omitted_candidates) {
      const id = typeof omitted === "string" ? omitted : omitted.id;
      expect(id).toBeTruthy();
      expect(index.byId.has(id), `Omitted candidate ${id} was added`).toBe(
        false
      );
    }
  });

  it("preserves all 41 raw identity fields and additive notes, source and parent prefixes", () => {
    expect(baselineTable.headers).toEqual(canonicalHeaders);
    expect(currentTable.headers).toEqual(canonicalHeaders);
    const rows = new Map(currentTable.rows.map(row => [row.id, row]));
    for (const old of baselineTable.rows) {
      const row = rows.get(old.id)!;
      expect(row, old.id).toBeDefined();
      for (const field of [
        "id",
        "name",
        "birth",
        "death",
        "aliases",
        "type",
        "uncertainty",
      ]) {
        expect(row[field], `${old.id}.${field}`).toBe(old[field]);
      }
      expect(row.notes.startsWith(old.notes), `${old.id}.notes`).toBe(true);
      expect(row.sources.startsWith(old.sources), `${old.id}.sources`).toBe(
        true
      );
      expect(values(row.sources).slice(0, values(old.sources).length)).toEqual(
        values(old.sources)
      );
      expect(
        values(row.parent_ids).slice(0, values(old.parent_ids).length)
      ).toEqual(values(old.parent_ids));
      expect(values(row.parent_ids), old.id).toEqual(
        expectedParents.get(old.id)
      );
    }
    expect(index.byId.get("agatha-of-normandy")!.uncertainty).toBe(
      baselineById.get("agatha-of-normandy")!.uncertainty
    );
    expect(index.byId.get("constance-of-normandy")!.childrenStatus).toBe(
      "none"
    );
  });

  it("imports every accepted verified identity with saved canonical metadata and conservative aliases", () => {
    const rows = new Map(currentTable.rows.map(row => [row.id, row]));
    for (const accepted of manifest.records) {
      const record = research.get(accepted.id)!;
      const person = index.byId.get(accepted.id)!;
      const row = rows.get(accepted.id)!;
      expect(record.id).toBe(accepted.id);
      expect(record.verified, accepted.id).toBe(true);
      expect(record.type).toBe("relative");
      expect(record.children_status).toBe("unknown");
      for (const field of ["type", "uncertainty"] as const) {
        expect(row[field], `${accepted.id}.${field}`).toBe(record[field]);
      }
      for (const field of ["name", "birth", "death"] as const) {
        const expected = accepted.display_overrides?.[field] ?? record[field];
        expect(row[field], `${accepted.id}.${field}`).toBe(expected);
        if (expected !== record[field] && record[field]) {
          expect(row.notes, `${accepted.id}: preserve raw ${field}`).toContain(
            record[field]
          );
        }
      }
      expect(row.notes.startsWith(record.notes), accepted.id).toBe(true);
      expect(record.notes.trim().length).toBeGreaterThan(0);
      expect(record.coverage_note.trim().length).toBeGreaterThan(0);
      // Discovery-only citations may be omitted deliberately. Retained sources
      // must be opened, documented evidence, not every raw research.sources item.
      expect(person.sources.length).toBeGreaterThan(0);
      for (const source of person.sources) {
        const evidence = record.evidence.find(entry => entry.url === source);
        expect(
          evidence,
          `${accepted.id}: undocumented source ${source}`
        ).toBeDefined();
        assertSavedSupport(record, source, evidence!.support);
      }
      for (const alias of person.aliases) {
        expect(record.aliases).toContain(alias);
        const owners = current.people.filter(other =>
          [other.name, ...other.aliases].some(
            value => value.toLowerCase() === alias.toLowerCase()
          )
        );
        expect(
          owners.map(owner => owner.id),
          `Ambiguous new alias ${alias}`
        ).toEqual([person.id]);
      }
    }
  });

  it("backs every accepted new parent ID with an explicit verified saved parent link", () => {
    for (const accepted of manifest.records) {
      const record = research.get(accepted.id)!;
      expect(index.byId.get(accepted.id)!.parentIds).toEqual(
        accepted.parent_ids
      );
      expect(new Set(accepted.parent_ids).size).toBe(
        accepted.parent_ids.length
      );
      for (const parentId of accepted.parent_ids) {
        expect(index.byId.has(parentId), `${accepted.id} -> ${parentId}`).toBe(
          true
        );
        expect(record.parent_ids).toContain(parentId);
        const links = record.parent_links.filter(
          link => link.parent_id === parentId && link.verified
        );
        expect(
          links.length,
          `${accepted.id}: unsupported parent ${parentId}`
        ).toBeGreaterThan(0);
        for (const link of links)
          assertSavedSupport(record, link.url, link.support);
      }
      // A manifest may conservatively omit a proposed parent whose identity was
      // not accepted; it must never introduce an unresearched parent instead.
      for (const parentId of record.parent_ids) {
        expect(
          record.parent_links.some(
            link => link.parent_id === parentId && link.verified
          )
        ).toBe(true);
      }
    }
  });

  it("backs every existing-person parent patch with saved explicit child evidence and resolved IDs", () => {
    const patchKeys = manifest.existing_parent_links.map(
      link => `${link.child_id}|${link.parent_id}`
    );
    expect(new Set(patchKeys).size).toBe(patchKeys.length);
    expect(manifest.existing_parent_links.length).toBeGreaterThan(0);
    for (const patch of manifest.existing_parent_links) {
      expect(baselineById.has(patch.child_id), patch.child_id).toBe(true);
      expect(index.byId.has(patch.parent_id), patch.parent_id).toBe(true);
      expect(baselineById.get(patch.child_id)!.parentIds).not.toContain(
        patch.parent_id
      );
      const record = research.get(patch.research_id);
      expect(
        record,
        `Missing patch evidence ${patch.research_id}`
      ).toBeDefined();
      expect(record!.id).toBe(patch.parent_id);
      const link = record!.child_links.find(
        candidate =>
          candidate.child_id === patch.child_id &&
          candidate.url === patch.url &&
          candidate.verified
      );
      expect(
        link,
        `Unsupported patch ${patch.child_id} -> ${patch.parent_id}`
      ).toBeDefined();
      assertSavedSupport(record!, patch.url, link!.support);
      expect(index.byId.get(patch.child_id)!.parentIds).toContain(
        patch.parent_id
      );
      expect(index.byId.get(patch.child_id)!.sources).toContain(patch.url);
    }
  });

  it("contains exactly the authorized graph, no duplicate or unresolved IDs, cycles, warnings or false child statuses", () => {
    expect(current.warnings).toEqual([]);
    expect(currentTable.encodingRepairs).toBe(0);
    expect(new Set(currentTable.rows.map(row => row.id)).size).toBe(
      currentTable.rows.length
    );
    for (const row of currentTable.rows) {
      const rawParents = values(row.parent_ids);
      expect(new Set(rawParents).size, row.id).toBe(rawParents.length);
      expect(rawParents, row.id).toEqual(expectedParents.get(row.id));
      for (const parentId of rawParents) {
        expect(index.byId.has(parentId), `${row.id} -> ${parentId}`).toBe(true);
        expect(parentId).not.toBe(row.id);
      }
      const old = baselineById.get(row.id);
      expect(row.children_status, row.id).toBe(
        children(row.id).length
          ? "recorded"
          : (old?.childrenStatus ?? "unknown")
      );
      expect(index.byId.get(row.id)!.childrenStatus).toBe(row.children_status);
    }
    // Independent topological check also catches issues import normalization
    // could otherwise mask; all parent edges must be traversable exactly once.
    const remaining = new Map(
      currentTable.rows.map(row => [row.id, values(row.parent_ids).length])
    );
    const ready = currentTable.rows
      .filter(row => remaining.get(row.id) === 0)
      .map(row => row.id);
    for (let head = 0; head < ready.length; head += 1) {
      for (const childId of children(ready[head])) {
        const count = remaining.get(childId)! - 1;
        remaining.set(childId, count);
        if (count === 0) ready.push(childId);
      }
    }
    expect(ready).toHaveLength(current.people.length);
    const reimported = load(exportFamilyCSV(current.people));
    expect(reimported.warnings).toEqual([]);
    expect(reimported.people).toEqual(current.people);
  });

  it("shows identical direct-child membership after rerooting from either recorded parent", () => {
    const pairs = current.people.filter(
      person => person.parentIds.length === 2
    );
    expect(pairs.map(person => person.id)).toEqual(
      expect.arrayContaining(["richard-ii", "henry-vi"])
    );
    for (const child of pairs) {
      expect(parents(child.id)).toEqual(expectedParents.get(child.id));
      let state = explorerReducer(initialExplorerState, {
        type: "start",
        id: child.id,
      });
      for (const parentId of parents(child.id)) {
        state = explorerReducer(state, { type: "start", id: parentId });
        expect(state.path).toEqual([parentId]);
        expect(state.focusedId).toBe(parentId);
        expect(state.windowStart).toBe(0);
        expect(children(state.path[0])).toEqual(expectedChildren(parentId));
        expect(children(state.path[0])).toContain(child.id);
        state = explorerReducer(state, {
          type: "select",
          id: child.id,
          depth: 1,
        });
        expect(state.path).toEqual([parentId, child.id]);
      }
    }
  });

  it("builds the maternal sibling families without self-membership or duplicate siblings", () => {
    const families = [
      { father: "john", mother: "isabella-of-angouleme", focal: "henry-iii" },
      { father: "henry-iii", mother: "eleanor-of-provence", focal: "edward-i" },
      {
        father: "edward-ii",
        mother: "isabella-of-france",
        focal: "edward-iii",
      },
      {
        father: "edward-iii",
        mother: "philippa-of-hainault",
        focal: "edward-black-prince",
      },
    ];
    for (const family of families) {
      expect(index.byId.has(family.mother), family.mother).toBe(true);
      const group = expectedChildren(family.mother);
      expect(group.length, family.mother).toBeGreaterThanOrEqual(2);
      expect(group).toContain(family.focal);
      expect(children(family.mother)).toEqual(group);
      for (const childId of group) {
        expect(parents(childId)).toEqual(
          expect.arrayContaining([family.father, family.mother])
        );
        expect(siblings(childId)).toEqual(expectedSiblings(childId));
        expect(siblings(childId)).not.toContain(childId);
        expect(new Set(siblings(childId)).size).toBe(siblings(childId).length);
        for (const otherId of group.filter(id => id !== childId)) {
          expect(siblings(childId)).toContain(otherId);
          expect(siblings(otherId)).toContain(childId);
        }
      }
    }
  });

  it("separates Edward I's Eleanor-of-Castile and Margaret-of-France child groups while retaining half siblings", () => {
    const castile = expectedChildren("eleanor-of-castile");
    const france = expectedChildren("margaret-of-france");
    expect(castile).toEqual(
      expect.arrayContaining(["joan-of-acre", "edward-ii"])
    );
    expect(france).toContain("edmund-of-woodstock");
    expect(children("eleanor-of-castile")).toEqual(castile);
    expect(children("margaret-of-france")).toEqual(france);
    expect(castile.filter(id => france.includes(id))).toEqual([]);
    expect(children("edward-i")).toEqual(expectedChildren("edward-i"));
    expect(new Set([...castile, ...france])).toEqual(
      new Set(children("edward-i"))
    );
    for (const childId of castile) {
      expect(parents(childId)).toEqual(["edward-i", "eleanor-of-castile"]);
      expect(siblings(childId)).toEqual(expectedSiblings(childId));
      for (const halfSibling of france)
        expect(siblings(childId)).toContain(halfSibling);
    }
    for (const childId of france) {
      expect(parents(childId)).toEqual(["edward-i", "margaret-of-france"]);
      expect(siblings(childId)).toEqual(expectedSiblings(childId));
      for (const halfSibling of castile)
        expect(siblings(childId)).toContain(halfSibling);
    }
  });

  it("connects Joan of Kent to Edmund of Woodstock, Edward I and Richard II without succession edges", () => {
    expect(parents("joan-of-kent")).toEqual(["edmund-of-woodstock"]);
    expect(parents("edmund-of-woodstock")).toEqual([
      "edward-i",
      "margaret-of-france",
    ]);
    expect(parents("richard-ii")).toEqual([
      "edward-black-prince",
      "joan-of-kent",
    ]);
    const branch = [
      "edward-i",
      "edmund-of-woodstock",
      "joan-of-kent",
      "richard-ii",
    ];
    let state = explorerReducer(initialExplorerState, {
      type: "start",
      id: branch[0],
    });
    branch.slice(1).forEach((id, position) => {
      expect(children(branch[position])).toContain(id);
      state = explorerReducer(state, {
        type: "select",
        id,
        depth: position + 1,
      });
    });
    expect(state.path).toEqual(branch);
    expect(parents("henry-iv")).toEqual([
      "john-of-gaunt",
      "blanche-of-lancaster",
    ]);
    expect(children("richard-ii")).not.toContain("henry-iv");
    expect(parents("joan-of-kent")).not.toContain("edmund-of-langley");
  });

  it("reaches Richard II through both parents but groups him once at the shortest generation", () => {
    for (const parentId of ["edward-black-prince", "joan-of-kent"]) {
      const report = collectDescendants(current.people, parentId);
      expect(
        report.descendants
          .filter(entry => entry.person.id === "richard-ii")
          .map(entry => entry.generation)
      ).toEqual([1]);
    }
    const before = JSON.stringify(current.people);
    for (const [rootId, expectedGeneration] of [
      ["edward-i", 3],
      ["william-i", mainPath.indexOf("edward-i") + 3],
    ] as const) {
      const report = collectDescendants(current.people, rootId);
      const grouped = report.generations.flatMap(group => group.entries);
      expect(
        report.descendants
          .filter(entry => entry.person.id === "richard-ii")
          .map(entry => entry.generation)
      ).toEqual([expectedGeneration]);
      expect(
        grouped
          .filter(entry => entry.person.id === "richard-ii")
          .map(entry => entry.generation)
      ).toEqual([expectedGeneration]);
      expect(new Set(grouped.map(entry => entry.person.id)).size).toBe(
        report.totalCount
      );
      expect(grouped.map(entry => entry.person.id)).toEqual(
        report.descendants.map(entry => entry.person.id)
      );
      expect(report.descendants.some(entry => entry.person.id === rootId)).toBe(
        false
      );
      for (const group of report.generations) {
        expect(
          group.entries.every(entry => entry.generation === group.generation)
        ).toBe(true);
      }
    }
    expect(JSON.stringify(current.people)).toBe(before);
  });

  it("keeps Henry VI as the endpoint of the unchanged actual longest William I main path", () => {
    const memo = new Map<string, string[]>();
    const longestFrom = (id: string): string[] => {
      const saved = memo.get(id);
      if (saved) return saved;
      const tail = children(id)
        .map(longestFrom)
        .reduce(
          (longest, candidate) =>
            candidate.length > longest.length ? candidate : longest,
          [] as string[]
        );
      const path = [id, ...tail];
      memo.set(id, path);
      return path;
    };
    expect(longestFrom("william-i")).toEqual(mainPath);
    expect(children("henry-vi")).toEqual([]);
    const report = collectDescendants(current.people, "william-i");
    expect(report.generationCount).toBe(mainPath.length - 1);
    expect(
      report.generations.at(-1)!.entries.map(entry => entry.person.id)
    ).toEqual(["henry-vi"]);
  });

  it("delivers identical current canonical/public bytes and exactly three extra BOM bytes for Excel", () => {
    const canonical = readFileSync(
      new URL("../data/william-family.csv", import.meta.url)
    );
    const publicCsv = readFileSync(
      new URL("../client/public/data/william-family.csv", import.meta.url)
    );
    const excel = readFileSync(
      new URL("../client/public/data/william-family-excel.csv", import.meta.url)
    );
    expect(publicCsv).toEqual(canonical);
    const live = load(canonical.toString("utf8"));
    expect(live.warnings).toEqual([]);
    expect(live.people.length).toBeGreaterThanOrEqual(current.people.length);
    expect([...canonical.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(excel.length).toBe(canonical.length + 3);
    expect([...excel.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(excel.subarray(3)).toEqual(canonical);
    const imported = load(excel.toString("utf8"));
    expect(imported.warnings).toEqual([]);
    expect(imported.people).toEqual(live.people);
  });

  it("preserves one historical queue row per second-batch person with accurate included-child counts and no claim of completion", () => {
    const queue = parseCSV(readData("research-queue-v2.csv"));
    expect(queue.headers).toEqual([
      "person_id",
      "name",
      "children_in_dataset",
      "research_status",
      "priority",
      "next_action",
      "last_batch",
    ]);
    expect(queue.encodingRepairs).toBe(0);
    expect(queue.rows).toHaveLength(current.people.length);
    expect(new Set(queue.rows.map(row => row.person_id)).size).toBe(
      current.people.length
    );
    expect(new Set(queue.rows.map(row => row.person_id))).toEqual(
      new Set(orderedIds)
    );
    for (const row of queue.rows) {
      expect(row.name).toBe(index.byId.get(row.person_id)!.name);
      expect(row.children_in_dataset).toBe(
        String(children(row.person_id).length)
      );
      expect([
        "inherited_partial",
        "reviewed_partial",
        "unresearched",
        "deferred",
      ]).toContain(row.research_status);
      expect(row.research_status).not.toBe("complete");
      expect(row.priority.trim().length).toBeGreaterThan(0);
      expect(row.next_action.trim().length).toBeGreaterThan(0);
      expect(row.last_batch.trim().length).toBeGreaterThan(0);
    }
  });
});
