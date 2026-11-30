import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  Expand,
  FileDown,
  FileText,
  GitBranch,
  Info,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import type { Person } from "@/lib/family/data";
import { agedLabel } from "@/lib/family/age";
import { flagged, flagLabel } from "@/lib/family/pack";
import {
  downloadMapPdf,
  fittedTextSize,
  type ExportMap,
  type Orientation,
  type PageSize,
} from "@/lib/family/mapExport";
import {
  buildRelationshipMap,
  getMarriageLinks,
  type MapEdge,
  type MapScope,
} from "@/lib/family/relationships";
import {
  requestMapFullscreen,
  exitMapFullscreen,
} from "@/lib/family/fullscreen";
export { routeEdges } from "@/lib/family/relationship-routing";
import { buildFamilyConnectors } from "@/lib/family/family-connectors";
import {
  connectionFrame,
  connectionZoom,
} from "@/lib/family/relationship-framing";
import "./relationship-map.css";

export interface RelationshipMapProps {
  people: Person[];
  filename: string;
  initialPersonId?: string;
  onBack: () => void;
  onExplore: (id: string) => void;
  onLoadExample: () => void;
  exampleLoading: boolean;
  exampleError?: string;
}

interface Comparison {
  a: string;
  b: string;
  scope: MapScope;
  generations: number;
}

interface MapRevision extends Comparison {
  revision: number;
}

const SCOPE_LABELS: Record<MapScope, string> = {
  connection: "Connection only",
  line: "Direct line with spouses",
  lines: "All lines of descent",
  context: "Nearby family context",
  all: "All connected records",
};
const PAD_X = 150;
const PAD_Y = 90;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2;

function defaultComparison(people: Person[], focus?: string): Comparison {
  const a =
    people.find(person => person.id === focus)?.id ??
    people.find(person =>
      [person.name, ...person.aliases, person.id].some(value =>
        /joan[\s_-]*(?:of[\s_-]*)?kent/i.test(value)
      )
    )?.id ??
    people[0]?.id ??
    "";
  const b =
    people.find(
      person =>
        person.id !== a &&
        [person.name, ...person.aliases, person.id].some(value =>
          /^richard[\s_-]*(?:ii|2)(?:\b|$)/i.test(value)
        )
    )?.id ??
    people.find(person => person.id !== a)?.id ??
    "";
  return { a, b, scope: "context", generations: 2 };
}

function sameComparison(a: Comparison, b: Comparison): boolean {
  return (
    a.a === b.a &&
    a.b === b.b &&
    a.scope === b.scope &&
    a.generations === b.generations
  );
}

function datesOnly(person: Person): string {
  return (
    [person.birth && `b. ${person.birth}`, person.death && `d. ${person.death}`]
      .filter(Boolean)
      .join(" · ") || "Dates not recorded"
  );
}
function dates(person: Person): string {
  const aged = agedLabel(person);
  return aged ? `${datesOnly(person)} · ${aged}` : datesOnly(person);
}

function sourceHref(source: string): string | undefined {
  try {
    const url = new URL(source);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch {
    // Non-URL citations remain visible, but are never made into links.
  }
  return undefined;
}

function SourceList({ sources }: { sources: string[] }) {
  return sources.length ? (
    <ul className="rm-sources">
      {sources.map((source, index) => {
        const href = sourceHref(source);
        return (
          <li key={`${source}-${index}`}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {source}
              </a>
            ) : (
              source
            )}
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="rm-muted">No sources recorded.</p>
  );
}

function PersonSelector({
  people,
  value,
  endpoint,
  onChange,
}: {
  people: Person[];
  value: string;
  endpoint: "A" | "B";
  onChange: (id: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return people.filter(person =>
      [person.name, person.id, ...person.aliases].some(text =>
        text.toLocaleLowerCase().includes(needle)
      )
    );
  }, [people, query]);
  const selected = people.find(person => person.id === value);
  const selectedOutsideFilter =
    selected && !matches.some(person => person.id === value);
  return (
    <div className="rm-selector">
      <label className="rm-selector-label" htmlFor={`${id}-select`}>
        <span className={`rm-endpoint rm-endpoint-${endpoint.toLowerCase()}`}>
          {endpoint}
        </span>
        Person {endpoint}
      </label>
      <div className="rm-search-field">
        <Search size={15} aria-hidden="true" />
        <input
          id={`${id}-search`}
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Filter by name, alias or ID"
          aria-label={`Filter people for Person ${endpoint} by name, alias or ID`}
          aria-controls={`${id}-select`}
          aria-describedby={`${id}-count`}
          autoComplete="off"
        />
      </div>
      <select
        id={`${id}-select`}
        value={value}
        onChange={event => onChange(event.target.value)}
        aria-describedby={`${id}-count`}
        disabled={!people.length}
      >
        {!selected && <option value="">Choose a person</option>}
        {selectedOutsideFilter && (
          <option value={selected.id}>
            {selected.name} · {selected.id} (selected)
          </option>
        )}
        {matches.map(person => (
          <option key={person.id} value={person.id}>
            {person.name} · {person.id}
          </option>
        ))}
      </select>
      <span id={`${id}-count`} className="rm-filter-count" aria-live="polite">
        {matches.length.toLocaleString("en")} of{" "}
        {people.length.toLocaleString("en")} records match
        {selectedOutsideFilter ? " · current selection retained" : ""}
      </span>
    </div>
  );
}

// Read display dates from the supplied optional metadata, never infer a spouse.
function spouseDetails(
  person: Person | undefined,
  spouseId: string
): Record<string, unknown> {
  if (!person) return {};
  const raw = Object.entries(person.extra).find(
    ([key]) => key.toLowerCase().replace(/[^a-z0-9]/g, "") === "spousedetails"
  )?.[1];
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const value = (data as Record<string, unknown>)[spouseId];
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    }
  } catch {
    // The model exposes malformed metadata in the always-visible notices.
  }
  return {};
}

function marriageDateDetails(person: Person, other: Person | undefined) {
  const own = spouseDetails(person, other?.id ?? "");
  const reciprocal = spouseDetails(other, person.id);
  const field = (key: string): string =>
    typeof own[key] === "string"
      ? (own[key] as string)
      : typeof reciprocal[key] === "string"
        ? (reciprocal[key] as string)
        : "";
  return { start: field("start"), end: field("end") };
}

export function RelationshipPersonDetails({
  person,
  byId,
  links,
  panelId,
  onInspect,
  onUse,
  onExplore,
  onClose,
}: {
  person: Person | undefined;
  byId: Map<string, Person>;
  links: MapEdge[];
  panelId: string;
  onInspect: (id: string) => void;
  onUse: (endpoint: "a" | "b", id: string) => void;
  onExplore: (id: string) => void;
  onClose: () => void;
}) {
  const marriages = person
    ? links
        .filter(
          edge =>
            edge.kind === "marriage" &&
            (edge.from === person.id || edge.to === person.id)
        )
        .map(edge => {
          const otherId = edge.from === person.id ? edge.to : edge.from;
          const other = byId.get(otherId);
          const timing = marriageDateDetails(person, other);
          const match = timing.start.match(/-?\d{3,4}/);
          return {
            edge,
            otherId,
            other,
            ...timing,
            sortYear: match ? Number(match[0]) : Infinity,
          };
        })
        .sort(
          (a, b) =>
            a.sortYear - b.sortYear ||
            a.start.localeCompare(b.start) ||
            a.otherId.localeCompare(b.otherId)
        )
    : [];
  const children = person
    ? [...byId.values()].filter(child => child.parentIds.includes(person.id))
    : [];
  return (
    <aside
      id={panelId}
      className="rm-details"
      aria-label="Inspected person details"
    >
      <div className="rm-detail-top">
        <span className="eyebrow">PERSON DETAILS</span>
        {person && (
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close person details"
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      {!person ? (
        <div className="rm-empty-details">
          <Users size={29} aria-hidden="true" />
          <h2>Look closer at a record</h2>
          <p>
            Choose a person on the chart to inspect their family, notes and
            sources.
          </p>
          <p>Inspection does not change the comparison.</p>
        </div>
      ) : (
        <>
          <h2 aria-live="polite">{person.name}</h2>
          <p className="rm-detail-dates">{dates(person)}</p>
          <div className="rm-detail-badges">
            {person.type && (
              <span
                className={
                  person.type.toLowerCase() === "monarch"
                    ? "rm-tag rm-gold-tag"
                    : "rm-tag"
                }
              >
                {person.type.toLowerCase() === "monarch" && (
                  <Crown size={12} aria-hidden="true" />
                )}
                {person.type}
              </span>
            )}
            {flagged(person) && (
              <span className="rm-tag rm-uncertain-tag">
                <TriangleAlert size={12} aria-hidden="true" />
                {flagLabel(person)}
              </span>
            )}
          </div>
          <div className="rm-use-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => onUse("a", person.id)}
            >
              Use as A
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => onUse("b", person.id)}
            >
              Use as B
            </button>
          </div>
          <p className="rm-action-help">
            Then choose Create map to update the comparison.
          </p>
          <button
            type="button"
            className="button secondary rm-explore"
            onClick={() => onExplore(person.id)}
          >
            <ArrowUpRight size={15} aria-hidden="true" />
            Explore in the original viewer
          </button>
          {person.uncertainty && (
            <div className="rm-uncertainty-note">
              <TriangleAlert size={15} aria-hidden="true" />
              <p>{person.uncertainty}</p>
            </div>
          )}
          <section className="rm-detail-section">
            <h3>Recorded parents</h3>
            {person.parentIds.length ? (
              person.parentIds.map((id, index) => {
                const parent = byId.get(id);
                return parent ? (
                  <button
                    type="button"
                    className="rm-relative"
                    key={`${id}-${index}`}
                    onClick={() => onInspect(id)}
                  >
                    <span>
                      {parent.name}
                      <small>{id}</small>
                    </span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                ) : (
                  <p key={`${id}-${index}`}>{id} (record not included)</p>
                );
              })
            ) : (
              <p>No parents recorded in this dataset.</p>
            )}
          </section>
          <section className="rm-detail-section">
            <h3>
              Recorded children <span>{children.length}</span>
            </h3>
            {children.length ? (
              children.map(child => (
                <button
                  type="button"
                  className="rm-relative"
                  key={child.id}
                  onClick={() => onInspect(child.id)}
                >
                  <span>
                    {person.name} is a recorded parent of{" "}
                    <strong>{child.name}</strong>
                    <small>{child.id}</small>
                  </span>
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
              ))
            ) : (
              <p>
                No children linked in this CSV; this is not proof of
                childlessness.
              </p>
            )}
          </section>
          <section className="rm-detail-section">
            <h3>
              Recorded marriages <span>{marriages.length}</span>
            </h3>
            <p className="rm-section-help">
              Explicit spouse records only. Shared parenthood is not evidence of
              marriage. Known start dates are ordered earliest first; undated
              records follow.
            </p>
            {marriages.length ? (
              marriages.map(({ edge, otherId, other, start, end }) => (
                <article
                  className={`rm-marriage rm-marriage-${edge.status}`}
                  key={edge.id}
                >
                  {other ? (
                    <button
                      type="button"
                      className="rm-relative"
                      onClick={() => onInspect(otherId)}
                    >
                      <span>{other.name}</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  ) : (
                    <h4>{otherId} (record not included)</h4>
                  )}
                  <strong className="rm-marriage-status">
                    {edge.status === "annulled"
                      ? "Marriage · annulled / declared void"
                      : edge.status === "uncertain"
                        ? "? Marriage · uncertain"
                        : "Recorded marriage"}
                  </strong>
                  <p>{edge.label}</p>
                  {(start || end) && (
                    <p>
                      {start ? `Start: ${start}` : "Start not recorded"}
                      {end ? ` · End: ${end}` : ""}
                    </p>
                  )}
                  {edge.notes && <p>{edge.notes}</p>}
                  <SourceList sources={edge.sources} />
                </article>
              ))
            ) : (
              <>
                <p>
                  No linked spouse record in this CSV. A marriage may be
                  described in the notes without a separate spouse record or
                  spouse_ids link. This does not mean that this person was
                  unmarried.
                </p>
                {person.notes && (
                  <details className="rm-unlinked-notes">
                    <summary>Read the supplied family notes</summary>
                    <p>{person.notes}</p>
                  </details>
                )}
              </>
            )}
          </section>
          {person.aliases.length > 0 && (
            <section className="rm-detail-section">
              <h3>Also known as</h3>
              <p>{person.aliases.join(" · ")}</p>
            </section>
          )}
          <section className="rm-detail-section">
            <h3>Notes</h3>
            <p>{person.notes || "No notes recorded."}</p>
          </section>
          <section className="rm-detail-section">
            <h3>Sources</h3>
            <SourceList sources={person.sources} />
          </section>
          {Object.entries(person.extra)
            .filter(
              ([key, value]) =>
                value &&
                !["spouseids", "spousedetails"].includes(
                  key.toLowerCase().replace(/[^a-z0-9]/g, "")
                )
            )
            .map(([key, value]) => (
              <section className="rm-detail-section" key={key}>
                <h3>{key || "Extra field"}</h3>
                <p>{value}</p>
              </section>
            ))}
          <div className="rm-record-id">
            Record ID <code>{person.id}</code>
          </div>
        </>
      )}
    </aside>
  );
}

function edgeKey(kind: string, from: string, to: string): string {
  return JSON.stringify([kind, ...[from, to].sort()]);
}

/** Dataset ownership and explorer navigation deliberately remain in the parent. */
export function RelationshipMap({
  people,
  filename,
  initialPersonId,
  onBack,
  onExplore,
  onLoadExample,
  exampleLoading,
  exampleError,
}: RelationshipMapProps) {
  const headingId = useId();
  const panelId = useId();
  const controlsId = useId();
  const markerId = `rm-arrow-${useId().replace(/:/g, "")}`;
  const [draft, setDraft] = useState<Comparison>(() =>
    defaultComparison(people, initialPersonId)
  );
  const [history, setHistory] = useState<{
    entries: MapRevision[];
    index: number;
  }>(() => ({
    entries: [{ ...defaultComparison(people, initialPersonId), revision: 0 }],
    index: 0,
  }));
  const revisionCounter = useRef(0);
  const committed = history.entries[history.index];
  const [inspectedId, setInspectedId] = useState<string>();
  const [focusedEdgeId, setFocusedEdgeId] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  const viewportRef = useRef<HTMLDivElement>(null);
  const fullscreenTargetRef = useRef<HTMLDivElement>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null);
  const fullscreenWanted = useRef(false);
  const fullscreenAlive = useRef(true);
  const nativeFullscreen = useRef(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenFallback, setFullscreenFallback] = useState(false);
  const frameRef = useRef<number | null>(null);
  const pendingFit = useRef(true);
  const panRef = useRef<{
    id: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const [panning, setPanning] = useState(false);
  const byId = useMemo(
    () => new Map(people.map(person => [person.id, person])),
    [people]
  );
  const map = useMemo(
    () =>
      buildRelationshipMap(people, committed.a, committed.b, {
        scope: committed.scope,
        generations: committed.generations,
        maxContext: committed.scope === "all" ? Infinity : 180,
      }),
    [people, committed]
  );
  const marriageData = useMemo(() => getMarriageLinks(people), [people]);
  const notices = useMemo(
    () => [...new Set([...map.warnings, ...marriageData.warnings])],
    [map.warnings, marriageData.warnings]
  );
  const lineSet = useMemo(
    () => new Set(map.lines?.personIds ?? []),
    [map.lines]
  );
  const nodes = useMemo(
    () =>
      map.nodes.map(node => ({
        ...node,
        // In "All lines of descent" every line is highlighted, not just the shortest.
        onPath: node.onPath || lineSet.has(node.person.id),
        x: node.x + PAD_X,
        y: node.y + PAD_Y,
      })),
    [map.nodes, lineSet]
  );
  const routedEdges = useMemo(
    () => buildFamilyConnectors(nodes, map.edges),
    [nodes, map.edges]
  );
  const pathEdges = useMemo(
    () =>
      new Set([
        ...map.connection.steps.map(step =>
          edgeKey(step.kind, step.from, step.to)
        ),
        ...map.edges
          .filter(
            edge =>
              edge.kind === "parent" &&
              lineSet.has(edge.from) &&
              lineSet.has(edge.to)
          )
          .map(edge => edgeKey(edge.kind, edge.from, edge.to)),
      ]),
    [map.connection.steps, map.edges, lineSet]
  );
  const displayedEdges = useMemo(() => {
    const hasFocus = Boolean(focusedEdgeId || inspectedId);
    const byEdgeId = new Map(map.edges.map(edge => [edge.id, edge]));
    return routedEdges
      .map(route => {
        const assertions = route.edgeIds.flatMap(id => {
          const edge = byEdgeId.get(id);
          return edge ? [edge] : [];
        });
        const keys = assertions.map(edge =>
          edgeKey(edge.kind, edge.from, edge.to)
        );
        const emphasized = focusedEdgeId
          ? keys.includes(focusedEdgeId)
          : Boolean(
              inspectedId &&
                assertions.some(edge =>
                  [edge.from, edge.to].includes(inspectedId)
                )
            );
        return {
          ...route,
          onPath: keys.some(key => pathEdges.has(key)),
          title: assertions
            .map(
              edge =>
                `${byId.get(edge.from)?.name || edge.from} — ${byId.get(edge.to)?.name || edge.to}: ${edge.label}`
            )
            .join("; "),
          emphasized,
          muted: hasFocus && !emphasized,
        };
      })
      .sort(
        (a, b) =>
          Number(a.emphasized) - Number(b.emphasized) ||
          Number(a.onPath) - Number(b.onPath)
      );
  }, [routedEdges, pathEdges, focusedEdgeId, inspectedId, map.edges, byId]);
  const [pageSize, setPageSize] = useState<PageSize>("a4");
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfNotice, setPdfNotice] = useState("");
  const exportMap = (): ExportMap => {
    // Crop to the drawn chart (cards, lines and labels), not the scrolling padding.
    const xs: number[] = [];
    const ys: number[] = [];
    for (const node of nodes) {
      xs.push(node.x, node.x + node.width);
      ys.push(node.y, node.y + node.height);
    }
    for (const route of displayedEdges) {
      for (const point of [...route.points, ...(route.controls ?? [])]) {
        xs.push(point.x);
        ys.push(point.y);
      }
      if (route.label) {
        xs.push(route.labelX - route.label.length * 3, route.labelX + route.label.length * 3);
        ys.push(route.labelY - 10);
      }
    }
    const margin = 16;
    const originX = Math.max(0, Math.min(...xs) - margin);
    const originY = Math.max(0, Math.min(...ys) - margin);
    return {
    originX,
    originY,
    width: Math.min(width, Math.max(...xs) + margin) - originX,
    height: Math.min(height, Math.max(...ys) + margin) - originY,
    nodes: nodes.map(node => ({
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      name: node.person.name,
      dates: dates(node.person),
      onPath: node.onPath,
      monarch: node.person.type.toLowerCase() === "monarch",
      flagged: flagged(node.person),
      endpoint:
        node.person.id === committed.a ? "A" : node.person.id === committed.b ? "B" : "",
    })),
    edges: displayedEdges.map(route => ({
      path: route.path,
      kind: route.kind,
      status: route.status,
      onPath: route.onPath,
      arrow:
        route.kind === "parent" &&
        (route.part === "child-drop" || route.part === "fallback"),
      label: route.label,
      labelX: route.labelX,
      labelY: route.labelY,
      junctions: route.junctions,
    })),
    };
  };
  const savePdf = async () => {
    const data = exportMap();
    const size = fittedTextSize(data, pageSize, orientation);
    const other: Orientation = orientation === "landscape" ? "portrait" : "landscape";
    const otherSize = fittedTextSize(data, pageSize, other);
    const tips = [
      otherSize > size * 1.2 ? `${other} would print at about ${otherSize.toFixed(1)} pt` : "",
      pageSize === "a4" ? "A3 is larger" : "",
      "a smaller map scope also helps",
    ].filter(Boolean);
    setPdfNotice(
      size < 4
        ? `Names will print small, at about ${size.toFixed(1)} pt. ${tips.join("; ")}.`.replace(/^(.)/, c => c.toUpperCase())
        : ""
    );
    setPdfBusy(true);
    try {
      const nameA = byId.get(committed.a)?.name || committed.a;
      const nameB = byId.get(committed.b)?.name || committed.b;
      const steps = map.connection.steps.map(step => {
        const relation =
          step.kind === "marriage"
            ? step.label
            : step.direction === "down"
              ? "is a recorded parent of"
              : "is a recorded child of";
        return `${byId.get(step.from)?.name || step.from} ${relation} ${byId.get(step.to)?.name || step.to}`;
      });
      await downloadMapPdf(
        data,
        {
          title: `${nameA} and ${nameB}`,
          connection: [
            ...(map.lines
              ? [
                  `${map.lines.routeCount} recorded ${map.lines.routeCount === 1 ? "line" : "lines"} of descent from ${map.lines.ancestorIds.map(id => byId.get(id)?.name || id).join(" & ")}, all highlighted in blue. Shortest:`,
                ]
              : []),
            ...(steps.length
              ? steps
              : ["No connection between these two people is recorded in this data."]),
          ],
          footnote: `Recorded connections in ${filename} only; a missing link is not proof that people were unrelated. Blue: the connecting route. Dashed card or "!": disputed or questioned parentage. Dashed line: uncertain or annulled marriage, or shared parenthood without a recorded marriage. Created ${new Date().toLocaleDateString("en-GB")} with TreeView.`,
        },
        pageSize,
        `relationship-map-${committed.a}-${committed.b}.pdf`,
        orientation
      );
    } catch (problem) {
      setPdfNotice(
        problem instanceof Error
          ? `The PDF could not be created: ${problem.message}`
          : "The PDF could not be created."
      );
    } finally {
      setPdfBusy(false);
    }
  };
  const rows = useMemo(
    () => [...new Set(nodes.map(node => node.y))].sort((a, b) => a - b),
    [nodes]
  );
  const rowStep =
    rows.length > 1
      ? Math.min(...rows.slice(1).map((row, index) => row - rows[index]))
      : 170;
  const width = Math.max(
    420,
    map.width + PAD_X * 2,
    ...routedEdges.flatMap(route =>
      [...route.points, ...(route.controls ?? [])].map(point => point.x + 20)
    ),
    ...routedEdges
      .filter(route => route.label)
      .map(route => route.labelX + route.label.length * 2.9 + 32)
  );
  const height = Math.max(
    280,
    map.height + PAD_Y * 2,
    ...routedEdges.flatMap(route =>
      [...route.points, ...(route.controls ?? [])].map(point => point.y + 20)
    ),
    ...routedEdges.filter(route => route.label).map(route => route.labelY + 24)
  );
  const changed = !sameComparison(draft, committed);
  const validDraft = byId.has(draft.a) && byId.has(draft.b);
  const routeFrame = useMemo(
    () => connectionFrame(nodes, map.edges),
    [nodes, map.edges]
  );

  const afterLayout = useCallback((callback: () => void) => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      callback();
    });
  }, []);

  const fitMap = useCallback(
    (mode: "connection" | "overview" = "overview") => {
      const viewport = viewportRef.current;
      if (!viewport || !viewport.clientWidth || !viewport.clientHeight) return;
      const frame = mode === "connection" ? routeFrame : undefined;
      const next = frame
        ? connectionZoom(frame, viewport.clientWidth, viewport.clientHeight)
        : Math.max(
            MIN_ZOOM,
            Math.min(
              1,
              (viewport.clientWidth - 24) / width,
              (viewport.clientHeight - 24) / height
            )
          );
      zoomRef.current = next;
      setZoom(next);
      pendingFit.current = false;
      afterLayout(() => {
        viewport.scrollLeft = Math.max(
          0,
          frame
            ? ((frame.left + frame.right) / 2) * next - viewport.clientWidth / 2
            : (width * next - viewport.clientWidth) / 2
        );
        viewport.scrollTop = frame ? frame.top * next : 0;
      });
    },
    [width, height, routeFrame, afterLayout]
  );

  useEffect(() => {
    pendingFit.current = true;
    fitMap("connection");
    setFocusedEdgeId(undefined);
    // Inspection does not change map geometry, so it never triggers a refit.
  }, [map, fitMap]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (pendingFit.current) fitMap("connection");
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [fitMap]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    []
  );

  const changeZoom = (value: number) => {
    const viewport = viewportRef.current;
    const previous = zoomRef.current;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
    const centerX = viewport
      ? (viewport.scrollLeft + viewport.clientWidth / 2) / previous
      : 0;
    const centerY = viewport
      ? (viewport.scrollTop + viewport.clientHeight / 2) / previous
      : 0;
    zoomRef.current = next;
    setZoom(next);
    if (viewport)
      afterLayout(() => {
        viewport.scrollLeft = centerX * next - viewport.clientWidth / 2;
        viewport.scrollTop = centerY * next - viewport.clientHeight / 2;
      });
  };

  const createMap = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validDraft) return;
    if (!changed) {
      fitMap("connection");
      return;
    }
    revisionCounter.current += 1;
    const next = { ...draft, revision: revisionCounter.current };
    setHistory(current => ({
      entries: [...current.entries.slice(0, current.index + 1), next],
      index: current.index + 1,
    }));
  };

  const moveHistory = (direction: number) => {
    const index = history.index + direction;
    const entry = history.entries[index];
    if (!entry) return;
    setHistory(current => ({ ...current, index }));
    setDraft({
      a: entry.a,
      b: entry.b,
      scope: entry.scope,
      generations: entry.generations,
    });
  };

  const leaveFullscreen = useCallback(() => {
    fullscreenWanted.current = false;
    setFullscreen(false);
    setFullscreenFallback(false);
    const target = fullscreenTargetRef.current;
    if (target) void exitMapFullscreen(target);
  }, []);
  const toggleFullscreen = async () => {
    if (fullscreen || fullscreenWanted.current) {
      leaveFullscreen();
      return;
    }
    const target = fullscreenTargetRef.current;
    if (!target) return;
    fullscreenWanted.current = true;
    setFullscreen(true);
    setFullscreenFallback(false);
    // Call immediately from the click gesture; permission failures retain the
    // expanded Preview layout instead of leaving the control unusable.
    const entered = await requestMapFullscreen(target);
    if (!fullscreenAlive.current || !fullscreenWanted.current) {
      void exitMapFullscreen(target);
      return;
    }
    nativeFullscreen.current = entered;
    setFullscreenFallback(!entered);
  };
  useEffect(() => {
    fullscreenAlive.current = true;
    const target = fullscreenTargetRef.current;
    if (!target) return;
    const doc = target.ownerDocument;
    const changed = () => {
      if (doc.fullscreenElement === target) {
        if (!fullscreenWanted.current) {
          void exitMapFullscreen(target);
          return;
        }
        nativeFullscreen.current = true;
        setFullscreenFallback(false);
      } else if (nativeFullscreen.current) {
        nativeFullscreen.current = false;
        leaveFullscreen();
      }
    };
    doc.addEventListener("fullscreenchange", changed);
    return () => {
      fullscreenAlive.current = false;
      fullscreenWanted.current = false;
      doc.removeEventListener("fullscreenchange", changed);
      void exitMapFullscreen(target);
    };
  }, [leaveFullscreen]);
  useEffect(() => {
    if (!fullscreen) return;
    const target = fullscreenTargetRef.current;
    if (!target) return;
    const doc = target.ownerDocument;
    const previousOverflow = doc.body.style.overflow;
    doc.body.style.overflow = "hidden";
    target.focus({ preventScroll: true });
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (doc.fullscreenElement !== target) event.preventDefault();
        leaveFullscreen();
      } else if (event.key === "Tab") {
        const controls = Array.from(
          target.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]'
          )
        ).filter(control => control.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (
          first &&
          last &&
          (doc.activeElement === target || !target.contains(doc.activeElement))
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && doc.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && doc.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    doc.addEventListener("keydown", keys);
    return () => {
      doc.body.style.overflow = previousOverflow;
      doc.removeEventListener("keydown", keys);
      fullscreenButtonRef.current?.focus({ preventScroll: true });
    };
  }, [fullscreen, leaveFullscreen]);

  const scrollMap = (left: number, top: number) => {
    viewportRef.current?.scrollBy({ left, top, behavior: "auto" });
  };

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    if ((event.target as Element).closest("button, a, input, select, label"))
      return;
    const viewport = event.currentTarget;
    panRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
    setPanning(true);
    event.preventDefault();
    viewport.focus({ preventScroll: true });
  };

  const finishPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current?.id !== event.pointerId) return;
    panRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    setPanning(false);
  };

  return (
    <main
      className={`relationship-map${fullscreen ? " rm-fullscreen-active" : ""}`}
      aria-labelledby={headingId}
    >
      <div className="rm-topbar">
        <button type="button" className="button secondary" onClick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" />
          Back to explorer
        </button>
        <span className="rm-local">
          <ShieldCheck size={14} aria-hidden="true" />
          Your loaded CSV · browser-only
        </span>
      </div>
      <header className="rm-heading">
        <div>
          <span className="heading-eyebrow">
            FAMILY EXPLORER · RELATIONSHIP MAP
          </span>
          <h1 id={headingId}>Two people. One recorded connection.</h1>
          <p>
            A traditional family chart, with the connecting route kept in view.
          </p>
        </div>
        <GitBranch size={31} aria-hidden="true" />
      </header>
      <div className="rm-dataset">
        <FileText size={16} aria-hidden="true" />
        <strong>{filename || "Loaded family CSV"}</strong>
        <span>{people.length.toLocaleString("en")} people</span>
      </div>

      <form
        className="rm-comparison"
        onSubmit={createMap}
        aria-label="Choose comparison and map scope"
      >
        <div className="rm-pair-controls">
          <PersonSelector
            people={people}
            value={draft.a}
            endpoint="A"
            onChange={a => setDraft(current => ({ ...current, a }))}
          />
          <button
            type="button"
            className="button secondary rm-swap"
            onClick={() =>
              setDraft(current => ({ ...current, a: current.b, b: current.a }))
            }
            disabled={!draft.a || !draft.b}
            aria-label="Swap Person A and Person B"
          >
            <ArrowLeftRight size={16} aria-hidden="true" />
            <span>Swap</span>
          </button>
          <PersonSelector
            people={people}
            value={draft.b}
            endpoint="B"
            onChange={b => setDraft(current => ({ ...current, b }))}
          />
        </div>
        <div className="rm-scope-row">
          <label htmlFor={`${controlsId}-scope`}>
            Map scope
            <select
              id={`${controlsId}-scope`}
              value={draft.scope}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  scope: event.target.value as MapScope,
                }))
              }
            >
              {(Object.keys(SCOPE_LABELS) as MapScope[]).map(scope => (
                <option key={scope} value={scope}>
                  {SCOPE_LABELS[scope]}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor={`${controlsId}-generations`}>
            Context generations
            <select
              id={`${controlsId}-generations`}
              value={draft.generations}
              disabled={draft.scope !== "context"}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  generations: Number(event.target.value),
                }))
              }
            >
              {[1, 2, 3, 5].map(value => (
                <option key={value} value={value}>
                  {value} {value === 1 ? "generation" : "generations"}
                </option>
              ))}
            </select>
          </label>
          <p className="rm-draft-status" aria-live="polite">
            {changed
              ? "Selections changed. Create map to apply."
              : "Showing the comparison below."}
          </p>
          <button
            type="submit"
            className="button primary"
            disabled={!validDraft}
          >
            <GitBranch size={15} aria-hidden="true" />
            Create map
          </button>
        </div>
      </form>

      <section
        className="rm-result"
        aria-label="Committed comparison"
        aria-live="polite"
      >
        <div className="rm-result-pair">
          <span className="rm-endpoint rm-endpoint-a">A</span>
          <strong>
            {byId.get(committed.a)?.name || "No Person A selected"}
          </strong>
          <ArrowRight size={15} aria-hidden="true" />
          <span className="rm-endpoint rm-endpoint-b">B</span>
          <strong>
            {byId.get(committed.b)?.name || "No Person B selected"}
          </strong>
        </div>
        <p className="rm-connection-summary">
          {map.connection.found
            ? map.connection.summary
            : "No recorded connection in this dataset."}
        </p>
        {!map.connection.found && (
          <p>
            No recorded route does not mean these people are unrelated. Missing
            parent or explicit marriage records can hide a connection.
          </p>
        )}
        <span className="rm-result-scope">
          {SCOPE_LABELS[committed.scope]}
          {committed.scope === "context"
            ? ` · ${committed.generations} context generations`
            : ""}
          {map.lines
            ? ` · ${map.lines.routeCount.toLocaleString("en")} recorded ${map.lines.routeCount === 1 ? "line" : "lines"} of descent from ${map.lines.ancestorIds.map(id => byId.get(id)?.name || id).join(" & ")}`
            : ""}{" "}
          · {nodes.length.toLocaleString("en")} shown ·{" "}
          {map.hiddenCount.toLocaleString("en")} hidden by display limit
        </span>
        {map.hiddenCount > 0 && (
          <p className="rm-hidden-notice">
            <Info size={14} aria-hidden="true" />
            {map.hiddenCount.toLocaleString("en")} additional records are hidden
            by the 180-record context limit. The connecting route is not
            truncated. Choose All connected records to remove this limit.
          </p>
        )}
      </section>
      {notices.length > 0 && (
        <section className="rm-notices" aria-label="Map data notices">
          <h2>
            <TriangleAlert size={16} aria-hidden="true" />
            Map notices
          </h2>
          <ul>
            {notices.map((notice, index) => (
              <li key={`${notice}-${index}`}>{notice}</li>
            ))}
          </ul>
        </section>
      )}

      <div
        ref={fullscreenTargetRef}
        className="rm-chart-workspace"
        tabIndex={-1}
        role={fullscreen ? "dialog" : undefined}
        aria-modal={fullscreen ? true : undefined}
        aria-label={fullscreen ? "Full-screen relationship map" : undefined}
      >
        <div className="rm-chart-main">
          <div className="rm-chart-toolbar">
            {fullscreen && (
              <div className="rm-fullscreen-caption">
                <strong>
                  {byId.get(committed.a)?.name} ↔ {byId.get(committed.b)?.name}
                </strong>
                <span role="status">
                  {fullscreenFallback
                    ? "Browser full-screen is unavailable here; the map fills the Preview. Press Esc to exit."
                    : "Full screen · Press Esc to exit"}
                </span>
              </div>
            )}
            <div
              className="rm-history"
              role="group"
              aria-label="Map comparison history"
            >
              <button
                type="button"
                className="button secondary"
                disabled={history.index === 0}
                onClick={() => moveHistory(-1)}
                aria-label="Back in map history"
              >
                <ChevronLeft size={15} aria-hidden="true" />
                Back
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={history.index === history.entries.length - 1}
                onClick={() => moveHistory(1)}
                aria-label="Forward in map history"
              >
                Forward
                <ChevronRight size={15} aria-hidden="true" />
              </button>
              <span>
                {history.index + 1} / {history.entries.length}
              </span>
            </div>
            <div
              className="rm-zoom-controls"
              role="group"
              aria-label="Map zoom"
            >
              <button
                type="button"
                className="icon-button"
                onClick={() => changeZoom(zoomRef.current - 0.1)}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Zoom out"
              >
                <Minus size={16} aria-hidden="true" />
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                onChange={event => changeZoom(Number(event.target.value))}
                aria-label="Map zoom level"
                aria-valuetext={`${Math.round(zoom * 100)} percent`}
              />
              <output>{Math.round(zoom * 100)}%</output>
              <button
                type="button"
                className="icon-button"
                onClick={() => changeZoom(zoomRef.current + 0.1)}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Zoom in"
              >
                <Plus size={16} aria-hidden="true" />
              </button>
              <select
                className="rm-page-size"
                value={pageSize}
                onChange={event => setPageSize(event.target.value as PageSize)}
                aria-label="PDF page size"
                title="PDF page size (landscape)"
              >
                <option value="a4">A4</option>
                <option value="a3">A3</option>
              </select>
              <select
                className="rm-page-size"
                value={orientation}
                onChange={event => setOrientation(event.target.value as Orientation)}
                aria-label="PDF orientation"
                title="PDF orientation"
              >
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
              <button
                type="button"
                className="button secondary"
                onClick={() => void savePdf()}
                disabled={pdfBusy || !nodes.length}
                title="Save the whole map in the current scope as a PDF"
              >
                <FileDown size={14} aria-hidden="true" />
                {pdfBusy ? "Creating PDF…" : "PDF"}
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => fitMap("overview")}
                title="Fit every person in the selected scope; Create map returns to the readable connection view"
              >
                <Expand size={14} aria-hidden="true" />
                Fit overview
              </button>
              <button
                ref={fullscreenButtonRef}
                type="button"
                className="button secondary"
                onClick={() => void toggleFullscreen()}
                aria-pressed={fullscreen}
                aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              >
                {fullscreen ? (
                  <Minimize2 size={14} aria-hidden="true" />
                ) : (
                  <Maximize2 size={14} aria-hidden="true" />
                )}
                {fullscreen ? "Exit full screen" : "Full screen"}
              </button>
            </div>
          </div>
          {pdfNotice && (
            <p className="rm-pdf-notice" role="status">
              {pdfNotice}
            </p>
          )}
          <div className="rm-generation-nav">
            <div role="group" aria-label="Move through generations">
              <button
                type="button"
                className="text-button"
                onClick={() => scrollMap(0, -rowStep * zoom)}
              >
                <ArrowUp size={14} aria-hidden="true" />
                Earlier generation
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => scrollMap(0, rowStep * zoom)}
              >
                Later generation
                <ArrowDown size={14} aria-hidden="true" />
              </button>
            </div>
            <div role="group" aria-label="Pan chart horizontally">
              <button
                type="button"
                className="icon-button"
                onClick={() => scrollMap(-240, 0)}
                aria-label="Pan chart left"
              >
                <ArrowLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => scrollMap(240, 0)}
                aria-label="Pan chart right"
              >
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
          {map.connection.steps.length > 0 && (
            <div
              className="rm-named-connection"
              aria-label="Named connecting relationships"
            >
              <div className="rm-named-connection-title">
                <strong>Read the highlighted connection</strong>
                <span>
                  Sibling bars join one recorded family. Crossing lines are not
                  joins.
                </span>
                {(focusedEdgeId || inspectedId) && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      setFocusedEdgeId(undefined);
                      setInspectedId(undefined);
                    }}
                  >
                    Show all lines
                  </button>
                )}
              </div>
              <ol>
                {map.connection.steps.map((step, index) => {
                  const key = edgeKey(step.kind, step.from, step.to);
                  const relation =
                    step.kind === "marriage"
                      ? step.label
                      : step.direction === "down"
                        ? "is a recorded parent of"
                        : "is a recorded child of";
                  const parentId =
                    step.direction === "up" ? step.to : step.from;
                  const description = `${byId.get(step.from)?.name || step.from} ${relation} ${byId.get(step.to)?.name || step.to}`;
                  return (
                    <li key={`${index}-${key}`}>
                      <button
                        type="button"
                        aria-pressed={focusedEdgeId === key}
                        aria-label={`Highlight relationship: ${description}`}
                        onClick={() => {
                          setFocusedEdgeId(current =>
                            current === key ? undefined : key
                          );
                          setInspectedId(parentId);
                        }}
                      >
                        <strong>
                          {byId.get(step.from)?.name || step.from}
                        </strong>
                        <span>{relation}</span>
                        <strong>{byId.get(step.to)?.name || step.to}</strong>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          <div
            ref={viewportRef}
            className={`rm-viewport${panning ? " rm-is-panning" : ""}`}
            tabIndex={0}
            role="region"
            aria-label="Scrollable relationship chart. Drag blank space to pan, or use arrow keys and zoom controls. Select a person for details."
            onPointerDown={startPan}
            onPointerMove={event => {
              const pan = panRef.current;
              if (!pan || pan.id !== event.pointerId) return;
              event.currentTarget.scrollLeft =
                pan.left - (event.clientX - pan.x);
              event.currentTarget.scrollTop = pan.top - (event.clientY - pan.y);
            }}
            onPointerUp={finishPan}
            onPointerCancel={finishPan}
            onLostPointerCapture={() => {
              panRef.current = null;
              setPanning(false);
            }}
            onKeyDown={event => {
              if (event.target !== event.currentTarget) return;
              const moves: Record<string, [number, number]> = {
                ArrowUp: [0, -rowStep * zoom],
                ArrowDown: [0, rowStep * zoom],
                ArrowLeft: [-180, 0],
                ArrowRight: [180, 0],
              };
              const move = moves[event.key];
              if (move) {
                event.preventDefault();
                scrollMap(...move);
              }
            }}
          >
            {nodes.length ? (
              <div
                className="rm-scaled-space"
                style={{ width: width * zoom, height: height * zoom }}
              >
                <div
                  className="rm-canvas"
                  style={{ width, height, transform: `scale(${zoom})` }}
                >
                  {rows.map((y, index) => (
                    <div
                      key={y}
                      className="rm-row-guide"
                      style={{ top: y - 7, width: width - 28 }}
                      aria-hidden="true"
                    >
                      <span>ROW {index + 1}</span>
                    </div>
                  ))}
                  <svg
                    className="rm-connectors"
                    width={width}
                    height={height}
                    aria-hidden="true"
                  >
                    <defs>
                      <marker
                        id={markerId}
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3.5"
                        orient="auto-start-reverse"
                        markerUnits="userSpaceOnUse"
                      >
                        <path d="M0,0 L7,3.5 L0,7 Z" fill="context-stroke" />
                      </marker>
                    </defs>
                    {displayedEdges.map(
                      ({
                        id,
                        kind,
                        status,
                        part,
                        title,
                        path,
                        label,
                        labelX,
                        labelY,
                        onPath,
                        emphasized,
                        muted,
                      }) => (
                        <g
                          key={id}
                          data-connector-part={part}
                          className={`rm-edge rm-edge-${kind} rm-edge-${kind === "parent" ? "recorded" : status}${onPath ? " rm-edge-on-path" : ""}${emphasized ? " rm-edge-emphasized" : ""}${muted ? " rm-edge-muted" : ""}`}
                        >
                          <title>{title}</title>
                          <path d={path} fill="none" className="rm-edge-halo" />
                          <path
                            d={path}
                            fill="none"
                            markerEnd={
                              kind === "parent" &&
                              (part === "child-drop" || part === "fallback")
                                ? `url(#${markerId})`
                                : undefined
                            }
                          />
                          {label && (
                            <text
                              x={labelX}
                              y={labelY}
                              textAnchor="middle"
                              className="rm-edge-label"
                            >
                              {label}
                            </text>
                          )}
                        </g>
                      )
                    )}
                    {displayedEdges
                      .filter(route => route.junctions.length)
                      .map(({ id, junctions, onPath, emphasized, muted }) => (
                        <g
                          key={`joins-${id}`}
                          className={`rm-junction-layer${onPath ? " rm-edge-on-path" : ""}${emphasized ? " rm-edge-emphasized" : ""}${muted ? " rm-edge-muted" : ""}`}
                        >
                          {junctions.map((point, index) => (
                            <circle
                              key={index}
                              cx={point.x}
                              cy={point.y}
                              r={3}
                              className="rm-family-junction"
                            />
                          ))}
                        </g>
                      ))}
                  </svg>
                  {nodes.map(node => {
                    const { person } = node;
                    const endpointA = person.id === committed.a;
                    const endpointB = person.id === committed.b;
                    const monarch = person.type.toLowerCase() === "monarch";
                    return (
                      <button
                        type="button"
                        key={person.id}
                        className={`rm-person${node.onPath ? " rm-person-on-path" : ""}${monarch ? " rm-person-monarch" : ""}${inspectedId === person.id ? " rm-person-inspected" : ""}${flagged(person) ? " rm-person-uncertain" : ""}`}
                        style={{
                          left: node.x,
                          top: node.y,
                          width: node.width,
                          height: node.height,
                        }}
                        onClick={() => {
                          setFocusedEdgeId(undefined);
                          setInspectedId(person.id);
                        }}
                        title={`${person.name} (${person.id}) · ${dates(person)}${person.uncertainty ? ` · Uncertain: ${person.uncertainty}` : ""}`}
                        aria-label={`${person.name} (${person.id}). ${dates(person)}.${endpointA ? " Comparison endpoint A." : ""}${endpointB ? " Comparison endpoint B." : ""}${node.onPath ? " On connecting route." : ""}${monarch ? " Monarch." : ""}${flagged(person) ? ` ${flagLabel(person)}.` : ""} Inspect record.`}
                        aria-expanded={inspectedId === person.id}
                        aria-controls={panelId}
                      >
                        <span className="rm-card-status">
                          {endpointA && (
                            <span className="rm-endpoint rm-endpoint-a">A</span>
                          )}
                          {endpointB && (
                            <span className="rm-endpoint rm-endpoint-b">B</span>
                          )}
                          {monarch && (
                            <Crown
                              size={13}
                              className="rm-card-crown"
                              aria-hidden="true"
                            />
                          )}
                          {flagged(person) && (
                            <TriangleAlert
                              size={13}
                              className="rm-card-alert"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <span className="rm-card-name">{person.name}</span>
                        <span className="rm-card-dates-row">
                          <span className="rm-card-dates">{datesOnly(person)}</span>
                          {agedLabel(person) && (
                            <span className="rm-card-age">{agedLabel(person)}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rm-empty-chart">
                <Users size={30} aria-hidden="true" />
                <h2>No people to map</h2>
                <p>
                  Return to the explorer to load a family CSV, or load the
                  separate Joan example below.
                </p>
              </div>
            )}
          </div>
          <div className="rm-legend" aria-label="Chart legend">
            <span>
              <i className="rm-key-path" />
              Connecting route
            </span>
            <span>
              <span className="rm-endpoint rm-endpoint-a">A</span>Person A
            </span>
            <span>
              <span className="rm-endpoint rm-endpoint-b">B</span>Person B
            </span>
            <span>
              <Crown size={13} className="rm-card-crown" aria-hidden="true" />
              Monarch
            </span>
            <span>
              <TriangleAlert size={13} aria-hidden="true" />
              Uncertain
            </span>
            <span>
              <i className="rm-key-parent" />
              Parent → child
            </span>
            <span>
              <i className="rm-key-marriage" />
              Recorded marriage
            </span>
            <span>
              <i className="rm-key-dashed" />
              Annulled / uncertain marriage; shared parenthood (see labels)
            </span>
          </div>
          <p className="rm-pan-help">
            Start with the highlighted connection. More family extends across
            the canvas: drag to pan, use the arrows, or Fit overview to see all{" "}
            {nodes.length} people in this scope. No records are removed by
            zooming.
          </p>
        </div>
        {inspectedId && (
          <RelationshipPersonDetails
            person={byId.get(inspectedId ?? "")}
            byId={byId}
            links={marriageData.links}
            panelId={panelId}
            onInspect={id => {
              setFocusedEdgeId(undefined);
              setInspectedId(id);
            }}
            onUse={(endpoint, id) => {
              setDraft(current => ({ ...current, [endpoint]: id }));
              // The comparison form is outside the expanded chart. Reveal it
              // when an endpoint is staged, so Create map remains reachable.
              if (fullscreen) leaveFullscreen();
            }}
            onExplore={onExplore}
            onClose={() => {
              setInspectedId(undefined);
              setFocusedEdgeId(undefined);
            }}
          />
        )}
      </div>
      {map.connection.found && map.connection.steps.length > 0 && (
        <section
          className="rm-route-description"
          aria-label="Recorded connecting route"
        >
          <h2>Read the connecting route</h2>
          <ol>
            {map.connection.steps.map((step, index) => (
              <li key={`${index}-${step.from}-${step.to}`}>
                <strong>{byId.get(step.from)?.name || step.from}</strong>
                <span>
                  {step.kind === "parent"
                    ? step.direction === "up"
                      ? "↑ recorded parent"
                      : "↓ recorded child"
                    : "↔ recorded marriage"}{" "}
                  · {step.label}
                </span>
                <strong>{byId.get(step.to)?.name || step.to}</strong>
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="rm-caveat" role="note">
        <Info size={17} aria-hidden="true" />
        <p>
          This chart reflects the loaded records, not a complete or
          independently verified genealogy. Shared parenthood is not marriage:
          only explicit spouse metadata creates a marriage link. Uncertain and
          annulled relationships remain visibly labelled. Context generation
          limits never limit the search for a connecting route.
        </p>
      </div>
      <section
        className="rm-example"
        aria-label="Separate Joan of Kent example"
      >
        <div>
          <span className="eyebrow">A SEPARATE, SOURCED EXAMPLE</span>
          <h2>Joan of Kent and her recorded marriages</h2>
          <p>
            Load an example CSV with Joan, Thomas Holland, William Montagu and
            the Black Prince, retaining the annulment qualifications.{" "}
            <strong>
              This replaces your current workspace with a separate CSV.
            </strong>{" "}
            We recommend returning to the explorer and exporting your own CSV
            before loading.
          </p>
          {exampleError && (
            <p className="rm-example-error" role="alert">
              {exampleError}
            </p>
          )}
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={onLoadExample}
          disabled={exampleLoading}
        >
          {exampleLoading
            ? "Loading Joan’s marriage example…"
            : "Load Joan’s marriage example"}
        </button>
      </section>
      <footer className="rm-footer">
        No upload, research service or new data collection. Back to explorer
        retains its loaded CSV, branch and display settings; Explore
        deliberately starts a new branch.
      </footer>
    </main>
  );
}
