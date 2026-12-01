import { parentEdgeStatus } from "./pack";
import type { Person } from "./data";

export type MapScope = "connection" | "line" | "lines" | "context" | "all";
export interface MapOptions {
  scope: MapScope;
  generations: number;
  maxContext?: number;
}
export interface MapNode {
  person: Person;
  x: number;
  y: number;
  width: number;
  height: number;
  generation: number;
  onPath: boolean;
}
export interface MapEdge {
  id: string;
  from: string;
  to: string;
  kind: "parent" | "marriage" | "coparent";
  label: string;
  status: "recorded" | "annulled" | "uncertain";
  sources: string[];
  notes: string;
}
export interface ConnectionStep {
  from: string;
  to: string;
  kind: "parent" | "marriage";
  direction: "up" | "down" | "partner";
  label: string;
}
export interface RelationshipConnection {
  found: boolean;
  personIds: string[];
  steps: ConnectionStep[];
  summary: string;
}
export interface RelationshipMapData {
  nodes: MapNode[];
  edges: MapEdge[];
  width: number;
  height: number;
  connection: RelationshipConnection;
  warnings: string[];
  hiddenCount: number;
  /** For the "lines" scope: everyone on any line of descent, and how many lines there are. */
  lines?: DescentLines;
}

export interface DescentLines {
  personIds: string[];
  /** Nearest common ancestors the lines run from (one of A/B when one descends from the other). */
  ancestorIds: string[];
  /** Number of distinct parent-to-child routes, summed over A and B. */
  routeCount: number;
}

// Code-point ordering, not input order or the browser's locale, breaks BFS ties.
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (values: Iterable<string>): string[] =>
  [...new Set(values)].sort(compare);
const pair = (a: string, b: string): [string, string] =>
  compare(a, b) <= 0 ? [a, b] : [b, a];
const edgeId = (kind: MapEdge["kind"], a: string, b: string): string =>
  `${kind}:${JSON.stringify([a, b])}`;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function indexPeople(
  people: Person[],
  warnings: string[]
): Map<string, Person> {
  const byId = new Map<string, Person>();
  for (const person of people) {
    if (byId.has(person.id)) {
      warnings.push(
        `Duplicate person ID ${JSON.stringify(person.id)}; the first record is used in the map.`
      );
    } else byId.set(person.id, person);
  }
  return new Map(sorted(byId.keys()).map(id => [id, byId.get(id)!]));
}

interface MarriageAssertion {
  status: MapEdge["status"];
  explicitStatus: boolean;
  start: string;
  end: string;
  notes: string;
  sources: string[];
}

function marriageLinks(
  byId: Map<string, Person>,
  warnings: string[]
): MapEdge[] {
  const assertions = new Map<
    string,
    { from: string; to: string; values: MarriageAssertion[] }
  >();
  for (const person of byId.values()) {
    const rawIds: unknown = person.extra?.spouse_ids;
    if (rawIds !== undefined && typeof rawIds !== "string") {
      warnings.push(
        `Malformed spouse_ids for ${person.id}; expected pipe-separated exact IDs.`
      );
    }
    const declared = new Set(
      typeof rawIds === "string"
        ? sorted(
            rawIds
              .split(/[|;]/)
              .map(id => id.trim())
              .filter(Boolean)
          )
        : []
    );
    let details: Record<string, unknown> = {};
    const rawDetails: unknown = person.extra?.spouse_details;
    if (rawDetails !== undefined && rawDetails !== "") {
      try {
        if (typeof rawDetails !== "string")
          throw new Error("expected JSON text");
        const parsed: unknown = JSON.parse(rawDetails);
        if (!isObject(parsed))
          throw new Error("expected a JSON object keyed by spouse ID");
        details = parsed;
      } catch {
        warnings.push(
          `Malformed spouse_details for ${person.id}; expected a JSON object keyed by spouse ID. Declared spouse_ids remain usable.`
        );
      }
    }
    for (const id of sorted(Object.keys(details))) {
      if (!declared.has(id)) {
        warnings.push(
          `spouse_details for ${person.id} names undeclared spouse ${JSON.stringify(id)}; details alone do not create a marriage.`
        );
      }
    }
    for (const id of sorted(declared)) {
      if (id === person.id) {
        warnings.push(`Self-spouse declaration for ${person.id} was ignored.`);
        continue;
      }
      if (!byId.has(id)) {
        warnings.push(
          `Missing spouse ${JSON.stringify(id)} declared by ${person.id}; no person or marriage edge was invented.`
        );
        continue;
      }
      const assertion: MarriageAssertion = {
        status: "recorded",
        explicitStatus: false,
        start: "",
        end: "",
        notes: "",
        sources: [],
      };
      if (Object.hasOwn(details, id)) {
        const detail = details[id];
        if (!isObject(detail)) {
          warnings.push(
            `Malformed spouse_details entry ${person.id} / ${id}; expected an object.`
          );
        } else {
          for (const key of ["start", "end", "notes"] as const) {
            if (detail[key] === undefined) continue;
            if (typeof detail[key] === "string") assertion[key] = detail[key];
            else
              warnings.push(
                `Malformed ${key} in spouse_details ${person.id} / ${id}; expected a string.`
              );
          }
          if (detail.status !== undefined) {
            assertion.explicitStatus = true;
            if (detail.status === "married") assertion.status = "recorded";
            else if (
              detail.status === "annulled" ||
              detail.status === "uncertain"
            )
              assertion.status = detail.status;
            else {
              assertion.status = "uncertain";
              warnings.push(
                `Malformed status in spouse_details ${person.id} / ${id}; marriage is shown as uncertain.`
              );
            }
          }
          if (detail.sources !== undefined) {
            if (Array.isArray(detail.sources)) {
              assertion.sources = detail.sources.filter(
                (source): source is string => typeof source === "string"
              );
              if (assertion.sources.length !== detail.sources.length) {
                warnings.push(
                  `Malformed sources in spouse_details ${person.id} / ${id}; only string citations were retained.`
                );
              }
            } else
              warnings.push(
                `Malformed sources in spouse_details ${person.id} / ${id}; expected a string array.`
              );
          }
        }
      }
      const [from, to] = pair(person.id, id);
      const key = edgeId("marriage", from, to);
      const entry = assertions.get(key) ?? { from, to, values: [] };
      entry.values.push(assertion);
      assertions.set(key, entry);
    }
  }
  return [...assertions.entries()]
    .sort(([a], [b]) => compare(a, b))
    .map(([id, entry]) => {
      const { from, to, values } = entry;
      // A plain reciprocal declaration is not a contradiction of a qualified one.
      const statuses = new Set(
        values.filter(value => value.explicitStatus).map(value => value.status)
      );
      const starts = sorted(values.map(value => value.start).filter(Boolean));
      const ends = sorted(values.map(value => value.end).filter(Boolean));
      const conflict =
        statuses.size > 1 || starts.length > 1 || ends.length > 1;
      const annulled = statuses.has("annulled");
      const status: MapEdge["status"] =
        conflict || statuses.has("uncertain")
          ? "uncertain"
          : annulled
            ? "annulled"
            : "recorded";
      if (conflict)
        warnings.push(
          `Conflicting marriage assertions for ${from} / ${to}; all qualifications are retained and the link is uncertain.`
        );
      const qualifications = [
        ...(conflict ? ["conflicting records"] : []),
        ...(status === "uncertain" && annulled ? ["annulment reported"] : []),
        ...(starts.length ? [`start: ${starts.join(" / ")}`] : []),
        ...(ends.length ? [`end: ${ends.join(" / ")}`] : []),
      ];
      const title =
        status === "annulled"
          ? "Annulled marriage"
          : status === "uncertain"
            ? "Uncertain marriage"
            : "Marriage";
      return {
        id,
        from,
        to,
        kind: "marriage",
        status,
        label: `${title}${qualifications.length ? ` (${qualifications.join("; ")})` : ""}`,
        sources: sorted(values.flatMap(value => value.sources)),
        notes: sorted(values.map(value => value.notes).filter(Boolean)).join(
          "\n"
        ),
      };
    });
}

/** Only explicit spouse_ids create marriage links; source citations are plain text. */
export function getMarriageLinks(people: Person[]): {
  links: MapEdge[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const links = marriageLinks(indexPeople(people, warnings), warnings);
  return { links, warnings: sorted(warnings) };
}

interface Graph {
  byId: Map<string, Person>;
  parents: Map<string, string[]>;
  children: Map<string, string[]>;
  partners: Map<string, string[]>;
  adjacent: Map<string, ConnectionStep[]>;
  parentEdges: MapEdge[];
  marriages: MapEdge[];
  warnings: string[];
}

function makeGraph(people: Person[]): Graph {
  const warnings: string[] = [];
  const byId = indexPeople(people, warnings);
  const parents = new Map<string, string[]>();
  const children = new Map(sorted(byId.keys()).map(id => [id, [] as string[]]));
  const partners = new Map(sorted(byId.keys()).map(id => [id, [] as string[]]));
  const adjacent = new Map(
    sorted(byId.keys()).map(id => [id, [] as ConnectionStep[]])
  );
  const parentEdges: MapEdge[] = [];
  for (const person of byId.values()) {
    const resolved: string[] = [];
    for (const id of sorted(person.parentIds)) {
      if (id === person.id) {
        warnings.push(`Self-parent reference for ${person.id} was ignored.`);
      } else if (!byId.has(id)) {
        warnings.push(
          `Missing parent ${JSON.stringify(id)} referenced by ${person.id}; no map node was invented.`
        );
      } else {
        resolved.push(id);
        children.get(id)!.push(person.id);
        parentEdges.push({
          id: edgeId("parent", id, person.id),
          from: id,
          to: person.id,
          kind: "parent",
          label: parentEdgeStatus(person, id).label,
          status: parentEdgeStatus(person, id).uncertain ? "uncertain" : "recorded",
          sources: [...person.sources],
          notes: parentEdgeStatus(person, id).notes,
        });
        adjacent.get(id)!.push({
          from: id,
          to: person.id,
          kind: "parent",
          direction: "down",
          label: "Recorded child",
        });
        adjacent.get(person.id)!.push({
          from: person.id,
          to: id,
          kind: "parent",
          direction: "up",
          label: "Recorded parent",
        });
      }
    }
    parents.set(person.id, resolved);
  }
  const marriages = marriageLinks(byId, warnings);
  for (const edge of marriages) {
    partners.get(edge.from)!.push(edge.to);
    partners.get(edge.to)!.push(edge.from);
    adjacent.get(edge.from)!.push({
      from: edge.from,
      to: edge.to,
      kind: "marriage",
      direction: "partner",
      label: edge.label,
    });
    adjacent.get(edge.to)!.push({
      from: edge.to,
      to: edge.from,
      kind: "marriage",
      direction: "partner",
      label: edge.label,
    });
  }
  for (const entries of adjacent.values())
    entries.sort((a, b) => compare(a.to, b.to) || compare(a.kind, b.kind));
  for (const entries of partners.values()) entries.sort(compare);
  return {
    byId,
    parents,
    children,
    partners,
    adjacent,
    parentEdges,
    marriages,
    warnings,
  };
}

function connectionInGraph(
  graph: Graph,
  a: string,
  b: string
): RelationshipConnection {
  const missing = sorted([a, b].filter(id => !graph.byId.has(id)));
  if (missing.length)
    return {
      found: false,
      personIds: [],
      steps: [],
      summary: `Selected person ID${missing.length === 1 ? "" : "s"} ${missing.map(id => JSON.stringify(id)).join(", ")} not found in the loaded dataset.`,
    };
  const nameA = graph.byId.get(a)!.name;
  const nameB = graph.byId.get(b)!.name;
  if (a === b)
    return {
      found: true,
      personIds: [a],
      steps: [],
      summary: `${nameA}: both selections refer to the same person.`,
    };
  const previous = new Map<string, ConnectionStep | null>([[a, null]]);
  const queue = [a];
  for (let head = 0; head < queue.length && !previous.has(b); head += 1) {
    for (const step of graph.adjacent.get(queue[head])!) {
      if (previous.has(step.to)) continue;
      previous.set(step.to, step);
      queue.push(step.to);
    }
  }
  if (!previous.has(b))
    return {
      found: false,
      personIds: [],
      steps: [],
      summary: `No recorded connection between ${nameA} and ${nameB} in this dataset. Missing records do not establish that they are unrelated.`,
    };
  const steps: ConnectionStep[] = [];
  const personIds = [b];
  let cursor = b;
  while (cursor !== a) {
    const step = previous.get(cursor)!;
    if (!step) break;
    steps.push({ ...step });
    cursor = step.from;
    personIds.push(cursor);
  }
  steps.reverse();
  personIds.reverse();
  const marriages = steps.filter(step => step.kind === "marriage");
  let summary: string;
  if (marriages.length) {
    const qualified = marriages.some(step =>
      /annulled|uncertain|annulment/i.test(step.label)
    );
    summary = `${nameA} and ${nameB} have a recorded connection of ${steps.length} step${steps.length === 1 ? "" : "s"}, including ${marriages.length} declared marriage link${marriages.length === 1 ? "" : "s"}${qualified ? " (including annulled or uncertain marriage records)" : ""}. This route is not a claim of ancestry.`;
  } else if (steps.every(step => step.direction === "down")) {
    summary = `${nameA} is a recorded ancestor of ${nameB} (${steps.length} parent–child step${steps.length === 1 ? "" : "s"}).`;
  } else if (steps.every(step => step.direction === "up")) {
    summary = `${nameA} is a recorded descendant of ${nameB} (${steps.length} parent–child step${steps.length === 1 ? "" : "s"}).`;
  } else {
    summary = `${nameA} and ${nameB} have a recorded connection of ${steps.length} parent–child steps. This route alone does not establish a named kinship.`;
  }
  return { found: true, personIds, steps, summary };
}

/** Unbounded, iterative shortest path across actual parent links and explicit marriages. */
export function findRelationshipConnection(
  people: Person[],
  a: string,
  b: string
): RelationshipConnection {
  return connectionInGraph(makeGraph(people), a, b);
}

function expand(
  seeds: string[],
  adjacency: Map<string, string[]>,
  depth: number
): Set<string> {
  const found = new Set(seeds);
  const queue = seeds.map(id => ({ id, depth: 0 }));
  for (let head = 0; head < queue.length; head += 1) {
    const entry = queue[head];
    if (entry.depth >= depth) continue;
    for (const id of adjacency.get(entry.id) ?? []) {
      if (found.has(id)) continue;
      found.add(id);
      queue.push({ id, depth: entry.depth + 1 });
    }
  }
  return found;
}

/**
 * Every line of descent connecting a and b. If one is an ancestor of the other,
 * that is everyone who is both a descendant of the elder and an ancestor of the
 * younger. Otherwise the lines run down from their nearest common ancestors to
 * each of them. No routes are enumerated, so this stays fast however
 * intermarried the family is.
 */
export function descentLines(graph: Graph, a: string, b: string): DescentLines | undefined {
  if (!graph.byId.has(a) || !graph.byId.has(b)) return undefined;
  const ancA = expand([a], graph.parents, Infinity);
  const ancB = expand([b], graph.parents, Infinity);
  const common = [...ancA].filter(id => ancB.has(id));
  if (!common.length) return undefined;
  const commonSet = new Set(common);
  // Nearest: a common ancestor none of whose children is also a common ancestor.
  const nearest = sorted(
    common.filter(id => !(graph.children.get(id) ?? []).some(child => commonSet.has(child)))
  );
  const people = new Set<string>();
  let routeCount = 0;
  // A couple who are both nearest ancestors share the same lines; count them once.
  const counted = new Set<string>();
  for (const top of nearest) {
    const below = expand([top], graph.children, Infinity);
    const routesKey = sorted(
      (graph.children.get(top) ?? []).filter(child => ancA.has(child) || ancB.has(child))
    ).join("|");
    for (const [target, ancestors] of [[a, ancA], [b, ancB]] as const) {
      const onLine = [...below].filter(id => ancestors.has(id));
      for (const id of onLine) people.add(id);
      if (!counted.has(routesKey) && target !== top)
        routeCount += countRoutes(graph, top, target, new Set(onLine));
    }
    counted.add(routesKey);
  }
  return { personIds: sorted(people), ancestorIds: nearest, routeCount };
}

/** Number of parent→child routes from top to target, using only people in `within`. */
function countRoutes(graph: Graph, top: string, target: string, within: Set<string>): number {
  const memo = new Map<string, number>();
  const visit = (id: string): number => {
    if (id === target) return 1;
    const known = memo.get(id);
    if (known !== undefined) return known;
    memo.set(id, 0); // ancestry is acyclic; guards malformed data
    let total = 0;
    for (const child of graph.children.get(id) ?? []) if (within.has(child)) total += visit(child);
    memo.set(id, total);
    return total;
  };
  return visit(top);
}

function selectNodes(
  graph: Graph,
  core: string[],
  options: MapOptions,
  lines?: DescentLines
): { included: Set<string>; hiddenCount: number } {
  const desired = new Set(core);
  if (options.scope === "lines" && lines) for (const id of lines.personIds) desired.add(id);
  if (options.scope === "all") {
    const queue = [...core];
    for (let head = 0; head < queue.length; head += 1) {
      for (const step of graph.adjacent.get(queue[head]) ?? []) {
        if (desired.has(step.to)) continue;
        desired.add(step.to);
        queue.push(step.to);
      }
    }
  } else if (options.scope === "line" || options.scope === "lines") {
    // The line(s) plus every recorded spouse of each person on them, and the
    // other parent of each child on a line (even with no recorded marriage).
    const line = [...desired];
    for (const id of line) {
      for (const partner of graph.partners.get(id) ?? []) desired.add(partner);
      const parents = graph.parents.get(id) ?? [];
      if (parents.some(parent => line.includes(parent)))
        for (const parent of parents) desired.add(parent);
    }
  } else if (options.scope === "context") {
    const depth =
      options.generations === Infinity
        ? Infinity
        : Number.isFinite(options.generations)
          ? Math.max(0, Math.floor(options.generations))
          : 0;
    for (const id of expand(core, graph.parents, depth)) desired.add(id);
    for (const id of expand(core, graph.children, depth)) desired.add(id);
    // Complete included child families, not every family of every new partner.
    for (const id of sorted(desired)) {
      const parents = graph.parents.get(id)!;
      if (parents.some(parent => desired.has(parent))) {
        for (const parent of parents) desired.add(parent);
      }
    }
    // Partner-only closure retains multi-marriage groups without expanding their
    // ancestors/descendants outside the requested context depth.
    for (const id of expand(sorted(desired), graph.partners, Infinity))
      desired.add(id);
  }
  const limit =
    options.maxContext === Infinity
      ? Infinity
      : options.maxContext === undefined || !Number.isFinite(options.maxContext)
        ? 400
        : Math.max(0, Math.floor(options.maxContext));
  const included = new Set(core);
  // Closest actual-graph neighbors first, with deterministic equal-distance ties.
  const queue = [...core];
  const seen = new Set(core);
  for (let head = 0; head < queue.length; head += 1) {
    for (const step of graph.adjacent.get(queue[head]) ?? []) {
      if (!desired.has(step.to) || seen.has(step.to)) continue;
      seen.add(step.to);
      queue.push(step.to);
      if (included.size - core.length < limit) included.add(step.to);
    }
  }
  // Defensive completion for unusual supplied graphs; still obey the context cap.
  for (const id of sorted(desired)) {
    if (included.size - core.length >= limit) break;
    included.add(id);
  }
  return { included, hiddenCount: desired.size - included.size };
}

function coParentEdges(graph: Graph, included: Set<string>): MapEdge[] {
  const married = new Set(
    graph.marriages.map(edge => JSON.stringify(pair(edge.from, edge.to)))
  );
  const edges = new Map<string, MapEdge>();
  for (const child of graph.byId.values()) {
    if (!included.has(child.id)) continue;
    const parents = graph.parents.get(child.id)!.filter(id => included.has(id));
    for (let i = 0; i < parents.length; i += 1) {
      for (let j = i + 1; j < parents.length; j += 1) {
        const [from, to] = pair(parents[i], parents[j]);
        if (married.has(JSON.stringify([from, to]))) continue;
        const id = edgeId("coparent", from, to);
        const existing = edges.get(id);
        const note = `Recorded parents of ${child.name} (${child.id}). Shared parenthood does not establish marriage.`;
        if (existing) {
          existing.sources = sorted([...existing.sources, ...child.sources]);
          existing.notes += `\n${note}`;
        } else
          edges.set(id, {
            id,
            from,
            to,
            kind: "coparent",
            label: "Shared parenthood",
            status: "recorded",
            sources: [...child.sources],
            notes: note,
          });
      }
    }
  }
  return [...edges.values()].sort((a, b) => compare(a.id, b.id));
}

// Iterative union-find: even extremely deep genealogies do not use recursion.
class Groups {
  private roots: Map<string, string>;
  constructor(ids: Iterable<string>) {
    this.roots = new Map([...ids].map(id => [id, id]));
  }
  find(id: string): string {
    let root = id;
    while (this.roots.get(root)! !== root) root = this.roots.get(root)!;
    let current = id;
    while (current !== root) {
      const next = this.roots.get(current)!;
      this.roots.set(current, root);
      current = next;
    }
    return root;
  }
  union(a: string, b: string): void {
    const [left, right] = pair(this.find(a), this.find(b));
    this.roots.set(right, left);
  }
}

interface RankedGroups {
  acyclic: boolean;
  ranks: Map<string, number>;
}

function rankGroups(graph: Graph, groups: Groups): RankedGroups {
  const roots = sorted([...graph.byId.keys()].map(id => groups.find(id)));
  const successors = new Map(roots.map(id => [id, new Set<string>()]));
  const degree = new Map(roots.map(id => [id, 0]));
  let folded = false;
  for (const edge of graph.parentEdges) {
    const from = groups.find(edge.from);
    const to = groups.find(edge.to);
    if (from === to) {
      folded = true;
      continue;
    }
    if (successors.get(from)!.has(to)) continue;
    successors.get(from)!.add(to);
    degree.set(to, degree.get(to)! + 1);
  }
  const queue = roots.filter(id => degree.get(id) === 0);
  const ranks = new Map(roots.map(id => [id, 0]));
  for (let head = 0; head < queue.length; head += 1) {
    const from = queue[head];
    for (const to of successors.get(from)!) {
      ranks.set(to, Math.max(ranks.get(to)!, ranks.get(from)! + 1));
      degree.set(to, degree.get(to)! - 1);
      if (degree.get(to) === 0) queue.push(to);
    }
  }
  const acyclic = !folded && queue.length === roots.length;
  if (!acyclic) {
    // Raw cyclic input is normally rejected by the importer. Keep every edge
    // and give remaining identities finite distinct rows rather than hanging.
    let nextRank = 0;
    for (const rank of ranks.values()) nextRank = Math.max(nextRank, rank + 1);
    for (const id of roots) if (degree.get(id)! > 0) ranks.set(id, nextRank++);
  }
  return { acyclic, ranks };
}

function layout(
  graph: Graph,
  included: Set<string>,
  edges: MapEdge[],
  path: Set<string>,
  warnings: string[]
): Pick<RelationshipMapData, "nodes" | "width" | "height"> {
  const ids = sorted(included);
  if (!ids.length) return { nodes: [], width: 254, height: 142 };
  let groups = new Groups(graph.byId.keys());
  const base = rankGroups(graph, groups);
  const candidates = edges
    .filter(edge => edge.kind !== "parent")
    .sort(
      (a, b) =>
        (a.kind === b.kind ? 0 : a.kind === "marriage" ? -1 : 1) ||
        compare(a.id, b.id)
    );
  let ranked = base;
  if (!base.acyclic) {
    warnings.push(
      "An ancestry cycle exists in the supplied records. All resolved parent edges are retained, but a consistent ancestor-above-descendant layout is impossible; partner grouping was disabled."
    );
  } else {
    for (const edge of candidates) groups.union(edge.from, edge.to);
    ranked = rankGroups(graph, groups);
    if (!ranked.acyclic) {
      // Usually all groups are safe in one pass. Only conflicting pedigrees
      // need incremental checks against the full graph, including hidden nodes.
      groups = new Groups(graph.byId.keys());
      const accepted: MapEdge[] = [];
      for (const edge of candidates) {
        if (groups.find(edge.from) === groups.find(edge.to)) continue;
        const trial = new Groups(graph.byId.keys());
        for (const previous of accepted)
          trial.union(previous.from, previous.to);
        trial.union(edge.from, edge.to);
        if (rankGroups(graph, trial).acyclic) {
          groups = trial;
          accepted.push(edge);
        } else
          warnings.push(
            `Cannot place ${edge.from} / ${edge.to} in the same generation: ${edge.kind === "marriage" ? "partner" : "shared-parenthood"} grouping would create an ancestry cycle or fold an ancestor into a descendant. Separate ranks and all parent edges are retained.`
          );
      }
      ranked = rankGroups(graph, groups);
    }
  }
  let minimum = Infinity;
  for (const id of ids)
    minimum = Math.min(minimum, ranked.ranks.get(groups.find(id))!);
  const members = new Map<string, string[]>();
  const rows = new Map<number, string[]>();
  const generationOf = new Map<string, number>();
  for (const id of ids) {
    const group = groups.find(id);
    const generation = ranked.ranks.get(group)! - minimum;
    generationOf.set(id, generation);
    if (!members.has(group)) {
      members.set(group, []);
      const row = rows.get(generation) ?? [];
      row.push(group);
      rows.set(generation, row);
    }
    members.get(group)!.push(id);
  }
  // Place a multi-partner group's hub near its center, keeping the block intact.
  for (const [group, people] of members) {
    if (people.length < 3) continue;
    const degree = new Map(people.map(id => [id, 0]));
    for (const edge of candidates) {
      if (groups.find(edge.from) !== group || groups.find(edge.to) !== group)
        continue;
      degree.set(edge.from, degree.get(edge.from)! + 1);
      degree.set(edge.to, degree.get(edge.to)! + 1);
    }
    const hub = [...people].sort(
      (a, b) => degree.get(b)! - degree.get(a)! || compare(a, b)
    )[0];
    const others = people.filter(id => id !== hub);
    others.splice(Math.floor(people.length / 2), 0, hub);
    members.set(group, others);
  }
  const generations = [...rows.keys()].sort((a, b) => a - b);
  const centers = new Map<string, number>();
  const updateCenters = (row: string[]) => {
    let position = 0;
    for (const group of row) {
      const count = members.get(group)!.length;
      centers.set(group, position + (count - 1) / 2);
      position += count;
    }
  };
  for (const row of rows.values()) updateCenters(row);
  const upper = new Map<string, string[]>();
  const lower = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.kind !== "parent") continue;
    const from = groups.find(edge.from);
    const to = groups.find(edge.to);
    if (from === to) continue;
    upper.set(to, [...(upper.get(to) ?? []), from]);
    lower.set(from, [...(lower.get(from) ?? []), to]);
  }
  // A few deterministic barycentric sweeps reduce family-line crossings. Every
  // row is then packed into fixed-width slots, so ordering cannot cause overlap.
  for (let sweep = 0; sweep < 4; sweep += 1) {
    const neighborhood = sweep % 2 === 0 ? upper : lower;
    for (const generation of sweep % 2 === 0
      ? generations
      : [...generations].reverse()) {
      const row = rows.get(generation)!;
      const score = (group: string): number => {
        const neighbors = neighborhood.get(group) ?? [];
        return neighbors.length
          ? neighbors.reduce((sum, id) => sum + centers.get(id)!, 0) /
              neighbors.length
          : centers.get(group)!;
      };
      const scores = new Map(row.map(group => [group, score(group)]));
      row.sort((a, b) => scores.get(a)! - scores.get(b)! || compare(a, b));
      updateCenters(row);
    }
  }
  const cardWidth = 190;
  const cardHeight = 78;
  const gap = 24;
  const rowGap = 120;
  const padding = 32;
  let maximumRow = 1;
  for (const row of rows.values())
    maximumRow = Math.max(
      maximumRow,
      row.reduce((count, group) => count + members.get(group)!.length, 0)
    );
  const innerWidth = maximumRow * (cardWidth + gap) - gap;
  const nodes: MapNode[] = [];
  for (const generation of generations) {
    const row = rows.get(generation)!;
    const count = row.reduce(
      (total, group) => total + members.get(group)!.length,
      0
    );
    // Keep the route on a common spine, with complete partner blocks and
    // surrounding people intact. Row width must not create diagonal ancestry.
    const rowIds = row.flatMap(group => members.get(group)!);
    const routeIndex = rowIds.findIndex(id => path.has(id));
    let x =
      routeIndex >= 0
        ? -routeIndex * (cardWidth + gap)
        : (innerWidth - (count * (cardWidth + gap) - gap)) / 2;
    for (const group of row) {
      for (const id of members.get(group)!) {
        nodes.push({
          person: graph.byId.get(id)!,
          x,
          y: padding + generation * (cardHeight + rowGap),
          width: cardWidth,
          height: cardHeight,
          generation: generationOf.get(id)!,
          onPath: path.has(id),
        });
        x += cardWidth + gap;
      }
    }
  }
  // Normalize across rows once, preserving the common spine and card bounds.
  const minimumX = Math.min(...nodes.map(node => node.x));
  for (const node of nodes) node.x += padding - minimumX;
  const actualWidth =
    Math.max(...nodes.map(node => node.x + node.width)) + padding;
  return {
    nodes,
    width: actualWidth,
    height:
      padding * 2 +
      generations[generations.length - 1] * (cardHeight + rowGap) +
      cardHeight,
  };
}

/** Coordinates are card top-left positions. Parent edges always run parent → child.
 * The context cap counts additional identities only, never the actual path.
 * "all" visits the actual graph component(s), not invented co-parent shortcuts.
 */
export function buildRelationshipMap(
  people: Person[],
  a: string,
  b: string,
  options: MapOptions
): RelationshipMapData {
  const graph = makeGraph(people);
  const connection = connectionInGraph(graph, a, b);
  const path = new Set(connection.personIds);
  const core = connection.found
    ? connection.personIds
    : [...new Set([a, b].filter(id => graph.byId.has(id)))];
  const warnings = [...graph.warnings];
  if (!connection.found) {
    warnings.push(connection.summary);
    if (graph.byId.has(a) && graph.byId.has(b))
      warnings.push(
        "The selections lie in separate recorded components. Both are shown within the selected scope; no connection is recorded, not proof of unrelatedness."
      );
  }
  const lines = options.scope === "lines" ? descentLines(graph, a, b) : undefined;
  if (options.scope === "lines" && !lines && connection.found)
    warnings.push(
      "These two people share no recorded ancestor, so there is no line of descent; the shortest recorded connection is shown instead."
    );
  const { included, hiddenCount } = selectNodes(graph, core, options, lines);
  if (hiddenCount)
    warnings.push(
      `Context limit: ${hiddenCount} additional record${hiddenCount === 1 ? " is" : "s are"} hidden. All ${connection.personIds.length} actual connection-path records are retained; use a larger context limit to include more.`
    );
  const edges = [
    ...graph.parentEdges.filter(
      edge => included.has(edge.from) && included.has(edge.to)
    ),
    ...graph.marriages.filter(
      edge => included.has(edge.from) && included.has(edge.to)
    ),
    ...coParentEdges(graph, included),
  ].sort((a, b) => compare(a.id, b.id));
  return {
    ...layout(graph, included, edges, path, warnings),
    edges,
    connection,
    warnings: sorted(warnings),
    hiddenCount,
    lines,
  };
}
