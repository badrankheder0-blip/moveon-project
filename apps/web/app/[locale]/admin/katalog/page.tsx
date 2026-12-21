"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { ComboSelect } from "@/app/components/admin/ComboSelect";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { RoomSets } from "@/app/components/admin/RoomSets";
import { FilterBar, FilterSelect, SearchField } from "@/app/components/admin/FilterSelect";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The item catalogue: the furniture a move is measured in and the rooms a
 * clean is priced by.
 *
 * These are the rows the booking planner shows on its "Umfang" step, and the
 * volume and prices here are what the quote is built from — so an item that is
 * missing is a move the calculator cannot price, and the office had no way to
 * add one without a deploy. `/api/catalog` could already create, change and
 * retire items; this is the screen for it.
 *
 * Unlike prices, zones or discounts, a catalogue item is not drafted: the API
 * writes it straight away (and audits it). Retiring an item deactivates it
 * rather than deleting it, because historical quotes and orders name it by id
 * and an old invoice has to stay reproducible.
 */

const TEXT = defineText({
  tabItems: { de: "Gegenstände", en: "Items", ar: "الأغراض", tr: "Eşyalar" },
  tabSets: { de: "Raum-Sets", en: "Room sets", ar: "مجموعات الغرف", tr: "Oda setleri" },
  title: { de: "Katalog", en: "Catalogue", ar: "الكتالوج", tr: "Katalog" },
  sub: {
    de: "Die Gegenstände, aus denen der Planer den Umfang und den Preis berechnet.",
    en: "The items the planner measures scope and price from.",
    ar: "الأغراض التي تحسب منها أداة التخطيط حجم العمل والسعر.",
    tr: "Planlayıcının kapsamı ve fiyatı hesapladığı kalemler.",
  },
  furniture: { de: "Möbel", en: "Furniture", ar: "أثاث", tr: "Mobilya" },
  cleaning: { de: "Reinigung", en: "Cleaning", ar: "تنظيف", tr: "Temizlik" },
  special: { de: "Besondere Gegenstände", en: "Special items", ar: "أغراض خاصة", tr: "Özel eşyalar" },
  specialSub: {
    de: "Zusätzliches Handling pro Stück — Klavier, Tresor und was Sie sonst anbieten.",
    en: "Extra handling per piece — piano, safe, and whatever else you offer.",
    ar: "عناية إضافية لكل قطعة — البيانو والخزنة وأي شيء آخر تقدّمه.",
    tr: "Parça başına ek taşıma — piyano, kasa ve eklediğiniz diğerleri.",
  },
  code: { de: "Code", en: "Code", ar: "الرمز", tr: "Kod" },
  codeHint: {
    de: "Kleinbuchstaben, Ziffern oder Bindestriche. Wird im Angebot gespeichert und lässt sich später nicht ändern.",
    en: "Lower-case letters, digits or hyphens. Stored in the quote, and fixed afterwards.",
    ar: "أحرف لاتينية صغيرة أو أرقام أو شرطات. يُحفظ في عرض السعر ولا يمكن تغييره لاحقاً.",
    tr: "Küçük harf, rakam veya tire. Teklifte saklanır ve sonradan değişmez.",
  },
  needCode: { de: "Geben Sie einen Code ein (z. B. billard).", en: "Enter a code (e.g. billard).", ar: "أدخل رمزاً (مثلاً billard).", tr: "Bir kod girin (ör. billard)." },
  badCode: { de: "Nur Kleinbuchstaben, Ziffern und Bindestriche.", en: "Lower-case letters, digits and hyphens only.", ar: "أحرف صغيرة وأرقام وشرطات فقط.", tr: "Yalnızca küçük harf, rakam ve tire." },
  codeExists: { de: "Diesen Code gibt es schon.", en: "That code already exists.", ar: "هذا الرمز موجود مسبقاً.", tr: "Bu kod zaten var." },
  search: { de: "Suchen", en: "Search", ar: "بحث", tr: "Ara" },
  searchPh: { de: "Name oder Kategorie…", en: "Name or category…", ar: "الاسم أو الفئة…", tr: "Ad veya kategori…" },
  name: { de: "Name", en: "Name", ar: "الاسم", tr: "Ad" },
  category: { de: "Kategorie", en: "Category", ar: "الفئة", tr: "Kategori" },
  pickCategory: { de: "Kategorie wählen", en: "Choose a category", ar: "اختر فئة", tr: "Kategori seçin" },
  price: { de: "Transport €", en: "Transport €", ar: "النقل €", tr: "Taşıma €" },
  disposal: { de: "Entsorgung €", en: "Disposal €", ar: "التخلص €", tr: "İmha €" },
  assembly: { de: "Aufbau €", en: "Assembly €", ar: "التركيب €", tr: "Kurulum €" },
  disassembly: { de: "Abbau €", en: "Dismantling €", ar: "الفك €", tr: "Söküm €" },
  names: { de: "Übersetzungen", en: "Translations", ar: "الترجمات", tr: "Çeviriler" },
  namesHint: {
    de: "So heißt das Teil im Planer auf Englisch, Arabisch und Türkisch. Leer: der deutsche Name.",
    en: "What the planner calls the item in English, Arabic and Turkish. Empty: the German name.",
    ar: "اسم الغرض في أداة التخطيط بالإنجليزية والعربية والتركية. إذا تُرك فارغاً يظهر الاسم الألماني.",
    tr: "Planlayıcıda parçanın İngilizce, Arapça ve Türkçe adı. Boşsa Almanca ad görünür.",
  },
  rooms: { de: "Räume im Planer", en: "Rooms in the planner", ar: "الغرف في أداة التخطيط", tr: "Planlayıcıdaki odalar" },
  roomsNone: { de: "nach Kategorie", en: "by category", ar: "حسب الفئة", tr: "kategoriye göre" },
  roomsCount: { de: "{n} Räume", en: "{n} rooms", ar: "{n, plural, zero {0 غرف} one {غرفة واحدة} two {غرفتان} few {# غرف} many {# غرفة} other {# غرفة}}", tr: "{n} oda" },
  roomsHint: {
    de: "In diesen Räumen bietet der Planer das Teil fertig zum Auswählen an. Ohne Auswahl erscheint es in den Räumen seiner Kategorie.",
    en: "The planner offers the item ready to pick in these rooms. With none chosen, it appears in the rooms of its category.",
    ar: "في هذه الغرف تعرض أداة التخطيط الغرض جاهزاً للاختيار. إذا لم تختر شيئاً يظهر في غرف فئته.",
    tr: "Planlayıcı bu odalarda parçayı seçime hazır sunar. Seçim yoksa kategorisinin odalarında görünür.",
  },
  volume: { de: "Volumen m³", en: "Volume m³", ar: "الحجم م³", tr: "Hacim m³" },
  active: { de: "Aktiv", en: "Active", ar: "فعّال", tr: "Etkin" },
  add: { de: "Gegenstand hinzufügen", en: "Add item", ar: "إضافة غرض", tr: "Kalem ekle" },
  retire: { de: "Stilllegen", en: "Retire", ar: "إيقاف", tr: "Kullanımdan kaldır" },
  fKind: { de: "Art", en: "Type", ar: "النوع", tr: "Tür" },
  fCategory: { de: "Kategorie", en: "Category", ar: "الفئة", tr: "Kategori" },
  fAllCategories: { de: "Alle Kategorien", en: "All categories", ar: "كل الفئات", tr: "Tüm kategoriler" },
  fState: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  fActive: { de: "Aktiv", en: "Active", ar: "مفعّلة", tr: "Aktif" },
  fRetired: { de: "Stillgelegt", en: "Retired", ar: "موقوفة", tr: "Kullanımdan kalkmış" },
  fAllStates: { de: "Alle", en: "All", ar: "الكل", tr: "Tümü" },
  manageCats: { de: "Kategorien verwalten", en: "Manage categories", ar: "إدارة الفئات", tr: "Kategorileri yönet" },
  manageCatsSub: {
    de: "Umbenennen gilt für alle Gegenstände der Kategorie. Beim Löschen ziehen die Gegenstände in eine andere Kategorie um oder werden stillgelegt.",
    en: "Renaming applies to every item in the category. Deleting moves its items to another category or retires them.",
    ar: "تغيير الاسم ينطبق على كل أغراض الفئة. عند الحذف تُنقل أغراضها إلى فئة أخرى أو تُوقف.",
    tr: "Yeniden adlandırma kategorideki tüm eşyalara uygulanır. Silmek eşyaları başka bir kategoriye taşır veya kullanımdan kaldırır.",
  },
  catItems: { de: "{a} aktiv · {r} stillgelegt", en: "{a} active · {r} retired", ar: "{a} مفعّلة · {r} موقوفة", tr: "{a} aktif · {r} kaldırılmış" },
  catRename: { de: "Name der Kategorie", en: "Category name", ar: "اسم الفئة", tr: "Kategori adı" },
  catDelete: { de: "Kategorie löschen", en: "Delete category", ar: "حذف الفئة", tr: "Kategoriyi sil" },
  catMoveTo: { de: "Die Gegenstände …", en: "Its items …", ar: "أغراض هذه الفئة…", tr: "Eşyaları …" },
  catRetireAll: { de: "stilllegen", en: "retire them", ar: "توقف كلها", tr: "kullanımdan kaldır" },
  catMoveInto: { de: "verschieben nach „{c}“", en: "move to “{c}”", ar: "تُنقل إلى «{c}»", tr: "“{c}” kategorisine taşı" },
  catConfirm: { de: "Löschen", en: "Delete", ar: "حذف", tr: "Sil" },
  catCancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  catMerge: {
    de: "„{c}“ gibt es schon. Alle Gegenstände dorthin verschieben?",
    en: "“{c}” already exists. Move every item there?",
    ar: "الفئة «{c}» موجودة. نقل كل الأغراض إليها؟",
    tr: "“{c}” zaten var. Tüm eşyalar oraya taşınsın mı?",
  },
  catDone: { de: "Kategorie gespeichert.", en: "Category saved.", ar: "تم حفظ الفئة.", tr: "Kategori kaydedildi." },
  catRemoved: { de: "Kategorie gelöscht.", en: "Category deleted.", ar: "تم حذف الفئة.", tr: "Kategori silindi." },
  needName: { de: "Geben Sie einen Namen und eine Kategorie ein.", en: "Enter a name and a category.", ar: "أدخل اسماً وفئة.", tr: "Bir ad ve kategori girin." },
  nameExists: { de: "Diesen Gegenstand gibt es schon in dieser Kategorie.", en: "That item already exists in this category.", ar: "هذا الغرض موجود مسبقاً في هذه الفئة.", tr: "Bu kalem bu kategoride zaten var." },
  badNumber: { de: "Geben Sie einen Betrag mit höchstens zwei Nachkommastellen ein.", en: "Enter an amount with at most two decimals.", ar: "أدخل مبلغاً بخانتين عشريتين كحد أقصى.", tr: "En fazla iki ondalık basamaklı bir tutar girin." },
  saveFailed: { de: "Nicht gespeichert.", en: "Not saved.", ar: "لم يُحفظ.", tr: "Kaydedilmedi." },
  saved: { de: "Gespeichert.", en: "Saved.", ar: "تم الحفظ.", tr: "Kaydedildi." },
  retired: { de: "Stillgelegt. Alte Aufträge behalten ihn.", en: "Retired. Old orders keep it.", ar: "تم الإيقاف، ويبقى محفوظاً في الطلبات القديمة.", tr: "Kullanımdan kaldırıldı. Eski siparişler korur." },
  empty: { de: "Keine Gegenstände.", en: "No items.", ar: "لا توجد أغراض.", tr: "Kalem yok." },
  count: { de: "{n} Gegenstände", en: "{n} items", ar: "عدد الأغراض: {n}", tr: "{n} kalem" },
});

type Kind = "furniture" | "cleaning" | "special";

interface Item {
  id: string;
  kind: Kind;
  category: string;
  name: string;
  price: string;
  disposalPrice: string;
  assemblyPrice: string;
  disassemblyPrice: string;
  volumeM3: string | null;
  rooms?: string[];
  nameI18n?: Partial<Record<"en" | "ar" | "tr", string>>;
  code: string | null;
  isActive: boolean;
  sortOrder: number;
}

/** Money and volume as the API wants them: a plain decimal, no thousands marks. */
const DECIMAL = /^\d{1,6}(\.\d{1,2})?$/;
const clean = (raw: string) => raw.trim().replace(",", ".");

/** The column each price field sits under, for its screen-reader name. */
const FIELD_TEXT = { price: "price", disposalPrice: "disposal", assemblyPrice: "assembly", disassemblyPrice: "disassembly" } as const;

export default function CatalogPage() {
  const { sdk, user, loading } = useApi();
  const tx = useText(TEXT);
  const toast = useToast();
  const queryClient = useQueryClient();

  const [view, setView] = useState<"items" | "sets">("items");
  const [kind, setKind] = useState<Kind>("furniture");
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"active" | "retired" | "all">("active");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [form, setForm] = useState({ name: "", category: "", price: "", volumeM3: "", code: "" });
  const [error, setError] = useState("");

  /**
   * Waits for the session before asking.
   *
   * `GET /api/catalog` answers anonymous callers too — with the public shape,
   * which leaves out `isActive` and every retired row. Asking before the token
   * is in hand therefore succeeds, so nothing retries, and the screen caches a
   * catalogue it cannot manage. The user id is part of the key so signing in
   * fetches again rather than reusing that answer.
   */
  const list = useQuery({
    queryKey: ["admin", "catalog", user?.id ?? null],
    queryFn: () => sdk.http.get<{ items: Item[] }>("/api/catalog?includeInactive=true"),
    enabled: !loading && Boolean(user),
    staleTime: 10_000,
  });

  const items = useMemo(() => list.data?.items ?? [], [list.data]);

  /** The categories already in use, so a new item joins one instead of inventing a near-duplicate. */
  const categories = useMemo(
    () => [...new Set(items.filter((item) => item.kind === kind).map((item) => item.category))].sort(),
    [items, kind],
  );

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items
      .filter((item) => item.kind === kind)
      .filter((item) => state === "all" || (state === "active" ? item.isActive : !item.isActive))
      .filter((item) => categoryFilter === "all" || item.category === categoryFilter)
      .filter((item) => !needle || item.name.toLowerCase().includes(needle) || item.category.toLowerCase().includes(needle))
      .sort((a, b) => a.category.localeCompare(b.category) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [items, kind, query, state, categoryFilter]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin", "catalog"] });

  const failed = (caught: unknown) => toast(caught instanceof ApiError && caught.message ? caught.message : tx("saveFailed"));

  const create = useMutation({
    mutationFn: (body: Partial<Item>) => sdk.http.post<Item>("/api/catalog", body),
    onSuccess: () => {
      setForm({ name: "", category: "", price: "", volumeM3: "", code: "" });
      setError("");
      toast(tx("saved"));
      void refresh();
    },
    onError: failed,
  });

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Item> }) => sdk.http.patch<Item>(`/api/catalog/${id}`, body),
    onSuccess: () => void refresh(),
    onError: failed,
  });

  const retire = useMutation({
    mutationFn: (id: string) => sdk.http.delete(`/api/catalog/${id}`),
    onSuccess: () => {
      toast(tx("retired"));
      void refresh();
    },
    onError: failed,
  });

  /** Writes one field, after checking the ones that must stay decimals. */
  function edit(item: Item, field: keyof Item, input: string | HTMLInputElement) {
    const raw = typeof input === "string" ? input : input.value;
    const previous = String(item[field] ?? "");
    if (field === "name" || field === "category") {
      const value = raw.trim();
      if (typeof input !== "string") input.value = value || previous;
      if (!value || value === previous) return;
      patch.mutate({ id: item.id, body: { [field]: value } });
      return;
    }
    const value = clean(raw);
    if (value === previous) return;
    if (!DECIMAL.test(value)) {
      if (typeof input !== "string") input.value = previous;
      toast(tx("badNumber"));
      return;
    }
    patch.mutate({ id: item.id, body: { [field]: value } });
  }

  const CODE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  const SPECIAL_CATEGORY = "Besondere Gegenstände";

  function add() {
    const name = form.name.trim();
    // A special item is filed in one place; the office names the item, not the
    // folder it sits in.
    const category = kind === "special" ? SPECIAL_CATEGORY : form.category.trim();
    if (!name || !category) return setError(tx("needName"));

    const code = form.code.trim().toLowerCase();
    if (kind === "special") {
      if (!code) return setError(tx("needCode"));
      if (!CODE.test(code)) return setError(tx("badCode"));
      if (items.some((item) => item.code === code)) return setError(tx("codeExists"));
    }

    const price = clean(form.price || "0");
    const volume = clean(form.volumeM3 || "");
    if (!DECIMAL.test(price)) return setError(tx("badNumber"));
    if (volume && !DECIMAL.test(volume)) return setError(tx("badNumber"));

    const duplicate = items.some(
      (item) => item.kind === kind && item.category.toLowerCase() === category.toLowerCase() && item.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) return setError(tx("nameExists"));

    setError("");
    create.mutate({
      kind,
      name,
      category,
      price,
      // A cleaning item is priced by the room, not carried: the move-only
      // amounts stay at zero unless the office fills them in on the row.
      ...(kind === "furniture" && volume ? { volumeM3: volume } : {}),
      ...(kind === "special" ? { code } : {}),
    });
  }

  const kinds: { value: Kind; label: string }[] = [
    { value: "furniture", label: tx("furniture") },
    { value: "cleaning", label: tx("cleaning") },
    { value: "special", label: tx("special") },
  ];

  return (
    <AdminShell view="catalog">
      <section data-screen-label="Catalogue" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("title")}</h1>
            {view === "items" ? <p style={{ color: "#686c65", fontSize: 13, marginTop: 6 }}>{kind === "special" ? tx("specialSub") : tx("sub")}</p> : null}
          </div>
          {view === "items" ? <ExportButton dataset="catalog" filters={{ kind }} title={tx("title")} fileName={`catalogue-${kind}`} /> : null}
        </div>

        <div role="tablist" aria-label={tx("title")} style={{ display: "flex", gap: 4, borderBottom: "1px solid #e3e5de" }}>
          {(["items", "sets"] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={view === entry}
              onClick={() => setView(entry)}
              style={{
                padding: "10px 14px",
                border: 0,
                borderBottom: view === entry ? "2px solid #d71635" : "2px solid transparent",
                marginBottom: -1,
                background: "transparent",
                color: view === entry ? "#252b28" : "#686c65",
                fontSize: 13.5,
                fontWeight: view === entry ? 650 : 500,
              }}
            >
              {entry === "items" ? tx("tabItems") : tx("tabSets")}
            </button>
          ))}
        </div>

        {view === "sets" ? <RoomSets furniture={items.filter((item) => item.kind === "furniture")} /> : (
        <>

        <FilterBar>
          <FilterSelect
            label={tx("fKind")}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setCategoryFilter("all");
            }}
            options={kinds.map((entry) => ({ value: entry.value, label: entry.label, count: items.filter((item) => item.kind === entry.value && item.isActive).length }))}
          />
          <FilterSelect
            label={tx("fCategory")}
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: "all", label: tx("fAllCategories") },
              ...categories.map((category) => ({ value: category, label: category, count: items.filter((item) => item.kind === kind && item.category === category).length })),
            ]}
          />
          <FilterSelect
            label={tx("fState")}
            value={state}
            onChange={setState}
            options={[
              { value: "active", label: tx("fActive"), count: items.filter((item) => item.kind === kind && item.isActive).length },
              { value: "retired", label: tx("fRetired"), count: items.filter((item) => item.kind === kind && !item.isActive).length },
              { value: "all", label: tx("fAllStates"), count: items.filter((item) => item.kind === kind).length },
            ]}
          />
          <SearchField value={query} onChange={setQuery} placeholder={tx("searchPh")} />
          <span style={{ marginInlineStart: "auto", fontSize: 12.5, color: "#686c65" }}>{tx("count", { n: shown.length })}</span>
        </FilterBar>

        {kind !== "special" ? (
          <CategoryManager
            kind={kind}
            items={items.filter((item) => item.kind === kind)}
            onRename={async (category, to) => {
              try {
                await sdk.http.post("/api/catalog/categories/rename", { kind, category, to });
                if (categoryFilter === category) setCategoryFilter(to);
                toast(tx("catDone"));
              } catch (caught) {
                failed(caught);
              } finally {
                void refresh();
              }
            }}
            onRemove={async (category, moveTo) => {
              try {
                await sdk.http.post("/api/catalog/categories/remove", { kind, category, moveTo });
                if (categoryFilter === category) setCategoryFilter("all");
                toast(tx("catRemoved"));
              } catch (caught) {
                failed(caught);
              } finally {
                void refresh();
              }
            }}
          />
        ) : null}

        <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <label style={{ ...label, flex: "1 1 200px" }}>
              {tx("name")}
              <input value={form.name} maxLength={80} onChange={(event) => setForm({ ...form, name: event.target.value })} style={input} />
            </label>
            {kind === "special" ? (
              <label style={{ ...label, flex: "1 1 160px" }}>
                {tx("code")}
                <input
                  dir="ltr"
                  value={form.code}
                  maxLength={40}
                  placeholder="billard"
                  title={tx("codeHint")}
                  onChange={(event) => setForm({ ...form, code: event.target.value.toLowerCase() })}
                  style={input}
                />
              </label>
            ) : (
              <label style={{ ...label, flex: "1 1 160px" }}>
                {tx("category")}
                <ComboSelect
                  value={form.category}
                  options={categories}
                  ariaLabel={tx("category")}
                  placeholder={tx("pickCategory")}
                  onChange={(category) => setForm({ ...form, category: category.slice(0, 60) })}
                  style={{ width: "100%" }}
                />
              </label>
            )}
            <label style={{ ...label, flex: "0 1 120px" }}>
              {tx("price")}
              <input dir="ltr" inputMode="decimal" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} style={input} />
            </label>
            {kind === "furniture" ? (
              <label style={{ ...label, flex: "0 1 120px" }}>
                {tx("volume")}
                <input
                  dir="ltr"
                  inputMode="decimal"
                  value={form.volumeM3}
                  onChange={(event) => setForm({ ...form, volumeM3: event.target.value })}
                  style={input}
                />
              </label>
            ) : null}
            <button type="button" onClick={add} disabled={create.isPending} style={primary}>
              {tx("add")}
            </button>
          </div>
          {error ? <p style={{ color: "#b7122b", fontSize: 12.5, margin: 0 }}>{error}</p> : null}
        </div>

        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr>
                {(kind === "special"
                  ? [tx("name"), tx("names"), tx("code"), tx("price"), tx("active"), ""]
                  : [tx("name"), tx("names"), tx("category"), ...(kind === "furniture" ? [tx("rooms")] : []), tx("price"), tx("disposal"), tx("assembly"), tx("disassembly"), ...(kind === "furniture" ? [tx("volume")] : []), tx("active"), ""]
                ).map(
                  (heading, index) => (
                    <th
                      key={index}
                      style={{
                        textAlign: index === 0 || index === 1 ? "start" : "end",
                        padding: "12px 14px",
                        borderBottom: "1px solid #e3e5de",
                        fontSize: 11,
                        fontWeight: 600,
                        letterSpacing: 0.4,
                        color: "#686c65",
                        textTransform: "uppercase",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {heading}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ padding: "22px 14px", color: "#686c65" }}>
                    {tx("empty")}
                  </td>
                </tr>
              ) : null}
              {shown.map((item) => (
                <tr key={item.id} style={{ opacity: item.isActive ? 1 : 0.55 }}>
                  <td style={cell}>
                    <input aria-label={`${tx("name")}: ${item.name}`} defaultValue={item.name} maxLength={80} onBlur={(event) => edit(item, "name", event.currentTarget)} style={{ ...rowInput, fontWeight: 600, minWidth: 150 }} />
                  </td>
                  <td style={cell}>
                    <NamesEditor
                      value={item.nameI18n ?? {}}
                      labels={{ title: tx("names"), hint: tx("namesHint") }}
                      onChange={(nameI18n) => patch.mutate({ id: item.id, body: { nameI18n } })}
                    />
                  </td>
                  {kind === "special" ? (
                    // Not editable: a quote already taken records this word, and
                    // changing it would orphan that line. Rename the item instead.
                    <td style={{ ...cell, color: "#686c65", fontFamily: "ui-monospace, monospace", fontSize: 12.5 }} dir="ltr">
                      {item.code}
                    </td>
                  ) : (
                    <td style={cell}>
                      <ComboSelect compact value={item.category} options={categories} ariaLabel={tx("category")} onChange={(category) => edit(item, "category", category.slice(0, 60))} style={{ minWidth: 130 }} />
                    </td>
                  )}
                  {kind === "furniture" ? (
                    <td style={cell}>
                      <RoomsPicker
                        value={item.rooms ?? []}
                        labels={{ title: tx("rooms"), none: tx("roomsNone"), count: (n) => tx("roomsCount", { n }), hint: tx("roomsHint") }}
                        onChange={(rooms) => patch.mutate({ id: item.id, body: { rooms } })}
                      />
                    </td>
                  ) : null}
                  {(kind === "special" ? (["price"] as const) : (["price", "disposalPrice", "assemblyPrice", "disassemblyPrice"] as const)).map((field) => (
                    <td key={field} style={{ ...cell, textAlign: "end" }}>
                      <input aria-label={`${tx(FIELD_TEXT[field])}: ${item.name}`} dir="ltr" inputMode="decimal" defaultValue={item[field]} onBlur={(event) => edit(item, field, event.currentTarget)} style={{ ...rowInput, width: 86, textAlign: "end" }} />
                    </td>
                  ))}
                  {kind === "furniture" ? (
                    <td style={{ ...cell, textAlign: "end" }}>
                      <input
                        dir="ltr"
                        inputMode="decimal"
                        aria-label={`${tx("volume")}: ${item.name}`}
                        defaultValue={item.volumeM3 ?? ""}
                        onBlur={(event) => edit(item, "volumeM3", event.currentTarget)}
                        style={{ ...rowInput, width: 76, textAlign: "end" }}
                      />
                    </td>
                  ) : null}
                  <td style={{ ...cell, textAlign: "end" }}>
                    <input
                      type="checkbox"
                      checked={item.isActive}
                      onChange={(event) => patch.mutate({ id: item.id, body: { isActive: event.target.checked } })}
                      aria-label={tx("active")}
                    />
                  </td>
                  <td style={{ ...cell, textAlign: "end" }}>
                    {item.isActive ? (
                      <button type="button" onClick={() => retire.mutate(item.id)} style={ghost}>
                        {tx("retire")}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
        )}
      </section>
    </AdminShell>
  );
}

const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
const label: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65", minWidth: 0 };
const input: CSSProperties = { width: "100%", height: 41, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
const rowInput: CSSProperties = { height: 32, padding: "0 8px", border: "1px solid transparent", borderRadius: 5, background: "transparent", fontSize: 13, color: "#252b28" };
const cell: CSSProperties = { padding: "6px 14px", borderBottom: "1px solid #eceee9", verticalAlign: "middle" };
const primary: CSSProperties = {
  minHeight: 41,
  padding: "0 18px",
  border: 0,
  borderRadius: 6,
  background: "#d71635",
  color: "#ffffff",
  fontSize: 13,
  fontWeight: 600,
  whiteSpace: "nowrap",
};
const ghost: CSSProperties = {
  minHeight: 30,
  padding: "0 10px",
  border: "1px solid #cfd3cb",
  borderRadius: 5,
  background: "#ffffff",
  color: "#686c65",
  fontSize: 12,
  whiteSpace: "nowrap",
};

const NAME_LANGS = [
  { key: "en", label: "English", dir: "ltr" },
  { key: "ar", label: "العربية", dir: "rtl" },
  { key: "tr", label: "Türkçe", dir: "ltr" },
] as const;

type Names = Partial<Record<"en" | "ar" | "tr", string>>;
const sameNames = (a: Names, b: Names) => NAME_LANGS.every(({ key }) => (a[key] ?? "").trim() === (b[key] ?? "").trim());

/** The item's name in English, Arabic and Turkish, saved when the box closes. */
function NamesEditor({
  value,
  labels,
  onChange,
}: {
  value: Partial<Record<"en" | "ar" | "tr", string>>;
  labels: { title: string; hint: string };
  onChange: (names: Partial<Record<"en" | "ar" | "tr", string>>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setDraft(value), [value]);
  const close = useCallback(() => {
    setOpen(false);
    if (!sameNames(draft, value)) onChange(Object.fromEntries(NAME_LANGS.map(({ key }) => [key, (draft[key] ?? "").trim()])));
  }, [draft, value, onChange]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) close();
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open, close]);

  const done = NAME_LANGS.filter(({ key }) => value[key]?.trim()).length;
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={labels.title}
        title={NAME_LANGS.map(({ key }) => `${key.toUpperCase()}: ${value[key] ?? "—"}`).join("\n")}
        onClick={() => (open ? close() : setOpen(true))}
        style={{ ...rowInput, display: "flex", alignItems: "center", gap: 6, border: "1px solid #e3e5de", background: "#ffffff", cursor: "pointer", whiteSpace: "nowrap" }}
      >
        {NAME_LANGS.map(({ key }) => (
          <span key={key} style={{ fontSize: 10.5, fontWeight: 700, color: value[key]?.trim() ? "#2f7a4f" : "#b9bcb4" }}>
            {key.toUpperCase()}
          </span>
        ))}
        <span aria-hidden style={{ fontSize: 10, color: "#686c65" }}>{done}/3 ▾</span>
      </button>
      {open ? (
        <div style={{ position: "absolute", zIndex: 30, insetInlineStart: 0, top: "calc(100% + 4px)", width: 280, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8, boxShadow: "0 12px 32px #202a2320", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 11.5, color: "#686c65", lineHeight: 1.4 }}>{labels.hint}</span>
          {NAME_LANGS.map(({ key, label: name, dir }) => (
            <label key={key} style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "#686c65" }}>
              {name}
              <input
                dir={dir}
                maxLength={160}
                value={draft[key] ?? ""}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                onKeyDown={(event) => event.key === "Enter" && close()}
                style={{ height: 34, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, fontSize: 13, color: "#252b28" }}
              />
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const ROOM_KEYS = ["living",  "bedroom",  "kids",  "guest",  "office",  "kitchen",  "dining",  "bathroom",  "wc",  "hallway",  "dressing",  "storage",  "utility",  "cellar",  "attic",  "hobby",  "balcony",  "garden",  "garage",  "other"] as const;

/** Which rooms of the planner offer a piece of furniture ready to pick. */
function RoomsPicker({
  value,
  labels,
  onChange,
}: {
  value: string[];
  labels: { title: string; none: string; count: (n: number) => string; hint: string };
  onChange: (rooms: string[]) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>(value);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setChosen(value), [value]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) {
        setOpen(false);
        if (chosen.join() !== value.join()) onChange(chosen);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, chosen, value, onChange]);

  const name = (room: string) => t(`plan.room.${room}` as never);
  const summary = value.length === 0 ? labels.none : value.length <= 2 ? value.map(name).join(", ") : labels.count(value.length);

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={labels.title}
        title={value.map(name).join(", ") || labels.none}
        onClick={() => {
          if (open && chosen.join() !== value.join()) onChange(chosen);
          setOpen(!open);
        }}
        style={{ ...rowInput, display: "flex", alignItems: "center", gap: 6, minWidth: 130, maxWidth: 190, border: "1px solid #e3e5de", background: "#ffffff", cursor: "pointer", color: value.length ? "#252b28" : "#686c65" }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "start" }}>{summary}</span>
        <span aria-hidden style={{ fontSize: 10, color: "#686c65" }}>▾</span>
      </button>
      {open ? (
        <div style={{ position: "absolute", zIndex: 30, insetInlineStart: 0, top: "calc(100% + 4px)", width: 250, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8, boxShadow: "0 12px 32px #202a2320", padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 11.5, color: "#686c65", lineHeight: 1.4 }}>{labels.hint}</span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
            {ROOM_KEYS.map((room) => (
              <label key={room} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#252b28", padding: "3px 2px", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={chosen.includes(room)}
                  onChange={(event) => setChosen(event.target.checked ? ROOM_KEYS.filter((key) => key === room || chosen.includes(key)) : chosen.filter((key) => key !== room))}
                />
                {name(room)}
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CategoryManager({
  kind,
  items,
  onRename,
  onRemove,
}: {
  kind: Kind;
  items: Item[];
  onRename: (category: string, to: string) => Promise<void>;
  onRemove: (category: string, moveTo: string | null) => Promise<void>;
}) {
  const tx = useText(TEXT);
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  const categories = [...new Set(items.map((item) => item.category))].sort((a, b) => a.localeCompare(b));

  const rename = async (category: string, raw: string) => {
    const to = raw.trim();
    if (!to || to === category) return;
    const existing = categories.find((entry) => entry.toLowerCase() === to.toLowerCase() && entry !== category);
    if (existing && !window.confirm(tx("catMerge", { c: existing }))) return;
    setBusy(true);
    await onRename(category, existing ?? to);
    setBusy(false);
  };

  const remove = async (category: string) => {
    setBusy(true);
    await onRemove(category, target || null);
    setBusy(false);
    setRemoving(null);
    setTarget("");
  };

  return (
    <div style={{ ...card, overflow: "hidden" }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "14px 20px", border: 0, background: "#ffffff", textAlign: "start" }}
      >
        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <b style={{ fontSize: 14, fontWeight: 600, color: "#252b28" }}>
            {tx("manageCats")} <span style={{ color: "#686c65", fontWeight: 500 }}>({categories.length})</span>
          </b>
          <small style={{ fontSize: 12, color: "#686c65" }}>{tx("manageCatsSub")}</small>
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#686c65" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none", flex: "none" }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div style={{ borderTop: "1px solid #eef0ea" }}>
          {categories.map((category) => {
            const active = items.filter((item) => item.category === category && item.isActive).length;
            const retired = items.filter((item) => item.category === category && !item.isActive).length;
            return (
              <div key={`${kind}-${category}`} style={{ display: "flex", flexDirection: "column", gap: 10, padding: "12px 20px", borderBottom: "1px solid #f1f3ee" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <input
                    defaultValue={category}
                    aria-label={tx("catRename")}
                    disabled={busy}
                    maxLength={80}
                    onBlur={(event) => void rename(category, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                    }}
                    style={{ ...input, flex: "1 1 220px", maxWidth: 340, fontWeight: 600 }}
                  />
                  <span style={{ fontSize: 12, color: "#686c65" }}>{tx("catItems", { a: active, r: retired })}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRemoving(removing === category ? null : category);
                      setTarget("");
                    }}
                    style={{ ...ghost, marginInlineStart: "auto", color: "#b7122b", borderColor: "#f0c9cf" }}
                  >
                    {tx("catDelete")}
                  </button>
                </div>
                {removing === category ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", background: "#fff6f7", border: "1px solid #f3d3d8", borderRadius: 8 }}>
                    <span style={{ fontSize: 12.5, color: "#4a514d" }}>{tx("catMoveTo")}</span>
                    <select value={target} onChange={(event) => setTarget(event.target.value)} style={{ ...input, width: "auto", height: 36 }}>
                      <option value="">{tx("catRetireAll")}</option>
                      {categories
                        .filter((entry) => entry !== category)
                        .map((entry) => (
                          <option key={entry} value={entry}>
                            {tx("catMoveInto", { c: entry })}
                          </option>
                        ))}
                    </select>
                    <button type="button" disabled={busy} onClick={() => void remove(category)} style={{ ...ghost, background: "#d71635", borderColor: "#d71635", color: "#ffffff" }}>
                      {tx("catConfirm")}
                    </button>
                    <button type="button" disabled={busy} onClick={() => setRemoving(null)} style={ghost}>
                      {tx("catCancel")}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
