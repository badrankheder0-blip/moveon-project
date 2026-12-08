"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type CSSProperties } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { FileRow, OFFICE_ACCEPT, OFFICE_FILE_MAX_BYTES, Svg, isOfficeName, openOfficeFile } from "@/app/components/admin/office-files";
import { dateTag } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

const TEXT = defineText({
  notes: { de: "Notizen", en: "Notes", ar: "الملاحظات", tr: "Notlar" },
  files: { de: "Dateien", en: "Files", ar: "الملفات", tr: "Dosyalar" },
  notePh: { de: "Notiz für das Team, z. B. Schlüssel beim Hausmeister …", en: "A note for the team, e.g. keys are with the caretaker…", ar: "ملاحظة للفريق، مثلاً: المفتاح عند حارس البناء…", tr: "Ekip için not, ör. anahtar kapıcıda…" },
  addNote: { de: "Notiz speichern", en: "Save note", ar: "حفظ الملاحظة", tr: "Notu kaydet" },
  noNotes: { de: "Noch keine Notizen.", en: "No notes yet.", ar: "لا توجد ملاحظات بعد.", tr: "Henüz not yok." },
  noFiles: { de: "Noch keine Dateien.", en: "No files yet.", ar: "لا توجد ملفات بعد.", tr: "Henüz dosya yok." },
  upload: { de: "PDF oder Excel hochladen", en: "Upload PDF or Excel", ar: "رفع ملف PDF أو Excel", tr: "PDF veya Excel yükle" },
  uploading: { de: "Wird hochgeladen …", en: "Uploading…", ar: "جارٍ الرفع…", tr: "Yükleniyor…" },
  forDay: { de: "für {d}", en: "for {d}", ar: "ليوم {d}", tr: "{d} için" },
  removeNote: { de: "Notiz löschen", en: "Delete note", ar: "حذف الملاحظة", tr: "Notu sil" },
  removeNoteQ: { de: "Diese Notiz löschen?", en: "Delete this note?", ar: "هل تريد حذف هذه الملاحظة؟", tr: "Bu not silinsin mi?" },
  removeFileQ: { de: "Diese Datei löschen?", en: "Delete this file?", ar: "هل تريد حذف هذا الملف؟", tr: "Bu dosya silinsin mi?" },
  onlyPdfExcel: { de: "Nur PDF- und Excel-Dateien (xlsx, xls, csv) sind möglich.", en: "Only PDF and Excel files (xlsx, xls, csv) can be added.", ar: "يمكن رفع ملفات PDF وExcel فقط (xlsx أو xls أو csv).", tr: "Yalnızca PDF ve Excel dosyaları (xlsx, xls, csv) eklenebilir." },
  tooBig: { de: "Die Datei ist größer als 10 MB.", en: "The file is larger than 10 MB.", ar: "حجم الملف أكبر من عشرة ميغابايت.", tr: "Dosya 10 MB'den büyük." },
  downloadFailed: { de: "Die Datei konnte nicht geöffnet werden.", en: "The file could not be opened.", ar: "تعذّر فتح الملف.", tr: "Dosya açılamadı." },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn’t work. Please try again.", ar: "لم تنجح العملية. حاول مرة أخرى.", tr: "Bu işe yaramadı. Lütfen tekrar deneyin." },
  saved: { de: "Notiz gespeichert", en: "Note saved", ar: "تم حفظ الملاحظة", tr: "Not kaydedildi" },
  uploaded: { de: "Datei hinzugefügt", en: "File added", ar: "تمت إضافة الملف", tr: "Dosya eklendi" },
});

export interface OrderNote {
  id: string;
  day: string | null;
  body: string;
  authorId: string | null;
  authorName: string;
  createdAt: string;
}

export interface OrderFile {
  id: string;
  day: string | null;
  name: string;
  contentType: string;
  bytes: number;
  uploaderName: string;
  createdAt: string;
}

export interface OrderRecordsData {
  notes: OrderNote[];
  files: OrderFile[];
}

export const orderRecordsKey = (orderId: string) => ["admin", "orders", orderId, "records"] as const;

const smallBtn: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, minHeight: 34, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" };

export function OrderRecords({ orderId, day, canWrite, initial }: { orderId: string; day?: string | undefined; canWrite: boolean; initial?: OrderRecordsData | undefined }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const cache = useQueryClient();
  const loc = dateTag(locale);
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const records = useQuery({
    queryKey: orderRecordsKey(orderId),
    queryFn: () => sdk.http.get<OrderRecordsData>(`/api/orders/${orderId}/records`),
    ...(initial ? { initialData: initial, staleTime: 30_000 } : {}),
  });
  const data = records.data ?? { notes: [], files: [] };
  const adopt = (next: OrderRecordsData | undefined) => {
    if (next) cache.setQueryData(orderRecordsKey(orderId), next);
    void cache.invalidateQueries({ queryKey: ["admin", "orders", "day"] });
  };

  const when = (iso: string) => new Date(iso).toLocaleString(loc, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const dayLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(loc, { day: "numeric", month: "short" });

  const addNote = async () => {
    const body = draft.trim();
    if (!body || saving) return;
    setSaving(true);
    try {
      adopt(await sdk.http.post<OrderRecordsData>(`/api/orders/${orderId}/notes`, { body, ...(day ? { day } : {}) }));
      setDraft("");
      toast(tx("saved"));
    } catch {
      toast(tx("failed"));
    } finally {
      setSaving(false);
    }
  };

  const removeNote = async (note: OrderNote) => {
    if (!window.confirm(tx("removeNoteQ"))) return;
    try {
      adopt(await sdk.http.delete<OrderRecordsData>(`/api/orders/${orderId}/notes/${note.id}`));
    } catch {
      toast(tx("failed"));
    }
  };

  const upload = async (picked: File[]) => {
    if (!picked.length) return;
    setUploading(true);
    let added = 0;
    for (const file of picked) {
      if (!isOfficeName(file.name)) {
        toast(tx("onlyPdfExcel"));
        continue;
      }
      if (file.size > OFFICE_FILE_MAX_BYTES) {
        toast(tx("tooBig"));
        continue;
      }
      try {
        const form = new FormData();
        form.append("file", file);
        adopt(await sdk.http.post<OrderRecordsData>(`/api/orders/${orderId}/files${day ? `?day=${day}` : ""}`, form, { timeoutMs: 120_000 }));
        added += 1;
      } catch (error) {
        toast(error instanceof ApiError && error.status === 413 ? tx("tooBig") : error instanceof ApiError && error.status === 422 ? tx("onlyPdfExcel") : tx("failed"));
      }
    }
    setUploading(false);
    if (added) toast(tx("uploaded"));
  };

  const removeFile = async (file: OrderFile) => {
    if (!window.confirm(tx("removeFileQ"))) return;
    try {
      adopt(await sdk.http.delete<OrderRecordsData>(`/api/orders/${orderId}/files/${file.id}`));
    } catch {
      toast(tx("failed"));
    }
  };

  const openFile = async (file: OrderFile) => {
    try {
      await openOfficeFile(sdk, `/api/orders/${orderId}/files/${file.id}`, file);
    } catch {
      toast(tx("downloadFailed"));
    }
  };

  const heading = (label: string, count: number) => (
    <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>
      {label}
      {count ? <span style={{ padding: "0 6px", borderRadius: 999, background: "#f1f2ee", fontSize: 10.5, fontVariantNumeric: "tabular-nums" }}>{count}</span> : null}
    </span>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,260px),1fr))", gap: 14 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        {heading(tx("notes"), data.notes.length)}
        {data.notes.length === 0 ? <small style={{ fontSize: 12, color: "#92958e" }}>{tx("noNotes")}</small> : null}
        {data.notes.map((note) => (
          <div key={note.id} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "9px 11px", border: "1px solid #eceee9", borderRadius: 8, background: "#fffdf6" }}>
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
              <div dir="auto" style={{ fontSize: 12.5, lineHeight: 1.5, whiteSpace: "pre-line", overflowWrap: "anywhere", textAlign: "start" }}>
                {note.body}
              </div>
              <small style={{ fontSize: 11, color: "#92958e" }}>
                <bdi>{[note.authorName, when(note.createdAt), note.day ? tx("forDay", { d: dayLabel(note.day) }) : ""].filter(Boolean).join(" · ")}</bdi>
              </small>
            </span>
            {canWrite ? (
              <button type="button" aria-label={tx("removeNote")} onClick={() => void removeNote(note)} style={{ width: 26, height: 26, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#92958e", padding: 0, flex: "none" }}>
                <Svg d="M6 6l12 12M18 6L6 18" size={13} />
              </button>
            ) : null}
          </div>
        ))}
        {canWrite ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <textarea
              dir="auto"
              rows={2}
              value={draft}
              maxLength={4000}
              placeholder={tx("notePh")}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void addNote();
                }
              }}
              style={{ width: "100%", padding: "8px 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5, lineHeight: 1.5, resize: "vertical" }}
            />
            <button type="button" disabled={!draft.trim() || saving} onClick={() => void addNote()} style={{ ...smallBtn, alignSelf: "flex-end", opacity: !draft.trim() || saving ? 0.55 : 1 }}>
              <Svg d="M12 5v14M5 12h14" size={12} />
              {tx("addNote")}
            </button>
          </div>
        ) : null}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        {heading(tx("files"), data.files.length)}
        {data.files.length === 0 ? <small style={{ fontSize: 12, color: "#92958e" }}>{tx("noFiles")}</small> : null}
        {data.files.map((file) => (
          <FileRow
            key={file.id}
            file={file}
            meta={[file.uploaderName, when(file.createdAt), file.day ? tx("forDay", { d: dayLabel(file.day) }) : ""].filter(Boolean).join(" · ")}
            onOpen={() => void openFile(file)}
            {...(canWrite ? { onRemove: () => void removeFile(file) } : {})}
          />
        ))}
        {canWrite ? (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              accept={OFFICE_ACCEPT}
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                event.target.value = "";
                void upload(picked);
              }}
            />
            <button type="button" disabled={uploading} onClick={() => fileInput.current?.click()} style={{ ...smallBtn, alignSelf: "flex-start", border: "1px solid #d71635", color: "#b7122b" }}>
              <Svg d="M12 16V4M7 9l5-5 5 5M4 20h16" size={13} />
              {uploading ? tx("uploading") : tx("upload")}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
