import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  csvDownloadText,
  decodeCsvBytes,
  repairTextEncoding,
} from "../client/src/lib/family/encoding";
import {
  exportFamilyCSV,
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import { PersonDetails } from "../client/src/components/family/PersonDetails";

const mapping = { id: "id", name: "name", parents: ["parent_ids"] };
const damage = (value: string) =>
  new TextDecoder("windows-1252").decode(new TextEncoder().encode(value));
const bytes = (value: number[]) => Uint8Array.from(value).buffer;

describe("CSV garbled-text repair", () => {
  it.each([
    "O’Brien",
    "‘William’",
    "“Henry”",
    "1000–1100",
    "King — father",
    "…",
    "€",
    "José",
    "François",
    "João",
    "Łukasz",
    "李小龍",
    "👑",
  ])("restores complete misdecoded sequences for %s", intended => {
    const repaired = repairTextEncoding(damage(intended));
    expect(repaired.text).toBe(intended);
    expect(repaired.repairs).toBeGreaterThan(0);
    expect(repairTextEncoding(repaired.text)).toEqual({
      text: intended,
      repairs: 0,
    });
  });

  it("repairs actual â€ punctuation variants and Latin-1 controls", () => {
    expect(
      repairTextEncoding("Oâ€™Brien â€“ King â€” father â€œJohnâ€\u009d").text
    ).toBe("O’Brien – King — father “John”");
    expect(repairTextEncoding("1000â\u0080\u00931100").text).toBe("1000–1100");
  });

  it("handles common double-encoded punctuation and accented names", () => {
    const intended = "José — O’Brien";
    expect(repairTextEncoding(damage(damage(intended))).text).toBe(intended);
  });

  it.each([
    "",
    "ASCII only",
    "José",
    "François",
    "João",
    "Ângela",
    "Ã is a letter",
    "â is legitimate",
    "Māori",
    "Łukasz",
    "李小龍",
    "王",
    "👑",
    "£100 © 2026",
    "‘Good’ — 1000–1100…",
    "not recoverable: â€",
    "bad: �",
    "invalid: â€A",
  ])("does not alter valid text or guess incomplete sequences: %s", text =>
    expect(repairTextEncoding(text)).toEqual({ text, repairs: 0 })
  );

  it("rejects overlong UTF-8 and surrogate/non-Unicode sequences", () => {
    const text = "à\u0080\u0080 í\u00a0\u0080 ô\u0090\u0080\u0080";
    expect(repairTextEncoding(text)).toEqual({ text, repairs: 0 });
  });

  it.each([",", ";", "\t"])(
    "keeps %j CSV structure, metadata and parent links intact",
    delimiter => {
      const rows = [
        ["id", "name", "parent_ids", "aliases", "notes", "sources", "Place"],
        [
          "p",
          "O’Brien",
          "",
          "Father José",
          'Notes, with; tab\t and "quotes"\r\nSecond line — kept',
          "https://example.test/?a=b;c=d",
          "Normandy – France",
        ],
        ["c", "François", "Father José", "", "Child’s note", "", "Paris"],
      ];
      const text = rows
        .map(row =>
          row
            .map(value => `"${damage(value).replace(/"/g, '""')}"`)
            .join(delimiter)
        )
        .join("\r\n");
      const preview = parseCSV(text);
      expect(preview.delimiter).toBe(delimiter);
      expect(preview.encodingRepairs).toBeGreaterThan(0);
      const loaded = importFamilyCSV(text, suggestMapping(preview.headers));
      expect(loaded.people[0].name).toBe("O’Brien");
      expect(loaded.people[0].notes).toBe(rows[1][4]);
      expect(loaded.people[0].sources).toEqual([rows[1][5]]);
      expect(loaded.people[0].extra.Place).toBe("Normandy – France");
      expect(loaded.people[1].name).toBe("François");
      expect(loaded.people[1].parentIds).toEqual(["p"]);
      expect(loaded.warnings).toHaveLength(1);
      expect(loaded.warnings[0]).toMatch(/repaired.*encoding mismatch/i);
      const exported = exportFamilyCSV(loaded.people);
      expect(importFamilyCSV(exported, mapping).people).toEqual(loaded.people);
      expect(importFamilyCSV(exported, mapping).warnings).toEqual([]);
    }
  );

  it("repairs IDs and references consistently, still blocking duplicates and cycles", () => {
    const loaded = importFamilyCSV(
      "id,name,parent_ids\njosÃ©,JosÃ©,\nc,Child,josÃ©\n",
      mapping
    );
    expect(loaded.people[0].id).toBe("josé");
    expect(loaded.people[1].parentIds).toEqual(["josé"]);
    expect(() =>
      importFamilyCSV("id,name,parent_ids\njosÃ©,A,\njosé,B,\n", mapping)
    ).toThrow(/duplicate id/i);
    expect(() =>
      importFamilyCSV("id,name,parent_ids\njosÃ©,A,josé\n", mapping)
    ).toThrow(/self-parent/i);
    expect(() =>
      importFamilyCSV("id,name,parent_ids\njosÃ©,A,c\nc,C,josé\n", mapping)
    ).toThrow(/ancestry cycle/i);
  });

  it("repairs extra headers before mapping without merging duplicate headers silently", () => {
    const table = parseCSV("name,parent,Place â€“ region\nJosé,,France\n");
    expect(table.headers).toContain("Place – region");
    expect(() =>
      parseCSV("name,parent,Place â€“ region,Place – region\nJosé,,A,B\n")
    ).toThrow(/duplicate.*header/i);
  });

  it("preserves all 41 canonical records, metadata and the original source bytes", () => {
    const raw = readFileSync("data/seed-v2-41.csv", "utf8");
    const loaded = importFamilyCSV(raw, mapping);
    expect(parseCSV(raw).encodingRepairs).toBe(0);
    expect(loaded.people).toHaveLength(41);
    expect(loaded.warnings).toEqual([]);
    expect(importFamilyCSV(damage(raw), mapping).people).toEqual(loaded.people);
    expect(importFamilyCSV(csvDownloadText(raw), mapping).people).toEqual(
      loaded.people
    );
    expect(readFileSync("data/seed-v2-41.csv", "utf8")).toBe(raw);
  });

  it("round-trips every current-master field through UTF-8, repair, BOM and canonical export", () => {
    const source = readFileSync("data/william-family.csv");
    const raw = source.toString("utf8");
    const loaded = importFamilyCSV(raw, mapping);
    expect(parseCSV(raw).encodingRepairs).toBe(0);
    expect(loaded.warnings).toEqual([]);
    const decoded = decodeCsvBytes(Uint8Array.from(source).buffer);
    expect(decoded).toEqual({ text: raw, encoding: "UTF-8" });
    for (const text of [
      damage(raw),
      csvDownloadText(raw),
      exportFamilyCSV(loaded.people),
    ]) {
      expect(importFamilyCSV(text, mapping).people).toEqual(loaded.people);
    }
    expect(
      importFamilyCSV(exportFamilyCSV(loaded.people), mapping).warnings
    ).toEqual([]);
    expect(readFileSync("data/william-family.csv")).toEqual(source);
  });

  it("shows restored punctuation in a person's information card", () => {
    const loaded = importFamilyCSV(
      "id,name,parent_ids,notes\np,Oâ€™Brien,,Father â€“ King\n",
      mapping
    );
    const html = renderToStaticMarkup(
      createElement(PersonDetails, {
        person: loaded.people[0],
        parents: [],
        children: [],
        siblings: [],
        onStart: () => {},
        onInspect: () => {},
      })
    );
    expect(html).toContain("O’Brien");
    expect(html).toContain("Father – King");
    expect(html).not.toContain("â€");
  });
});

describe("CSV byte decoding and downloads", () => {
  it("prefers UTF-8 with or without BOM and preserves non-Latin text", () => {
    const text = "name,parent\nJosé – 李小龍,\n";
    for (const source of [text, `\uFEFF${text}`]) {
      expect(decodeCsvBytes(new TextEncoder().encode(source).buffer)).toEqual({
        text,
        encoding: "UTF-8",
      });
    }
  });

  it("reads a legacy Windows CSV without replacement characters", () => {
    const prefix = [...new TextEncoder().encode("name,parent\nJos")];
    const suffix = [...new TextEncoder().encode(" ,\n")];
    expect(
      decodeCsvBytes(bytes([...prefix, 0xe9, 0x20, 0x96, ...suffix]))
    ).toEqual({ text: "name,parent\nJosé – ,\n", encoding: "Windows-1252" });
  });

  it.each(["le", "be"])("reads BOM-declared UTF-16 %s CSV", order => {
    const text = "name\tparent\nJosé\t\n";
    const source = order === "le" ? [0xff, 0xfe] : [0xfe, 0xff];
    for (const character of text) {
      const point = character.charCodeAt(0);
      const pair = [point & 0xff, point >> 8];
      source.push(...(order === "le" ? pair : pair.reverse()));
    }
    expect(decodeCsvBytes(bytes(source))).toEqual({
      text,
      encoding: order === "le" ? "UTF-16 LE" : "UTF-16 BE",
    });
  });

  it("does not silently reinterpret corrupt BOM-declared UTF-8", () => {
    expect(() => decodeCsvBytes(bytes([0xef, 0xbb, 0xbf, 0xe9]))).toThrow();
  });

  it("adds exactly one UTF-8 marker for Windows-friendly downloads", () => {
    const csv = "id,name,parent_ids\np,José – father,\n";
    expect(csvDownloadText(csv)).toBe(`\uFEFF${csv}`);
    expect(csvDownloadText(csvDownloadText(csv))).toBe(`\uFEFF${csv}`);
    expect([
      ...new TextEncoder().encode(csvDownloadText(csv)).slice(0, 3),
    ]).toEqual([0xef, 0xbb, 0xbf]);
    expect(parseCSV(csvDownloadText(csv)).rows).toEqual(parseCSV(csv).rows);
  });
});

describe("Excel-friendly starter delivery", () => {
  it("accepts a misdecoded BOM before quoted CSV headers", () => {
    const text = 'ï»¿"id","name","parent_ids"\r\n"p","Oâ€™Brien",""\r\n';
    const parsed = parseCSV(text);
    expect(parsed.headers).toEqual(["id", "name", "parent_ids"]);
    expect(parsed.rows[0].name).toBe("O’Brien");
    expect(parsed.encodingRepairs).toBe(2);
    expect(
      importFamilyCSV(text, suggestMapping(parsed.headers)).people[0].id
    ).toBe("p");
  });

  it("serves every current canonical record with only a UTF-8 BOM added", () => {
    const canonical = readFileSync("data/william-family.csv");
    const download = readFileSync(
      "client/public/data/william-family-excel.csv"
    );
    expect([...download.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(download.subarray(3)).toEqual(canonical);
    expect(importFamilyCSV(download.toString("utf8"), mapping).people).toEqual(
      importFamilyCSV(canonical.toString("utf8"), mapping).people
    );
  });
});
