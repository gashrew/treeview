import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Person } from "../client/src/lib/family/data";
import { collectDescendants } from "../client/src/lib/family/descendants";
import { DescendantReport } from "../client/src/components/family/DescendantReport";

/** Synthetic people are confined to unit-test fixtures. */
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
    aliases: [],
    notes: "",
    sources: [],
    type: "",
    uncertainty: "",
    childrenStatus: "unknown",
    extra: {},
    ...fields,
  };
}

function markup(people: Person[], personId = "root", filename = "family.csv") {
  return renderToStaticMarkup(
    createElement(DescendantReport, {
      people,
      personId,
      filename,
      onBack: () => {},
      onExplore: () => {},
    })
  );
}

describe("recorded descendant traversal", () => {
  it("counts pedigree collapse once, with shortest depth and all parent references", () => {
    const shared = person("shared", ["deep", "root", "left"]);
    const grandchild = person("grandchild", ["shared", "right"]);
    // Longer paths and their children intentionally precede the direct root link.
    const people = [
      person("root"),
      person("left", ["root"]),
      person("deep", ["left"]),
      person("right", ["root"]),
      shared,
      grandchild,
      person("last", ["grandchild", "deep"]),
    ];
    const before = JSON.stringify(people);
    const result = collectDescendants(people, "root");
    expect(result.totalCount).toBe(6);
    expect(result.generationCount).toBe(3);
    expect(result.generations.map(group => group.entries.length)).toEqual([
      3, 2, 1,
    ]);
    expect(
      result.descendants.find(entry => entry.person.id === "shared")?.generation
    ).toBe(1);
    expect(
      result.descendants.find(entry => entry.person.id === "grandchild")
        ?.generation
    ).toBe(2);
    expect(
      result.descendants.find(entry => entry.person.id === "last")?.generation
    ).toBe(3);
    expect(
      result.descendants.filter(entry => entry.person.id === "shared")
    ).toHaveLength(1);
    expect(
      result.descendants.find(entry => entry.person.id === "shared")?.person
    ).toBe(shared);
    expect(shared.parentIds).toEqual(["deep", "root", "left"]);
    expect(JSON.stringify(people)).toBe(before);
    const html = markup(people);
    expect(html).toContain("deep <span");
    expect(html).toContain("(deep)");
    expect(html).toContain("(left)");
    expect(html).toContain("(root)");
  });

  it("does not add ancestors, siblings, spouses, or unrelated people", () => {
    const people = [
      person("ancestor"),
      person("root", ["ancestor"], { extra: { spouse: "spouse" } }),
      person("sibling", ["ancestor"]),
      person("spouse", [], { type: "spouse" }),
      person("child", ["root", "spouse"]),
      person("grandchild", ["child"]),
      person("unrelated"),
    ];
    const result = collectDescendants(people, "root");
    expect(result.descendants.map(entry => entry.person.id)).toEqual([
      "child",
      "grandchild",
    ]);
    expect(result.rootChildCount).toBe(1);
    expect(result.descendants[0].person.parentIds).toEqual(["root", "spouse"]);
  });

  it("keeps unknown parent IDs as visible references without inventing records", () => {
    const child = person("child", ["root", "missing-parent"]);
    const people = [
      person("root"),
      child,
      person("orphan", ["missing-parent"]),
    ];
    const result = collectDescendants(people, "root");
    expect(result.totalCount).toBe(1);
    expect(result.byId.has("missing-parent")).toBe(false);
    expect(child.parentIds).toEqual(["root", "missing-parent"]);
    expect(markup(people)).toContain("missing-parent");
    expect(markup(people)).toContain("(record not included)");
  });

  it("returns an empty report for a missing root, even if records reference that ID", () => {
    const result = collectDescendants([person("child", ["absent"])], "absent");
    expect(result.root).toBeUndefined();
    expect(result.totalCount).toBe(0);
    expect(result.generationCount).toBe(0);
    expect(result.rootChildCount).toBe(0);
    expect(result.generations).toEqual([]);
  });

  it("returns zero children and zero generations for a leaf", () => {
    const root = person("root", [], { childrenStatus: "none" });
    const result = collectDescendants([root], "root");
    expect(result.root).toBe(root);
    expect(result.descendants).toEqual([]);
    expect(result.rootChildCount).toBe(0);
    expect(result.totalCount).toBe(0);
    expect(result.generationCount).toBe(0);
  });

  it("stops cycles defensively and never includes the root itself", () => {
    const people = [
      person("root", ["second", "root"]),
      person("first", ["root", "root"]),
      person("second", ["first"]),
      person("self", ["second", "self"]),
    ];
    const result = collectDescendants(people, "root");
    expect(
      result.descendants.map(entry => [entry.person.id, entry.generation])
    ).toEqual([
      ["first", 1],
      ["second", 2],
      ["self", 3],
    ]);
    expect(result.totalCount).toBe(3);
    expect(result.rootChildCount).toBe(1);
    expect(result.descendants.at(-1)?.childCount).toBe(0);
  });

  it("handles 12,000 generations iteratively without a stack limit", () => {
    const people = [person("root")];
    for (let generation = 1; generation <= 12000; generation += 1) {
      people.push(
        person(`p-${generation}`, [
          generation === 1 ? "root" : `p-${generation - 1}`,
        ])
      );
    }
    const result = collectDescendants(people, "root");
    expect(result.totalCount).toBe(12000);
    expect(result.generationCount).toBe(12000);
    expect(result.descendants.at(-1)?.generation).toBe(12000);
    expect(result.descendants.at(-1)?.person.id).toBe("p-12000");
    expect(result.descendants.at(-1)?.childCount).toBe(0);
  });

  it("indexes a wide generation and duplicate parent references once", () => {
    const people = [person("root")];
    for (let index = 0; index < 12000; index += 1) {
      people.push(person(`child-${index}`, ["root", "root"]));
    }
    const result = collectDescendants(people, "root");
    expect(result.totalCount).toBe(12000);
    expect(result.rootChildCount).toBe(12000);
    expect(result.generationCount).toBe(1);
  });
});

describe("descendant report rendering", () => {
  it("defaults to ALL generations and reports unique totals and source provenance", () => {
    const people = [
      person("root", [], {
        name: "Selected Root",
        birth: "1000",
        death: "1080",
      }),
    ];
    for (let generation = 1; generation <= 7; generation += 1) {
      people.push(
        person(`descendant-${generation}`, [
          generation === 1 ? "root" : `descendant-${generation - 1}`,
        ])
      );
    }
    const html = markup(people, "root", "historical-family.csv");
    expect(html).toContain('value="all" selected=""');
    expect(html).toContain("Generation 7");
    expect(html).toContain("descendant-7");
    expect(html).toContain("unique descendants included");
    expect(html).toContain("included generations");
    expect(html).toContain("Scope: All recorded descendants");
    expect(html).toContain("historical-family.csv");
    expect(html).toContain("Report date:");
    expect(html).toContain("Selected Root");
    expect(html).toContain("b. 1000 · d. 1080");
    expect(html).toContain("Print / Save as PDF");
    expect(html).toContain("Back to explorer");
    expect(html).toContain(
      'aria-label="Explore from descendant-7 (descendant-7)"'
    );
    expect(html).toContain(
      "Disputed and uncertain parent links are kept as recorded in the CSV"
    );
  });

  it("preserves notes, aliases, uncertainty, extras and complete safe/text source citations in SSR", () => {
    const child = person("child", ["root"], {
      aliases: ["Known name", "Alias; with separator"],
      notes: "First line\nSecond line <script>not executable</script>",
      uncertainty: "Parentage disputed by the archive.",
      sources: [
        "Archive volume 3, page 12",
        "https://example.com/record?q=one;two",
        "http://example.org/history",
        "javascript:alert(1)",
        "data:text/html,<b>unsafe</b>",
        "https://",
        "/local-citation",
      ],
      type: "disputed",
      extra: { "Archive shelf": "A-21\nFolder 4", "Empty cell": "" },
    });
    const html = markup([
      person("root", [], { notes: "Root provenance note" }),
      child,
    ]);
    expect(html).toContain("Root provenance note");
    expect(html).toContain(
      "First line\nSecond line &lt;script&gt;not executable&lt;/script&gt;"
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("Known name");
    expect(html).toContain("Alias; with separator");
    expect(html).toContain("Parentage disputed by the archive.");
    expect(html).toContain("Archive shelf");
    expect(html).toContain("A-21\nFolder 4");
    expect(html).toContain("Empty cell");
    expect(html).toContain("Archive volume 3, page 12");
    expect(html).toContain('href="https://example.com/record?q=one;two"');
    expect(html).toContain('href="http://example.org/history"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("javascript:alert(1)");
    expect(html).toContain("data:text/html,&lt;b&gt;unsafe&lt;/b&gt;");
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain('href="https://"');
    expect(html).not.toContain('href="/local-citation"');
    expect(html).toContain('aria-expanded="false"');
    expect(child.notes).toBe(
      "First line\nSecond line <script>not executable</script>"
    );
  });

  it("distinguishes a source claim of no children from missing child information", () => {
    const none = markup([person("root", [], { childrenStatus: "none" })]);
    const unknown = markup([person("root")]);
    const recorded = markup([
      person("root", [], { childrenStatus: "recorded" }),
    ]);
    expect(none).toContain(
      "The source reports that this person had no children (children_status=none)"
    );
    expect(none).toContain("not independent proof");
    expect(unknown).toContain("Children status is unknown");
    expect(unknown).toContain("missing information, not evidence");
    expect(recorded).toContain(
      "source marks children as recorded, but no child records link"
    );
  });

  it("renders dataset-aware recovery messages for a missing root", () => {
    const loaded = markup([person("other")], "absent");
    const empty = markup([], "absent");
    expect(loaded).toContain("This person is not in the loaded dataset");
    expect(loaded).toContain("absent");
    expect(loaded).toContain("Back to explorer");
    expect(loaded).not.toContain("Print / Save as PDF");
    expect(empty).toContain("No family records loaded");
    expect(empty).toContain("load a family CSV");
  });

  it("does not invoke navigation callbacks while producing the report", () => {
    let backCount = 0;
    let exploreCount = 0;
    renderToStaticMarkup(
      createElement(DescendantReport, {
        people: [person("root"), person("child", ["root"])],
        personId: "root",
        filename: "family.csv",
        onBack: () => {
          backCount += 1;
        },
        onExplore: () => {
          exploreCount += 1;
        },
      })
    );
    expect(backCount).toBe(0);
    expect(exploreCount).toBe(0);
  });

  it("keeps collapsed details in the markup and explicitly reveals them for print", () => {
    const html = markup([
      person("root"),
      person("child", ["root"], { notes: "Print this note" }),
    ]);
    expect(html).toContain("Print this note");
    expect(html).toContain('class="dr-record-content"');
    const css = readFileSync(
      new URL(
        "../client/src/components/family/descendant-report.css",
        import.meta.url
      ),
      "utf8"
    );
    expect(css).toMatch(
      /@media screen\s*\{[\s\S]*?dr-record-content:not\(\.dr-is-open\)[\s\S]*?display: none/
    );
    const printCss = css.slice(css.indexOf("@media print"));
    expect(printCss).toMatch(
      /\.dr-record-content\s*\{[\s\S]*?display: block !important/
    );
    expect(printCss).toMatch(
      /\.dr-no-print\s*\{[\s\S]*?display: none !important/
    );
  });
});
