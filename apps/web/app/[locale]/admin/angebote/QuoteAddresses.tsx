"use client";

import { useEffect, useRef, useState } from "react";

import { defineText, useText, type TextFn } from "@/lib/admin/text";
import { useAddressLookup, type AddressCandidate } from "@/lib/booking/lookups";
import { FLOORS, LIFT_FIT, PARKING, emptyAccess, type Access, type Plan, type PlanAddress } from "@/lib/booking/plan";
import { useI18n } from "@/lib/i18n/provider";

import { ICONS, Icon, fieldLabel, input, selectStyle, textArea } from "./quote-shared";

const TEXT = defineText({
  from: { de: "Von (Auszug / Einsatzort)", en: "From (pick-up / job site)", ar: "من (عنوان التحميل أو مكان العمل)", tr: "Nereden (yükleme / iş yeri)" },
  to: { de: "Nach (Einzug)", en: "To (drop-off)", ar: "إلى (عنوان التنزيل)", tr: "Nereye (boşaltma)" },
  toOptional: { de: "Nach (optional)", en: "To (optional)", ar: "إلى (اختياري)", tr: "Nereye (isteğe bağlı)" },
  search: { de: "Adresse suchen: Straße, Hausnummer, Ort …", en: "Search an address: street, number, town …", ar: "ابحث عن العنوان: الشارع، الرقم، المدينة…", tr: "Adres arayın: sokak, numara, şehir …" },
  searching: { de: "Suche …", en: "Searching…", ar: "جارٍ البحث…", tr: "Aranıyor…" },
  noResults: { de: "Keine Adresse gefunden. Die Felder unten können auch von Hand ausgefüllt werden.", en: "No address found. You can also fill in the fields below by hand.", ar: "لم يُعثر على عنوان. يمكنك تعبئة الحقول أدناه يدوياً.", tr: "Adres bulunamadı. Aşağıdaki alanları elle de doldurabilirsiniz." },
  unavailable: { de: "Die Adresssuche ist gerade nicht erreichbar.", en: "Address search is unavailable right now.", ar: "البحث عن العناوين غير متاح الآن.", tr: "Adres araması şu anda kullanılamıyor." },
  street: { de: "Straße", en: "Street", ar: "الشارع", tr: "Sokak" },
  number: { de: "Hausnr.", en: "No.", ar: "رقم البناء", tr: "No." },
  postcode: { de: "PLZ", en: "Postcode", ar: "الرمز البريدي", tr: "Posta kodu" },
  city: { de: "Ort", en: "Town", ar: "المدينة", tr: "Şehir" },
  floor: { de: "Etage", en: "Floor", ar: "الطابق", tr: "Kat" },
  noFloor: { de: "Nicht angegeben", en: "Not given", ar: "غير محدد", tr: "Belirtilmedi" },
  lift: { de: "Aufzug vorhanden", en: "Lift available", ar: "يوجد مصعد", tr: "Asansör var" },
  fit: { de: "Was passt in den Aufzug", en: "What fits in the lift", ar: "ما الذي يتسع له المصعد", tr: "Asansöre ne sığar" },
  parking: { de: "Parken für den LKW", en: "Truck parking", ar: "موقف الشاحنة", tr: "Kamyon parkı" },
  notes: { de: "Hinweise zur Adresse", en: "Notes on this address", ar: "ملاحظات على العنوان", tr: "Bu adresle ilgili notlar" },
  notesHint: { de: "Hinterhaus, Klingel, Zufahrt, Halteverbot …", en: "Back building, doorbell, access, no-parking zone …", ar: "المبنى الخلفي، الجرس، المدخل، منع الوقوف…", tr: "Arka bina, zil, giriş, park yasağı …" },
  clear: { de: "Adresse entfernen", en: "Remove address", ar: "حذف العنوان", tr: "Adresi kaldır" },
  map: { de: "Auf der Karte", en: "On the map", ar: "على الخريطة", tr: "Haritada" },
  manual: { de: "Von Hand eingetragen", en: "Typed by hand", ar: "مُدخل يدوياً", tr: "Elle girildi" },
  found: { de: "Gefunden", en: "Found", ar: "تم العثور عليه", tr: "Bulundu" },
});

type Tx = TextFn<typeof TEXT>;

export function primaryAddressKey(plan: Plan): "from" | "service" {
  return plan.services.moving ? "from" : "service";
}

export function primaryAddress(plan: Plan): PlanAddress | undefined {
  const key = primaryAddressKey(plan);
  return plan.addresses[key] ?? plan.addresses[key === "from" ? "service" : "from"];
}

const compose = (parts: Pick<PlanAddress, "streetName" | "houseNumber" | "postcode" | "city">): PlanAddress => {
  const line1 = [parts.streetName?.trim(), parts.houseNumber?.trim()].filter(Boolean).join(" ");
  const line2 = [parts.postcode?.trim(), parts.city?.trim()].filter(Boolean).join(" ");
  return {
    text: [line1, line2].filter(Boolean).join(", "),
    line1,
    line2,
    streetName: parts.streetName?.trim() ?? "",
    houseNumber: parts.houseNumber?.trim() ?? "",
    postcode: parts.postcode?.trim() ?? "",
    city: parts.city?.trim() ?? "",
    served: false,
    manual: true,
  };
};

/**
 * "Oedenburgstraße 28, 58135 Hagen" read into its fields, for a request saved
 * as one line (before the planner sent the parts). Left as it is when the
 * line does not read as a German street address.
 */
export function withParts(address: PlanAddress | undefined): PlanAddress | undefined {
  if (!address || address.streetName || address.postcode) return address;
  const match = address.text.trim().match(/^(.+?)\s+(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)\s*,\s*(\d{5})\s+(.+?)(?:,\s*(?:Deutschland|Germany))?$/);
  if (!match) return address;
  return { ...address, streetName: match[1]!.trim(), houseNumber: match[2]!.replace(/\s+/g, ""), postcode: match[3]!, city: match[4]!.trim() };
}

export function QuoteAddresses({
  plan,
  legacy,
  canEdit,
  onChange,
}: {
  plan: Plan;
  legacy: string | null;
  canEdit: boolean;
  onChange: (update: (plan: Plan) => Plan) => void;
}) {
  const tx = useText(TEXT);
  const aKey = primaryAddressKey(plan);
  const a = withParts(primaryAddress(plan) ?? (legacy?.trim() ? { text: legacy.trim(), served: false, manual: true } : undefined));

  const setAddress = (key: string, next: PlanAddress | null) =>
    onChange((current) => {
      const addresses = { ...current.addresses };
      if (next) addresses[key] = next;
      else delete addresses[key];
      return { ...current, addresses };
    });
  const setAccess = (key: string, patch: Partial<Access>) =>
    onChange((current) => ({ ...current, access: { ...current.access, [key]: { ...(current.access[key] ?? emptyAccess()), ...patch } } }));

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,360px),1fr))", gap: 16 }}>
      <AddressCard
        badge="A"
        title={tx("from")}
        tx={tx}
        address={a}
        access={plan.access[aKey] ?? emptyAccess()}
        canEdit={canEdit}
        onAddress={(next) => setAddress(aKey, next)}
        onAccess={(patch) => setAccess(aKey, patch)}
      />
      <AddressCard
        badge="B"
        title={plan.services.moving ? tx("to") : tx("toOptional")}
        tx={tx}
        address={withParts(plan.addresses.to)}
        access={plan.access.to ?? emptyAccess()}
        canEdit={canEdit}
        onAddress={(next) => setAddress("to", next)}
        onAccess={(patch) => setAccess("to", patch)}
      />
    </div>
  );
}

function AddressCard({
  badge,
  title,
  tx,
  address,
  access,
  canEdit,
  onAddress,
  onAccess,
}: {
  badge: "A" | "B";
  title: string;
  tx: Tx;
  address: PlanAddress | undefined;
  access: Access;
  canEdit: boolean;
  onAddress: (next: PlanAddress | null) => void;
  onAccess: (patch: Partial<Access>) => void;
}) {
  const { t } = useI18n();
  const lookup = useAddressLookup();
  const [query, setQuery] = useState(address?.text ?? "");
  const [results, setResults] = useState<AddressCandidate[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [notes, setNotes] = useState(access.notes);
  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const host = useRef<HTMLDivElement>(null);
  const picking = useRef(false);

  useEffect(() => setQuery(address?.text ?? ""), [address?.text]);
  useEffect(() => setNotes(access.notes), [access.notes]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const search = async (text: string) => {
    const ticket = ++sequence.current;
    setBusy(true);
    setNote("");
    try {
      const found = await lookup.search(text);
      if (ticket !== sequence.current) return;
      setResults(found);
      setOpen(true);
      if (found.length === 0) setNote(tx("noResults"));
    } catch {
      if (ticket === sequence.current) setNote(tx("unavailable"));
    } finally {
      if (ticket === sequence.current) setBusy(false);
    }
  };

  const change = (value: string) => {
    picking.current = false;
    sequence.current += 1;
    clearTimeout(timer.current);
    setQuery(value);
    setResults([]);
    setBusy(false);
    setNote("");
    if (value.trim().length >= 3) timer.current = setTimeout(() => void search(value.trim()), 450);
  };

  const adopt = (candidate: AddressCandidate) => {
    picking.current = true;
    sequence.current += 1;
    clearTimeout(timer.current);
    setResults([]);
    setOpen(false);
    setBusy(false);
    setQuery(candidate.text);
    onAddress({ ...candidate, manual: false });
  };

  const keepTyped = () => {
    if (picking.current) return;
    const text = query.trim();
    if (text === (address?.text.trim() ?? "")) return;
    if (!text) return onAddress(null);
    onAddress({ text, served: false, manual: true });
  };

  const setPart = (part: "streetName" | "houseNumber" | "postcode" | "city", value: string) => {
    const base = { streetName: address?.streetName ?? "", houseNumber: address?.houseNumber ?? "", postcode: address?.postcode ?? "", city: address?.city ?? "" };
    if ((base[part] ?? "") === value.trim()) return;
    const next = compose({ ...base, [part]: value });
    onAddress(next.text ? next : null);
  };

  const floorName = (floor: number) => (floor < 0 ? t("plan.floor.basement") : floor === 0 ? t("plan.floor.ground") : floor >= 10 ? t("plan.floor.tenPlus") : t("plan.floor.nth", { values: { n: floor } }));
  const mapUrl = address?.text
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.lat !== undefined && address.lng !== undefined ? `${address.lat},${address.lng}` : address.text)}`
    : null;

  return (
    <div style={{ border: "1px solid #e3e5de", borderRadius: 10, padding: 16, display: "flex", flexDirection: "column", gap: 12, background: "#fcfcfa" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <b style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, fontWeight: 650 }}>
          <span style={{ width: 26, height: 26, borderRadius: "50%", background: badge === "A" ? "#d71635" : "#252b28", color: "#ffffff", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700, flex: "none" }}>{badge}</span>
          {title}
        </b>
        <span style={{ display: "flex", alignItems: "center", gap: 10, flex: "none" }}>
          {address?.text ? (
            <small style={{ fontSize: 11, padding: "3px 8px", borderRadius: 999, background: address.manual ? "#fbf4e4" : "#edf5ed", color: address.manual ? "#5c4a00" : "#2f5a47", fontWeight: 600, whiteSpace: "nowrap" }}>{address.manual ? tx("manual") : tx("found")}</small>
          ) : null}
          {mapUrl ? (
            <a href={mapUrl} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "#d71635", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>
              <Icon d={ICONS.map} size={13} width={2} />
              {tx("map")}
            </a>
          ) : null}
        </span>
      </div>

      <div ref={host} style={{ position: "relative" }}>
        <span style={{ position: "absolute", insetInlineStart: 11, top: 11, color: "#686c65", display: "grid" }}>
          <Icon d={ICONS.search} size={16} width={2} />
        </span>
        <input
          dir="auto"
          value={query}
          readOnly={!canEdit}
          placeholder={tx("search")}
          aria-label={`${title}: ${tx("search")}`}
          autoComplete="off"
          onChange={(event) => change(event.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          onBlur={() => setTimeout(keepTyped, 150)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && results[0]) {
              event.preventDefault();
              adopt(results[0]);
            }
            if (event.key === "Escape") setOpen(false);
          }}
          style={{ ...input, width: "100%", height: 42, paddingInlineStart: 36, paddingInlineEnd: address?.text && canEdit ? 36 : 10, fontSize: 13.5 }}
        />
        {address?.text && canEdit ? (
          <button
            type="button"
            aria-label={tx("clear")}
            onClick={() => {
              setQuery("");
              onAddress(null);
            }}
            style={{ position: "absolute", insetInlineEnd: 6, top: 7, width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#686c65", padding: 0 }}
          >
            <Icon d={ICONS.close} size={14} width={2.2} />
          </button>
        ) : null}
        {busy ? <small style={{ display: "block", marginTop: 6, fontSize: 11.5, color: "#686c65" }}>{tx("searching")}</small> : null}
        {note ? <small style={{ display: "block", marginTop: 6, fontSize: 11.5, color: "#686c65" }}>{note}</small> : null}
        {open && results.length > 0 ? (
          <ul role="listbox" style={{ position: "absolute", insetInline: 0, top: 46, zIndex: 30, margin: 0, padding: 4, listStyle: "none", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8, boxShadow: "0 16px 40px #202a231f", maxHeight: 280, overflow: "auto" }}>
            {results.map((candidate, i) => (
              <li key={`${candidate.lat},${candidate.lng},${i}`} role="option" aria-selected={false}>
                <button
                  type="button"
                  onPointerDown={() => {
                    picking.current = true;
                  }}
                  onClick={() => adopt(candidate)}
                  style={{ display: "flex", alignItems: "flex-start", gap: 10, width: "100%", padding: "9px 10px", border: 0, borderRadius: 6, background: "transparent", textAlign: "start", color: "#252b28" }}
                >
                  <span style={{ color: "#d71635", display: "grid", marginTop: 2 }}>
                    <Icon d={ICONS.pin} size={15} width={2} />
                  </span>
                  <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                    <b style={{ fontSize: 13, fontWeight: 600 }}>
                      <bdi>{candidate.line1}</bdi>
                    </b>
                    <small style={{ fontSize: 11.5, color: "#686c65" }}>
                      <bdi>{candidate.line2}</bdi>
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <AddressParts key={address?.text ?? ""} address={address} canEdit={canEdit} tx={tx} onPart={setPart} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,150px),1fr))", gap: 10 }}>
        <label style={fieldLabel}>
          {tx("floor")}
          <select
            value={access.floor === null ? "" : String(access.floor)}
            disabled={!canEdit}
            onChange={(event) => {
              const floor = event.target.value === "" ? null : Number(event.target.value);
              onAccess(floor === 0 || floor === null ? { floor, lift: false, fit: "" } : { floor });
            }}
            style={selectStyle}
          >
            <option value="">{tx("noFloor")}</option>
            {FLOORS.map((floor) => (
              <option key={floor} value={floor}>
                {floorName(floor)}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldLabel}>
          {tx("parking")}
          <select value={access.parking} disabled={!canEdit} onChange={(event) => onAccess({ parking: event.target.value as Access["parking"] })} style={selectStyle}>
            <option value="">{tx("noFloor")}</option>
            {PARKING.map((parking) => (
              <option key={parking} value={parking}>
                {t(`plan.parking.${parking}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {access.floor !== null && access.floor !== 0 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,150px),1fr))", gap: 10, alignItems: "end" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 38, fontSize: 13, color: "#252b28" }}>
            <input type="checkbox" checked={access.lift} disabled={!canEdit} onChange={(event) => onAccess({ lift: event.target.checked, fit: "" })} style={{ width: 16, height: 16 }} />
            {tx("lift")}
          </label>
          {access.lift ? (
            <label style={fieldLabel}>
              {tx("fit")}
              <select value={access.fit} disabled={!canEdit} onChange={(event) => onAccess({ fit: event.target.value as Access["fit"] })} style={selectStyle}>
                <option value="">{tx("noFloor")}</option>
                {LIFT_FIT.map((fit) => (
                  <option key={fit} value={fit}>
                    {t(`plan.property.fit.${fit}`)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      <label style={fieldLabel}>
        {tx("notes")}
        <textarea
          dir="auto"
          rows={2}
          value={notes}
          readOnly={!canEdit}
          placeholder={tx("notesHint")}
          onChange={(event) => setNotes(event.target.value)}
          onBlur={() => notes !== access.notes && onAccess({ notes })}
          style={textArea}
        />
      </label>
    </div>
  );
}

function AddressParts({
  address,
  canEdit,
  tx,
  onPart,
}: {
  address: PlanAddress | undefined;
  canEdit: boolean;
  tx: Tx;
  onPart: (part: "streetName" | "houseNumber" | "postcode" | "city", value: string) => void;
}) {
  const [parts, setParts] = useState({
    streetName: address?.streetName ?? "",
    houseNumber: address?.houseNumber ?? "",
    postcode: address?.postcode ?? "",
    city: address?.city ?? "",
  });
  const field = (part: keyof typeof parts, label: string) => (
    <label style={fieldLabel}>
      {label}
      <input
        dir="auto"
        value={parts[part]}
        readOnly={!canEdit}
        onChange={(event) => setParts((current) => ({ ...current, [part]: event.target.value }))}
        onBlur={() => onPart(part, parts[part])}
        style={input}
      />
    </label>
  );
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr)", gap: 10 }}>
      {field("streetName", tx("street"))}
      {field("houseNumber", tx("number"))}
      {field("postcode", tx("postcode"))}
      {field("city", tx("city"))}
    </div>
  );
}
