import type { MapEdge, MapNode } from "./relationships";

export interface MapFrame {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Frame the selected route and its direct partner blocks, not every sibling.
 * This changes only the camera: the selected-scope graph is never truncated.
 */
export function connectionFrame(
  nodes: MapNode[],
  edges: MapEdge[]
): MapFrame | undefined {
  const route = new Set(
    nodes.filter(node => node.onPath).map(node => node.person.id)
  );
  if (!route.size) return undefined;
  const included = new Set(route);
  for (const edge of edges) {
    if (
      edge.kind !== "parent" &&
      (route.has(edge.from) || route.has(edge.to))
    ) {
      included.add(edge.from);
      included.add(edge.to);
    }
  }
  const framed = nodes.filter(node => included.has(node.person.id));
  return {
    left: Math.max(0, Math.min(...framed.map(node => node.x)) - 42),
    top: Math.max(0, Math.min(...framed.map(node => node.y)) - 28),
    right: Math.max(...framed.map(node => node.x + node.width)) + 160,
    bottom: Math.max(...framed.map(node => node.y + node.height)) + 28,
  };
}

/** Long lineages start at a readable scale and remain scrollable. Explicit
 * overview fitting is separate and may use the application's minimum zoom.
 */
export function connectionZoom(
  frame: MapFrame,
  viewportWidth: number,
  viewportHeight: number
): number {
  const horizontal =
    Math.max(0, viewportWidth - 24) / (frame.right - frame.left);
  const vertical =
    Math.max(0, viewportHeight - 24) / (frame.bottom - frame.top);
  return Math.max(0.15, Math.min(1, horizontal, Math.max(0.75, vertical)));
}
