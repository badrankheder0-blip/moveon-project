import type { AdminPage } from "@mon/core";

import type { StaffRoutePath } from "./staff-routes";

/**
 * Where each page an owner can tick for a "Selected pages" member lives.
 *
 * The API answers capability questions, and some pages share one (Invoices
 * and Statistics both read payments), so the capability check alone let a
 * member given only Invoices open Statistics and land on it. The edge uses
 * this table to keep such a member on the pages they were given. Kept apart
 * from lib/admin/nav.ts because that module pulls in React and the edge
 * cannot.
 */
export const PAGE_PATHS: Record<AdminPage, StaffRoutePath> = {
  orders: "/admin/auftraege",
  quotes: "/admin/angebote",
  inbox: "/admin/posteingang",
  calendar: "/admin/kalender",
  map: "/admin/karte",
  staff: "/admin/mitarbeiter",
  customers: "/admin/kunden",
  invoices: "/admin/rechnungen",
  reports: "/admin/berichte",
  claims: "/admin/schaeden",
  reviews: "/admin/bewertungen",
  messages: "/admin/kundennachrichten",
  notify: "/admin/benachrichtigungen",
  services: "/admin/leistungen",
  pricing: "/admin/preise",
  zones: "/admin/gebiete",
  discounts: "/admin/rabatte",
  pages: "/admin/inhalte",
  home: "/admin/inhalte/startseite",
  site: "/admin/buchungsseite",
  faq: "/admin/faq",
  jobs: "/admin/stellen",
  content: "/admin/bilder",
  settings: "/admin/einstellungen",
};

/** The page a section's own address belongs to (its list, not its detail pages). */
export function pageAt(route: string): AdminPage | null {
  for (const [page, path] of Object.entries(PAGE_PATHS) as [AdminPage, StaffRoutePath][]) {
    if (route === path) return page;
  }
  return null;
}
