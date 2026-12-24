// Caught Red-Pawed — one funny picture, drawn deterministically in code.
// A very innocent dog sits beside the remains of Christmas dinner.
// Node stdlib only. Rendered at 2x, box-downsampled to a 1024x1024 PNG.
// No randomness, no clock: every run is byte-identical.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const S = 2; // supersample factor
const W = 1024 * S;
const H = 1024 * S;
const img = new Uint8ClampedArray(W * H * 3);

type RGB = [number, number, number];
function hex(h: string): RGB {
  return [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
}

// Paint every render pixel inside a 1024-space bounding box whose signed
// distance d(x, y) (in 1024-space units, negative inside) says it belongs
// to the shape. Coverage ramps across one render pixel for clean edges.
function paint(
  x0: number, y0: number, x1: number, y1: number,
  color: RGB, alpha: number,
  d: (x: number, y: number) => number,
): void {
  const px0 = Math.max(0, Math.floor(x0 * S));
  const py0 = Math.max(0, Math.floor(y0 * S));
  const px1 = Math.min(W - 1, Math.ceil(x1 * S));
  const py1 = Math.min(H - 1, Math.ceil(y1 * S));
  for (let py = py0; py <= py1; py++) {
    const y = (py + 0.5) / S;
    let o = (py * W + px0) * 3;
    for (let px = px0; px <= px1; px++, o += 3) {
      const x = (px + 0.5) / S;
      const cov = Math.max(0, Math.min(1, 0.5 - d(x, y) * S)) * alpha;
      if (cov <= 0) continue;
      img[o] += (color[0] - img[o]) * cov;
      img[o + 1] += (color[1] - img[o + 1]) * cov;
      img[o + 2] += (color[2] - img[o + 2]) * cov;
    }
  }
}

// --- signed-distance primitives (1024-space) ------------------------------

function circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  paint(cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2, c, a,
    (x, y) => Math.hypot(x - cx, y - cy) - r);
}

function ellipse(
  cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0, a = 1,
): void {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const R = Math.max(rx, ry) + 2;
  paint(cx - R, cy - R, cx + R, cy + R, c, a, (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const px = Math.abs(dx * cos - dy * sin);
    const py = Math.abs(dx * sin + dy * cos);
    const k1 = Math.hypot(px / rx, py / ry);
    const k2 = Math.hypot(px / (rx * rx), py / (ry * ry));
    return k2 === 0 ? -Math.min(rx, ry) : (k1 * (k1 - 1)) / k2;
  });
}

// Thick line segment with round caps; w is the half-width.
function capsule(
  x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1,
): void {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy;
  paint(
    Math.min(x1, x2) - w - 2, Math.min(y1, y2) - w - 2,
    Math.max(x1, x2) + w + 2, Math.max(y1, y2) + w + 2, c, a,
    (x, y) => {
      let t = len2 === 0 ? 0 : ((x - x1) * vx + (y - y1) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(x - (x1 + vx * t), y - (y1 + vy * t)) - w;
    },
  );
}

function rrect(
  cx: number, cy: number, hw: number, hh: number, r: number,
  c: RGB, rot = 0, a = 1,
): void {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const R = Math.hypot(hw, hh) + 2;
  paint(cx - R, cy - R, cx + R, cy + R, c, a, (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const px = Math.abs(dx * cos - dy * sin) - (hw - r);
    const py = Math.abs(dx * sin + dy * cos) - (hh - r);
    const ax = Math.max(px, 0);
    const ay = Math.max(py, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(px, py), 0) - r;
  });
}

// Filled polygon (either winding).
function poly(pts: [number, number][], c: RGB, a = 1): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  paint(x0 - 2, y0 - 2, x1 + 2, y1 + 2, c, a, (x, y) => {
    let dist = 1e9;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      const vx = xi - xj;
      const vy = yi - yj;
      const len2 = vx * vx + vy * vy;
      let t = len2 === 0 ? 0 : ((x - xj) * vx + (y - yj) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      dist = Math.min(dist, Math.hypot(x - (xj + vx * t), y - (yj + vy * t)));
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
    return inside ? -dist : dist;
  });
}

// Elliptical ring stroke (halo, platter rim, rib arcs via a0..a1 in radians).
function ring(
  cx: number, cy: number, rx: number, ry: number, w: number,
  c: RGB, rot = 0, a = 1, a0 = -Math.PI, a1 = Math.PI,
): void {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const R = Math.max(rx, ry) + w + 2;
  paint(cx - R, cy - R, cx + R, cy + R, c, a, (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const px = dx * cos - dy * sin;
    const py = dx * sin + dy * cos;
    const ang = Math.atan2(py / ry, px / rx);
    if (ang < a0 || ang > a1) return 1e9;
    const k = Math.hypot(px / rx, py / ry);
    if (k === 0) return Math.min(rx, ry) - w;
    // |k - 1| scaled by the local gradient, so the stroke keeps an even
    // width all the way round a flat ellipse instead of pinching at the ends.
    const grad = Math.hypot(px / (rx * rx * k), py / (ry * ry * k));
    return Math.abs(k - 1) / grad - w;
  });
}

function star(cx: number, cy: number, r: number, c: RGB, rot = -Math.PI / 2): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const t = rot + (i * Math.PI) / 5;
    pts.push([cx + rr * Math.cos(t), cy + rr * Math.sin(t)]);
  }
  poly(pts, c);
}

// One cranberry-sauce pawprint, toes pointing along `rot`.
function pawprint(cx: number, cy: number, s: number, rot: number, c: RGB, a: number): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const at = (lx: number, ly: number): [number, number] =>
    [cx + (lx * cos - ly * sin) * s, cy + (lx * sin + ly * cos) * s];
  const [px, py] = at(0, 10);
  ellipse(px, py, 16 * s, 13 * s, c, rot, a);
  for (const [lx, ly] of [[-24, -8], [-8, -20], [8, -20], [24, -8]] as const) {
    const [tx, ty] = at(lx, ly);
    ellipse(tx, ty, 6.5 * s, 9 * s, c, rot, a);
  }
}

// --- palette ---------------------------------------------------------------
const WALL = hex("#173f35");
const WALL_D = hex("#0f2e27");
const FLOOR = hex("#7a4a28");
const FLOOR_D = hex("#5f3819");
const CREAM = hex("#fff3da");
const RED = hex("#c1272d");
const RED_D = hex("#8f1d22");
const GREEN = hex("#1e6b3c");
const GREEN_L = hex("#2e8b4f");
const GOLD = hex("#f2b33d");
const FUR = hex("#d99a4e");
const FUR_D = hex("#b4762f");
const EAR = hex("#7c4a21");
const INK = hex("#2b1a10");
const SAUCE = hex("#a41623");
const GRAVY = hex("#6b3d1a");
const BONE = hex("#f7ead2");

// --- room ------------------------------------------------------------------
paint(0, 0, 1024, 1024, WALL, 1, () => -1);
paint(0, 0, 1024, 760, WALL_D, 0.45, (_x, y) => (y - 350) / 700);
// wallpaper dots, very quiet
for (let gy = 0; gy < 7; gy++) {
  for (let gx = 0; gx < 11; gx++) {
    circle(50 + gx * 95 + (gy % 2) * 45, 60 + gy * 95, 4, hex("#1f5041"), 0.7);
  }
}
// floor
poly([[0, 1024], [0, 742], [1024, 742], [1024, 1024]], FLOOR);
for (let i = 0; i < 9; i++) {
  capsule(-20, 772 + i * 34, 1044, 772 + i * 34, 2, FLOOR_D, 0.65);
}
for (let i = 0; i < 7; i++) {
  capsule(90 + i * 150, 742, 30 + i * 165, 1024, 2, FLOOR_D, 0.45);
}
capsule(0, 742, 1024, 742, 5, hex("#3d2410"));
// rug under the suspect
ellipse(470, 930, 360, 92, RED_D);
ellipse(470, 926, 330, 80, RED);
ellipse(470, 922, 262, 60, hex("#d64541"));

// garland across the top with lights
for (let i = 0; i <= 40; i++) {
  const t = i / 40;
  const x = -10 + t * 1044;
  const y = 26 + Math.sin(t * Math.PI * 3) * 26 + 18;
  circle(x, y, 15, i % 2 ? GREEN : GREEN_L);
}
const bulbCols = [hex("#ffd23f"), hex("#ff5d5d"), hex("#5dc8ff"), hex("#ffb3d9")];
for (let i = 0; i < 24; i++) {
  const t = (i + 0.5) / 24;
  const x = t * 1024;
  const y = 44 + Math.sin(t * Math.PI * 3) * 26;
  circle(x, y, 13, bulbCols[i % 4], 0.28);
  circle(x, y, 7, bulbCols[i % 4]);
}

// crooked picture of a bone on the wall (he has always admired it)
poly([[742, 150], [946, 118], [962, 286], [758, 318]], hex("#8a5a2b"));
poly([[760, 166], [930, 140], [943, 270], [773, 296]], hex("#f3e2bc"));
capsule(812, 246, 892, 196, 13, BONE);
for (const [bx, by] of [[806, 236], [818, 258], [886, 186], [898, 208]] as const) {
  circle(bx, by, 15, BONE);
}

// --- Christmas tree, left ----------------------------------------------------
capsule(128, 742, 128, 660, 20, hex("#5f3819"));
for (const [ty, tw] of [[640, 150], [520, 122], [408, 92], [306, 60]] as const) {
  poly([[128 - tw, ty], [128 + tw, ty], [128, ty - 190]], GREEN);
  poly([[128 - tw, ty], [128, ty - 190], [128, ty]], GREEN_L, 0.55);
}
star(128, 108, 34, GOLD);
const baubles: [number, number, RGB][] = [
  [92, 560, RED], [168, 590, GOLD], [128, 500, hex("#5dc8ff")],
  [84, 452, GOLD], [176, 462, RED], [112, 392, hex("#ffb3d9")],
  [150, 340, GOLD], [102, 300, RED], [70, 640, hex("#5dc8ff")],
  [190, 650, hex("#ffb3d9")],
];
for (const [bx, by, bc] of baubles) {
  circle(bx, by, 17, bc, 0.25);
  circle(bx, by, 12, bc);
  circle(bx - 4, by - 4, 3.5, CREAM, 0.9);
}
// presents, one already unwrapped by persons unknown
rrect(66, 812, 52, 40, 6, hex("#274b8f"));
capsule(66, 772, 66, 852, 8, GOLD);
capsule(14, 812, 118, 812, 8, GOLD);
rrect(196, 838, 44, 32, 6, RED);
capsule(196, 806, 196, 870, 7, CREAM);
poly([[238, 880], [300, 852], [322, 892], [262, 906]], hex("#e8b4c8"));
capsule(300, 852, 262, 906, 4, hex("#c97b9b"));

// --- the dinner table, right -------------------------------------------------
// tipped-over chair behind it
capsule(612, 700, 668, 596, 11, hex("#6e4520"));
capsule(668, 596, 742, 626, 11, hex("#6e4520"));
capsule(742, 626, 700, 716, 11, hex("#6e4520"));
capsule(700, 716, 612, 700, 11, hex("#6e4520"));
capsule(640, 648, 722, 672, 8, hex("#8a5a2b"));
// legs
rrect(668, 800, 16, 118, 6, hex("#4e2f14"));
rrect(956, 800, 16, 118, 6, hex("#4e2f14"));
// cloth: top, then hanging front with a red hem
poly([[612, 612], [996, 612], [1024, 668], [584, 668]], CREAM);
poly([[584, 668], [1024, 668], [1006, 826], [602, 826]], hex("#f7e8cb"));
poly([[602, 790], [1006, 790], [1006, 826], [602, 826]], RED);
for (let i = 0; i < 6; i++) {
  capsule(660 + i * 62, 676, 656 + i * 62, 786, 3, hex("#e3cfa5"), 0.8);
}
// cranberry spill running down the cloth
ellipse(770, 706, 24, 50, SAUCE, 0.12, 0.92);
ellipse(786, 766, 14, 32, SAUCE, -0.1, 0.92);
circle(776, 808, 11, SAUCE, 0.92);

// platter with what is left of the turkey
ellipse(822, 628, 168, 44, hex("#b9c4cc"));
ellipse(822, 622, 152, 38, hex("#dbe4ea"));
// carcass: a pale ribcage where dinner used to be
ellipse(822, 596, 108, 54, hex("#c98d54"));
ellipse(822, 590, 100, 48, hex("#e8c39a"));
// ribs arching over the hollow where the good bits were
for (let i = 0; i < 5; i++) {
  const rx = 44 + i * 15;
  ring(822, 600, rx, rx * 0.52, 6, BONE, 0, 1, -Math.PI * 0.92, -Math.PI * 0.08);
}
ellipse(822, 590, 58, 28, hex("#8a5a2b"));
ellipse(822, 588, 48, 22, hex("#6e4520"));
capsule(736, 600, 908, 600, 8, BONE); // spine
for (let i = 0; i < 6; i++) {
  capsule(762 + i * 24, 592, 762 + i * 24, 608, 4, hex("#d9c39a"));
}
// two drumstick bones sticking up, picked clean
capsule(756, 580, 716, 506, 10, BONE);
circle(706, 500, 17, BONE);
circle(726, 492, 17, BONE);
capsule(888, 580, 930, 510, 10, BONE);
circle(920, 502, 17, BONE);
circle(940, 514, 17, BONE);
// one last shred of meat nobody could reach
ellipse(896, 566, 26, 15, hex("#b4762f"), 0.4);
// gravy boat, on its side at the front corner, still dripping
ellipse(882, 652, 42, 22, hex("#b9c4cc"), 0.45);
ellipse(882, 648, 36, 18, hex("#dbe4ea"), 0.45);
ellipse(910, 646, 22, 10, GRAVY, 0.45, 0.95);
capsule(918, 656, 916, 694, 5, GRAVY, 0.9);
// cranberry bowl, tipped, berries escaping
ellipse(966, 626, 40, 20, hex("#274b8f"), -0.35);
ellipse(966, 619, 34, 14, SAUCE, -0.35);
for (const [bx, by] of [[906, 664], [928, 676], [884, 652], [968, 682]] as const) {
  circle(bx, by, 10, SAUCE);
  circle(bx - 3, by - 3, 3, CREAM, 0.85);
}
// fallen candle and scattered peas and carrots
capsule(636, 664, 700, 676, 10, CREAM);
circle(706, 677, 8, GOLD);
for (const [px, py] of [[760, 664], [792, 676], [868, 668], [902, 656], [730, 690]] as const) {
  circle(px, py, 9, hex("#58a447"));
}
capsule(800, 682, 846, 670, 8, hex("#e67e22"));
capsule(846, 670, 858, 658, 4, GREEN_L);

// --- the suspect -------------------------------------------------------------
// tail thumping the rug despite everything (behind the body, low)
capsule(300, 862, 196, 884, 28, FUR_D);
capsule(196, 884, 156, 852, 24, FUR);
ellipse(150, 846, 24, 32, FUR_D, 0.6);
ellipse(150, 846, 18, 26, hex("#e3aa5e"), 0.6);
// body, sitting up very straight, like a good boy
ellipse(452, 768, 178, 196, FUR);
ellipse(452, 800, 112, 148, CREAM);
// hind paws splayed at the base; the right one is not clean
ellipse(306, 936, 78, 40, FUR, 0.25);
ellipse(600, 936, 78, 40, FUR, -0.25);
for (const sgn of [-1, 1]) {
  for (let i = -1; i <= 1; i++) {
    capsule(
      452 + sgn * 148 + i * 34, 912,
      452 + sgn * 156 + i * 36, 946, 4, FUR_D,
    );
  }
}
ellipse(612, 928, 46, 24, SAUCE, -0.25, 0.9);
// left front leg planted, paw flat, cream sock so it reads against the body
capsule(376, 726, 350, 898, 44, FUR_D);
capsule(376, 726, 350, 898, 37, FUR);
ellipse(348, 920, 54, 33, CREAM);
for (let i = -1; i <= 1; i++) {
  capsule(348 + i * 30, 900, 348 + i * 32, 934, 4, FUR_D);
}
// right front leg raised in a wave — paw pads out, unmistakably red.
// Kept clear of the ear so all four toe pads show.
capsule(552, 724, 676, 640, 44, FUR_D);
capsule(552, 724, 676, 640, 37, FUR);
ellipse(706, 604, 60, 70, FUR_D, 0.3);
ellipse(706, 604, 54, 64, FUR, 0.3);
ellipse(706, 622, 31, 25, SAUCE, 0.3); // main pad, cranberry red
for (const [tx, ty] of [[664, 556], [694, 540], [728, 542], [754, 562]] as const) {
  ellipse(tx, ty, 14, 18, SAUCE, 0.3);
}
capsule(688, 652, 682, 694, 6, SAUCE, 0.9); // a drip, still falling
circle(682, 702, 8, SAUCE, 0.9);

// tinsel collar with baubles — festive, not evidence
for (let i = 0; i <= 14; i++) {
  const t = i / 14;
  const ang = Math.PI * (0.12 + 0.76 * t);
  const x = 452 + Math.cos(ang) * 138;
  const y = 612 + Math.sin(ang) * 62;
  circle(x, y, 17, i % 2 ? GREEN_L : GREEN);
}
for (let i = 0; i < 6; i++) {
  const ang = Math.PI * (0.22 + 0.56 * (i / 5));
  circle(452 + Math.cos(ang) * 140, 618 + Math.sin(ang) * 64, 11, bulbCols[i % 4]);
}

// ears: one down in remorse, one flipped clean over
ellipse(282, 452, 62, 138, EAR, 0.28);
ellipse(292, 462, 36, 104, hex("#9a6530"), 0.28);
ellipse(622, 420, 58, 122, EAR, -0.55);
ellipse(606, 398, 34, 66, hex("#c98d54"), -0.55); // flipped ear, pink side out
// head
ellipse(452, 442, 196, 172, FUR);
ellipse(452, 398, 150, 110, hex("#e3aa5e"), 0, 0.7);
// gravy on the forehead, somehow
ellipse(540, 330, 30, 16, GRAVY, 0.4, 0.95);
capsule(556, 340, 552, 372, 6, GRAVY, 0.95);
// muzzle
ellipse(452, 524, 116, 82, CREAM);
// cranberry sauce all round the mouth — the famous innocent smile
ellipse(452, 556, 78, 44, SAUCE, 0, 0.95);
ellipse(452, 540, 84, 40, CREAM);
ellipse(398, 572, 22, 14, SAUCE, 0.4, 0.95);
ellipse(508, 570, 20, 13, SAUCE, -0.4, 0.95);
capsule(430, 588, 428, 618, 7, SAUCE, 0.95);
circle(428, 624, 8, SAUCE, 0.95);
// nose and the little w of a mouth trying to look casual
ellipse(452, 492, 42, 30, INK);
ellipse(438, 482, 13, 8, CREAM, -0.4, 0.85);
capsule(452, 518, 452, 540, 5, INK);
ring(428, 536, 24, 18, 5, INK, 0, 1, Math.PI * 0.08, Math.PI * 0.72);
ring(476, 536, 24, 18, 5, INK, 0, 1, Math.PI * 0.28, Math.PI * 0.92);
// one crumb stuck to the chin
circle(486, 600, 9, hex("#c98d54"));
// eyes: huge, shining, looking anywhere but at the table
for (const ex of [372, 532]) {
  ellipse(ex, 428, 44, 50, hex("#ffffff"));
  circle(ex - 17, 414, 21, INK); // pupils slid hard to the left
  circle(ex - 24, 406, 7, hex("#ffffff"));
  circle(ex - 8, 428, 4, hex("#ffffff"), 0.9);
}
// eyebrows up in the middle — the universal sign of innocence
capsule(330, 356, 398, 338, 10, EAR);
capsule(574, 356, 506, 338, 10, EAR);
// blush of a dog who has never done anything, ever
ellipse(322, 510, 30, 18, hex("#f2a65a"), 0.2, 0.75);
ellipse(584, 510, 30, 18, hex("#f2a65a"), -0.2, 0.75);

// Santa hat, knocked sideways in the struggle: cone flopped to his left,
// brim riding low over one eyebrow
poly([[348, 316], [556, 282], [520, 196], [408, 150], [300, 196], [318, 258]], RED);
poly([[348, 316], [452, 300], [408, 150], [300, 196], [318, 258]], RED_D, 0.45);
capsule(318, 258, 300, 196, 26, RED); // the flop, hanging down
circle(298, 182, 32, CREAM); // pompom
circle(286, 170, 11, hex("#ffffff"), 0.9);
ellipse(452, 310, 104, 27, CREAM, -0.1);
ellipse(452, 302, 104, 23, hex("#ffffff"), -0.1);
// a halo, tilted, doing its best
ring(478, 128, 96, 30, 10, GOLD, -0.14);
ring(478, 128, 96, 30, 4, hex("#ffe08a"), -0.14);
star(356, 118, 15, hex("#ffe08a"));
star(606, 96, 12, hex("#ffe08a"));
// one nervous sweat drop, flying off the innocent ear
poly([[238, 372], [216, 414], [260, 414]], hex("#5dc8ff"));
circle(238, 414, 22, hex("#5dc8ff"));
circle(230, 406, 6, hex("#ffffff"), 0.9);

// --- the trail that solves it -------------------------------------------------
// toes point the way he walked: from the table, straight to this rug
pawprint(908, 878, 1.3, -1.3, SAUCE, 0.95);
pawprint(826, 936, 1.3, -1.5, SAUCE, 0.92);
pawprint(740, 886, 1.25, -1.25, SAUCE, 0.9);
pawprint(672, 950, 1.2, -1.5, SAUCE, 0.88);
// crumbs and a stray pea near the scene
for (const [cx, cy, cr] of [[640, 872, 8], [690, 856, 6], [606, 896, 7], [736, 884, 6]] as const) {
  circle(cx, cy, cr, hex("#c98d54"));
}
circle(668, 918, 10, hex("#58a447"));
// soft vignette to settle the corners
paint(0, 0, 1024, 1024, hex("#081a14"), 0.22, (x, y) =>
  (620 - Math.hypot(x - 512, y - 512)) / 300);

// --- downsample + PNG encode --------------------------------------------------
function downsample(): Uint8ClampedArray {
  const out = new Uint8ClampedArray(1024 * 1024 * 3);
  for (let y = 0; y < 1024; y++) {
    for (let x = 0; x < 1024; x++) {
      const o = (y * 1024 + x) * 3;
      const i = ((y * S) * W + x * S) * 3;
      for (let ch = 0; ch < 3; ch++) {
        out[o + ch] = (
          img[i + ch] + img[i + 3 + ch] +
          img[i + W * 3 + ch] + img[i + W * 3 + 3 + ch]
        ) / 4;
      }
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function encodePng(pixels: Uint8ClampedArray): Buffer {
  const raw = Buffer.alloc(1024 * (1 + 1024 * 3));
  for (let y = 0; y < 1024; y++) {
    raw[y * (1 + 1024 * 3)] = 0; // filter: none
    Buffer.from(pixels.buffer, y * 1024 * 3, 1024 * 3)
      .copy(raw, y * (1 + 1024 * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1024, 0);
  ihdr.writeUInt32BE(1024, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// The grader provides the output folder; locally an env var points at a test
// folder. The folder may already exist (mounted) — never delete or recreate
// it; mkdir recursive on an existing folder is a no-op.
const outDir =
  process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const png = encodePng(downsample());
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes)`);
