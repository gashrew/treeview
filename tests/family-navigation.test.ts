import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PersonBar } from "../client/src/components/family/PersonBar";
import { importFamilyCSV } from "../client/src/lib/family/data";
import {
  fittedColumnCount,
  reportPath,
  reportPersonId,
} from "../client/src/lib/family/navigation";

const person = importFamilyCSV(
  "id,name,parent_ids,type,uncertainty\np,Person,,monarch,Disputed parentage\n",
  { id: "id", name: "name", parents: ["parent_ids"] }
).people[0];

describe("independent person-row actions", () => {
  it("has three sibling buttons rather than nested action buttons", () => {
    const html = renderToStaticMarkup(
      createElement(PersonBar, {
        person,
        count: 3,
        selected: true,
        colour: "#d5a525",
        onClick: () => {},
        onInfo: () => {},
        onReport: () => {},
      })
    );
    expect(html.match(/<button/g) || []).toHaveLength(3);
    expect(html).toContain('aria-label="Information about Person"');
    expect(html).toContain('aria-label="Descendant report for Person"');
    expect(html).toContain(
      'aria-label="Explore children of Person; 3 recorded"'
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("selected disputed");
    expect(html).toContain("--category-colour:#d5a525");
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>)[\s\S])*<button/);
  });
  it("shows record names safely without interpreting CSV text as HTML", () => {
    const html = renderToStaticMarkup(
      createElement(PersonBar, {
        person: { ...person, name: '<img src=x onerror="alert(1)">' },
        count: 0,
        selected: false,
        onClick: () => {},
        onInfo: () => {},
        onReport: () => {},
      })
    );
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img src=x");
  });
});

describe("report routing", () => {
  it.each([
    "william-i",
    "a/b",
    "a%2Fb",
    "100%",
    "a?b#c",
    "A B",
    "François",
    "漢字",
    "a\\b",
    "a&b",
    ".",
    "..",
    "%2e",
    "%2E%2e",
    "a/../b",
  ])("encodes and decodes ID %s exactly once", id => {
    const path = reportPath(id);
    expect(path).toMatch(/^\/report\/[^/]+$/);
    expect(reportPersonId(path)).toBe(id);
    const normalized = new URL(path, "https://family.invalid").pathname;
    expect(normalized).toBe(path);
    expect(reportPersonId(normalized)).toBe(id);
  });
  it.each(["/", "/report/", "/report/a/b", "/report/p-%GG", "/another/a"])(
    "rejects invalid report location %s",
    location => {
      expect(reportPersonId(location)).toBeUndefined();
    }
  );
});

describe("compact auto-fit", () => {
  it.each([
    [300, 1],
    [450, 2],
    [650, 3],
    [850, 4],
    [1100, 5],
    [1450, 6],
  ])("fits width %i to %i columns", (width, count) => {
    expect(fittedColumnCount(width)).toBe(count);
  });
  it("has safe fallback for unmeasured or invalid widths", () => {
    expect(fittedColumnCount(0)).toBe(4);
    expect(fittedColumnCount(NaN)).toBe(4);
    expect(fittedColumnCount(120)).toBe(1);
  });
  it("keeps canvas padding consistent with auto-fit across all breakpoints", () => {
    const css = readFileSync(
      new URL("../client/src/index.css", import.meta.url),
      "utf8"
    );
    const blocks = [...css.matchAll(/\.tree-canvas\s*\{([^}]+)\}/g)];
    for (const [, body] of blocks) {
      const padding = /\bpadding:\s*([^;]+);/.exec(body);
      if (padding) expect(padding[1]).toBe("16px");
    }
    expect(fittedColumnCount(412)).toBe(2);
    expect(fittedColumnCount(612)).toBe(3);
    expect(fittedColumnCount(812)).toBe(4);
  });
  it("bounds generation headings so connector offsets do not depend on name length", () => {
    const css = readFileSync(
      new URL("../client/src/index.css", import.meta.url),
      "utf8"
    );
    const heading = /\.generation-heading\s*\{([^}]+)\}/.exec(css)?.[1];
    expect(heading).toMatch(/\bheight:\s*48px;/);
    expect(heading).toMatch(/\bmax-height:\s*48px;/);
    expect(/\.generation-heading h3\s*\{([^}]+)\}/.exec(css)?.[1]).toContain(
      "white-space: nowrap"
    );
  });
});
