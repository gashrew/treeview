import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import {
  buildRelationshipMap,
  findRelationshipConnection,
  getMarriageLinks,
} from "../client/src/lib/family/relationships";
import { RelationshipMap } from "../client/src/components/family/RelationshipMap";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url));
const load = (bytes: Buffer) => {
  const text = bytes.toString("utf8");
  return importFamilyCSV(text, suggestMapping(parseCSV(text).headers));
};
const masterBytes = read("data/seed-v3-75.csv");
const liveMasterBytes = read("data/william-family.csv");
const exampleBytes = read("data/william-family-marriage-example.csv");
const master = load(masterBytes);
const example = load(exampleBytes);
const byId = new Map(example.people.map(person => [person.id, person]));
const evidence = JSON.parse(
  read("data/research/joan-marriage-example.json").toString("utf8")
);

describe("separate, sourced Joan of Kent marriage example", () => {
  it("retains the 75-person master and every earlier field without silently adding marriages", () => {
    expect(createHash("sha256").update(masterBytes).digest("hex")).toBe(
      "de88060c973e8d93761a55a2cc2169f46a4c616b1d4ec4f912505f8dc8a2dc46"
    );
    expect(master.people).toHaveLength(75);
    expect(getMarriageLinks(master.people).links).toEqual([]);
    expect(example.people).toHaveLength(
      master.people.length + evidence.new_people.length
    );
    expect(example.warnings).toEqual([]);
    for (const old of master.people) {
      const current = byId.get(old.id)!;
      expect({ ...current, extra: old.extra }, old.id).toEqual(old);
      expect(Object.keys(current.extra).sort()).toEqual([
        "spouse_details",
        "spouse_ids",
      ]);
    }
    expect(byId.has("joan-of-woodstock")).toBe(false);
  });

  it("adds only the two sourced spouses and exactly three explicit marriage pairs", () => {
    const links = getMarriageLinks(example.people);
    expect(links.warnings).toEqual([]);
    expect(links.links).toHaveLength(3);
    for (const marriage of evidence.marriages) {
      const edge = links.links.find(
        link =>
          new Set([link.from, link.to]).has(marriage.a) &&
          new Set([link.from, link.to]).has(marriage.b)
      );
      expect(edge).toBeDefined();
      expect(edge!.kind).toBe("marriage");
      expect(edge!.status).toBe(
        marriage.status === "annulled" ? "annulled" : "recorded"
      );
      expect(edge!.notes).toContain(marriage.notes);
      for (const source of edge!.sources) {
        expect(
          evidence.evidence.some(
            (item: { url: string; support: string }) =>
              item.url === source && item.support.trim()
          )
        ).toBe(true);
      }
    }
    for (const added of evidence.new_people) {
      expect(byId.get(added.id)!.parentIds).toEqual([]);
      expect(byId.get(added.id)!.childrenStatus).toBe("unknown");
    }
  });

  it("connects Joan and Richard through the actual parent link and keeps previous partners in context", () => {
    const connection = findRelationshipConnection(
      example.people,
      "joan-of-kent",
      "richard-ii"
    );
    expect(connection.found).toBe(true);
    expect(connection.personIds).toEqual(["joan-of-kent", "richard-ii"]);
    expect(connection.steps).toHaveLength(1);
    expect(connection.steps[0]).toMatchObject({
      kind: "parent",
      direction: "down",
    });
    const chart = buildRelationshipMap(
      example.people,
      "joan-of-kent",
      "richard-ii",
      { scope: "context", generations: 2 }
    );
    const ids = chart.nodes.map(node => node.person.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "edward-black-prince",
        "thomas-holland-earl-of-kent",
        "william-montagu-earl-of-salisbury",
        "edmund-of-woodstock",
      ])
    );
    expect(chart.edges.filter(edge => edge.kind === "marriage")).toHaveLength(
      3
    );
    expect(chart.edges.find(edge => edge.status === "annulled")!.label).toMatch(
      /annul/i
    );
    expect(byId.get("richard-ii")!.parentIds).toEqual([
      "edward-black-prince",
      "joan-of-kent",
    ]);
  });

  it("connects a previous spouse to Richard without pretending that spouse is his father", () => {
    const connection = findRelationshipConnection(
      example.people,
      "thomas-holland-earl-of-kent",
      "richard-ii"
    );
    expect(connection.personIds).toEqual([
      "thomas-holland-earl-of-kent",
      "joan-of-kent",
      "richard-ii",
    ]);
    expect(connection.steps.map(step => step.kind)).toEqual([
      "marriage",
      "parent",
    ]);
    expect(byId.get("richard-ii")!.parentIds).not.toContain(
      "thomas-holland-earl-of-kent"
    );
  });

  it("round-trips structured marriage metadata without changing the generic CSV parser", () => {
    const exported = exportFamilyCSV(example.people);
    const again = importFamilyCSV(
      exported,
      suggestMapping(parseCSV(exported).headers)
    );
    expect(again.warnings).toEqual([]);
    expect(again.people).toEqual(example.people);
    expect(getMarriageLinks(again.people)).toEqual(
      getMarriageLinks(example.people)
    );
    const joan = JSON.parse(byId.get("joan-of-kent")!.extra.spouse_details);
    expect(joan["william-montagu-earl-of-salisbury"]).toMatchObject({
      start: "1340–1341",
      end: "1349",
      status: "annulled",
    });
  });

  it("delivers identical example data and one Excel BOM", () => {
    expect(
      read("client/public/data/william-family-marriage-example.csv")
    ).toEqual(exampleBytes);
    const excel = read(
      "client/public/data/william-family-marriage-example-excel.csv"
    );
    expect([...excel.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(excel.subarray(3)).toEqual(exampleBytes);
    expect(load(excel).people).toEqual(example.people);
  });

  it("rebuilds the example deterministically without modifying the master", () => {
    execFileSync("python3", ["scripts/build-marriage-example.py"], {
      cwd: new URL("..", import.meta.url),
      stdio: "pipe",
    });
    expect(read("data/william-family-marriage-example.csv")).toEqual(
      exampleBytes
    );
    expect(read("data/seed-v3-75.csv")).toEqual(masterBytes);
    expect(read("data/william-family.csv")).toEqual(liveMasterBytes);
  });

  it("renders a separate traditional map with two selectors and navigational controls", () => {
    const html = renderToStaticMarkup(
      createElement(RelationshipMap, {
        people: example.people,
        filename: "william-family-marriage-example.csv",
        initialPersonId: "joan-of-kent",
        onBack: () => {},
        onExplore: () => {},
        onLoadExample: () => {},
        exampleLoading: false,
      })
    );
    expect(html).toContain("Joan of Kent");
    expect(html).toContain("Richard II");
    expect(html).toContain("William Montagu");
    expect(html).toMatch(/annul/i);
    expect(html).toMatch(/Back to explorer/i);
    expect(html).toMatch(/Create map/i);
    expect(html).toMatch(/Zoom/i);
    expect(html).toContain('aria-label="Full screen"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('role="dialog"');
    expect(html).toMatch(/Earlier generation/);
    expect(html).toMatch(/Later generation/);
    expect(html).toMatch(/shared parenthood|shared child/i);
  });
});
