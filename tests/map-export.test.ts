import { describe, expect, it } from "vitest";
import { fitLines, fittedTextSize, mapToSvg, wrapName } from "../client/src/lib/family/mapExport";

const map = {
  width: 400,
  height: 200,
  nodes: [
    { x: 10, y: 10, width: 150, height: 56, name: "Richard of Conisburgh, Earl of Cambridge", dates: "1385 – 5 August 1415", onPath: true, monarch: false, flagged: true, endpoint: "A" as const },
    { x: 200, y: 120, width: 150, height: 56, name: "Henry <II> & co", dates: "", onPath: false, monarch: true, flagged: false, endpoint: "" as const },
  ],
  edges: [
    { path: "M10 10 L200 120", kind: "parent", status: "recorded", onPath: true, arrow: true, label: "", labelX: 0, labelY: 0, junctions: [{ x: 50, y: 50 }] },
    { path: "M0 0 L1 1", kind: "marriage", status: "uncertain", onPath: false, arrow: false, label: "Recorded marriage", labelX: 5, labelY: 5, junctions: [] },
  ],
};

describe("relationship map PDF drawing", () => {
  it("wraps long names to two lines with an ellipsis", () => {
    const lines = wrapName("Richard of Conisburgh, Earl of Cambridge and Lord of Everything", 126);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
    expect(wrapName("John", 126)).toEqual(["John"]);
  });

  it("produces self-contained, escaped SVG with route, markers and flags", () => {
    const svg = mapToSvg(map);
    expect(svg).toContain('marker-end="url(#arrow-blue)"');
    expect(svg).toContain('stroke-dasharray="5 4"'); // uncertain marriage
    expect(svg).toContain('stroke-dasharray="4 3"'); // flagged card
    expect(svg).toContain("Henry &lt;II&gt; &amp; co");
    expect(svg).not.toContain("class=");
    expect(() => new DOMParserLike().check(svg)).not.toThrow();
  });

  it("never cuts dates silently", () => {
    const dates = "b. 24 August 1113 · d. 7 September 1151";
    expect(fitLines(dates, 126, 9.5, 2).join(" ")).toBe(dates);
    const one = fitLines(dates, 126, 9.5, 1);
    expect(one).toHaveLength(1);
    expect(one[0].endsWith("…")).toBe(true);
  });

  it("estimates printed text size", () => {
    expect(fittedTextSize(map, "a4")).toBeGreaterThan(fittedTextSize({ ...map, width: 8000 }, "a4"));
    expect(fittedTextSize({ ...map, width: 8000 }, "a3")).toBeGreaterThan(fittedTextSize({ ...map, width: 8000 }, "a4"));
    const tall = { ...map, width: 300, height: 3000 };
    expect(fittedTextSize(tall, "a4", "portrait")).toBeGreaterThan(fittedTextSize(tall, "a4", "landscape"));
  });
});

// Minimal well-formedness check: balanced tags.
class DOMParserLike {
  check(svg: string) {
    const stack: string[] = [];
    for (const match of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
      const [, close, name, self] = match;
      if (self) continue;
      if (close) {
        if (stack.pop() !== name) throw new Error(`Unbalanced ${name}`);
      } else stack.push(name);
    }
    if (stack.length) throw new Error("Unclosed tags");
  }
}
