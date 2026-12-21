import type { MonSdk } from "@mon/client";

/** Quotes and settings share this cache. Store the list itself for both consumers. */
export function fleetQuery<T>(http: Pick<MonSdk["http"], "get">, kind: "teams" | "vehicles") {
  return {
    queryKey: ["admin", "fleet", kind],
    queryFn: async () => {
      const data = await http.get<Record<string, T[]>>(`/api/fleet/${kind}`);
      return data[kind] ?? [];
    },
  };
}
