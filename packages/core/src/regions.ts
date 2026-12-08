export interface GermanState {
  code: string;
  de: string;
  en: string;
  ar: string;
  tr: string;
}

export const GERMAN_STATES: readonly GermanState[] = [
  { code: "DE-BW", de: "Baden-Württemberg", en: "Baden-Württemberg", ar: "بادن فورتمبيرغ", tr: "Baden-Württemberg" },
  { code: "DE-BY", de: "Bayern", en: "Bavaria", ar: "بافاريا", tr: "Bavyera" },
  { code: "DE-BE", de: "Berlin", en: "Berlin", ar: "برلين", tr: "Berlin" },
  { code: "DE-BB", de: "Brandenburg", en: "Brandenburg", ar: "براندنبورغ", tr: "Brandenburg" },
  { code: "DE-HB", de: "Bremen", en: "Bremen", ar: "بريمن", tr: "Bremen" },
  { code: "DE-HH", de: "Hamburg", en: "Hamburg", ar: "هامبورغ", tr: "Hamburg" },
  { code: "DE-HE", de: "Hessen", en: "Hesse", ar: "هسن", tr: "Hessen" },
  { code: "DE-MV", de: "Mecklenburg-Vorpommern", en: "Mecklenburg-Western Pomerania", ar: "مكلنبورغ فوربومرن", tr: "Mecklenburg-Batı Pomeranya" },
  { code: "DE-NI", de: "Niedersachsen", en: "Lower Saxony", ar: "ساكسونيا السفلى", tr: "Aşağı Saksonya" },
  { code: "DE-NW", de: "Nordrhein-Westfalen", en: "North Rhine-Westphalia", ar: "شمال الراين وستفاليا", tr: "Kuzey Ren-Vestfalya" },
  { code: "DE-RP", de: "Rheinland-Pfalz", en: "Rhineland-Palatinate", ar: "راينلاند بفالتس", tr: "Rheinland-Pfalz" },
  { code: "DE-SL", de: "Saarland", en: "Saarland", ar: "زارلاند", tr: "Saarland" },
  { code: "DE-SN", de: "Sachsen", en: "Saxony", ar: "ساكسونيا", tr: "Saksonya" },
  { code: "DE-ST", de: "Sachsen-Anhalt", en: "Saxony-Anhalt", ar: "ساكسونيا أنهالت", tr: "Saksonya-Anhalt" },
  { code: "DE-SH", de: "Schleswig-Holstein", en: "Schleswig-Holstein", ar: "شليسفيغ هولشتاين", tr: "Schleswig-Holstein" },
  { code: "DE-TH", de: "Thüringen", en: "Thuringia", ar: "تورينغن", tr: "Türingiya" },
];

export const SERVICE_COUNTRY_CODES = [
  "DE", "AT", "CH", "NL", "BE", "LU", "FR", "DK", "PL", "CZ", "IT", "ES", "PT", "GB", "IE", "SE", "NO", "FI",
  "IS", "HU", "SK", "SI", "HR", "RO", "BG", "GR", "LT", "LV", "EE", "LI", "MC", "MT", "CY", "RS", "BA", "ME",
  "MK", "AL", "TR", "UA", "MD",
] as const;

export type ServiceCountryCode = (typeof SERVICE_COUNTRY_CODES)[number];

export const isGermanStateCode = (code: string) => GERMAN_STATES.some((state) => state.code === code);
export const isServiceCountryCode = (code: string): code is ServiceCountryCode => (SERVICE_COUNTRY_CODES as readonly string[]).includes(code);

export function germanStateName(code: string, locale: "de" | "en" | "ar" | "tr"): string {
  return GERMAN_STATES.find((state) => state.code === code)?.[locale] ?? code;
}
