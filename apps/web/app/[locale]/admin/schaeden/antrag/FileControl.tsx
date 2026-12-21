"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { fetchSigned, openOfficeFile } from "@/app/components/admin/office-files";
import { useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";

import { FILE_ACCEPT, FILE_MAX_BYTES, isAllowedFile, sizeText, type FileRef, type ListKey } from "./antrag-types";
import { TEXT } from "./antrag-text";
import { useWizard } from "./wizard-context";

const filePath = (appId: string, fileId: string) => `/api/insurance-applications/${appId}/files/${fileId}`;

export function useFileActions() {
  const w = useWizard();
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const toast = useToast();

  const upload = useCallback(
    async (file: File | Blob, name: string, field: string, list?: ListKey, row?: string): Promise<FileRef | null> => {
      if (file.size > FILE_MAX_BYTES) {
        toast(tx("tooBig"));
        return null;
      }
      try {
        const id = await w.ensureSaved();
        const form = new FormData();
        form.append("file", file, name);
        const { file: created } = await sdk.http.post<{ file: FileRef }>(`/api/insurance-applications/${id}/files`, form, {
          query: { field, ...(list && row ? { list, row } : {}) },
          timeoutMs: 120_000,
        });
        w.addFile(created);
        return created;
      } catch (error) {
        toast(error instanceof ApiError && error.status === 413 ? tx("tooBig") : error instanceof ApiError && error.status === 422 ? tx("wrongType") : tx("uploadFailed"));
        return null;
      }
    },
    [w, sdk, tx, toast],
  );

  const remove = useCallback(
    async (file: FileRef, ask = true) => {
      if (!w.appId) return;
      if (ask && !window.confirm(tx("deleteFileAsk", { name: file.name }))) return;
      try {
        await sdk.http.delete(filePath(w.appId, file.id));
        w.removeFile(file.id);
      } catch {
        toast(tx("saveFailed"));
      }
    },
    [w, sdk, tx, toast],
  );

  const view = useCallback(
    async (file: FileRef) => {
      if (!w.appId) return;
      try {
        await openOfficeFile(sdk, filePath(w.appId, file.id), file);
      } catch {
        toast(tx("openFailed"));
      }
    },
    [w.appId, sdk, tx, toast],
  );

  return { upload, remove, view };
}

export function FileThumb({ file }: { file: FileRef }) {
  const w = useWizard();
  const { sdk } = useApi();
  const image = file.contentType.startsWith("image/");
  const thumb = useQuery({
    queryKey: ["admin", "insurance-applications", "thumb", file.id],
    queryFn: async () => URL.createObjectURL(await fetchSigned(sdk, filePath(w.appId ?? "", file.id))),
    enabled: image && !!w.appId,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60_000,
  });
  if (image && thumb.data) return <img src={thumb.data} alt="" style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 6, border: "1px solid #e3e5de", flex: "none", background: "#ffffff" }} />;
  return (
    <span aria-hidden="true" style={{ width: 40, height: 40, display: "grid", placeItems: "center", borderRadius: 6, background: image ? "#eef2fb" : "#fff1f3", color: image ? "#3d5a99" : "#b7122b", fontSize: 10, fontWeight: 800, flex: "none" }}>
      {image ? "IMG" : "PDF"}
    </span>
  );
}

export function FileControl({ field, list, row, invalid, accept = FILE_ACCEPT }: { field: string; list?: ListKey | undefined; row?: string | undefined; invalid?: boolean; accept?: string }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const toast = useToast();
  const actions = useFileActions();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const mine = w.files.filter((file) => file.field === field && file.row === (row ?? null));

  const pick = async (list_: FileList | null) => {
    if (!list_?.length) return;
    setBusy(true);
    for (const file of Array.from(list_)) {
      if (!isAllowedFile(file)) {
        toast(tx("wrongType"));
        continue;
      }
      await actions.upload(file, file.name, field, list, row);
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {mine.length ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {mine.map((file) => (
            <li key={file.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", minWidth: 0 }}>
              <FileThumb file={file} />
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                <bdi style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</bdi>
                <small style={{ fontSize: 11, color: "#686c65" }}>{sizeText(file.bytes)}</small>
              </span>
              <button type="button" onClick={() => void actions.view(file)} style={smallButton}>
                {tx("view")}
              </button>
              {w.readOnly ? null : (
                <button type="button" onClick={() => void actions.remove(file)} style={{ ...smallButton, color: "#b7122b" }}>
                  {tx("deleteFile")}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {w.readOnly ? null : (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <input ref={input} type="file" accept={accept} multiple hidden onChange={(event) => void pick(event.target.files)} />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 38, padding: "0 14px", border: `1px dashed ${invalid ? "#d71635" : "#aeb3a9"}`, borderRadius: 8, background: "#fafbf8", color: "#252b28", fontSize: 12.5, fontWeight: 600 }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
            </svg>
            {busy ? tx("uploading") : tx("addFile")}
          </button>
          <small style={{ fontSize: 11, color: "#8a8f86" }}>{tx("fileTypes")}</small>
        </div>
      )}
    </div>
  );
}

const smallButton = { minHeight: 30, padding: "0 10px", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 11.5, fontWeight: 600, flex: "none" } as const;

export function SignaturePad({ field }: { field: string }) {
  const w = useWizard();
  const tx = useText(TEXT);
  const actions = useFileActions();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const { sdk } = useApi();
  const existing = w.files.filter((file) => file.field === field && file.row === null);
  const latest = existing[existing.length - 1];
  const signed = useQuery({
    queryKey: ["admin", "insurance-applications", "signature", latest?.id ?? "none"],
    queryFn: async () => URL.createObjectURL(await fetchSigned(sdk, filePath(w.appId ?? "", latest?.id ?? ""))),
    enabled: !!latest && !!w.appId,
    staleTime: Number.POSITIVE_INFINITY,
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el || latest) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = el.getBoundingClientRect();
    el.width = Math.round(rect.width * ratio);
    el.height = Math.round(rect.height * ratio);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
  }, [latest]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const clear = () => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.restore();
    setDirty(false);
  };

  const use = async () => {
    const el = canvas.current;
    if (!el || !dirty) return;
    setBusy(true);
    const blob = await new Promise<Blob | null>((resolve) => el.toBlob(resolve, "image/png"));
    if (blob) {
      const created = await actions.upload(blob, "Unterschrift.png", field);
      if (created) for (const old of existing) await actions.remove(old, false);
    }
    setBusy(false);
  };

  if (latest) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span style={{ width: 280, maxWidth: "100%", height: 100, display: "grid", placeItems: "center", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff" }}>
          {signed.data ? <img src={signed.data} alt={tx("useSignature")} style={{ maxWidth: "100%", maxHeight: 96, objectFit: "contain" }} /> : <span className="a-skel" style={{ width: "90%", height: 70 }} />}
        </span>
        {w.readOnly ? null : (
          <button type="button" onClick={() => void actions.remove(latest)} style={smallButton}>
            {tx("signAgain")}
          </button>
        )}
      </div>
    );
  }

  if (w.readOnly) return <span style={{ fontSize: 12.5, color: "#686c65" }}>—</span>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <canvas
        ref={canvas}
        aria-label={tx("signHere")}
        onPointerDown={(event) => {
          drawing.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          const ctx = event.currentTarget.getContext("2d");
          const { x, y } = point(event);
          ctx?.beginPath();
          ctx?.moveTo(x, y);
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          const ctx = event.currentTarget.getContext("2d");
          const { x, y } = point(event);
          ctx?.lineTo(x, y);
          ctx?.stroke();
          setDirty(true);
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
        style={{ width: "100%", maxWidth: 520, height: 160, border: "1px dashed #aeb3a9", borderRadius: 10, background: "#ffffff", touchAction: "none", cursor: "crosshair" }}
      />
      <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("signHere")}</small>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={clear} disabled={!dirty || busy} style={smallButton}>
          {tx("clearSignature")}
        </button>
        <button type="button" onClick={() => void use()} disabled={!dirty || busy} style={{ ...smallButton, background: "#252b28", color: "#ffffff", borderColor: "#252b28" }}>
          {busy ? tx("uploading") : tx("useSignature")}
        </button>
      </div>
    </div>
  );
}
