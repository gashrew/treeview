import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
  type Person,
} from "../client/src/lib/family/data";
import {
  buildRelationshipMap,
  findRelationshipConnection,
  getMarriageLinks,
  type RelationshipMapData,
} from "../client/src/lib/family/relationships";

// Historical no-marriage geometry remains a regression fixture, not the expanding live master.
const masterUrl = new URL("../data/seed-v3-75.csv", import.meta.url);
const masterBytes = readFileSync(masterUrl);
const load = (csv: string) =>
  importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers)).people;
const master = load(masterBytes.toString("utf8"));

function person(
  id: string,
  parentIds: string[] = [],
  fields: Partial<Person> = {}
): Person {
  return {
    id,
    name: id,
    parentIds,
    birth: "",
    death: "",
    type: "",
    aliases: [],
    notes: "",
    sources: [],
    uncertainty: "",
    childrenStatus: "unknown",
    extra: {},
    ...fields,
  };
}

function freezePeople(people: Person[]): Person[] {
  for (const entry of people) {
    Object.freeze(entry.parentIds);
    Object.freeze(entry.aliases);
    Object.freeze(entry.sources);
    Object.freeze(entry.extra);
    Object.freeze(entry);
  }
  Object.freeze(people);
  return people;
}

function assertSafeLayout(
  map: RelationshipMapData,
  requireDownward = true
): void {
  expect(Number.isFinite(map.width) && map.width > 0).toBe(true);
  expect(Number.isFinite(map.height) && map.height > 0).toBe(true);
  const byId = new Map(map.nodes.map(node => [node.person.id, node]));
  expect(byId.size).toBe(map.nodes.length);
  const rows = new Map<number, typeof map.nodes>();
  for (const node of map.nodes) {
    expect(
      [node.x, node.y, node.width, node.height, node.generation].every(
        Number.isFinite
      )
    ).toBe(true);
    expect(node.x).toBeGreaterThanOrEqual(0);
    expect(node.y).toBeGreaterThanOrEqual(0);
    expect(node.x + node.width).toBeLessThanOrEqual(map.width);
    expect(node.y + node.height).toBeLessThanOrEqual(map.height);
    const row = rows.get(node.generation) ?? [];
    row.push(node);
    rows.set(node.generation, row);
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.length; i += 1) {
      expect(row[i].x).toBeGreaterThanOrEqual(
        row[i - 1].x + row[i - 1].width + 24
      );
    }
  }
  const generations = [...rows.keys()].sort((a, b) => a - b);
  for (let i = 1; i < generations.length; i += 1) {
    const above = rows.get(generations[i - 1])![0];
    const below = rows.get(generations[i])![0];
    expect(below.y).toBeGreaterThanOrEqual(above.y + above.height + 120);
  }
  const ids = new Set<string>();
  for (const edge of map.edges) {
    expect(ids.has(edge.id)).toBe(false);
    ids.add(edge.id);
    expect(byId.has(edge.from) && byId.has(edge.to)).toBe(true);
    if (edge.kind === "parent" && requireDownward) {
      expect(byId.get(edge.to)!.generation).toBeGreaterThan(
        byId.get(edge.from)!.generation
      );
    }
  }
}

const henryPath = [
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
const richardPath = [
  "william-i",
  "henry-i",
  "empress-matilda",
  "henry-ii",
  "john",
  "henry-iii",
  "edward-i",
  "edmund-of-woodstock",
  "joan-of-kent",
  "richard-ii",
];

describe("relationship map on the untouched 75-person master", () => {
  it("aligns William, Adela and Stephen without removing their nearby families", () => {
    const map = buildRelationshipMap(master, "william-i", "stephen", {
      scope: "context",
      generations: 2,
    });
    expect(map.nodes).toHaveLength(18);
    expect(map.edges).toHaveLength(30);
    const byId = new Map(map.nodes.map(node => [node.person.id, node]));
    expect(byId.get("william-i")!.x).toBe(byId.get("adela-of-normandy")!.x);
    expect(byId.get("adela-of-normandy")!.x).toBe(byId.get("stephen")!.x);
    expect(byId.has("henry-i")).toBe(true);
    expect(byId.has("william-clito")).toBe(true);
    assertSafeLayout(map);
  });

  it("uses all 75 real records without introducing marriages or changing data or master bytes", () => {
    expect(master).toHaveLength(75);
    const people = freezePeople(load(masterBytes.toString("utf8")));
    const before = JSON.stringify(people);
    const hash = createHash("sha256").update(masterBytes).digest("hex");
    expect(getMarriageLinks(people)).toEqual({ links: [], warnings: [] });
    for (const scope of ["connection", "context", "all"] as const) {
      const map = buildRelationshipMap(people, "william-i", "henry-vi", {
        scope,
        generations: 2,
      });
      assertSafeLayout(map);
      expect(map.connection.personIds).toEqual(henryPath);
      expect(map.edges.some(edge => edge.kind === "marriage")).toBe(false);
      for (const node of map.nodes)
        expect(node.person).toBe(
          people.find(entry => entry.id === node.person.id)
        );
      if (scope === "all") expect(map.nodes).toHaveLength(75);
    }
    expect(JSON.stringify(people)).toBe(before);
    expect(
      createHash("sha256").update(readFileSync(masterUrl)).digest("hex")
    ).toBe(hash);
    expect(hash).toBe(
      "de88060c973e8d93761a55a2cc2169f46a4c616b1d4ec4f912505f8dc8a2dc46"
    );
  });

  it("finds William I → Henry VI without a generation-depth cutoff", () => {
    const connection = findRelationshipConnection(
      master,
      "william-i",
      "henry-vi"
    );
    expect(connection.found).toBe(true);
    expect(connection.personIds).toEqual(henryPath);
    expect(connection.steps).toHaveLength(12);
    expect(
      connection.steps.every(
        step => step.kind === "parent" && step.direction === "down"
      )
    ).toBe(true);
    expect(connection.summary).toContain("recorded ancestor");
    expect(
      findRelationshipConnection(master, "henry-vi", "william-i").summary
    ).toContain("recorded descendant");
  });

  it("resolves Joan of Kent as Richard II's actual recorded mother", () => {
    const connection = findRelationshipConnection(
      master,
      "joan-of-kent",
      "richard-ii"
    );
    expect(connection.personIds).toEqual(["joan-of-kent", "richard-ii"]);
    expect(connection.steps).toEqual([
      {
        from: "joan-of-kent",
        to: "richard-ii",
        kind: "parent",
        direction: "down",
        label: "Recorded child",
      },
    ]);
    expect(
      master.find(entry => entry.id === "richard-ii")!.parentIds
    ).toContain("joan-of-kent");
  });

  it("finds the genuinely shortest 9-step William → Richard II route through Joan", () => {
    const connection = findRelationshipConnection(
      master,
      "william-i",
      "richard-ii"
    );
    expect(connection.personIds).toEqual(richardPath);
    expect(connection.steps).toHaveLength(9);
    expect(connection.personIds).not.toContain("edward-black-prince");
    const map = buildRelationshipMap(master, "william-i", "richard-ii", {
      scope: "context",
      generations: 2,
    });
    expect(
      map.nodes
        .filter(node => node.onPath)
        .map(node => node.person.id)
        .sort()
    ).toEqual([...richardPath].sort());
    assertSafeLayout(map);
  });
});

describe("actual graph semantics and deterministic iterative BFS", () => {
  it("distinguishes the same valid identity, invalid IDs, and disconnected records", () => {
    const people = [person("one"), person("two")];
    expect(findRelationshipConnection(people, "one", "one")).toMatchObject({
      found: true,
      personIds: ["one"],
      steps: [],
    });
    expect(findRelationshipConnection(people, "one", "one").summary).toContain(
      "same person"
    );
    expect(
      findRelationshipConnection(people, "absent", "absent")
    ).toMatchObject({ found: false, personIds: [], steps: [] });
    expect(
      findRelationshipConnection(people, "absent", "absent").summary
    ).toContain("not found");
    const disconnected = findRelationshipConnection(people, "one", "two");
    expect(disconnected).toMatchObject({
      found: false,
      personIds: [],
      steps: [],
    });
    expect(disconnected.summary).toContain("No recorded connection");
    expect(disconnected.summary).toContain("do not establish");
    const same = buildRelationshipMap(people, "one", "one", {
      scope: "connection",
      generations: 0,
    });
    expect(same.nodes).toHaveLength(1);
    expect(same.nodes[0].onPath).toBe(true);
    assertSafeLayout(same);
    const invalid = buildRelationshipMap(people, "absent", "one", {
      scope: "all",
      generations: 0,
    });
    expect(invalid.nodes.map(node => node.person.id)).toEqual(["one"]);
    expect(invalid.warnings.join(" ")).toContain("not found");
    assertSafeLayout(
      buildRelationshipMap([], "absent", "absent", {
        scope: "all",
        generations: 2,
      })
    );
  });

  it("shows both disconnected components for all, just endpoints for connection", () => {
    const people = [
      person("a"),
      person("a-child", ["a"]),
      person("b"),
      person("b-child", ["b"]),
      person("elsewhere"),
    ];
    const all = buildRelationshipMap(people, "a", "b", {
      scope: "all",
      generations: 0,
    });
    expect(all.nodes.map(node => node.person.id).sort()).toEqual([
      "a",
      "a-child",
      "b",
      "b-child",
    ]);
    expect(all.nodes.every(node => !node.onPath)).toBe(true);
    expect(all.warnings.join(" ")).toContain("separate recorded components");
    assertSafeLayout(all);
    const core = buildRelationshipMap(people, "a", "b", {
      scope: "connection",
      generations: 3,
    });
    expect(core.nodes.map(node => node.person.id).sort()).toEqual(["a", "b"]);
    const context = buildRelationshipMap(people, "a", "b", {
      scope: "context",
      generations: 1,
    });
    expect(context.nodes).toHaveLength(4);
  });

  it("ignores missing/self-parent references and does not connect records through missing people", () => {
    const people = [
      person("a", ["missing", "a"]),
      person("b", ["missing"]),
      person("c", ["a", "a"]),
    ];
    expect(findRelationshipConnection(people, "a", "b").found).toBe(false);
    const map = buildRelationshipMap(people, "a", "c", {
      scope: "all",
      generations: 3,
    });
    expect(map.nodes.map(node => node.person.id).sort()).toEqual(["a", "c"]);
    expect(map.edges.filter(edge => edge.kind === "parent")).toHaveLength(1);
    expect(map.warnings.join(" ")).toMatch(/Missing parent/);
    expect(map.warnings.join(" ")).toMatch(/Self-parent/);
    expect(people[0].parentIds).toEqual(["missing", "a"]);
    assertSafeLayout(map);
  });

  it("does not treat non-married co-parents as a one-step spouse connection", () => {
    const people = [person("a"), person("b"), person("child", ["a", "b"])];
    expect(getMarriageLinks(people).links).toEqual([]);
    const connection = findRelationshipConnection(people, "a", "b");
    expect(connection.personIds).toEqual(["a", "child", "b"]);
    expect(connection.steps.map(step => step.direction)).toEqual([
      "down",
      "up",
    ]);
    expect(connection.steps.every(step => step.kind === "parent")).toBe(true);
    expect(connection.summary).toContain("does not establish a named kinship");
    const map = buildRelationshipMap(people, "a", "b", {
      scope: "connection",
      generations: 0,
    });
    expect(map.edges.filter(edge => edge.kind === "marriage")).toEqual([]);
    expect(map.edges.find(edge => edge.kind === "coparent")?.label).toBe(
      "Shared parenthood"
    );
    expect(map.nodes.find(node => node.person.id === "a")!.generation).toBe(
      map.nodes.find(node => node.person.id === "b")!.generation
    );
    assertSafeLayout(map);
  });

  it("breaks equal shortest-path ties consistently regardless of record/parent order", () => {
    const people = [
      person("root"),
      person("z", ["root"]),
      person("a", ["root"]),
      person("leaf", ["z", "a"]),
    ];
    const expected = ["root", "a", "leaf"];
    expect(
      findRelationshipConnection(people, "root", "leaf").personIds
    ).toEqual(expected);
    expect(
      findRelationshipConnection([...people].reverse(), "root", "leaf")
        .personIds
    ).toEqual(expected);
    expect(
      buildRelationshipMap(people, "root", "leaf", {
        scope: "all",
        generations: 2,
      })
    ).toEqual(
      buildRelationshipMap([...people].reverse(), "root", "leaf", {
        scope: "all",
        generations: 2,
      })
    );
  });

  it("uses explicit marriage links in shortest routes without claiming ancestry", () => {
    const people = [
      person("a", [], { extra: { spouse_ids: "b" } }),
      person("b"),
      person("child", ["b"]),
    ];
    const connection = findRelationshipConnection(people, "a", "child");
    expect(connection.personIds).toEqual(["a", "b", "child"]);
    expect(connection.steps.map(step => [step.kind, step.direction])).toEqual([
      ["marriage", "partner"],
      ["parent", "down"],
    ]);
    expect(connection.summary).toContain("declared marriage");
    expect(connection.summary).toContain("not a claim of ancestry");
  });
});

describe("optional spouse metadata without invented marriages", () => {
  it("accepts exact pipe/semicolon IDs, default marriage, symmetric deduplication, and no mutation", () => {
    const people = freezePeople([
      person("a", [], { extra: { spouse_ids: " b | c; b " } }),
      person("b", [], { extra: { spouse_ids: "a" } }),
      person("c"),
    ]);
    const before = JSON.stringify(people);
    const result = getMarriageLinks(people);
    expect(result.warnings).toEqual([]);
    expect(
      result.links.map(edge => [edge.from, edge.to, edge.kind, edge.status])
    ).toEqual([
      ["a", "b", "marriage", "recorded"],
      ["a", "c", "marriage", "recorded"],
    ]);
    expect(new Set(result.links.map(edge => edge.id)).size).toBe(2);
    expect(JSON.stringify(people)).toBe(before);
  });

  it("preserves unilateral annulment, dates, notes, citations, and a plain reciprocal declaration", () => {
    const people = [
      person("a", [], {
        extra: {
          spouse_ids: "b",
          spouse_details: JSON.stringify({
            b: {
              start: "1340 (disputed)",
              end: "1349",
              status: "annulled",
              notes: "Declared void, not an ongoing marriage.",
              sources: [
                "Archive vol. 3; p. 12",
                "https://example.org/source?x=1;2",
              ],
            },
          }),
        },
      }),
      person("b", [], { extra: { spouse_ids: "a" } }),
    ];
    const { links, warnings } = getMarriageLinks(people);
    expect(links).toHaveLength(1);
    expect(warnings).toEqual([]);
    expect(links[0].status).toBe("annulled");
    expect(links[0].label).toContain("Annulled marriage");
    expect(links[0].label).toContain("1340 (disputed)");
    expect(links[0].label).toContain("1349");
    expect(links[0].notes).toBe("Declared void, not an ongoing marriage.");
    expect(links[0].sources).toEqual([
      "Archive vol. 3; p. 12",
      "https://example.org/source?x=1;2",
    ]);
    expect(
      findRelationshipConnection(people, "b", "a").steps[0].label
    ).toContain("Annulled");
    expect(findRelationshipConnection(people, "b", "a").summary).toContain(
      "annulled or uncertain"
    );
    expect(getMarriageLinks(load(exportFamilyCSV(people)))).toEqual({
      links,
      warnings,
    });
  });

  it("preserves an uncertain marriage declared only on one side", () => {
    const people = [
      person("a", [], {
        extra: {
          spouse_ids: "b",
          spouse_details: '{"b":{"status":"uncertain"}}',
        },
      }),
      person("b"),
    ];
    expect(getMarriageLinks(people).links[0]).toMatchObject({
      status: "uncertain",
      label: "Uncertain marriage",
    });
    expect(findRelationshipConnection(people, "b", "a").found).toBe(true);
  });

  it("warns and qualifies conflicting statuses instead of silently settling a reciprocal pair", () => {
    const people = [
      person("a", [], {
        extra: {
          spouse_ids: "b",
          spouse_details:
            '{"b":{"status":"married","notes":"Claim A","sources":["A"]}}',
        },
      }),
      person("b", [], {
        extra: {
          spouse_ids: "a",
          spouse_details:
            '{"a":{"status":"annulled","notes":"Claim B","sources":["B","A"]}}',
        },
      }),
    ];
    const result = getMarriageLinks(people);
    expect(result.links).toHaveLength(1);
    expect(result.links[0]).toMatchObject({
      status: "uncertain",
      sources: ["A", "B"],
      notes: "Claim A\nClaim B",
    });
    expect(result.links[0].label).toContain("conflicting records");
    expect(result.links[0].label).toContain("annulment reported");
    expect(result.warnings.join(" ")).toContain(
      "Conflicting marriage assertions"
    );
    expect(getMarriageLinks([...people].reverse())).toEqual(result);
  });

  it("qualifies conflicting dates as uncertain without losing either date", () => {
    const people = [
      person("a", [], {
        extra: { spouse_ids: "b", spouse_details: '{"b":{"start":"1360"}}' },
      }),
      person("b", [], {
        extra: { spouse_ids: "a", spouse_details: '{"a":{"start":"1361"}}' },
      }),
    ];
    const result = getMarriageLinks(people);
    expect(result.links[0].status).toBe("uncertain");
    expect(result.links[0].label).toContain("1360 / 1361");
    expect(result.warnings.join(" ")).toContain("Conflicting");
  });

  it("never invents spouses from details, names, loose extra fields, or shared children", () => {
    const people = [
      person("a", [], {
        extra: {
          spouse_ids: "B NAME|missing|a",
          spouse_details: '{"b":{"status":"married"}}',
          spouse: "b",
        },
      }),
      person("b", [], { name: "B NAME" }),
      person("child", ["a", "b"]),
    ];
    const result = getMarriageLinks(people);
    expect(result.links).toEqual([]);
    expect(result.warnings.join(" ")).toContain("undeclared spouse");
    expect(result.warnings.join(" ")).toContain("Missing spouse");
    expect(result.warnings.join(" ")).toContain("Self-spouse");
    expect(findRelationshipConnection(people, "a", "b").steps).toHaveLength(2);
  });

  it("handles malformed JSON, entries, fields, and sources as nonfatal map notices", () => {
    const people = [
      person("a", [], {
        extra: { spouse_ids: "b", spouse_details: "{broken" },
      }),
      person("b", [], {
        extra: {
          spouse_ids: "c",
          spouse_details:
            '{"c":{"start":123,"end":false,"status":"divorced","notes":[],"sources":["valid citation",123]}}',
        },
      }),
      person("c", [], {
        extra: { spouse_ids: "d", spouse_details: '{"d":null}' },
      }),
      person("d", [], { extra: { spouse_ids: "e", spouse_details: "[]" } }),
      person("e"),
    ];
    const result = getMarriageLinks(people);
    expect(result.links).toHaveLength(4);
    expect(result.warnings.join(" ")).toContain("Malformed spouse_details");
    expect(result.warnings.join(" ")).toContain("Malformed status");
    expect(result.warnings.join(" ")).toContain("Malformed sources");
    expect(result.links.find(edge => edge.from === "b")!).toMatchObject({
      status: "uncertain",
      sources: ["valid citation"],
    });
    const map = buildRelationshipMap(people, "a", "e", {
      scope: "all",
      generations: 2,
    });
    expect(map.connection.personIds).toEqual(["a", "b", "c", "d", "e"]);
    expect(map.warnings.length).toBeGreaterThan(0);
    assertSafeLayout(map);
  });

  it("uses collision-safe IDs for distinct pairs containing punctuation", () => {
    const people = [
      person("a", [], { extra: { spouse_ids: "b:c" } }),
      person("b:c"),
      person("a:b", [], { extra: { spouse_ids: "c" } }),
      person("c"),
    ];
    expect(
      new Set(getMarriageLinks(people).links.map(edge => edge.id)).size
    ).toBe(2);
  });
});

describe("context boundaries, caps, and traditional safe layout", () => {
  it("includes directional nearby generations, complete child parents and recorded partners, not remote branches", () => {
    const people = [
      person("grandparent"),
      person("parent", ["grandparent"]),
      person("root", ["parent"], { extra: { spouse_ids: "partner" } }),
      person("partner"),
      person("child", ["root", "coparent"]),
      person("coparent"),
      person("grandchild", ["child"]),
      person("sibling", ["parent"]),
      person("remote"),
    ];
    const core = buildRelationshipMap(people, "root", "root", {
      scope: "connection",
      generations: 5,
    });
    expect(core.nodes.map(node => node.person.id)).toEqual(["root"]);
    const nearby = buildRelationshipMap(people, "root", "root", {
      scope: "context",
      generations: 1,
    });
    expect(nearby.nodes.map(node => node.person.id).sort()).toEqual([
      "child",
      "coparent",
      "parent",
      "partner",
      "root",
    ]);
    assertSafeLayout(nearby);
    const two = buildRelationshipMap(people, "root", "root", {
      scope: "context",
      generations: 2,
    });
    expect(two.nodes.map(node => node.person.id)).toEqual(
      expect.arrayContaining(["grandparent", "grandchild"])
    );
    expect(two.nodes.map(node => node.person.id)).not.toContain("sibling");
    const all = buildRelationshipMap(people, "root", "root", {
      scope: "all",
      generations: 0,
    });
    expect(all.nodes).toHaveLength(8);
    expect(all.nodes.map(node => node.person.id)).not.toContain("remote");
    assertSafeLayout(all);
  });

  it("discloses exact hidden counts and retains every core node even when core exceeds the cap", () => {
    const people = [person("root")];
    for (let i = 1; i <= 20; i += 1)
      people.push(person(`p${i}`, [i === 1 ? "root" : `p${i - 1}`]));
    for (let i = 0; i < 8; i += 1) people.push(person(`side${i}`, ["p10"]));
    const capped = buildRelationshipMap(people, "root", "p20", {
      scope: "all",
      generations: 0,
      maxContext: 2,
    });
    expect(capped.connection.personIds).toHaveLength(21);
    expect(capped.nodes.filter(node => node.onPath)).toHaveLength(21);
    expect(capped.nodes).toHaveLength(23);
    expect(capped.hiddenCount).toBe(6);
    expect(capped.warnings.join(" ")).toContain(
      "6 additional records are hidden"
    );
    expect(capped.warnings.join(" ")).toContain(
      "All 21 actual connection-path records are retained"
    );
    assertSafeLayout(capped);
    const noContext = buildRelationshipMap(people, "root", "p20", {
      scope: "context",
      generations: 5,
      maxContext: 0,
    });
    expect(noContext.nodes).toHaveLength(21);
    expect(noContext.hiddenCount).toBe(8);
    expect(
      buildRelationshipMap(people, "root", "p20", {
        scope: "connection",
        generations: 5,
        maxContext: 0,
      }).hiddenCount
    ).toBe(0);
  });

  it("defaults to 400 additional records, not 400 total records", () => {
    const people = [person("root")];
    for (let i = 0; i < 450; i += 1)
      people.push(person(`child-${i}`, ["root"]));
    const capped = buildRelationshipMap(people, "root", "root", {
      scope: "all",
      generations: 0,
    });
    expect(capped.nodes).toHaveLength(401);
    expect(capped.hiddenCount).toBe(50);
    assertSafeLayout(capped);
    const unlimited = buildRelationshipMap(people, "root", "root", {
      scope: "all",
      generations: 0,
      maxContext: Infinity,
    });
    expect(unlimited.nodes).toHaveLength(451);
    expect(unlimited.hiddenCount).toBe(0);
  });

  it("keeps one pedigree-collapse identity and every resolved parent edge across unequal path depths", () => {
    const people = [
      person("root"),
      person("a", ["root"]),
      person("b", ["a"]),
      person("shared", ["root", "b"]),
      person("last", ["shared", "a"]),
    ];
    const map = buildRelationshipMap(people, "root", "last", {
      scope: "all",
      generations: 0,
    });
    expect(map.nodes).toHaveLength(5);
    expect(map.edges.filter(edge => edge.kind === "parent")).toHaveLength(6);
    expect(map.nodes.filter(node => node.person.id === "shared")).toHaveLength(
      1
    );
    expect(
      map.nodes.find(node => node.person.id === "shared")!.generation
    ).toBe(3);
    expect(map.warnings.join(" ")).toContain("ancestry cycle");
    assertSafeLayout(map);
  });

  it("keeps an interconnected three-marriage group contiguous on one row without overlap", () => {
    const people = [
      person("joan", [], {
        extra: {
          spouse_ids: "black-prince|thomas|william",
          spouse_details: '{"william":{"status":"annulled","end":"1349"}}',
        },
      }),
      person("black-prince"),
      person("thomas"),
      person("william"),
      person("child", ["joan", "black-prince"]),
      person("other-parent"),
      person("other-child", ["other-parent"]),
      person("other-root", [], { extra: { spouse_ids: "other-parent|joan" } }),
    ];
    const map = buildRelationshipMap(people, "joan", "child", {
      scope: "all",
      generations: 1,
    });
    const groupIds = [
      "joan",
      "black-prince",
      "thomas",
      "william",
      "other-root",
      "other-parent",
    ];
    const group = map.nodes
      .filter(node => groupIds.includes(node.person.id))
      .sort((a, b) => a.x - b.x);
    expect(new Set(group.map(node => node.generation)).size).toBe(1);
    for (let i = 1; i < group.length; i += 1)
      expect(group[i].x - group[i - 1].x).toBe(214);
    expect(
      map.edges.find(edge => edge.kind === "marriage" && edge.to === "william")!
        .status
    ).toBe("annulled");
    expect(map.edges.filter(edge => edge.kind === "coparent")).toHaveLength(0);
    expect(map.warnings).toEqual([]);
    assertSafeLayout(map);
  });

  it("rejects ancestor/descendant partner folding, even with the intermediate ancestor hidden", () => {
    const people = [
      person("ancestor", [], { extra: { spouse_ids: "descendant" } }),
      person("middle", ["ancestor"]),
      person("descendant", ["middle"]),
    ];
    const map = buildRelationshipMap(people, "ancestor", "descendant", {
      scope: "connection",
      generations: 0,
    });
    expect(map.connection.steps).toHaveLength(1);
    expect(map.connection.steps[0].kind).toBe("marriage");
    expect(map.nodes).toHaveLength(2);
    expect(
      map.nodes.find(node => node.person.id === "descendant")!.generation
    ).toBeGreaterThan(
      map.nodes.find(node => node.person.id === "ancestor")!.generation
    );
    expect(map.warnings.join(" ")).toContain(
      "fold an ancestor into a descendant"
    );
    const all = buildRelationshipMap(people, "ancestor", "descendant", {
      scope: "all",
      generations: 0,
    });
    expect(all.edges.filter(edge => edge.kind === "parent")).toHaveLength(2);
    assertSafeLayout(all);
  });

  it("detects a quotient cycle created by two separately innocuous spouse groups", () => {
    const people = [
      person("a", [], { extra: { spouse_ids: "d" } }),
      person("b", ["a"], { extra: { spouse_ids: "c" } }),
      person("c"),
      person("d", ["c"]),
    ];
    const map = buildRelationshipMap(people, "a", "b", {
      scope: "all",
      generations: 1,
    });
    expect(map.edges.filter(edge => edge.kind === "parent")).toHaveLength(2);
    expect(map.edges.filter(edge => edge.kind === "marriage")).toHaveLength(2);
    expect(map.warnings.join(" ")).toContain(
      "grouping would create an ancestry cycle"
    );
    assertSafeLayout(map);
  });

  it("handles malformed raw ancestry cycles without hanging, losing edges, or duplicating identities", () => {
    const people = [person("a", ["c"]), person("b", ["a"]), person("c", ["b"])];
    const map = buildRelationshipMap(people, "a", "c", {
      scope: "all",
      generations: 1,
    });
    expect(map.nodes).toHaveLength(3);
    expect(map.edges.filter(edge => edge.kind === "parent")).toHaveLength(3);
    expect(map.warnings.join(" ")).toContain(
      "consistent ancestor-above-descendant layout is impossible"
    );
    assertSafeLayout(map, false);
  });

  it("handles 2,500 generations for pathfinding, ancestors, and layout without recursion or core truncation", () => {
    const people = [person("root")];
    for (let i = 1; i <= 2500; i += 1)
      people.push(person(`p-${i}`, [i === 1 ? "root" : `p-${i - 1}`]));
    const before = JSON.stringify(people);
    const connection = findRelationshipConnection(people, "root", "p-2500");
    expect(connection.steps).toHaveLength(2500);
    const core = buildRelationshipMap(people, "root", "p-2500", {
      scope: "all",
      generations: 1,
      maxContext: 0,
    });
    expect(core.nodes).toHaveLength(2501);
    expect(core.hiddenCount).toBe(0);
    expect(core.nodes.at(-1)!.generation).toBe(2500);
    assertSafeLayout(core);
    const ancestors = buildRelationshipMap(people, "p-2500", "p-2500", {
      scope: "context",
      generations: 3000,
      maxContext: Infinity,
    });
    expect(ancestors.nodes).toHaveLength(2501);
    expect(ancestors.hiddenCount).toBe(0);
    assertSafeLayout(ancestors);
    expect(JSON.stringify(people)).toBe(before);
  });
});
