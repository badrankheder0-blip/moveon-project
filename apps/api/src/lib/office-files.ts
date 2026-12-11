export type OfficeFileExtension = "pdf" | "xlsx" | "xls" | "csv" | "jpg" | "png" | "webp";

export interface OfficeFileFormat {
  extension: OfficeFileExtension;
  contentType: string;
}

export const OFFICE_FILE_FORMATS: Record<OfficeFileExtension, OfficeFileFormat> = {
  pdf: { extension: "pdf", contentType: "application/pdf" },
  xlsx: { extension: "xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  xls: { extension: "xls", contentType: "application/vnd.ms-excel" },
  csv: { extension: "csv", contentType: "text/csv; charset=utf-8" },
  jpg: { extension: "jpg", contentType: "image/jpeg" },
  png: { extension: "png", contentType: "image/png" },
  webp: { extension: "webp", contentType: "image/webp" },
};

export const PDF_AND_EXCEL: readonly OfficeFileExtension[] = ["pdf", "xlsx", "xls", "csv"];
export const PDF_EXCEL_AND_PHOTOS: readonly OfficeFileExtension[] = ["pdf", "xlsx", "xls", "csv", "jpg", "png", "webp"];

const startsWith = (bytes: Buffer, signature: number[]) => signature.every((byte, i) => bytes[i] === byte);

function looksLikeText(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, 64 * 1024);
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) return false;
  }
  return sample.length > 0;
}

export function detectOfficeFile(bytes: Buffer, originalName: string, allowed: readonly OfficeFileExtension[]): OfficeFileFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(originalName)?.[1]?.toLowerCase() ?? "";
  let format: OfficeFileFormat | null = null;

  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) format = OFFICE_FILE_FORMATS.pdf;
  else if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && bytes.includes("xl/")) format = OFFICE_FILE_FORMATS.xlsx;
  else if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) && ext === "xls") format = OFFICE_FILE_FORMATS.xls;
  else if (startsWith(bytes, [0xff, 0xd8, 0xff])) format = OFFICE_FILE_FORMATS.jpg;
  else if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) format = OFFICE_FILE_FORMATS.png;
  else if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && bytes.subarray(8, 12).toString("latin1") === "WEBP") format = OFFICE_FILE_FORMATS.webp;
  else if (ext === "csv" && looksLikeText(bytes)) format = OFFICE_FILE_FORMATS.csv;

  if (!format || !allowed.includes(format.extension)) return null;
  return format;
}

/**
 * Any file at all, for places where staff attach whatever they have. Known
 * formats keep their real type; everything else is stored as an opaque
 * download (octet-stream) under its own extension, so the browser never
 * renders it. Callers must serve it as an attachment with nosniff.
 */
export function anyFile(bytes: Buffer, originalName: string): { name: string; contentType: string } {
  const known = detectOfficeFile(bytes, originalName, PDF_EXCEL_AND_PHOTOS);
  if (known) return { name: officeFileName(originalName, known), contentType: known.contentType };
  const ext = /\.([a-z0-9]{1,10})$/i.exec(originalName)?.[1]?.toLowerCase();
  const base = officeFileName(originalName, { extension: "pdf", contentType: "" }).replace(/\.pdf$/, "");
  return { name: ext ? `${base}.${ext}` : base, contentType: "application/octet-stream" };
}

export function officeFileName(name: string, format: OfficeFileFormat): string {
  const base = name
    .normalize("NFC")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N} ._()-]+/gu, "_")
    .trim()
    .slice(0, 80);
  return `${base || "datei"}.${format.extension}`;
}
