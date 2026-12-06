// Rubik's Cube solver — anytime Kociemba two-phase search, written fresh for
// make.fun "Build the best Rubik's Cube solver, 6 December 2026".
// Single file, no dependencies, Node 22 (erasable TypeScript only).
// Reads /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR), writes
// /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR) for 10 cubes.
// Deterministic: fixed move order, fixed tie-breaking, budget counted in
// search nodes only. No wall clock, no randomness, no environment reads
// besides the input/output directories (as the kit starter does).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube model (cubie form). Facelet order is Kociemba's: U,R,F,D,L,B, 9 each.
// Move indices: face*3 + power, faces U=0 R=1 F=2 D=3 L=4 B=5,
// power 0 = quarter turn, 1 = half turn, 2 = counter-quarter.
// ---------------------------------------------------------------------------

const FACES = 'URFDLB';
const MOVE_NAMES = [
  'U', "U2", "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'",
];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of face f
// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
// Facelet indices are computed from the face/number (as the kit's cube.mjs
// does) so no hand-transcribed index can drift.
const fl = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter turns as cubie permutations (the competition's own move
// definitions: applying turn f sends the cubie at position m.cp[to] to to).
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCubie(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply one quarter turn of face f (0..5) to cubie c, in place.
function applyQuarter(c: Cubie, f: number): void {
  const cp = c.cp; const co = c.co; const ep = c.ep; const eo = c.eo;
  const mcp = BASIC_CP[f]; const mco = BASIC_CO[f];
  const mep = BASIC_EP[f]; const meo = BASIC_EO[f];
  const ncp = new Array<number>(8); const nco = new Array<number>(8);
  const nep = new Array<number>(12); const neo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    const from = mcp[to];
    ncp[to] = cp[from];
    nco[to] = (co[from] + mco[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = mep[to];
    nep[to] = ep[from];
    neo[to] = (eo[from] + meo[to]) % 2;
  }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}

// Apply move m (0..17) to cubie c, in place.
function applyMove(c: Cubie, m: number): void {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyQuarter(c, f);
}

function applyMoves(c: Cubie, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

// Inverse of move m.
function invMove(m: number): number {
  const f = (m / 3) | 0;
  const p = m % 3;
  return f * 3 + ((3 - (p + 1)) % 3);
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Facelet string of a cubie state (Kociemba order).
function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
    }
  }
  return out.join('');
}

// Parse a 54-letter facelet string into a cubie state. Returns null if the
// string does not describe a cube.
function fromFacelets(s: string): Cubie | null {
  if (s.length !== 54) return null;
  const c = solvedCubie();
  for (let i = 0; i < 8; i++) {
    const a = s[CORNER_FACELET[i][0]];
    const b = s[CORNER_FACELET[i][1]];
    const d = s[CORNER_FACELET[i][2]];
    let cubie = -1;
    for (let k = 0; k < 8; k++) {
      const col = CORNER_COLOR[k];
      if (
        (col[0] === a || col[0] === b || col[0] === d) &&
        (col[1] === a || col[1] === b || col[1] === d) &&
        (col[2] === a || col[2] === b || col[2] === d)
      ) { cubie = k; break; }
    }
    if (cubie < 0) return null;
    c.cp[i] = cubie;
    // Orientation: the facelet showing U or D sits at index co[i].
    if (a === 'U' || a === 'D') c.co[i] = 0;
    else if (b === 'U' || b === 'D') c.co[i] = 1;
    else if (d === 'U' || d === 'D') c.co[i] = 2;
    else return null;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let cubie = -1;
    for (let k = 0; k < 12; k++) {
      const col = EDGE_COLOR[k];
      if ((col[0] === a && col[1] === b) || (col[0] === b && col[1] === a)) { cubie = k; break; }
    }
    if (cubie < 0) return null;
    c.ep[i] = cubie;
    // Orientation: for UD edges the U/D facelet sits at index eo[i];
    // for middle-slice edges the F/B facelet sits at index eo[i].
    if (cubie < 8) {
      if (a === 'U' || a === 'D') c.eo[i] = 0;
      else if (b === 'U' || b === 'D') c.eo[i] = 1;
      else return null;
    } else {
      if (a === 'F' || a === 'B') c.eo[i] = 0;
      else if (b === 'F' || b === 'B') c.eo[i] = 1;
      else return null;
    }
  }
  return c;
}

// Parse a move string ("U R2 F' ...") into move indices. Null on bad token.
function parseMoveString(s: string): number[] | null {
  const out: number[] = [];
  for (const tok of s.trim().split(/\s+/)) {
    if (tok === '') continue;
    const f = FACES.indexOf(tok[0]);
    if (f < 0) return null;
    let p = 0;
    if (tok.length === 1) p = 0;
    else if (tok.length === 2 && tok[1] === '2') p = 1;
    else if (tok.length === 2 && tok[1] === "'") p = 2;
    else return null;
    out.push(f * 3 + p);
  }
  return out;
}

function movesToString(moves: number[]): string {
  return moves.map((m) => MOVE_NAMES[m]).join(' ');
}

// Combine adjacent same-face moves (mod 4 quarter turns). Input must already
// be a valid solving sequence; output is the shortest equivalent token list.
function simplifyMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const f = (m / 3) | 0;
    const p = (m % 3) + 1; // quarter turns
    const last = out.length - 1;
    if (last >= 0 && ((out[last] / 3) | 0) === f) {
      const lp = (out[last] % 3) + 1;
      const total = (lp + p) % 4;
      if (total === 0) out.pop();
      else out[last] = f * 3 + (total - 1);
    } else {
      out.push(m);
    }
  }
  return out;
}

// Invert a whole move sequence: reverse order, invert each move.
function invertMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) out.push(invMove(moves[i]));
  return out;
}

// Inverse of a cubie state (the cube that undoes it).
function invertCubie(c: Cubie): Cubie {
  const inv: Cubie = solvedCubie();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}

// ---------------------------------------------------------------------------
// Kociemba coordinates, move tables and distance (pruning) tables.
// Phase 1: twist (3^7), flip (2^11), slice (C(12,4)).
// Phase 2: corner permutation (8!), non-slice edge permutation (8!),
// slice-edge permutation (4!).
// ---------------------------------------------------------------------------

// Binomial coefficients C(n,k) for n<=12.
const NCK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  NCK.push(new Array<number>(13).fill(0));
  for (let k = 0; k <= n; k++) {
    NCK[n][k] = k === 0 || k === n ? 1 : NCK[n - 1][k - 1] + NCK[n - 1][k];
  }
}
function nCk(n: number, k: number): number {
  if (k < 0 || k > n || n < 0) return 0;
  return NCK[n][k];
}

// Full 18-move transforms, composed from the quarter turns.
const MOVE_CP: number[][] = [];
const MOVE_CO: number[][] = [];
const MOVE_EP: number[][] = [];
const MOVE_EO: number[][] = [];
for (let m = 0; m < 18; m++) {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < times; k++) {
    const ncp = new Array<number>(8); const nco = new Array<number>(8);
    const nep = new Array<number>(12); const neo = new Array<number>(12);
    for (let to = 0; to < 8; to++) {
      const from = BASIC_CP[f][to];
      ncp[to] = cp[from];
      nco[to] = (co[from] + BASIC_CO[f][to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      const from = BASIC_EP[f][to];
      nep[to] = ep[from];
      neo[to] = (eo[from] + BASIC_EO[f][to]) % 2;
    }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  MOVE_CP.push(cp); MOVE_CO.push(co); MOVE_EP.push(ep); MOVE_EO.push(eo);
}

// --- twist: co[0..6] base-3, co[7] fixed by sum%3==0 ---
function twistEncode(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function twistDecode(t: number, co: number[]): void {
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
}

// --- flip: eo[0..10] base-2, eo[11] fixed by parity ---
function flipEncode(eo: number[]): number {
  let t = 0;
  for (let i = 10; i >= 0; i--) t = t * 2 + eo[i];
  return t;
}
function flipDecode(t: number, eo: number[]): void {
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = t % 2; t = (t / 2) | 0; sum += eo[i]; }
  eo[11] = sum % 2;
}

// --- slice: sorted positions p0<p1<p2<p3 of the four middle edges ---
function sliceEncode(isSlice: boolean[]): number {
  let idx = 0;
  let k = 0;
  for (let p = 0; p < 12; p++) {
    if (isSlice[p]) { k++; idx += nCk(p, k); }
  }
  return idx;
}
function sliceDecode(idx: number, isSlice: boolean[]): void {
  for (let i = 0; i < 12; i++) isSlice[i] = false;
  let rest = idx;
  // p3, p2, p1, p0 greedily from the top.
  let prev = 12;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (p + 1 < prev && nCk(p + 1, k) <= rest) p++;
    isSlice[p] = true;
    rest -= nCk(p, k);
    prev = p;
  }
}

// --- permutations: Lehmer (factorial) code ---
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permEncode(p: number[]): number {
  const n = p.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
function permDecode(idx: number, n: number, p: number[]): void {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    p[i] = avail[q];
    avail.splice(q, 1);
  }
}

// Move tables (Uint16Array, row-major [coord * nMoves + move]).
function buildTwistMove(): Uint16Array {
  const tab = new Uint16Array(2187 * 18);
  const co = new Array<number>(8); const nco = new Array<number>(8);
  for (let t = 0; t < 2187; t++) {
    twistDecode(t, co);
    for (let m = 0; m < 18; m++) {
      const mcp = MOVE_CP[m]; const mco = MOVE_CO[m];
      for (let to = 0; to < 8; to++) nco[to] = (co[mcp[to]] + mco[to]) % 3;
      tab[t * 18 + m] = twistEncode(nco);
    }
  }
  return tab;
}
function buildFlipMove(): Uint16Array {
  const tab = new Uint16Array(2048 * 18);
  const eo = new Array<number>(12); const neo = new Array<number>(12);
  for (let t = 0; t < 2048; t++) {
    flipDecode(t, eo);
    for (let m = 0; m < 18; m++) {
      const mep = MOVE_EP[m]; const meo = MOVE_EO[m];
      for (let to = 0; to < 12; to++) neo[to] = (eo[mep[to]] + meo[to]) % 2;
      tab[t * 18 + m] = flipEncode(neo);
    }
  }
  return tab;
}
function buildSliceMove(): Uint16Array {
  const tab = new Uint16Array(495 * 18);
  const is = new Array<boolean>(12); const nis = new Array<boolean>(12);
  for (let s = 0; s < 495; s++) {
    sliceDecode(s, is);
    for (let m = 0; m < 18; m++) {
      const mep = MOVE_EP[m];
      for (let to = 0; to < 12; to++) nis[to] = is[mep[to]];
      tab[s * 18 + m] = sliceEncode(nis);
    }
  }
  return tab;
}
function buildCpMove(): Uint16Array {
  const tab = new Uint16Array(40320 * 10);
  const cp = new Array<number>(8); const ncp = new Array<number>(8);
  for (let t = 0; t < 40320; t++) {
    permDecode(t, 8, cp);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const mcp = MOVE_CP[m];
      for (let to = 0; to < 8; to++) ncp[to] = cp[mcp[to]];
      tab[t * 10 + j] = permEncode(ncp);
    }
  }
  return tab;
}
function buildEpMove(): Uint16Array {
  const tab = new Uint16Array(40320 * 10);
  const ep = new Array<number>(8); const nep = new Array<number>(8);
  for (let t = 0; t < 40320; t++) {
    permDecode(t, 8, ep);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const mep = MOVE_EP[m];
      for (let to = 0; to < 8; to++) nep[to] = ep[mep[to]];
      tab[t * 10 + j] = permEncode(nep);
    }
  }
  return tab;
}
function buildSpMove(): Uint16Array {
  const tab = new Uint16Array(24 * 10);
  const sp = new Array<number>(4); const nsp = new Array<number>(4);
  for (let t = 0; t < 24; t++) {
    permDecode(t, 4, sp);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j];
      const mep = MOVE_EP[m];
      for (let to = 0; to < 4; to++) nsp[to] = sp[mep[to + 8] - 8];
      tab[t * 10 + j] = permEncode(nsp);
    }
  }
  return tab;
}

// Coordinates of a cubie state.
function coordsOf(c: Cubie): { twist: number; flip: number; slice: number; cp: number; ep: number; sp: number } {
  const twist = twistEncode(c.co);
  const flip = flipEncode(c.eo);
  const is = new Array<boolean>(12).fill(false);
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) is[i] = true;
  const slice = sliceEncode(is);
  const cp = permEncode(c.cp);
  // Phase-2 edge permutation: the 8 non-slice edges in positions 0..7.
  // Valid only inside phase 2 (slice edges all in positions 8..11).
  const ep8 = new Array<number>(8);
  for (let i = 0; i < 8; i++) ep8[i] = c.ep[i];
  const ep = permEncode(ep8);
  const sp4 = new Array<number>(4);
  for (let i = 0; i < 4; i++) sp4[i] = c.ep[i + 8] - 8;
  const sp = permEncode(sp4);
  return { twist, flip, slice, cp, ep, sp };
}

// BFS distance table over a product of two coordinates.
// idx = a * bSize + b; moves given by two move tables.
// `start` is the index of the solved coordinate pair.
function buildDist2(
  moveA: Uint16Array, aSize: number,
  moveB: Uint16Array, bSize: number,
  nMoves: number, start: number,
): Uint8Array {
  const size = aSize * bSize;
  const dist = new Uint8Array(size).fill(255);
  const q = new Uint32Array(size);
  let head = 0; let tail = 0;
  dist[start] = 0;
  q[tail++] = start;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s] + 1;
    const a = (s / bSize) | 0;
    const b = s % bSize;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const t = moveA[baseA + m] * bSize + moveB[baseB + m];
      if (dist[t] === 255) { dist[t] = d; q[tail++] = t; }
    }
  }
  return dist;
}

// ---------------------------------------------------------------------------
// Table set, built once per process.
// ---------------------------------------------------------------------------

interface Tables {
  twistMove: Uint16Array; flipMove: Uint16Array; sliceMove: Uint16Array;
  cpMove: Uint16Array; epMove: Uint16Array; spMove: Uint16Array;
  distTS: Uint8Array; distFS: Uint8Array; distCP: Uint8Array; distEP: Uint8Array;
}

const SLICE_SOLVED = 494; // combination index of positions {8,9,10,11}

function buildTables(): Tables {
  const twistMove = buildTwistMove();
  const flipMove = buildFlipMove();
  const sliceMove = buildSliceMove();
  const cpMove = buildCpMove();
  const epMove = buildEpMove();
  const spMove = buildSpMove();
  const distTS = buildDist2(twistMove, 2187, sliceMove, 495, 18, SLICE_SOLVED);
  const distFS = buildDist2(flipMove, 2048, sliceMove, 495, 18, SLICE_SOLVED);
  const distCP = buildDist2(cpMove, 40320, spMove, 24, 10, 0);
  const distEP = buildDist2(epMove, 40320, spMove, 24, 10, 0);
  return { twistMove, flipMove, sliceMove, cpMove, epMove, spMove, distTS, distFS, distCP, distEP };
}

// ---------------------------------------------------------------------------
// Independent facelet-level geometry: every facelet has a 3D position and an
// outward normal (x=R+, y=U+, z=F+). Face turns and whole-cube rotations are
// 3D rotations applied to those, which gives a second, independent way to
// apply moves and to rotate the cube. Used to verify solutions and the
// rotation machinery; the search itself uses the cubie model above.
// ---------------------------------------------------------------------------

const CORNER_POS = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const EDGE_POS = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const FACE_NORMAL = [
  [0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1],
];

// posOf[i], normOf[i]: 3D position / outward normal of facelet i.
const FACELET_POS: number[][] = [];
const FACELET_NORM: number[][] = [];
{
  const keyToIndex = new Map<string, number>();
  const key = (p: number[], n: number[]): string =>
    p[0] + ',' + p[1] + ',' + p[2] + '|' + n[0] + ',' + n[1] + ',' + n[2];
  for (let i = 0; i < 54; i++) { FACELET_POS.push([0, 0, 0]); FACELET_NORM.push([0, 0, 0]); }
  const put = (idx: number, pos: number[], face: number): void => {
    FACELET_POS[idx] = pos.slice();
    FACELET_NORM[idx] = FACE_NORMAL[face].slice();
    keyToIndex.set(key(pos, FACE_NORMAL[face]), idx);
  };
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      const idx = CORNER_FACELET[i][n];
      put(idx, CORNER_POS[i], (idx / 9) | 0);
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      const idx = EDGE_FACELET[i][n];
      put(idx, EDGE_POS[i], (idx / 9) | 0);
    }
  }
  for (let f = 0; f < 6; f++) put(9 * f + 4, FACE_NORMAL[f].slice(), f);
  // Expose the reverse lookup through a module-level map built once.
  (globalThis as any).__faceletKeyToIndex = keyToIndex;
}

function faceletIndexOf(pos: number[], norm: number[]): number {
  const m = (globalThis as any).__faceletKeyToIndex as Map<string, number>;
  const k = pos[0] + ',' + pos[1] + ',' + pos[2] + '|' + norm[0] + ',' + norm[1] + ',' + norm[2];
  const v = m.get(k);
  if (v === undefined) throw new Error('no facelet at ' + k);
  return v;
}

// A 3D rotation given as a function on [x,y,z] vectors.
type Rot3 = (v: number[]) => number[];

// Permutation pi of the 54 facelets induced by a 3D rotation: the sticker at
// facelet i moves to facelet pi[i].
function faceletPermOf(rot: Rot3): number[] {
  const pi = new Array<number>(54);
  for (let i = 0; i < 54; i++) {
    pi[i] = faceletIndexOf(rot(FACELET_POS[i]), rot(FACELET_NORM[i]));
  }
  return pi;
}

// Apply a facelet permutation to a facelet string: out[pi[i]] = s[i].
function permuteFacelets(s: string, pi: number[]): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[pi[i]] = s[i];
  return out.join('');
}

// Quarter-turn rotations about the coordinate axes (right-hand rule):
// about +x: (x,y,z)->(x,-z,y); about +y: (x,y,z)->(z,y,-x); about +z: (x,y,z)->(-y,x,z).
const ROT_X: Rot3 = (v) => [v[0], -v[2], v[1]];
const ROT_Y: Rot3 = (v) => [v[2], v[1], -v[0]];
const ROT_Z: Rot3 = (v) => [-v[1], v[0], v[2]];
const ROT_X_NEG: Rot3 = (v) => [v[0], v[2], -v[1]];
const ROT_Y_NEG: Rot3 = (v) => [-v[2], v[1], v[0]];
const ROT_Z_NEG: Rot3 = (v) => [v[1], -v[0], v[2]];

// A clockwise quarter turn of face f, seen from outside that face, is a -90
// degree rotation about the face's outward normal.
function faceTurnRot(f: number): Rot3 {
  switch (f) {
    case 0: return ROT_Y_NEG; // U: -90 about +y
    case 1: return ROT_X_NEG; // R: -90 about +x
    case 2: return ROT_Z_NEG; // F: -90 about +z
    case 3: return ROT_Y; // D: -90 about -y == +90 about +y
    case 4: return ROT_X; // L: -90 about -x == +90 about +x
    default: return ROT_Z; // B: -90 about -z == +90 about +z
  }
}

// Facelet permutation of a single quarter turn of face f (only the layer with
// the face's coordinate at its extreme moves).
function faceQuarterPerm(f: number): number[] {
  const rot = faceTurnRot(f);
  const n = FACE_NORMAL[f];
  // The layer coordinate: axis index (0=x,1=y,2=z) and extreme value (+1/-1).
  const axis = n[0] !== 0 ? 0 : n[1] !== 0 ? 1 : 2;
  const extreme = n[axis];
  const pi = new Array<number>(54);
  for (let i = 0; i < 54; i++) {
    if (FACELET_POS[i][axis] === extreme) {
      pi[i] = faceletIndexOf(rot(FACELET_POS[i]), rot(FACELET_NORM[i]));
    } else {
      pi[i] = i;
    }
  }
  return pi;
}

// Facelet permutation of a full move (quarter turn applied 1/2/3 times).
function faceMovePerm(m: number): number[] {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  const q = faceQuarterPerm(f);
  let pi = new Array<number>(54);
  for (let i = 0; i < 54; i++) pi[i] = i;
  for (let k = 0; k < times; k++) {
    const next = new Array<number>(54);
    for (let i = 0; i < 54; i++) next[i] = q[pi[i]];
    pi = next;
  }
  return pi;
}

// Apply a move list to a facelet string, independently of the cubie model.
function applyMovesToFacelets(s: string, moves: number[]): string {
  let cur = s;
  for (const m of moves) cur = permuteFacelets(cur, faceMovePerm(m));
  return cur;
}

const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

// Verify a move list solves the given facelet string, via the facelet path.
function verifyByFacelets(facelets: string, moves: number[]): boolean {
  return applyMovesToFacelets(facelets, moves) === SOLVED_FACELETS;
}

// Whole-cube rotations used as alternative search frames.
// ROT_X maps U->F, F->D, D->B, B->U (the F/B axis becomes the U/D axis).
// ROT_Z maps R->U, U->L, L->D, D->R (the R/L axis becomes the U/D axis).
const AXIS_ROTS: { name: string; rot: Rot3 }[] = [
  { name: 'UD', rot: (v) => v.slice() },
  { name: 'FB', rot: ROT_X },
  { name: 'RL', rot: ROT_Z },
];

interface AxisFrame {
  name: string;
  perm: number[]; // facelet permutation of the rotation
  backFace: number[]; // backFace[g] = original face of a move on face g in this frame
}

function buildAxisFrames(): AxisFrame[] {
  return AXIS_ROTS.map(({ name, rot }) => {
    const perm = faceletPermOf(rot);
    // faceMap[f] = the face the stickers of face f move to.
    const faceMap = new Array<number>(6);
    for (let f = 0; f < 6; f++) faceMap[f] = (perm[9 * f + 4] / 9) | 0;
    // A move on face g in the rotated frame is a move on faceMap^-1(g)
    // in the original frame.
    const backFace = new Array<number>(6);
    for (let f = 0; f < 6; f++) backFace[faceMap[f]] = f;
    return { name, perm, backFace };
  });
}

// Map a move list from a rotated frame back to the original frame.
function unrotateMoves(moves: number[], frame: AxisFrame): number[] {
  return moves.map((m) => {
    const f = (m / 3) | 0;
    const p = m % 3;
    return frame.backFace[f] * 3 + p;
  });
}

// ---------------------------------------------------------------------------
// Search. All budgets are counted in evaluated child nodes, never wall time.
// ---------------------------------------------------------------------------

interface Ctx {
  t: Tables;
  nodesUsed: number;
  nodeLimit: number;
  over: boolean; // global node limit hit: everything must stop
  callOver: boolean; // current call's node cap hit
}

function coordsP1(c: Cubie): { twist: number; flip: number; slice: number } {
  const twist = twistEncode(c.co);
  const flip = flipEncode(c.eo);
  const is = new Array<boolean>(12).fill(false);
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) is[i] = true;
  return { twist, flip, slice: sliceEncode(is) };
}

function coordsP2(c: Cubie): { cp: number; ep: number; sp: number } {
  const cp = permEncode(c.cp);
  const ep8 = new Array<number>(8);
  for (let i = 0; i < 8; i++) ep8[i] = c.ep[i];
  const ep = permEncode(ep8);
  const sp4 = new Array<number>(4);
  for (let i = 0; i < 4; i++) sp4[i] = c.ep[i + 8] - 8;
  return { cp, ep, sp: permEncode(sp4) };
}

// Phase-1 DFS: enumerate states at exactly maxDepth that lie in the subgroup.
// onEndpoint(prefix) is called for each; returning false stops enumeration.
// Returns true when the caller should stop (endpoint request, call cap or
// global limit); ctx.callOver / ctx.over say why.
function dfsP1(
  ctx: Ctx, depth: number, maxDepth: number,
  twist: number, flip: number, slice: number,
  prevFace: number, path: number[],
  callCap: number, callStart: number,
  onEndpoint: (prefix: number[]) => boolean,
): boolean {
  if (depth === maxDepth) {
    if (twist === 0 && flip === 0 && slice === SLICE_SOLVED) {
      return !onEndpoint(path);
    }
    return false;
  }
  const t = ctx.t;
  const remaining = maxDepth - depth;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
    const nt = t.twistMove[twist * 18 + m];
    const nf = t.flipMove[flip * 18 + m];
    const ns = t.sliceMove[slice * 18 + m];
    ctx.nodesUsed++;
    if (ctx.nodesUsed >= ctx.nodeLimit) { ctx.over = true; return true; }
    if (ctx.nodesUsed - callStart > callCap) { ctx.callOver = true; return true; }
    const h = Math.max(t.distTS[nt * 495 + ns], t.distFS[nf * 495 + ns]);
    if (h > remaining - 1) continue;
    path.push(m);
    if (dfsP1(ctx, depth + 1, maxDepth, nt, nf, ns, f, path, callCap, callStart, onEndpoint)) return true;
    path.pop();
  }
  return false;
}

// Phase-2 DFS: find a suffix of length at most maxDepth (exactly maxDepth
// paths are tried; iterative deepening in the caller gives the shortest).
// Returns the suffix on success, null otherwise.
function dfsP2(
  ctx: Ctx, depth: number, maxDepth: number,
  cp: number, ep: number, sp: number,
  prevFace: number, path: number[],
  callCap: number, callStart: number,
): number[] | null {
  if (depth === maxDepth) {
    return cp === 0 && ep === 0 && sp === 0 ? path.slice() : null;
  }
  const t = ctx.t;
  const remaining = maxDepth - depth;
  for (let j = 0; j < 10; j++) {
    const m = P2_MOVES[j];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
    const ncp = t.cpMove[cp * 10 + j];
    const nep = t.epMove[ep * 10 + j];
    const nsp = t.spMove[sp * 10 + j];
    ctx.nodesUsed++;
    if (ctx.nodesUsed >= ctx.nodeLimit) { ctx.over = true; return null; }
    if (ctx.nodesUsed - callStart > callCap) { ctx.callOver = true; return null; }
    const h = Math.max(t.distCP[ncp * 24 + nsp], t.distEP[nep * 24 + nsp]);
    if (h > remaining - 1) continue;
    path.push(m);
    const r = dfsP2(ctx, depth + 1, maxDepth, ncp, nep, nsp, f, path, callCap, callStart);
    path.pop();
    if (r !== null) return r;
    if (ctx.over || ctx.callOver) return null;
  }
  return null;
}

// Bounded phase-2 search: shortest suffix of length <= maxSuffix, or null.
// A null after callOver means interrupted (not a proof of failure).
function searchP2(ctx: Ctx, cp: number, ep: number, sp: number, maxSuffix: number, callCap: number): number[] | null {
  const start = ctx.nodesUsed;
  const h0 = Math.max(ctx.t.distCP[cp * 24 + sp], ctx.t.distEP[ep * 24 + sp]);
  for (let d = h0; d <= maxSuffix; d++) {
    ctx.callOver = false;
    const r = dfsP2(ctx, 0, d, cp, ep, sp, -1, [], callCap, start);
    if (r !== null) return r;
    if (ctx.over || ctx.callOver) return null;
  }
  return null;
}

interface Variant {
  frame: AxisFrame;
  inverse: boolean;
  cube: Cubie;
  h0: number; // phase-1 lower bound for this variant
  d0: number; // first phase-1 depth that produced an endpoint (-1 if unknown)
}

function buildVariants(ctx: Ctx, facelets: string, frames: AxisFrame[]): Variant[] {
  const out: Variant[] = [];
  for (const frame of frames) {
    const rotated = permuteFacelets(facelets, frame.perm);
    for (const inverse of [false, true]) {
      let c = fromFacelets(rotated);
      if (c === null) continue;
      if (inverse) c = invertCubie(c);
      const p1 = coordsP1(c);
      const h0 = Math.max(
        ctx.t.distTS[p1.twist * 495 + p1.slice],
        ctx.t.distFS[p1.flip * 495 + p1.slice],
      );
      out.push({ frame, inverse, cube: c, h0, d0: -1 });
    }
  }
  return out;
}

// Convert a variant-frame solution back to original-frame moves and simplify.
function toOriginal(moves: number[], v: Variant): number[] {
  let m = moves;
  if (v.inverse) m = invertMoves(m);
  m = unrotateMoves(m, v.frame);
  return simplifyMoves(m);
}

interface ProbeStats {
  endpointsSeen: number;
  probesRun: number;
}

// Probe one (variant, phase-1 depth): enumerate endpoints, rank them by
// phase-2 lower bound, and try to finish each within the current best.
// `ceiling` is the fallback total-move ceiling (stage 1); `bestLen` is the
// incumbent length. Only strict improvements are searched for: the suffix
// allowance is recomputed from the incumbent as it improves, so a probe
// never spends nodes finding a solution no better than the one already held.
// Accepts a candidate only after the independent facelet verification.
// Returns the best original-frame solution found in this call (or null).
function probeDepth(
  ctx: Ctx, facelets: string, v: Variant, depth: number,
  ceiling: number, endpointCap: number, enumCap: number, probeCap: number,
  bestLen: number, stats: ProbeStats,
): number[] | null {
  const startNodes = ctx.nodesUsed;
  const p1 = coordsP1(v.cube);
  type Ep = { prefix: number[]; cp: number; ep: number; sp: number; h2: number };
  const eps: Ep[] = [];
  const seen = new Set<number>();
  let enumerated = 0;
  ctx.callOver = false;
  dfsP1(
    ctx, 0, depth, p1.twist, p1.flip, p1.slice, -1, [], enumCap, startNodes,
    (prefix) => {
      enumerated++;
      if (enumerated > endpointCap) return false;
      // Replay the prefix to get the endpoint cubie and its phase-2 coords.
      const end = cloneCubie(v.cube);
      applyMoves(end, prefix);
      const p2 = coordsP2(end);
      const key = (p2.cp * 40320 + p2.ep) * 24 + p2.sp;
      if (seen.has(key)) return true;
      seen.add(key);
      const h2 = Math.max(ctx.t.distCP[p2.cp * 24 + p2.sp], ctx.t.distEP[p2.ep * 24 + p2.sp]);
      eps.push({ prefix: prefix.slice(), cp: p2.cp, ep: p2.ep, sp: p2.sp, h2 });
      return true;
    },
  );
  stats.endpointsSeen += enumerated;
  if (v.d0 < 0 && enumerated > 0) v.d0 = depth;
  // Most promising endpoints first; ties by prefix, then by discovery order.
  eps.sort((a, b) => (a.h2 - b.h2) || (a.prefix.length - b.prefix.length));
  let best: number[] | null = null;
  let curBest = bestLen;
  for (const e of eps) {
    if (ctx.over) break;
    // Strict improvement only: suffix must bring the total under curBest.
    const allow = Math.min(ceiling, curBest - 1) - e.prefix.length;
    let suffix: number[] | null = null;
    if (e.cp === 0 && e.ep === 0 && e.sp === 0) {
      suffix = [];
    } else if (allow >= e.h2) {
      stats.probesRun++;
      suffix = searchP2(ctx, e.cp, e.ep, e.sp, allow, probeCap);
    }
    if (suffix === null) continue;
    const cand = toOriginal(e.prefix.concat(suffix), v);
    if (cand.length >= curBest) continue;
    if (!verifyByFacelets(facelets, cand)) continue; // never trust unverified
    best = cand;
    curBest = cand.length;
    if (curBest <= 14) break; // cannot do better than par's floor in practice
  }
  return best;
}

// Solve one cube: stage 1 guarantees a verified solution if one is found
// within the fallback limits (plus a relaxed rescue); stage 2 spends the
// remaining budget improving. The two stages are separate so the driver can
// run stage 1 for every cube before any cube's stage 2 eats the budget.
function solveFallback(
  ctx: Ctx, facelets: string, variants: Variant[],
  enumCap: number, probeCap: number,
): { best: number[] | null; bestLen: number } {
  const stats: ProbeStats = { endpointsSeen: 0, probesRun: 0 };
  let best: number[] | null = null;
  let bestLen = Infinity;
  for (const v of variants) {
    if (best !== null || ctx.over) break;
    for (let d = v.h0; d <= v.h0 + 2 && best === null && !ctx.over; d++) {
      const r = probeDepth(ctx, facelets, v, d, 22, 400, enumCap, probeCap, bestLen, stats);
      if (r !== null && r.length < bestLen) { best = r; bestLen = r.length; }
    }
  }
  if (best === null && !ctx.over) {
    for (const v of variants) {
      if (best !== null || ctx.over) break;
      for (let d = v.h0; d <= v.h0 + 3 && best === null && !ctx.over; d++) {
        const r = probeDepth(ctx, facelets, v, d, 30, 400, enumCap, probeCap, bestLen, stats);
        if (r !== null && r.length < bestLen) { best = r; bestLen = r.length; }
      }
    }
  }
  return { best, bestLen };
}

function solveImprove(
  ctx: Ctx, facelets: string, variants: Variant[],
  best: number[] | null, bestLen: number,
  enumCap: number, probeCap: number,
): { best: number[] | null; bestLen: number } {
  if (best === null || ctx.over) return { best, bestLen };
  const stats: ProbeStats = { endpointsSeen: 0, probesRun: 0 };
  for (const v of variants) {
    if (ctx.over) break;
    const dStart = v.d0 >= 0 ? v.d0 : v.h0;
    for (let d = dStart; d <= dStart + 2 && !ctx.over; d++) {
      const r = probeDepth(ctx, facelets, v, d, bestLen, 20000, enumCap, probeCap, bestLen, stats);
      if (r !== null && r.length < bestLen) { best = r; bestLen = r.length; }
    }
  }
  return { best, bestLen };
}

// ---------------------------------------------------------------------------
// Driver. Budgets are node counts only, so two runs on the same set produce
// byte-identical outputs.
// ---------------------------------------------------------------------------

// Total search-node budget for the whole set (tables excluded). Tuned from
// cold-run measurements on one CPU: the grader allows 60 s wall for the
// whole set on 1 CPU / 512 MB, and this must finish well inside it.
// Measured here: ~16M nodes/s on one local CPU; the grader's CPU was slow
// enough to time out the previous round's 120M-node entry, so keep a wide
// margin: 150M nodes is ~10 s locally.
const NODE_TOTAL = 150_000_000;
const ENUM_CAP_FALLBACK = 2_000_000; // nodes per (variant, depth) enumeration, stage 1
const ENUM_CAP_IMPROVE = 8_000_000; // nodes per (variant, depth) enumeration, stage 2
const PROBE_CAP = 50_000; // nodes per phase-2 probe

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  const tables = buildTables();
  const frames = buildAxisFrames();
  const ctx: Ctx = { t: tables, nodesUsed: 0, nodeLimit: NODE_TOTAL, over: false, callOver: false };

  const faceletsById = new Map<string, string>();
  const variantsById = new Map<string, Variant[]>();
  const bestById = new Map<string, number[] | null>();
  const lenById = new Map<string, number>();

  for (const id of ids) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    faceletsById.set(id, facelets);
    const startCube = fromFacelets(facelets);
    if (startCube === null) { bestById.set(id, null); lenById.set(id, Infinity); continue; }
    if (isSolved(startCube)) { bestById.set(id, []); lenById.set(id, 0); continue; }
    const variants = buildVariants(ctx, facelets, frames);
    variantsById.set(id, variants);
    const fb = solveFallback(ctx, facelets, variants, ENUM_CAP_FALLBACK, PROBE_CAP);
    bestById.set(id, fb.best);
    lenById.set(id, fb.bestLen);
  }

  // Stage 2: improve the worst cubes first.
  const order = ids.slice().sort((a, b) => {
    const la = lenById.get(a) ?? Infinity;
    const lb = lenById.get(b) ?? Infinity;
    return lb - la || (a < b ? -1 : a > b ? 1 : 0);
  });
  for (const id of order) {
    if (ctx.over) break;
    const best = bestById.get(id);
    if (best === undefined || best === null) continue;
    const variants = variantsById.get(id);
    if (variants === undefined) continue;
    const facelets = faceletsById.get(id);
    if (facelets === undefined) continue;
    const r = solveImprove(ctx, facelets, variants, best, lenById.get(id) ?? Infinity, ENUM_CAP_IMPROVE, PROBE_CAP);
    bestById.set(id, r.best);
    lenById.set(id, r.bestLen);
  }

  let solved = 0;
  for (const id of ids) {
    mkdirSync(join(outputDir, id), { recursive: true });
    const moves = bestById.get(id);
    const text = moves === null || moves === undefined ? '\n' : movesToString(moves) + '\n';
    if (moves !== null && moves !== undefined) solved++;
    writeFileSync(join(outputDir, id, 'solution.txt'), text);
  }
  const lengths = ids.map((id) => {
    const m = bestById.get(id);
    return m === null || m === undefined ? 'X' : String(m.length);
  });
  console.error(`solved ${solved}/${ids.length} lengths=[${lengths.join(' ')}] nodes=${ctx.nodesUsed} over=${ctx.over}`);
}

// Only run when executed directly (importing this file for tests must not solve).
if (process.argv[1] !== undefined && process.argv[1].endsWith('main.ts')) main();

export {
  solvedCubie, cloneCubie, applyMove, applyMoves, isSolved, invertCubie,
  toFacelets, fromFacelets, parseMoveString, movesToString, simplifyMoves,
  invertMoves, invMove, buildTables, coordsP1, coordsP2, verifyByFacelets,
  applyMovesToFacelets, buildAxisFrames, permuteFacelets, faceMovePerm,
  SOLVED_FACELETS, SLICE_SOLVED, MOVE_NAMES, P2_MOVES,
  buildVariants, probeDepth, searchP2, dfsP1, dfsP2, toOriginal,
};
