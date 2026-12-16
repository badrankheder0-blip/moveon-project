/**
 * Ready-made room sets: every room of a German home offers a few, each made of
 * catalogue furniture, in every language; the office creates, edits and
 * removes them; nobody else can.
 */
import { call, check, login, register } from "./lib.mjs";

console.log("Room sets");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const furniture = (await call("GET", "/api/catalog?kind=furniture")).json?.items ?? [];
const ids = new Set(furniture.map((item) => item.id));
const sets = (await call("GET", "/api/catalog/sets")).json?.sets ?? [];
const inRoom = (room) => sets.filter((set) => set.room === room);

for (const room of ["living", "bedroom", "kids", "kitchen", "dining", "bathroom", "hallway", "office", "cellar", "balcony"]) {
  check(`A ${room} offers ready-made sets`, inRoom(room).length >= 2, `${inRoom(room).length} sets`);
}
check("Every set is made of catalogue furniture", sets.length > 0 && sets.every((set) => set.items.length > 0 && set.items.every((piece) => ids.has(piece.catalogId) && piece.count >= 1)));
check("Every set has its name in English, Arabic and Turkish", sets.every((set) => set.nameI18n?.en && set.nameI18n?.ar && set.nameI18n?.tr));
check("The public does not see the office's switches", sets.every((set) => !("isActive" in set)));

const bed = furniture.find((item) => item.name === "Bett (Doppel)");
const table = furniture.find((item) => item.name === "Nachttisch");
const created = await call("POST", "/api/catalog/sets", {
  token: owner,
  body: { room: "bedroom", name: "QA Schlafzimmer", nameI18n: { ar: "غرفة اختبار" }, items: [{ catalogId: bed.id, count: 1 }, { catalogId: table.id, count: 1 }, { catalogId: table.id, count: 1 }], sortOrder: 9 },
});
check("The office creates a set", created.status === 201, `HTTP ${created.status}`);
check("The same piece twice is counted once", created.json?.items?.length === 2 && created.json.items.find((piece) => piece.catalogId === table.id)?.count === 2);

const renamed = await call("PATCH", `/api/catalog/sets/${created.json?.id}`, { token: owner, body: { name: "QA Schlafzimmer neu", isActive: false } });
check("The office edits and hides a set", renamed.status === 200 && renamed.json?.isActive === false, `HTTP ${renamed.status}`);
const publicNow = (await call("GET", "/api/catalog/sets")).json?.sets ?? [];
check("A hidden set is not offered", !publicNow.some((set) => set.id === created.json?.id));
const officeNow = (await call("GET", "/api/catalog/sets?includeInactive=true", { token: owner })).json?.sets ?? [];
check("The office still sees it", officeNow.some((set) => set.id === created.json?.id && set.isActive === false));

const wrong = await call("POST", "/api/catalog/sets", { token: owner, body: { room: "bedroom", name: "QA kaputt", items: [{ catalogId: "00000000-0000-4000-8000-000000000000", count: 1 }] } });
check("A set of unknown pieces is refused", wrong.status === 422 || wrong.status === 400, `HTTP ${wrong.status}`);
const empty = await call("POST", "/api/catalog/sets", { token: owner, body: { room: "bedroom", name: "QA leer", items: [] } });
check("An empty set is refused", empty.status === 422 || empty.status === 400, `HTTP ${empty.status}`);

const customer = await register(`sets-${Date.now()}@test.de`);
const sneaky = await call("POST", "/api/catalog/sets", { token: customer, body: { room: "bedroom", name: "QA Kunde", items: [{ catalogId: bed.id, count: 1 }] } });
check("A customer cannot create sets", sneaky.status === 403, `HTTP ${sneaky.status}`);

const removed = await call("DELETE", `/api/catalog/sets/${created.json?.id}`, { token: owner });
check("The office removes a set", removed.status === 204, `HTTP ${removed.status}`);
