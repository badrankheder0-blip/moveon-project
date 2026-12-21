"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type CSSProperties, type ReactNode } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { KIT_TEXT, kit } from "@/app/[locale]/admin/inhalte/_lib/ui";
import { errorText } from "@/app/[locale]/admin/inhalte/_lib/cms";
import { CREW_OPTIONS_KEY, optionLabel, useCrewOptions, type CrewOption, type CrewOptionKind } from "@/lib/admin/crew-options";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The lists the Employees page chooses from — teams, roles and statuses —
 * edited in place: add, rename, recolour, remove. Settings shows them, and
 * the Employees page opens the same editors beside the field they fill.
 */
const TEXT = defineText({
  add: { de: "Hinzufügen", en: "Add", ar: "إضافة", tr: "Ekle" },
  remove: { de: "Entfernen", en: "Remove", ar: "حذف", tr: "Kaldır" },
  teams: { de: "Teams", en: "Teams", ar: "الفرق", tr: "Ekipler" },
  teamPh: { de: "Teamname", en: "Team name", ar: "اسم الفريق", tr: "Ekip adı" },
  areaPh: { de: "Gebiet", en: "Area", ar: "المنطقة", tr: "Bölge" },
  colour: { de: "Farbe", en: "Colour", ar: "اللون", tr: "Renk" },
  openJobs: { de: "Offene Aufträge", en: "Open orders", ar: "طلبات مفتوحة", tr: "Açık siparişler" },
  deleteTeam: {
    de: "„{name}“ hat {n} offene Aufträge. Sie werden ohne Team weitergeführt. Löschen?",
    en: "“{name}” has {n} open orders. They will be left without a team. Delete?",
    ar: "لدى «{name}» طلبات مفتوحة ({n}) ستبقى بدون فريق. هل تريد الحذف؟",
    tr: "“{name}” ekibinin {n} açık siparişi var. Ekipsiz kalacaklar. Silinsin mi?",
  },
  saved: { de: "Gespeichert.", en: "Saved.", ar: "تم الحفظ.", tr: "Kaydedildi." },
  crewRoles: { de: "Rollen der Mitarbeiter", en: "Employee roles", ar: "أدوار الموظفين", tr: "Çalışan rolleri" },
  crewStatuses: { de: "Status der Mitarbeiter", en: "Employee statuses", ar: "حالات الموظفين", tr: "Çalışan durumları" },
  crewOptionsSub: {
    de: "Die Auswahl unter Mitarbeiter. Ein Eintrag, den noch jemand hat, lässt sich erst löschen, wenn die Person umgestellt ist.",
    en: "The choices on the Employees page. An option someone still has can be deleted once they are moved to another.",
    ar: "الخيارات التي تظهر في صفحة الموظفين. لا يُحذف خيار يستخدمه موظف قبل نقله إلى خيار آخر.",
    tr: "Çalışanlar sayfasındaki seçenekler. Hâlâ birine atanmış bir seçenek, o kişi taşındıktan sonra silinebilir.",
  },
  rolePh: { de: "Neue Rolle", en: "New role", ar: "دور جديد", tr: "Yeni rol" },
  statusPh: { de: "Neuer Status", en: "New status", ar: "حالة جديدة", tr: "Yeni durum" },
  usedBy: { de: "Mitarbeiter mit diesem Eintrag", en: "Employees with this option", ar: "عدد الموظفين بهالخيار", tr: "Bu seçeneğe sahip çalışanlar" },
  optionInUse: {
    de: "{n} Mitarbeiter haben diesen Eintrag. Stellen Sie sie zuerst um.",
    en: "{n} employees have this option. Move them to another one first.",
    ar: "لدى {n} من الموظفين هذا الخيار. انقلهم إلى خيار آخر أولاً.",
    tr: "{n} çalışan bu seçeneğe sahip. Önce onları başka bir seçeneğe taşıyın.",
  },
  fleetFailed: { de: "Teams und Fahrzeuge konnten nicht geladen werden.", en: "Teams and vehicles could not be loaded.", ar: "تعذّر تحميل الفرق والسيارات.", tr: "Ekipler ve araçlar yüklenemedi." },
});

export interface FleetTeam {
  id: string;
  name: string;
  area: string | null;
  colour: string;
  isActive: boolean;
  sortOrder: number;
  activeJobs?: number;
}

const CARD: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, padding: "22px 24px", display: "flex", flexDirection: "column", boxShadow: "0 12px 36px #202a2308" };
const H2: CSSProperties = { fontSize: 17, fontWeight: 600, letterSpacing: "var(--a-ls-h2)" };
const INPUT: CSSProperties = { width: "100%", height: 41, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
const DASHED: CSSProperties = { ...INPUT, border: "1px dashed #c4c7bf", background: "#fafaf7" };
const ADD_BTN: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, minHeight: 41, padding: "0 14px", border: "1px solid #d71635", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 550, whiteSpace: "nowrap" };
const X_BTN: CSSProperties = { width: 32, height: 32, display: "grid", placeItems: "center", border: 0, borderRadius: 5, background: "transparent", color: "#686c65", padding: 0, flex: "none" };

export function X({ size = 14, width = 2 }: { size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function Plus() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function AddRow({ placeholder, label, ariaLabel, onAdd, solid, extra }: { placeholder: string; label: string; ariaLabel?: string; onAdd: (value: string) => void | boolean; solid?: boolean; extra?: ReactNode }) {
  const [value, setValue] = useState("");
  const add = () => {
    if (!value.trim()) return;
    if (onAdd(value.trim()) === false) return;
    setValue("");
  };
  return (
    <div style={{ display: "flex", gap: 8, paddingTop: solid ? 0 : 4 }}>
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        style={{ ...(solid ? INPUT : DASHED), flex: 1, minWidth: 0 }}
      />
      {extra}
      {/* Nothing typed yet: the button waits instead of silently doing nothing. */}
      <button type="button" onClick={add} disabled={!value.trim()} style={{ ...ADD_BTN, ...(value.trim() ? null : { opacity: 0.45, cursor: "not-allowed" }) }}>
        <Plus />
        {label}
      </button>
    </div>
  );
}

export function useFleet<T>(kind: "teams" | "vehicles", onChanged?: () => void) {
  const { sdk } = useApi();
  const client = useQueryClient();
  const toast = useToast();
  const kx = useText(KIT_TEXT);
  const tx = useText(TEXT);
  const key = ["admin", "fleet", kind];
  const query = useQuery({ queryKey: key, queryFn: () => sdk.http.get<Record<string, T[]>>(`/api/fleet/${kind}`).then((data) => data[kind] ?? []) });

  const run = async (call: Promise<unknown>) => {
    try {
      await call;
      void client.invalidateQueries({ queryKey: ["admin", "orders", "fleet"] });
      toast(tx("saved"));
    } catch (error) {
      toast(errorText(error, kx("saveFailed")));
    } finally {
      await client.invalidateQueries({ queryKey: key });
      onChanged?.();
    }
  };

  return {
    rows: query.data ?? [],
    error: query.error,
    create: (body: Record<string, unknown>) => run(sdk.http.post(`/api/fleet/${kind}`, body)),
    update: (id: string, body: Record<string, unknown>) => run(sdk.http.patch(`/api/fleet/${kind}/${id}`, body)),
    remove: (id: string) => run(sdk.http.delete(`/api/fleet/${kind}/${id}`)),
  };
}

/** A field that saves itself on blur when its text changed. */
export function LiveInput({ value, onSave, style, placeholder, ariaLabel, inputMode, dir }: { value: string; onSave: (value: string) => void; style?: CSSProperties; placeholder?: string; ariaLabel: string; inputMode?: "decimal"; dir?: "ltr" }) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      value={typing ?? value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      inputMode={inputMode}
      dir={dir}
      onChange={(event) => setTyping(event.target.value)}
      onBlur={() => {
        if (typing !== null && typing.trim() !== value) onSave(typing.trim());
        setTyping(null);
      }}
      style={{ ...INPUT, ...style }}
    />
  );
}

/** Teams: name, area and colour; removing one leaves its open orders without a team. */
export function TeamsEditor({ onChanged, bare }: { onChanged?: () => void; bare?: boolean } = {}) {
  const tx = useText(TEXT);
  const fleet = useFleet<FleetTeam>("teams", onChanged);
  return (
    <div style={bare ? { display: "flex", flexDirection: "column", gap: 12 } : { ...CARD, gap: 12 }}>
      {bare ? null : <h2 style={H2}>{tx("teams")}</h2>}
      {fleet.error ? <p role="alert" className="a-note is-error">{tx("fleetFailed")}</p> : null}
      {fleet.rows.map((team) => (
        <div key={team.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label title={tx("colour")} style={{ position: "relative", width: 18, height: 18, borderRadius: "50%", background: team.colour, flex: "none", cursor: "pointer", boxShadow: "inset 0 0 0 1px #0000001f" }}>
            <input
              type="color"
              value={team.colour}
              aria-label={`${tx("colour")} ${team.name}`}
              onChange={(event) => void fleet.update(team.id, { colour: event.target.value })}
              style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer", border: 0, padding: 0 }}
            />
          </label>
          <LiveInput value={team.name} ariaLabel={tx("teamPh")} onSave={(name) => name && void fleet.update(team.id, { name })} style={{ flex: 1, minWidth: 0 }} />
          <LiveInput value={team.area ?? ""} ariaLabel={tx("areaPh")} placeholder={tx("areaPh")} onSave={(area) => void fleet.update(team.id, { area: area || null })} style={{ flex: "0 1 130px", minWidth: 0 }} />
          <span title={tx("openJobs")} style={{ flex: "none", minWidth: 40, padding: "4px 8px", borderRadius: 4, background: "#f5f5f0", fontSize: 11.5, fontWeight: 600, textAlign: "center" }}>
            <bdi>{team.activeJobs ?? 0}</bdi>
          </span>
          <button
            type="button"
            aria-label={`${tx("remove")} ${team.name}`}
            className={kit.rowX}
            onClick={() => {
              if ((team.activeJobs ?? 0) > 0 && !window.confirm(tx("deleteTeam", { name: team.name, n: team.activeJobs ?? 0 }))) return;
              void fleet.remove(team.id);
            }}
            style={X_BTN}
          >
            <X />
          </button>
        </div>
      ))}
      <AddRow placeholder={tx("teamPh")} label={tx("add")} onAdd={(name) => void fleet.create({ name })} />
    </div>
  );
}

/** Employee roles or statuses: a built-in one keeps its translations until renamed. */
export function CrewOptionsEditor({ kind, onChanged, bare }: { kind: CrewOptionKind; onChanged?: () => void; bare?: boolean }) {
  const tx = useText(TEXT);
  const kx = useText(KIT_TEXT);
  const { locale } = useI18n();
  const { sdk } = useApi();
  const toast = useToast();
  const client = useQueryClient();
  const options = useCrewOptions();
  const rows = kind === "role" ? options.roles : options.statuses;

  const run = async (call: Promise<unknown>) => {
    try {
      await call;
      toast(tx("saved"));
    } catch (error) {
      toast(errorText(error, kx("saveFailed")));
    } finally {
      await client.invalidateQueries({ queryKey: CREW_OPTIONS_KEY });
      await client.invalidateQueries({ queryKey: ["admin", "crew"] });
      onChanged?.();
    }
  };
  const update = (option: CrewOption, body: Record<string, unknown>) => run(sdk.http.patch(`/api/crew/options/${option.id}`, body));

  return (
    <div style={bare ? { display: "flex", flexDirection: "column", gap: 12 } : { ...CARD, gap: 12 }}>
      {bare ? null : <h2 style={H2}>{tx(kind === "role" ? "crewRoles" : "crewStatuses")}</h2>}
      <small style={{ fontSize: 11.5, color: "#686c65", marginTop: -6 }}>{tx("crewOptionsSub")}</small>
      {options.error ? <p role="alert" className="a-note is-error">{kx("saveFailed")}</p> : null}
      {rows.map((option) => {
        const name = optionLabel(option, locale);
        return (
          <div key={option.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <label title={tx("colour")} style={{ position: "relative", width: 18, height: 18, borderRadius: "50%", background: option.colour, flex: "none", cursor: "pointer", boxShadow: "inset 0 0 0 1px #0000001f" }}>
              <input
                type="color"
                value={option.colour}
                aria-label={`${tx("colour")} ${name}`}
                onChange={(event) => void update(option, { colour: event.target.value })}
                style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer", border: 0, padding: 0 }}
              />
            </label>
            <LiveInput
              value={name}
              ariaLabel={tx(kind === "role" ? "rolePh" : "statusPh")}
              onSave={(label) => {
                if (label) void update(option, { label });
                else if (option.builtIn) void update(option, { label: null });
              }}
              style={{ flex: 1, minWidth: 0 }}
            />
            <span title={tx("usedBy")} style={{ flex: "none", minWidth: 40, padding: "4px 8px", borderRadius: 4, background: "#f5f5f0", fontSize: 11.5, fontWeight: 600, textAlign: "center" }}>
              <bdi>{option.used}</bdi>
            </span>
            <button
              type="button"
              aria-label={`${tx("remove")} ${name}`}
              className={kit.rowX}
              onClick={() => {
                if (option.used > 0) return toast(tx("optionInUse", { n: option.used }));
                void run(sdk.http.delete(`/api/crew/options/${option.id}`));
              }}
              style={X_BTN}
            >
              <X />
            </button>
          </div>
        );
      })}
      <AddRow placeholder={tx(kind === "role" ? "rolePh" : "statusPh")} label={tx("add")} onAdd={(label) => void run(sdk.http.post("/api/crew/options", { kind, label }))} />
    </div>
  );
}

/** A list editor opened in place, over the page that uses the list. */
export function EditorDialog({ title, hint, doneLabel, onClose, children }: { title: string; hint?: string; doneLabel: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{ position: "fixed", inset: 0, zIndex: 2000, display: "grid", placeItems: "center", padding: 16, background: "#1d222066" }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        style={{ width: "min(560px, 100%)", maxHeight: "86vh", overflow: "auto", display: "flex", flexDirection: "column", gap: 14, padding: "22px 24px", borderRadius: 12, background: "#ffffff", boxShadow: "0 24px 60px #1d222033" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <h2 style={{ fontSize: 18, fontWeight: 650 }}>{title}</h2>
          <button type="button" className="a-btn is-sm" onClick={onClose}>
            {doneLabel}
          </button>
        </div>
        {hint ? <p style={{ fontSize: 12, color: "#686c65", marginTop: -6 }}>{hint}</p> : null}
        {children}
      </div>
    </div>
  );
}
