"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type CSSProperties } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { FilterBar, FilterSelect } from "@/app/components/admin/FilterSelect";
import { pieceNumbers, SetArt } from "@/app/components/booking/SetArt";
import { defineText, useText, type TextFn } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Dashboard → Catalogue → Room sets: the ready-made furniture sets the planner
 * offers under "Custom item" ("Schlafzimmer für 2 Personen" — a double bed,
 * two bedside tables, a wardrobe …). The office names them in four
 * languages, chooses the room, and sets the pieces and how many of each; a
 * customer who picks one gets every piece in the room at once.
 *
 * Saved straight away, like the catalogue items they are made of.
 */

const TEXT = defineText({
  sub: {
    de: "Fertige Sets für einen Raum. Im Planer stehen sie unter „Eigener Eintrag“: ein Klick, und alle Stücke sind im Raum.",
    en: "Ready-made sets for a room. The planner offers them under “Custom item”: one click puts every piece in the room.",
    ar: "مجموعات جاهزة لكل غرفة. تظهر في أداة الحجز تحت «غرض مخصص»: بنقرة واحدة تُضاف كل القطع إلى الغرفة.",
    tr: "Bir oda için hazır setler. Planlayıcıda „Özel eşya“ altında: tek tıkla tüm parçalar odaya eklenir.",
  },
  room: { de: "Raum", en: "Room", ar: "الغرفة", tr: "Oda" },
  allRooms: { de: "Alle Räume", en: "All rooms", ar: "كل الغرف", tr: "Tüm odalar" },
  name: { de: "Name (Deutsch)", en: "Name (German)", ar: "الاسم (ألماني)", tr: "Ad (Almanca)" },
  piece: { de: "Erstes Stück", en: "First piece", ar: "أول قطعة", tr: "İlk parça" },
  pickPiece: { de: "Stück wählen …", en: "Choose a piece …", ar: "اختر قطعة…", tr: "Parça seçin …" },
  addPiece: { de: "Stück hinzufügen …", en: "Add a piece …", ar: "أضف قطعة…", tr: "Parça ekle …" },
  create: { de: "Set anlegen", en: "Create set", ar: "إنشاء مجموعة", tr: "Set oluştur" },
  needName: { de: "Geben Sie einen Namen ein und wählen Sie ein erstes Stück.", en: "Enter a name and choose a first piece.", ar: "اكتب اسماً واختر أول قطعة.", tr: "Bir ad girin ve ilk parçayı seçin." },
  en: { de: "Englisch", en: "English", ar: "إنجليزي", tr: "İngilizce" },
  ar: { de: "Arabisch", en: "Arabic", ar: "عربي", tr: "Arapça" },
  tr: { de: "Türkisch", en: "Turkish", ar: "تركي", tr: "Türkçe" },
  active: { de: "Im Planer zeigen", en: "Show in the planner", ar: "اعرضها في أداة الحجز", tr: "Planlayıcıda göster" },
  order: { de: "Reihenfolge", en: "Order", ar: "الترتيب", tr: "Sıra" },
  count: { de: "Anzahl", en: "Count", ar: "العدد", tr: "Adet" },
  removePiece: { de: "Stück entfernen", en: "Remove piece", ar: "أزل القطعة", tr: "Parçayı kaldır" },
  lastPiece: { de: "Ein Set braucht mindestens ein Stück.", en: "A set needs at least one piece.", ar: "يجب أن تحتوي المجموعة على قطعة واحدة على الأقل.", tr: "Bir sette en az bir parça olmalı." },
  remove: { de: "Set löschen", en: "Delete set", ar: "حذف المجموعة", tr: "Seti sil" },
  confirmRemove: { de: "Set „{name}“ löschen?", en: "Delete the set “{name}”?", ar: "هل تريد حذف مجموعة «{name}»؟", tr: "“{name}” seti silinsin mi?" },
  saved: { de: "Gespeichert.", en: "Saved.", ar: "تم الحفظ.", tr: "Kaydedildi." },
  removed: { de: "Set gelöscht.", en: "Set deleted.", ar: "حُذفت المجموعة.", tr: "Set silindi." },
  failed: { de: "Nicht gespeichert.", en: "Not saved.", ar: "لم يُحفظ.", tr: "Kaydedilmedi." },
  empty: { de: "Für diesen Raum gibt es noch keine Sets.", en: "No sets for this room yet.", ar: "لا توجد مجموعات لهذه الغرفة بعد.", tr: "Bu oda için henüz set yok." },
  pieces: { de: "{n} Stücke", en: "{n} pieces", ar: "{n, plural, zero {0 قطع} one {قطعة واحدة} two {قطعتان} few {# قطع} many {# قطعة} other {# قطعة}}", tr: "{n} parça" },
  hidden: { de: "Ausgeblendet", en: "Hidden", ar: "مخفية", tr: "Gizli" },
  sets: { de: "{n} Sets", en: "{n} sets", ar: "{n, plural, zero {0 مجموعات} one {مجموعة واحدة} two {مجموعتان} few {# مجموعات} many {# مجموعة} other {# مجموعة}}", tr: "{n} set" },
});

const ROOMS = ["living", "bedroom", "kids", "guest", "office", "kitchen", "dining", "bathroom", "wc", "hallway", "dressing", "storage", "utility", "cellar", "attic", "hobby", "balcony", "garden", "garage", "other"] as const;

export interface FurnitureItem {
  id: string;
  name: string;
  category: string;
  rooms?: string[];
  nameI18n?: Partial<Record<"en" | "ar" | "tr", string>>;
  isActive: boolean;
}

interface RoomSet {
  id: string;
  room: string;
  name: string;
  nameI18n: Partial<Record<"en" | "ar" | "tr", string>>;
  items: { catalogId: string; count: number }[];
  isActive: boolean;
  sortOrder: number;
}

export function RoomSets({ furniture }: { furniture: FurnitureItem[] }) {
  const { sdk, user, loading } = useApi();
  const { t } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [roomFilter, setRoomFilter] = useState<string>("all");
  const [form, setForm] = useState({ room: "bedroom", name: "", piece: "" });
  const [error, setError] = useState("");

  const list = useQuery({
    queryKey: ["admin", "catalog-sets", user?.id ?? null],
    queryFn: () => sdk.http.get<{ sets: RoomSet[] }>("/api/catalog/sets?includeInactive=true"),
    enabled: !loading && Boolean(user),
    staleTime: 10_000,
  });
  const sets = useMemo(() => list.data?.sets ?? [], [list.data]);
  const byId = useMemo(() => new Map(furniture.map((item) => [item.id, item])), [furniture]);
  const roomName = (room: string) => t(`plan.room.${room}` as never);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "catalog-sets"] });
    void queryClient.invalidateQueries({ queryKey: ["catalog", "sets"] });
  };
  const failed = (caught: unknown) => toast(caught instanceof ApiError && caught.message ? caught.message : tx("failed"));

  const create = useMutation({
    mutationFn: (body: Partial<RoomSet>) => sdk.http.post<RoomSet>("/api/catalog/sets", body),
    onSuccess: () => {
      setForm((current) => ({ ...current, name: "", piece: "" }));
      setError("");
      toast(tx("saved"));
      refresh();
    },
    onError: failed,
  });
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<RoomSet> }) => sdk.http.patch<RoomSet>(`/api/catalog/sets/${id}`, body),
    onSuccess: refresh,
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => sdk.http.delete(`/api/catalog/sets/${id}`),
    onSuccess: () => {
      toast(tx("removed"));
      refresh();
    },
    onError: failed,
  });

  /** The pieces offered for a room: the room's own furniture first, then everything else. */
  const piecesFor = (room: string) =>
    [...furniture.filter((item) => item.isActive)].sort((a, b) => {
      const rank = (item: FurnitureItem) => (item.rooms?.includes(room) ? 0 : 1);
      return rank(a) - rank(b) || a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
    });

  const shown = sets.filter((set) => roomFilter === "all" || set.room === roomFilter);
  const rooms = roomFilter === "all" ? ROOMS.filter((room) => shown.some((set) => set.room === room)) : [roomFilter];

  const add = () => {
    if (!form.name.trim() || !form.piece) return setError(tx("needName"));
    setError("");
    const next = sets.filter((set) => set.room === form.room).reduce((top, set) => Math.max(top, set.sortOrder + 1), 0);
    create.mutate({ room: form.room, name: form.name.trim(), items: [{ catalogId: form.piece, count: 1 }], sortOrder: next });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <p style={{ color: "#686c65", fontSize: 13, margin: 0 }}>{tx("sub")}</p>

      <FilterBar>
        <FilterSelect
          label={tx("room")}
          value={roomFilter}
          onChange={setRoomFilter}
          options={[{ value: "all", label: tx("allRooms"), count: sets.length }, ...ROOMS.map((room) => ({ value: room, label: roomName(room), count: sets.filter((set) => set.room === room).length }))]}
        />
        <span style={{ marginInlineStart: "auto", fontSize: 12.5, color: "#686c65" }}>{tx("sets", { n: shown.length })}</span>
      </FilterBar>

      <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <label style={{ ...label, flex: "0 1 180px" }}>
            {tx("room")}
            <select value={form.room} onChange={(event) => setForm({ ...form, room: event.target.value, piece: "" })} style={input}>
              {ROOMS.map((room) => (
                <option key={room} value={room}>
                  {roomName(room)}
                </option>
              ))}
            </select>
          </label>
          <label style={{ ...label, flex: "1 1 220px" }}>
            {tx("name")}
            <input value={form.name} maxLength={120} placeholder="Schlafzimmer für 2 Personen" onChange={(event) => setForm({ ...form, name: event.target.value })} style={input} />
          </label>
          <label style={{ ...label, flex: "1 1 220px" }}>
            {tx("piece")}
            <select value={form.piece} onChange={(event) => setForm({ ...form, piece: event.target.value })} style={input}>
              <option value="">{tx("pickPiece")}</option>
              {piecesFor(form.room).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={add} disabled={create.isPending} style={primary}>
            {tx("create")}
          </button>
        </div>
        {error ? <p style={{ color: "#b7122b", fontSize: 12.5, margin: 0 }}>{error}</p> : null}
      </div>

      {rooms.length === 0 ? <p style={{ color: "#686c65", fontSize: 13 }}>{tx("empty")}</p> : null}
      {rooms.map((room) => (
        <section key={room} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 style={{ fontSize: 15, fontWeight: 650, margin: 0 }}>{roomName(room)}</h2>
          {shown.filter((set) => set.room === room).length === 0 ? <p style={{ color: "#686c65", fontSize: 13, margin: 0 }}>{tx("empty")}</p> : null}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 14 }}>
            {shown
              .filter((set) => set.room === room)
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map((set) => (
                <SetCard
                  key={set.id}
                  set={set}
                  byId={byId}
                  pieces={piecesFor(set.room)}
                  tx={tx}
                  onPatch={(body) => patch.mutate({ id: set.id, body })}
                  onRemove={() => {
                    if (window.confirm(tx("confirmRemove", { name: set.name }))) remove.mutate(set.id);
                  }}
                  onLastPiece={() => toast(tx("lastPiece"))}
                />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function SetCard({
  set,
  byId,
  pieces,
  tx,
  onPatch,
  onRemove,
  onLastPiece,
}: {
  set: RoomSet;
  byId: Map<string, FurnitureItem>;
  pieces: FurnitureItem[];
  tx: TextFn<typeof TEXT>;
  onPatch: (body: Partial<RoomSet>) => void;
  onRemove: () => void;
  onLastPiece: () => void;
}) {
  const total = set.items.reduce((sum, piece) => sum + piece.count, 0);
  const drawn = set.items.flatMap((piece) => {
    const item = byId.get(piece.catalogId);
    return item ? [{ name: item.name, count: piece.count }] : [];
  });
  const numbers = pieceNumbers(drawn);
  const numberOf = new Map(set.items.filter((piece) => byId.has(piece.catalogId)).map((piece, index) => [piece.catalogId, numbers[index] ?? null]));
  const setItems = (items: RoomSet["items"]) => {
    if (items.length === 0) return onLastPiece();
    onPatch({ items });
  };

  return (
    <article style={{ ...card, overflow: "hidden", display: "flex", flexDirection: "column", opacity: set.isActive ? 1 : 0.6 }}>
      <SetArt room={set.room} pieces={drawn} className="block w-full" />
      <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            key={`${set.id}-${set.name}`}
            defaultValue={set.name}
            maxLength={120}
            aria-label={tx("name")}
            onBlur={(event) => {
              const name = event.target.value.trim();
              if (name && name !== set.name) onPatch({ name });
            }}
            style={{ ...input, height: 36, fontWeight: 650, flex: 1 }}
          />
          <span style={{ fontSize: 12, color: "#686c65", whiteSpace: "nowrap" }}>{tx("pieces", { n: total })}</span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
          {(["en", "ar", "tr"] as const).map((lang) => (
            <label key={lang} style={label}>
              {tx(lang)}
              <input
                key={`${set.id}-${lang}-${set.nameI18n[lang] ?? ""}`}
                dir={lang === "ar" ? "rtl" : "ltr"}
                defaultValue={set.nameI18n[lang] ?? ""}
                maxLength={120}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  if (value !== (set.nameI18n[lang] ?? "")) onPatch({ nameI18n: { ...set.nameI18n, [lang]: value } });
                }}
                style={{ ...input, height: 34 }}
              />
            </label>
          ))}
        </div>

        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {set.items.map((piece) => {
            const item = byId.get(piece.catalogId);
            return (
              <li key={piece.catalogId} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", borderBottom: "1px solid #eceee9" }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                    fontSize: 10,
                    fontWeight: 700,
                    background: numberOf.get(piece.catalogId) ? "#d71635" : "transparent",
                    color: numberOf.get(piece.catalogId) ? "#ffffff" : "#686c65",
                    border: numberOf.get(piece.catalogId) ? 0 : "1px solid #cfd3cb",
                  }}
                >
                  {numberOf.get(piece.catalogId) ?? "·"}
                </span>
                <span style={{ flex: 1, fontSize: 13, color: item?.isActive === false ? "#686c65" : "#252b28" }}>{item?.name ?? "—"}</span>
                <input
                  key={`${piece.catalogId}-${piece.count}`}
                  type="number"
                  min={1}
                  max={99}
                  defaultValue={piece.count}
                  aria-label={`${tx("count")}: ${item?.name ?? ""}`}
                  onBlur={(event) => {
                    const count = Math.max(1, Math.min(99, Math.round(Number(event.target.value) || 1)));
                    if (count !== piece.count) setItems(set.items.map((entry) => (entry.catalogId === piece.catalogId ? { ...entry, count } : entry)));
                  }}
                  style={{ ...input, width: 64, height: 32, textAlign: "center" }}
                />
                <button
                  type="button"
                  aria-label={`${tx("removePiece")}: ${item?.name ?? ""}`}
                  onClick={() => setItems(set.items.filter((entry) => entry.catalogId !== piece.catalogId))}
                  style={{ ...ghost, width: 30, padding: 0 }}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
        <select
          value=""
          aria-label={tx("addPiece")}
          onChange={(event) => {
            const id = event.target.value;
            if (!id) return;
            const existing = set.items.find((entry) => entry.catalogId === id);
            setItems(existing ? set.items.map((entry) => (entry.catalogId === id ? { ...entry, count: Math.min(99, entry.count + 1) } : entry)) : [...set.items, { catalogId: id, count: 1 }]);
          }}
          style={{ ...input, height: 36 }}
        >
          <option value="">{tx("addPiece")}</option>
          {pieces.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#252b28", cursor: "pointer" }}>
            <input type="checkbox" checked={set.isActive} onChange={(event) => onPatch({ isActive: event.target.checked })} />
            {tx("active")}
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#686c65" }}>
            {tx("order")}
            <input
              key={`${set.id}-order-${set.sortOrder}`}
              type="number"
              min={0}
              max={999}
              defaultValue={set.sortOrder}
              onBlur={(event) => {
                const sortOrder = Math.max(0, Math.min(999, Math.round(Number(event.target.value) || 0)));
                if (sortOrder !== set.sortOrder) onPatch({ sortOrder });
              }}
              style={{ ...input, width: 64, height: 30, textAlign: "center" }}
            />
          </label>
          <button type="button" onClick={onRemove} style={{ ...ghost, marginInlineStart: "auto", color: "#b7122b" }}>
            {tx("remove")}
          </button>
        </div>
      </div>
    </article>
  );
}

const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
const label: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65", minWidth: 0 };
const input: CSSProperties = { width: "100%", height: 41, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
const primary: CSSProperties = { minHeight: 41, padding: "0 18px", border: 0, borderRadius: 6, background: "#d71635", color: "#ffffff", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" };
const ghost: CSSProperties = { minHeight: 30, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 5, background: "#ffffff", color: "#686c65", fontSize: 12, whiteSpace: "nowrap" };
