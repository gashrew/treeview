import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  importFamilyCSV,
  parseCSV,
  suggestMapping,
} from "../client/src/lib/family/data";
import { buildRelationshipMap } from "../client/src/lib/family/relationships";
import {
  connectionFrame,
  connectionZoom,
} from "../client/src/lib/family/relationship-framing";

const csv = readFileSync(
  new URL("../data/seed-v3-75.csv", import.meta.url),
  "utf8"
);
const people = importFamilyCSV(
  csv,
  suggestMapping(parseCSV(csv).headers)
).people;

describe("readable connection framing, not scope truncation", () => {
  it("frames William, Adela, Stephen and the recorded co-parent while retaining all 18 people", () => {
    const map = buildRelationshipMap(people, "william-i", "stephen", {
      scope: "context",
      generations: 2,
    });
    const before = JSON.stringify(map);
    const frame = connectionFrame(map.nodes, map.edges)!;
    for (const id of [
      "william-i",
      "matilda-of-flanders",
      "adela-of-normandy",
      "stephen",
    ]) {
      const node = map.nodes.find(node => node.person.id === id)!;
      expect(node.x).toBeGreaterThanOrEqual(frame.left);
      expect(node.x + node.width).toBeLessThanOrEqual(frame.right);
      expect(node.y + node.height).toBeLessThanOrEqual(frame.bottom);
    }
    expect(frame.right - frame.left).toBeLessThan(800);
    expect(map.nodes).toHaveLength(18);
    expect(JSON.stringify(map)).toBe(before);
    expect(connectionZoom(frame, 862, 565)).toBeGreaterThanOrEqual(0.9);
  });
  it("starts long lineages at readable scale instead of squeezing 13 generations into tiny cards", () => {
    const map = buildRelationshipMap(people, "william-i", "henry-vi", {
      scope: "all",
      generations: 2,
    });
    const frame = connectionFrame(map.nodes, map.edges)!;
    expect(connectionZoom(frame, 1000, 565)).toBe(0.75);
    expect(map.nodes.length).toBeGreaterThan(60);
    expect(map.hiddenCount).toBe(0);
  });
  it("allows an overview fallback when no recorded connection is present", () => {
    expect(connectionFrame([], [])).toBeUndefined();
  });
  it("keeps narrow and zero-size framing finite and inside the supported zoom range", () => {
    const frame = { left: 0, top: 0, right: 600, bottom: 500 };
    for (const [width, height] of [
      [360, 450],
      [0, 0],
      [2000, 1000],
    ]) {
      const zoom = connectionZoom(frame, width, height);
      expect(Number.isFinite(zoom)).toBe(true);
      expect(zoom).toBeGreaterThanOrEqual(0.15);
      expect(zoom).toBeLessThanOrEqual(1);
    }
  });
});
