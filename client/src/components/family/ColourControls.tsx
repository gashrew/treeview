import React, { useId } from "react";
import type { Person } from "@/lib/family/data";
import { colourFields, NEUTRAL_COLOUR } from "@/lib/family/colours";
import "./colour-controls.css";

export interface ColourControlsProps {
  people: Person[];
  field: string;
  onFieldChange: (field: string) => void;
  colours: Map<string, string>;
  onColourChange: (category: string, colour: string) => void;
}

export function ColourControls({
  people,
  field,
  onFieldChange,
  colours,
  onColourChange,
}: ColourControlsProps) {
  const id = useId();
  const fields = colourFields(people);
  const activeField = fields.some(option => option.key === field) ? field : "";
  const entries = activeField ? [...colours.entries()] : [];

  return (
    <div className="family-colour-controls">
      <div className="family-colour-controls-row">
        <label htmlFor={`${id}-field`}>Colour by</label>
        <select
          id={`${id}-field`}
          value={activeField}
          onChange={event => onFieldChange(event.currentTarget.value)}
        >
          <option value="">None</option>
          {fields.map(option => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
        {!fields.length && (
          <span className="family-colour-controls-hint">
            No category columns with values
          </span>
        )}
      </div>
      {entries.length > 0 && (
        <details
          className="family-colour-settings"
          key={activeField}
          open={entries.length <= 8}
        >
          <summary>
            Category colours
            <span className="family-colour-category-count">
              {entries.length}
            </span>
          </summary>
          <p className="family-colour-controls-hint" id={`${id}-help`}>
            Edit a swatch to change its category colour. Colours identify
            categories, not selection or uncertainty. Blank values stay neutral.
          </p>
          <ul
            className="family-colour-category-list"
            aria-label="Category colours"
          >
            {entries.map(([category, colour], index) => {
              const label = category || "Not categorised";
              // The helper returns six-digit hex; stay safe with external maps too.
              const safeColour = /^#[\da-f]{6}$/i.test(colour)
                ? colour.toLowerCase()
                : NEUTRAL_COLOUR;
              return (
                <li key={category} className="family-colour-category">
                  {category ? (
                    <>
                      <input
                        id={`${id}-category-${index}`}
                        type="color"
                        value={safeColour}
                        aria-label={`Colour for ${label}`}
                        aria-describedby={`${id}-help`}
                        title={`Change colour for ${label}`}
                        onChange={event =>
                          onColourChange(category, event.currentTarget.value)
                        }
                      />
                      <label htmlFor={`${id}-category-${index}`}>{label}</label>
                    </>
                  ) : (
                    <>
                      <span
                        className="family-colour-neutral-swatch"
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
