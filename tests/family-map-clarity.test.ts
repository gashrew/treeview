import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import { getMarriageLinks } from "../client/src/lib/family/relationships";
import {
  RelationshipMap,
  RelationshipPersonDetails,
} from "../client/src/components/family/RelationshipMap";

const csv = readFileSync(
  new URL("../data/seed-v3-75.csv", import.meta.url),
  "utf8"
);
const people = importFamilyCSV(
  csv,
  suggestMapping(parseCSV(csv).headers)
).people;
const byId = new Map(people.map(person => [person.id, person]));
const links = getMarriageLinks(people).links;
const details = (id: string) =>
  renderToStaticMarkup(
    createElement(RelationshipPersonDetails, {
      person: byId.get(id),
      byId,
      links,
      panelId: "inspected-test",
      onInspect: () => {},
      onUse: () => {},
      onExplore: () => {},
      onClose: () => {},
    })
  );

describe("unambiguous map relationships and missing-spouse explanation", () => {
  it("names William → Adela → Stephen as two distinct parent relationships inside the chart workspace", () => {
    const ordered = [
      byId.get("william-i")!,
      byId.get("stephen")!,
      byId.get("adela-of-normandy")!,
    ];
    const html = renderToStaticMarkup(
      createElement(RelationshipMap, {
        people: ordered,
        filename: "three-records.csv",
        initialPersonId: "william-i",
        onBack: () => {},
        onExplore: () => {},
        onLoadExample: () => {},
        exampleLoading: false,
      })
    );
    expect(html).toContain('aria-label="Named connecting relationships"');
    expect(html).toContain(
      'aria-label="Highlight relationship: William I is a recorded parent of Adela of Normandy"'
    );
    expect(html).toContain(
      'aria-label="Highlight relationship: Adela of Normandy is a recorded parent of Stephen"'
    );
    expect(
      html.indexOf('aria-label="Named connecting relationships"')
    ).toBeGreaterThan(html.indexOf('class="rm-chart-workspace"'));
    expect(html).toContain("Crossing lines are not joins.");
    expect(html).toContain('aria-label="Full screen"');
  });

  it("renders shared straight family segments without repeated parent qualification labels", () => {
    const html = renderToStaticMarkup(
      createElement(RelationshipMap, {
        people,
        filename: "william-family.csv",
        initialPersonId: "william-i",
        onBack: () => {},
        onExplore: () => {},
        onLoadExample: () => {},
        exampleLoading: false,
      })
    );
    expect(html).toContain('data-connector-part="sibling-rail"');
    expect(html).toContain('data-connector-part="child-drop"');
    expect(html).toContain("Fit overview");
    expect(html).not.toContain("? Record qualification");
    expect(html).not.toContain('class="rm-details"');
    expect(html).toContain("No records are removed by zooming.");
  });

  it("shows Stephen as Adela's recorded child and retains her actual mother/spouse notes", () => {
    const before = JSON.stringify(people);
    const html = details("adela-of-normandy");
    expect(html).toContain("Recorded children");
    expect(html).toContain("Adela of Normandy is a recorded parent of");
    expect(html).toContain("<strong>Stephen</strong>");
    expect(html).toContain("became mother of King Stephen");
    expect(html).toContain("spouse: Stephen, Count of Blois");
    expect(html).toContain("No linked spouse record in this CSV");
    expect(html).toContain("Read the supplied family notes");
    expect(html).not.toContain('class="rm-marriage rm-marriage-recorded"');
    expect(JSON.stringify(people)).toBe(before);
    expect(links).toEqual([]);
  });

  it("shows only Adela as Stephen's currently linked parent, not the Count of Blois as a fabricated node", () => {
    const html = details("stephen");
    expect(html).toContain("Recorded parents");
    expect(html).toContain("Adela of Normandy");
    expect(html).not.toContain("Stephen, Count of Blois");
    expect(byId.get("stephen")!.parentIds).toEqual(["adela-of-normandy"]);
    expect(byId.has("stephen-count-of-blois")).toBe(false);
  });
});
