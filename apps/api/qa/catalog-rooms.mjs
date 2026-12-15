/**
 * Every room in the planner comes with its usual furniture, ready to count:
 * the catalogue says which rooms each piece belongs in, and the office can
 * change that.
 */
import { call, check, login, results } from "./lib.mjs";

console.log("Rooms come with their usual furniture");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const list = await call("GET", "/api/catalog?kind=furniture");
const items = list.json?.items ?? [];
const inRoom = (room) => items.filter((item) => (item.rooms ?? []).includes(room)).map((item) => item.name);

check("Every catalogue piece says which rooms it belongs in", items.every((item) => Array.isArray(item.rooms)));
for (const [room, piece] of [["bedroom", "Nachttisch"], ["living", "Sofa (3-Sitzer)"], ["kitchen", "Kühlschrank"], ["bathroom", "Badschrank"], ["hallway", "Garderobe"], ["balcony", "Gartentisch"], ["cellar", "Kellerregal"], ["garage", "Werkzeugschrank"], ["kids", "Kinderbett"], ["office", "Schreibtisch"], ["dining", "Esstisch"],
  ["guest", "Schlafsofa"], ["wc", "Spiegelschrank"], ["dressing", "Kleiderschrank (4-türig)"], ["storage", "Staubsauger"], ["utility", "Wäschetrockner"],
  ["attic", "Truhe / Kiste"], ["hobby", "Laufband"], ["garden", "Gartenbank"]]) {
  check(`A ${room} offers its usual pieces (e.g. ${piece})`, inRoom(room).includes(piece), `${inRoom(room).length} pieces`);
}
const ROOMS = ["living", "bedroom", "kids", "guest", "office", "kitchen", "dining", "bathroom", "wc", "hallway", "dressing", "storage", "utility", "cellar", "attic", "hobby", "balcony", "garden", "garage", "other"];
check("Every room of a German home offers its pieces (\"other\" is open)", ROOMS.filter((room) => room !== "other").every((room) => inRoom(room).length >= 4), ROOMS.map((room) => `${room} ${inRoom(room).length}`).join(", "));
check("Moving boxes are offered in every room", ROOMS.every((room) => inRoom(room).includes("Umzugskarton")));

// ── In the customer's language ──────────────────────────────────────────────
const fridge = items.find((item) => item.name === "Kühlschrank");
check("Catalogue pieces carry their English, Arabic and Turkish names", fridge?.nameI18n?.ar === "ثلاجة" && fridge?.nameI18n?.en === "Fridge" && fridge?.nameI18n?.tr === "Buzdolabı", JSON.stringify(fridge?.nameI18n));
check("Every shipped piece is translated", items.every((item) => item.nameI18n?.en && item.nameI18n?.ar && item.nameI18n?.tr), items.filter((item) => !item.nameI18n?.ar).map((item) => item.name).join(", "));
const specials = (await call("GET", "/api/catalog?kind=special")).json?.items ?? [];
check("Special items are translated too", specials.filter((item) => item.code && item.code !== "flow-test").every((item) => item.nameI18n?.ar), specials.filter((item) => !item.nameI18n?.ar).map((item) => item.name).join(", "));

const piece = items.find((item) => item.name === "Nachttisch");
const renamed = await call("PATCH", `/api/catalog/${piece.id}`, { token: owner, body: { nameI18n: { en: "Night stand", ar: "", tr: "Komodin" } } });
check("The office edits a translation (an empty one falls back to German)", renamed.status === 200 && renamed.json?.nameI18n?.en === "Night stand" && !("ar" in (renamed.json?.nameI18n ?? {})), JSON.stringify(renamed.json?.nameI18n));
await call("PATCH", `/api/catalog/${piece.id}`, { token: owner, body: { nameI18n: { en: "Bedside table", ar: "طاولة جانب السرير", tr: "Komodin" } } });
const saved = await call("PATCH", `/api/catalog/${piece.id}`, { token: owner, body: { rooms: ["bedroom", "kids", "kids"] } });
check("The office changes the rooms of a piece", saved.status === 200 && JSON.stringify(saved.json?.rooms) === JSON.stringify(["bedroom", "kids"]), JSON.stringify(saved.json?.rooms));
const wrong = await call("PATCH", `/api/catalog/${piece.id}`, { token: owner, body: { rooms: ["spaceship"] } });
check("A room the planner does not know is refused", wrong.status === 400 || wrong.status === 422, `HTTP ${wrong.status}`);
await call("PATCH", `/api/catalog/${piece.id}`, { token: owner, body: { rooms: ["bedroom"] } });

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
