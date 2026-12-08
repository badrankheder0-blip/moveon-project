"use client";

import { DAMAGE_DOCUMENT_KEYS, type DamageDocument } from "@mon/core";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type CSSProperties } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { DOC_ICON, FileRow, SHEET_ICON, Svg, fetchSigned, isPdf, saveBlob } from "@/app/components/admin/office-files";
import { useApi } from "@/lib/api";

import { CLAIM_FILE_ACCEPT, CLAIM_FILE_MAX_BYTES, isClaimFileName, isImage, type Claim, type ClaimFile } from "./case-types";
import type { Tx } from "./case-text";

const CAMERA = "M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z";
const UPLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12";

const pill = (bg: string, fg: string): CSSProperties => ({ padding: "2px 8px", borderRadius: 999, background: bg, color: fg, fontSize: 10.5, fontWeight: 650, whiteSpace: "nowrap" });

export async function openClaimFile(sdk: ReturnType<typeof useApi>["sdk"], claimId: string, file: ClaimFile) {
  const blob = await fetchSigned(sdk, `/api/claims/${claimId}/files/${file.id}`);
  if (!isPdf(file) && !isImage(file)) return saveBlob(blob, file.name);
  const url = URL.createObjectURL(new Blob([blob], { type: isPdf(file) ? "application/pdf" : file.contentType }));
  const win = window.open(url, "_blank");
  if (!win) saveBlob(blob, file.name);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function SignedThumb({ claimId, file, onOpen, onRemove, removeLabel }: { claimId: string; file: ClaimFile; onOpen: () => void; onRemove?: (() => void) | undefined; removeLabel: string }) {
  const { sdk } = useApi();
  const image = useQuery({
    queryKey: ["admin", "claims", "thumb", file.id],
    queryFn: async () => URL.createObjectURL(await fetchSigned(sdk, `/api/claims/${claimId}/files/${file.id}`)),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60_000,
  });
  return (
    <span style={{ position: "relative", width: 96, height: 96, borderRadius: 8, overflow: "hidden", border: "1px solid #e3e5de", background: "#f4f5f2", flex: "none" }}>
      <button type="button" onClick={onOpen} title={file.name} style={{ display: "block", width: "100%", height: "100%", padding: 0, border: 0, background: "transparent" }}>
        {image.data ? <img src={image.data} alt={file.name} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : <span className="a-skel" style={{ display: "block", width: "100%", height: "100%" }} />}
      </button>
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          style={{ position: "absolute", top: 4, insetInlineEnd: 4, width: 22, height: 22, border: 0, borderRadius: "50%", background: "#ffffffe6", color: "#b7122b", display: "grid", placeItems: "center", padding: 0 }}
        >
          <Svg d="M6 6l12 12M18 6L6 18" size={12} />
        </button>
      ) : null}
    </span>
  );
}

export function CaseDocuments({
  claim,
  required,
  onFile,
  canWrite,
  tx,
  loc,
  onToggle,
  onClaim,
  onRemovePhoto,
}: {
  claim: Claim;
  required: readonly DamageDocument[];
  onFile: Partial<Record<DamageDocument, boolean>>;
  canWrite: boolean;
  tx: Tx;
  loc: string;
  onToggle: (key: DamageDocument, value: boolean) => void;
  onClaim: (claim: Claim) => void;
  onRemovePhoto: (url: string) => void;
}) {
  const { sdk } = useApi();
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<DamageDocument | null>(null);
  const [busy, setBusy] = useState<DamageDocument | null>(null);

  const byCategory = new Map<DamageDocument, ClaimFile[]>();
  for (const file of claim.files) byCategory.set(file.category, [...(byCategory.get(file.category) ?? []), file]);
  const ordered = [...DAMAGE_DOCUMENT_KEYS].sort((a, b) => Number(required.includes(b)) - Number(required.includes(a)));

  const upload = async (key: DamageDocument, files: File[]) => {
    const bad = files.find((file) => file.size > CLAIM_FILE_MAX_BYTES || !isClaimFileName(file.name));
    if (bad) return toast(tx("badFile"));
    setBusy(key);
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        const { claim: next } = await sdk.http.post<{ claim: Claim }>(`/api/claims/${claim.id}/files`, form, { query: { category: key }, timeoutMs: 120_000 });
        onClaim(next);
      }
      toast(files.length === 1 ? tx("uploaded", { name: files[0]?.name ?? "" }) : tx("saved"));
    } catch {
      toast(tx("uploadFailed"));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (file: ClaimFile) => {
    if (!window.confirm(tx("removeFileQ"))) return;
    try {
      const { claim: next } = await sdk.http.delete<{ claim: Claim }>(`/api/claims/${claim.id}/files/${file.id}`);
      onClaim(next);
    } catch {
      toast(tx("saveFailed"));
    }
  };

  const open = (file: ClaimFile) => openClaimFile(sdk, claim.id, file).catch(() => toast(tx("openFailed")));
  const when = (iso: string) => new Date(iso).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p style={{ fontSize: 12, color: "#737870", lineHeight: 1.5 }}>{tx("docsHint")}</p>
      <input
        ref={picker}
        type="file"
        multiple
        accept={CLAIM_FILE_ACCEPT}
        style={{ display: "none" }}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (target && files.length) void upload(target, files);
        }}
      />
      {ordered.map((key) => {
        const files = byCategory.get(key) ?? [];
        const reported = key === "photos" ? claim.photos : [];
        const has = files.length > 0 || reported.length > 0;
        const paper = onFile[key] === true;
        const need = required.includes(key);
        const images = files.filter(isImage);
        const docs = files.filter((file) => !isImage(file));
        return (
          <div key={key} data-doc={key} style={{ border: `1px solid ${need && !has && !paper ? "#f3c9d0" : "#e8eae4"}`, borderRadius: 10, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10, background: need && !has && !paper ? "#fffafa" : "#ffffff" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ width: 28, height: 28, borderRadius: 7, display: "grid", placeItems: "center", flex: "none", background: has || paper ? "#edf5ed" : need ? "#fff1f3" : "#f3f4f1", color: has || paper ? "#2f7a4f" : need ? "#d71635" : "#92958e" }}>
                <Svg d={key === "photos" ? CAMERA : has || paper ? "M20 6L9 17l-5-5" : key === "inventory" || key === "purchase_receipts" ? SHEET_ICON : DOC_ICON} size={14} />
              </span>
              <b style={{ fontSize: 13, fontWeight: 650, flex: "1 1 160px", minWidth: 0 }}>{tx(`doc_${key}`)}</b>
              {need ? <span style={pill("#fff1f3", "#b7122b")}>{tx("required")}</span> : null}
              <span style={has || paper ? pill("#edf5ed", "#2f7a4f") : pill("#f3f4f1", "#737870")}>{has || paper ? tx("present") : tx("missing")}</span>
              {canWrite ? (
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#4a514d", cursor: "pointer" }}>
                  <input type="checkbox" checked={paper} onChange={(event) => onToggle(key, event.target.checked)} />
                  {tx("onFile")}
                </label>
              ) : null}
              {canWrite ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setTarget(key);
                    picker.current?.click();
                  }}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 11px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 11.5, fontWeight: 600 }}
                >
                  {busy === key ? <span className="a-spin" style={{ borderColor: "#cfd3cb", borderTopColor: "#737870" }} /> : <Svg d={UPLOAD} size={13} />}
                  {busy === key ? tx("uploading") : tx("upload")}
                </button>
              ) : null}
            </div>
            {images.length || reported.length ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {images.map((file) => (
                  <SignedThumb key={file.id} claimId={claim.id} file={file} onOpen={() => void open(file)} onRemove={canWrite ? () => void remove(file) : undefined} removeLabel={tx("remove")} />
                ))}
                {reported.map((url, index) => (
                  <span key={`${url}-${index}`} title={tx("reportedPhotos")} style={{ position: "relative", width: 96, height: 96, borderRadius: 8, overflow: "hidden", border: "1px dashed #cfd3cb", flex: "none" }}>
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    </a>
                    {canWrite ? (
                      <button
                        type="button"
                        aria-label={tx("remove")}
                        onClick={() => onRemovePhoto(url)}
                        style={{ position: "absolute", top: 4, insetInlineEnd: 4, width: 22, height: 22, border: 0, borderRadius: "50%", background: "#ffffffe6", color: "#b7122b", display: "grid", placeItems: "center", padding: 0 }}
                      >
                        <Svg d="M6 6l12 12M18 6L6 18" size={12} />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
            {docs.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {docs.map((file) => (
                  <FileRow key={file.id} file={file} meta={[file.uploaderName, when(file.createdAt)].filter(Boolean).join(" · ")} onOpen={() => void open(file)} {...(canWrite ? { onRemove: () => void remove(file) } : {})} />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
