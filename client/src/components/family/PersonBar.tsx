import { ChevronRight, Crown, CircleHelp, Info, FileText } from "lucide-react";
import React, { type CSSProperties } from "react";
import type { Person } from "@/lib/family/data";
import { ageAtDeath } from "@/lib/family/age";
import { flagged, flagLabel, isPackPerson, parentageQualified, recordStatus, STATUS_LABELS } from "@/lib/family/pack";

export function PersonBar({
  person,
  count,
  selected,
  onClick,
  onInfo,
  onReport,
  colour = "#94a3b8",
}: {
  person: Person;
  count: number;
  selected: boolean;
  onClick: () => void;
  onInfo: () => void;
  onReport: () => void;
  colour?: string;
}) {
  const monarch = person.type.toLowerCase() === "monarch";
  const disputed = isPackPerson(person)
    ? parentageQualified(person) !== ""
    : /disput|parentage|identity/i.test(person.uncertainty);
  const status = recordStatus(person);
  const age = ageAtDeath(person);
  const dates = [person.birth, person.death].filter(Boolean).join(" – ");
  return (
    <div
      className={`person-bar ${selected ? "selected" : ""} ${disputed ? "disputed" : ""}`}
      style={{ "--category-colour": colour } as CSSProperties}
    >
      <span className="person-accent" aria-hidden="true" />
      <button
        className="person-explore"
        onClick={onClick}
        type="button"
        aria-pressed={selected}
        aria-label={`Explore children of ${person.name}; ${count} recorded`}
        title={`Explore ${person.name}’s children`}
      >
        <span className="person-copy">
          <span className="person-name">
            <span className="person-label">{person.name}</span>
            {monarch && <Crown size={11} aria-label="Monarch" />}
            {flagged(person) && (
              <CircleHelp size={11} aria-label={flagLabel(person)} />
            )}
            {status && status !== "researched" && (
              <span
                className={`record-dot record-${status}`}
                title={STATUS_LABELS[status] ?? status}
                aria-label={STATUS_LABELS[status] ?? status}
              />
            )}
          </span>
          <span className="person-dates-row">
            <span className="person-dates" title={dates}>
              {dates || "Dates not recorded"}
            </span>
            {age && (
              <span className="person-age" title={`Aged ${age} at death`}>
                {age}
              </span>
            )}
          </span>
        </span>
        <span className="child-count" aria-hidden="true">
          {count}
        </span>
        <ChevronRight size={12} className="person-chevron" />
      </button>
      <div className="person-actions">
        <button
          type="button"
          onClick={onInfo}
          aria-label={`Information about ${person.name}`}
          title="Open information card without changing the branch"
        >
          <Info size={13} />
        </button>
        <button
          type="button"
          onClick={onReport}
          aria-label={`Descendant report for ${person.name}`}
          title="Report of all recorded descendants"
        >
          <FileText size={13} />
        </button>
      </div>
    </div>
  );
}
