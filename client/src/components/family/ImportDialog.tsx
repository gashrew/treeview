import { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  FileSpreadsheet,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import {
  parseCSV,
  suggestMapping,
  importFamilyCSV,
  type ColumnMapping,
  type CsvTable,
  type FamilyDataset,
} from "@/lib/family/data";
import { decodeCsvBytes, type CsvEncoding } from "@/lib/family/encoding";

export function ImportDialog({
  onClose,
  onImport,
}: {
  onClose: () => void;
  onImport: (dataset: FamilyDataset, name: string) => void;
}) {
  const [table, setTable] = useState<CsvTable | null>(null);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [mapping, setMapping] = useState<ColumnMapping>({
    name: "",
    id: "",
    parents: [],
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [encoding, setEncoding] = useState<CsvEncoding>("UTF-8");
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      if (!/\.(csv|tsv)$/i.test(file.name))
        throw new Error("Choose a CSV or TSV file.");
      if (file.size > 20 * 1024 * 1024)
        throw new Error(
          "For this prototype, choose a file smaller than 20 MB."
        );
      const decoded = decodeCsvBytes(await file.arrayBuffer());
      const parsed = parseCSV(decoded.text);
      if (!parsed.rows.length)
        throw new Error("The file needs a header and at least one person.");
      setText(decoded.text);
      setEncoding(decoded.encoding);
      setTable(parsed);
      setName(file.name);
      setMapping(suggestMapping(parsed.headers));
    } catch (problem) {
      setError(
        problem instanceof Error ? problem.message : "Could not read the file."
      );
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const apply = () => {
    setError("");
    try {
      onImport(importFamilyCSV(text, mapping), name);
      onClose();
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : "Could not import the file."
      );
    }
  };
  const selectField = (
    label: string,
    value: string,
    update: (value: string) => void,
    required = false
  ) => (
    <label className="mapping-field">
      <span>
        {label}
        {required && <b> *</b>}
      </span>
      <select value={value} onChange={event => update(event.target.value)}>
        <option value="">
          {required ? "Select a column" : "Not included"}
        </option>
        {table?.headers.map(header => (
          <option value={header} key={header}>
            {header}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div
      className="modal-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="import-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Import family CSV"
        onKeyDown={event => {
          if (event.key === "Escape") onClose();
        }}
      >
        <div className="modal-heading">
          <div>
            <span className="eyebrow">YOUR DATA, YOUR FAMILY</span>
            <h2>Import a family CSV</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close import"
          >
            <X size={19} />
          </button>
        </div>
        <p className="modal-intro">
          Use your own headers. Tell us which columns identify people and their
          parents; we’ll build the relationships.
        </p>
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,text/csv,text/tab-separated-values"
          hidden
          onChange={event => void choose(event.target.files?.[0])}
        />
        <button
          className="drop-zone"
          onClick={() => input.current?.click()}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            void choose(event.dataTransfer.files[0]);
          }}
          disabled={busy}
        >
          {table ? <FileSpreadsheet size={27} /> : <Upload size={27} />}
          <strong>
            {busy ? "Reading file…" : name || "Drop a CSV here, or browse"}
          </strong>
          <span>
            {table
              ? `${table.rows.length} rows · ${table.headers.length} columns · Click to choose another file`
              : "Comma, semicolon and tab-separated files · up to 20 MB"}
          </span>
        </button>
        {table && (
          <>
            <p className="modal-intro" role="status">
              Read as {encoding}.
              {table.encodingRepairs > 0
                ? ` Repaired ${table.encodingRepairs} garbled text ${table.encodingRepairs === 1 ? "sequence" : "sequences"}; the preview below shows the restored text.`
                : " Names and punctuation are preserved."}{" "}
              Your original file is not changed.
            </p>
            <div className="mapping-grid">
              {selectField(
                "Person’s name",
                mapping.name,
                value => setMapping({ ...mapping, name: value }),
                true
              )}
              {selectField("Unique person ID", mapping.id, value =>
                setMapping({ ...mapping, id: value })
              )}
              {selectField(
                "Parent(s) / first parent",
                mapping.parents[0] || "",
                value =>
                  setMapping({
                    ...mapping,
                    parents: [value, ...mapping.parents.slice(1)].filter(
                      Boolean
                    ),
                  }),
                true
              )}
              {selectField(
                "Second parent (optional)",
                mapping.parents[1] || "",
                value =>
                  setMapping({
                    ...mapping,
                    parents: [mapping.parents[0], value].filter(Boolean),
                  })
              )}
            </div>
            <div className="mapping-help">
              <AlertCircle size={15} />
              <p>
                Parent values should match a person’s ID or an unambiguous name.
                For multiple parents in one cell, separate them with{" "}
                <code>|</code>. IDs are recommended when names repeat.
              </p>
            </div>
            <div className="csv-preview">
              <table>
                <thead>
                  <tr>
                    {table.headers.slice(0, 5).map(header => (
                      <th key={header}>{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.slice(0, 3).map((row, index) => (
                    <tr key={index}>
                      {table.headers.slice(0, 5).map(header => (
                        <td key={header}>{row[header] || "—"}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {error && (
          <div className="import-error" role="alert">
            <AlertCircle size={17} />
            <p>{error}</p>
          </div>
        )}
        <div className="privacy-note">
          <ShieldCheck size={15} />
          Files are processed in your browser, not uploaded to a server.
        </div>
        <div className="modal-footer">
          <a href="/data/william-family-excel.csv" download>
            Download starter CSV
          </a>
          <div>
            <button className="button secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              className="button primary"
              disabled={
                !table || !mapping.name || !mapping.parents.length || busy
              }
              onClick={apply}
            >
              Explore this family
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
