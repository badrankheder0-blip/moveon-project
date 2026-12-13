"use client";

import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/lib/api";

/**
 * Super-admin approval, as the dashboard sees it.
 *
 * Issuing or changing an invoice, recording a payment by hand and exporting
 * financial data can wait for the owner's approval (the API decides, per
 * account). Such a call answers 202 with the request instead of doing it;
 * these helpers read the caller's own requests so a screen can show what is
 * waiting, and download an approved export.
 */

export type ApprovalKind = "invoice.create" | "invoice.status" | "payment.record" | "export.datev" | "export.data" | "export.document" | "import.invoices";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "failed";

export interface Approval {
  id: string;
  kind: ApprovalKind;
  status: ApprovalStatus;
  requestedBy: string | null;
  requesterEmail: string;
  requesterName: string | null;
  payload: Record<string, unknown>;
  summary: Record<string, unknown>;
  decidedAt: string | null;
  decidedBy: string | null;
  deciderName: string | null;
  decisionNote: string | null;
  result: Record<string, unknown> | null;
  consumedAt: string | null;
  createdAt: string;
}

/** What a 202 from an approval-gated route carries. */
export interface ApprovalAnswer {
  approval?: Approval;
}

export const approvalsKey = ["admin", "approvals"] as const;

/** The caller's own requests, newest first (the owner's own list is empty: the owner never asks). */
export function useMyApprovals(enabled = true) {
  const { sdk } = useApi();
  return useQuery({
    queryKey: [...approvalsKey, "mine"],
    queryFn: () => sdk.http.get<{ items: Approval[]; owner: boolean }>("/api/approvals", { scope: "mine", limit: 100 }),
    enabled,
    refetchInterval: 30_000,
  });
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/**
 * Downloads a file the API answers with (a CSV, say), signed in. Returns the
 * response status so the caller can tell "needs approval" (403) from a failure.
 */
export async function downloadFrom(
  sdk: ReturnType<typeof useApi>["sdk"],
  path: string,
  filename: string,
): Promise<{ ok: true } | { ok: false; status: number; code?: string; message?: string }> {
  const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
  let response = await get(sdk.http.getAccessToken());
  if (response.status === 401) {
    const renewed = await sdk.http.renewAccessToken();
    if (renewed) response = await get(renewed);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    return { ok: false, status: response.status, ...(body?.error?.code ? { code: body.error.code } : {}), ...(body?.error?.message ? { message: body.error.message } : {}) };
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 500);
  return { ok: true };
}
