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
} from "../client/src/lib/family/relationship-routing";
import {
  buildFamilyConnectors,
  type FamilyConnector,
} from "../client/src/lib/family/family-connectors";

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
const parent = (
  from: string,
  to: string,
  status: MapEdge["status"] = "recorded"
): MapEdge => ({
  id: `parent:${JSON.stringify([from, to])}`,
  from,
  to,
  kind: "parent",
  status,
  label: "Recorded parent",
  sources: [`source:${from}:${to}`],
  notes: "Preserve record qualification",
});
const partner = (
  from: string,
  to: string,
  kind: "marriage" | "coparent" = "coparent",
  status: MapEdge["status"] = "recorded"
): MapEdge => ({
  ...parent(from, to, status),
  id: `${kind}:${JSON.stringify([from, to])}`,
  kind,
  label: kind === "marriage" ? "Declared marriage" : "Shared parenthood",
});
const load = (filename = "william-family.csv") => {
  const csv = readFileSync(
    new URL(`../data/${filename}`, import.meta.url),
    "utf8"
  );
  return importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers)).people;
};
const context = (filename = "william-family.csv") =>
  buildRelationshipMap(load(filename), "william-i", "stephen", {
    scope: "context",
    generations: 2,
    maxContext: Infinity,
  });
const ids = (values: string[]) => [...new Set(values)].sort();
const matching = (
  connectors: FamilyConnector[],
  part: FamilyConnector["part"]
) => connectors.filter(connector => connector.part === part);
const familyForChild = (connectors: FamilyConnector[], child: string) => {
  const drop = matching(connectors, "child-drop").find(
    connector =>
      connector.edgeIds.some(id => id === parent("p", child).id) ||
      connector.personIds.includes(child)
  )!;
  return connectors.filter(connector => connector.familyKey === drop.familyKey);
};
const horizontal = (connector: FamilyConnector): [Point, Point][] =>
  connector.points.slice(1).flatMap((point, index) => {
    const previous = connector.points[index];
    return point.y === previous.y && point.x !== previous.x
      ? [[previous, point]]
      : [];
  });
const horizontalOverlap = (a: FamilyConnector, b: FamilyConnector) =>
  horizontal(a).some(([a1, a2]) =>
    horizontal(b).some(
      ([b1, b2]) =>
        a1.y === b1.y &&
        Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x)) >
          Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x))
    )
  );

/** Independent open-rectangle segment test, including diagonal curve samples. */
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
  return upper - lower > 1e-8;
}
function expectClear(connector: FamilyConnector, nodes: MapNode[]): void {
  const points = connector.controls
    ? Array.from({ length: 257 }, (_, index) => {
        const t = index / 256;
        const u = 1 - t;
        const [a, d] = connector.points;
        const [b, c] = connector.controls!;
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
    : connector.points;
  for (let index = 1; index < points.length; index += 1) {
    for (const card of nodes) {
      expect(
        entersCard(points[index - 1], points[index], card),
        `${connector.id} enters ${card.person.id}`
      ).toBe(false);
    }
  }
}
function expectCoverage(connectors: FamilyConnector[], edges: MapEdge[]): void {
  expect(ids(connectors.flatMap(connector => connector.edgeIds))).toEqual(
    ids(edges.map(edge => edge.id))
  );
  expect(
    ids(
      connectors
        .filter(connector => connector.kind === "parent")
        .flatMap(connector => connector.edgeIds)
    )
  ).toEqual(
    ids(edges.filter(edge => edge.kind === "parent").map(edge => edge.id))
  );
}

// A rail is a family-owned bar split into non-overlapping highlight intervals,
// not a duplicate full bar for each parent assertion or each child.
describe("shared family connectors", () => {
  it("groups the actual twenty William + Matilda assertions into one trunk and sibling rail", () => {
    const map = context();
    const connectors = buildFamilyConnectors(map.nodes, map.edges);
    const rootEdges = map.edges.filter(
      edge =>
        edge.kind === "parent" &&
        ["william-i", "matilda-of-flanders"].includes(edge.from)
    );
    expect(rootEdges).toHaveLength(20);
    const root = familyForChild(connectors, "adela-of-normandy");
    expect(matching(root, "trunk")).toHaveLength(1);
    expect(matching(root, "trunk")[0].edgeIds).toEqual(
      ids(rootEdges.map(edge => edge.id))
    );
    expect(matching(root, "child-drop")).toHaveLength(10);
    const rail = matching(root, "sibling-rail");
    expect(rail.length).toBeGreaterThan(0);
    expect(new Set(rail.map(connector => connector.familyKey)).size).toBe(1);
    expect(
      new Set(rail.flatMap(connector => connector.points.map(point => point.y)))
        .size
    ).toBe(1);
    const intervals = rail
      .map(connector => [connector.points[0].x, connector.points[1].x])
      .sort((a, b) => a[0] - b[0]);
    intervals
      .slice(1)
      .forEach((interval, index) =>
        expect(interval[0]).toBe(intervals[index][1])
      );
    root.forEach(connector => expect(connector.path).not.toContain(" C"));
    expect(matching(connectors, "fallback")).toHaveLength(0);
    expectCoverage(connectors, map.edges);
  });

  it("keeps Adela → Stephen entirely independent of Henry's different child family", () => {
    // The exact historical single-parent family is preserved; new two-parent/sibling coverage is tested separately.
    const map = context("seed-v3-75.csv");
    const connectors = buildFamilyConnectors(map.nodes, map.edges);
    const adela = familyForChild(connectors, "stephen");
    const henry = familyForChild(connectors, "empress-matilda");
    const assertion = map.edges.find(
      edge => edge.from === "adela-of-normandy" && edge.to === "stephen"
    )!;
    expect(adela.length).toBeGreaterThan(0);
    expect(adela[0].familyKey).not.toBe(henry[0].familyKey);
    adela.forEach(connector => {
      expect(connector.edgeIds).toEqual([assertion.id]);
      expect(connector.personIds).not.toContain("henry-i");
      henry.forEach(other =>
        expect(horizontalOverlap(connector, other)).toBe(false)
      );
    });
    henry.forEach(connector =>
      expect(connector.edgeIds).not.toContain(assertion.id)
    );
  });

  it("does not cross any card interior in the actual William-Stephen context", () => {
    const map = context();
    buildFamilyConnectors(map.nodes, map.edges).forEach(connector =>
      expectClear(connector, map.nodes)
    );
  });

  it("starts a single-parent family at bottom center and uses separate top-center child drops", () => {
    const nodes = [
      node("p", 300, 100, 0),
      node("a", 100, 300, 1),
      node("b", 500, 300, 1),
    ];
    const edges = [parent("p", "a"), parent("p", "b")];
    const connectors = buildFamilyConnectors(nodes, edges);
    expect(matching(connectors, "trunk")[0].points[0]).toEqual({
      x: 395,
      y: 178,
    });
    expect(matching(connectors, "child-drop")).toHaveLength(2);
    for (const child of nodes.slice(1)) {
      const [drop] = matching(connectors, "child-drop").filter(connector =>
        connector.personIds.includes(child.person.id)
      );
      expect(drop.points.at(-1)).toEqual({
        x: child.x + child.width / 2,
        y: child.y,
      });
      expect(drop.edgeIds).toEqual([parent("p", child.person.id).id]);
    }
    connectors.forEach(connector => expectClear(connector, nodes));
    expectCoverage(connectors, edges);
  });

  it.each(["marriage", "coparent"] as const)(
    "uses the midpoint of an existing adjacent %s gap connector",
    kind => {
      const nodes = [
        node("p", 100, 100, 0),
        node("q", 314, 100, 0),
        node("c", 250, 300, 1),
      ];
      const link = partner("p", "q", kind);
      const edges = [parent("p", "c"), parent("q", "c"), link];
      const connectors = buildFamilyConnectors(nodes, edges);
      expect(matching(connectors, "trunk")[0].points[0]).toEqual({
        x: 302,
        y: 139,
      });
      expect(matching(connectors, "parent-rail")).toHaveLength(0);
      expect(matching(connectors, "trunk")[0].junctions).toEqual([
        { x: 302, y: 139 },
      ]);
      const relationship = matching(connectors, "relationship")[0];
      expect(relationship.points).toEqual([
        { x: 290, y: 139 },
        { x: 314, y: 139 },
      ]);
      expect(relationship.edge).toBe(link);
      expect(relationship.kind).toBe(kind);
      expect(
        connectors.filter(connector => connector.kind !== "parent")
      ).toHaveLength(1);
      connectors.forEach(connector => expectClear(connector, nodes));
    }
  );

  it("does not invent marriage or a partner gap when two adjacent parents merely share a child", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("q", 314, 100, 0),
      node("c", 250, 300, 1),
    ];
    const edges = [parent("p", "c"), parent("q", "c")];
    const connectors = buildFamilyConnectors(nodes, edges);
    expect(connectors.every(connector => connector.kind === "parent")).toBe(
      true
    );
    const rail = matching(connectors, "parent-rail")[0];
    expect(rail.points[0].y).toBeGreaterThan(178);
    expect(matching(connectors, "parent-drop")).toHaveLength(2);
    expect(matching(connectors, "trunk")[0].points[0].y).toBe(rail.points[0].y);
    expectCoverage(connectors, edges);
  });

  it.each([2, 3])(
    "joins %i wider same-row parents below cards, not through their interiors",
    count => {
      const nodes = [
        ...Array.from({ length: count }, (_, i) =>
          node(`p${i}`, 100 + i * 400, 100, 0)
        ),
        node("c", 300, 300, 1),
        node("d", 700, 300, 1),
      ];
      const edges = nodes
        .slice(0, count)
        .flatMap(p => [parent(p.person.id, "c"), parent(p.person.id, "d")]);
      const connectors = buildFamilyConnectors(nodes, edges);
      const [rail] = matching(connectors, "parent-rail");
      expect(rail).toBeDefined();
      expect(rail.points[0].y).toBeGreaterThan(178);
      expect(matching(connectors, "parent-drop")).toHaveLength(count);
      matching(connectors, "parent-drop").forEach(drop => {
        const original = nodes.find(
          n =>
            n.person.id ===
            drop.edgeIds.map(id => edges.find(edge => edge.id === id)!)[0].from
        )!;
        expect(drop.points[0]).toEqual({
          x: original.x + original.width / 2,
          y: original.y + original.height,
        });
      });
      expect(matching(connectors, "fallback")).toHaveLength(0);
      connectors.forEach(connector => expectClear(connector, nodes));
      expectCoverage(connectors, edges);
    }
  );

  it("groups siblings by the exact full parent set, not any overlapping single parent", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("q", 500, 100, 0),
      node("r", 900, 100, 0),
      node("a", 100, 300, 1),
      node("b", 314, 300, 1),
      node("c", 528, 300, 1),
      node("d", 742, 300, 1),
    ];
    const edges = [
      parent("p", "a"),
      parent("q", "a"),
      parent("q", "b"),
      parent("p", "b"),
      parent("p", "c"),
      parent("r", "c"),
      parent("p", "d"),
    ];
    const connectors = buildFamilyConnectors(nodes, edges);
    const a = familyForChild(connectors, "a");
    const b = familyForChild(connectors, "b");
    const c = familyForChild(connectors, "c");
    const d = familyForChild(connectors, "d");
    expect(a[0].familyKey).toBe(b[0].familyKey);
    expect(new Set([a[0].familyKey, c[0].familyKey, d[0].familyKey]).size).toBe(
      3
    );
    expect(matching(connectors, "trunk")).toHaveLength(3);
    expectCoverage(connectors, edges);
  });

  it("separates children with the same parents but different generations", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("a", 100, 300, 1),
      node("b", 500, 500, 2),
    ];
    const edges = [parent("p", "a"), parent("p", "b")];
    const connectors = buildFamilyConnectors(nodes, edges);
    expect(matching(connectors, "trunk")).toHaveLength(1);
    expect(
      matching(connectors, "fallback").map(connector => connector.edgeIds)
    ).toEqual([[edges[1].id]]);
    matching(connectors, "trunk").forEach(connector =>
      expect(connector.edgeIds).not.toContain(edges[1].id)
    );
    expectCoverage(connectors, edges);
  });

  it("uses stable different lanes for interleaved unrelated sibling groups", () => {
    const nodes = [
      node("p", 300, 100, 0),
      node("q", 700, 100, 0),
      node("a", 100, 300, 1),
      node("b", 314, 300, 1),
      node("c", 528, 300, 1),
      node("d", 742, 300, 1),
    ];
    const edges = [
      parent("p", "a"),
      parent("q", "b"),
      parent("p", "d"),
      parent("q", "c"),
    ];
    const connectors = buildFamilyConnectors(nodes, edges);
    const rails = matching(connectors, "sibling-rail");
    expect(new Set(rails.map(connector => connector.familyKey)).size).toBe(2);
    rails.forEach((rail, index) =>
      rails
        .slice(index + 1)
        .forEach(other => expect(horizontalOverlap(rail, other)).toBe(false))
    );
    const normalized = (values: FamilyConnector[]) =>
      [...values].sort((a, b) => a.id.localeCompare(b.id));
    expect(
      normalized(
        buildFamilyConnectors([...nodes].reverse(), [...edges].reverse())
      )
    ).toEqual(normalized(connectors));
    connectors.forEach(connector => expectClear(connector, nodes));
  });

  it("attributes each sibling rail interval only to child routes that actually traverse it", () => {
    const nodes = [
      node("p", 0, 100, 0),
      node("q", -214, 100, 0),
      node("adela", 0, 300, 1),
      node("next", 214, 300, 1),
      node("last", 428, 300, 1),
    ];
    const children = ["adela", "next", "last"];
    const assertions = children.flatMap(child => [
      parent("p", child),
      parent("q", child),
    ]);
    const connectors = buildFamilyConnectors(nodes, [
      ...assertions,
      partner("q", "p"),
    ]);
    const rail = matching(connectors, "sibling-rail");
    expect(
      rail.map(connector => connector.points.map(point => point.x))
    ).toEqual([
      [-12, 95],
      [95, 309],
      [309, 523],
    ]);
    expect(rail[0].edgeIds).toEqual(ids(assertions.map(edge => edge.id)));
    expect(rail[1].edgeIds).toEqual(
      ids(assertions.filter(edge => edge.to !== "adela").map(edge => edge.id))
    );
    expect(rail[2].edgeIds).toEqual(
      ids(assertions.filter(edge => edge.to === "last").map(edge => edge.id))
    );
    const selected = parent("p", "adela").id;
    expect(
      rail.filter(connector => connector.edgeIds.includes(selected))
    ).toHaveLength(1);
    expect(
      rail
        .find(connector => connector.edgeIds.includes(selected))!
        .points.at(-1)!.x
    ).toBe(95);
    expect(
      matching(connectors, "child-drop").filter(connector =>
        connector.edgeIds.includes(selected)
      )
    ).toHaveLength(1);
    expect(matching(connectors, "trunk")[0].edgeIds).toContain(selected);
  });

  it("attributes rails on both sides of a central trunk without highlighting opposite-side children", () => {
    const nodes = [
      node("p", 300, 100, 0),
      node("left", 100, 300, 1),
      node("middle", 300, 300, 1),
      node("right", 500, 300, 1),
    ];
    const edges = [
      parent("p", "left"),
      parent("p", "middle"),
      parent("p", "right"),
    ];
    const connectors = buildFamilyConnectors(nodes, edges);
    const rail = matching(connectors, "sibling-rail");
    expect(rail).toHaveLength(2);
    expect(rail[0].edgeIds).toEqual([edges[0].id]);
    expect(rail[1].edgeIds).toEqual([edges[2].id]);
    expect(rail.flatMap(connector => connector.edgeIds)).not.toContain(
      edges[1].id
    );
    expectCoverage(connectors, edges);
  });

  it("emits junctions for true tee joins only, never incidental crossings", () => {
    const nodes = [
      node("p", 300, 100, 0),
      node("q", 700, 100, 0),
      node("a", 100, 300, 1),
      node("b", 314, 300, 1),
      node("c", 528, 300, 1),
      node("d", 742, 300, 1),
    ];
    const connectors = buildFamilyConnectors(nodes, [
      parent("p", "a"),
      parent("p", "d"),
      parent("q", "b"),
      parent("q", "c"),
    ]);
    const p = familyForChild(connectors, "a");
    const q = familyForChild(connectors, "b");
    const pRailY = matching(p, "sibling-rail")[0].points[0].y;
    // q's child c drop crosses p's bar at x623, but is not part of p's family.
    const qRailY = matching(q, "sibling-rail")[0].points[0].y;
    const crossing = { x: 623, y: Math.max(pRailY, qRailY) };
    const joints = connectors.flatMap(connector => connector.junctions);
    expect(joints).not.toContainEqual(crossing);
    expect(joints).toContainEqual({ x: 395, y: pRailY });
    const simple = buildFamilyConnectors(
      [node("p", 100, 100, 0), node("c", 100, 300, 1)],
      [parent("p", "c")]
    );
    expect(simple.flatMap(connector => connector.junctions)).toEqual([]);
  });

  it("checks other source cards as obstacles instead of excluding all parents", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("q", 500, 100, 0),
      node("c", 300, 300, 1),
      node("other-parent", 350, 190, 0, 190, 70),
      node("other-child", 900, 500, 2),
    ];
    const edges = [
      parent("p", "c"),
      parent("q", "c"),
      parent("other-parent", "other-child"),
    ];
    const connectors = buildFamilyConnectors(nodes, edges);
    expect(matching(connectors, "fallback").length).toBeGreaterThan(0);
    connectors.forEach(connector => expectClear(connector, nodes));
    expectCoverage(connectors, edges);
  });

  it("retains original partner gap/gutter geometry, labels once, and exact type/status/source objects", () => {
    const nodes = [
      node("a", 100, 100, 0),
      node("b", 314, 100, 0),
      node("c", 528, 100, 0),
    ];
    const edges = [
      partner("a", "b", "marriage", "annulled"),
      partner("a", "c", "coparent", "uncertain"),
    ];
    const old = routeEdges(nodes, edges);
    const connectors = buildFamilyConnectors(nodes, edges);
    expect(connectors).toHaveLength(2);
    connectors.forEach((connector, index) => {
      expect(connector.points).toEqual(old[index].points);
      expect(connector.path).toBe(old[index].path);
      expect(connector.label).toBe(old[index].label);
      expect(connector.labelX).toBe(old[index].labelX);
      expect(connector.labelY).toBe(old[index].labelY);
      expect(connector.edge).toBe(edges[index]);
      expect(connector.status).toBe(edges[index].status);
      expect(connector.kind).toBe(edges[index].kind);
      expect(connector.sources).toEqual(edges[index].sources);
    });
  });

  it.each(["william-family.csv", "william-family-marriage-example.csv"])(
    "labels only existing partners, not repeated parent qualifications in %s",
    filename => {
      const map = buildRelationshipMap(
        load(filename),
        "joan-of-kent",
        "richard-ii",
        {
          scope: "context",
          generations: 2,
          maxContext: Infinity,
        }
      );
      const connectors = buildFamilyConnectors(map.nodes, map.edges);
      expect(connectors.filter(connector => connector.label)).toHaveLength(
        map.edges.filter(edge => edge.kind !== "parent").length
      );
      expect(
        connectors
          .filter(connector => connector.kind === "parent")
          .every(connector => connector.label === "")
      ).toBe(true);
      expect(connectors.map(connector => connector.label)).not.toContain(
        "? Record qualification"
      );
      expectCoverage(connectors, map.edges);
      connectors.forEach(connector => expectClear(connector, map.nodes));
    }
  );

  it.each([
    {
      name: "long generation",
      fromY: 100,
      fromGeneration: 0,
      toY: 700,
      toGeneration: 3,
    },
    {
      name: "upward",
      fromY: 600,
      fromGeneration: 3,
      toY: 100,
      toGeneration: 0,
    },
    {
      name: "same generation",
      fromY: 300,
      fromGeneration: 1,
      toY: 300,
      toGeneration: 1,
    },
  ])(
    "retains the existing exceptional route for $name assertions, including detour vertices",
    ({ fromY, fromGeneration, toY, toGeneration }) => {
      const nodes = [
        node("p", 100, fromY, fromGeneration),
        node("c", 700, toY, toGeneration),
        node("between", 380, 300, 1, 190, 140),
      ];
      const edges = [parent("p", "c", "uncertain")];
      const [connector] = buildFamilyConnectors(nodes, edges);
      const [old] = routeEdges(nodes, edges);
      expect(connector.part).toBe("fallback");
      expect(connector.edge).toBe(edges[0]);
      expect(connector.status).toBe("uncertain");
      expect(connector.path).toBe(old.path);
      expect(connector.points).toEqual(old.points);
      expect(connector.points.length).toBeGreaterThan(2);
      expect(connector.junctions).toEqual([]);
      expect(connector.label).toBe("");
      expectClear(connector, nodes);
      expectCoverage([connector], edges);
    }
  );

  it("does not group a conflicting parent assertion into an unrelated sole-parent sibling family", () => {
    const nodes = [
      node("p", 100, 100, 0),
      node("q", 500, 500, 3),
      node("a", 100, 300, 1),
      node("b", 500, 300, 1),
    ];
    const edges = [parent("p", "a"), parent("p", "b"), parent("q", "b")];
    const connectors = buildFamilyConnectors(nodes, edges);
    expect(matching(connectors, "fallback")).toHaveLength(2);
    expect(matching(connectors, "trunk")[0].edgeIds).toEqual([edges[0].id]);
    expectCoverage(connectors, edges);
    connectors.forEach(connector => expectClear(connector, nodes));
  });

  it("preserves all inputs and identities and produces deterministic finite connector geometry", () => {
    const map = context();
    const before = JSON.stringify(map);
    const people = map.nodes.map(node => node.person);
    const connectors = buildFamilyConnectors(map.nodes, map.edges);
    expect(buildFamilyConnectors(map.nodes, map.edges)).toEqual(connectors);
    expect(JSON.stringify(map)).toBe(before);
    map.nodes.forEach((node, index) => expect(node.person).toBe(people[index]));
    expect(new Set(connectors.map(connector => connector.id)).size).toBe(
      connectors.length
    );
    connectors.forEach(connector => {
      expect(connector.edgeIds.length).toBeGreaterThan(0);
      expect(
        Number.isFinite(connector.labelX) && Number.isFinite(connector.labelY)
      ).toBe(true);
      connector.points.forEach(point =>
        expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true)
      );
      if (connector.edge) expect(map.edges).toContain(connector.edge);
      if (connector.controls) return;
      expect(connector.path).toBe(
        connector.points
          .map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`)
          .join(" ")
      );
    });
  });

  it("handles empty maps, no assertions and absent endpoints without inventing identities", () => {
    expect(buildFamilyConnectors([], [])).toEqual([]);
    expect(buildFamilyConnectors([node("p", 100, 100, 0)], [])).toEqual([]);
    expect(
      buildFamilyConnectors([node("p", 100, 100, 0)], [parent("p", "missing")])
    ).toEqual([]);
  });
});

describe("scoped recorded-family identity and parent-branch attribution", () => {
  it("does not merge half-sibling families when different recorded co-parents are outside scope", () => {
    const father = node("father", 200, 0, 0);
    const first = node("child1", 0, 198, 1);
    const second = node("child2", 428, 198, 1);
    first.person.parentIds = ["father", "mother1"];
    second.person.parentIds = ["father", "mother2"];
    const edges = [parent("father", "child1"), parent("father", "child2")];
    const connectors = buildFamilyConnectors([father, first, second], edges);
    const drops = matching(connectors, "child-drop");
    expect(drops).toHaveLength(2);
    expect(new Set(drops.map(drop => drop.familyKey)).size).toBe(2);
    expect(matching(connectors, "trunk")).toHaveLength(2);
    expect(ids(connectors.flatMap(connector => connector.edgeIds))).toEqual(
      ids(edges.map(edge => edge.id))
    );
  });

  it("highlights only the selected parent's half of a separated parent joining rail", () => {
    const first = node("A", 32, 0, 0);
    const between = node("B", 246, 0, 0);
    const second = node("M", 460, 0, 0);
    const child = node("child", 246, 198, 1);
    child.person.parentIds = ["A", "M"];
    const firstEdge = parent("A", "child");
    const secondEdge = parent("M", "child");
    const connectors = buildFamilyConnectors(
      [first, between, second, child],
      [firstEdge, secondEdge]
    );
    const rails = matching(connectors, "parent-rail");
    expect(rails).toHaveLength(2);
    expect(
      rails
        .find(rail => rail.edgeIds.includes(firstEdge.id))!
        .points.map(point => point.x)
    ).toEqual([127, 341]);
    expect(
      rails
        .find(rail => rail.edgeIds.includes(secondEdge.id))!
        .points.map(point => point.x)
    ).toEqual([341, 555]);
    expect(rails.every(rail => rail.edgeIds.length === 1)).toBe(true);
    connectors.forEach(connector =>
      expectClear(connector, [first, between, second, child])
    );
  });
});
