import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { logger } from "./logger.js";

// Match the website lockup and typography. The API image bundles the assets.
const logoPath = new URL("../../../web/public/images/brand/logo-lockup.png", import.meta.url);
const fontPath = new URL("../../assets/quote-fonts/", import.meta.url);
const ARABIC_TEXT = /\p{Script=Arabic}/u;

export const pdfBrand = {
  ink: "#1d2220",
  muted: "#5b625e",
  red: "#d71635",
  border: "#e3e5de",
};

export function loadPdfBrandLogo(): Promise<Buffer | null> {
  return readFile(logoPath).catch((err: unknown) => {
    logger.warn({ err }, "Could not load the PDF brand logo");
    return null;
  });
}

export function registerPdfBrandFonts(doc: PDFKit.PDFDocument): void {
  doc.registerFont("R", fileURLToPath(new URL("DM-Sans-Regular.ttf", fontPath)));
  doc.registerFont("B", fileURLToPath(new URL("DM-Sans-Bold.ttf", fontPath)));
  doc.registerFont("Heading", fileURLToPath(new URL("Outfit-Bold.ttf", fontPath)));
  doc.registerFont("Arabic", fileURLToPath(new URL("IBM-Plex-Sans-Arabic-Regular.ttf", fontPath)));
  doc.registerFont("ArabicBold", fileURLToPath(new URL("IBM-Plex-Sans-Arabic-Bold.ttf", fontPath)));
  arabicLinesRightToLeft(doc);
}

/**
 * fontkit takes a line's script from its first letter, so an Arabic line
 * that starts with a Latin word ("A: الطابق 2") was laid out left to right
 * and came out backwards. Any line with Arabic in it is laid out as Arabic,
 * right to left — what pdfVisualText prepares it for.
 */
function arabicLinesRightToLeft(doc: PDFKit.PDFDocument): void {
  doc.font("Arabic");
  const font = (doc as unknown as { _font?: { font?: object } })._font?.font;
  const proto = font ? (Object.getPrototypeOf(font) as { layout?: (...args: unknown[]) => unknown; __arabicRtl?: boolean }) : null;
  doc.font("R");
  if (!proto?.layout || proto.__arabicRtl) return;
  const layout = proto.layout;
  proto.layout = function (this: unknown, string: unknown, features: unknown, script: unknown, ...rest: unknown[]) {
    const arabic = script == null && typeof string === "string" && ARABIC_TEXT.test(string);
    return layout.call(this, string, features, arabic ? "arab" : script, ...rest);
  };
  proto.__arabicRtl = true;
}

/** Bidi marks the fonts have no glyph for; the layout sets the direction itself. */
export const pdfPlainText = (text: string) => text.replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, "");

export const pdfTextFont = (text: string, bold = false) =>
  ARABIC_TEXT.test(text) ? (bold ? "ArabicBold" : "Arabic") : (bold ? "B" : "R");

/**
 * PDFKit lays a line with Arabic in it out right to left as one run, which
 * turns the numbers and Latin words inside it around ("641" → "146"). Such
 * runs are turned around beforehand so they read correctly on the page.
 */
const LTR_RUN = /[0-9A-Za-z\u00C0-\u024F@€$%+#&_][0-9A-Za-z\u00C0-\u024F@€$%+#&_.,:/\-–·' ]*[0-9A-Za-z\u00C0-\u024F@€$%+#&_]|[0-9A-Za-z€]/g;
export const pdfVisualText = (text: string) =>
  ARABIC_TEXT.test(text) ? text.replace(LTR_RUN, (run) => Array.from(run).reverse().join("")) : text;

// PDFKit shapes the full Arabic line with explicit features. Its default word
// cache would lay out each word separately in left-to-right order.
export const pdfTextFeatures = (text: string) => ARABIC_TEXT.test(text) ? { features: [] } : {};

export function drawPdfBrandHeader(doc: PDFKit.PDFDocument, input: {
  logo: Buffer | null;
  companyName: string;
  title: string;
  subtitle: string;
}): void {
  const { left, right, top } = doc.page.margins;
  const edge = doc.page.width - right;
  const width = edge - left;
  if (input.logo) {
    doc.image(input.logo, left, top, { fit: [72, 48], valign: "center" });
  } else {
    doc.font(pdfTextFont(input.companyName, true)).fontSize(16).fillColor(pdfBrand.red)
      .text(input.companyName, left, top + 12, { width: 107, ...pdfTextFeatures(input.companyName) });
  }
  const titleX = left + 126;
  const titleArea = { width: width - 126, align: "right" } as const;
  doc.font("Heading").fontSize(29).fillColor(pdfBrand.ink).text(input.title, titleX, top + 1, titleArea);
  doc.font("R").fontSize(10).fillColor(pdfBrand.muted).text(input.subtitle, titleX, doc.y + 4, titleArea);

  const ruleY = Math.max(top + 62, doc.y + 11);
  doc.moveTo(left, ruleY).lineTo(edge, ruleY).lineWidth(0.65).strokeColor(pdfBrand.red).stroke();
  doc.y = ruleY + 23;
}
