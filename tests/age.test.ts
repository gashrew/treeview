import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ageAtDeath, exactDate } from "../client/src/lib/family/age";
import { buildPackDataset, packFromFiles } from "../client/src/lib/family/pack";

const dir = "data/packs/william-i";
const people = buildPackDataset([
  packFromFiles(
    ["people.csv", "relationships.csv"].map(name => ({ name, text: readFileSync(`${dir}/${name}`, "utf-8") })),
    "w"
  ),
]).people;
const age = (id: string) => ageAtDeath(people.find(p => p.id === id)!);

describe("age at death", () => {
  it("parses only precise dates", () => {
    expect(exactDate("25 April 1284")).toEqual({ y: 1284, m: 4, d: 25 });
    expect(exactDate("June 1239")).toEqual({ y: 1239, m: 6, d: 0 });
    expect(exactDate("1332-07-06")).toEqual({ y: 1332, m: 7, d: 6 });
    for (const vague of ["c. 1080", "1366 or 1367", "before 1113", "21/22 May 1471", "probably Sept 1397", "1385", "spring 1272"])
      expect(exactDate(vague)).toBeUndefined();
  });

  it("is exact when both dates are full", () => {
    expect(age("henry-ii")).toBe("56"); // 5 Mar 1133 – 6 Jul 1189
    expect(age("henry-iii")).toBe("65"); // 1 Oct 1207 – 16 Nov 1272
    expect(age("katherine-of-england")).toBe("3");
  });

  it("is exact from months when they differ", () => {
    expect(age("edward-i")).toBe("68"); // June 1239 – 7 July 1307
  });

  it("gives an honest range otherwise", () => {
    expect(age("empress-matilda")).toBe("64–65"); // 1102 – 1167
    expect(age("william-i")).toBe("58–60"); // c. 1027/1028 – 1087
    expect(age("edward-iii")).toBe("64–65"); // year-only birth
  });

  it("gives nothing when a date is missing or open-ended", () => {
    expect(age("sibyl-of-conversano")).toBe("");
    expect(age("stephen-count-of-blois")).toBe(""); // birth unknown
    expect(age("adeliza-of-normandy")).toBe(""); // died before 1113
    expect(age("matilda-of-normandy")).toBe(""); // death "? (possibly c. 1086)"
  });

  it("never produces an impossible age for anyone in the pack", () => {
    for (const person of people) {
      const value = ageAtDeath(person);
      if (!value) continue;
      const [low, high = low] = value.split("–").map(Number);
      expect(low, person.id).toBeGreaterThanOrEqual(0);
      expect(high, person.id).toBeLessThan(100);
      expect(low, person.id).toBeLessThanOrEqual(high);
    }
  });
});
