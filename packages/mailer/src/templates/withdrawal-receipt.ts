import type { Locale } from "@mon/core";

import type { RenderedTemplate } from "../types.js";
import { renderHtml, renderText, type LayoutInput } from "./layout.js";

/**
 * The confirmation of receipt for a withdrawal sent through the website's
 * withdrawal function (§ 356a BGB).
 *
 * The law asks for the content of the declaration and the date and time it was
 * received, on a durable medium, without undue delay. It proves receipt only,
 * not that the withdrawal is effective, so the wording says exactly that.
 */
export interface WithdrawalReceiptPayload {
  /** The name the consumer entered. */
  name: string;
  /** The contract as the consumer identified it (booking or request number). */
  contract: string;
  /** Date and time of receipt, already formatted in the business time zone. */
  receivedAt: string;
}

interface Copy {
  subject: (contract: string) => string;
  heading: string;
  intro: string;
  declaration: (contract: string) => string;
  labels: { name: string; contract: string; received: string };
  note: string;
}

const COPY: Record<Locale, Copy> = {
  de: {
    subject: (c) => `Eingangsbestätigung Ihres Widerrufs — ${c}`,
    heading: "Ihr Widerruf ist bei uns eingegangen",
    intro: "Wir bestätigen den Eingang Ihrer Widerrufserklärung mit folgendem Inhalt:",
    declaration: (c) => `„Hiermit widerrufe ich den Vertrag ${c}.“`,
    labels: { name: "Name", contract: "Vertrag", received: "Eingegangen am" },
    note: "Diese E-Mail bestätigt den Eingang Ihrer Erklärung. Wir bearbeiten den Widerruf und melden uns bei Ihnen.",
  },
  en: {
    subject: (c) => `Receipt of your withdrawal — ${c}`,
    heading: "We have received your withdrawal",
    intro: "We confirm receipt of your declaration of withdrawal with the following content:",
    declaration: (c) => `“I hereby withdraw from the contract ${c}.”`,
    labels: { name: "Name", contract: "Contract", received: "Received on" },
    note: "This email confirms that your declaration reached us. We will process the withdrawal and get back to you.",
  },
  ar: {
    subject: (c) => `تأكيد استلام طلب إلغاء العقد — ${c}`,
    heading: "وصلنا طلب إلغاء العقد",
    intro: "نؤكد استلام إعلان إلغاء العقد بالمضمون التالي:",
    declaration: (c) => `«أُلغي بموجب هذا العقد ${c}.»`,
    labels: { name: "الاسم", contract: "العقد", received: "تاريخ الاستلام" },
    note: "تؤكد هذه الرسالة وصول إعلانك إلينا. سنعالج طلب الإلغاء ونتواصل معك.",
  },
  tr: {
    subject: (c) => `Cayma beyanınızın alındı onayı — ${c}`,
    heading: "Cayma beyanınız bize ulaştı",
    intro: "Aşağıdaki içerikle cayma beyanınızın alındığını onaylıyoruz:",
    declaration: (c) => `“${c} numaralı sözleşmeden cayıyorum.”`,
    labels: { name: "Ad", contract: "Sözleşme", received: "Alınma tarihi" },
    note: "Bu e-posta beyanınızın bize ulaştığını onaylar. Caymayı işleme alıp size dönüş yapacağız.",
  },
};

export function withdrawalReceiptTemplate(payload: WithdrawalReceiptPayload, locale: Locale): RenderedTemplate {
  const copy = COPY[locale];
  const layout: LayoutInput = {
    locale,
    heading: copy.heading,
    reason: "transaction",
    blocks: [
      { paragraph: copy.intro },
      { paragraph: copy.declaration(payload.contract) },
      {
        lines: [
          `${copy.labels.name}: ${payload.name}`,
          `${copy.labels.contract}: ${payload.contract}`,
          `${copy.labels.received}: ${payload.receivedAt}`,
        ],
      },
      { paragraph: copy.note },
    ],
  };
  return { subject: copy.subject(payload.contract), html: renderHtml(layout), text: renderText(layout) };
}
