import { textAny, type CatalogService } from "@/lib/booking/catalog";
import type { Locale } from "@/lib/i18n/config";

export const SERVICE_PHOTO = "/images/mon/photos/audience-home.webp";

export interface SiteService {
  key: string;
  name: string;
  tagline: string;
  description: string;
  img: string;
  href: string;
}

export const customServicePath = (key: string): string => `/leistungen/${key}`;

export function siteService(service: CatalogService, locale: Locale): SiteService {
  return {
    key: service.key,
    name: textAny(service.name, locale),
    tagline: textAny(service.tagline, locale),
    description: textAny(service.description, locale),
    img: service.image || SERVICE_PHOTO,
    href: customServicePath(service.key),
  };
}

export function siteServices(services: CatalogService[], locale: Locale): SiteService[] {
  return services
    .filter((service) => !service.isBuiltin)
    .map((service) => siteService(service, locale))
    .filter((service) => service.name);
}
