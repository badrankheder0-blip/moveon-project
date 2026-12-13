"use client";

import { useEffect, useState } from "react";

import { defineText, useText } from "@/lib/admin/text";
import type { useApi } from "@/lib/api";

const TEXT = defineText({
  remove: { de: "Datei entfernen", en: "Remove file", ar: "حذف الملف", tr: "Dosyayı kaldır" },
  openPhoto: { de: "Foto in voller Größe öffnen", en: "Open the photo full size", ar: "فتح الصورة بالحجم الكامل", tr: "Fotoğrafı tam boyutta aç" },
});

export const isPhoto = (file: { contentType: string }) => /^image\/(jpeg|png|webp)$/.test(file.contentType);

/**
 * Photos as thumbnails, each opening full size in a new tab: the customer's
 * photos of rooms and stairs are looked at, not downloaded one by one.
 * Loaded with the signed-in session, as every office file is.
 */
export function PhotoGrid({ sdk, photos }: { sdk: ReturnType<typeof useApi>["sdk"]; photos: Array<{ id: string; name: string; path: string }> }) {
  const tx = useText(TEXT);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = photos.map((photo) => photo.id).join(",");

  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    void Promise.all(
      photos.map(async (photo) => {
        try {
          const url = URL.createObjectURL(await fetchSigned(sdk, photo.path));
          made.push(url);
          if (alive) setUrls((current) => ({ ...current, [photo.id]: url }));
        } catch {
          // A photo that cannot be loaded keeps its empty tile.
        }
      }),
    );
    return () => {
      alive = false;
      for (const url of made) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the set of photos changes
  }, [key]);

  if (photos.length === 0) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: 8 }}>
      {photos.map((photo) => (
        <button
          key={photo.id}
          type="button"
          title={`${tx("openPhoto")}: ${photo.name}`}
          aria-label={`${tx("openPhoto")}: ${photo.name}`}
          onClick={() => {
            const url = urls[photo.id];
            if (url) window.open(url, "_blank", "noopener");
          }}
          style={{ aspectRatio: "1", padding: 0, border: "1px solid #e3e5de", borderRadius: 8, overflow: "hidden", background: "#f1f3f0", cursor: urls[photo.id] ? "zoom-in" : "default" }}
        >
          {urls[photo.id] ? <img src={urls[photo.id]} alt={photo.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : null}
        </button>
      ))}
    </div>
  );
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export const OFFICE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const OFFICE_ACCEPT = "application/pdf,.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";

export const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
export const isPdf = (file: { contentType: string; name: string }) => file.contentType === "application/pdf" || /\.pdf$/i.test(file.name);
export const isOfficeName = (name: string) => /\.(pdf|xlsx|xls|csv)$/i.test(name);

export const DOC_ICON = "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6";
export const SHEET_ICON = "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8M12 11v8";

export function Svg({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function fetchSigned(sdk: ReturnType<typeof useApi>["sdk"], path: string): Promise<Blob> {
  const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
  let response = await get(sdk.http.getAccessToken());
  if (response.status === 401) {
    const renewed = await sdk.http.renewAccessToken();
    if (renewed) response = await get(renewed);
  }
  if (!response.ok) throw new Error(String(response.status));
  return response.blob();
}

export async function openOfficeFile(sdk: ReturnType<typeof useApi>["sdk"], path: string, file: { name: string; contentType: string }) {
  const blob = await fetchSigned(sdk, path);
  if (!isPdf(file)) return saveBlob(blob, file.name);
  const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
  const win = window.open(url, "_blank");
  if (!win) saveBlob(blob, file.name);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function FileRow({ file, meta, onOpen, onRemove }: { file: { name: string; contentType: string; bytes: number }; meta?: string; onOpen?: () => void; onRemove?: () => void }) {
  const tx = useText(TEXT);
  const pdf = isPdf(file);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", border: "1px solid #eceee9", borderRadius: 8, background: "#ffffff" }}>
      <span style={{ width: 30, height: 30, borderRadius: 7, background: pdf ? "#fff1f3" : "#edf5ed", color: pdf ? "#d71635" : "#2f7a4f", display: "grid", placeItems: "center", flex: "none" }}>
        <Svg d={pdf ? DOC_ICON : SHEET_ICON} size={15} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        {onOpen ? (
          <button type="button" onClick={onOpen} style={{ padding: 0, border: 0, background: "transparent", textAlign: "start", color: "#252b28", fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <bdi>{file.name}</bdi>
          </button>
        ) : (
          <span style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <bdi>{file.name}</bdi>
          </span>
        )}
        {meta ? <small style={{ fontSize: 11, color: "#92958e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{meta}</small> : null}
      </span>
      {file.bytes > 0 ? (
        <small style={{ color: "#92958e", fontSize: 11, flex: "none" }}>
          <bdi>{sizeOf(file.bytes)}</bdi>
        </small>
      ) : null}
      {onRemove ? (
        <button type="button" aria-label={tx("remove")} onClick={onRemove} style={{ width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#92958e", padding: 0, flex: "none" }}>
          <Svg d="M6 6l12 12M18 6L6 18" />
        </button>
      ) : null}
    </div>
  );
}
