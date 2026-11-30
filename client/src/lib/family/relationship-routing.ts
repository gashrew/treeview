import type { MapEdge, MapNode } from "./relationships";

export interface Point {
  x: number;
  y: number;
}

export interface RoutedEdge {
  edge: MapEdge;
  path: string;
  label: string;
  labelX: number;
  labelY: number;
  /** Actual path vertices, including the exact card attachment points. */
  points: Point[];
  /** Cubic controls for a direct adjacent-generation parent path. */
  controls?: [Point, Point];
}

/** Test the open card interior, including diagonal segments (not just rails). */
function segmentHitsCard(a: Point, b: Point, card: MapNode): boolean {
  const epsilon = 1e-7;
  let enter = 0;
  let leave = 1;
  for (const [start, delta, low, high] of [
    [a.x, b.x - a.x, card.x + epsilon, card.x + card.width - epsilon],
    [a.y, b.y - a.y, card.y + epsilon, card.y + card.height - epsilon],
  ]) {
    if (delta === 0) {
      if (start < low || start > high) return false;
      continue;
    }
    const t1 = (low - start) / delta;
    const t2 = (high - start) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
    if (enter > leave) return false;
  }
  return enter <= leave;
}

function isClear(points: Point[], nodes: MapNode[]): boolean {
  return points
    .slice(1)
    .every((point, index) =>
      nodes.every(card => !segmentHitsCard(points[index], point, card))
    );
}

/** Subdivision hulls conservatively exclude every possible curve/card hit. */
function curveIsClear(
  curve: [Point, Point, Point, Point],
  nodes: MapNode[]
): boolean {
  const midpoint = (a: Point, b: Point): Point => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const misses = (
    points: [Point, Point, Point, Point],
    card: MapNode,
    depth: number
  ): boolean => {
    const minX = Math.min(...points.map(point => point.x));
    const maxX = Math.max(...points.map(point => point.x));
    const minY = Math.min(...points.map(point => point.y));
    const maxY = Math.max(...points.map(point => point.y));
    if (
      maxX <= card.x ||
      minX >= card.x + card.width ||
      maxY <= card.y ||
      minY >= card.y + card.height
    )
      return true;
    // Unresolved contact is routed around the card rather than approximated
    // with a chord that might miss the curve's excursion into its interior.
    if (depth === 0) return false;
    const [a, b, c, d] = points;
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const cd = midpoint(c, d);
    const abc = midpoint(ab, bc);
    const bcd = midpoint(bc, cd);
    const middle = midpoint(abc, bcd);
    return (
      misses([a, ab, abc, middle], card, depth - 1) &&
      misses([middle, bcd, cd, d], card, depth - 1)
    );
  };
  return nodes.every(card => misses(curve, card, 12));
}

function simplify(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && last.x === point.x && last.y === point.y) continue;
    const previous = result[result.length - 2];
    if (
      previous &&
      ((previous.x === last.x && last.x === point.x) ||
        (previous.y === last.y && last.y === point.y))
    ) {
      // Only remove a vertex when it continues in the same direction. A return
      // along a gutter must not turn into a shortcut through a card.
      const dot =
        (last.x - previous.x) * (point.x - last.x) +
        (last.y - previous.y) * (point.y - last.y);
      if (dot >= 0) result.pop();
    }
    result.push(point);
  }
  return result;
}

interface SearchEntry {
  state: number;
  cost: number;
  estimate: number;
  sequence: number;
}

/** Small deterministic priority queue for the exceptional obstacle detour. */
class SearchQueue {
  private entries: SearchEntry[] = [];
  private before(a: SearchEntry, b: SearchEntry): boolean {
    return (
      a.estimate < b.estimate ||
      (a.estimate === b.estimate && a.sequence < b.sequence)
    );
  }
  push(entry: SearchEntry): void {
    const entries = this.entries;
    entries.push(entry);
    let index = entries.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.before(entries[index], entries[parent])) break;
      [entries[index], entries[parent]] = [entries[parent], entries[index]];
      index = parent;
    }
  }
  pop(): SearchEntry | undefined {
    const entries = this.entries;
    const first = entries[0];
    const last = entries.pop();
    if (entries.length && last) {
      entries[0] = last;
      let index = 0;
      while (true) {
        let next = index;
        for (const child of [index * 2 + 1, index * 2 + 2]) {
          if (
            child < entries.length &&
            this.before(entries[child], entries[next])
          )
            next = child;
        }
        if (next === index) break;
        [entries[index], entries[next]] = [entries[next], entries[index]];
        index = next;
      }
    }
    return first;
  }
}

/**
 * A rectilinear visibility grid is needed only when a normal row gutter is
 * blocked (for example by variable-height or conflicting-generation cards).
 * Card boundaries are included as a last-resort corridor for very narrow gaps;
 * the normal candidates sit ten pixels clear of the cards. No layout changes.
 */
function orthogonalPath(start: Point, end: Point, nodes: MapNode[]): Point[] {
  if (isClear([start, { x: end.x, y: start.y }, end], nodes))
    return simplify([start, { x: end.x, y: start.y }, end]);
  if (isClear([start, { x: start.x, y: end.y }, end], nodes))
    return simplify([start, { x: start.x, y: end.y }, end]);

  const xs = [
    ...new Set([
      start.x,
      end.x,
      ...nodes.flatMap(node => [
        node.x - 10,
        node.x,
        node.x + node.width,
        node.x + node.width + 10,
      ]),
    ]),
  ].sort((a, b) => a - b);
  const ys = [
    ...new Set([
      start.y,
      end.y,
      ...nodes.flatMap(node => [
        node.y - 10,
        node.y,
        node.y + node.height,
        node.y + node.height + 10,
      ]),
    ]),
  ].sort((a, b) => a - b);
  const columns = xs.length;
  const pointAt = (index: number): Point => ({
    x: xs[index % columns],
    y: ys[Math.floor(index / columns)],
  });
  const startIndex = ys.indexOf(start.y) * columns + xs.indexOf(start.x);
  const endIndex = ys.indexOf(end.y) * columns + xs.indexOf(end.x);
  // Two states per vertex retain the incoming direction, so equal-length paths
  // prefer fewer bends instead of weaving through every grid intersection.
  const distances = new Float64Array(columns * ys.length * 2).fill(Infinity);
  const previous = new Int32Array(distances.length).fill(-1);
  const queue = new SearchQueue();
  let sequence = 0;
  const heuristic = (point: Point) =>
    Math.abs(point.x - end.x) + Math.abs(point.y - end.y);
  for (const direction of [0, 1]) {
    const state = startIndex * 2 + direction;
    distances[state] = 0;
    queue.push({
      state,
      cost: 0,
      estimate: heuristic(start),
      sequence: sequence++,
    });
  }
  const visibility = new Map<string, boolean>();
  let entry: SearchEntry | undefined;
  while ((entry = queue.pop())) {
    const { state, cost } = entry;
    if (cost !== distances[state]) continue;
    const index = Math.floor(state / 2);
    const point = pointAt(index);
    if (index === endIndex) {
      const path: Point[] = [];
      let cursor = state;
      while (cursor !== -1) {
        path.push(pointAt(Math.floor(cursor / 2)));
        cursor = previous[cursor];
      }
      return simplify(path.reverse());
    }
    const column = index % columns;
    const row = Math.floor(index / columns);
    const neighbors = [
      ...(column > 0 ? [index - 1] : []),
      ...(column + 1 < columns ? [index + 1] : []),
      ...(row > 0 ? [index - columns] : []),
      ...(row + 1 < ys.length ? [index + columns] : []),
    ];
    for (const neighbor of neighbors) {
      const next = pointAt(neighbor);
      const key = `${Math.min(index, neighbor)}:${Math.max(index, neighbor)}`;
      let clear = visibility.get(key);
      if (clear === undefined) {
        clear = isClear([point, next], nodes);
        visibility.set(key, clear);
      }
      if (!clear) continue;
      const direction = next.y === point.y ? 0 : 1;
      const nextState = neighbor * 2 + direction;
      const nextCost =
        cost +
        Math.abs(next.x - point.x) +
        Math.abs(next.y - point.y) +
        (state % 2 === direction ? 0 : 12);
      if (nextCost >= distances[nextState]) continue;
      distances[nextState] = nextCost;
      previous[nextState] = state;
      queue.push({
        state: nextState,
        cost: nextCost,
        estimate: nextCost + heuristic(next),
        sequence: sequence++,
      });
    }
  }
  // Non-overlapping cards always leave a boundary corridor to the outside.
  // Do not silently substitute a line through a card for invalid geometry.
  throw new Error(
    "Cannot route relationship through overlapping card geometry."
  );
}

/** Leave/approach the attachment vertically without crossing a nearby card. */
function portStub(point: Point, direction: -1 | 1, nodes: MapNode[]): Point {
  let distance = 10;
  for (const node of nodes) {
    if (point.x <= node.x || point.x >= node.x + node.width) continue;
    const gap =
      direction === 1 ? node.y - point.y : point.y - node.y - node.height;
    if (gap >= 0) distance = Math.min(distance, gap / 2);
  }
  return { x: point.x, y: point.y + direction * distance };
}

function externalDetour(
  start: Point,
  end: Point,
  startDirection: -1 | 1,
  side: number,
  nodes: MapNode[]
): Point[] {
  const first = portStub(start, startDirection, nodes);
  const last = portStub(end, -1, nodes);
  const firstSide = { x: side, y: first.y };
  const lastSide = { x: side, y: last.y };
  const normal = [start, first, firstSide, lastSide, last, end];
  if (isClear(normal, nodes)) return simplify(normal);
  return simplify([
    start,
    ...orthogonalPath(first, firstSide, nodes),
    lastSide,
    ...orthogonalPath(lastSide, last, nodes),
    end,
  ]);
}

/**
 * Pure display routing. Every parent assertion retains its own parent → child
 * path and independently allocated bottom/top ports; no shared parent bus is
 * inferred. Port order follows the supplied edge order, not names or CSV data.
 */
export function routeEdges(nodes: MapNode[], edges: MapEdge[]): RoutedEdge[] {
  if (!nodes.length) return [];
  const byId = new Map(nodes.map(node => [node.person.id, node]));
  const minX = Math.min(...nodes.map(node => node.x));
  const maxX = Math.max(...nodes.map(node => node.x + node.width));
  const outgoing = new Map<string, number>();
  const incoming = new Map<string, number>();
  for (const edge of edges) {
    if (edge.kind !== "parent" || !byId.has(edge.from) || !byId.has(edge.to))
      continue;
    outgoing.set(edge.from, (outgoing.get(edge.from) ?? 0) + 1);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const usedOutgoing = new Map<string, number>();
  const usedIncoming = new Map<string, number>();
  const port = (
    node: MapNode,
    counts: Map<string, number>,
    used: Map<string, number>
  ) => {
    const id = node.person.id;
    const index = used.get(id) ?? 0;
    used.set(id, index + 1);
    const margin = Math.min(16, node.width / 4);
    return (
      node.x +
      margin +
      ((node.width - margin * 2) * (index + 1)) / ((counts.get(id) ?? 1) + 1)
    );
  };
  const rowLanes = new Map<number, number>();
  const routed: RoutedEdge[] = edges.flatMap(edge => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) return [];
    const laneKey = Math.min(from.y, to.y);
    const lane = rowLanes.get(laneKey) ?? 0;
    rowLanes.set(laneKey, lane + 1);
    const laneOffset = 22 + (lane % 4) * 20;
    const fromCenter = from.x + from.width / 2;
    const toCenter = to.x + to.width / 2;
    let points: Point[];
    let controls: [Point, Point] | undefined;
    let labelX: number;
    let labelY: number;
    let label = "";
    if (edge.kind === "parent") {
      const start = {
        x: port(from, outgoing, usedOutgoing),
        y: from.y + from.height,
      };
      const end = { x: port(to, incoming, usedIncoming), y: to.y };
      // A gentle, genuinely non-collinear curve avoids shared rails and stays
      // distinguishable even when the two allocated ports happen to align.
      // Its monotone Y controls keep it entirely within the inter-row gap.
      const adjacent = to.generation === from.generation + 1 && end.y > start.y;
      const bow = (lane % 2 === 0 ? 1 : -1) * (8 + (lane % 3) * 2);
      const candidate: [Point, Point] = [
        {
          x: start.x + (end.x - start.x) / 3 + bow,
          y: start.y + (end.y - start.y) / 3,
        },
        {
          x: start.x + ((end.x - start.x) * 2) / 3 + bow,
          y: start.y + ((end.y - start.y) * 2) / 3,
        },
      ];
      points = [start, end];
      if (adjacent && curveIsClear([start, ...candidate, end], nodes)) {
        controls = candidate;
      } else {
        const left = minX - 28 - lane * 12;
        const right = maxX + 28 + lane * 12;
        const useLeft = (start.x + end.x) / 2 <= (minX + maxX) / 2 && left >= 8;
        points = externalDetour(start, end, 1, useLeft ? left : right, nodes);
      }
      const middle = points[Math.floor(points.length / 2)];
      const before = points[Math.max(0, Math.floor(points.length / 2) - 1)];
      labelX = (before.x + middle.x) / 2;
      labelY = (before.y + middle.y) / 2 - 6;
      if (edge.status === "uncertain") label = "? Record qualification";
    } else {
      label =
        edge.kind === "coparent"
          ? "Shared parenthood"
          : edge.status === "annulled"
            ? "Marriage · annulled"
            : edge.status === "uncertain"
              ? "? Marriage · uncertain"
              : "Recorded marriage";
      const gutterY = Math.min(from.y, to.y) - laneOffset;
      const left = from.x <= to.x ? from : to;
      const right = left === from ? to : from;
      const adjacent = from.y === to.y && right.x - left.x - left.width <= 40;
      // Preserve gap connections for adjacent partners and row-gutter routing
      // for wider marriage/co-parent links, rather than applying parent ports.
      points = adjacent
        ? [
            { x: left.x + left.width, y: left.y + left.height / 2 },
            { x: right.x, y: right.y + right.height / 2 },
          ]
        : [
            { x: fromCenter, y: from.y },
            { x: fromCenter, y: gutterY },
            { x: toCenter, y: gutterY },
            { x: toCenter, y: to.y },
          ];
      labelX = (fromCenter + toCenter) / 2;
      labelY = gutterY - 6;
      if (!isClear(points, nodes)) {
        const useLeft = (fromCenter + toCenter) / 2 <= (minX + maxX) / 2;
        const side = useLeft
          ? minX - 28 - (lane % 5) * 12
          : maxX + 28 + (lane % 5) * 12;
        points = externalDetour(
          { x: fromCenter, y: from.y },
          { x: toCenter, y: to.y },
          -1,
          side,
          nodes
        );
        labelX = (side + toCenter) / 2;
        labelY = to.y - 16;
      }
    }
    if (label) {
      const halfWidth = label.length * 2.9 + 8;
      const overlapsLabel = (x: number, y: number) =>
        nodes.some(
          node =>
            x + halfWidth > node.x &&
            x - halfWidth < node.x + node.width &&
            y + 5 > node.y &&
            y - 12 < node.y + node.height
        );
      if (overlapsLabel(labelX, labelY)) {
        labelX = minX - 78;
        labelY = Math.min(from.y, to.y) - 6;
      }
    }
    return [
      {
        edge,
        path: controls
          ? `M${points[0].x},${points[0].y} C${controls[0].x},${controls[0].y} ${controls[1].x},${controls[1].y} ${points[1].x},${points[1].y}`
          : points
              .map(
                (point, index) => `${index ? "L" : "M"}${point.x},${point.y}`
              )
              .join(" "),
        label,
        labelX,
        labelY,
        points,
        ...(controls ? { controls } : {}),
      },
    ];
  });

  // Reserve the same label lanes across every relationship type. Marriage
  // labels stay closest to their lines; parent qualifications then use the
  // remaining gutters rather than obscuring a marriage or another annotation.
  interface LabelBox {
    left: number;
    right: number;
    top: number;
    bottom: number;
  }
  const occupied: LabelBox[] = [];
  const overlaps = (a: LabelBox, b: LabelBox) =>
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top;
  const priority = (edge: MapEdge) =>
    edge.kind === "marriage" ? 0 : edge.kind === "coparent" ? 1 : 2;
  const labels = routed
    .filter(route => route.label)
    .sort((a, b) => priority(a.edge) - priority(b.edge));
  for (const route of labels) {
    const halfWidth = route.label.length * 2.9 + 8;
    const boxAt = (x: number, y: number): LabelBox => ({
      left: x - halfWidth,
      right: x + halfWidth,
      top: y - 12,
      bottom: y + 5,
    });
    const fits = (box: LabelBox) =>
      box.left >= 8 &&
      box.top >= 8 &&
      !occupied.some(other => overlaps(box, other)) &&
      !nodes.some(node =>
        overlaps(box, {
          left: node.x,
          right: node.x + node.width,
          top: node.y,
          bottom: node.y + node.height,
        })
      );
    const preferredY = route.labelY;
    let placed = false;
    for (const offset of [0, -20, 20, -40, 40, -60, 60]) {
      const candidate = boxAt(route.labelX, preferredY + offset);
      if (!fits(candidate)) continue;
      route.labelY = preferredY + offset;
      occupied.push(candidate);
      placed = true;
      break;
    }
    if (placed) continue;
    route.labelX =
      minX >= halfWidth * 2 + 32
        ? minX - halfWidth - 16
        : maxX + halfWidth + 16;
    route.labelY = Math.max(20, preferredY);
    while (!fits(boxAt(route.labelX, route.labelY))) route.labelY += 20;
    occupied.push(boxAt(route.labelX, route.labelY));
  }
  return routed;
}
