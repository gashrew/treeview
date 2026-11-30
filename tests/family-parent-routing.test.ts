import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  importFamilyCSV,
  parseCSV,
  suggestMapping,
  type Person,
} from "../client/src/lib/family/data";
import {
  buildRelationshipMap,
  type MapEdge,
  type MapNode,
} from "../client/src/lib/family/relationships";
import {
  routeEdges,
  type Point,
  type RoutedEdge,
} from "../client/src/lib/family/relationship-routing";

const load = (filename = "william-family.csv") => {
  const csv = readFileSync(
    new URL(`../data/${filename}`, import.meta.url),
    "utf8"
  );
  return importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers)).people;
};
const node = (
  id: string,
  x: number,
  y: number,
  generation: number,
  width = 190,
  height = 78
): MapNode => ({
  person: {
    id,
    name: id,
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
  } satisfies Person,
  x,
  y,
  width,
  height,
  generation,
  onPath: false,
});
const parent = (from: string, to: string): MapEdge => ({
  id: `parent:${from}:${to}`,
  from,
  to,
  kind: "parent",
  label: "Recorded parent",
  status: "recorded",
  sources: [],
  notes: "",
});
const padded = (nodes: MapNode[]) =>
  nodes.map(node => ({ ...node, x: node.x + 150, y: node.y + 90 }));

/** Independent geometric check, including sloping direct paths. */
function entersCard(a: Point, b: Point, card: MapNode): boolean {
  let lower = 0;
  let upper = 1;
  for (const [origin, delta, minimum, maximum] of [
    [a.x, b.x - a.x, card.x, card.x + card.width],
    [a.y, b.y - a.y, card.y, card.y + card.height],
  ]) {
    if (delta === 0) {
      if (origin <= minimum || origin >= maximum) return false;
    } else {
      const first = (minimum - origin) / delta;
      const second = (maximum - origin) / delta;
      lower = Math.max(lower, Math.min(first, second));
      upper = Math.min(upper, Math.max(first, second));
    }
  }
  // Open intervals: touching an endpoint/corner/boundary is not entering a card.
  return upper - lower > 1e-8;
}
function expectClear(route: RoutedEdge, nodes: MapNode[]): void {
  const points = route.controls
    ? Array.from({ length: 257 }, (_, index): Point => {
        const t = index / 256;
        const u = 1 - t;
        const [a, d] = route.points;
        const [b, c] = route.controls!;
        return {
          x:
            u ** 3 * a.x +
            3 * u ** 2 * t * b.x +
            3 * u * t ** 2 * c.x +
            t ** 3 * d.x,
          y:
            u ** 3 * a.y +
            3 * u ** 2 * t * b.y +
            3 * u * t ** 2 * c.y +
            t ** 3 * d.y,
        };
      })
    : route.points;
  let violation: string | undefined;
  for (let index = 1; index < points.length && !violation; index += 1) {
    const card = nodes.find(card =>
      entersCard(points[index - 1], points[index], card)
    );
    if (card)
      violation = `${route.edge.id} segment ${index - 1} enters ${card.person.id}`;
  }
  expect(violation).toBeUndefined();
}
function expectParentAttachments(route: RoutedEdge, nodes: MapNode[]): void {
  const from = nodes.find(node => node.person.id === route.edge.from)!;
  const to = nodes.find(node => node.person.id === route.edge.to)!;
  const start = route.points[0];
  const end = route.points[route.points.length - 1];
  expect(start.y).toBe(from.y + from.height);
  expect(end.y).toBe(to.y);
  expect(start.x).toBeGreaterThan(from.x + 15);
  expect(start.x).toBeLessThan(from.x + from.width - 15);
  expect(end.x).toBeGreaterThan(to.x + 15);
  expect(end.x).toBeLessThan(to.x + to.width - 15);
  expect(route.path).toBe(
    route.controls
      ? `M${start.x},${start.y} C${route.controls[0].x},${route.controls[0].y} ${route.controls[1].x},${route.controls[1].y} ${end.x},${end.y}`
      : route.points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ")
  );
}
function horizontalSegments(route: RoutedEdge): [Point, Point][] {
  return route.points
    .slice(1)
    .flatMap((point, index) =>
      point.y === route.points[index].y ? [[route.points[index], point]] : []
    );
}
function sharesHorizontal(a: RoutedEdge, b: RoutedEdge): boolean {
  return horizontalSegments(a).some(([a1, a2]) =>
    horizontalSegments(b).some(
      ([b1, b2]) =>
        a1.y === b1.y &&
        Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x)) >
          Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x))
    )
  );
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
function expectReadableLabels(routes: RoutedEdge[], nodes: MapNode[]): void {
  const labels = routes.filter(route => route.label);
  expect(labels.length).toBeGreaterThan(0);
  const boxes = labels.map(route => {
    const halfWidth = route.label.length * 2.9 + 8;
    return {
      left: route.labelX - halfWidth,
      right: route.labelX + halfWidth,
      top: route.labelY - 12,
      bottom: route.labelY + 5,
    };
  });
  boxes.forEach((box, index) => {
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.top).toBeGreaterThanOrEqual(8);
    expect(Number.isFinite(box.right) && Number.isFinite(box.bottom)).toBe(
      true
    );
    for (const other of boxes.slice(index + 1)) {
      expect(
        overlaps(box, other),
        `${labels[index].label} overlaps another label`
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
}

describe("independent parent paths", () => {
  it("does not join Adela → Stephen to Henry I's children in the actual William I context map", () => {
    const map = buildRelationshipMap(load(), "william-i", "stephen", {
      scope: "context",
      generations: 2,
      maxContext: Infinity,
    });
    const nodes = padded(map.nodes);
    const routes = routeEdges(nodes, map.edges);
    const adela = routes.find(
      route =>
        route.edge.kind === "parent" &&
        route.edge.from === "adela-of-normandy" &&
        route.edge.to === "stephen"
    )!;
    const henry = routes.filter(
      route => route.edge.kind === "parent" && route.edge.from === "henry-i"
    );
    expect(adela).toBeDefined();
    expect(henry.length).toBeGreaterThanOrEqual(2);
    expect(adela.points).toHaveLength(2);
    expect(horizontalSegments(adela)).toHaveLength(0);
    for (const route of henry) {
      expect(sharesHorizontal(adela, route)).toBe(false);
      expect(route.points[0]).not.toEqual(adela.points[0]);
      expect(route.points.at(-1)).not.toEqual(adela.points.at(-1));
    }
    for (const route of routes) {
      expectClear(route, nodes);
      if (route.edge.kind !== "parent") continue;
      expectParentAttachments(route, nodes);
      expect(horizontalSegments(route)).toHaveLength(0);
    }
    expect(routes.map(route => route.edge)).toEqual(map.edges);
  });

  it("assigns different incoming top ports to two recorded parents of the same child", () => {
    const nodes = [
      node("p1", 100, 100, 0),
      node("p2", 500, 100, 0),
      node("c", 300, 300, 1),
    ];
    const routes = routeEdges(nodes, [parent("p1", "c"), parent("p2", "c")]);
    expect(routes[0].points.at(-1)!.x).toBeLessThan(routes[1].points.at(-1)!.x);
    for (const route of routes) {
      expect(route.points).toHaveLength(2);
      expectParentAttachments(route, nodes);
      expectClear(route, nodes);
    }
  });

  it("assigns distinct outgoing bottom ports for sibling fan-out in supplied edge order", () => {
    const nodes = [
      node("p", 300, 100, 0),
      ...["a", "b", "c"].map((id, i) => node(id, 100 + i * 220, 300, 1)),
    ];
    const edges = [parent("p", "c"), parent("p", "a"), parent("p", "b")];
    const routes = routeEdges(nodes, edges);
    const origins = routes.map(route => route.points[0].x);
    expect(new Set(origins).size).toBe(3);
    expect(origins).toEqual([...origins].sort((a, b) => a - b));
    for (const route of routes) {
      expectParentAttachments(route, nodes);
      expectClear(route, nodes);
    }
  });

  it("uses a gentle direct curve, not a shared middle rail, across a clear adjacent-generation gap", () => {
    const nodes = [node("p", 100, 100, 0), node("c", 500, 300, 1)];
    const [route] = routeEdges(nodes, [parent("p", "c")]);
    expect(route.points).toHaveLength(2);
    expect(route.controls).toHaveLength(2);
    expect(route.path).toContain(" C");
    expect(route.points[0].x).not.toBe(route.points[1].x);
    expect(route.points[0].y).not.toBe(route.points[1].y);
    expect(route.label).toBe("");
    expectClear(route, nodes);
    expectParentAttachments(route, nodes);
  });

  it("keeps the curve non-collinear even when parent and child ports align vertically", () => {
    const nodes = [node("p", 100, 100, 0), node("c", 100, 300, 1)];
    const [route] = routeEdges(nodes, [parent("p", "c")]);
    expect(route.points[0].x).toBe(route.points[1].x);
    expect(route.controls).toHaveLength(2);
    expect(route.controls![0].x).not.toBe(route.points[0].x);
    expect(route.controls![1].x).not.toBe(route.points[0].x);
    expectClear(route, nodes);
    expectParentAttachments(route, nodes);
  });

  it("checks the curve itself when its bow hits a card that the straight chord misses", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("c", 100, 300, 1),
      node("bow-blocker", 199, 225, 1, 30, 18),
    ];
    expect(entersCard({ x: 195, y: 178 }, { x: 195, y: 300 }, nodes[2])).toBe(
      false
    );
    const [route] = routeEdges(nodes, [parent("p", "c")]);
    expect(route.controls).toBeUndefined();
    expect(route.points.length).toBeGreaterThan(2);
    expectClear(route, nodes);
    expectParentAttachments(route, nodes);
  });

  it("detects an intervening card on a diagonal and chooses an orthogonal external detour", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("c", 700, 400, 1),
      node("blocker", 350, 200, 1, 190, 100),
    ];
    const [route] = routeEdges(nodes, [parent("p", "c")]);
    expect(route.points.length).toBeGreaterThan(2);
    expect(route.controls).toBeUndefined();
    route.points.slice(1).forEach((p, i) => {
      expect(p.x === route.points[i].x || p.y === route.points[i].y).toBe(true);
    });
    expectClear(route, nodes);
    expectParentAttachments(route, nodes);
  });

  it.each([
    {
      name: "same-row",
      fromY: 300,
      fromGeneration: 1,
      toY: 300,
      toGeneration: 1,
    },
    {
      name: "upward",
      fromY: 600,
      fromGeneration: 3,
      toY: 100,
      toGeneration: 0,
    },
    {
      name: "skip-generation",
      fromY: 100,
      fromGeneration: 0,
      toY: 700,
      toGeneration: 3,
    },
  ])(
    "routes $name conflicts through an outside lane without entering any card",
    ({ fromY, fromGeneration, toY, toGeneration }) => {
      const nodes = [
        node("p", 100, fromY, fromGeneration),
        node("c", 700, toY, toGeneration),
        node("between", 380, 300, 1, 190, 140),
        node("middle-row", 100, 450, 2),
      ];
      const [route] = routeEdges(nodes, [parent("p", "c")]);
      expect(route.points.length).toBeGreaterThan(2);
      expect(route.points.some(point => point.x < 100 || point.x > 890)).toBe(
        true
      );
      route.points.slice(1).forEach((p, i) => {
        expect(p.x === route.points[i].x || p.y === route.points[i].y).toBe(
          true
        );
      });
      expectClear(route, nodes);
      expectParentAttachments(route, nodes);
    }
  );

  it("finds a safe gutter access when a tall card blocks the usual skip-generation exit rail", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("c", 700, 500, 3),
      node("tall-blocker", 350, 150, 1, 190, 170),
      // Makes the right external lane the deterministic nearest chart side.
      node("left-context", 0, 800, 4),
    ];
    const [route] = routeEdges(nodes, [parent("p", "c")]);
    expect(route.points.some(point => point.x > 890)).toBe(true);
    expectClear(route, nodes);
    expectParentAttachments(route, nodes);
  });

  it("is deterministic, does not mutate inputs, and retains every original edge object and order", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("q", 314, 100, 0),
      node("c", 200, 300, 1),
    ];
    const edges: MapEdge[] = [
      parent("q", "c"),
      {
        ...parent("p", "q"),
        id: "marriage:p:q",
        kind: "marriage",
        notes: "Preserve evidence",
        sources: ["source"],
        status: "annulled",
      },
      parent("p", "c"),
    ];
    const before = JSON.stringify({ nodes, edges });
    const routes = routeEdges(nodes, edges);
    expect(routeEdges(nodes, edges)).toEqual(routes);
    expect(JSON.stringify({ nodes, edges })).toBe(before);
    routes.forEach((route, i) => expect(route.edge).toBe(edges[i]));
  });

  it("preserves partner gap connections and wider co-parent row gutters", () => {
    const nodes = [
      node("a", 100, 100, 0),
      node("b", 314, 100, 0),
      node("c", 528, 100, 0),
    ];
    const edges: MapEdge[] = [
      { ...parent("a", "b"), kind: "marriage" },
      { ...parent("a", "c"), kind: "coparent" },
    ];
    const routes = routeEdges(nodes, edges);
    expect(routes[0].points).toEqual([
      { x: 290, y: 139 },
      { x: 314, y: 139 },
    ]);
    expect(routes[0].label).toBe("Recorded marriage");
    expect(routes[1].points).toEqual([
      { x: 195, y: 100 },
      { x: 195, y: 58 },
      { x: 623, y: 58 },
      { x: 623, y: 100 },
    ]);
    expect(routes[1].label).toBe("Shared parenthood");
    routes.forEach(route => expectClear(route, nodes));
  });

  it("handles an empty map without non-finite geometry", () => {
    expect(routeEdges([], [])).toEqual([]);
  });
});

// Exercise the pure new module directly even while the UI re-export still points
// to its former inline router. These mirror the five existing label regressions.
for (const filename of [
  "william-family.csv",
  "william-family-marriage-example.csv",
]) {
  describe(`shared label placement in the pure router: ${filename}`, () => {
    it.each(["context", "all"] as const)(
      "keeps %s labels outside cards and other labels",
      scope => {
        const map = buildRelationshipMap(
          load(filename),
          "joan-of-kent",
          "richard-ii",
          {
            scope,
            generations: 2,
            maxContext: Infinity,
          }
        );
        const nodes = padded(map.nodes);
        const routes = routeEdges(nodes, map.edges);
        expectReadableLabels(routes, nodes);
        expect(routes.map(route => route.edge.id)).toEqual(
          map.edges.map(edge => edge.id)
        );
        routes.forEach(route => expectClear(route, nodes));
      }
    );
  });
}

it("retains '? Record qualification' and keeps it separate from Joan's Thomas Holland marriage label", () => {
  const map = buildRelationshipMap(
    load("william-family-marriage-example.csv"),
    "joan-of-kent",
    "richard-ii",
    {
      scope: "all",
      generations: 2,
      maxContext: Infinity,
    }
  );
  const routes = routeEdges(padded(map.nodes), map.edges);
  const marriage = routes.find(
    route =>
      route.edge.kind === "marriage" &&
      [route.edge.from, route.edge.to].includes("thomas-holland-earl-of-kent")
  )!;
  const qualification = routes.find(
    route =>
      route.edge.kind === "parent" &&
      route.edge.from === "edward-iii" &&
      route.edge.to === "edmund-of-langley"
  )!;
  expect(marriage.label).toBe("Recorded marriage");
  expect(qualification.label).toBe("? Record qualification");
  expect(qualification.edge.notes).toContain(
    "two proposed parent links are securely supported"
  );
  expect(qualification.label).not.toMatch(/uncertain parent/i);
  // Labels may share a vertical band when their actual rectangles are horizontally separate.
  expectReadableLabels([marriage, qualification], padded(map.nodes));
});
