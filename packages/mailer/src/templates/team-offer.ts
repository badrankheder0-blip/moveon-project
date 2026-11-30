import type { RenderedTemplate } from "../types.js";
import { renderHtml, renderText, type LayoutInput } from "./layout.js";

export function teamOfferTemplate(payload: { reference: string; crewUrl: string }): RenderedTemplate {
  const layout: LayoutInput = {
    locale: "de",
    heading: "Neues Auftragsangebot",
    blocks: [
      { paragraph: `Auftrag ${payload.reference} wurde Ihrem Team angeboten. Bitte antworten Sie auf der Team-Seite.` },
      { button: { label: "Angebot ansehen", url: payload.crewUrl } },
    ],
    reason: "transaction",
  };
  return { subject: `Neues Auftragsangebot ${payload.reference}`, html: renderHtml(layout), text: renderText(layout) };
}
