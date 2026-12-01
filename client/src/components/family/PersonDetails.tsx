import React from "react";
import {
  ArrowUpRight,
  BookOpen,
  Crown,
  ExternalLink,
  Info,
  Users,
  X,
  FileText,
} from "lucide-react";
import type { Person } from "@/lib/family/data";
import { agedLabel } from "@/lib/family/age";
import {
  extraValue,
  flagLabel,
  flagged,
  isPackPerson,
  otherLinks,
  PACK_JSON_FIELDS,
  PACK_PERSON_FIELDS,
  parentLinks,
  personConflicts,
  recordStatus,
  STATUS_LABELS,
} from "@/lib/family/pack";

const HIDDEN_EXTRAS = new Set<string>([
  ...PACK_PERSON_FIELDS,
  ...PACK_JSON_FIELDS,
  "spouse_ids",
  "spouse_details",
]);
const LINK_LABELS: Record<string, string> = {
  spouse: "Spouse",
  partner: "Partner",
  sibling: "Sibling",
  adoptive_parent: "Adoptive parent",
  step_parent: "Step-parent",
};

function linkify(value: string): { href?: string; label: string } {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol)
      ? { href: value, label: url.hostname.replace(/^www\./, "") }
      : { label: value };
  } catch {
    return { label: value };
  }
}

export function PersonDetails({
  person,
  people,
  parents,
  siblings,
  children,
  onStart,
  onInspect,
  onClose,
  onReport,
}: {
  person: Person | undefined;
  people?: Map<string, Person>;
  parents: Person[];
  siblings: Person[];
  children: Person[];
  onStart: (id: string) => void;
  onInspect: (id: string) => void;
  onClose?: () => void;
  onReport?: (id: string) => void;
}) {
  if (!person)
    return (
      <aside className="details-panel">
        <div className="empty-details">
          <Users size={26} />
          <h3>A person, not just a name.</h3>
          <p>Select someone to see their family, notes and sources.</p>
        </div>
      </aside>
    );
  const knownIds = new Set(parents.map(parent => parent.id));
  const unresolved = person.parentIds.filter(id => !knownIds.has(id));
  const sources = person.sources.map(linkify);
  const pack = isPackPerson(person);
  const status = recordStatus(person);
  const links = parentLinks(person);
  const others = otherLinks(person);
  const conflicts = personConflicts(person);
  const reading = extraValue(person, "further_reading")
    .split("|")
    .map(item => item.trim())
    .filter(Boolean)
    .map(linkify);
  const nameOf = (id: string) => people?.get(id)?.name ?? id;
  const facts: [string, string][] = (
    [
      ["Born as", "birth_name"],
      ["Titles", "titles"],
      ["Occupation", "occupation"],
      ["House", "house"],
      ["Born at", "birth_place"],
      ["Died at", "death_place"],
      ["Buried at", "burial_place"],
    ] as const
  )
    .map(([label, key]) => [label, extraValue(person, key).split("|").join(" · ")] as [string, string])
    .filter(([, value]) => value);
  return (
    <aside
      className="details-panel"
      id="person-details"
      aria-label="Selected person details"
    >
      <div className="details-heading">
        <span className="eyebrow">PERSON DETAILS</span>
        {onClose ? (
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close information card"
          >
            <X size={17} />
          </button>
        ) : (
          <BookOpen size={17} />
        )}
      </div>
      <div
        className={`detail-avatar ${person.type === "monarch" ? "royal" : ""}`}
      >
        {person.type === "monarch" ? <Crown size={27} /> : <Users size={25} />}
      </div>
      <h2>{person.name}</h2>
      <div className="detail-dates">
        {[person.birth, person.death].filter(Boolean).join(" – ") ||
          "Dates not recorded"}
        {agedLabel(person) && <span className="detail-age"> · {agedLabel(person)}</span>}
      </div>
      <div className="detail-badges">
        <span
          className={person.type === "monarch" ? "badge royal-badge" : "badge"}
        >
          {person.type || "Person"}
        </span>
        {flagged(person) && (
          <span className="badge uncertainty-badge">{flagLabel(person)}</span>
        )}
        {status && (
          <span className={`badge record-badge record-${status}`}>
            {STATUS_LABELS[status] ?? status}
          </span>
        )}
        {extraValue(person, "died_young") && (
          <span className="badge">Died in {extraValue(person, "died_young") === "infant" ? "infancy" : "childhood"}</span>
        )}
      </div>
      {extraValue(person, "summary") && (
        <p className="detail-summary">{extraValue(person, "summary")}</p>
      )}
      <button
        className="button secondary start-person"
        onClick={() => onStart(person.id)}
      >
        <ArrowUpRight size={15} />
        Explore from this person
      </button>
      {onReport && (
        <button
          className="button secondary report-person"
          onClick={() => onReport(person.id)}
        >
          <FileText size={15} />
          Descendant report
        </button>
      )}
      {person.uncertainty && (
        <div className="uncertainty-note">
          <Info size={15} />
          <p>
            {pack && <strong>Uncertain: </strong>}
            {person.uncertainty}
          </p>
        </div>
      )}
      {facts.length > 0 && (
        <dl className="detail-facts">
          {facts.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      <div className="detail-section">
        <h3>
          Parents <span>{parents.length}</span>
        </h3>
        {parents.length > 0 && (
          <p className="section-explanation">
            Choose a parent to start a new branch from them.
          </p>
        )}
        {parents.length ? (
          parents.map(parent => {
            const link = links[parent.id];
            const qualified = link && link.status && link.status !== "secure";
            return (
              <div key={parent.id}>
                <button
                  className="relative-link"
                  onClick={() => onStart(parent.id)}
                >
                  {parent.name}
                  <ArrowUpRight size={14} />
                </button>
                {(qualified || link?.legitimate === "no" || link?.note) && (
                  <p className="link-note">
                    {qualified && <strong>{STATUS_LABELS[link.status] ?? link.status}. </strong>}
                    {link?.legitimate === "no" && "Illegitimate. "}
                    {link?.note}
                  </p>
                )}
              </div>
            );
          })
        ) : (
          <p className="muted">No parents recorded in this dataset.</p>
        )}
        {unresolved.map(id => (
          <p className="muted" key={id}>
            Parent reference: {id} (record not included)
          </p>
        ))}
      </div>
      <div className="detail-section">
        <h3>
          Children <span>{children.length}</span>
        </h3>
        {children.length ? (
          children.map(child => (
            <button
              className="relative-link"
              key={child.id}
              onClick={() => onStart(child.id)}
            >
              {child.name}
              <ArrowUpRight size={14} />
            </button>
          ))
        ) : (
          <p className="muted">
            {person.childrenStatus === "none"
              ? "Recorded as having no children."
              : "No children recorded. This does not establish that this person was childless."}
          </p>
        )}
      </div>
      {others.length > 0 && (
        <div className="detail-section">
          <h3>
            Marriages and other relationships <span>{others.length}</span>
          </h3>
          {others.map((link, index) => (
            <div key={`${link.type}-${link.with}-${index}`}>
              <button
                className="relative-link"
                onClick={() => onInspect(link.with)}
              >
                {LINK_LABELS[link.type] ?? link.type}: {nameOf(link.with)}
                <ArrowUpRight size={14} />
              </button>
              <p className="link-note">
                {[
                  link.status && link.status !== "married" ? link.status : "",
                  link.start || link.end ? `${link.start || "?"}–${link.end || "?"}` : "",
                  link.end_reason ? `ended by ${link.end_reason}` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                {link.note ? ` ${link.note}` : ""}
                {!link.sources.length && " (no source yet)"}
              </p>
            </div>
          ))}
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="detail-section">
          <h3>
            Where sources disagree <span>{conflicts.length}</span>
          </h3>
          {conflicts.map((conflict, index) => (
            <div className="conflict" key={index}>
              <strong>{conflict.field}</strong>
              <ul>
                {conflict.values.map((item, i) => {
                  const letter = "abcd"[i];
                  const source = linkify(item.source);
                  return (
                    <li key={i} className={conflict.chosen === letter ? "chosen" : ""}>
                      {item.value}
                      {item.source && (
                        <>
                          {" — "}
                          {source.href ? (
                            <a href={source.href} target="_blank" rel="noopener noreferrer">
                              {source.label}
                            </a>
                          ) : (
                            source.label
                          )}
                        </>
                      )}
                      {conflict.chosen === letter && " ✓ used"}
                    </li>
                  );
                })}
              </ul>
              {conflict.reason && <p className="link-note">{conflict.reason}</p>}
              {!conflict.chosen && <p className="link-note">Not yet resolved.</p>}
            </div>
          ))}
        </div>
      )}
      {siblings.length > 0 && (
        <div className="detail-section">
          <h3>
            Siblings <span>{siblings.length}</span>
          </h3>
          <p className="section-explanation">
            People sharing a recorded parent. Full and half-siblings are not
            distinguished.
          </p>
          {siblings.map(sibling => (
            <button
              className="relative-link"
              key={sibling.id}
              onClick={() => onInspect(sibling.id)}
            >
              {sibling.name}
              <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
      {person.aliases.length > 0 && (
        <div className="detail-section">
          <h3>Also known as</h3>
          <p>{person.aliases.join(" · ")}</p>
        </div>
      )}
      {person.notes &&
        (pack ? (
          <details className="detail-section">
            <summary>
              <h3>Research notes</h3>
            </summary>
            <p className="historical-notes">{person.notes}</p>
          </details>
        ) : (
          <div className="detail-section">
            <h3>Historical notes</h3>
            <p className="historical-notes">{person.notes}</p>
          </div>
        ))}
      {reading.length > 0 && (
        <div className="detail-section">
          <h3>Further reading</h3>
          {reading.map((item, index) =>
            item.href ? (
              <a className="source-link" href={item.href} target="_blank" rel="noopener noreferrer" key={index}>
                {item.label}
                <ExternalLink size={13} />
              </a>
            ) : (
              <p key={index}>{item.label}</p>
            )
          )}
        </div>
      )}
      {Object.entries(person.extra)
        .filter(([key, value]) => value && !HIDDEN_EXTRAS.has(key))
        .map(([key, value]) => (
          <div className="detail-section" key={key}>
            <h3>{key}</h3>
            <p>{value}</p>
          </div>
        ))}
      {sources.length > 0 && (
        <div className="detail-section">
          <h3>
            Sources <span>{sources.length}</span>
          </h3>
          {sources.map((source, index) =>
            source.href ? (
              <a
                className="source-link"
                href={source.href}
                target="_blank"
                rel="noopener noreferrer"
                key={`${source.href}-${index}`}
              >
                {source.label}
                <ExternalLink size={13} />
              </a>
            ) : (
              <p key={`${source.label}-${index}`}>{source.label}</p>
            )
          )}
        </div>
      )}
      <div className="record-id">
        Record ID <code>{person.id}</code>
        {extraValue(person, "checked_by") && (
          <span>
            {" "}· last checked by {extraValue(person, "checked_by")}
            {extraValue(person, "checked_on") && `, ${extraValue(person, "checked_on")}`}
          </span>
        )}
        {extraValue(person, "pack") && <span> · pack: {extraValue(person, "pack")}</span>}
      </div>
    </aside>
  );
}
