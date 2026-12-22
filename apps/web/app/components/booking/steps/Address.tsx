"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useI18n } from "@/lib/i18n/provider";
import { googleMapsEnabled } from "@/lib/booking/googleMaps";
import { useAddressLookup, useServiceAreaLabel, type AddressCandidate } from "@/lib/booking/lookups";
import {
  LOCATED_SERVICES,
  customLocationKeys,
  isBusiness,
  locationKeys,
  multiLocation,
  toggleCustomLocation,
  toggleServiceLocation,
  movingSelected,
  ownAddressServices,
  setServiceLocation,
  uid,
  emptyAccess,
  validAddress,
  hasHouseNumber,
  plainAddress,
  type LocatedService,
  type Plan,
  type PlanAddress,
} from "@/lib/booking/plan";
import { useSiteSettings } from "@/lib/site/useSiteSettings";
import { useProfile } from "@/app/components/account/data";
import { usePlanner } from "../context";
import { GoogleRouteMap, MapPickerDialog } from "../GoogleMap";
import { PlanMap, type MapPoint } from "../PlanMap";
import { SERVICE_ICON, customIcon } from "./Start";
import { ErrorText, Icon, Note, Section, focusRing, inputClass, textButton } from "../ui";

/**
 * Addresses: both ends of a move, and where every other service happens.
 *
 * Search as you type, through our geocoding endpoint; a result inside NRW is
 * taken as checked. An address the lookup cannot match is still accepted when
 * the customer presses Enter or leaves the field — the prototype accepts it
 * too, and the quote's own geocoding has the final word on a move.
 */

/** An address field with suggestions underneath. */
export function AddressInput({
  id,
  address,
  label,
  placeholder,
  onConfirm,
  onCancel,
  autoFocus = false,
  invalid = false,
  onEditing,
}: {
  id: string;
  address: PlanAddress | undefined;
  label: string;
  placeholder?: string;
  onConfirm: (address: PlanAddress) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  invalid?: boolean;
  /** True while the text differs from the saved address (being retyped). */
  onEditing?: ((editing: boolean) => void) | undefined;
}) {
  const { t } = useI18n();
  const areaLabel = useServiceAreaLabel();
  const lookup = useAddressLookup();
  const listId = useId();

  const [query, setQuery] = useState(address?.text ?? "");
  const [results, setResults] = useState<AddressCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);

  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const picking = useRef(false);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(address?.text ?? "");
  }, [address?.text]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // While the customer retypes, the old address's "outside the area" note
  // no longer describes what is in the field.
  const editing = Boolean(address?.text) && query.trim() !== (address?.text ?? "").trim();
  useEffect(() => {
    onEditing?.(editing);
  }, [editing, onEditing]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  async function search(text: string) {
    const ticket = ++sequence.current;
    setBusy(true);
    setError("");

    try {
      const found = await lookup.search(text);
      if (ticket !== sequence.current) return;
      setResults(found);
      setOpen(true);
      if (found.length === 0) setError(t("plan.address.noResults"));
    } catch {
      if (ticket === sequence.current) setError(t("plan.address.unavailable"));
    } finally {
      if (ticket === sequence.current) setBusy(false);
    }
  }

  function change(value: string) {
    sequence.current += 1;
    clearTimeout(timer.current);
    setQuery(value);
    setResults([]);
    setBusy(false);
    setError("");
    if (value.trim().length >= 3) timer.current = setTimeout(() => void search(value.trim()), 600);
  }

  function adopt(candidate: AddressCandidate) {
    sequence.current += 1;
    clearTimeout(timer.current);
    setResults([]);
    setOpen(false);
    setBusy(false);

    if (!candidate.served) {
      setError(t("plan.address.outsideServed", { values: { areas: areaLabel || "…" } }));
      return;
    }
    // A town or street suggestion without a house number ("Hagen"): keep it
    // in the field so the customer adds the street and number.
    if (!hasHouseNumber(candidate.text)) {
      setQuery(`${candidate.text} `);
      setError(t("plan.address.needsNumber"));
      return;
    }

    setQuery(candidate.text);
    onConfirm({ ...candidate, manual: false });
  }

  /** Keeps what was typed when no suggestion was picked. */
  function keepTyped() {
    const text = query.trim();
    if (picking.current || !text || text === address?.text.trim()) return;
    if (text.length < 5) return setError(t("plan.address.tooShort"));
    // A town alone ("Düsseldorf") is not an address a crew can drive to:
    // a typed address needs a house number.
    if (!plainAddress(text)) return setError(t("plan.address.plainOnly"));
    if (!hasHouseNumber(text)) return setError(t("plan.address.needsNumber"));

    sequence.current += 1;
    clearTimeout(timer.current);
    setBusy(false);
    setOpen(false);
    // Taken as typed: the search's "unavailable / press Enter" no longer applies.
    setError("");
    onConfirm({ text, line1: text, served: false, manual: true });
  }

  // No check mark on an address the office does not serve.
  const confirmed = validAddress(address) && query.trim() === address.text.trim() && address.area !== "outside";

  return (
    <div ref={host} className="relative flex flex-col gap-1.5">
      <div className="relative">
        <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-text-default">
          <Icon name="search" size={16} />
        </span>
        <input
          id={id}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={invalid || Boolean(error)}
          autoComplete="off"
          autoFocus={autoFocus}
          value={query}
          placeholder={placeholder ?? t("plan.address.placeholder")}
          onChange={(event) => change(event.target.value)}
          onBlur={keepTyped}
          onFocus={() => results.length > 0 && setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              keepTyped();
            }
            if (event.key === "Escape") {
              setOpen(false);
              onCancel?.();
            }
          }}
          className={`${inputClass} ps-9 pe-10`}
        />
        <span className="absolute end-3 top-1/2 -translate-y-1/2">
          {busy ? (
            <span role="status" className="text-caption text-text-muted">
              {t("plan.address.searching")}
            </span>
          ) : confirmed ? (
            <span
              title={address.manual ? t("plan.address.typed") : t("plan.address.confirmed")}
              className={`grid size-6 place-items-center rounded-full ${address.manual ? "bg-yellow-tint text-text-heading" : "bg-success-soft text-success"}`}
            >
              <Icon name="check" size={14} />
            </span>
          ) : null}
        </span>
      </div>

      {open && results.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-border-default bg-surface-card py-1 shadow-lg"
        >
          {results.map((result) => (
            <li key={`${result.lat},${result.lng},${result.text}`} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={() => {
                  picking.current = true;
                }}
                onClick={() => {
                  picking.current = false;
                  adopt(result);
                }}
                className={`flex w-full items-start gap-2.5 px-3 py-2 text-start hover:bg-surface-sunken ${focusRing}`}
              >
                <span className="mt-0.5 text-brand-red">
                  <Icon name="pin" size={15} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body-sm font-semibold text-text-heading">{result.line1 || result.text}</span>
                  {result.line2 ? <span className="text-caption text-text-muted">{result.line2}</span> : null}
                </span>
                {result.served ? null : (
                  <span className="shrink-0 text-caption font-semibold text-danger-text">{t("plan.address.outside")}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <ErrorText>{error}</ErrorText>
      {confirmed && address.manual ? (
        <p className="text-caption text-text-muted">{t("plan.address.typedHint")}</p>
      ) : null}
    </div>
  );
}

/** Saves an address under a key; a different place resets that place's access answers. */
export function saveAddress(plan: Plan, key: string, address: PlanAddress): Partial<Plan> {
  const old = plan.addresses[key];
  const moved = !old || old.text.trim().toLowerCase() !== address.text.trim().toLowerCase();

  const access = { ...plan.access };
  if (moved) delete access[key];

  return { addresses: { ...plan.addresses, [key]: address }, access };
}

/**
 * A signed-in customer's own addresses, offered while planning: the address
 * book (with its floor and lift) and the home address on the profile.
 * Before, they had to type them again for every booking.
 */
interface AccountAddress {
  label: string;
  address: PlanAddress;
  floor: number | null;
  lift: boolean;
}

function useAccountAddresses(): AccountAddress[] {
  const profile = useProfile();
  const data = profile.data;
  if (!data) return [];
  const out: AccountAddress[] = [];
  const seen = new Set<string>();
  const add = (label: string, text: string, floor: number | null, lift: boolean) => {
    const clean = text.replace(/\s+/g, " ").trim();
    const key = clean.toLowerCase();
    if (clean.length < 8 || seen.has(key)) return;
    seen.add(key);
    out.push({ label, address: { text: clean, line1: clean, served: false, manual: true }, floor, lift });
  };
  for (const saved of data.savedAddresses ?? []) {
    const floor = saved.floor === "10+" ? 10 : Number.parseInt(saved.floor, 10);
    add(saved.label, `${saved.street}, ${saved.zip} ${saved.city}`, Number.isFinite(floor) ? floor : null, saved.lift === "yes");
  }
  const home = data.profileAddress;
  if (home?.street) add("", `${home.street} ${home.houseNumber}`.trim() + `, ${home.zip} ${home.city}`, null, false);
  return out;
}

/** Stores the chosen account address under `key`, with its floor and lift when the plan has none. */
function withAccountAddress(plan: Plan, key: string, picked: AccountAddress): Partial<Plan> {
  const stored = saveAddress(plan, key, picked.address);
  const access = { ...(stored.access ?? plan.access) };
  const current = access[key] ?? emptyAccess();
  if (current.floor === null && picked.floor !== null) access[key] = { ...current, floor: picked.floor, lift: picked.lift };
  return { ...stored, access };
}

function AccountAddressPicks({ exclude, onPick }: { exclude: string[]; onPick: (picked: AccountAddress) => void }) {
  const { t } = useI18n();
  const known = new Set(exclude.map((text) => text.trim().toLowerCase()));
  const offered = useAccountAddresses().filter((entry) => !known.has(entry.address.text.toLowerCase()));
  if (offered.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption font-semibold text-text-default">{t("plan.address.fromAccount")}</span>
      <div className="flex flex-wrap gap-2">
        {offered.map((entry) => (
          <button
            key={entry.address.text}
            type="button"
            onClick={() => onPick(entry)}
            className={`inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-default bg-surface-card px-3 py-1.5 text-body-sm text-text-heading hover:border-brand-red ${focusRing}`}
          >
            <Icon name="pin" size={13} />
            <span className="truncate">{entry.label ? `${entry.label} · ${entry.address.text}` : entry.address.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Reuses a key that already holds this address, so one place is one record. */
function keyFor(plan: Plan, address: PlanAddress): string | null {
  const match = Object.entries(plan.addresses).find(
    ([, existing]) => existing.text.trim().toLowerCase() === address.text.trim().toLowerCase(),
  );
  return match ? match[0] : null;
}

/**
 * Why an address cannot be used under Settings → Company "Only accept
 * addresses in the service areas" — with the areas the office serves and a
 * way to reach it, since a customer just outside may still be helped.
 */
export function AreaError({ addressKey, hidden = false }: { addressKey: string; hidden?: boolean }) {
  const { t, locale } = useI18n();
  const { dispatch, errors, plan } = usePlanner();
  const { onlyInsideAreas } = useSiteSettings();
  const areaLabel = useServiceAreaLabel();
  // Said as soon as the check comes back, not only on "Continue".
  const message =
    errors[`area.${addressKey}`] ?? (onlyInsideAreas && plan.addresses[addressKey]?.area === "outside" ? "plan.error.outsideArea" : undefined);

  const address = plan.addresses[addressKey];
  if (hidden) return null;
  if (address?.area === "error") {
    return (
      <div role="alert">
        <ErrorText>{t("plan.error.areaUnavailable")}</ErrorText>
        <button type="button" className="text-caption underline" onClick={() => {
          const { area: _area, ...pending } = address;
          dispatch({ type: "patch", patch: (current) => ({ addresses: { ...current.addresses, [addressKey]: pending } }) });
        }}>{t("plan.area.retry")}</button>
      </div>
    );
  }
  if (!message) return null;
  if (message !== "plan.error.outsideArea") return <ErrorText>{t(message)}</ErrorText>;

  // The same zones the note above the map names.
  const areas = areaLabel;

  return (
    <div role="alert" className="flex flex-col gap-1 rounded-md border border-danger bg-danger-soft px-3 py-2.5 text-body-sm text-danger-text">
      <p className="flex items-center gap-1.5 font-semibold">
        <Icon name="info" size={14} />
        {t("plan.error.outsideArea")}
      </p>
      <p className="text-caption">
        {plan.addresses[addressKey]?.text ? (
          <>
            <bdi className="font-semibold">{plan.addresses[addressKey]!.text}</bdi>.{" "}
          </>
        ) : null}
        {/* First-strong isolates keep a list of Latin place names in order inside an Arabic sentence. */}
        {areas ? t("plan.area.served", { values: { areas: `⁨${areas}⁩` } }) : null}{" "}
        <Link href={`/${locale}/kontakt`} className="font-semibold underline underline-offset-2">
          {t("plan.area.contact")}
        </Link>
      </p>
    </div>
  );
}

export function AddressStep() {
  const { t } = useI18n();
  const areaLabel = useServiceAreaLabel();
  const { plan, dispatch, errors, addressLabel, catalog } = usePlanner();

  const moving = movingSelected(plan);
  const primary = moving ? ["from", "to"] : ["service"];
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const editingSetters = useMemo(
    () =>
      Object.fromEntries(
        ["from", "to", "service"].map((key) => [key, (value: boolean) => setEditing((current) => (current[key] === value ? current : { ...current, [key]: value }))]),
      ) as Record<string, (value: boolean) => void>,
    [],
  );
  // A private plan without a move asks for each service's places instead.
  const showPrimary = moving || isBusiness(plan);
  const located = isBusiness(plan) ? [] : LOCATED_SERVICES.filter((service) => plan.services[service]);
  // A custom service with an address block asks for its place on its own step.
  const ownStep = ownAddressServices(plan, catalog);
  const custom = isBusiness(plan) ? [] : plan.customServices.filter((key) => !ownStep.includes(key));
  const [picking, setPicking] = useState<{ key: string; title: string } | null>(null);

  const points: MapPoint[] = Object.entries(plan.addresses)
    .filter(([key, address]) => {
      if (typeof address.lat !== "number" || typeof address.lng !== "number") return false;
      if (showPrimary && primary.includes(key)) return true;
      return (
        located.some((service) => locationKeys(plan, service).includes(key)) ||
        custom.some((service) => customLocationKeys(plan, service).includes(key))
      );
    })
    .map(([key, address]) => ({
      lat: address.lat as number,
      lng: address.lng as number,
      label: addressLabel(key),
      caption: address.city,
      tone: key === "to" ? "destination" : "origin",
    }));

  return (
    <div className="flex flex-col gap-6">
      <div className={`grid gap-5 ${showPrimary ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : ""}`}>
        {showPrimary ? (
          <div className="flex flex-col gap-4">
            {primary.map((key, index) => {
              const title = moving ? t(index === 0 ? "plan.address.collectFrom" : "plan.address.deliverTo") : t("plan.address.serviceAddress");

              return (
                <div key={key} className="flex flex-col gap-3 rounded-lg border-2 border-border-subtle bg-surface-card p-4">
                  <label htmlFor={`address-${key}`} className="flex items-center gap-2.5 text-body-sm font-bold text-text-heading">
                    <span
                      aria-hidden="true"
                      className={`grid size-6 place-items-center rounded-full text-[11px] font-bold ${
                        index === 0 ? "bg-brand-red text-text-on-brand" : "bg-yellow-tint text-text-heading ring-1 ring-brand-yellow"
                      }`}
                    >
                      {index === 0 ? "A" : "B"}
                    </span>
                    {title}
                  </label>
                  <AddressInput
                    id={`address-${key}`}
                    address={plan.addresses[key]}
                    label={title}
                    invalid={Boolean(errors[`address.${key}`])}
                    onEditing={editingSetters[key]}
                    onConfirm={(address) => dispatch({ type: "patch", patch: (current) => saveAddress(current, key, address) })}
                  />
                  {!validAddress(plan.addresses[key]) ? (
                    <AccountAddressPicks
                      exclude={Object.values(plan.addresses).map((address) => address.text)}
                      onPick={(picked) => dispatch({ type: "patch", patch: (current) => withAccountAddress(current, key, picked) })}
                    />
                  ) : null}
                  {googleMapsEnabled ? (
                    <button type="button" className={`${textButton} self-start text-brand-red`} onClick={() => setPicking({ key, title })}>
                      <Icon name="pin" size={14} />
                      {t("plan.map.pick")}
                    </button>
                  ) : null}
                  <ErrorText>{errors[`address.${key}`] ? t(errors[`address.${key}`]!) : undefined}</ErrorText>
                  <AreaError addressKey={key} hidden={editing[key] === true} />
                </div>
              );
            })}
            <ErrorText>{errors.same ? t(errors.same) : undefined}</ErrorText>
          </div>
        ) : null}

        <section className="overflow-hidden rounded-lg border-2 border-border-subtle bg-surface-card">
          <header className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
            <span className="flex items-center gap-2 text-body-sm font-semibold text-text-heading">
              <Icon name="pin" size={16} />
              {moving ? t("plan.address.yourRoute") : t("plan.address.location")}
            </span>
            {moving && points.length === 2 ? (
              <span className="text-caption text-text-muted">{t("plan.address.distanceLater")}</span>
            ) : null}
          </header>
          {googleMapsEnabled ? (
            <GoogleRouteMap points={points} line={moving} />
          ) : points.length === 0 ? (
            <div className="flex h-[300px] flex-col items-center justify-center gap-2 px-6 text-center md:h-[340px]">
              <span className="grid size-12 place-items-center rounded-full bg-red-50 text-brand-red">
                <Icon name="pin" size={22} />
              </span>
              <b className="text-body font-bold text-text-heading">
                {moving ? t("plan.address.emptyRouteTitle") : t("plan.address.emptyLocationTitle")}
              </b>
              <span className="text-body-sm text-text-default">
                {moving ? t("plan.address.emptyRouteText") : t("plan.address.emptyLocationText")}
              </span>
            </div>
          ) : (
            <PlanMap points={points} line={moving} />
          )}
        </section>
      </div>

      <Note>{t("plan.address.areasOnly", { values: { areas: areaLabel || "…" } })}</Note>

      {located.length > 0 || custom.length > 0 ? (
        <Section title={t("plan.address.whereEach")} sub={t("plan.address.whereEachSub")}>
          {located.map((service) => (
            <ServiceLocations key={service} service={service} />
          ))}
          {custom.map((key) => (
            <CustomLocation key={key} serviceKey={key} />
          ))}
        </Section>
      ) : null}

      {picking ? (
        <MapPickerDialog
          title={picking.title}
          address={plan.addresses[picking.key]}
          onClose={() => setPicking(null)}
          onConfirm={(address) => {
            dispatch({ type: "patch", patch: (current) => saveAddress(current, picking.key, address) });
            setPicking(null);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Where one service happens on the Address step: the service's name beside
 * the same choice its own step offers.
 */
function ServiceLocations({ service }: { service: LocatedService }) {
  const { errors, serviceName } = usePlanner();
  const error = errors[`locations.${service}`];

  return (
    <div className={`grid gap-3 rounded-lg border p-4 md:grid-cols-[180px_minmax(0,1fr)] ${error ? "border-danger" : "border-border-default"}`}>
      <p className="flex items-center gap-2 text-body font-bold text-text-heading">
        <span className="text-brand-red">
          <Icon name={SERVICE_ICON[service]} size={18} />
        </span>
        {serviceName(service)}
      </p>
      <ServiceLocationChoice service={service} />
    </div>
  );
}

/**
 * The one address a service happens at: any of the addresses already in the
 * plan, or a new one typed or picked on the map.
 *
 * Shown on the Address step and again on the service's own step, so the
 * customer can change it where they fill in the details.
 */
export function ServiceLocationChoice({ service }: { service: LocatedService }) {
  const { t } = useI18n();
  const { plan, dispatch, errors, serviceName } = usePlanner();
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);

  const chosenKeys = locationKeys(plan, service);
  const [chosen] = chosenKeys;
  // Cleaning can be at several addresses (old and new home); the others at one.
  const many = multiLocation(service);
  const options = Object.entries(plan.addresses).filter(([, address]) => validAddress(address));
  const error = errors[`locations.${service}`];

  const choose = (key: string) => dispatch({ type: "patch", patch: (current) => setServiceLocation(current, service, key) });
  const toggle = (key: string, on: boolean) => dispatch({ type: "patch", patch: (current) => toggleServiceLocation(current, service, key, on) });
  /** A new address joins the list for a service with several, replaces it otherwise. */
  const place = (current: Plan, key: string) => (many ? toggleServiceLocation(current, service, key, true) : setServiceLocation(current, service, key));

  /** A new place for this service; one place is one record. */
  const addLocation = (address: PlanAddress) =>
    dispatch({
      type: "patch",
      patch: (current) => {
        const key = keyFor(current, address) ?? uid("loc");
        const stored = saveAddress(current, key, address);
        return { ...stored, ...place({ ...current, ...stored }, key) };
      },
    });

  return (
    <div className="flex flex-col gap-2.5">
      {options.length > 0 ? (
        <fieldset className="flex flex-col gap-2 border-0 p-0">
          <legend className="sr-only">{t("plan.address.chooseFor", { values: { service: serviceName(service) } })}</legend>
          {options.map(([key, address]) => (
            <label key={key} className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border-subtle px-3 py-2 text-body-sm text-text-heading has-[:checked]:border-brand-red has-[:checked]:bg-red-50">
              {many ? (
                <input
                  type="checkbox"
                  checked={chosenKeys.includes(key)}
                  // The last address cannot be unticked: the service has to happen somewhere.
                  disabled={chosenKeys.length === 1 && chosenKeys.includes(key)}
                  onChange={(event) => toggle(key, event.target.checked)}
                  className="size-4 accent-brand-red"
                />
              ) : (
                <input
                  type="radio"
                  name={`location-${service}`}
                  checked={chosen === key}
                  onChange={() => choose(key)}
                  className="size-4 accent-brand-red"
                />
              )}
              <Icon name="pin" size={14} />
              <span dir="auto" className="min-w-0 flex-1 truncate rtl:text-right">{address.text}</span>
              {key === "from" || key === "to" ? (
                <span className="shrink-0 rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-semibold text-text-default">
                  {t(key === "from" ? "plan.cleaning.oldHome" : "plan.cleaning.newHome")}
                </span>
              ) : null}
            </label>
          ))}
        </fieldset>
      ) : null}

      <AccountAddressPicks
        exclude={options.map(([, address]) => address.text)}
        onPick={(picked) =>
          dispatch({
            type: "patch",
            patch: (current) => {
              const key = keyFor(current, picked.address) ?? uid("loc");
              const stored = withAccountAddress(current, key, picked);
              return { ...stored, ...place({ ...current, ...stored }, key) };
            },
          })
        }
      />

      {adding ? (
        <div className="flex flex-col gap-2">
          <AddressInput
            id={`new-address-${service}`}
            address={undefined}
            autoFocus
            label={t("plan.address.newFor", { values: { service: serviceName(service) } })}
            onCancel={() => setAdding(false)}
            onConfirm={(address) => {
              addLocation(address);
              setAdding(false);
            }}
          />
          <button type="button" className={`${textButton} self-start`} onClick={() => setAdding(false)}>
            {t("common.cancel")}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <button type="button" className={`${textButton} text-brand-red`} onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} />
            {t("plan.address.addNew")}
          </button>
          {googleMapsEnabled ? (
            <button type="button" className={`${textButton} text-brand-red`} onClick={() => setPicking(true)}>
              <Icon name="pin" size={14} />
              {t("plan.map.pick")}
            </button>
          ) : null}
        </div>
      )}

      {picking ? (
        <MapPickerDialog
          title={t("plan.address.newFor", { values: { service: serviceName(service) } })}
          address={undefined}
          onClose={() => setPicking(false)}
          onConfirm={(address) => {
            addLocation(address);
            setPicking(false);
          }}
        />
      ) : null}

      <ErrorText>{error ? t(error) : undefined}</ErrorText>
      {chosenKeys.filter((key) => validAddress(plan.addresses[key])).map((key) => (
        <AreaError key={key} addressKey={key} />
      ))}
    </div>
  );
}

/**
 * Where a service the office added happens: one of the plan's addresses, or
 * a new one. One place per custom service — the team visits or calls about
 * it before pricing anything.
 *
 * Drawn on the Address step beside the other services, or — `own` — as the
 * address block of the service's own step (Dashboard → Services), where the
 * step's header already names the service and this asks "Where?".
 */
export function CustomLocation({ serviceKey, own = false }: { serviceKey: string; own?: boolean }) {
  const { t } = useI18n();
  const { plan, dispatch, errors, customName, customService } = usePlanner();
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);

  const name = customName(serviceKey);
  // Like the other services: one place or several (old and new home).
  const chosenKeys = customLocationKeys(plan, serviceKey);
  const options = Object.entries(plan.addresses).filter(([, address]) => validAddress(address));
  const error = errors[`locations.custom:${serviceKey}`];

  const toggle = (key: string, on: boolean) =>
    dispatch({ type: "patch", patch: (current) => toggleCustomLocation(current, serviceKey, key, on) });

  /** A new place joins the service's places. */
  const addLocation = (address: PlanAddress) =>
    dispatch({
      type: "patch",
      patch: (current) => {
        const key = keyFor(current, address) ?? uid("loc");
        const stored = saveAddress(current, key, address);
        // A service without a chosen place yet starts from this one, not beside the default.
        const fresh = !(current.customLocations[serviceKey]?.length);
        return fresh
          ? { ...stored, customLocations: { ...current.customLocations, [serviceKey]: [key] } }
          : { ...stored, ...toggleCustomLocation({ ...current, ...stored }, serviceKey, key, true) };
      },
    });

  return (
    <div
      className={`grid gap-3 rounded-lg border p-4 ${own ? "" : "md:grid-cols-[180px_minmax(0,1fr)]"} ${error ? "border-danger" : "border-border-default"}`}
    >
      {own ? (
        <p className="flex items-center gap-2 text-body-sm font-bold text-text-heading">
          <span className="text-brand-red">
            <Icon name="pin" size={16} />
          </span>
          {t("plan.custom.where")}
          <span aria-hidden="true" className="text-brand-red">
            *
          </span>
        </p>
      ) : (
        <p className="flex items-center gap-2 text-body font-bold text-text-heading">
          <span className="text-brand-red">
            <Icon name={customIcon(customService(serviceKey))} size={18} />
          </span>
          {name}
        </p>
      )}

      <div className="flex flex-col gap-2.5">
        {own && options.length === 0 ? <p className="text-body-sm text-text-default">{t("plan.custom.whereFirst")}</p> : null}
        {options.length > 0 ? (
          <fieldset className="flex flex-col gap-2 border-0 p-0">
            <legend className="sr-only">{t("plan.address.chooseFor", { values: { service: name } })}</legend>
            {options.map(([key, address]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border-subtle px-3 py-2 text-body-sm text-text-heading has-[:checked]:border-brand-red has-[:checked]:bg-red-50">
                <input
                  type="checkbox"
                  checked={chosenKeys.includes(key)}
                  // The last place cannot be unticked: the service has to happen somewhere.
                  disabled={chosenKeys.length === 1 && chosenKeys.includes(key)}
                  onChange={(event) => toggle(key, event.target.checked)}
                  className="size-4 accent-brand-red"
                />
                <Icon name="pin" size={14} />
                <span dir="auto" className="min-w-0 flex-1 truncate rtl:text-right">{address.text}</span>
                {key === "from" || key === "to" ? (
                  <span className="shrink-0 rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-semibold text-text-default">
                    {t(key === "from" ? "plan.cleaning.oldHome" : "plan.cleaning.newHome")}
                  </span>
                ) : null}
              </label>
            ))}
          </fieldset>
        ) : null}

        {adding ? (
          <div className="flex flex-col gap-2">
            <AddressInput
              id={`new-address-${serviceKey}`}
              address={undefined}
              autoFocus
              label={t("plan.address.newFor", { values: { service: name } })}
              onCancel={() => setAdding(false)}
              onConfirm={(address) => {
                addLocation(address);
                setAdding(false);
              }}
            />
            <button type="button" className={`${textButton} self-start`} onClick={() => setAdding(false)}>
              {t("common.cancel")}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <button type="button" className={`${textButton} text-brand-red`} onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} />
              {t("plan.address.addNew")}
            </button>
            {googleMapsEnabled ? (
              <button type="button" className={`${textButton} text-brand-red`} onClick={() => setPicking(true)}>
                <Icon name="pin" size={14} />
                {t("plan.map.pick")}
              </button>
            ) : null}
          </div>
        )}

        {picking ? (
          <MapPickerDialog
            title={t("plan.address.newFor", { values: { service: name } })}
            address={undefined}
            onClose={() => setPicking(false)}
            onConfirm={(address) => {
              addLocation(address);
              setPicking(false);
            }}
          />
        ) : null}

        <ErrorText>{error ? t(error) : undefined}</ErrorText>
        {chosenKeys.map((key) => (validAddress(plan.addresses[key]) ? <AreaError key={key} addressKey={key} /> : null))}
      </div>
    </div>
  );
}
