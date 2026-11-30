import type { MapEdge, MapNode } from "./relationships";
import {
  routeEdges,
  type Point,
  type RoutedEdge,
} from "./relationship-routing";

export type { Point } from "./relationship-routing";

export interface FamilyConnector {
  id: string;
  /** Actual graph assertions represented by this segment, never inferred edges. */
  edgeIds: string[];
  personIds: string[];
  kind: MapEdge["kind"];
  status: MapEdge["status"];
  path: string;
  label: string;
  labelX: number;
  labelY: number;
  points: Point[];
  /** Only genuine family joins; incidental line crossings are not joins. */
  junctions: Point[];
  sources?: string[];
  /** Original assertion for partner links and individual exceptional routes. */
  edge?: MapEdge;
  familyKey?: string;
  part:
    | "trunk"
    | "sibling-rail"
    | "child-drop"
    | "parent-rail"
    | "parent-drop"
    | "relationship"
    | "fallback";
  /** Preserved only if the existing exceptional router returns a curve. */
  controls?: [Point, Point];
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const unique = (values: string[]) => [...new Set(values)].sort(compare);
const center = (node: MapNode) => node.x + node.width / 2;
const bottom = (node: MapNode) => node.y + node.height;
const pairKey = (a: string, b: string) => JSON.stringify(unique([a, b]));

interface Family {
  key: string;
  parents: MapNode[];
  children: MapNode[];
  edges: MapEdge[];
}
interface Rail {
  left: number;
  right: number;
  y: number;
}

/** Check all card interiors, including source/target cards, not just strangers. */
function segmentHitsCard(a: Point, b: Point, card: MapNode): boolean {
  let enter = 0;
  let leave = 1;
  const epsilon = 1e-7;
  for (const [start, delta, low, high] of [
    [a.x, b.x - a.x, card.x + epsilon, card.x + card.width - epsilon],
    [a.y, b.y - a.y, card.y + epsilon, bottom(card) - epsilon],
  ]) {
    if (delta === 0) {
      if (start < low || start > high) return false;
    } else {
      const first = (low - start) / delta;
      const second = (high - start) / delta;
      enter = Math.max(enter, Math.min(first, second));
      leave = Math.min(leave, Math.max(first, second));
      if (enter > leave) return false;
    }
  }
  return enter <= leave;
}

function clear(points: Point[], nodes: MapNode[]): boolean {
  return points
    .slice(1)
    .every((point, index) =>
      nodes.every(card => !segmentHitsCard(points[index], point, card))
    );
}

function horizontalRails(connectors: FamilyConnector[]): Rail[] {
  return connectors.flatMap(connector =>
    connector.points.slice(1).flatMap((point, index) => {
      const before = connector.points[index];
      return before.y === point.y && before.x !== point.x
        ? [
            {
              left: Math.min(before.x, point.x),
              right: Math.max(before.x, point.x),
              y: point.y,
            },
          ]
        : [];
    })
  );
}

/** A bounded set of gutter lanes, tried nearest the preferred height first. */
function laneYs(low: number, high: number, preferred: number): number[] {
  if (high < low) return [];
  const count = Math.min(64, Math.floor((high - low) / 12) + 1);
  return [
    ...new Set([
      Math.max(low, Math.min(high, preferred)),
      ...Array.from({ length: count }, (_, index) => low + index * 12),
      high,
    ]),
  ].sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
}

function compatible(rails: Rail[], occupied: Rail[]): boolean {
  return rails.every(rail =>
    occupied.every(
      other =>
        Math.min(rail.right, other.right) <= Math.max(rail.left, other.left) ||
        Math.abs(rail.y - other.y) >= 10
    )
  );
}

function statusOf(edges: MapEdge[]): MapEdge["status"] {
  return edges.some(edge => edge.status === "uncertain")
    ? "uncertain"
    : edges.some(edge => edge.status === "annulled")
      ? "annulled"
      : "recorded";
}

function segment(
  family: Family,
  part: FamilyConnector["part"],
  suffix: string,
  points: Point[],
  edges = family.edges,
  junctions: Point[] = []
): FamilyConnector {
  return {
    id: `family:${family.key}:${part}${suffix ? `:${suffix}` : ""}`,
    familyKey: family.key,
    part,
    edgeIds: unique(edges.map(edge => edge.id)),
    personIds: unique(edges.flatMap(edge => [edge.from, edge.to])),
    kind: "parent",
    status: statusOf(edges),
    sources: unique(edges.flatMap(edge => edge.sources)),
    path: points
      .map((point, index) => `${index ? "L" : "M"}${point.x},${point.y}`)
      .join(" "),
    label: "",
    labelX: points[0].x,
    labelY: points[0].y,
    points,
    junctions,
    ...(edges.length === 1 ? { edge: edges[0] } : {}),
  };
}

/** Count actual incident directions at rail ports; bends/endpoints get no dot. */
function railJunctions(
  left: number,
  right: number,
  y: number,
  up: number[],
  down: number[]
): Point[] {
  return [...new Set([...up, ...down])]
    .sort((a, b) => a - b)
    .flatMap(x => {
      const degree =
        Number(x > left) +
        Number(x < right) +
        Number(up.includes(x)) +
        Number(down.includes(x));
      return degree >= 3 ? [{ x, y }] : [];
    });
}

function sharedSegments(
  family: Family,
  railY: number,
  start: Point,
  parentRailY?: number
): FamilyConnector[] {
  const { parents, children, edges } = family;
  const childXs = children.map(center);
  const left = Math.min(start.x, ...childXs);
  const right = Math.max(start.x, ...childXs);
  const result: FamilyConnector[] = [];
  if (parentRailY !== undefined) {
    const parentXs = parents.map(center);
    const parentLeft = Math.min(...parentXs);
    const parentRight = Math.max(...parentXs);
    for (const parent of parents) {
      result.push(
        segment(
          family,
          "parent-drop",
          JSON.stringify(parent.person.id),
          [
            { x: center(parent), y: bottom(parent) },
            { x: center(parent), y: parentRailY },
          ],
          edges.filter(edge => edge.from === parent.person.id)
        )
      );
    }
    const parentPorts = [...new Set([start.x, ...parentXs])].sort(
      (a, b) => a - b
    );
    const parentJoints = railJunctions(
      parentLeft,
      parentRight,
      parentRailY,
      parentXs,
      [start.x]
    );
    for (let index = 1; index < parentPorts.length; index += 1) {
      const from = parentPorts[index - 1];
      const to = parentPorts[index];
      const traversingParents = new Set(
        parents
          .filter(
            parent =>
              Math.min(start.x, center(parent)) <= from &&
              Math.max(start.x, center(parent)) >= to
          )
          .map(parent => parent.person.id)
      );
      result.push(
        segment(
          family,
          "parent-rail",
          JSON.stringify([from, to]),
          [
            { x: from, y: parentRailY },
            { x: to, y: parentRailY },
          ],
          edges.filter(edge => traversingParents.has(edge.from)),
          parentJoints.filter(
            joint =>
              joint.x === from ||
              (index === parentPorts.length - 1 && joint.x === to)
          )
        )
      );
    }
  }
  result.push(
    segment(
      family,
      "trunk",
      "",
      [start, { x: start.x, y: railY }],
      edges,
      // A gap connector is an existing partner line, so this is a real tee.
      parentRailY === undefined && parents.length === 2 ? [start] : []
    )
  );
  // A one-child vertical family needs no zero-length horizontal bar.
  // Draw every interval exactly once. Highlight attribution stops at the actual
  // child: an assertion traverses only the intervals between its drop and stem.
  const ports = [...new Set([start.x, ...childXs])].sort((a, b) => a - b);
  const joints = railJunctions(left, right, railY, [start.x], childXs);
  for (let index = 1; index < ports.length; index += 1) {
    const from = ports[index - 1];
    const to = ports[index];
    const traversingChildren = new Set(
      children
        .filter(
          child =>
            Math.min(start.x, center(child)) <= from &&
            Math.max(start.x, center(child)) >= to
        )
        .map(child => child.person.id)
    );
    result.push(
      segment(
        family,
        "sibling-rail",
        JSON.stringify([from, to]),
        [
          { x: from, y: railY },
          { x: to, y: railY },
        ],
        edges.filter(edge => traversingChildren.has(edge.to)),
        joints.filter(
          joint =>
            joint.x === from || (index === ports.length - 1 && joint.x === to)
        )
      )
    );
  }
  for (const child of children) {
    result.push(
      segment(
        family,
        "child-drop",
        JSON.stringify(child.person.id),
        [
          { x: center(child), y: railY },
          { x: center(child), y: child.y },
        ],
        edges.filter(edge => edge.to === child.person.id)
      )
    );
  }
  return result;
}

function fromRoute(
  route: RoutedEdge,
  part: "relationship" | "fallback"
): FamilyConnector {
  return {
    id: `${part}:${route.edge.id}`,
    part,
    edgeIds: [route.edge.id],
    personIds: unique([route.edge.from, route.edge.to]),
    kind: route.edge.kind,
    status: route.edge.status,
    sources: [...route.edge.sources],
    edge: route.edge,
    path: route.path,
    label: part === "fallback" ? "" : route.label,
    labelX: route.labelX,
    labelY: route.labelY,
    points: route.points,
    junctions: [],
    ...(route.controls ? { controls: route.controls } : {}),
  };
}

/**
 * Display-only family grouping. Complete recorded parent sets plus child generation
 * define siblings; neither names, notes nor a shared single parent merge families.
 * Only clear adjacent-generation families use rails. Exceptional assertions keep
 * the existing obstacle router; no node, source record or graph edge is modified.
 */
export function buildFamilyConnectors(
  nodes: MapNode[],
  edges: MapEdge[]
): FamilyConnector[] {
  if (!nodes.length) return [];
  const byId = new Map(nodes.map(node => [node.person.id, node]));
  const included = edges.filter(
    edge => byId.has(edge.from) && byId.has(edge.to)
  );
  const partnerEdges = included.filter(edge => edge.kind !== "parent");
  const partnerRoutes = routeEdges(nodes, partnerEdges);
  const partners = new Map<string, RoutedEdge[]>();
  for (const route of partnerRoutes) {
    const key = pairKey(route.edge.from, route.edge.to);
    partners.set(key, [...(partners.get(key) ?? []), route]);
  }
  const incoming = new Map<string, MapEdge[]>();
  for (const edge of included) {
    if (edge.kind !== "parent") continue;
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge]);
  }
  const families = new Map<string, Family>();
  for (const [childId, assertions] of incoming) {
    const child = byId.get(childId)!;
    const parentIds = unique(assertions.map(edge => edge.from));
    // Hidden or unresolved co-parents still distinguish recorded families.
    // Geometry uses only included parent nodes; identity uses the full record.
    const recordedParents = unique([...child.person.parentIds, ...parentIds]);
    const key = JSON.stringify([child.generation, recordedParents]);
    const family = families.get(key) ?? {
      key,
      parents: parentIds.map(id => byId.get(id)!),
      children: [],
      edges: [],
    };
    family.children.push(child);
    family.edges.push(...assertions);
    families.set(key, family);
  }

  const result = partnerRoutes.map(route => fromRoute(route, "relationship"));
  const occupied: Rail[] = [];
  const fallback: MapEdge[] = [];
  // Stable keys own lane priority, independent of edge/node insertion order.
  for (const family of [...families.values()].sort((a, b) =>
    compare(a.key, b.key)
  )) {
    const { parents, children } = family;
    children.sort(
      (a, b) => center(a) - center(b) || compare(a.person.id, b.person.id)
    );
    family.edges.sort((a, b) => compare(a.id, b.id));
    const parentBottom = Math.max(...parents.map(bottom));
    const childTop = Math.min(...children.map(child => child.y));
    const normal =
      parents.every(
        parent =>
          parent.generation + 1 === children[0].generation &&
          parent.y === parents[0].y
      ) &&
      children.every(child => child.y === children[0].y) &&
      childTop > parentBottom + 24;
    if (!normal) {
      fallback.push(...family.edges);
      continue;
    }

    let gapStart: Point | undefined;
    if (parents.length === 2) {
      const [left, right] = [...parents].sort((a, b) => a.x - b.x);
      const gap = right.x - left.x - left.width;
      const route = partners
        .get(pairKey(left.person.id, right.person.id))
        ?.find(
          route =>
            route.points.length === 2 &&
            route.points[0].x === left.x + left.width &&
            route.points[1].x === right.x
        );
      if (gap > 0 && gap <= 40 && route)
        gapStart = {
          x: (route.points[0].x + route.points[1].x) / 2,
          y: (route.points[0].y + route.points[1].y) / 2,
        };
    }
    const low = parentBottom + 12;
    const high = childTop - 12;
    const stemX =
      parents.reduce((sum, parent) => sum + center(parent), 0) / parents.length;
    const siblingYs = laneYs(low, high, low + (high - low) * 0.65);
    let planned: FamilyConnector[] | undefined;
    // Try the real partner gap first, otherwise join bottom-center parent ports
    // below the cards. This also handles >2 parents without inventing a spouse.
    for (const useGap of gapStart ? [true, false] : [false]) {
      for (const railY of siblingYs) {
        const joining = parents.length > 1 && !useGap;
        const parentYs = joining
          ? laneYs(low, railY - 12, low + 8)
          : [undefined];
        for (const parentY of parentYs) {
          const start = useGap
            ? gapStart!
            : {
                x: parents.length === 1 ? center(parents[0]) : stemX,
                y: parentY ?? parentBottom,
              };
          const candidate = sharedSegments(family, railY, start, parentY);
          if (
            !compatible(horizontalRails(candidate), occupied) ||
            !candidate.every(connector => clear(connector.points, nodes))
          )
            continue;
          planned = candidate;
          break;
        }
        if (planned) break;
      }
      if (planned) break;
    }
    if (planned) {
      result.push(...planned);
      occupied.push(...horizontalRails(planned));
    } else fallback.push(...family.edges);
  }
  // Parent record qualifications stay on cards/details, including fallbacks.
  const fallbackEdges = fallback.sort((a, b) => compare(a.id, b.id));
  result.push(
    ...routeEdges(nodes, fallbackEdges).map(route =>
      fromRoute(route, "fallback")
    )
  );
  return result;
}
