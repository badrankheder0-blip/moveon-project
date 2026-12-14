"use client";

import { useEffect, useRef, useState } from "react";

import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";

/**
 * Towns for a zone made of several of them: a search inside one country (and,
 * in Germany, one state) that suggests towns with an official boundary, and
 * the chosen ones as chips that can be taken off again.
 */
export interface ZonePlace {
  ref: string;
  name: string;
  area?: string;
}

interface CityResult extends ZonePlace {
  stateCode: string;
  countryCode: string;
}

const TEXT = defineText({
  search: { de: "Stadt suchen …", en: "Search a town…", ar: "ابحث عن مدينة…", tr: "Şehir arayın…" },
  searching: { de: "Suche …", en: "Searching…", ar: "جارٍ البحث…", tr: "Aranıyor…" },
  none: { de: "Keine Stadt gefunden.", en: "No town found.", ar: "لم يُعثر على مدينة.", tr: "Şehir bulunamadı." },
  failed: { de: "Die Stadtsuche antwortet gerade nicht.", en: "The town search is not answering right now.", ar: "البحث عن المدن لا يستجيب الآن.", tr: "Şehir araması şu anda yanıt vermiyor." },
  remove: { de: "{name} entfernen", en: "Remove {name}", ar: "إزالة {name}", tr: "{name} kaldır" },
  added: { de: "gewählt", en: "chosen", ar: "مختارة", tr: "seçildi" },
});

export function TownPicker({
  country,
  state,
  chosen,
  colour,
  onAdd,
  onRemove,
  disabled = false,
}: {
  country: string;
  state: string;
  chosen: ZonePlace[];
  /** The zone's colour: every town of it shows in it. */
  colour: string;
  onAdd: (place: ZonePlace) => void;
  onRemove: (ref: string) => void;
  disabled?: boolean;
}) {
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CityResult[]>([]);
  const [status, setStatus] = useState<"idle" | "busy" | "none" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const sequence = useRef(0);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    const mine = ++sequence.current;
    setStatus("busy");
    // One request per pause in typing: the boundary service asks for that.
    const timer = setTimeout(() => {
      sdk.http
        .get<{ results: CityResult[] }>("/api/zones/cities", { q: text, country, ...(country === "DE" && state ? { state } : {}) })
        .then(({ results: found }) => {
          if (mine !== sequence.current) return;
          setResults(found);
          setStatus(found.length ? "idle" : "none");
        })
        .catch(() => {
          if (mine === sequence.current) setStatus("failed");
        });
    }, 450);
    return () => clearTimeout(timer);
  }, [query, country, state, sdk]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const taken = new Set(chosen.map((place) => place.ref));

  return (
    <div ref={host} style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      {chosen.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {chosen.map((place) => (
            <span key={place.ref} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 6px 4px 9px", borderRadius: 999, background: `${colour}1f`, border: `1px solid ${colour}55`, fontSize: 12, fontWeight: 600, color: "#1d2220" }}>
              <i style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: colour }} />
              <bdi>{place.name}</bdi>
              <button
                type="button"
                disabled={disabled}
                aria-label={tx("remove", { name: place.name })}
                onClick={() => onRemove(place.ref)}
                style={{ display: "grid", placeItems: "center", width: 18, height: 18, border: 0, borderRadius: "50%", background: "transparent", color: "#4a514d", padding: 0, cursor: "pointer" }}
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div style={{ position: "relative" }}>
        <input
          value={query}
          disabled={disabled}
          placeholder={tx("search")}
          aria-label={tx("search")}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          style={{ width: "100%", minWidth: 0, height: 34, padding: "0 10px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", fontSize: 13 }}
        />
        {open && query.trim().length >= 2 ? (
          <ul role="listbox" style={{ position: "absolute", insetInline: 0, top: "calc(100% + 4px)", zIndex: 1100, maxHeight: 240, overflowY: "auto", margin: 0, padding: 4, listStyle: "none", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8, boxShadow: "0 14px 34px #1d222024" }}>
            {status === "busy" ? <li style={{ padding: 9, fontSize: 12, color: "#92958e" }}>{tx("searching")}</li> : null}
            {status === "none" ? <li style={{ padding: 9, fontSize: 12, color: "#92958e" }}>{tx("none")}</li> : null}
            {status === "failed" ? <li style={{ padding: 9, fontSize: 12, color: "#b7122b" }}>{tx("failed")}</li> : null}
            {status === "idle"
              ? results.map((result) => {
                  const already = taken.has(result.ref);
                  return (
                    <li
                      key={result.ref}
                      role="option"
                      aria-selected={already}
                      aria-disabled={already}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        if (already) return;
                        onAdd({ ref: result.ref, name: result.name, ...(result.area ? { area: result.area } : {}) });
                        setQuery("");
                        setOpen(false);
                      }}
                      style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "8px 9px", borderRadius: 5, fontSize: 12.5, cursor: already ? "default" : "pointer", color: already ? "#92958e" : "#252b28" }}
                      className="a-town-option"
                    >
                      <span>
                        <bdi style={{ fontWeight: 600 }}>{result.name}</bdi>
                        {result.area ? <small style={{ color: "#92958e" }}> · <bdi>{result.area}</bdi></small> : null}
                      </span>
                      {already ? <small>{tx("added")}</small> : null}
                    </li>
                  );
                })
              : null}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
