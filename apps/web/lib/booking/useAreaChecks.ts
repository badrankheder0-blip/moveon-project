"use client";

import { useEffect, useRef, type Dispatch } from "react";

import { useApi } from "@/lib/api";

import { usedAddressKeys, validAddress, type AreaCheck, type Plan, type PlanAction } from "./plan";

/** Verifies each address against the same route the server uses at booking. */
export function useAreaChecks(plan: Plan, dispatch: Dispatch<PlanAction>, enabled: boolean) {
  const { sdk } = useApi();
  const pending = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;

    for (const key of usedAddressKeys(plan)) {
      const address = plan.addresses[key];
      if (!validAddress(address) || address.area) continue;

      const ticket = `${key}|${address.text}`;
      if (pending.current.has(ticket)) continue;
      pending.current.add(ticket);

      const settle = (area: AreaCheck) => {
        pending.current.delete(ticket);
        dispatch({
          type: "patch",
          patch: (current) => {
            const now = current.addresses[key];
            // Only if the customer has not changed the address since.
            if (!now || now.text !== address.text) return {};
            return { addresses: { ...current.addresses, [key]: { ...now, area } } };
          },
        });
      };

      sdk.http
        .get<{ zone: { id: string } | null }>("/api/zones/match", { address: address.text })
        .then((response) => settle(response.zone ? "inside" : "outside"))
        .catch(() => settle("error"));
    }
  }, [plan, dispatch, enabled, sdk]);
}
