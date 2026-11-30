import { describe, expect, it } from "vitest";
import {
  createFamilyIndex,
  exportFamilyCSV,
  importFamilyCSV,
  initialPersonId,
  parseCSV,
  suggestMapping,
  type ColumnMapping,
  type Person,
} from "../client/src/lib/family/data";

const mapping: ColumnMapping = { id: "id", name: "name", parents: ["parent_ids"] };
const load = (text: string) => importFamilyCSV(text, mapping);
const makePerson = (id: string, parentIds: string[] = []): Person => ({
  id, name: id, parentIds, birth: "", death: "", aliases: [], notes: "", sources: [],
  type: "", uncertainty: "", childrenStatus: "unknown", extra: {},
});

describe("parseCSV", () => {
  it("parses BOM, CRLF, multiline quotes and escaped quotes without losing cell text", () => {
    const table = parseCSV('\uFEFFid,name,parent_ids,notes\r\na,"Anne, Sr.",,"First line\r\nSecond ""quoted"" line"\r\nb,Bob,a,plain\r\n');
    expect(table.delimiter).toBe(",");
    expect(table.headers).toEqual(["id", "name", "parent_ids", "notes"]);
    expect(table.rows).toEqual([
      { id: "a", name: "Anne, Sr.", parent_ids: "", notes: 'First line\r\nSecond "quoted" line' },
      { id: "b", name: "Bob", parent_ids: "a", notes: "plain" },
    ]);
  });

  it.each([",", ";", "\t"])("automatically detects %j, respecting quoted separators", delimiter => {
    const text = [
      ["id", "name", "parent_ids", '"Other,;\tcolumn"'].join(delimiter),
      ["a", "Alice", "", '"comma, semicolon; tab\t"'].join(delimiter),
      ["b", "Bob", '"a;missing"', ""].join(delimiter),
    ].join("\n");
    const table = parseCSV(text);
    expect(table.delimiter).toBe(delimiter);
    expect(table.rows[1].parent_ids).toBe("a;missing");
    const result = importFamilyCSV(text, mapping);
    expect(result.people[1].parentIds).toEqual(["a", "missing"]);
  });

  it("ignores blank physical lines, but retains quoted blanks and empty-cell records", () => {
    expect(parseCSV('name,parent\n\nAlice,\n\r\n"",\n,\n').rows).toEqual([
      { name: "Alice", parent: "" }, { name: "", parent: "" }, { name: "", parent: "" },
    ]);
  });

  it.each([
    ['id,name,parent_ids\na,A\n', /width mismatch.*expected 3.*found 2/i],
    ['id,name,parent_ids\na,A,,extra\n', /width mismatch.*found 4/i],
    ['id,name,name\na,A,B\n', /duplicate.*header/i],
    ['id, Name ,name\na,A,B\n', /duplicate.*header/i],
    ['id,,parents\na,A,\n', /empty.*header/i],
    ['id,name,parent_ids\na,"Alice,\n', /malformed.*unterminated/i],
    ['id,name,parent_ids\na,Al"ice,\n', /malformed.*quote/i],
    ['id,name,parent_ids\na,"Alice"oops,\n', /malformed.*closing quote/i],
    ["\uFEFF\r\n", /empty.*header/i],
  ])("rejects invalid CSV: %j", (text, error) => {
    expect(() => parseCSV(text)).toThrow(error);
  });

  it("creates safe ordinary records for prototype-like header names", () => {
    const table = parseCSV("name,parent,__proto__,constructor\nAlice,,kept,also kept\n");
    expect(Object.hasOwn(table.rows[0], "__proto__")).toBe(true);
    expect(table.rows[0].__proto__).toBe("kept");
    expect(table.rows[0].constructor).toBe("also kept");
  });

  it("detects a semicolon file after blank leading physical lines", () => {
    const table = parseCSV("\uFEFF\r\n \nname;parent\nAlice;\n");
    expect(table.delimiter).toBe(";");
    expect(table.rows).toEqual([{ name: "Alice", parent: "" }]);
  });
});

describe("suggestMapping and mapping validation", () => {
  it("favors canonical name/id/parents over friendly alternatives", () => {
    expect(suggestMapping(["Father", "Mother", "Full Name", "Person ID", "name", "id", "parent_ids"])).toEqual(mapping);
  });

  it("prefers father/mother IDs over a generic parent-name column", () => {
    expect(suggestMapping(["name", "Parent", "Father ID", "Mother ID"]).parents).toEqual(["Father ID", "Mother ID"]);
  });

  it("recognizes separate friendly father/mother headers and optional IDs", () => {
    expect(suggestMapping(["Full Name", "Father ID", "Mother ID"])).toEqual({
      name: "Full Name", id: "", parents: ["Father ID", "Mother ID"],
    });
    expect(suggestMapping(["Person Name", "Person_ID", "Parent"])).toEqual({
      name: "Person Name", id: "Person_ID", parents: ["Parent"],
    });
    expect(suggestMapping(["Label", "Something"])).toEqual({ name: "", id: "", parents: [] });
  });

  it("requires existing distinct name and parent mappings, while allowing roots-only columns", () => {
    const text = "name,parent\nAlice,\nBob,\n";
    expect(() => importFamilyCSV(text, { name: "", id: "", parents: ["parent"] })).toThrow(/name column/i);
    expect(() => importFamilyCSV(text, { name: "name", id: "", parents: [] })).toThrow(/parent-reference column/i);
    expect(() => importFamilyCSV(text, { name: "name", id: "absent", parents: ["parent"] })).toThrow(/not found/i);
    expect(() => importFamilyCSV(text, { name: "name", id: "", parents: ["name"] })).toThrow(/distinct/i);
    expect(() => importFamilyCSV(text, { name: "name", id: "", parents: ["parent", "parent"] })).toThrow(/repeated/i);
    expect(importFamilyCSV(text, { name: "name", id: "", parents: ["parent"] }).people.map(person => person.parentIds)).toEqual([[], []]);
  });
});

describe("family import and relationships", () => {
  it("synthesizes IDs and resolves unambiguous names case-insensitively", () => {
    const { people } = importFamilyCSV("Full Name,Father,Mother\nAlice,,\nBob,alice,\nCora,Alice,Bob\n", {
      name: "Full Name", id: "", parents: ["Father", "Mother"],
    });
    expect(people.map(person => person.id)).toEqual(["row-1", "row-2", "row-3"]);
    expect(people[2].parentIds).toEqual(["row-1", "row-2"]);
    expect(people.map(person => person.childrenStatus)).toEqual(["recorded", "recorded", "unknown"]);
  });

  it("resolves IDs before names and aliases, deduplicates parents and allows forward references", () => {
    const { people } = load("id,name,parent_ids,aliases\nc,Child,alpha|Father|Papa;beta,\nalpha,Father,,Papa\nbeta,alpha,,\n");
    expect(people[0].parentIds).toEqual(["alpha", "beta"]);
    expect(people[1].aliases).toEqual(["Papa"]);
    expect(people[1].childrenStatus).toBe("recorded");
  });

  it("keeps unknown raw parent identifiers, warns and does not fabricate parent records", () => {
    const result = load("id,name,parent_ids\nc,Child,unknown-id|missing name\n");
    expect(result.people).toHaveLength(1);
    expect(result.people[0].parentIds).toEqual(["unknown-id", "missing name"]);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toMatch(/missing parent.*unknown-id.*retained/i);
    const index = createFamilyIndex(result.people);
    expect(index.parentsOf("c")).toEqual([]);
    expect(index.byId.has("unknown-id")).toBe(false);
  });

  it("blocks missing names, duplicate IDs and empty explicitly mapped IDs", () => {
    expect(() => load("id,name,parent_ids\na,,\n")).toThrow(/missing name.*row 2/i);
    expect(() => load("id,name,parent_ids\na,Alice,\na,Bob,\n")).toThrow(/duplicate id.*a/i);
    expect(() => load("id,name,parent_ids\n,Alice,\n")).toThrow(/missing id/i);
  });

  it("blocks duplicate names without IDs, but permits explicit-ID duplicates with warnings", () => {
    expect(() => importFamilyCSV("name,parent\nAlex,\nalex,\n", { name: "name", id: "", parents: ["parent"] })).toThrow(/duplicate.*name.*unique id/i);
    const result = load("id,name,parent_ids\na,Alex,\nb,Alex,\nc,Child,a|b\n");
    expect(result.people[2].parentIds).toEqual(["a", "b"]);
    expect(result.warnings.some(warning => /ambiguous name/i.test(warning))).toBe(true);
    expect(() => load("id,name,parent_ids\na,Alex,\nb,Alex,\nc,Child,Alex\n")).toThrow(/ambiguous parent reference.*unique id/i);
  });

  it("never guesses ambiguous aliases or case-insensitive names", () => {
    expect(() => load("id,name,parent_ids,aliases\na,Ann,,Ancestor\nb,Beth,,Ancestor\nc,Child,Ancestor,\n")).toThrow(/ambiguous parent reference/i);
    expect(() => load("id,name,parent_ids\na,ALEX,\nb,Alex,\nc,Child,alex\n")).toThrow(/ambiguous parent reference/i);
    expect(load("id,name,parent_ids,aliases\na,Ann,,ancestor\nc,Child,ANCESTOR,\n").people[1].parentIds).toEqual(["a"]);
  });

  it.each([
    "id,name,parent_ids\na,A,a\n",
    "id,name,parent_ids\na,A,A\n",
    "id,name,parent_ids,aliases\na,A,Other,Other\n",
  ])("rejects self-parent links after all reference resolution paths", text => {
    expect(() => load(text)).toThrow(/self-parent/i);
  });

  it("blocks direct and multi-generation cycles, including disconnected components", () => {
    expect(() => load("id,name,parent_ids\na,A,b\nb,B,a\n")).toThrow(/ancestry cycle.*a -> b -> a/i);
    expect(() => load("id,name,parent_ids\nr,Root,\na,A,b\nb,B,c\nc,C,a\n")).toThrow(/ancestry cycle/i);
  });

  it("supports reused ancestors over many generations without fixed depth or recursion limits", () => {
    const length = 12000;
    const rows = Array.from({ length }, (_, i) => `p${i},Person ${i},${i + 1 < length ? `p${i + 1}` : ""}`);
    const { people } = load(`id,name,parent_ids\n${rows.join("\n")}\n`);
    expect(people).toHaveLength(length);
    const index = createFamilyIndex(people);
    expect(index.parentsOf("p6000")[0].id).toBe("p6001");
    expect(index.childrenOf("p11999")[0].id).toBe("p11998");
    expect(initialPersonId(people)).toBe("p11999");
    expect(() => load(`id,name,parent_ids\n${rows.slice(0, -1).join("\n")}\np11999,Last,p0\n`)).toThrow(/ancestry cycle/i);
  });

  it("marks all known linked parents recorded, correcting explicit none with a warning", () => {
    const result = load("id,name,parent_ids,children_status\na,A,,none\nb,B,,unknown\nc,C,a|b,none\nd,D,a,unknown\n");
    expect(result.people.map(person => person.childrenStatus)).toEqual(["recorded", "recorded", "none", "unknown"]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/none.*linked child.*recorded/i);
    expect(() => load("id,name,parent_ids,children_status\na,A,,maybe\n")).toThrow(/invalid children_status/i);
  });
});

describe("family index and initial selection", () => {
  const people = [
    makePerson("a"), makePerson("b"), makePerson("c", ["a", "b", "a"]),
    makePerson("d", ["b"]), makePerson("e", ["a", "b"]),
    makePerson("f", ["missing"]), makePerson("g", ["missing"]),
  ];

  it("preserves children CSV order, deduplicates links and siblings, and excludes self/unknown parents", () => {
    const index = createFamilyIndex(people);
    expect(index.childrenOf("a").map(person => person.id)).toEqual(["c", "e"]);
    expect(index.parentsOf("c").map(person => person.id)).toEqual(["a", "b"]);
    expect(index.siblingsOf("c").map(person => person.id)).toEqual(["d", "e"]);
    expect(index.siblingsOf("f")).toEqual([]);
    expect(index.childrenOf("absent")).toEqual([]);
    expect(index.parentsOf("absent")).toEqual([]);
    expect(index.siblingsOf("absent")).toEqual([]);
    index.childrenOf("a").reverse();
    expect(index.childrenOf("a")[0].id).toBe("c");
  });

  it("prefers william-i, otherwise a person with no known parent, otherwise first or empty", () => {
    expect(initialPersonId([makePerson("child", ["william-i"]), makePerson("william-i", ["root"]), makePerson("root")])).toBe("william-i");
    expect(initialPersonId([makePerson("child", ["root"]), makePerson("root")])).toBe("root");
    expect(initialPersonId([makePerson("orphan", ["missing"]), makePerson("root")])).toBe("orphan");
    expect(initialPersonId([makePerson("a", ["b"]), makePerson("b", ["a"])])).toBe("a");
    expect(initialPersonId([])).toBe("");
  });
});

describe("canonical CSV metadata and export", () => {
  it("recognizes friendly metadata headers, keeps free-text uncertainty and preserves extras", () => {
    const text = 'Person ID,Full Name,Father,Date of Birth,Date of Death,Person Type,Other Names,Notes,Sources,Children Status,Uncertainty Notes,Place,Custom\n' +
      'a,"Anne, Sr.",,c. 1000,,ancestor,Annie|Ann,"Line one\nLine two",book|https://example.test,none,"Possibly related, not proven",Normandy,"kept; unchanged"\n' +
      'b,Bob,a,1030,1100,person,Bobby,notes,archive,unknown,likely,England,\n';
    const result = importFamilyCSV(text, suggestMapping(parseCSV(text).headers));
    expect(result.people[0]).toMatchObject({
      id: "a", name: "Anne, Sr.", birth: "c. 1000", death: "", type: "ancestor",
      aliases: ["Annie", "Ann"], notes: "Line one\nLine two", sources: ["book", "https://example.test"],
      uncertainty: "Possibly related, not proven", childrenStatus: "recorded",
      extra: { Place: "Normandy", Custom: "kept; unchanged" },
    });
    const exported = exportFamilyCSV(result.people);
    expect(parseCSV(exported).headers).toEqual([
      "id", "name", "parent_ids", "birth", "death", "type", "aliases", "notes", "sources", "children_status", "uncertainty", "Custom", "Place",
    ]);
    const reimported = load(exported);
    expect(reimported.people).toEqual(result.people);
    expect(reimported.warnings).toEqual([]);
    expect(exportFamilyCSV(reimported.people)).toBe(exported);
  });

  it("round-trips unknown parent IDs, formula-like literal IDs and quoted extras without mutation", () => {
    const person = makePerson("=literal-id", ["+literal-parent", "@unknown"]);
    person.name = 'Name "quoted", comma';
    person.notes = "keep\r\nnewlines";
    person.extra = { arbitrary: 'has "quotes", commas\nand newline' };
    const before = JSON.stringify(person);
    const csv = exportFamilyCSV([person]);
    const result = load(csv);
    expect(result.people[0]).toEqual(person);
    expect(csv).not.toContain("'=literal-id");
    expect(result.warnings).toHaveLength(2);
    expect(JSON.stringify(person)).toBe(before);
  });

  it("preserves extras with canonical and friendly metadata header collisions", () => {
    const person = makePerson("a");
    person.extra = Object.fromEntries([
      ["id", "original custom ID"], ["Date of Birth", "extra birth"], ["extra:foo", "literal prefix"],
      ["__proto__", "prototype"], ["Foo", "upper"], ["foo", "lower"], [" a ", "space"],
      ["", "empty extra key"], ["世代", "Unicode key"], ["one;two;three;four;five;six;seven;eight;nine;ten;eleven;twelve", "separators"],
    ]);
    const result = load(exportFamilyCSV([person]));
    expect(result.people[0]).toEqual(person);
  });

  it("preserves semicolons inside source URLs and aliases in canonical arrays", () => {
    const person = makePerson("a");
    person.sources = ["https://example.test/?part=a;b=c", "archive"];
    person.aliases = ["A; also B", "Other"];
    expect(load(exportFamilyCSV([person])).people[0]).toEqual(person);
  });

  it("exports an empty dataset with canonical headers and deterministic extra-column ordering", () => {
    expect(parseCSV(exportFamilyCSV([])).rows).toEqual([]);
    const person = makePerson("a");
    person.extra = { Zebra: "z", Alpha: "a" };
    expect(parseCSV(exportFamilyCSV([person])).headers.slice(-2)).toEqual(["Alpha", "Zebra"]);
  });
});
