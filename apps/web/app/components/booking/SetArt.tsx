import { useId, type ReactNode } from "react";

/**
 * A floor plan of a room set, drawn the way an architect's CAD plan shows a
 * room: seen from above, walls in solid black, a window in the top wall, a
 * door with its swing, and each piece as its plan symbol (a bed with its
 * pillows, a sofa with back and arms, a table with its chairs …). A customer
 * sees at a glance what "Schlafzimmer für 2 Personen" holds. Drawn from the
 * pieces' German names, so a set the office makes in the dashboard is drawn
 * too; a piece the plan does not know is drawn as a chest.
 */

export interface SetArtPiece {
  /** The German catalogue name: it decides the symbol. */
  name: string;
  count: number;
  /** The name in the reader's language, for the legend and the hover title. */
  label?: string;
}

type Kind =
  | "bedDouble"
  | "bedSingle"
  | "bunk"
  | "cot"
  | "sofa"
  | "corner"
  | "armchair"
  | "wardrobe"
  | "dresser"
  | "nightstand"
  | "coffeeTable"
  | "shelf"
  | "wallUnit"
  | "cabinet"
  | "kitchen"
  | "fridge"
  | "washer"
  | "stove"
  | "dining"
  | "chair"
  | "desk"
  | "officeChair"
  | "tv"
  | "lamp"
  | "plant"
  | "mirror"
  | "bike"
  | "pram"
  | "gardenTable"
  | "gardenChair"
  | "lounger"
  | "umbrella"
  | "grill"
  | "mower"
  | "fitness"
  | "trunk"
  | "box"
  | "rug"
  | "skip";

/** Which drawing a catalogue piece gets, by its German name. */
const KINDS: [RegExp, Kind][] = [
  [/Hochbett/i, "bunk"],
  [/Kinderbett/i, "cot"],
  [/Bett \(Doppel\)/i, "bedDouble"],
  // A mattress lies on the bed the drawing already shows.
  [/Matratze/i, "skip"],
  [/Bett/i, "bedSingle"],
  [/Wohnwand/i, "wallUnit"],
  [/Ecksofa/i, "corner"],
  [/Sofa/i, "sofa"],
  [/Sessel/i, "armchair"],
  [/Kleiderschrank|Aktenschrank|Garderobe|Werkzeugschrank/i, "wardrobe"],
  [/Couchtisch|Beistelltisch/i, "coffeeTable"],
  [/Nachttisch|Rollcontainer/i, "nightstand"],
  [/Kommode|Sideboard|TV-Schrank|Schminktisch|Wickelkommode|Schuhschrank|Badschrank/i, "dresser"],
  [/Spiegelschrank|Spiegel/i, "mirror"],
  [/Regal|Vitrine/i, "shelf"],
  [/Küchenzeile/i, "kitchen"],
  [/Kühlschrank|Gefrierschrank/i, "fridge"],
  [/Waschmaschine|Trockner|Geschirrspüler/i, "washer"],
  [/Herd|Mikrowelle/i, "stove"],
  [/Esstisch|Eckbank/i, "dining"],
  [/Bürostuhl/i, "officeChair"],
  [/Gartenstuhl|Gartenbank/i, "gardenChair"],
  [/Stuhl/i, "chair"],
  [/Schreibtisch/i, "desk"],
  [/Fernseher|Monitor|Computer|Drucker/i, "tv"],
  [/Stehlampe/i, "lamp"],
  [/Pflanze|Pflanzkübel/i, "plant"],
  [/Fahrrad/i, "bike"],
  [/Kinderwagen/i, "pram"],
  [/Gartentisch|Tischtennis/i, "gardenTable"],
  [/Sonnenliege/i, "lounger"],
  [/Sonnenschirm/i, "umbrella"],
  [/Grill/i, "grill"],
  [/Rasenmäher/i, "mower"],
  [/Laufband|Heimtrainer|Hantelbank/i, "fitness"],
  [/Truhe|Kiste|Koffer|Wäschekorb/i, "trunk"],
  [/Teppich/i, "rug"],
  [/Umzugskarton/i, "box"],
];

const kindOf = (name: string): Kind => KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? "trunk";

/** Plan footprint of each symbol (width along the wall × depth into the room) and where it goes. */
type Place = "wall" | "free";
const PLAN: Record<Kind, [number, number, Place]> = {
  bedDouble: [46, 58, "wall"], bedSingle: [28, 56, "wall"], bunk: [28, 56, "wall"], cot: [22, 36, "wall"],
  sofa: [60, 24, "wall"], corner: [60, 44, "wall"], armchair: [22, 22, "free"], wardrobe: [50, 16, "wall"],
  dresser: [34, 14, "wall"], nightstand: [12, 12, "wall"], coffeeTable: [30, 18, "free"], shelf: [34, 10, "wall"], wallUnit: [70, 16, "wall"], cabinet: [26, 14, "wall"],
  kitchen: [92, 18, "wall"], fridge: [18, 18, "wall"], washer: [18, 18, "wall"], stove: [18, 18, "wall"],
  dining: [46, 38, "free"], chair: [12, 12, "free"], desk: [40, 26, "wall"], officeChair: [14, 14, "free"],
  tv: [30, 8, "wall"], lamp: [12, 12, "free"], plant: [14, 14, "free"], mirror: [22, 4, "wall"],
  bike: [46, 14, "wall"], pram: [18, 30, "free"], gardenTable: [40, 40, "free"], gardenChair: [12, 12, "free"],
  lounger: [18, 48, "free"], umbrella: [36, 36, "free"], grill: [14, 14, "free"], mower: [16, 26, "free"],
  fitness: [20, 46, "free"], trunk: [22, 14, "free"], box: [30, 20, "free"], rug: [0, 0, "free"], skip: [0, 0, "free"],
};

const OUTSIDE = new Set(["balcony", "garden"]);
const TILED = new Set(["bathroom", "wc", "kitchen", "utility"]);
const INK = "#1f2a35";
const FILL = "#eaf1f8";
const MARK = "#d71635";
const FAINT = "#e6eaee";
/** The inside of the room. */
const X0 = 14;
const Y0 = 14;
const IW = 212;
const IH = 122;
const DOOR = 24;

const line = { fill: "none", stroke: INK, strokeWidth: 1.1, vectorEffect: "non-scaling-stroke" as const, strokeLinejoin: "round" as const };
const body = { ...line, fill: FILL };
const thin = { ...line, strokeWidth: 0.6 };
const dashed = { ...thin, strokeDasharray: "2.5 1.8" };

/** One plan symbol, drawn in its own footprint (0,0)–(w,h) with the wall along the top. */
function symbol(kind: Kind, count: number): ReactNode {
  const [w, h] = PLAN[kind];
  const bed = (pillows: number) => (
    <g>
      <rect width={w} height={h} rx={1} {...body} />
      {Array.from({ length: pillows }, (_, i) => {
        const pw = (w - 4 - (pillows - 1) * 2) / pillows;
        return <rect key={i} x={2 + i * (pw + 2)} y={2.5} width={pw} height={8} rx={2.5} {...thin} />;
      })}
      <path d={`M0 ${h * 0.34} H${w}`} {...thin} />
      <path d={`M${w * 0.55} ${h} L${w} ${h * 0.62}`} {...thin} />
      <path d={`M${w * 0.55} ${h} L${w * 0.6} ${h * 0.7} L${w} ${h * 0.62}`} {...thin} />
    </g>
  );
  switch (kind) {
    case "bedDouble":
      return bed(2);
    case "bedSingle":
      return bed(1);
    case "bunk":
      return (
        <g>
          {bed(1)}
          <rect x={3} y={3} width={w - 6} height={h - 6} {...dashed} />
          {[0.45, 0.6, 0.75].map((at) => <path key={at} d={`M${w} ${h * at} h3`} {...thin} />)}
          <path d={`M${w + 3} ${h * 0.4} V${h * 0.8}`} {...thin} />
        </g>
      );
    case "cot":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <rect x={2} y={2} width={w - 4} height={h - 4} {...thin} />
          {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M0 ${4 + i * 4.6} h2 M${w - 2} ${4 + i * 4.6} h2`} {...thin} />)}
        </g>
      );
    case "sofa":
    case "armchair": {
      const seats = kind === "sofa" ? 3 : 1;
      return (
        <g>
          <rect width={w} height={h} rx={2} {...body} />
          <path d={`M0 6 H${w} M5 6 V${h} M${w - 5} 6 V${h}`} {...thin} />
          {Array.from({ length: seats - 1 }, (_, i) => <path key={i} d={`M${5 + ((i + 1) * (w - 10)) / seats} 6 V${h - 1}`} {...thin} />)}
        </g>
      );
    }
    case "corner":
      return (
        <g>
          <path d={`M0 0 H${w} V24 H24 V${h} H0 Z`} {...body} />
          <path d={`M6 ${h} V6 H${w} M${w - 5} 6 V24 M6 ${h - 5} H24`} {...thin} />
          <path d={`M24 6 V24 H6 M${24 + (w - 29) / 2} 6 V24 M6 ${24 + (h - 24) / 2} H24`} {...thin} />
        </g>
      );
    case "wardrobe":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <path d={`M2 ${h / 2} H${w - 2}`} {...dashed} />
          {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${5 + i * 5.6} ${h / 2 - 4} l2 8`} {...thin} />)}
          <path d={`M${w / 2} ${h} V${h - 2}`} {...thin} />
        </g>
      );
    case "dresser":
    case "cabinet":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <path d={`M0 ${h - 3} H${w}`} {...thin} />
          {[1, 2].map((i) => <path key={i} d={`M${(w * i) / 3} ${h - 3} V${h}`} {...thin} />)}
        </g>
      );
    case "nightstand":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <circle cx={w / 2} cy={h / 2} r={2.6} {...thin} />
          <path d={`M${w / 2 - 4} ${h / 2} h8 M${w / 2} ${h / 2 - 4} v8`} {...thin} />
        </g>
      );
    case "wallUnit":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          {[1, 2, 3, 4].map((i) => <path key={i} d={`M${(w * i) / 5} 0 V${h}`} {...thin} />)}
          <path d={`M0 ${h - 3} H${w}`} {...thin} />
          <rect x={(w * 2) / 5 + 2} y={3} width={w / 5 - 4} height={h - 8} {...thin} />
        </g>
      );
    case "coffeeTable":
      return (
        <g>
          <rect width={w} height={h} rx={1.5} {...body} />
          <rect x={3} y={3} width={w - 6} height={h - 6} rx={1} {...thin} />
        </g>
      );
    case "shelf":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          {[1, 2, 3].map((i) => <path key={i} d={`M${(w * i) / 4} 0 V${h}`} {...thin} />)}
          <path d={`M0 0 L${w / 4} ${h} M${w / 4} 0 L${w / 2} ${h}`} {...thin} />
        </g>
      );
    case "kitchen":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <path d={`M0 ${h - 2} H${w}`} {...thin} />
          {[[8, 5], [16, 5], [8, 12], [16, 12]].map(([cx, cy]) => <circle key={`${cx}${cy}`} cx={cx} cy={cy} r={2.6} {...thin} />)}
          <path d={`M24 0 V${h - 2}`} {...thin} />
          <rect x={52} y={3} width={20} height={11} rx={2} {...thin} />
          <circle cx={62} cy={8.5} r={1} {...thin} />
          <path d={`M62 3 V1`} {...thin} />
        </g>
      );
    case "fridge":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <path d={`M2 2 H${w - 2} V${h - 2} H2 Z M2 2 L${w - 2} ${h - 2}`} {...thin} />
        </g>
      );
    case "washer":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <circle cx={w / 2} cy={h / 2} r={6} {...thin} />
          <circle cx={w / 2} cy={h / 2} r={3.4} {...thin} />
        </g>
      );
    case "stove":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          {[[5, 5], [13, 5], [5, 13], [13, 13]].map(([cx, cy]) => <circle key={`${cx}${cy}`} cx={cx} cy={cy} r={2.8} {...thin} />)}
        </g>
      );
    case "chair":
    case "gardenChair":
      return (
        <g>
          <rect width={w} height={h} rx={1.5} {...body} />
          <path d={`M1 3 H${w - 1}`} {...thin} />
        </g>
      );
    case "dining":
    case "gardenTable": {
      const round = kind === "gardenTable";
      const cx = w / 2;
      const cy = h / 2;
      const chair = (x: number, y: number, r: number) => (
        <g transform={`translate(${x} ${y}) rotate(${r})`}>
          <rect x={-4.5} y={-3.5} width={9} height={7} rx={1.2} {...body} />
          <path d={`M-4.5 -2 H4.5`} {...thin} />
        </g>
      );
      return round ? (
        <g>
          {chair(cx, 4, 0)}
          {chair(cx, h - 4, 180)}
          {chair(4, cy, -90)}
          {chair(w - 4, cy, 90)}
          <circle cx={cx} cy={cy} r={12} {...body} />
        </g>
      ) : (
        <g>
          {chair(cx - 9, 4, 0)}
          {chair(cx + 9, 4, 0)}
          {chair(cx - 9, h - 4, 180)}
          {chair(cx + 9, h - 4, 180)}
          {chair(3.5, cy, -90)}
          {chair(w - 3.5, cy, 90)}
          <rect x={7} y={8} width={w - 14} height={h - 16} {...body} />
        </g>
      );
    }
    case "desk":
      return (
        <g>
          <rect width={w} height={16} {...body} />
          <rect x={w - 12} y={1.5} width={9} height={6} {...thin} />
          <circle cx={w / 2} cy={20} r={5.5} {...body} />
          <path d={`M${w / 2 - 5} 23 q5 4 10 0`} {...thin} />
        </g>
      );
    case "officeChair":
      return (
        <g>
          <circle cx={w / 2} cy={h / 2} r={6} {...body} />
          <path d={`M${w / 2 - 6} ${h / 2 - 2} q6 -6 12 0`} {...thin} />
        </g>
      );
    case "tv":
      return (
        <g>
          <rect width={w} height={3} {...body} />
          <path d={`M${w / 2 - 6} 3 L${w / 2 - 9} ${h} H${w / 2 + 9} L${w / 2 + 6} 3`} {...body} />
        </g>
      );
    case "lamp":
      return (
        <g>
          <circle cx={6} cy={6} r={4.2} {...body} />
          <path d={`M0 6 H12 M6 0 V12`} {...thin} />
        </g>
      );
    case "plant":
      return (
        <g>
          {[0, 72, 144, 216, 288].map((r) => <ellipse key={r} cx={7} cy={3} rx={2} ry={3.4} transform={`rotate(${r} 7 7)`} {...body} />)}
          <circle cx={7} cy={7} r={2.4} {...body} />
        </g>
      );
    case "mirror":
      return (
        <g>
          <rect width={w} height={h} {...body} />
          {Array.from({ length: 6 }, (_, i) => <path key={i} d={`M${2 + i * 3.4} ${h} l3 -${h}`} {...thin} />)}
        </g>
      );
    case "bike":
      return (
        <g>
          <rect x={1} y={h / 2 - 1.2} width={14} height={2.4} rx={1.2} {...body} />
          <rect x={w - 15} y={h / 2 - 1.2} width={14} height={2.4} rx={1.2} {...body} />
          <path d={`M8 ${h / 2} H${w - 8} M${w - 12} 1 V${h - 1} M16 ${h / 2 - 2} h6 v4 h-6 z`} {...line} />
        </g>
      );
    case "pram":
      return (
        <g>
          <rect x={1} y={0} width={w - 2} height={h - 6} rx={6} {...body} />
          <path d={`M1 9 Q${w / 2} 2 ${w - 1} 9`} {...thin} />
          <path d={`M3 ${h - 6} V${h} H${w - 3} V${h - 6}`} {...line} />
        </g>
      );
    case "lounger":
      return (
        <g>
          <rect width={w} height={h} rx={1.5} {...body} />
          <path d={`M0 14 H${w}`} {...line} />
          {Array.from({ length: 6 }, (_, i) => <path key={i} d={`M2 ${18 + i * 5} H${w - 2}`} {...thin} />)}
        </g>
      );
    case "umbrella":
      return (
        <g>
          <circle cx={18} cy={18} r={17} {...dashed} />
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i * Math.PI) / 4;
            return <path key={i} d={`M18 18 L${18 + 17 * Math.cos(a)} ${18 + 17 * Math.sin(a)}`} {...thin} />;
          })}
          <circle cx={18} cy={18} r={1.6} {...body} />
        </g>
      );
    case "grill":
      return (
        <g>
          <circle cx={7} cy={7} r={6.2} {...body} />
          <path d={`M2.5 4.5 H11.5 M1.5 7 H12.5 M2.5 9.5 H11.5`} {...thin} />
        </g>
      );
    case "mower":
      return (
        <g>
          <rect width={w} height={16} rx={2} {...body} />
          <circle cx={w / 2} cy={8} r={5} {...thin} />
          <path d={`M3 16 L5 ${h} H${w - 5} L${w - 3} 16`} {...line} />
        </g>
      );
    case "fitness":
      return (
        <g>
          <rect width={w} height={h} rx={1.5} {...body} />
          <rect x={4} y={10} width={w - 8} height={h - 14} {...thin} />
          <path d={`M2 6 H${w - 2}`} {...thin} />
        </g>
      );
    case "box": {
      const shown = Math.min(6, Math.max(1, count));
      return (
        <g>
          {Array.from({ length: shown }, (_, i) => {
            const x = (i % 3) * 10;
            const y = Math.floor(i / 3) * 10;
            return (
              <g key={i}>
                <rect x={x} y={y} width={9} height={9} {...body} />
                <path d={`M${x} ${y} l9 9 M${x + 9} ${y} l-9 9`} {...thin} />
              </g>
            );
          })}
        </g>
      );
    }
    default:
      return (
        <g>
          <rect width={w} height={h} {...body} />
          <path d={`M0 3 H${w} M${w / 2 - 3} ${h} v-3 h6 v3`} {...thin} />
        </g>
      );
  }
}

interface Entry {
  kind: Kind;
  count: number;
  /** The piece's number in the legend. */
  n: number;
  label: string;
}

interface Placed {
  kind: Kind;
  count: number;
  n: number;
  label: string;
  row: "top" | "bottom" | "center";
  x: number;
  y: number;
  s: number;
  flip: boolean;
}

/**
 * Puts the pieces along the walls and in the middle of the room, shrinking the
 * whole plan until everything fits (a big set is drawn smaller, never cut).
 */
function layout(entries: Entry[], room: string): { placed: Placed[]; rug: boolean; center: [number, number, number, number] | null } {
  const reserveLeft = room === "bathroom" ? 28 : room === "wc" ? 20 : 0;
  const outside = OUTSIDE.has(room);
  const doorReserve = outside ? 0 : DOOR + 6;
  for (const s of [1.8, 1.65, 1.5, 1.4, 1.3, 1.2, 1.1, 1, 0.9, 0.8, 0.7, 0.62, 0.55, 0.48, 0.42, 0.36, 0.3]) {
    const rows = { top: [] as typeof entries, bottom: [] as typeof entries, center: [] as typeof entries };
    const used = { top: 0, bottom: 0, center: 0 };
    const avail = { top: IW - reserveLeft - 6, bottom: IW - reserveLeft - doorReserve - 6, center: IW - reserveLeft - doorReserve - 10 };
    let ok = true;
    for (const entry of entries) {
      const [w, , place] = PLAN[entry.kind];
      const order: (keyof typeof rows)[] = place === "wall" ? ["top", "bottom", "center"] : ["center", "bottom", "top"];
      const row = order.find((name) => used[name] + w * s + (rows[name].length ? 6 * s : 0) <= avail[name]);
      if (!row) {
        ok = false;
        break;
      }
      used[row] += w * s + (rows[row].length ? 6 * s : 0);
      rows[row].push(entry);
    }
    const height = (name: keyof typeof rows) => Math.max(0, ...rows[name].map((entry) => PLAN[entry.kind][1] * s));
    const topH = height("top");
    const bottomH = height("bottom");
    const centerH = height("center");
    if (!ok || topH + bottomH + centerH + (rows.center.length ? 10 : 2) > IH - 2) continue;

    const placed: Placed[] = [];
    const lay = (name: keyof typeof rows, y: (h: number) => number, flip: boolean, start: number, room_w: number) => {
      const list = rows[name];
      if (!list.length) return;
      const free = room_w - used[name];
      const gap = Math.min(14, free / (list.length + 1));
      let x = start + Math.max(0, (free - gap * (list.length - 1)) / 2);
      for (const entry of list) {
        const [w, h] = PLAN[entry.kind];
        placed.push({ ...entry, row: name, x, y: y(h * s), s, flip: flip && entry.kind !== "box" });
        x += w * s + 6 * s + gap;
      }
    };
    const left = X0 + reserveLeft + 3;
    lay("top", () => Y0, false, left, avail.top);
    lay("bottom", (h) => Y0 + IH - h, true, left, avail.bottom);
    const middle = Y0 + topH + (IH - topH - bottomH) / 2;
    lay("center", (h) => middle - h / 2, false, left + 2, avail.center);
    const centerItems = placed.filter((item) => item.row === "center");
    const center: [number, number, number, number] | null = centerItems.length
      ? [Math.min(...centerItems.map((item) => item.x)) - 8, middle - centerH / 2 - 6, used.center + 16, centerH + 12]
      : null;
    return { placed, rug: false, center };
  }
  return { placed: [], rug: false, center: null };
}

/** Fixed fittings that belong to the room, not to the set. */
function fittings(room: string): ReactNode {
  if (room === "bathroom") {
    return (
      <g>
        <rect x={X0} y={Y0} width={24} height={52} rx={2} {...body} />
        <rect x={X0 + 3} y={Y0 + 3} width={18} height={46} rx={7} {...thin} />
        <circle cx={X0 + 12} cy={Y0 + 9} r={1.2} {...thin} />
        <path d={`M${X0} ${Y0 + IH - 22} h10 a7 8 0 0 1 0 16 h-10 z`} {...body} />
        <rect x={X0} y={Y0 + IH - 25} width={5} height={22} {...body} />
      </g>
    );
  }
  if (room === "wc") {
    return (
      <g>
        <rect x={X0} y={Y0 + 6} width={5} height={16} {...body} />
        <path d={`M${X0 + 5} ${Y0 + 7} h6 a6 7 0 0 1 0 14 h-6 z`} {...body} />
      </g>
    );
  }
  return null;
}

/**
 * The legend number of each piece, in the set's own order: the number printed
 * on its symbol in the plan. A mattress lies on its bed and gets none.
 */
/** The red numbered disc that ties a symbol to its line in the legend. */
function marker(n: number, cx: number, cy: number): ReactNode {
  return (
    <g>
      <circle cx={cx} cy={cy} r={6.4} fill={MARK} stroke="#ffffff" strokeWidth={1.4} />
      <text x={cx} y={cy + 2.7} textAnchor="middle" fontSize="7.6" fontWeight="700" fill="#ffffff" fontFamily="system-ui, sans-serif">
        {n}
      </text>
    </g>
  );
}

export function pieceNumbers(pieces: SetArtPiece[]): (number | null)[] {
  let n = 0;
  return pieces.map((piece) => (kindOf(piece.name) === "skip" ? null : ++n));
}

/** The numbered list under a plan: "① Doppelbett", "② 2 × Nachttisch" … */
export function SetLegend({ pieces, className = "" }: { pieces: SetArtPiece[]; className?: string }) {
  const numbers = pieceNumbers(pieces);
  return (
    <ol className={`grid gap-x-3 gap-y-1 ${className}`}>
      {pieces.map((piece, index) => (
        <li key={`${piece.name}-${index}`} className="flex items-start gap-1.5 text-caption leading-snug text-text-heading">
          <span
            aria-hidden="true"
            className={`mt-px grid size-[18px] shrink-0 place-items-center rounded-full text-[10px] font-bold ${numbers[index] ? "bg-brand-red text-white" : "border border-border-default text-text-muted"}`}
          >
            {numbers[index] ?? "·"}
          </span>
          <span>
            {piece.count > 1 ? <b className="font-bold">{piece.count} × </b> : null}
            {piece.label ?? piece.name}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function SetArt({ room, pieces, className }: { room: string; pieces: SetArtPiece[]; className?: string }) {
  const id = useId().replace(/:/g, "");
  const outside = OUTSIDE.has(room);

  // One symbol per piece, numbered as in the legend; the bigger ones are placed first; the rug lies under the middle.
  const numbers = pieceNumbers(pieces);
  const entries: Entry[] = [];
  let rug: Entry | null = null;
  pieces.forEach((piece, index) => {
    const kind = kindOf(piece.name);
    const n = numbers[index];
    if (kind === "skip" || n === null || n === undefined) return;
    const entry = { kind, count: piece.count, n, label: piece.label ?? piece.name };
    if (kind === "rug") rug = entry;
    else entries.push(entry);
  });
  const rugEntry = rug as Entry | null;
  const area = (kind: Kind) => (kind === "box" ? -1 : PLAN[kind][0] * PLAN[kind][1]);
  entries.sort((a, b) => area(b.kind) - area(a.kind));
  const { placed, center } = layout(entries, room);

  // Where each number goes: in the middle of a big symbol; beside a small one,
  // first on the room side, never on top of another number.
  const markers: { n: number; x: number; y: number }[] = [];
  /** Each symbol's box on the plan, so a number beside one does not sit on another. */
  const boxes = placed.map((item) => {
    const [w, h] = PLAN[item.kind];
    const bw = item.kind === "box" ? (Math.min(3, item.count) * 10 - 1) * item.s : w * item.s;
    const bh = item.kind === "box" ? (item.count > 3 ? 19 : 9) * item.s : h * item.s;
    return { n: item.n, x: item.x, y: item.flip ? item.y + h * item.s - bh : item.y, w: bw, h: bh };
  });
  let current = 0;
  const clear = (x: number, y: number) =>
    boxes.every((box) => box.n === current || x < box.x - 6 || x > box.x + box.w + 6 || y < box.y - 6 || y > box.y + box.h + 6);
  const free = (x: number, y: number, inside = false) =>
    x > X0 + 4 && x < X0 + IW - 4 && y > Y0 + 4 && y < Y0 + IH - 4 && markers.every((spot) => Math.hypot(spot.x - x, spot.y - y) >= 14) && (inside || clear(x, y));
  for (const item of placed) {
    current = item.n;
    const [w, h] = PLAN[item.kind];
    const fw = w * item.s;
    const bw = item.kind === "box" ? (Math.min(3, item.count) * 10 - 1) * item.s : fw;
    const bh = item.kind === "box" ? (item.count > 3 ? 19 : 9) * item.s : h * item.s;
    const left = item.x;
    const top = item.flip ? item.y + h * item.s - bh : item.y;
    const cx = left + bw / 2;
    const cy = top + bh / 2;
    const roomSide = item.row === "bottom" ? top - 9 : top + bh + 9;
    const otherSide = item.row === "bottom" ? top + bh + 9 : top - 9;
    const spots: [number, number][] = [
      ...(Math.min(bw, bh) >= 16 ? ([[cx, cy]] as [number, number][]) : []),
      [cx, roomSide],
      [left + bw + 9, cy],
      [left - 9, cy],
      [cx, otherSide],
      [left + bw + 9, roomSide],
      [left - 9, roomSide],
    ];
    const big = Math.min(bw, bh) >= 16;
    const spot = spots.find(([x, y], index) => free(x, y, big && index === 0)) ?? spots.find(([x, y]) => free(x, y, true)) ?? spots[0]!;
    markers.push({ n: item.n, x: spot[0], y: spot[1] });
  }
  current = 0;
  if (rugEntry) {
    const [rx, ry, rw, rh] = center ?? [X0 + IW / 2 - 50, Y0 + IH / 2 - 24, 100, 48];
    const spots: [number, number][] = [[rx + 8, ry + rh - 8], [rx + rw - 8, ry + rh - 8], [rx + 8, ry + 8], [rx + rw - 8, ry + 8], [rx + rw / 2, ry + rh - 8]];
    const spot = spots.find(([x, y]) => free(x, y)) ?? spots[0]!;
    markers.push({ n: rugEntry.n, x: spot[0], y: spot[1] });
  }

  const wall = { fill: INK, stroke: "none" };
  const T = 5;
  const doorX = X0 + IW - DOOR - 3;

  return (
    <svg viewBox="0 0 240 150" className={className} role="img" aria-hidden="true" direction="ltr" style={{ direction: "ltr" }}>
      <defs>
        <pattern id={`${id}-grid`} width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M10 0 H0 V10" fill="none" stroke="#eef1f4" strokeWidth="0.5" />
        </pattern>
        <pattern id={`${id}-tile`} width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M8 0 H0 V8" fill="none" stroke={FAINT} strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect width="240" height="150" fill="#fbfcfd" />
      <rect width="240" height="150" fill={`url(#${id}-grid)`} />
      <rect x={X0} y={Y0} width={IW} height={IH} fill={TILED.has(room) ? `url(#${id}-tile)` : "#ffffff"} />

      {outside ? (
        room === "balcony" ? (
          <g>
            {/* The house wall with the balcony door; a railing round the other three sides. */}
            <rect x={X0 - T} y={Y0 - T} width={IW + 2 * T} height={T} {...wall} />
            <rect x={X0 + IW / 2 - 18} y={Y0 - T} width={36} height={T} fill="#ffffff" />
            <path d={`M${X0 + IW / 2 - 18} ${Y0 - 3.5} h20 M${X0 + IW / 2 - 2} ${Y0 - 1.5} h20`} {...line} />
            <path d={`M${X0 - 1} ${Y0} V${Y0 + IH + 1} H${X0 + IW + 1} V${Y0}`} {...line} />
            <path d={`M${X0 - 3.5} ${Y0} V${Y0 + IH + 3.5} H${X0 + IW + 3.5} V${Y0}`} {...line} />
          </g>
        ) : (
          <g>
            <rect x={X0 - 2} y={Y0 - 2} width={IW + 4} height={IH + 4} {...line} strokeDasharray="6 2 1 2" />
          </g>
        )
      ) : (
        <g>
          {/* Walls, cut open for the window (top) and the door (bottom right). */}
          <rect x={X0 - T} y={Y0 - T} width={IW + 2 * T} height={T} {...wall} />
          <rect x={X0 - T} y={Y0 + IH} width={IW + 2 * T} height={T} {...wall} />
          <rect x={X0 - T} y={Y0} width={T} height={IH} {...wall} />
          <rect x={X0 + IW} y={Y0} width={T} height={IH} {...wall} />
          {room === "cellar" || room === "storage" ? (
            <g>
              <rect x={X0 + IW / 2 - 12} y={Y0 - T} width={24} height={T} {...thin} fill="#ffffff" />
              <path d={`M${X0 + IW / 2 - 12} ${Y0 - T / 2} h24`} {...thin} />
            </g>
          ) : room === "garage" ? null : (
            <g>
              <rect x={X0 + IW / 2 - 26} y={Y0 - T} width={52} height={T} {...thin} fill="#ffffff" />
              <path d={`M${X0 + IW / 2 - 26} ${Y0 - T + 1.7} h52 M${X0 + IW / 2 - 26} ${Y0 - 1.7} h52`} {...thin} />
            </g>
          )}
          {room === "garage" ? (
            <g>
              {/* The garage door across the bottom wall. */}
              <rect x={X0 + 30} y={Y0 + IH} width={IW - 60} height={T} fill="#ffffff" />
              <path d={`M${X0 + 30} ${Y0 + IH + T / 2} H${X0 + IW - 30}`} {...dashed} />
              <path d={`M${X0 + 30} ${Y0 + IH} V${Y0 + IH + T} M${X0 + IW - 30} ${Y0 + IH} V${Y0 + IH + T}`} {...line} />
            </g>
          ) : (
            <g>
              <rect x={doorX} y={Y0 + IH - 0.5} width={DOOR} height={T + 1} fill="#ffffff" />
              <path d={`M${doorX + DOOR} ${Y0 + IH} V${Y0 + IH - DOOR}`} {...line} />
              <path d={`M${doorX + DOOR} ${Y0 + IH - DOOR} A${DOOR} ${DOOR} 0 0 0 ${doorX} ${Y0 + IH}`} {...dashed} />
            </g>
          )}
          {room === "attic" ? <path d={`M${X0} ${Y0 + 16} H${X0 + IW}`} {...thin} strokeDasharray="8 2 1.5 2" /> : null}
        </g>
      )}

      {rugEntry
        ? (() => {
            const [rx, ry, rw, rh] = center ?? [X0 + IW / 2 - 50, Y0 + IH / 2 - 24, 100, 48];
            return (
              <g>
                <title>{rugEntry.label}</title>
                <rect x={rx} y={ry} width={rw} height={rh} rx={1} {...dashed} fill="#fbf3e8" />
              </g>
            );
          })()
        : null}
      {fittings(room)}

      {placed.map((item) => {
        const [w, h] = PLAN[item.kind];
        const sw = w * item.s;
        const sh = h * item.s;
        const transform = item.flip
          ? `translate(${item.x + sw} ${item.y + sh}) scale(${item.s}) rotate(180)`
          : `translate(${item.x} ${item.y}) scale(${item.s})`;
        return (
          <g key={item.n}>
            <title>{item.count > 1 ? `${item.count} × ${item.label}` : item.label}</title>
            <g transform={transform}>{symbol(item.kind, item.count)}</g>
          </g>
        );
      })}
      {/* The numbers last, so no symbol covers one. */}
      {markers.map((spot) => (
        <g key={`n${spot.n}`}>{marker(spot.n, spot.x, spot.y)}</g>
      ))}
    </svg>
  );
}
