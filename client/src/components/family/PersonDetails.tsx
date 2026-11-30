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

export function PersonDetails({
  person,
  parents,
  siblings,
  children,
  onStart,
  onInspect,
  onClose,
  onReport,
}: {
  person: Person | undefined;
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
  const sources: { href?: string; label: string }[] = person.sources.map(
    source => {
      try {
        const url = new URL(source);
        return ["http:", "https:"].includes(url.protocol)
          ? { href: source, label: url.hostname.replace(/^www\./, "") }
          : { label: source };
      } catch {
        return { label: source };
      }
    }
  );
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
      </div>
      <div className="detail-badges">
        <span
          className={person.type === "monarch" ? "badge royal-badge" : "badge"}
        >
          {person.type || "Person"}
        </span>
        {person.uncertainty && (
          <span className="badge uncertainty-badge">Uncertain information</span>
        )}
      </div>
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
          <p>{person.uncertainty}</p>
        </div>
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
          parents.map(parent => (
            <button
              className="relative-link"
              key={parent.id}
              onClick={() => onStart(parent.id)}
            >
              {parent.name}
              <ArrowUpRight size={14} />
            </button>
          ))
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
      {person.notes && (
        <div className="detail-section">
          <h3>Historical notes</h3>
          <p className="historical-notes">{person.notes}</p>
        </div>
      )}
      {Object.entries(person.extra)
        .filter(([, value]) => value)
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
      </div>
    </aside>
  );
}
