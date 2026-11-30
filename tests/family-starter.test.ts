import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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
import { DescendantReport } from "../client/src/components/family/DescendantReport";

// Keep extension-v1's exact regression contract independent of later batches.
const csv = readFileSync(
  new URL("../data/seed-v2-41.csv", import.meta.url),
  "utf8"
);
const seed = readFileSync(
  new URL("../data/seed-v1.csv", import.meta.url),
  "utf8"
);
const manifest = JSON.parse(
  readFileSync(new URL("../data/extension-v1.json", import.meta.url), "utf8")
);
const load = (text: string) =>
  importFamilyCSV(text, suggestMapping(parseCSV(text).headers));
const dataset = load(csv);
const original = load(seed);
const index = createFamilyIndex(dataset.people);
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

describe("extension-v1 immutable 41-person starter", () => {
  it("imports exactly the preserved and v1-added people without warnings", () => {
    expect(original.people).toHaveLength(25);
    expect(dataset.people).toHaveLength(41);
    expect(dataset.people).toHaveLength(
      original.people.length + manifest.records.length
    );
    expect(dataset.warnings).toEqual([]);
    expect(
      createHash("sha256")
        .update(
          readFileSync(new URL("../data/seed-v2-41.csv", import.meta.url))
        )
        .digest("hex")
    ).toBe("e58f9e639deec04d0a2b38d2e94955cc4b5d4069e45d2b9b56a14357325bdb6c");
  });
  it("preserves every original record, with only additive notes and derived children status", () => {
    for (const old of original.people) {
      const current = index.byId.get(old.id)!;
      const { notes: oldNotes, childrenStatus: oldStatus, ...oldFields } = old;
      const {
        notes: newNotes,
        childrenStatus: newStatus,
        ...newFields
      } = current;
      expect(newFields).toEqual(oldFields);
      expect(newNotes.startsWith(oldNotes)).toBe(true);
      expect(newStatus).toBe(
        index.childrenOf(old.id).length ? "recorded" : oldStatus
      );
    }
    expect(index.byId.get("agatha-of-normandy")?.uncertainty).toContain(
      "Disputed identity/parentage"
    );
  });
  it("supports the actual parent-child drilldown through Henry VI and preserves it when scrolling", () => {
    let state = explorerReducer(initialExplorerState, {
      type: "start",
      id: mainPath[0],
    });
    mainPath.slice(1).forEach((id, position) => {
      expect(
        index.childrenOf(mainPath[position]).some(child => child.id === id)
      ).toBe(true);
      state = explorerReducer(state, {
        type: "select",
        id,
        depth: position + 1,
      });
    });
    expect(state.path).toEqual(mainPath);
    expect(state.windowStart).toBe(mainPath.length + 1 - state.windowSize);
    const earlier = explorerReducer(state, { type: "back" });
    expect(earlier.path).toEqual(mainPath);
    expect(explorerReducer(earlier, { type: "forward" }).path).toEqual(
      mainPath
    );
  });
  it("offers the Richard II and Lancastrian fork without mistaking succession for parentage", () => {
    expect(index.childrenOf("edward-iii").map(person => person.id)).toEqual(
      expect.arrayContaining([
        "edward-black-prince",
        "lionel-of-antwerp",
        "john-of-gaunt",
      ])
    );
    expect(index.parentsOf("richard-ii").map(person => person.id)).toEqual([
      "edward-black-prince",
    ]);
    expect(index.parentsOf("henry-iv").map(person => person.id)).toEqual([
      "john-of-gaunt",
    ]);
    expect(
      index.siblingsOf("edward-black-prince").map(person => person.id)
    ).toContain("john-of-gaunt");
    expect(
      index.byId.get("eleanor-of-england-countess-of-leicester")?.id
    ).not.toBe(index.byId.get("eleanor-of-england")?.id);
  });
  it("lists each added descendant once at the correct generation", () => {
    const report = collectDescendants(dataset.people, "william-i");
    const before = collectDescendants(original.people, "william-i");
    expect(report.totalCount).toBe(before.totalCount + manifest.records.length);
    expect(new Set(report.descendants.map(entry => entry.person.id)).size).toBe(
      report.totalCount
    );
    expect(
      report.descendants.find(entry => entry.person.id === "henry-vi")
        ?.generation
    ).toBe(mainPath.length - 1);
    expect(report.generationCount).toBe(mainPath.length - 1);
  });
  it("keeps source evidence, mother notes and unknown coverage on the added records", () => {
    for (const expected of manifest.records) {
      const person = index.byId.get(expected.id)!;
      const record = JSON.parse(
        readFileSync(
          new URL(
            `../data/research/extension-v1/${expected.id}.json`,
            import.meta.url
          ),
          "utf8"
        )
      );
      expect(record.verified).toBe(true);
      expect(person.parentIds).toEqual([expected.parent_id]);
      expect(person.sources.length).toBeGreaterThan(0);
      expect(person.sources).toEqual(record.sources);
      expect(
        record.evidence.map((source: { url: string }) => source.url)
      ).toEqual(expect.arrayContaining(person.sources));
      expect(person.notes).toContain(record.mother_name);
      expect(person.notes).toContain("selective");
      expect(person.childrenStatus).toBe(
        index.childrenOf(person.id).length ? "recorded" : "unknown"
      );
    }
  });
  it("preserves the enlarged dataset through canonical export/re-import", () => {
    expect(load(exportFamilyCSV(dataset.people)).people).toEqual(
      dataset.people
    );
  });
  it("renders new deep report entries with their source notes", () => {
    const html = renderToStaticMarkup(
      createElement(DescendantReport, {
        people: dataset.people,
        personId: "william-i",
        filename: "william-family.csv",
        onBack: () => {},
        onExplore: () => {},
      })
    );
    expect(html).toContain(index.byId.get("henry-vi")!.name);
    expect(html).toContain("Generation 12");
    expect(html).toContain("not a complete or proven");
    expect(html).toContain("29 November 2026");
    expect(html).toContain("Catherine");
  });
});

describe("current master starter delivery", () => {
  it("imports without warnings and serves byte-identical canonical CSV", () => {
    const canonical = readFileSync(
      new URL("../data/william-family.csv", import.meta.url)
    );
    expect(
      readFileSync(
        new URL("../client/public/data/william-family.csv", import.meta.url)
      )
    ).toEqual(canonical);
    expect(load(canonical.toString("utf8")).warnings).toEqual([]);
  });

  it("keeps the complete William I to Henry VI drilldown and scroll window", () => {
    const current = load(
      readFileSync(
        new URL("../data/william-family.csv", import.meta.url),
        "utf8"
      )
    );
    const currentIndex = createFamilyIndex(current.people);
    let state = explorerReducer(initialExplorerState, {
      type: "start",
      id: mainPath[0],
    });
    mainPath.slice(1).forEach((id, position) => {
      expect(
        currentIndex.childrenOf(mainPath[position]).map(child => child.id)
      ).toContain(id);
      state = explorerReducer(state, {
        type: "select",
        id,
        depth: position + 1,
      });
    });
    expect(state.path).toEqual(mainPath);
    expect(state.focusedId).toBe("henry-vi");
    expect(state.windowStart).toBe(mainPath.length + 1 - state.windowSize);
    expect(explorerReducer(state, { type: "back" }).path).toEqual(mainPath);
    expect(
      explorerReducer(explorerReducer(state, { type: "back" }), {
        type: "forward",
      })
    ).toEqual(state);
    const report = collectDescendants(current.people, "william-i");
    expect(
      report.descendants.find(entry => entry.person.id === "henry-vi")
        ?.generation
    ).toBe(mainPath.length - 1);
    expect(report.generationCount).toBe(mainPath.length - 1);
  });
});
