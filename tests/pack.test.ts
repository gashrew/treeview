import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import {
  buildPackDataset,
  diedYoung,
  flagged,
  isPackPerson,
  otherLinks,
  packFromFiles,
  parentEdgeStatus,
  parentLinks,
  parentageQualified,
  personConflicts,
  sheetRows,
  type PackInput,
} from "../client/src/lib/family/pack";
import { getMarriageLinks } from "../client/src/lib/family/relationships";
import { colourFields } from "../client/src/lib/family/colours";

const dir = "data/packs/william-i";
const file = (name: string) => ({ name, text: readFileSync(`${dir}/${name}`, "utf-8") });
const william = (): PackInput =>
  packFromFiles(
    ["pack.json", "people.csv", "relationships.csv", "conflicts.csv"].map(file),
    "william-i"
  );

describe("william-i pack", () => {
  const dataset = buildPackDataset([william()]);
  const byId = new Map(dataset.people.map(p => [p.id, p]));

  it("loads every person and parent link without notices", () => {
    expect(dataset.people).toHaveLength(92);
    expect(dataset.people.reduce((n, p) => n + p.parentIds.length, 0)).toBe(141);
    expect(dataset.warnings).toEqual([]);
    expect(dataset.people.every(isPackPerson)).toBe(true);
  });

  it("flags only explicitly disputed or legal-only parentage", () => {
    const flaggedIds = dataset.people.filter(flagged).map(p => p.id).sort();
    expect(flaggedIds).toEqual([
      "agatha-of-normandy",
      "richard-of-conisburgh",
      "robert-1st-earl-of-gloucester",
      "sybilla-of-normandy",
    ]);
    expect(parentageQualified(byId.get("agatha-of-normandy")!)).toBe("disputed");
    expect(parentageQualified(byId.get("richard-of-conisburgh")!)).toBe("legal");
    // Henry III has uncertainty prose but nothing disputed.
    expect(flagged(byId.get("henry-iii")!)).toBe(false);
  });

  it("qualifies only the questioned parent edge", () => {
    const richard = byId.get("richard-of-conisburgh")!;
    expect(parentEdgeStatus(richard, "edmund-of-langley").uncertain).toBe(true);
    expect(parentEdgeStatus(richard, "isabella-of-castile-duchess-of-york").uncertain).toBe(false);
    expect(parentLinks(richard)["edmund-of-langley"].note).toMatch(/John Holland/);
  });

  it("feeds marriages to the relationship map", () => {
    const henry = byId.get("henry-ii")!;
    expect(henry.extra.spouse_ids).toBe("eleanor-of-aquitaine");
    expect(otherLinks(henry)[0]).toMatchObject({ type: "spouse", with: "eleanor-of-aquitaine", status: "married" });
    const { links, warnings } = getMarriageLinks(dataset.people);
    expect(warnings).toEqual([]);
    expect(links).toHaveLength(21);
  });

  it("identifies those who died young", () => {
    expect(dataset.people.filter(diedYoung).map(p => p.id).sort()).toEqual([
      "alphonso-earl-of-chester",
      "eleanor-of-england-1306",
      "katherine-of-england",
    ]);
  });

  it("offers only category fields for colouring", () => {
    const keys = colourFields(dataset.people).map(field => field.key);
    expect(keys).toContain("type");
    expect(dataset.people.filter(p => p.type === "monarch")).toHaveLength(15);
    expect(keys).toContain("extra:house");
    expect(keys).toContain("extra:record_status");
    expect(keys).not.toContain("extra:summary");
    expect(keys).not.toContain("extra:parent_links");
  });

  it("survives the browser-memory round trip", () => {
    const csv = exportFamilyCSV(dataset.people);
    const again = importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers));
    expect(again.people.map(p => p.id)).toEqual(dataset.people.map(p => p.id));
    expect(again.people.filter(flagged)).toHaveLength(4);
    expect(again.people.every(isPackPerson)).toBe(true);
  });
});

describe("combining packs", () => {
  const extra = (rows: Record<string, string>[], rels: Record<string, string>[] = []): PackInput => ({
    label: "mine", meta: {}, people: rows, relationships: rels, conflicts: [], periods: [],
  });

  it("keeps the stronger record when a person appears twice", () => {
    const mine = extra([{ id: "henry-iii", name: "Henry III (checked)", record_status: "user_verified" }]);
    const dataset = buildPackDataset([william(), mine]);
    expect(dataset.people).toHaveLength(92);
    expect(dataset.people.find(p => p.id === "henry-iii")!.name).toBe("Henry III (checked)");
    expect(dataset.warnings.some(w => w.includes("henry-iii"))).toBe(true);
    // Parent links from the other pack still apply.
    expect(dataset.people.find(p => p.id === "henry-iii")!.parentIds.sort()).toEqual(["isabella-of-angouleme", "john"]);
  });

  it("joins a new family to an existing person", () => {
    const mine = extra(
      [{ id: "test-child", name: "Test Child", record_status: "imported" }],
      [{ from_id: "henry-iii", to_id: "test-child", type: "parent", status: "probable" }]
    );
    const dataset = buildPackDataset([william(), mine]);
    const child = dataset.people.find(p => p.id === "test-child")!;
    expect(child.parentIds).toEqual(["henry-iii"]);
    expect(parentEdgeStatus(child, "henry-iii").uncertain).toBe(true);
  });

  it("reports links to people in packs that are not open", () => {
    const mine = extra(
      [{ id: "a", name: "A" }],
      [{ from_id: "elsewhere", to_id: "a", type: "parent" }, { from_id: "a", to_id: "a", type: "spouse" }, { from_id: "a", to_id: "b", type: "cousin" }]
    );
    const dataset = buildPackDataset([mine]);
    expect(dataset.warnings.join("\n")).toMatch(/elsewhere.*not in the open packs/);
    expect(dataset.warnings.join("\n")).toMatch(/themselves/);
    expect(dataset.warnings.join("\n")).toMatch(/unknown type "cousin"/);
  });

  it("records partners and conflicts", () => {
    const mine = extra(
      [{ id: "x", name: "X" }, { id: "y", name: "Y" }],
      [{ from_id: "x", to_id: "y", type: "partner", status: "uncertain", start: "1857" }]
    );
    mine.conflicts = [{ person_id: "x", field: "birth", value_a: "1812", source_a: "A", value_b: "1813", source_b: "B", chosen: "a" }];
    const dataset = buildPackDataset([mine]);
    const x = dataset.people.find(p => p.id === "x")!;
    expect(otherLinks(x)).toEqual([expect.objectContaining({ type: "partner", with: "y", start: "1857" })]);
    expect(x.extra.spouse_ids).toBe(""); // partners are not shown as marriages
    expect(personConflicts(x)[0]).toMatchObject({ field: "birth", chosen: "a" });
  });
});

describe("Excel workbooks", () => {
  it("turns sheets into rows, ignoring blank rows and formatting dates and numbers as text", () => {
    const rows = sheetRows([
      ["id", "name", "birth_from", "checked_on"],
      ["a", "A", 1812, new Date("2026-12-01T00:00:00Z")],
      [null, null, null, null],
    ]);
    expect(rows).toEqual([{ id: "a", name: "A", birth_from: "1812", checked_on: "2026-12-01" }]);
  });

  it("builds a pack from named sheets", () => {
    const pack = packFromFiles(
      [{ name: "family.xlsx", sheets: { people: [{ id: "a", name: "A" }], relationships: [], pack: [{ title: "My family" }] } }],
      "family"
    );
    expect(pack.label).toBe("My family");
    expect(pack.people).toHaveLength(1);
  });

  it("requires people", () => {
    expect(() => packFromFiles([{ name: "relationships.csv", text: "from_id,to_id,type\n" }], "x")).toThrow(/people/);
  });
});

describe("direct line with spouses", () => {
  const dataset = buildPackDataset([william()]);
  it("shows the route, every spouse of people on it, and no siblings", async () => {
    const { buildRelationshipMap } = await import("../client/src/lib/family/relationships");
    const line = buildRelationshipMap(dataset.people, "william-i", "richard-ii", { scope: "line", generations: 0 });
    const route = buildRelationshipMap(dataset.people, "william-i", "richard-ii", { scope: "connection", generations: 0 });
    const ids = new Set(line.nodes.map(node => node.person.id));
    for (const node of route.nodes) expect(ids.has(node.person.id)).toBe(true);
    // Spouses on the line
    for (const spouse of ["matilda-of-flanders", "matilda-of-scotland", "geoffrey-v-of-anjou", "eleanor-of-aquitaine", "isabella-of-angouleme", "eleanor-of-provence", "edward-black-prince"])
      expect(ids.has(spouse)).toBe(true);
    // Both of Edward I's wives, although only one is a parent on the route
    expect(ids.has("eleanor-of-castile")).toBe(true);
    expect(ids.has("margaret-of-france")).toBe(true);
    // Siblings stay out
    expect(ids.has("william-ii")).toBe(false);
    expect(ids.has("richard-i")).toBe(false);
    expect(line.nodes.length).toBeLessThan(30);
  });
});

describe("all lines of descent", () => {
  const dataset = buildPackDataset([william()]);
  const build = async (a: string, b: string) =>
    (await import("../client/src/lib/family/relationships")).buildRelationshipMap(dataset.people, a, b, { scope: "lines", generations: 0 });

  it("shows both of Richard II's descents from William I", async () => {
    const map = await build("william-i", "richard-ii");
    expect(map.lines?.routeCount).toBe(2);
    expect(map.lines?.ancestorIds).toEqual(["william-i"]);
    const line = new Set(map.lines!.personIds);
    for (const id of ["edmund-of-woodstock", "joan-of-kent", "edward-ii", "edward-iii", "edward-black-prince"])
      expect(line.has(id)).toBe(true);
    expect(line.has("richard-i")).toBe(false); // a sibling, not on any line
    const shown = new Set(map.nodes.map(node => node.person.id));
    expect(shown.has("philippa-of-hainault")).toBe(true); // spouse on a line
    expect(shown.has("william-ii")).toBe(false);
  });

  it("runs cousins' lines down from their nearest common ancestors, counting a couple once", async () => {
    const map = await build("edward-of-norwich", "roger-mortimer-4th-earl-of-march");
    expect(map.lines?.ancestorIds.sort()).toEqual(["edward-iii", "philippa-of-hainault"]);
    expect(map.lines?.routeCount).toBe(2);
    const line = new Set(map.lines!.personIds);
    for (const id of ["edmund-of-langley", "lionel-of-antwerp", "philippa-countess-of-ulster"]) expect(line.has(id)).toBe(true);
  });

  it("falls back to the shortest connection when there is no shared ancestor", async () => {
    const map = await build("matilda-of-flanders", "matilda-of-scotland");
    expect(map.lines).toBeUndefined();
    expect(map.warnings.join(" ")).toMatch(/no recorded ancestor/);
  });
});

describe("starting person", () => {
  it("starts William I's pack at William I", async () => {
    const { initialPersonId } = await import("../client/src/lib/family/data");
    expect(initialPersonId(buildPackDataset([william()]).people)).toBe("william-i");
  });
  it("starts from the root with the most descendants, not the first row", async () => {
    const { initialPersonId } = await import("../client/src/lib/family/data");
    const pack: PackInput = {
      label: "t", meta: {}, conflicts: [], periods: [],
      people: [{ id: "partner", name: "Partner" }, { id: "grandfather", name: "G" }, { id: "father", name: "F" }, { id: "son", name: "S" }],
      relationships: [
        { from_id: "grandfather", to_id: "father", type: "parent" },
        { from_id: "father", to_id: "son", type: "parent" },
        { from_id: "father", to_id: "partner", type: "partner" },
      ],
    };
    expect(initialPersonId(buildPackDataset([pack]).people)).toBe("grandfather");
  });
});
