"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { defineText, useText, type TextFn } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { optionLabel, optionPill, useCrewOptions, type CrewOption } from "@/lib/admin/crew-options";
import { dateTag } from "@/lib/admin/format";
import { CrewOptionsEditor, TeamsEditor } from "@/app/components/admin/crew-editors";
import type { Locale } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import styles from "./page.module.css";

/**
 * Employees: the crew, as the admin prototype keeps it — the head count by
 * role, the crew page card, and one row per person with their team, phone,
 * licence, availability and their team's hours this week. Edit opens the row:
 * changes save as they are made (no publish step — this is operational data),
 * text fields when you leave them.
 *
 * A PIN is the person's sign-in to the crew page. Only its hash is stored, so
 * a PIN is shown once — when the person is added or a new one is set — and a
 * forgotten one is replaced, never looked up.
 */

const TEXT = defineText({
  title: { de: "Mitarbeiter", en: "Employees", ar: "الموظفون", tr: "Çalışanlar" },
  sub: {
    de: "Ihr Team: Rollen, Teams, Verfügbarkeit und Stunden. Jede Person meldet sich mit ihrer PIN auf der Crew-Seite an.",
    en: "Your crew: roles, teams, availability and hours. Each person signs in to the crew page with their PIN.",
    ar: "فريق عملك: الأدوار والفرق والتوفّر وساعات العمل. يدخل كل موظف إلى صفحة العمال برمز PIN خاص به.",
    tr: "Ekibiniz: roller, ekipler, müsaitlik ve saatler. Herkes ekip sayfasına kendi PIN'iyle giriş yapar.",
  },
  add: { de: "Mitarbeiter hinzufügen", en: "Add employee", ar: "إضافة موظف", tr: "Çalışan ekle" },
  total: { de: "Mitarbeiter", en: "Employees", ar: "الموظفون", tr: "Çalışanlar" },
  name: { de: "Name", en: "Name", ar: "الاسم", tr: "Ad" },
  role: { de: "Rolle", en: "Role", ar: "الدور", tr: "Rol" },
  team: { de: "Team", en: "Team", ar: "الفريق", tr: "Ekip" },
  phone: { de: "Telefon", en: "Phone", ar: "الهاتف", tr: "Telefon" },
  lic: { de: "Führerschein", en: "Licence", ar: "رخصة القيادة", tr: "Ehliyet" },
  status: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  editList: { de: "Auswahl bearbeiten", en: "Edit choices", ar: "تعديل الخيارات", tr: "Seçenekleri düzenle" },
  listRoles: { de: "Rollen bearbeiten", en: "Edit roles", ar: "تعديل الأدوار", tr: "Rolleri düzenle" },
  listTeams: { de: "Teams bearbeiten", en: "Edit teams", ar: "تعديل الفرق", tr: "Ekipleri düzenle" },
  listStatuses: { de: "Status bearbeiten", en: "Edit statuses", ar: "تعديل الحالات", tr: "Durumları düzenle" },
  listHint: {
    de: "Hinzufügen, umbenennen, Farbe ändern oder löschen. Änderungen gelten sofort für alle Mitarbeiter.",
    en: "Add, rename, recolour or delete. Changes apply to every employee at once.",
    ar: "أضف أو غيّر الاسم أو اللون أو احذف. التغييرات بتنطبق فوراً على كل الموظفين.",
    tr: "Ekleyin, yeniden adlandırın, rengini değiştirin veya silin. Değişiklikler tüm çalışanlara hemen uygulanır.",
  },
  done: { de: "Fertig", en: "Done", ar: "تم", tr: "Tamam" },
  manageOptions: { de: "Rollen, Teams und Status in den Einstellungen bearbeiten", en: "Edit roles, teams and statuses in Settings", ar: "تعديل الأدوار والفرق والحالات من الإعدادات", tr: "Rolleri, ekipleri ve durumları Ayarlar’da düzenle" },
  hours: { de: "Diese Woche", en: "This week", ar: "هذا الأسبوع", tr: "Bu hafta" },
  pin: { de: "PIN", en: "PIN", ar: "PIN", tr: "PIN" },
  days: { de: "Arbeitet am", en: "Works on", ar: "أيام العمل", tr: "Çalıştığı günler" },
  save: { de: "Speichern", en: "Save", ar: "حفظ", tr: "Kaydet" },
  remove: { de: "Entfernen", en: "Remove", ar: "حذف", tr: "Kaldır" },
  inactive: { de: "Inaktiv", en: "Inactive", ar: "غير نشط", tr: "Pasif" },
  activeLabel: { de: "Aktiv – kann sich im Team-Bereich anmelden und Einsätze bekommen", en: "Active – can sign in to the team area and get jobs", ar: "نشط – يمكنه الدخول إلى منطقة الفريق وتلقي المهام", tr: "Aktif – ekip alanına giriş yapabilir ve iş alabilir" },
  delAsk: { de: "Diesen Mitarbeiter entfernen?", en: "Remove this employee?", ar: "هل تريد حذف هذا الموظف؟", tr: "Bu çalışan kaldırılsın mı?" },
  edit: { de: "Bearbeiten", en: "Edit", ar: "تعديل", tr: "Düzenle" },
  none: { de: "Noch keine Mitarbeiter.", en: "No employees yet.", ar: "لا يوجد موظفون بعد.", tr: "Henüz çalışan yok." },
  app: { de: "CREW-SEITE", en: "CREW PAGE", ar: "صفحة العمال", tr: "EKİP SAYFASI" },
  appSub: {
    de: "Die Teams öffnen diese Seite auf dem Handy: heutige Einsätze, Checkliste, Fotos, die Unterschrift des Kunden und Schadensmeldungen.",
    en: "Crews open this page on their phone: today’s jobs, a checklist, photos, the customer’s signature and damage reports.",
    ar: "يفتح العمال هذه الصفحة على هواتفهم: مهام اليوم، وقائمة التحقق، والصور، وتوقيع الزبون، والإبلاغ عن الأضرار.",
    tr: "Ekipler bu sayfayı telefonlarında açar: bugünün işleri, kontrol listesi, fotoğraflar, müşterinin imzası ve hasar bildirimleri.",
  },
  openApp: { de: "Crew-Seite öffnen", en: "Open crew page", ar: "فتح صفحة العمال", tr: "Ekip sayfasını aç" },
  daysShort: { de: "Mo,Di,Mi,Do,Fr,Sa,So", en: "Mo,Tu,We,Th,Fr,Sa,Su", ar: "ن,ث,ر,خ,ج,س,ح", tr: "Pt,Sa,Ça,Pe,Cu,Ct,Pz" },
  newName: { de: "Neuer Mitarbeiter", en: "New employee", ar: "موظف جديد", tr: "Yeni çalışan" },
  pinNew: { de: "Neue PIN", en: "New PIN", ar: "رمز PIN جديد", tr: "Yeni PIN" },
  pinShown: { de: "Wird nur jetzt angezeigt.", en: "Shown only now.", ar: "لن يظهر مرة أخرى.", tr: "Yalnızca şimdi gösteriliyor." },
  pinSaved: { de: "PIN gespeichert.", en: "PIN saved.", ar: "تم حفظ رمز PIN.", tr: "PIN kaydedildi." },
  pinBad: { de: "Eine PIN hat 4 bis 6 Ziffern.", en: "A PIN is 4 to 6 digits.", ar: "يتكوّن رمز PIN من 4 إلى 6 أرقام.", tr: "PIN 4 ila 6 haneden oluşur." },
  pinTaken: {
    de: "Diese PIN nutzt bereits jemand anderes.",
    en: "Someone else already uses this PIN.",
    ar: "هذا الرمز يستخدمه شخص آخر.",
    tr: "Bu PIN'i başka biri kullanıyor.",
  },
  saveFailed: {
    de: "Speichern fehlgeschlagen. Bitte versuchen Sie es erneut.",
    en: "Saving failed. Please try again.",
    ar: "تعذّر الحفظ. حاول مرة أخرى.",
    tr: "Kaydedilemedi. Lütfen tekrar deneyin.",
  },
  loadFailed: {
    de: "Die Mitarbeiter konnten nicht geladen werden.",
    en: "The employees could not be loaded.",
    ar: "تعذّر تحميل الموظفين.",
    tr: "Çalışanlar yüklenemedi.",
  },
});


/** The day chips run Monday to Sunday; the stored days use 0 = Sunday. */
const CHIP_DAYS = [1, 2, 3, 4, 5, 6, 0];

interface Employee {
  id: string;
  fullName: string;
  role: string;
  teamId: string | null;
  phone: string | null;
  email: string | null;
  licence: string | null;
  status: string;
  workDays: number[];
  hoursWeek: number;
  hasPin: boolean;
  isActive: boolean;
  createdAt: string;
}

interface Team {
  id: string;
  name: string;
  area: string | null;
  isActive: boolean;
}

interface CrewData {
  employees: Employee[];
  teams: Team[];
}

type EmployeePatch = Partial<Pick<Employee, "fullName" | "role" | "teamId" | "phone" | "licence" | "status" | "workDays" | "isActive">>;

const QUERY_KEY = ["admin", "crew", "employees"];

/** The lists the employee form chooses from, each editable in place. */
type ListKind = "roles" | "teams" | "statuses";

const teamLabel = (team: Team) => (team.area ? `${team.name} · ${team.area}` : team.name);

export default function EmployeesPage() {
  const { locale } = useI18n();
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  /** PINs made in this visit, shown until the page is left: the only time they can be. */
  const [freshPins, setFreshPins] = useState<Record<string, string>>({});

  const data = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => sdk.http.get<CrewData>("/api/crew/employees"),
  });

  const employees = data.data?.employees ?? [];
  const teams = data.data?.teams ?? [];
  const editingEmployee = employees.find((employee) => employee.id === editing);

  const replace = (employee: Employee) =>
    queryClient.setQueryData<CrewData>(QUERY_KEY, (current) =>
      current ? { ...current, employees: current.employees.map((e) => (e.id === employee.id ? employee : e)) } : current,
    );

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: EmployeePatch }) =>
      sdk.http.patch<{ employee: Employee }>(`/api/crew/employees/${id}`, patch),
    // The change shows at once, as the prototype's live edits do; the server's
    // answer (with the team's hours) replaces it when it arrives.
    onMutate: ({ id, patch }) =>
      queryClient.setQueryData<CrewData>(QUERY_KEY, (current) =>
        current ? { ...current, employees: current.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) } : current,
      ),
    onSuccess: ({ employee }) => replace(employee),
    onError: () => {
      toast(tx("saveFailed"));
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });

  const add = useMutation({
    mutationFn: () => sdk.http.post<{ employee: Employee; pin: string }>("/api/crew/employees", { fullName: tx("newName") }),
    onSuccess: ({ employee, pin }) => {
      queryClient.setQueryData<CrewData>(QUERY_KEY, (current) => ({
        employees: [employee, ...(current?.employees ?? [])],
        teams: current?.teams ?? [],
      }));
      setFreshPins((pins) => ({ ...pins, [employee.id]: pin }));
      setEditing(employee.id);
    },
    onError: () => toast(tx("saveFailed")),
  });

  const remove = useMutation({
    mutationFn: (id: string) => sdk.http.delete(`/api/crew/employees/${id}`),
    onSuccess: (_result, id) => {
      queryClient.setQueryData<CrewData>(QUERY_KEY, (current) => (current ? { ...current, employees: current.employees.filter((e) => e.id !== id) } : current));
      setEditing(null);
    },
    onError: () => toast(tx("saveFailed")),
  });

  const setPin = useMutation({
    mutationFn: ({ id, pin }: { id: string; pin?: string }) => sdk.http.post<{ pin: string }>(`/api/crew/employees/${id}/pin`, pin ? { pin } : {}),
    onSuccess: ({ pin }, { id }) => {
      setFreshPins((pins) => ({ ...pins, [id]: pin }));
      queryClient.setQueryData<CrewData>(QUERY_KEY, (current) =>
        current ? { ...current, employees: current.employees.map((e) => (e.id === id ? { ...e, hasPin: true } : e)) } : current,
      );
      toast(tx("pinSaved"));
    },
    onError: (err) => toast(err instanceof ApiError && err.status === 409 ? tx("pinTaken") : tx("saveFailed")),
  });

  // Roles and statuses are Settings' lists (crew_options), not fixed here.
  const crewOptions = useCrewOptions();
  const counts = crewOptions.roles.map((option) => ({ option, n: employees.filter((e) => e.role === option.key).length }));
  const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
  const [list, setList] = useState<ListKind | null>(null);
  const listChanged = () => {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    void crewOptions.refresh();
  };
  const renderEmployee = (employee: Employee) => (
    <EmployeeRow
      onEditList={setList}
      key={employee.id}
      employee={employee}
      teams={teams}
      roles={crewOptions.roles}
      statuses={crewOptions.statuses}
      locale={locale}
      open={editing === employee.id}
      freshPin={freshPins[employee.id]}
      tx={tx}
      onToggle={() => setEditing((current) => (current === employee.id ? null : employee.id))}
      onChange={(patch) => update.mutate({ id: employee.id, patch })}
      onPin={(pin) => setPin.mutate({ id: employee.id, ...(pin ? { pin } : {}) })}
      onRemove={() => {
        if (window.confirm(tx("delAsk"))) remove.mutate(employee.id);
      }}
    />
  );

  return (
    <AdminShell view="staff">
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div style={{ maxWidth: 640 }}>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("title")}</h1>
            <p style={{ color: "#686c65", fontSize: 13, marginTop: 6, textWrap: "pretty" } as CSSProperties}>{tx("sub")}</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <ExportButton dataset="staff" title={tx("title")} fileName="employees" />
            <button
              type="button"
              className={styles.red}
              disabled={add.isPending}
              onClick={() => add.mutate()}
              style={{ display: "inline-flex", alignItems: "center", gap: 8, flex: "none", whiteSpace: "nowrap", minHeight: 40, padding: "0 16px", border: "1px solid #d71635", borderRadius: 6, background: "#d71635", color: "#ffffff", fontSize: 12, fontWeight: 600 }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              {tx("add")}
            </button>
          </div>
        </div>

        {data.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

        {editingEmployee ? <div style={{ ...card, overflow: "hidden" }}>{renderEmployee(editingEmployee)}</div> : null}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,300px),1fr))", gap: 12 }}>
          <div style={{ ...card, padding: "16px 18px", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingInlineEnd: 16, borderInlineEnd: "1px solid #eef0ea" }}>
              <b style={{ fontSize: 26, fontWeight: 650 }}>{employees.length}</b>
              <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("total")}</small>
            </div>
            {counts.map((c) => (
              <div key={c.option.id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <b style={{ fontSize: 17, fontWeight: 650 }}>{c.n}</b>
                <small style={{ fontSize: 11.5, color: "#686c65" }}>{optionLabel(c.option, locale)}</small>
              </div>
            ))}
          </div>
          <div style={{ ...card, padding: "16px 18px", display: "flex", gap: 14, alignItems: "center" }}>
            <span style={{ width: 42, height: 42, borderRadius: 10, background: "#fff6f6", color: "#d71635", display: "grid", placeItems: "center", flex: "none" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="6" y="2" width="12" height="20" rx="2.5" />
                <path d="M11 18h2" />
              </svg>
            </span>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <b style={{ fontSize: 10.5, fontWeight: 650, letterSpacing: "var(--a-ls-eye)", color: "#686c65" }}>{tx("app")}</b>
              <small style={{ fontSize: 12, color: "#4a514d", lineHeight: 1.45, textWrap: "pretty" } as CSSProperties}>{tx("appSub")}</small>
            </div>
            <a
              href={`/${locale}/crew`}
              target="_blank"
              rel="noopener"
              className={styles.tint}
              style={{ flex: "none", display: "inline-flex", alignItems: "center", minHeight: 36, padding: "0 13px", border: "1px solid #d71635", borderRadius: 6, color: "#b7122b", fontSize: 12, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}
            >
              {tx("openApp")}
            </a>
          </div>
        </div>

        <div style={{ ...card, overflow: "hidden" }}>
          <div
            className={styles.head}
            style={{ gap: 14, padding: "11px 20px", background: "#fafaf7", borderBottom: "1px solid #e3e5de", fontSize: 10.5, fontWeight: 650, letterSpacing: "var(--a-ls-eye)", color: "#686c65" }}
          >
            <span style={{ flex: "1 1 220px" }}>{tx("name")}</span>
            <span style={{ flex: "0 0 160px" }}>{tx("team")}</span>
            <span style={{ flex: "0 0 150px" }}>{tx("phone")}</span>
            <span style={{ flex: "0 0 60px" }}>{tx("lic")}</span>
            <span style={{ flex: "0 0 100px" }}>{tx("status")}</span>
            <span style={{ flex: "0 0 80px" }}>{tx("hours")}</span>
            <span style={{ flex: "0 0 70px" }} />
          </div>

          {data.isPending
            ? Array.from({ length: 5 }, (_, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: "1px solid #eef0ea" }}>
                  <span style={{ width: 36, height: 36, borderRadius: "50%", background: "#f1f3f5", flex: "none" }} />
                  <div className="a-skel" style={{ flex: 1, maxWidth: 220 }} />
                </div>
              ))
            : employees.filter((employee) => employee.id !== editing).map(renderEmployee)}

          {!data.isPending && employees.length === 0 ? (
            <p style={{ padding: "40px 20px", textAlign: "center", color: "#686c65", fontSize: 13 }}>{tx("none")}</p>
          ) : null}
        </div>
      </section>
      {list ? (
        <div
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setList(null);
          }}
          style={{ position: "fixed", inset: 0, zIndex: 60, display: "grid", placeItems: "center", padding: 16, background: "#1d222066" }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={tx(list === "roles" ? "listRoles" : list === "teams" ? "listTeams" : "listStatuses")}
            onKeyDown={(event) => {
              if (event.key === "Escape") setList(null);
            }}
            style={{ width: "min(560px, 100%)", maxHeight: "86vh", overflow: "auto", display: "flex", flexDirection: "column", gap: 14, padding: "22px 24px", borderRadius: 12, background: "#ffffff", boxShadow: "0 24px 60px #1d222033" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <h2 style={{ fontSize: 18, fontWeight: 650 }}>{tx(list === "roles" ? "listRoles" : list === "teams" ? "listTeams" : "listStatuses")}</h2>
              <button type="button" className="a-btn is-sm" onClick={() => setList(null)}>
                {tx("done")}
              </button>
            </div>
            {list === "teams" ? <p style={{ fontSize: 12, color: "#686c65", marginTop: -6 }}>{tx("listHint")}</p> : null}
            {list === "teams" ? <TeamsEditor bare onChanged={listChanged} /> : <CrewOptionsEditor bare kind={list === "roles" ? "role" : "status"} onChanged={listChanged} />}
          </div>
        </div>
      ) : null}
    </AdminShell>
  );
}

function EmployeeRow({
  employee,
  teams,
  roles,
  statuses,
  locale,
  open,
  freshPin,
  tx,
  onToggle,
  onChange,
  onPin,
  onRemove,
  onEditList,
}: {
  employee: Employee;
  teams: Team[];
  roles: CrewOption[];
  statuses: CrewOption[];
  locale: Locale;
  open: boolean;
  freshPin: string | undefined;
  tx: TextFn<typeof TEXT>;
  onToggle: () => void;
  onChange: (patch: EmployeePatch) => void;
  onPin: (pin?: string) => void;
  onRemove: () => void;
  /** Opens the editor of the list a field chooses from. */
  onEditList: (list: ListKind) => void;
}) {
  const role = employee.role;
  const status = employee.status;
  const roleOption = roles.find((o) => o.key === role);
  const statusOption = statuses.find((o) => o.key === status);
  const roleName = roleOption ? optionLabel(roleOption, locale) : role;
  const statusName = statusOption ? optionLabel(statusOption, locale) : status;
  const team = teams.find((t) => t.id === employee.teamId);
  const [rolePill, statusPill] = [optionPill(roleOption), optionPill(statusOption)];
  const dayLabels = tx("daysShort").split(",");

  // Text fields are edited locally and saved when left, so typing a name is
  // one save rather than one per keystroke.
  const [name, setName] = useState(employee.fullName);
  const [phone, setPhone] = useState(employee.phone ?? "");
  const [licence, setLicence] = useState(employee.licence ?? "");
  const [pin, setPinText] = useState("");
  const [pinError, setPinError] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    editorRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    nameRef.current?.focus({ preventScroll: true });
    nameRef.current?.select();
  }, [open]);

  useEffect(() => {
    setName(employee.fullName);
    setPhone(employee.phone ?? "");
    setLicence(employee.licence ?? "");
  }, [employee.fullName, employee.phone, employee.licence]);

  useEffect(() => {
    if (!open) {
      setPinText("");
      setPinError(false);
    }
  }, [open]);

  const commitText = () => {
    const patch: EmployeePatch = {};
    if (name.trim() && name.trim() !== employee.fullName) patch.fullName = name.trim();
    if (phone.trim() !== (employee.phone ?? "")) patch.phone = phone.trim() || null;
    if (licence.trim() !== (employee.licence ?? "")) patch.licence = licence.trim() || null;
    if (!name.trim()) setName(employee.fullName);
    if (Object.keys(patch).length > 0) onChange(patch);
  };

  const commitPin = () => {
    if (!pin) return;
    if (!/^\d{4,6}$/.test(pin)) {
      setPinError(true);
      return;
    }
    onPin(pin);
    setPinText("");
  };

  const field: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65" };
  const control: CSSProperties = { height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
  const select: CSSProperties = { ...control, padding: "0 8px" };
  // "25,5 h" in German, "25.5 h" in English: the decimal sign of the dashboard's language.
  const hours = `${employee.hoursWeek.toLocaleString(dateTag(locale), { maximumFractionDigits: 1 })} h`;

  return (
    <div style={{ borderBottom: "1px solid #eef0ea" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 14px", padding: "12px 20px" }}>
        <span style={{ flex: "1 1 220px", minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 36, height: 36, borderRadius: "50%", background: "#f1f3f5", color: "#252b28", display: "grid", placeItems: "center", fontSize: 14, fontWeight: 700, flex: "none" }}>
            {(employee.fullName || "?").trim().charAt(0).toUpperCase()}
          </span>
          <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
            <b style={{ fontSize: 13.5, fontWeight: 600 }}>
              <bdi>{employee.fullName || "—"}</bdi>
            </b>
            <span style={{ alignSelf: "flex-start", padding: "2px 8px", borderRadius: 999, background: rolePill[0], color: rolePill[1], fontSize: 10.5, fontWeight: 650 }}>{roleName}</span>
          </span>
        </span>
        <span style={{ flex: "0 0 160px", fontSize: 12.5, color: "#4a514d" }}>
          <bdi>{team ? teamLabel(team) : "—"}</bdi>
        </span>
        <span dir="ltr" style={{ flex: "0 0 150px", fontSize: 12.5, color: "#4a514d" }}>
          {employee.phone || "—"}
        </span>
        <span style={{ flex: "0 0 60px", fontSize: 12.5, fontWeight: 600 }}>
          <bdi>{employee.licence || "—"}</bdi>
        </span>
        <span style={{ flex: "0 0 100px" }}>
          {/* Switched off: no sign-in to the team area, whatever the status says. */}
          {employee.isActive ? (
            <span style={{ display: "inline-block", padding: "4px 9px", borderRadius: 999, background: statusPill[0], color: statusPill[1], fontSize: 11, fontWeight: 650 }}>{statusName}</span>
          ) : (
            <span style={{ display: "inline-block", padding: "4px 9px", borderRadius: 999, background: "#eceeea", color: "#5c615d", fontSize: 11, fontWeight: 650 }}>{tx("inactive")}</span>
          )}
        </span>
        <span style={{ flex: "0 0 80px", fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
          <bdi>{hours}</bdi>
        </span>
        <span style={{ flex: "0 0 70px", display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            style={{ minHeight: 32, padding: "0 11px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 11.5, fontWeight: 600 }}
          >
            {tx("edit")}
          </button>
        </span>
      </div>

      {open ? (
        <div ref={editorRef} style={{ scrollMarginTop: 96, padding: "4px 20px 18px", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,170px),1fr))", gap: 12, background: "#fafaf7", borderTop: "1px solid #eef0ea" }}>
          <label style={{ ...field, paddingTop: 12 }}>
            {tx("name")}
            <input ref={nameRef} value={name} onChange={(event) => setName(event.target.value)} onBlur={commitText} style={control} />
          </label>
          <label style={{ ...field, paddingTop: 12 }}>
            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              {tx("role")}
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  onEditList("roles");
                }}
                style={{ padding: 0, border: 0, background: "transparent", color: "#b7122b", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
              >
                {tx("editList")}
              </button>
            </span>
            <select value={role} onChange={(event) => onChange({ role: event.target.value })} style={select}>
              {roleOption ? null : <option value={role}>{roleName}</option>}
              {roles.map((option) => (
                <option key={option.id} value={option.key}>
                  {optionLabel(option, locale)}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...field, paddingTop: 12 }}>
            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              {tx("team")}
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  onEditList("teams");
                }}
                style={{ padding: 0, border: 0, background: "transparent", color: "#b7122b", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
              >
                {tx("editList")}
              </button>
            </span>
            <select value={employee.teamId ?? ""} onChange={(event) => onChange({ teamId: event.target.value || null })} style={select}>
              <option value="">—</option>
              {teams
                .filter((t) => t.isActive || t.id === employee.teamId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {teamLabel(t)}
                  </option>
                ))}
            </select>
          </label>
          <label style={{ ...field, paddingTop: 12 }}>
            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              {tx("status")}
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  onEditList("statuses");
                }}
                style={{ padding: 0, border: 0, background: "transparent", color: "#b7122b", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
              >
                {tx("editList")}
              </button>
            </span>
            <select value={status} onChange={(event) => onChange({ status: event.target.value })} style={select}>
              {statusOption ? null : <option value={status}>{statusName}</option>}
              {statuses.map((option) => (
                <option key={option.id} value={option.key}>
                  {optionLabel(option, locale)}
                </option>
              ))}
            </select>
          </label>
          <label style={field}>
            {tx("phone")}
            <input dir="ltr" value={phone} onChange={(event) => setPhone(event.target.value)} onBlur={commitText} style={control} />
          </label>
          <label style={field}>
            {tx("lic")}
            <input dir="ltr" value={licence} onChange={(event) => setLicence(event.target.value)} onBlur={commitText} placeholder="B / C1 / CE" style={control} />
          </label>
          <div style={field}>
            <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <label htmlFor={`pin-${employee.id}`}>{tx("pin")}</label>
              <button type="button" onClick={() => onPin()} style={{ border: 0, background: "transparent", padding: 0, color: "#d71635", fontSize: 11, fontWeight: 600 }}>
                {tx("pinNew")}
              </button>
            </span>
            <input
              id={`pin-${employee.id}`}
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              placeholder={freshPin ?? (employee.hasPin ? "••••••" : "")}
              aria-invalid={pinError}
              onChange={(event) => {
                setPinError(false);
                setPinText(event.target.value.replace(/\D/g, "").slice(0, 6));
              }}
              onBlur={commitPin}
              style={{ ...control, letterSpacing: 2, borderColor: pinError ? "#d71635" : "#cfd3cb" }}
            />
            {pinError ? (
              <small style={{ fontSize: 11, color: "#d71635" }}>{tx("pinBad")}</small>
            ) : freshPin && !pin ? (
              <small style={{ fontSize: 11, color: "#3f705a", fontWeight: 600 }}>
                <bdi dir="ltr" style={{ fontFamily: "ui-monospace,Menlo,monospace", letterSpacing: 1.5 }}>
                  {freshPin}
                </bdi>{" "}
                · {tx("pinShown")}
              </small>
            ) : null}
          </div>
          <div style={field}>
            {tx("days")}
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {CHIP_DAYS.map((day, i) => {
                const on = employee.workDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onChange({ workDays: on ? employee.workDays.filter((d) => d !== day) : [...employee.workDays, day].sort((a, b) => a - b) })}
                    style={{ minWidth: 32, height: 32, padding: "0 6px", border: `1px solid ${on ? "#252b28" : "#e3e5de"}`, borderRadius: 6, background: on ? "#252b28" : "#ffffff", color: on ? "#ffffff" : "#686c65", fontSize: 11, fontWeight: 650 }}
                  >
                    {dayLabels[i]}
                  </button>
                );
              })}
            </div>
          </div>
          <label style={{ gridColumn: "1/-1", display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 550, color: "#252b28" }}>
            <input type="checkbox" checked={employee.isActive} onChange={(event) => onChange({ isActive: event.target.checked })} />
            {tx("activeLabel")}
          </label>
          <div style={{ gridColumn: "1/-1", display: "flex", justifyContent: "space-between", gap: 10 }}>
            <button
              type="button"
              className={styles.tint}
              onClick={onRemove}
              style={{ minHeight: 36, padding: "0 12px", border: 0, borderRadius: 6, background: "transparent", color: "#b7122b", fontSize: 12, fontWeight: 600 }}
            >
              {tx("remove")}
            </button>
            <button
              type="button"
              onClick={() => {
                commitText();
                commitPin();
                onToggle();
              }}
              style={{ minHeight: 36, padding: "0 16px", border: "1px solid #252b28", borderRadius: 6, background: "#252b28", color: "#ffffff", fontSize: 12, fontWeight: 600 }}
            >
              {tx("save")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
