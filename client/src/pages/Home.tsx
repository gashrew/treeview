import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CircleHelp,
  Download,
  FileSpreadsheet,
  GitFork,
  Home as HomeIcon,
  Info,
  Network,
  Search,
  ShieldCheck,
  Upload,
  Users,
  X,
} from "lucide-react";
import { useLocation } from "wouter";
import { usePathname } from "wouter/use-browser-location";
import { toast } from "sonner";
import {
  createFamilyIndex,
  exportFamilyCSV,
  importFamilyCSV,
  initialPersonId,
  parseCSV,
  suggestMapping,
  type FamilyDataset,
  type Person,
} from "@/lib/family/data";
import { csvDownloadText } from "@/lib/family/encoding";
import { useExplorer } from "@/lib/family/useExplorer";
import { PersonBar } from "@/components/family/PersonBar";
import { PersonDetails } from "@/components/family/PersonDetails";
import { ImportDialog } from "@/components/family/ImportDialog";
import { DescendantReport } from "@/components/family/DescendantReport";
import { ColourControls } from "@/components/family/ColourControls";
import { RelationshipMap } from "@/components/family/RelationshipMap";
import {
  categoryColours,
  categoryValue,
  NEUTRAL_COLOUR,
} from "@/lib/family/colours";
import {
  fittedColumnCount,
  reportPath,
  reportPersonId,
} from "@/lib/family/navigation";
import NotFound from "@/pages/NotFound";

const STORAGE_KEY = "family-explorer-dataset-v1";
function readDataset(csv: string) {
  return importFamilyCSV(csv, suggestMapping(parseCSV(csv).headers));
}
function download(csv: string, filename: string) {
  const url = URL.createObjectURL(
    new Blob([csvDownloadText(csv)], { type: "text/csv;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Connector({
  from,
  count,
  selected,
}: {
  from: number;
  count: number;
  selected: number;
}) {
  if (!count) return <div className="column-connector" />;
  const start = Math.max(0, from) * 52 + 24;
  return (
    <div className="column-connector">
      <svg
        width="20"
        height={Math.max(start + 24, count * 52)}
        aria-hidden="true"
      >
        {Array.from({ length: count }, (_, index) => (
          <path
            key={index}
            d={`M0 ${start} C10 ${start}, 10 ${index * 52 + 24}, 20 ${index * 52 + 24}`}
            stroke={index === selected ? "#176bd1" : "#ced9e6"}
            fill="none"
            strokeWidth={index === selected ? 1.5 : 1}
          />
        ))}
      </svg>
    </div>
  );
}

export default function Home() {
  const [dataset, setDataset] = useState<FamilyDataset>({
    people: [],
    warnings: [],
  });
  const [filename, setFilename] = useState("william-family.csv");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [datasetVersion, setDatasetVersion] = useState(0);
  const [mapInitialId, setMapInitialId] = useState("");
  const [exampleLoading, setExampleLoading] = useState(false);
  const [exampleError, setExampleError] = useState("");
  const [remember, setRemember] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [columnMode, setColumnMode] = useState("auto");
  const [autoColumns, setAutoColumns] = useState(4);
  const [colourField, setColourField] = useState("type");
  const [colourOverrides, setColourOverrides] = useState<
    Record<string, Record<string, string>>
  >({});
  const canvasRef = useRef<HTMLDivElement>(null);
  const location = usePathname();
  const [, navigate] = useLocation();
  const reportId = reportPersonId(location);
  const explorer = useExplorer();
  const index = useMemo(
    () => createFamilyIndex(dataset.people),
    [dataset.people]
  );
  const colours = useMemo(
    () =>
      categoryColours(
        dataset.people,
        colourField,
        colourOverrides[colourField] || {}
      ),
    [dataset.people, colourField, colourOverrides]
  );
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const update = () => setAutoColumns(fittedColumnCount(canvas.clientWidth));
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [location]);
  useEffect(() => {
    if (columnMode === "auto") explorer.resize(autoColumns);
  }, [columnMode, autoColumns, explorer.resize]);
  const focused = index.byId.get(explorer.focusedId);
  const root = index.byId.get(explorer.path[0]);
  const relationships = dataset.people.reduce(
    (total, person) =>
      total + person.parentIds.filter(id => index.byId.has(id)).length,
    0
  );
  const results = useMemo(() => {
    const term = query.toLowerCase().trim();
    return dataset.people
      .filter(
        person =>
          !term ||
          `${person.name} ${person.aliases.join(" ")} ${person.id}`
            .toLowerCase()
            .includes(term)
      )
      .slice(0, 12);
  }, [query, dataset.people]);
  const accept = (next: FamilyDataset, name: string) => {
    setDataset(next);
    setDatasetVersion(previous => previous + 1);
    setMapInitialId("");
    setExampleError("");
    setFilename(name);
    explorer.startFrom(initialPersonId(next.people));
    setQuery("");
    setSearchOpen(false);
    setLoadError("");
    setWarningsOpen(false);
    setColourField(
      next.people.some(person => person.type.trim()) ? "type" : ""
    );
    setColourOverrides({});
    setDetailsOpen(false);
    if (remember) {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ csv: exportFamilyCSV(next.people), name })
        );
      } catch {
        toast.warning(
          "The family is loaded, but your browser could not remember it. You can still download the CSV."
        );
      }
    }
    if (next.warnings.length)
      toast.message(
        `Loaded with ${next.warnings.length} data ${next.warnings.length === 1 ? "notice" : "notices"}. Review them above the viewer.`
      );
  };
  const loadStarter = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/data/william-family.csv");
      if (!response.ok)
        throw new Error(
          "The starter file is unavailable. You can import your own CSV instead."
        );
      accept(readDataset(await response.text()), "william-family.csv");
    } catch (problem) {
      setLoadError(
        problem instanceof Error
          ? problem.message
          : "Could not load the starter data."
      );
    } finally {
      setLoading(false);
    }
  };
  const loadMarriageExample = async () => {
    setExampleLoading(true);
    setExampleError("");
    try {
      const response = await fetch("/data/william-family-marriage-example.csv");
      if (!response.ok)
        throw new Error(
          "The marriage example could not be loaded. Your current CSV is unchanged."
        );
      accept(
        readDataset(await response.text()),
        "william-family-marriage-example.csv"
      );
      setMapInitialId("joan-of-kent");
    } catch (problem) {
      setExampleError(
        problem instanceof Error
          ? problem.message
          : "Could not load the marriage example. Your current CSV is unchanged."
      );
    } finally {
      setExampleLoading(false);
    }
  };
  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        let saved: { csv: string; name: string } | null = null;
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) saved = JSON.parse(raw);
        } catch {
          /* optional browser storage */
        }
        if (saved && typeof saved.csv === "string") {
          try {
            const next = readDataset(saved.csv);
            if (active) {
              setDataset(next);
              setFilename(saved.name || "family.csv");
              setRemember(true);
              setColourField(
                next.people.some(person => person.type.trim()) ? "type" : ""
              );
              explorer.startFrom(initialPersonId(next.people));
            }
            return;
          } catch {
            /* restore the known starter instead */
          }
        }
        const response = await fetch("/data/william-family.csv");
        if (!response.ok)
          throw new Error(
            "Could not load the starter CSV. You can still import your own file."
          );
        const next = readDataset(await response.text());
        if (active) {
          setDataset(next);
          setColourField(
            next.people.some(person => person.type.trim()) ? "type" : ""
          );
          explorer.startFrom(initialPersonId(next.people));
        }
      } catch (problem) {
        if (active)
          setLoadError(
            problem instanceof Error ? problem.message : "Could not load data."
          );
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => {
      active = false;
    };
  }, [explorer.startFrom]);
  const toggleRemember = (checked: boolean) => {
    setRemember(checked);
    try {
      if (checked)
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            csv: exportFamilyCSV(dataset.people),
            name: filename,
          })
        );
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      toast.warning(
        "Browser storage is unavailable. The viewer still works; download your CSV to keep a copy."
      );
      setRemember(false);
    }
  };
  const startPerson = (id: string) => {
    explorer.startFrom(id);
    setQuery("");
    setSearchOpen(false);
  };
  const inspectPerson = (id: string) => {
    explorer.setFocusedId(id);
    setDetailsOpen(true);
  };
  const openReport = (id: string) => navigate(reportPath(id));
  const visibleDepths = Array.from(
    { length: explorer.windowSize },
    (_, position) => explorer.windowStart + position
  );
  const choicesAt = (depth: number): Person[] =>
    depth === 0
      ? root
        ? [root]
        : []
      : explorer.path[depth - 1]
        ? index.childrenOf(explorer.path[depth - 1])
        : [];
  if (location !== "/") {
    if (reportId === undefined && location !== "/map") return <NotFound />;
    if (loading)
      return (
        <main className="report-loading" aria-busy="true">
          {location === "/map"
            ? "Loading the local relationship map…"
            : "Loading the local descendant report…"}
        </main>
      );
    if (loadError)
      return (
        <main className="report-loading">
          <h1>The CSV could not be loaded.</h1>
          <p role="alert">{loadError}</p>
          <button
            className="button secondary"
            onClick={() => void loadStarter()}
          >
            Retry starter data
          </button>
          <button className="button secondary" onClick={() => navigate("/")}>
            Back to explorer
          </button>
        </main>
      );
    if (location === "/map")
      return (
        <RelationshipMap
          key={datasetVersion}
          people={dataset.people}
          filename={filename}
          initialPersonId={mapInitialId || focused?.id}
          onBack={() => navigate("/")}
          onExplore={id => {
            startPerson(id);
            navigate("/");
          }}
          onLoadExample={() => void loadMarriageExample()}
          exampleLoading={exampleLoading}
          exampleError={exampleError}
        />
      );
    if (reportId === undefined) return <NotFound />;
    if (!index.byId.has(reportId)) return <NotFound />;
    return (
      <DescendantReport
        people={dataset.people}
        personId={reportId}
        filename={filename}
        onBack={() => navigate("/")}
        onExplore={id => {
          startPerson(id);
          navigate("/");
        }}
      />
    );
  }
  return (
    <div className="app-shell">
      <header className="app-header">
        <a className="brand" href="/" aria-label="Family Explorer home">
          <img src="/favicon.svg" alt="" />
          <span>
            Family<span className="brand-light">Explorer</span>
          </span>
          <span className="prototype-tag">PROTOTYPE</span>
        </a>
        <div className="header-actions">
          <span className="local-indicator">
            <ShieldCheck size={14} />
            Local CSV workspace
          </span>
          <button
            className="icon-button"
            onClick={() => setHelpOpen(!helpOpen)}
            aria-label="How the viewer works"
            aria-expanded={helpOpen}
          >
            <CircleHelp size={19} />
          </button>
        </div>
      </header>
      <main className="main-workspace">
        <section className="page-heading">
          <div>
            <div className="eyebrow heading-eyebrow">
              A FAMILY, ONE GENERATION AT A TIME
            </div>
            <h1>Follow the family.</h1>
            <p>
              Choose a person. Explore their children. See where the next
              generation leads.
            </p>
          </div>
          <div className="page-actions">
            <button
              className="button secondary"
              disabled={!dataset.people.length}
              onClick={() => {
                setMapInitialId(focused?.id || "");
                navigate("/map");
              }}
            >
              <Network size={16} />
              Relationship map
            </button>
            <button
              className="button secondary"
              disabled={!dataset.people.length}
              onClick={() =>
                download(
                  exportFamilyCSV(dataset.people),
                  filename.replace(/\.(csv|tsv)$/i, "") + "-export.csv"
                )
              }
            >
              <Download size={16} />
              Export CSV
            </button>
            <button
              className="button primary"
              onClick={() => setImportOpen(true)}
            >
              <Upload size={16} />
              Import CSV
            </button>
          </div>
        </section>
        {helpOpen && (
          <section className="help-banner">
            <Info size={20} />
            <div>
              <h3>A decomposition view, not a traditional family tree.</h3>
              <p>
                Each column shows one generation. Click a person to reveal their
                children. The arrows move a window of columns along your
                selected branch; breadcrumbs let you return without losing it.
                Search to start from anyone. For your own CSV, map the name, ID
                and parent columns. A missing branch means no descendants are
                recorded—not necessarily that someone had no children. Use a
                row’s information button to inspect without changing your
                branch, or its report button to list all recorded descendants.
                Close the information card to make room for more generations.
                Relationship map compares any two people in a traditional-style
                chart. Explicit marriage metadata is separate from shared
                parenthood.
              </p>
              <a href="/data/william-family-excel.csv" download>
                Download the starter CSV to see the format
                <ArrowRight size={13} />
              </a>
            </div>
            <button
              className="icon-button"
              onClick={() => setHelpOpen(false)}
              aria-label="Close help"
            >
              <X size={17} />
            </button>
          </section>
        )}
        <section className="dataset-strip">
          <div className="dataset-file">
            <span className="file-icon">
              <FileSpreadsheet size={20} />
            </span>
            <div>
              <strong>{filename}</strong>
              <span>
                {filename === "william-family.csv"
                  ? "William I & selected descendant branches"
                  : filename === "william-family-marriage-example.csv"
                    ? "William’s family plus Joan of Kent’s marriage example"
                    : "Your imported family data"}
              </span>
            </div>
          </div>
          <div className="dataset-stats">
            <span>
              <strong>{dataset.people.length}</strong> people
            </span>
            <span>
              <strong>{relationships}</strong> parent links
            </span>
            <span className="dataset-origin">
              {filename === "william-family.csv"
                ? "From your monarch chart"
                : "Imported locally"}
            </span>
          </div>
          <button
            className="text-button"
            onClick={() => void loadStarter()}
            disabled={loading}
          >
            Load William’s family
            <ArrowRight size={14} />
          </button>
        </section>
        {loadError && (
          <div className="import-error" role="alert">
            <Info size={18} />
            <p>{loadError}</p>
            <button className="text-button" onClick={() => void loadStarter()}>
              Retry
            </button>
          </div>
        )}
        {dataset.warnings.length > 0 && (
          <div className="dataset-notices">
            <button
              onClick={() => setWarningsOpen(!warningsOpen)}
              aria-expanded={warningsOpen}
            >
              <Info size={15} />
              {dataset.warnings.length} data{" "}
              {dataset.warnings.length === 1 ? "notice" : "notices"}
              <ChevronRight size={14} />
            </button>
            {warningsOpen && (
              <ul>
                {dataset.warnings.map((warning, i) => (
                  <li key={i}>{warning}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <section className="explorer-workspace">
          <div className="explorer-main">
            <div className="explorer-toolbar">
              <div className="view-name">
                <GitFork size={18} />
                <strong>Family decomposition</strong>
              </div>
              <button
                className="button secondary details-toggle"
                disabled={!focused}
                onClick={() => setDetailsOpen(!detailsOpen)}
                aria-expanded={detailsOpen}
                aria-controls="person-details"
              >
                <Info size={14} />
                {detailsOpen ? "Hide information" : "Information card"}
              </button>
              <div className="search-wrapper">
                <Search size={15} />
                <input
                  aria-label="Find a person"
                  placeholder="Find a person…"
                  value={query}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                  onChange={event => {
                    setQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onKeyDown={event => {
                    if (event.key === "Enter" && results[0])
                      startPerson(results[0].id);
                    if (event.key === "Escape") setSearchOpen(false);
                  }}
                />
                {query && (
                  <button
                    className="search-clear"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
                {searchOpen && (
                  <div className="search-results">
                    {results.length ? (
                      results.map(person => (
                        <button
                          key={person.id}
                          onMouseDown={event => event.preventDefault()}
                          onClick={() => startPerson(person.id)}
                        >
                          <span>
                            {person.name}
                            <small>{person.id}</small>
                          </span>
                          <ArrowRight size={13} />
                        </button>
                      ))
                    ) : (
                      <p>No matching people.</p>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="branch-navigation">
              <nav className="breadcrumbs" aria-label="Selected family branch">
                {explorer.path.map((id, depth) => (
                  <span key={`${id}-${depth}`}>
                    {depth > 0 && <ChevronRight size={12} />}
                    <button
                      onClick={() => explorer.visit(depth)}
                      className={id === focused?.id ? "active" : ""}
                    >
                      {depth === 0 && <HomeIcon size={12} />}
                      {index.byId.get(id)?.name || id}
                    </button>
                  </span>
                ))}
              </nav>
              <div className="window-navigation">
                <span>
                  {explorer.windowStart > 0
                    ? `${explorer.windowStart} earlier ${explorer.windowStart === 1 ? "column" : "columns"}`
                    : "Starting generation"}
                </span>
                <button
                  className="nav-arrow"
                  onClick={explorer.back}
                  disabled={!explorer.windowStart}
                  aria-label="Show earlier generations"
                >
                  <ArrowLeft size={15} />
                </button>
                <button
                  className="nav-arrow"
                  onClick={explorer.forward}
                  disabled={explorer.windowStart >= explorer.maxStart}
                  aria-label="Show later generations"
                >
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
            <div className="tree-canvas" ref={canvasRef} aria-busy={loading}>
              {loading ? (
                <div className="tree-loading">Loading family records…</div>
              ) : (
                visibleDepths.map((depth, position) => {
                  const people = choicesAt(depth);
                  const parent = index.byId.get(explorer.path[depth - 1]);
                  const pending = depth > explorer.path.length;
                  const previous = choicesAt(depth - 1);
                  return (
                    <div className="generation-wrapper" key={depth}>
                      {position > 0 && (
                        <Connector
                          from={previous.findIndex(
                            person => person.id === explorer.path[depth - 1]
                          )}
                          count={people.length}
                          selected={people.findIndex(
                            person => person.id === explorer.path[depth]
                          )}
                        />
                      )}
                      <section
                        className={`generation-column ${pending ? "pending" : ""}`}
                        aria-label={`Generation ${depth + 1}`}
                      >
                        <div className="generation-heading">
                          <span className="generation-number">
                            {String(depth + 1).padStart(2, "0")}
                          </span>
                          <div>
                            <span className="eyebrow">
                              {depth === 0 ? "STARTING PERSON" : "CHILDREN OF"}
                            </span>
                            <h3 title={depth === 0 ? root?.name : parent?.name}>
                              {depth === 0
                                ? root?.name || "Choose a person"
                                : parent?.name || "Your next selection"}
                            </h3>
                          </div>
                          {people.length > 0 && (
                            <span className="generation-total">
                              {people.length}
                            </span>
                          )}
                        </div>
                        <div className="generation-people">
                          {people.length ? (
                            people.map(person => (
                              <PersonBar
                                key={person.id}
                                person={person}
                                count={index.childrenOf(person.id).length}
                                selected={explorer.path[depth] === person.id}
                                onClick={() =>
                                  explorer.select(person.id, depth)
                                }
                                onInfo={() => inspectPerson(person.id)}
                                onReport={() => openReport(person.id)}
                                colour={
                                  colours.get(
                                    categoryValue(person, colourField)
                                  ) || NEUTRAL_COLOUR
                                }
                              />
                            ))
                          ) : (
                            <div className="generation-empty">
                              <span className="empty-icon">
                                {pending ? (
                                  <GitFork size={22} />
                                ) : (
                                  <Users size={22} />
                                )}
                              </span>
                              <h4>
                                {pending
                                  ? "The next chapter"
                                  : parent?.childrenStatus === "none"
                                    ? "No children"
                                    : "A branch to explore"}
                              </h4>
                              <p>
                                {pending
                                  ? "Select a person in the previous column to reveal their children."
                                  : parent?.childrenStatus === "none"
                                    ? "The source reports no children. See this person's notes for any qualifications."
                                    : "No children are recorded here yet. Add more family records to your CSV to continue this branch."}
                              </p>
                              {!pending && (
                                <span className="empty-status">
                                  {parent?.childrenStatus === "none"
                                    ? "REPORTED IN SOURCE"
                                    : "DATA ENDS HERE"}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </section>
                    </div>
                  );
                })
              )}
            </div>
            <div className="canvas-footer">
              <div className="interaction-legend">
                <span>
                  <ArrowRight size={12} /> Explore children
                </span>
                <span>
                  <Info size={12} /> Information
                </span>
                <span>
                  <CircleHelp size={12} /> Uncertainty
                </span>
                <span>
                  <i className="selection-key" /> Selected branch
                </span>
              </div>
              <label className="window-select">
                Visible columns
                <select
                  aria-label="Number of visible generation columns"
                  value={columnMode}
                  onChange={event => {
                    setColumnMode(event.target.value);
                    if (event.target.value !== "auto")
                      explorer.resize(Number(event.target.value));
                  }}
                >
                  <option value="auto">Auto ({autoColumns})</option>
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                  <option value={4}>4</option>
                  <option value={5}>5</option>
                  <option value={6}>6</option>
                </select>
              </label>
            </div>
            <ColourControls
              people={dataset.people}
              field={colourField}
              onFieldChange={setColourField}
              colours={colours}
              onColourChange={(category, colour) =>
                setColourOverrides(previous => ({
                  ...previous,
                  [colourField]: {
                    ...previous[colourField],
                    [category]: colour,
                  },
                }))
              }
            />
          </div>
          {detailsOpen && (
            <PersonDetails
              person={focused}
              parents={focused ? index.parentsOf(focused.id) : []}
              children={focused ? index.childrenOf(focused.id) : []}
              siblings={focused ? index.siblingsOf(focused.id) : []}
              onStart={startPerson}
              onInspect={inspectPerson}
              onClose={() => setDetailsOpen(false)}
              onReport={openReport}
            />
          )}
        </section>
        <footer className="workspace-footer">
          <p>
            <Info size={14} />A starter dataset, not a complete genealogy.
            Historical uncertainty is preserved.
          </p>
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={event => toggleRemember(event.target.checked)}
            />
            Remember this dataset in this browser
          </label>
        </footer>
      </main>
      {importOpen && (
        <ImportDialog onClose={() => setImportOpen(false)} onImport={accept} />
      )}
    </div>
  );
}
