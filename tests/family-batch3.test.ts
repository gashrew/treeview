import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  createFamilyIndex,
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import { collectDescendants } from "../client/src/lib/family/descendants";
import {
  explorerReducer,
  initialExplorerState,
} from "../client/src/lib/family/explorerState";
import {
  buildRelationshipMap,
  getMarriageLinks,
} from "../client/src/lib/family/relationships";
import { buildFamilyConnectors } from "../client/src/lib/family/family-connectors";
import { connectionFrame } from "../client/src/lib/family/relationship-framing";
import { RelationshipPersonDetails } from "../client/src/components/family/RelationshipMap";

type Support = { url: string; support: string; verified: boolean };
interface Research {
  id: string;
  verified: boolean;
  evidence: { url: string; title: string; support: string }[];
  parent_links: (Support & { parent_id: string })[];
  child_links: (Support & { child_id: string })[];
  spouse_links: (Support & { spouse_id: string; status: string })[];
}
interface Manifest {
  version: number;
  base_csv: string;
  records_directory: string;
  records: {
    id: string;
    type: string;
    parent_ids: string[];
    sources: string[];
  }[];
  existing_parent_links: {
    child_id: string;
    parent_id: string;
    research_id: string;
    url: string;
  }[];
  marriages: {
    a: string;
    b: string;
    research_id: string;
    url: string;
    status: string;
    start: string;
    end: string;
    notes: string;
  }[];
  omitted_candidates: { id: string; reason: string }[];
}
const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url));
const text = (path: string) => read(path).toString("utf8");
const load = (csv: string) =>
  importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers));
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const values = (cell: string) => (cell ? cell.split("|") : []);
const manifest: Manifest = JSON.parse(text("data/extension-v3.json"));
const bytes = read("data/william-family.csv");
const table = parseCSV(bytes.toString("utf8"));
const dataset = load(bytes.toString("utf8"));
const people = dataset.people;
const index = createFamilyIndex(people);
const oldTable = parseCSV(text("data/seed-v3-75.csv"));
const research = new Map(
  manifest.records.map(record => [
    record.id,
    JSON.parse(
      text(`data/${manifest.records_directory}/${record.id}.json`)
    ) as Research,
  ])
);
const marriages = getMarriageLinks(people);
const coreHeaders = [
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

function evidenceFor(record: Research, url: string) {
  const source = record.evidence.find(item => item.url === url);
  expect(source, `${record.id}: ${url}`).toBeDefined();
  expect(source!.title.trim()).not.toBe("");
  expect(source!.support.trim()).not.toBe("");
}

describe("extension-v3 selective minor-branch backfill", () => {
  it("keeps exact 25, 41, 75 and separate 77-person historical datasets", () => {
    for (const [path, expected] of [
      [
        "data/seed-v1.csv",
        "5bc6f3f45cd35a449c18db586b980c78bf9d79c1078bb270eb78ab90876bf0e6",
      ],
      [
        "data/seed-v2-41.csv",
        "e58f9e639deec04d0a2b38d2e94955cc4b5d4069e45d2b9b56a14357325bdb6c",
      ],
      [
        "data/seed-v3-75.csv",
        "de88060c973e8d93761a55a2cc2169f46a4c616b1d4ec4f912505f8dc8a2dc46",
      ],
      [
        "data/william-family-marriage-example.csv",
        "3e818816a2b75c989cc5d609f2d3775f9cfd32b08c5743a612337a7157ca85b1",
      ],
      [
        "data/research-queue-v2.csv",
        "aaa2e698cc4eb23837378d7dabc3ece0eb5202e8a2d1ffdd6fa534a05de18739",
      ],
    ])
      expect(hash(read(path)), path).toBe(expected);
  });

  it("derives new master membership and parent totals only from the accepted manifest", () => {
    expect(manifest).toMatchObject({
      version: 3,
      base_csv: "seed-v3-75.csv",
      records_directory: "research/extension-v3",
    });
    expect(oldTable.rows).toHaveLength(75);
    expect(table.headers).toEqual([
      ...coreHeaders,
      "spouse_ids",
      "spouse_details",
    ]);
    expect(table.encodingRepairs).toBe(0);
    expect(dataset.warnings).toEqual([]);
    expect(people.length).toBe(75 + manifest.records.length);
    expect(people.map(person => person.id)).toEqual([
      ...oldTable.rows.map(row => row.id),
      ...manifest.records.map(row => row.id),
    ]);
    expect(new Set(people.map(person => person.id)).size).toBe(people.length);
    expect(new Set(people.map(person => person.name.toLowerCase())).size).toBe(
      people.length
    );
    expect(
      people.reduce((total, person) => total + person.parentIds.length, 0)
    ).toBe(
      118 +
        manifest.existing_parent_links.length +
        manifest.records.reduce(
          (total, record) => total + record.parent_ids.length,
          0
        )
    );
    for (const record of manifest.records)
      expect(index.byId.get(record.id)!.type).toBe("relative");
    for (const omitted of manifest.omitted_candidates)
      expect(index.byId.has(omitted.id)).toBe(false);
  });

  it("preserves all previous identity/date/alias/type/uncertainty fields and approved additive parent/source prefixes", () => {
    const rows = new Map(table.rows.map(row => [row.id, row]));
    for (const previous of oldTable.rows) {
      const current = rows.get(previous.id)!;
      for (const field of [
        "id",
        "name",
        "birth",
        "death",
        "aliases",
        "type",
        "uncertainty",
      ])
        expect(current[field], `${previous.id}.${field}`).toBe(previous[field]);
      expect(current.notes.startsWith(previous.notes), previous.id).toBe(true);
      expect(
        values(current.sources).slice(0, values(previous.sources).length)
      ).toEqual(values(previous.sources));
      const added = manifest.existing_parent_links
        .filter(patch => patch.child_id === previous.id)
        .map(patch => patch.parent_id);
      expect(values(current.parent_ids), previous.id).toEqual([
        ...values(previous.parent_ids),
        ...added,
      ]);
      expect(current.children_status).toBe(
        index.childrenOf(previous.id).length
          ? "recorded"
          : previous.children_status
      );
    }
    expect(index.byId.get("agatha-of-normandy")!.uncertainty).toContain(
      "Disputed identity/parentage"
    );
    expect(index.byId.get("constance-of-normandy")!.childrenStatus).toBe(
      "none"
    );
  });

  it("ties every new parent and existing-person parent patch to explicit saved evidence", () => {
    for (const accepted of manifest.records) {
      const record = research.get(accepted.id)!;
      expect(record.verified, record.id).toBe(true);
      expect(index.byId.get(record.id)!.parentIds).toEqual(accepted.parent_ids);
      expect(accepted.sources.length).toBeGreaterThan(0);
      for (const url of accepted.sources) evidenceFor(record, url);
      for (const parent of accepted.parent_ids) {
        const links = record.parent_links.filter(
          link => link.parent_id === parent && link.verified
        );
        expect(links.length, `${record.id} / ${parent}`).toBeGreaterThan(0);
        for (const link of links) {
          expect(link.support.trim()).not.toBe("");
          evidenceFor(record, link.url);
        }
      }
      expect(index.byId.get(record.id)!.notes).toContain(
        "not a complete offspring census"
      );
      expect(index.byId.get(record.id)!.childrenStatus).toBe(
        index.childrenOf(record.id).length ? "recorded" : "unknown"
      );
    }
    for (const patch of manifest.existing_parent_links) {
      const record = research.get(patch.research_id)!;
      expect(record.id).toBe(patch.parent_id);
      expect(
        record.child_links.some(
          link =>
            link.child_id === patch.child_id &&
            link.url === patch.url &&
            link.verified &&
            link.support.trim()
        )
      ).toBe(true);
      evidenceFor(record, patch.url);
    }
  });

  it("resolves every ancestry/spouse reference, preserves symmetric metadata and contains no ancestry cycles", () => {
    const incoming = new Map(
      people.map(person => [person.id, person.parentIds.length])
    );
    for (const person of people) {
      for (const parent of person.parentIds)
        expect(index.byId.has(parent), person.id).toBe(true);
      const spouses = values(person.extra.spouse_ids);
      const details = person.extra.spouse_details
        ? JSON.parse(person.extra.spouse_details)
        : {};
      expect(Object.keys(details).sort()).toEqual([...spouses].sort());
      for (const spouse of spouses) {
        expect(spouse).not.toBe(person.id);
        const partner = index.byId.get(spouse)!;
        expect(partner, spouse).toBeDefined();
        expect(values(partner.extra.spouse_ids)).toContain(person.id);
        expect(JSON.parse(partner.extra.spouse_details)[person.id]).toEqual(
          details[spouse]
        );
      }
    }
    const queue = people
      .filter(person => incoming.get(person.id) === 0)
      .map(person => person.id);
    const processed: string[] = [];
    for (let position = 0; position < queue.length; position++) {
      const parent = queue[position];
      processed.push(parent);
      for (const child of index.childrenOf(parent)) {
        const remaining = incoming.get(child.id)! - 1;
        incoming.set(child.id, remaining);
        if (!remaining) queue.push(child.id);
      }
    }
    expect(processed.length).toBe(people.length);
  });

  it.each([
    [
      "Blois",
      ["william-i", "adela-of-normandy", "stephen", "marie-i-of-boulogne"],
    ],
    ["Brittany", ["henry-ii", "geoffrey-of-brittany", "arthur-i-of-brittany"]],
    [
      "Ulster–Mortimer",
      [
        "edward-iii",
        "lionel-of-antwerp",
        "philippa-countess-of-ulster",
        "roger-mortimer-4th-earl-of-march",
      ],
    ],
    ["York", ["edward-iii", "edmund-of-langley", "edward-of-norwich"]],
  ] as const)(
    "drills through the newly represented %s branch using the actual explorer reducer",
    (_name, branch) => {
      let state = explorerReducer(initialExplorerState, {
        type: "start",
        id: branch[0],
      });
      branch.slice(1).forEach((id, offset) => {
        expect(
          index.childrenOf(branch[offset]).map(person => person.id)
        ).toContain(id);
        state = explorerReducer(state, {
          type: "select",
          id,
          depth: offset + 1,
        });
      });
      expect(state.path).toEqual(branch);
      expect(state.focusedId).toBe(branch.at(-1));
      const report = collectDescendants(people, branch[0]);
      expect(
        report.descendants.find(entry => entry.person.id === branch.at(-1))!
          .generation
      ).toBe(branch.length - 1);
    }
  );

  it("adds siblings and maternal re-rooting without claiming the new families are complete", () => {
    expect(
      index.childrenOf("adela-of-normandy").map(person => person.id)
    ).toEqual(
      expect.arrayContaining([
        "stephen",
        "theobald-ii-of-champagne",
        "henry-of-blois",
      ])
    );
    expect(index.siblingsOf("stephen").map(person => person.id)).toEqual(
      expect.arrayContaining(["theobald-ii-of-champagne", "henry-of-blois"])
    );
    expect(index.parentsOf("stephen").map(person => person.id)).toEqual([
      "adela-of-normandy",
      "stephen-count-of-blois",
    ]);
    expect(
      index.childrenOf("matilda-of-boulogne").map(person => person.id)
    ).toEqual([
      "eustace-iv-of-boulogne",
      "william-i-of-boulogne",
      "marie-i-of-boulogne",
    ]);
    expect(
      index.childrenOf("constance-duchess-of-brittany").map(person => person.id)
    ).toEqual(["arthur-i-of-brittany", "eleanor-fair-maid-of-brittany"]);
    expect(index.parentsOf("richard-ii").map(person => person.id)).toEqual([
      "edward-black-prince",
      "joan-of-kent",
    ]);
    expect(
      index.byId.get("arthur-i-of-brittany")!.notes +
        index.byId.get("arthur-i-of-brittany")!.uncertainty
    ).toMatch(/disappear|uncertain|presum|murder/i);
  });

  it("creates only the sourced explicit marriages and round-trips them through the unchanged CSV implementation", () => {
    expect(marriages.warnings).toEqual([]);
    expect(marriages.links).toHaveLength(manifest.marriages.length);
    for (const marriage of manifest.marriages) {
      const record = research.get(marriage.research_id)!;
      const other = record.id === marriage.a ? marriage.b : marriage.a;
      expect(
        record.spouse_links.some(
          link =>
            link.spouse_id === other &&
            link.url === marriage.url &&
            link.verified &&
            link.support.trim()
        )
      ).toBe(true);
      evidenceFor(record, marriage.url);
      const edge = marriages.links.find(
        link =>
          [link.from, link.to].sort().join("|") ===
          [marriage.a, marriage.b].sort().join("|")
      );
      expect(edge, `${marriage.a} / ${marriage.b}`).toBeDefined();
      expect(edge!.sources).toContain(marriage.url);
    }
    expect(values(index.byId.get("william-i")!.extra.spouse_ids)).toEqual([]);
    const again = load(exportFamilyCSV(people));
    expect(again.warnings).toEqual([]);
    expect(again.people).toEqual(people);
    expect(getMarriageLinks(again.people)).toEqual(marriages);
  });

  it("shows Adela's distinct husband and son's family on the accepted traditional map without fabricated parent edges", () => {
    const before = JSON.stringify(people);
    const map = buildRelationshipMap(people, "william-i", "stephen", {
      scope: "context",
      generations: 2,
      maxContext: Infinity,
    });
    expect(map.connection.personIds).toEqual([
      "william-i",
      "adela-of-normandy",
      "stephen",
    ]);
    const ids = map.nodes.map(node => node.person.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "stephen-count-of-blois",
        "theobald-ii-of-champagne",
        "henry-of-blois",
        "matilda-of-boulogne",
      ])
    );
    expect(
      map.edges.some(
        edge =>
          edge.kind === "marriage" &&
          [edge.from, edge.to].includes("adela-of-normandy") &&
          [edge.from, edge.to].includes("stephen-count-of-blois")
      )
    ).toBe(true);
    expect(
      map.edges.some(
        edge =>
          edge.kind === "parent" &&
          edge.from === "stephen-count-of-blois" &&
          edge.to === "stephen"
      )
    ).toBe(true);
    const nodes = new Map(map.nodes.map(node => [node.person.id, node]));
    expect(nodes.get("stephen-count-of-blois")!.generation).toBe(
      nodes.get("adela-of-normandy")!.generation
    );
    expect(nodes.get("stephen")!.generation).toBe(
      nodes.get("adela-of-normandy")!.generation + 1
    );
    const connectors = buildFamilyConnectors(map.nodes, map.edges);
    expect(new Set(connectors.flatMap(connector => connector.edgeIds))).toEqual(
      new Set(map.edges.map(edge => edge.id))
    );
    expect(
      connectors
        .filter(connector => connector.kind === "parent")
        .every(connector => !connector.label)
    ).toBe(true);
    const frame = connectionFrame(map.nodes, map.edges)!;
    for (const id of [
      "william-i",
      "matilda-of-flanders",
      "adela-of-normandy",
      "stephen-count-of-blois",
      "stephen",
      "matilda-of-boulogne",
    ]) {
      const node = nodes.get(id)!;
      expect(node.x).toBeGreaterThanOrEqual(frame.left);
      expect(node.x + node.width).toBeLessThanOrEqual(frame.right);
      expect(node.y + node.height).toBeLessThanOrEqual(frame.bottom);
    }
    const html = renderToStaticMarkup(
      createElement(RelationshipPersonDetails, {
        person: index.byId.get("adela-of-normandy"),
        byId: index.byId,
        links: marriages.links,
        panelId: "new-adela",
        onInspect: () => {},
        onUse: () => {},
        onExplore: () => {},
        onClose: () => {},
      })
    );
    expect(html).toContain(index.byId.get("stephen-count-of-blois")!.name);
    expect(html).not.toContain("No linked spouse record in this CSV");
    expect(JSON.stringify(people)).toBe(before);
  });

  it("counts descendants once at their nearest recorded generation, excluding spouses unless independently descended", () => {
    for (const root of [
      "william-i",
      "adela-of-normandy",
      "lionel-of-antwerp",
      "edmund-of-langley",
    ]) {
      const report = collectDescendants(people, root);
      const seen = new Map<string, number>([[root, 0]]);
      const queue = [root];
      for (let position = 0; position < queue.length; position++) {
        for (const child of index.childrenOf(queue[position]))
          if (!seen.has(child.id)) {
            seen.set(child.id, seen.get(queue[position])! + 1);
            queue.push(child.id);
          }
      }
      seen.delete(root);
      expect(report.totalCount).toBe(seen.size);
      expect(
        new Set(report.descendants.map(entry => entry.person.id)).size
      ).toBe(seen.size);
      for (const entry of report.descendants)
        expect(entry.generation).toBe(seen.get(entry.person.id));
    }
    const adela = collectDescendants(people, "adela-of-normandy");
    expect(
      adela.descendants.some(
        entry => entry.person.id === "stephen-count-of-blois"
      )
    ).toBe(false);
    expect(
      adela.descendants.some(entry => entry.person.id === "matilda-of-boulogne")
    ).toBe(false);
    expect(collectDescendants(people, "william-i").generationCount).toBe(12);
  });

  it("keeps an accurate current partial-coverage queue and third-batch provenance log", () => {
    const queue = parseCSV(text("data/research-queue.csv"));
    expect(queue.rows).toHaveLength(people.length);
    expect(new Set(queue.rows.map(row => row.person_id))).toEqual(
      new Set(people.map(person => person.id))
    );
    for (const row of queue.rows) {
      expect(row.name).toBe(index.byId.get(row.person_id)!.name);
      expect(row.children_in_dataset).toBe(
        String(index.childrenOf(row.person_id).length)
      );
      expect([
        "inherited_partial",
        "reviewed_partial",
        "unresearched",
        "deferred",
      ]).toContain(row.research_status);
      expect(row.next_action).not.toBe("");
    }
    const log = JSON.parse(text("data/batches/extension-v3.json"));
    expect(log).toMatchObject({
      batch: "extension-v3",
      base_people: 75,
      new_people: manifest.records.length,
      total_people: people.length,
      documented_marriages: manifest.marriages.length,
    });
    expect(log.total_parent_links).toBe(
      people.reduce((total, person) => total + person.parentIds.length, 0)
    );
  });

  it("delivers exact canonical/public/BOM copies and deterministically rebuilds all three data layers", () => {
    expect(read("client/public/data/william-family.csv")).toEqual(bytes);
    const excel = read("client/public/data/william-family-excel.csv");
    expect([...excel.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(excel.subarray(3)).toEqual(bytes);
    expect(load(excel.toString("utf8")).people).toEqual(people);
    const tracked = [
      "data/william-family.csv",
      "client/public/data/william-family.csv",
      "client/public/data/william-family-excel.csv",
      "data/research-queue.csv",
      "data/research-queue-v2.csv",
      "data/batches/extension-v2.json",
      "data/batches/extension-v3.json",
      "data/seed-v1.csv",
      "data/seed-v2-41.csv",
      "data/seed-v3-75.csv",
      "data/william-family-marriage-example.csv",
    ];
    const before = tracked.map(path => read(path));
    execFileSync("python3", ["scripts/build-starter.py"], {
      cwd: new URL("..", import.meta.url),
      stdio: "pipe",
    });
    tracked.forEach((path, position) =>
      expect(read(path), path).toEqual(before[position])
    );
  });
});
