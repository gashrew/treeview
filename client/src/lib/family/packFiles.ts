/** Browser-side reading of pack files: CSV/JSON as text, .xlsx as sheets. Nothing is uploaded. */
import readXlsxFile from "read-excel-file/browser";
import { decodeCsvBytes } from "./encoding";
import { packFromFiles, sheetRows, type PackFile, type PackInput } from "./pack";

export async function readPackFiles(files: File[]): Promise<PackInput> {
  if (!files.length) throw new Error("No files were selected.");
  const read: PackFile[] = [];
  for (const file of files) {
    if (/\.xlsx$/i.test(file.name)) {
      const sheets = await readXlsxFile(file);
      read.push({
        name: file.name,
        sheets: Object.fromEntries(
          sheets.map(sheet => [sheet.sheet.trim().toLowerCase(), sheetRows(sheet.data as unknown[][])])
        ),
      });
    } else if (/\.(csv|tsv|json)$/i.test(file.name)) {
      read.push({ name: file.name, text: decodeCsvBytes(await file.arrayBuffer()).text });
    }
  }
  // Use the folder name when a whole folder was chosen, otherwise the first file's name.
  const relative = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath;
  const label = relative?.includes("/") ? relative.split("/")[0] : files[0].name.replace(/\.[^.]+$/, "");
  return packFromFiles(read, label);
}

/** Fetch a pack published alongside the app (used only for the built-in sample). */
export async function fetchPack(base: string): Promise<PackInput> {
  const files: PackFile[] = [];
  for (const name of ["pack.json", "people.csv", "relationships.csv", "conflicts.csv", "periods.csv"]) {
    const response = await fetch(`${base}/${name}`);
    if (!response.ok) {
      if (name === "people.csv" || name === "relationships.csv")
        throw new Error(`The sample pack is missing ${name}.`);
      continue;
    }
    const text = decodeCsvBytes(await response.arrayBuffer()).text;
    // Single-page hosting answers missing files with index.html; ignore those.
    if (text.trimStart().startsWith("<")) {
      if (name === "people.csv" || name === "relationships.csv")
        throw new Error(`The sample pack is missing ${name}.`);
      continue;
    }
    files.push({ name, text });
  }
  return packFromFiles(files, base.split("/").pop() || "pack");
}
