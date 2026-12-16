"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useApi } from "@/lib/api";
import { pricedJobs, type Plan } from "./plan";

/**
 * How many working days a booked job takes — 2 when the server estimates more
 * than a working day (a long move with a drive). The order then reserves the
 * following day as well, so the calendar must not offer a day whose next day
 * is shut (a Saturday before Sunday, the eve of a holiday).
 *
 * Asked without a date and without a discount code, so picking a day does not
 * ask again; nothing is saved on the server.
 */
export function useJobDays(plan: Plan, taskId: string): { days: 1 | 2 | null; hours: number | null } {
  const { sdk } = useApi();
  const input = useMemo(() => {
    const job = pricedJobs(plan).find((entry) => entry.id === taskId);
    if (!job) return null;
    const { scheduledDate: _date, discountCode: _code, ...rest } = job.input;
    return rest;
  }, [plan, taskId]);
  const signature = input ? JSON.stringify(input) : "";

  const query = useQuery({
    queryKey: ["planner", "job-days", signature],
    queryFn: () => sdk.http.post<{ estimatedHours: string; days: 1 | 2 }>("/api/quotes/duration", { input }),
    enabled: Boolean(input),
    staleTime: 10 * 60_000,
    retry: 1,
  });

  return { days: query.data?.days ?? null, hours: query.data ? Number.parseFloat(query.data.estimatedHours) : null };
}
