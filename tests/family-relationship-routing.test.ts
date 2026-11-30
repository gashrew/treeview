import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import { buildRelationshipMap } from "../client/src/lib/family/relationships";
import { routeEdges } from "../client/src/components/family/RelationshipMap";

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const labelBox = (route: {
  label: string;
  labelX: number;
  labelY: number;
}): Box => {
  const halfWidth = route.label.length * 2.9 + 8;
  return {
    left: route.labelX - halfWidth,
    right: route.labelX + halfWidth,
    top: route.labelY - 12,
    bottom: route.labelY + 5,
  };
};
const load = (filename: string) => {
  const csv = readFileSync(
    new URL(`../data/${filename}`, import.meta.url),
    "utf8"
  );
  return importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers)).people;
};

for (const filename of [
  "william-family.csv",
  "william-family-marriage-example.csv",
]) {
  describe(`readable relationship annotations in ${filename}`, () => {
    it.each(["context", "all"] as const)(
      "keeps all %s relationship labels separate and outside person cards",
      scope => {
        const map = buildRelationshipMap(
          load(filename),
          "joan-of-kent",
          "richard-ii",
          { scope, generations: 2, maxContext: Infinity }
        );
        const nodes = map.nodes.map(node => ({
          ...node,
          x: node.x + 150,
          y: node.y + 90,
        }));
        const routed = routeEdges(nodes, map.edges);
        const labels = routed.filter(route => route.label);
        expect(labels.length).toBeGreaterThan(0);
        const boxes = labels.map(labelBox);
        boxes.forEach((box, index) => {
          expect(box.left).toBeGreaterThanOrEqual(8);
          expect(box.top).toBeGreaterThanOrEqual(8);
          expect(
            Number.isFinite(box.right) && Number.isFinite(box.bottom)
          ).toBe(true);
          for (const other of boxes.slice(index + 1)) {
            expect(
              overlaps(box, other),
              `Overlapping ${labels[index].label} at ${labels[index].labelX},${labels[index].labelY}`
            ).toBe(false);
          }
          for (const node of nodes) {
            expect(
              overlaps(box, {
                left: node.x,
                right: node.x + node.width,
                top: node.y,
                bottom: node.y + node.height,
              }),
              `${labels[index].label} obscures ${node.person.id}`
            ).toBe(false);
          }
        });
        expect(routed.map(route => route.edge.id)).toEqual(
          map.edges.map(edge => edge.id)
        );
      }
    );
  });
}

it("does not stack Joan's Thomas Holland marriage label over Edward III's parent qualification", () => {
  const map = buildRelationshipMap(
    load("william-family-marriage-example.csv"),
    "joan-of-kent",
    "richard-ii",
    { scope: "all", generations: 2, maxContext: Infinity }
  );
  const routes = routeEdges(
    map.nodes.map(node => ({ ...node, x: node.x + 150, y: node.y + 90 })),
    map.edges
  );
  const marriage = routes.find(
    route =>
      route.edge.kind === "marriage" &&
      [route.edge.from, route.edge.to].includes("thomas-holland-earl-of-kent")
  )!;
  const parent = routes.find(
    route =>
      route.edge.kind === "parent" &&
      route.edge.from === "edward-iii" &&
      route.edge.to === "edmund-of-langley"
  )!;
  expect(marriage.label).toBe("Recorded marriage");
  expect(parent.label).toBe("? Record qualification");
  expect(parent.edge.notes).toContain(
    "two proposed parent links are securely supported"
  );
  expect(parent.label).not.toMatch(/uncertain parent/i);
  // Non-overlap is two-dimensional; equal/nearby Y positions do not imply stacking.
  expect(overlaps(labelBox(marriage), labelBox(parent))).toBe(false);
});
