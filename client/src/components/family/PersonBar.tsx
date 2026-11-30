import { ChevronRight, Crown, CircleHelp, Info, FileText } from "lucide-react";
import React, { type CSSProperties } from "react";
import type { Person } from "@/lib/family/data";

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
  const disputed = /disput|parentage|identity/i.test(person.uncertainty);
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
            {person.uncertainty && (
              <CircleHelp size={11} aria-label={person.uncertainty} />
            )}
          </span>
          <span className="person-dates">{dates || "Dates not recorded"}</span>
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
