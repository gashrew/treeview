import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { importFamilyCSV } from "../client/src/lib/family/data";
import { PersonDetails } from "../client/src/components/family/PersonDetails";

const mapping = { id: "id", name: "name", parents: ["parent_ids"] };
describe("family viewer integration regressions", () => {
  it.each(["a|b", "a;b"])(
    "blocks reserved ID %s before replacing a dataset",
    id => {
      expect(() =>
        importFamilyCSV(
          `id,name,parent_ids\n${id},Parent,\nc,Child,Parent\n`,
          mapping
        )
      ).toThrow(/reserved parent separator/i);
    }
  );
  it("shows non-URL source citations rather than silently hiding them", () => {
    const data = importFamilyCSV(
      "id,name,parent_ids,sources\np,Person,,Archive volume 3 page 12\n",
      mapping
    );
    const html = renderToStaticMarkup(
      createElement(PersonDetails, {
        person: data.people[0],
        parents: [],
        children: [],
        siblings: [],
        onStart: () => {},
        onInspect: () => {},
      })
    );
    expect(html).toContain("Archive volume 3 page 12");
    expect(html).toContain("Sources");
  });
  it("renders unsafe or malformed sources as text, never active links", () => {
    const data = importFamilyCSV(
      "id,name,parent_ids,sources\np,Person,,javascript:alert(1)|https://|https://example.com\n",
      mapping
    );
    const html = renderToStaticMarkup(
      createElement(PersonDetails, {
        person: data.people[0],
        parents: [],
        children: [],
        siblings: [],
        onStart: () => {},
        onInspect: () => {},
      })
    );
    expect(html).toContain("javascript:alert(1)");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.com"');
  });
});
