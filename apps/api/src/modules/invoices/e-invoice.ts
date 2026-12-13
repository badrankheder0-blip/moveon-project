import type { CustomerSnapshot, InvoiceRow } from "./invoices.service.js";

/**
 * The invoice as an XRechnung: the structured e-invoice (EN 16931, in the
 * UN/CEFACT CII syntax, XRechnung 3.0 rules) that German businesses must be
 * able to receive since 2025 and must issue to other businesses from 2027
 * (turnover over €800,000 in 2026) or 2028 (everyone else).
 *
 * Built from the issued invoice's own snapshot, so it says exactly what the
 * PDF says. The invoice's lines carry gross amounts; the XML wants net, so
 * each line's net is derived and the last line absorbs the rounding, and the
 * VAT is recomputed from the net the way EN 16931 checks it (BR-CO-17) with
 * any cent of difference to the issued total carried as the rounding amount
 * (BT-114) — the amount payable is always the invoice's own.
 *
 * A cancellation invoice becomes a credit note (381) naming the invoice it
 * reverses.
 */

export class EInvoiceIncomplete extends Error {
  constructor(public readonly missing: string[]) {
    super(`Für die E-Rechnung fehlt: ${missing.join(", ")}`);
  }
}

const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cents = (value: string | number) => Math.round(Number(value) * 100);
const amount = (c: number) => (c / 100).toFixed(2);
const day = (iso: string) => iso.slice(0, 10).replace(/-/g, "");

/** "Königsallee 1, 40212 Düsseldorf" → street, postcode, city. */
function splitAddress(address: string | undefined) {
  const parts = (address ?? "").split(/,\s*/).map((part) => part.trim()).filter(Boolean);
  const cityPart = [...parts].reverse().find((part) => /\b\d{5}\b/.test(part));
  const match = cityPart?.match(/(\d{5})\s+(.+)/);
  const street = parts.filter((part) => part !== cityPart && !/^(deutschland|germany)$/i.test(part)).join(", ");
  return { street, postcode: match?.[1] ?? "", city: match?.[2] ?? "" };
}

interface Line {
  name: string;
  quantity: number;
  unit: string;
  priceC: number;
  netC: number;
}

function linesOf(invoice: InvoiceRow, netTotalC: number, rate: number, sign: 1 | -1): Line[] {
  const lines = invoice.lines.map((line) => {
    const gross = cents(line.amount) * sign;
    const exactQty = typeof line.qty === "number" && typeof line.unitNet === "number" && line.qty !== 0;
    const netC = exactQty ? Math.round((line.qty as number) * sign * cents(line.unitNet as number)) : Math.round(gross / (1 + rate / 100));
    return { name: [line.label, line.detail].filter(Boolean).join(" — "), netC, qty: exactQty ? (line.qty as number) * sign : null, unitC: exactQty ? cents(line.unitNet as number) : null, unit: line.unit };
  });
  // The last line takes whatever rounding separates the lines' sum from the invoice's net.
  const drift = netTotalC - lines.reduce((sum, line) => sum + line.netC, 0);
  if (lines.length) lines[lines.length - 1]!.netC += drift;

  return lines.map((line) => {
    // Quantity × price must give the line's net, and a price is never
    // negative (BR-27): a negative line is a negative quantity.
    if (line.qty !== null && line.unitC !== null && Math.round(line.qty * line.unitC) === line.netC && line.unitC >= 0) {
      return { name: line.name, quantity: line.qty, unit: /std|stunde|h\b/i.test(line.unit ?? "") ? "HUR" : "C62", priceC: line.unitC, netC: line.netC };
    }
    return { name: line.name, quantity: line.netC < 0 ? -1 : 1, unit: "C62", priceC: Math.abs(line.netC), netC: line.netC };
  });
}

export function buildXRechnung(invoice: InvoiceRow, orderReference: string | null): string {
  const seller = invoice.seller;
  const customer = invoice.customer as CustomerSnapshot;
  const credit = Boolean(invoice.details?.cancels);
  const sign: 1 | -1 = credit ? -1 : 1;
  const rate = Number(invoice.vatRate);

  const sellerAddress = splitAddress(seller.address);
  const buyerAddress = splitAddress(customer.address);
  const missing = [
    !seller.name && "Firmenname",
    !sellerAddress.postcode && "Firmenadresse mit PLZ",
    !seller.email && "Firmen-E-Mail",
    !seller.phone && "Firmen-Telefon",
    !seller.vatId && !seller.taxNumber && "USt-IdNr. oder Steuernummer",
    !seller.iban && !credit && "IBAN",
    !customer.email && "E-Mail des Kunden",
    !buyerAddress.postcode && "Adresse des Kunden mit PLZ",
  ].filter((entry): entry is string => Boolean(entry));
  if (missing.length) throw new EInvoiceIncomplete(missing);

  const netC = cents(invoice.netAmount) * sign;
  const taxC = Math.round((netC * rate) / 100);
  const grossC = cents(invoice.totalGross) * sign;
  const roundingC = grossC - (netC + taxC);
  const lines = linesOf(invoice, netC, rate, sign);
  const reference = orderReference ?? customer.reference ?? invoice.number;
  const serviceDay = customer.serviceDates?.[0];

  const tax = (inner: string) => `<ram:ApplicableTradeTax>${inner}</ram:ApplicableTradeTax>`;
  const party = (name: string, address: ReturnType<typeof splitAddress>, email: string, extra: { contact?: string; vatId?: string; taxNumber?: string }) =>
    [
      `<ram:Name>${esc(name)}</ram:Name>`,
      extra.contact ?? "",
      `<ram:PostalTradeAddress><ram:PostcodeCode>${esc(address.postcode)}</ram:PostcodeCode>${address.street ? `<ram:LineOne>${esc(address.street)}</ram:LineOne>` : ""}<ram:CityName>${esc(address.city)}</ram:CityName><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>`,
      `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${esc(email)}</ram:URIID></ram:URIUniversalCommunication>`,
      extra.vatId ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${esc(extra.vatId.replace(/\s+/g, ""))}</ram:ID></ram:SpecifiedTaxRegistration>` : "",
      extra.taxNumber ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${esc(extra.taxNumber)}</ram:ID></ram:SpecifiedTaxRegistration>` : "",
    ].join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">
<rsm:ExchangedDocumentContext>
<ram:BusinessProcessSpecifiedDocumentContextParameter><ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID></ram:BusinessProcessSpecifiedDocumentContextParameter>
<ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
</rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument>
<ram:ID>${esc(invoice.number)}</ram:ID>
<ram:TypeCode>${credit ? "381" : "380"}</ram:TypeCode>
<ram:IssueDateTime><udt:DateTimeString format="102">${day(invoice.issueDate)}</udt:DateTimeString></ram:IssueDateTime>
${credit ? `<ram:IncludedNote><ram:Content>${esc(`Stornorechnung zu ${invoice.details?.cancels}${invoice.details?.cancelReason ? ` — ${invoice.details.cancelReason}` : ""}`)}</ram:Content></ram:IncludedNote>` : ""}
${seller.register || seller.managingDirector ? `<ram:IncludedNote><ram:Content>${esc([seller.register, seller.managingDirector ? `Geschäftsführung: ${seller.managingDirector}` : ""].filter(Boolean).join(" · "))}</ram:Content><ram:SubjectCode>REG</ram:SubjectCode></ram:IncludedNote>` : ""}
</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${lines
  .map(
    (line, index) => `<ram:IncludedSupplyChainTradeLineItem>
<ram:AssociatedDocumentLineDocument><ram:LineID>${index + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct><ram:Name>${esc(line.name)}</ram:Name></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amount(line.priceC)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${line.unit}">${line.quantity}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement>${tax(`<ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent>`)}<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amount(line.netC)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
</ram:IncludedSupplyChainTradeLineItem>`,
  )
  .join("\n")}
<ram:ApplicableHeaderTradeAgreement>
<ram:BuyerReference>${esc(reference)}</ram:BuyerReference>
<ram:SellerTradeParty>${party(seller.name ?? "", sellerAddress, seller.email ?? "", {
    contact: `<ram:DefinedTradeContact><ram:PersonName>${esc(seller.managingDirector || seller.name || "")}</ram:PersonName><ram:TelephoneUniversalCommunication><ram:CompleteNumber>${esc(seller.phone ?? "")}</ram:CompleteNumber></ram:TelephoneUniversalCommunication><ram:EmailURIUniversalCommunication><ram:URIID>${esc(seller.email ?? "")}</ram:URIID></ram:EmailURIUniversalCommunication></ram:DefinedTradeContact>`,
    ...(seller.vatId ? { vatId: seller.vatId } : {}),
    ...(seller.taxNumber ? { taxNumber: seller.taxNumber } : {}),
  })}</ram:SellerTradeParty>
<ram:BuyerTradeParty>${party(customer.company || customer.name, buyerAddress, customer.email ?? "", customer.vatId ? { vatId: customer.vatId } : {})}</ram:BuyerTradeParty>
</ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery>${serviceDay ? `<ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">${day(serviceDay)}</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent>` : ""}</ram:ApplicableHeaderTradeDelivery>
<ram:ApplicableHeaderTradeSettlement>
<ram:PaymentReference>${esc(credit ? invoice.details?.cancels ?? invoice.number : invoice.number)}</ram:PaymentReference>
<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
${seller.iban ? `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${esc(seller.iban.replace(/\s+/g, ""))}</ram:IBANID><ram:AccountName>${esc(seller.name ?? "")}</ram:AccountName></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>` : ""}
${tax(`<ram:CalculatedAmount>${amount(taxC)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>${amount(netC)}</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent>`)}
${credit ? "" : `<ram:SpecifiedTradePaymentTerms><ram:Description>${esc(`Zahlbar ohne Abzug bis ${invoice.dueDate.split("-").reverse().join(".")}`)}</ram:Description><ram:DueDateDateTime><udt:DateTimeString format="102">${day(invoice.dueDate)}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>`}
<ram:SpecifiedTradeSettlementHeaderMonetarySummation>
<ram:LineTotalAmount>${amount(netC)}</ram:LineTotalAmount>
<ram:TaxBasisTotalAmount>${amount(netC)}</ram:TaxBasisTotalAmount>
<ram:TaxTotalAmount currencyID="EUR">${amount(taxC)}</ram:TaxTotalAmount>
${roundingC ? `<ram:RoundingAmount>${amount(roundingC)}</ram:RoundingAmount>` : ""}
<ram:GrandTotalAmount>${amount(grossC)}</ram:GrandTotalAmount>
<ram:DuePayableAmount>${amount(grossC)}</ram:DuePayableAmount>
</ram:SpecifiedTradeSettlementHeaderMonetarySummation>
${credit ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${esc(invoice.details?.cancels ?? "")}</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>` : ""}
</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
  return xml.replace(/\n{2,}/g, "\n");
}

/** Whether the invoice goes to a business, which gets the e-invoice with it. */
export function isBusinessInvoice(invoice: InvoiceRow): boolean {
  const customer = invoice.customer as CustomerSnapshot;
  return invoice.details?.customerType === "business" || Boolean(customer.company || customer.vatId);
}
