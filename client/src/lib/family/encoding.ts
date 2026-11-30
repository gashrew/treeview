/** CSV byte decoding and repair of complete UTF-8-as-single-byte sequences. */
const windowsDecoder = new TextDecoder("windows-1252");
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });
const byteForCharacter = new Map<string, number>();

// Also accept Latin-1 C1 controls, which some older CSV tools retain verbatim.
for (let byte = 0x80; byte <= 0xff; byte += 1) {
  byteForCharacter.set(String.fromCharCode(byte), byte);
  byteForCharacter.set(windowsDecoder.decode(Uint8Array.of(byte)), byte);
}
const continuationCharacters = [...byteForCharacter]
  .filter(([, byte]) => byte >= 0x80 && byte <= 0xbf)
  .map(
    ([character]) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
  )
  .join("");
const continuation = `[${continuationCharacters}]`;
const damagedSequence = new RegExp(
  `[\\u00c2-\\u00df]${continuation}|` +
    `[\\u00e0-\\u00ef]${continuation}{2}|` +
    `[\\u00f0-\\u00f4]${continuation}{3}`,
  "g"
);

export function repairTextEncoding(value: string): {
  text: string;
  repairs: number;
} {
  let text = value;
  let repairs = 0;
  // Bounded passes cover common double-encoding without a whole-string recode.
  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false;
    text = text.replace(damagedSequence, sequence => {
      const bytes = Uint8Array.from(
        [...sequence].map(character => byteForCharacter.get(character)!)
      );
      try {
        const restored = strictUtf8.decode(bytes);
        // Never introduce controls or replacement characters into names/IDs.
        if (!restored || /[\u0000-\u009f\ufffd]/.test(restored))
          return sequence;
        repairs += 1;
        changed = true;
        return restored;
      } catch {
        // Not a complete valid UTF-8 sequence: leave the original text intact.
        return sequence;
      }
    });
    if (!changed) break;
  }
  return { text, repairs };
}

export type CsvEncoding = "UTF-8" | "UTF-16 LE" | "UTF-16 BE" | "Windows-1252";

/** Honor explicit BOMs; prefer lossless UTF-8, then common Windows CSV bytes. */
export function decodeCsvBytes(buffer: ArrayBuffer): {
  text: string;
  encoding: CsvEncoding;
} {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: new TextDecoder("utf-16le", { fatal: true }).decode(bytes),
      encoding: "UTF-16 LE",
    };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: new TextDecoder("utf-16be", { fatal: true }).decode(bytes),
      encoding: "UTF-16 BE",
    };
  }
  // A declared UTF-8 file must not silently fall back if its bytes are corrupt.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: strictUtf8.decode(bytes), encoding: "UTF-8" };
  }
  try {
    return { text: strictUtf8.decode(bytes), encoding: "UTF-8" };
  } catch {
    return { text: windowsDecoder.decode(bytes), encoding: "Windows-1252" };
  }
}

/** A UTF-8 marker helps Windows/Excel open downloads without mangling punctuation. */
export function csvDownloadText(text: string): string {
  return `\uFEFF${text.replace(/^\uFEFF/, "")}`;
}
