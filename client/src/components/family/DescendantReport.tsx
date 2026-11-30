import React, { useId, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  FileText,
  Info,
  Printer,
  Users,
} from "lucide-react";
import type { Person } from "@/lib/family/data";
import { agedLabel } from "@/lib/family/age";
import { collectDescendants } from "@/lib/family/descendants";
import "./descendant-report.css";

export interface DescendantReportProps {
  people: Person[];
  personId: string;
  filename: string;
  onBack: () => void;
  onExplore: (id: string) => void;
}

type ReportScope = "all" | "1" | "3" | "5";
const scopeLabels: Record<ReportScope, string> = {
  all: "All recorded descendants",
  "1": "Direct children only",
  "3": "First 3 generations",
  "5": "First 5 generations",
};

function dates(person: Person): string {
  return (
    [
      person.birth && `b. ${person.birth}`,
      person.death && `d. ${person.death}`,
      agedLabel(person),
    ]
      .filter(Boolean)
      .join(" · ") || "Dates not recorded"
  );
}

/** Only absolute HTTP(S) sources are links; all other citations stay visible text. */
function sourceHref(source: string): string | undefined {
  try {
    const url = new URL(source);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch {
    // Plain citations and malformed URLs are still part of the source record.
  }
  return undefined;
}

function RecordedParents({
  person,
  byId,
}: {
  person: Person;
  byId: Map<string, Person>;
}) {
  return (
    <div className="dr-parents">
      <span className="dr-field-label">Recorded parents</span>
      {person.parentIds.length ? (
        <ul>
          {person.parentIds.map((id, index) => {
            const parent = byId.get(id);
            return (
              <li key={`${id}-${index}`}>
                {parent ? (
                  <>
                    {parent.name} <span className="dr-reference">({id})</span>
                  </>
                ) : (
                  <>
                    {id}{" "}
                    <span className="dr-reference">(record not included)</span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="dr-muted">No parent references recorded</span>
      )}
    </div>
  );
}

function RecordDetails({ person }: { person: Person }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  return (
    <div className="dr-record-details">
      <button
        type="button"
        className="dr-details-toggle dr-no-print"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded(value => !value)}
      >
        <ChevronDown size={14} aria-hidden="true" />
        {expanded ? "Hide" : "Show"} record details, notes & sources
        {person.uncertainty && (
          <span className="dr-disputed-tag">Uncertain</span>
        )}
      </button>
      <div
        id={detailsId}
        className={`dr-record-content${expanded ? " dr-is-open" : ""}`}
      >
        <dl>
          <div>
            <dt>Record ID</dt>
            <dd>{person.id}</dd>
          </div>
          {person.type && (
            <div>
              <dt>Record type</dt>
              <dd>{person.type}</dd>
            </div>
          )}
          <div>
            <dt>Children status in source</dt>
            <dd>
              {person.childrenStatus === "none"
                ? "Source reports no children"
                : person.childrenStatus === "recorded"
                  ? "Children recorded (not necessarily complete)"
                  : "Unknown / not recorded"}
            </dd>
          </div>
          {person.aliases.length > 0 && (
            <div>
              <dt>Aliases</dt>
              <dd>
                <ul>
                  {person.aliases.map((alias, index) => (
                    <li key={index}>{alias}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {person.notes && (
            <div>
              <dt>Notes</dt>
              <dd>{person.notes}</dd>
            </div>
          )}
          {person.uncertainty && (
            <div className="dr-uncertainty">
              <dt>Uncertainty / disputed information</dt>
              <dd>{person.uncertainty}</dd>
            </div>
          )}
          {Object.entries(person.extra).map(([key, value]) => (
            <div key={key}>
              <dt>{key || "Unnamed extra field"}</dt>
              <dd>{value || "(empty in source)"}</dd>
            </div>
          ))}
          {person.sources.length > 0 && (
            <div>
              <dt>Sources</dt>
              <dd>
                <ul className="dr-sources">
                  {person.sources.map((source, index) => {
                    const href = sourceHref(source);
                    return (
                      <li key={index}>
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {source}
                          </a>
                        ) : (
                          source
                        )}
                      </li>
                    );
                  })}
                </ul>
              </dd>
            </div>
          )}
          {!person.notes && person.sources.length === 0 && (
            <div>
              <dt>Notes & sources</dt>
              <dd>No notes or sources recorded for this person.</dd>
            </div>
          )}
        </dl>
      </div>
    </div>
  );
}

function generationLabel(generation: number): string {
  if (generation === 1) return "Children";
  if (generation === 2) return "Grandchildren";
  if (generation === 3) return "Great-grandchildren";
  return "Later descendants";
}

/** A standalone report. Only explicit Explore buttons request a new explorer root. */
export function DescendantReport({
  people,
  personId,
  filename,
  onBack,
  onExplore,
}: DescendantReportProps) {
  const report = useMemo(
    () => collectDescendants(people, personId),
    [people, personId]
  );
  // Scope is tied to this root: a newly selected person always starts with ALL.
  const [selection, setSelection] = useState<{
    personId: string;
    scope: ReportScope;
  }>({ personId, scope: "all" });
  const scope = selection.personId === personId ? selection.scope : "all";
  const [reportDate] = useState(() => new Date());
  const dateLabel = reportDate.toLocaleDateString("en", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const scopeId = useId();
  const headingId = useId();
  const limit = scope === "all" ? Infinity : Number(scope);
  const included = report.generations.filter(
    group => group.generation <= limit
  );
  const includedCount = included.reduce(
    (count, group) => count + group.entries.length,
    0
  );
  const { root } = report;

  return (
    <main className="descendant-report" aria-labelledby={headingId}>
      <div className="dr-toolbar dr-no-print">
        <button type="button" className="dr-button" onClick={onBack}>
          <ArrowLeft size={15} aria-hidden="true" />
          Back to explorer
        </button>
        {root && (
          <button
            type="button"
            className="dr-button dr-primary"
            onClick={() => {
              if (typeof window !== "undefined") window.print();
            }}
          >
            <Printer size={15} aria-hidden="true" />
            Print / Save as PDF
          </button>
        )}
      </div>

      <header className="dr-heading">
        <span className="dr-eyebrow">FAMILY RECORDS · DESCENDANT REPORT</span>
        <h1 id={headingId}>Recorded descendants</h1>
        <p>
          All generations below one person, grouped by their shortest recorded
          link.
        </p>
        <div className="dr-provenance">
          <span>
            <FileText size={14} aria-hidden="true" />
            Source:{" "}
            <strong>
              {filename || "Loaded dataset (filename not provided)"}
            </strong>
          </span>
          <span>
            Report date:{" "}
            <time dateTime={reportDate.toISOString()}>{dateLabel}</time>
          </span>
        </div>
      </header>

      {!root ? (
        <section className="dr-empty" aria-label="Report unavailable">
          <Users size={28} aria-hidden="true" />
          <h2>
            {people.length
              ? "This person is not in the loaded dataset"
              : "No family records loaded"}
          </h2>
          <p>
            {people.length
              ? `Record ID “${personId}” could not be found. Return to the explorer and choose a person from the current source.`
              : "Return to the explorer and load a family CSV before opening a descendant report."}
          </p>
          <button
            type="button"
            className="dr-button dr-no-print"
            onClick={onBack}
          >
            Back to explorer
          </button>
        </section>
      ) : (
        <>
          <section className="dr-root" aria-label="Selected person summary">
            <div className="dr-root-heading">
              <div>
                <span className="dr-eyebrow">
                  SELECTED PERSON · NOT INCLUDED IN DESCENDANT COUNT
                </span>
                <h2>{root.name}</h2>
                <p className="dr-dates">{dates(root)}</p>
                <p className="dr-root-id">
                  Record ID: {root.id}
                  {root.type ? ` · ${root.type}` : ""}
                </p>
              </div>
              <div className="dr-root-count">
                <strong>{report.rootChildCount.toLocaleString("en")}</strong>
                <span>recorded direct children</span>
              </div>
            </div>
            <RecordedParents person={root} byId={report.byId} />
            <RecordDetails key={root.id} person={root} />
          </section>

          <div className="dr-caveat" role="note">
            <Info size={17} aria-hidden="true" />
            <p>
              This report reflects only the loaded CSV, not a complete or proven
              family history. Missing records can hide descendants; no recorded
              children does not establish childlessness. Disputed and uncertain
              parent links are kept as recorded in the CSV, not silently
              removed. Each person appears once at their shortest generation,
              but every recorded parent reference remains visible. Ancestors and
              unrelated spouses are not added. Repeated links are not followed
              again, so cycles cannot loop indefinitely.
            </p>
          </div>

          <div className="dr-scope-controls dr-no-print">
            <label htmlFor={scopeId}>Report scope</label>
            <select
              id={scopeId}
              value={scope}
              onChange={event =>
                setSelection({
                  personId,
                  scope: event.target.value as ReportScope,
                })
              }
            >
              {(["all", "1", "3", "5"] as const).map(value => (
                <option key={value} value={value}>
                  {scopeLabels[value]}
                </option>
              ))}
            </select>
            <span>
              Prints this scope with all record details shown. Choose “Save as
              PDF” in the print dialog.
            </span>
          </div>

          <section
            className="dr-summary"
            aria-label="Report counts"
            aria-live="polite"
          >
            <div>
              <strong>{includedCount.toLocaleString("en")}</strong>
              <span>unique descendants included</span>
            </div>
            <div>
              <strong>{included.length.toLocaleString("en")}</strong>
              <span>
                included {included.length === 1 ? "generation" : "generations"}
              </span>
            </div>
            <p>
              <strong>Scope: {scopeLabels[scope]}</strong>
              {scope !== "all" && (
                <span>
                  {report.totalCount.toLocaleString("en")} unique descendants
                  across {report.generationCount.toLocaleString("en")}{" "}
                  generations in the full report.
                </span>
              )}
            </p>
          </section>

          {report.totalCount === 0 ? (
            <section className="dr-empty" aria-label="No recorded descendants">
              <Users size={28} aria-hidden="true" />
              <h2>No recorded descendants in this dataset</h2>
              <p>
                {root.childrenStatus === "none"
                  ? "The source reports that this person had no children (children_status=none). No linked children are present in the loaded dataset. This remains a source claim, not independent proof."
                  : root.childrenStatus === "recorded"
                    ? "The source marks children as recorded, but no child records link to this person in the loaded dataset. Their records or parent references may be missing."
                    : "No child records link to this person in the loaded dataset. Children status is unknown; this is missing information, not evidence that they had no children."}
              </p>
            </section>
          ) : (
            <div className="dr-generations">
              {included.map(group => (
                <section
                  className="dr-generation"
                  key={group.generation}
                  aria-labelledby={`${headingId}-generation-${group.generation}`}
                >
                  <h2
                    id={`${headingId}-generation-${group.generation}`}
                    className="dr-generation-heading"
                  >
                    <span className="dr-generation-number">
                      {group.generation}
                    </span>
                    Generation {group.generation} ·{" "}
                    {generationLabel(group.generation)}
                    <span className="dr-generation-count">
                      {group.entries.length.toLocaleString("en")} unique{" "}
                      {group.entries.length === 1 ? "person" : "people"}
                    </span>
                  </h2>
                  <ol className="dr-people">
                    {group.entries.map(({ person, childCount }) => (
                      <li className="dr-person" key={person.id}>
                        <div className="dr-person-summary">
                          <div className="dr-person-name">
                            <h3>{person.name}</h3>
                            <p className="dr-dates">{dates(person)}</p>
                            <span className="dr-row-id">ID: {person.id}</span>
                          </div>
                          <RecordedParents person={person} byId={report.byId} />
                          <div className="dr-child-count">
                            <strong>{childCount.toLocaleString("en")}</strong>
                            <span>
                              recorded {childCount === 1 ? "child" : "children"}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="dr-button dr-explore dr-no-print"
                            aria-label={`Explore from ${person.name} (${person.id})`}
                            title="Open the explorer rooted at this person"
                            onClick={() => onExplore(person.id)}
                          >
                            Explore{" "}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        </div>
                        <RecordDetails person={person} />
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          )}
          <footer className="dr-footer">
            Counts are unique people, not the number of family paths. Child
            counts use all loaded records, even when report scope is limited.
          </footer>
        </>
      )}
    </main>
  );
}
