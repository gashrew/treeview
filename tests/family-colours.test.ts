import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Person } from "../client/src/lib/family/data";
import { importFamilyCSV } from "../client/src/lib/family/data";
import {
  categoryColours,
  categoryValue,
  colourFields,
  NEUTRAL_COLOUR,
} from "../client/src/lib/family/colours";
import { ColourControls } from "../client/src/components/family/ColourControls";

function person(overrides: Partial<Person> = {}): Person {
  return {
    id: "p",
    name: "Person",
    parentIds: [],
    birth: "",
    death: "",
    aliases: [],
    notes: "",
    sources: [],
    type: "",
    uncertainty: "",
    childrenStatus: "unknown",
    extra: {},
    ...overrides,
  };
}

function markup(
  people: Person[],
  field: string,
  colours = categoryColours(people, field, {})
) {
  return renderToStaticMarkup(
    createElement(ColourControls, {
      people,
      field,
      colours,
      onFieldChange: () => {},
      onColourChange: () => {},
    })
  );
}

describe("family category colour fields", () => {
  it("offers populated type and every populated extra header, not other built-ins", () => {
    const people = [
      person({
        birth: "1066",
        death: "1087",
        parentIds: ["parent"],
        notes: "A note",
        sources: ["A source"],
        aliases: ["Alias"],
        uncertainty: "Disputed",
        extra: {
          Empty: " \n ",
          "House / branch?!": " A ",
          notes: "Independent extra",
        },
      }),
      person({ type: "monarch", extra: { Region: "North", Empty: "" } }),
    ];
    expect(colourFields(people)).toEqual([
      { key: "type", label: "Type" },
      { key: "extra:House / branch?!", label: "House / branch?!" },
      { key: "extra:Region", label: "Region" },
      { key: "extra:notes", label: "notes" },
    ]);
    expect(colourFields([...people].reverse())).toEqual(colourFields(people));
  });

  it("does not invent fields for an empty or uncategorised dataset", () => {
    expect(colourFields([])).toEqual([]);
    expect(
      colourFields([person({ type: " \t ", extra: { Empty: " " } })])
    ).toEqual([]);
  });

  it("retains unknown CSV punctuation and reads its exact header", () => {
    const data = importFamilyCSV(
      'id,name,parent_ids,"House / branch?! [v2]",type,notes\np,Person,," North / A ",,"note"\n',
      { id: "id", name: "name", parents: ["parent_ids"] }
    );
    expect(colourFields(data.people)).toEqual([
      { key: "extra:House / branch?! [v2]", label: "House / branch?! [v2]" },
    ]);
    expect(categoryValue(data.people[0], "extra:House / branch?! [v2]")).toBe(
      "North / A"
    );
  });

  it("trims values without lowercasing or splitting their meaning", () => {
    const record = person({
      type: " Monarch ",
      extra: { "extra:Group": " A | B / C " },
    });
    expect(categoryValue(record, "type")).toBe("Monarch");
    expect(categoryValue(record, "extra:extra:Group")).toBe("A | B / C");
    expect(categoryValue(record, "extra:group")).toBe("");
    expect(categoryValue(record, "name")).toBe("");
    expect(categoryValue(record, "")).toBe("");
  });

  it("does not read prototype members but supports actual reserved extra keys", () => {
    expect(categoryValue(person(), "extra:constructor")).toBe("");
    const record = person({
      extra: JSON.parse('{"__proto__":" House ","constructor":" Actual "}'),
    });
    expect(categoryValue(record, "extra:__proto__")).toBe("House");
    expect(categoryValue(record, "extra:constructor")).toBe("Actual");
  });
});

describe("family category colour assignment", () => {
  it("returns no map when colour categorisation is off or the field is unsupported", () => {
    expect([...categoryColours([person({ type: "monarch" })], "", {})]).toEqual(
      []
    );
    expect([...categoryColours([person()], "name", {})]).toEqual([]);
    expect([...categoryColours([], "type", {})]).toEqual([]);
  });

  it("uses a fixed neutral colour for every missing value", () => {
    expect(NEUTRAL_COLOUR).toBe("#94a3b8");
    expect([
      ...categoryColours([person({ type: " \n " })], "type", { "": "#ff0000" }),
    ]).toEqual([["", NEUTRAL_COLOUR]]);
    expect(categoryColours([person()], "extra:Missing", {}).get("")).toBe(
      NEUTRAL_COLOUR
    );
  });

  it("assigns sorted colours independently of row order and duplicate rows", () => {
    const people = ["Zulu", "Alpha", "Beta", "Alpha", ""].map(type =>
      person({ type })
    );
    const original = categoryColours(people, "type", {});
    expect([...original.keys()]).toEqual(["Alpha", "Beta", "Zulu", ""]);
    expect(categoryColours([...people].reverse(), "type", {})).toEqual(
      original
    );
    expect(
      categoryColours([people[2], people[4], people[0], people[1]], "type", {})
    ).toEqual(original);
    expect(
      new Set([
        original.get("Alpha"),
        original.get("Beta"),
        original.get("Zulu"),
      ]).size
    ).toBe(3);
  });

  it("preserves case-sensitive actual categories but gives monarch types gold", () => {
    const colours = categoryColours(
      [" monarch ", "Monarch", "MONARCH", "Relative"].map(type =>
        person({ type })
      ),
      "type",
      {}
    );
    expect(colours.size).toBe(4);
    for (const category of ["monarch", "Monarch", "MONARCH"])
      expect(colours.get(category)).toBe("#d5a525");
    expect(colours.get("Relative")).not.toBe("#d5a525");
    expect(
      categoryColours(
        [person({ extra: { House: "monarch" } })],
        "extra:House",
        {}
      ).get("monarch")
    ).not.toBe("#d5a525");
  });

  it("applies valid per-category hex overrides, including a monarch override", () => {
    const people = [person({ type: "monarch" }), person({ type: "House" })];
    expect(
      categoryColours(people, "type", {
        monarch: "#ABC",
        House: "#A1b2C3",
        Absent: "#123456",
      })
    ).toEqual(
      new Map([
        ["House", "#a1b2c3"],
        ["monarch", "#aabbcc"],
      ])
    );
  });

  it.each([
    "red",
    "#12",
    "#1234",
    "#12345678",
    " #123456",
    "#123456; background:url(javascript:alert(1))",
    "var(--colour)",
    "url(https://example.com/image)",
    "#gggggg",
    "#123456\n",
  ])("rejects unsafe or non-opaque override %j", override => {
    const people = [person({ type: "House" })];
    expect(categoryColours(people, "type", { House: override })).toEqual(
      categoryColours(people, "type", {})
    );
  });

  it("ignores inherited overrides and supports own prototype-looking category names", () => {
    const people = [
      person({ type: "constructor" }),
      person({ type: "__proto__" }),
    ];
    const inherited = Object.create({
      constructor: "#ffffff",
      __proto__: "#ffffff",
    });
    expect(categoryColours(people, "type", inherited)).toEqual(
      categoryColours(people, "type", {})
    );
    const overrides = JSON.parse(
      '{"constructor":"#123456","__proto__":"#654321"}'
    );
    expect(categoryColours(people, "type", overrides).get("constructor")).toBe(
      "#123456"
    );
    expect(categoryColours(people, "type", overrides).get("__proto__")).toBe(
      "#654321"
    );
  });

  it("returns valid opaque hex for a large category set", () => {
    const people = Array.from({ length: 75 }, (_, index) =>
      person({ extra: { Group: `Group ${index}` } })
    );
    const colours = categoryColours(people, "extra:Group", {});
    expect(colours.size).toBe(75);
    for (const colour of colours.values())
      expect(colour).toMatch(/^#[\da-f]{6}$/);
    expect(categoryColours([...people].reverse(), "extra:Group", {})).toEqual(
      colours
    );
  });
});

describe("ColourControls SSR", () => {
  it("renders labelled native select, None and the selected exact extra field", () => {
    const html = markup(
      [person({ type: "monarch", extra: { "House / branch?!": "North" } })],
      "extra:House / branch?!"
    );
    expect(html).toMatch(
      /<label for="([^"]+)">Colour by<\/label><select id="\1"/
    );
    expect(html).toContain('<option value="">None</option>');
    expect(html).toContain('<option value="type">Type</option>');
    expect(html).toContain(
      '<option value="extra:House / branch?!" selected="">House / branch?!</option>'
    );
  });

  it("renders editable labelled colours and a neutral Not categorised legend entry", () => {
    const html = markup([person({ type: "House" }), person()], "type");
    expect(html).toContain('type="color"');
    expect(html).toContain('aria-label="Colour for House"');
    expect(html).toMatch(
      /<input id="([^"]+)" type="color"[^>]*\/><label for="\1">House<\/label>/
    );
    expect(html).toContain("Not categorised");
    expect(html).toContain("family-colour-neutral-swatch");
    expect(html).toContain("categories, not selection or uncertainty");
    expect(html).toContain('<details class="family-colour-settings" open="">');
  });

  it("keeps large category legends collapsed until requested", () => {
    const people = Array.from({ length: 9 }, (_, index) =>
      person({ type: `Category ${index}` })
    );
    const html = markup(people, "type");
    expect(html).toContain('<details class="family-colour-settings">');
    expect(html).not.toContain('class="family-colour-settings" open');
  });

  it("renders None without a stale legend when disabled or a field is unavailable", () => {
    const colours = new Map([["House", "#123456"]]);
    for (const field of ["", "extra:Unavailable"]) {
      const html = markup([person({ type: "House" })], field, colours);
      expect(html).toContain('<option value="" selected="">None</option>');
      expect(html).not.toContain('type="color"');
    }
    expect(markup([person()], "")).toContain("No category columns with values");
  });

  it("escapes header/category labels and sanitizes externally supplied colour maps", () => {
    const category = '<script>alert("x")</script>';
    const header = 'House <img src=x onerror="alert(1)">';
    const html = markup(
      [person({ extra: { [header]: category } })],
      `extra:${header}`,
      new Map([[category, "#123456; background:url(javascript:alert(1))"]])
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toContain(`value="${NEUTRAL_COLOUR}"`);
  });
});
