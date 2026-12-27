/* ============================================================
   app — paper, view, input, tools, sheets
   ============================================================ */
const PAPERS = {
  hanshi: { id: 'hanshi', name: '半紙', w: 243, h: 333, rgb: [246, 243, 235], fib: 0.3, theta: 1.0, absorb: 1.0, laid: 1, border: 0, note: '半紙 24.3 × 33.3 cm。2〜4文字に。' },
  kakizome: { id: 'kakizome', name: '書初', w: 260, h: 780, rgb: [247, 245, 240], fib: 0.3, theta: 1.0, absorb: 1.0, laid: 1, border: 0, note: '書き初め用紙 26 × 78 cm。4〜6文字と名前に。' },
  shikishi: { id: 'shikishi', name: '色紙', w: 242, h: 272, rgb: [250, 247, 240], fib: 0.12, theta: 1.45, absorb: 0.62, laid: 0, border: 1, note: '金縁の色紙 24.2 × 27.2 cm。にじみにくい紙です。' },
};
for (const k in PAPERS) PAPERS[k].paperLin = PAPERS[k].rgb.map(srgbToLin);
// 紙の色: every paper also comes dyed 紺 (as for 紺紙金泥) or 黒. Ink can't show on those, so everything is
// written in opaque paint: 白墨 in place of the black inks, 金・銀, and the colours mixed with white (Ad)
const TONES = { white: { name: '白' }, kon: { name: '紺', rgb: [25, 36, 74] }, kuro: { name: '黒', rgb: [29, 28, 29] } };
const PAINT = [0.87, 0.85, 0.81]; // the white the paints start from (linear; engine.js, FS_COMP)
const paperOf = (id, tone) => {
  const p = PAPERS[id], t = TONES[tone];
  if (!t || !t.rgb) return p;
  p.dyed = p.dyed || {};
  return p.dyed[tone] || (p.dyed[tone] = Object.assign({}, p, { dyed: null, dark: true, tone, rgb: t.rgb, paperLin: t.rgb.map(srgbToLin), name: `${t.name}の${p.name}` }));
};
const isDark = (St) => !!(TONES[St.tone] || TONES.white).rgb;
const INKS = [
  { id: 'shiro', name: '白墨', A: [0.01, 0.015, 0.03], on: 'dark' },
  { id: 'sumi', name: '墨', A: [5.0, 5.2, 5.6], on: 'light' },
  { id: 'aozumi', name: '青墨', A: [5.8, 5.35, 4.75], on: 'light' },
  { id: 'chazumi', name: '茶墨', A: [3.8, 4.55, 5.9], on: 'light' },
  { id: 'shu', name: '朱', A: [0.2, 3.0, 3.7] },
  // 金・銀 dye nothing: they lie on the sheet as an opaque metal layer (engine.js, M). ramp: shadow, body, light
  { id: 'kin', name: '金', A: [0, 0, 0], metal: 1, ramp: ['#73520f', '#bb902f', '#f7dd94'] },
  { id: 'gin', name: '銀', A: [0, 0, 0], metal: 2, ramp: ['#4a4d52', '#8e9196', '#e9ebee'] },
  { id: 'beni', name: '紅', A: [0.5, 4.6, 2.6], Ad: [0.25, 2.9, 1.7] },
  { id: 'ai', name: '藍', A: [4.2, 3.25, 1.8], Ad: [2.3, 1.25, 0.45] },
  { id: 'murasaki', name: '紫', A: [2.2, 3.66, 1.55], Ad: [1.0, 1.8, 0.5] },
  { id: 'midori', name: '緑', A: [3.7, 1.7, 2.3], Ad: [2.1, 0.75, 1.15] },
];
/* brush anchors: params are interpolated in log-radius between these */
const BRUSHES = [
  { id: 'fine', name: '細筆', R: 1.6, tip: 0.2, aniso: 1.25, cap: 75, lanes: 2.6, splat: 0, drop: 0, icon: 0.7 },
  { id: 'mid', name: '中筆', R: 4.4, tip: 0.15, aniso: 1.38, cap: 65, lanes: 1.8, splat: 0.35, drop: 0.3, icon: 1.5 },
  { id: 'big', name: '太筆', R: 9.5, tip: 0.12, aniso: 1.45, cap: 58, lanes: 1.25, splat: 0.75, drop: 0.6, icon: 2.6 },
  { id: 'huge', name: '極太', R: 26, tip: 0.14, aniso: 1.3, cap: 52, lanes: 0.85, splat: 1.0, drop: 1.0, icon: 4.4 },
  { id: 'ultra', name: '超極太', R: 50, tip: 0.15, aniso: 1.25, cap: 50, lanes: 0.7, splat: 1.1, drop: 1.1, icon: 6 },
];
/* 16 steps: log-spaced from 1.5 mm radius up to step 9 (11.2 mm), then a gentler climb to 28 mm
   so 極太 / 超極太 stay big without swallowing the sheet; zones carry the names.
   Default step 8 = 8.8 mm. */
const STEPS = 16, R_MIN = 1.2 * Math.pow(50 / 1.2, 1 / 15), R_MAX = 28, R_KNEE = 1.2 * Math.pow(50 / 1.2, 9 / 15);
const ZONES = [['細筆', 1, 3], ['中筆', 4, 6], ['太筆', 7, 10], ['極太', 11, 13], ['超極太', 14, 16]];
const stepR = (i) => i <= 9 ? 1.2 * Math.pow(50 / 1.2, i / 15) : R_KNEE * Math.pow(R_MAX / R_KNEE, (i - 9) / (STEPS - 9));
const zoneOf = (i) => ZONES.find(z => i >= z[1] && i <= z[2]) || ZONES[2];
const KEY_STEPS = [2, 5, 8, 12, 16];
function brushAt(i) {
  const r = stepR(i), L = Math.log(r);
  let a = BRUSHES[0], b = BRUSHES[BRUSHES.length - 1];
  for (let k = 0; k < BRUSHES.length - 1; k++) if (r <= BRUSHES[k + 1].R) { a = BRUSHES[k]; b = BRUSHES[k + 1]; break; }
  const t = clamp((L - Math.log(a.R)) / (Math.log(b.R) - Math.log(a.R)), 0, 1), m = (u, v) => u + (v - u) * t;
  return { R: r, name: zoneOf(i)[0], tip: m(a.tip, b.tip), aniso: m(a.aniso, b.aniso), cap: m(a.cap, b.cap), lanes: m(a.lanes, b.lanes), splat: m(a.splat, b.splat), drop: m(a.drop, b.drop) };
}
const WORDS = ['道', '花', '木', '光', '空', '朝日', '自由', '夢中', '情熱', '解放'];
const GFONTS = {
  kaisho: { label: '楷書', family: 'Yuji Syuku', pkg: 'yuji-syuku@5.3.2' },
  mincho: { label: '明朝', family: 'Noto Serif JP', pkg: 'noto-serif-jp@5.3.2', w: 900 }, // Black, the heaviest cut
  // licensed for images only: outlines come from our own server (/api/glyph, one PNG per character), the font file never ships
  tamanegi: { label: '玉ねぎ激', server: 'tamanegi-geki' },
  ounen: { label: '桜鯰', server: 'ounen' },
  shiranui: { label: '不知火', server: 'shiranui' },
};
let serverFonts = new Set();
const fontReady = (key) => !!GFONTS[key] && (!GFONTS[key].server || serverFonts.has(GFONTS[key].server));
/* 手触り (how speed turns into width), in paper millimetres per second so it is the same on every
   screen, paper and zoom. Real brushwork moves about 20–60 mm/s along a stroke and 150 mm/s and up in
   a はらい; 標準 gives the everyday width (≈80 %) at 30 mm/s and the full width at 8 mm/s and slower. */
const FEELS = {
  slow: { thick: 5, fast: 200, min: 0.45, press: 2.0, wet: 0.4, lean: 0.85, inDep: 3, rKeep: 0.7, rLen: 0.2, rTurn: 0.22 },
  std: { thick: 8, fast: 250, min: 0.6, press: 2, wet: 0.5, lean: 0.85, inDep: 3, rKeep: 0.7, rLen: 0.2, rTurn: 0.22 },
  brisk: { thick: 15, fast: 400, min: 0.4, press: 1.0, wet: 0.7, lean: 0.85, inDep: 3, rKeep: 0.7, rLen: 0.2, rTurn: 0.22 },
  old: { thick: 40, fast: 1000, min: 0.36, press: 0.8, wet: 1.0, lean: 0.85, inDep: 3, rKeep: 0.7, rLen: 0.2, rTurn: 0.22 },
};
const DEF = { v: 2, feel: Object.assign({ preset: 'std', hud: false }, FEELS.std), bstep: 8, ink: 'sumi', custom: '#2c4f86', density: 0.9, amount: 0.6, bleed: 0.5, kasure: 0.5, touch: 'std', pace: 380, size: 0.5, splatter: true, drops: true, vertical: false, lefty: false, stab: 'off', harai: true, paper: 'hanshi', tone: 'white', guide: { show: true, text: '道', name: '', font: 'kaisho', color: 'sumi', opacity: 0.3, grid: false, wrap: 'auto', size: 1 }, seal: { on: false, text: '', style: 'haku' }, shareMotion: true, tipsSeen: false, inkRun: false, autoRefill: false, brushV: 'new', nb: Object.fromEntries(NB_KEYS.map(k => [k, true])) };

const KEY = 'kakizome.v1';
// ?play=<id>: replay a shared work's strokes (the 書いているところ on its page). Nothing is read from or
// written to this browser's own sheet and settings in that mode.
const PLAY_ID = (location.search.match(/[?&]play=([A-Za-z0-9]{10})(?:&|$)/) || [])[1] || '';
let S;
try { S = PLAY_ID ? null : JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { S = null; }
S = Object.assign({}, DEF, S || {});
S.nb = Object.assign({}, DEF.nb, (S && S.nb) || {});
S.guide = Object.assign({}, DEF.guide, (S && S.guide) || {});
S.seal = Object.assign({}, DEF.seal, (S && S.seal) || {});
if (!PAPERS[S.paper]) S.paper = 'hanshi';
if (!TONES[S.tone]) S.tone = 'white';
if (S.touch !== 'dyn') S.touch = 'std';
if (!(S.pace >= 90 && S.pace <= 900)) S.pace = DEF.pace;
if (!(S.bstep >= 1 && S.bstep <= STEPS)) S.bstep = ({ fine: 2, mid: 6, big: 9, huge: 13 })[S.brush] || 9;
S.bstep = Math.round(S.bstep);
// v1 → v2: the size scale moved down one step (step 8 is now what 9 was), and 払い補助 became the default
if (!S.feel || typeof S.feel !== 'object') S.feel = Object.assign({}, DEF.feel);
// 手触り調整 is a developer tool: shown only with ?debug-mode (or ?debug) in the URL.
// Without it everyone writes with the standard feel, whatever was tuned before.
// keep the title bar the same width as the tool dock below, so their edges line up
(() => {
  const dock = document.getElementById('dock'), nav = document.querySelector('.nav');
  if (!dock || !nav || typeof ResizeObserver === 'undefined') return;
  const fit = () => { const w = dock.getBoundingClientRect().width; if (w > 0) { document.documentElement.style.setProperty('--dockW', w + 'px'); nav.classList.add('al'); } };
  new ResizeObserver(fit).observe(dock); addEventListener('resize', fit); fit();
})();
const DEBUG = /(?:^|[?&])debug(?:-mode)?(?:=(?!0|false)|&|$)/.test(location.search);
for (const k of Object.keys(FEELS.std)) if (!(typeof S.feel[k] === 'number' && S.feel[k] >= 0)) S.feel[k] = FEELS.std[k];
if (!DEBUG) Object.assign(S.feel, FEELS.std, { preset: 'std', hud: false });
else if (FEELS[S.feel.preset]) Object.assign(S.feel, FEELS[S.feel.preset]); // a saved preset follows its current values
if (PLAY_ID) { S.guide.show = false; S.tipsSeen = true; S.shareMotion = false; }
if ((S.v || 1) < 2) { S.bstep = clamp(S.bstep - 1, 1, STEPS); S.harai = true; S.v = 2; }
if (!GFONTS[S.guide.font]) S.guide.font = 'kaisho';
const save = () => { if (PLAY_ID) return; if (eng) sampleSoon(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode */ } };

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('ink');
const coarse = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
const rand = mulberry((Date.now() ^ 0x5bd1e995) >>> 0);
const scratch = new Float32Array(16 * 256);

let eng;
try { eng = new InkEngine(canvas); }
catch (err) {
  const d = document.createElement('div'); d.className = 'fail';
  d.textContent = 'このブラウザでは筆の描画（WebGL2）が使えません。最新の Safari か Chrome でひらいてください。';
  stage.appendChild(d);
  console.error(err);
}

/* ---------- inks ---------- */
const hexToLin = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map(srgbToLin); };
// the ink a setting means on its paper: the black inks turn into 白墨 on a dark sheet, and back on a white one
function inkId(St = S) {
  const i = INKS.find(i => i.id === St.ink), d = isDark(St);
  return St.ink === 'custom' ? 'custom' : !i || (i.on && (i.on === 'dark') !== d) ? (d ? 'shiro' : 'sumi') : i.id;
}
function inkA(St = S) {
  if (St.ink === 'custom') {
    const p = isDark(St) ? PAINT : PAPERS[St.paper].paperLin, c = hexToLin(St.custom);
    return c.map((v, i) => clamp(-Math.log(Math.max(v, 0.0035) / p[i]), 0.02, 6));
  }
  const i = INKS.find(i => i.id === inkId(St)); return isDark(St) && i.Ad || i.A;
}
// 1 金, 2 銀, 3 opaque paint (anything else on a dark sheet), 0 ink
const inkMetal = (St = S) => (INKS.find(i => i.id === inkId(St)) || {}).metal || (isDark(St) ? 3 : 0);
const swatchFill = (i) => i.ramp ? `linear-gradient(135deg,${i.ramp[1]} 8%,${i.ramp[2]} 38%,${i.ramp[1]} 58%,${i.ramp[0]})` : swatchColor(isDark(S) && i.Ad || i.A);
function swatchColor(A) { const p = PAPERS.hanshi.paperLin; return `rgb(${A.map((a, i) => linToSrgb(p[i] * Math.exp(-a * 0.82))).join(',')})`; }

/* ---------- 筆 (src/brush2.js) ---------- */
// Everyone writes with the new brush, all its points on; whether the ink runs down is the writer's choice
// (墨と紙). ?debug-mode can switch single points off, or go back to the first brush to compare. A recorded
// stroke carries its own switches (none: written with the first brush, before 2026-12-24), so a replay always
// uses the brush the work was written with.
const NB_ON = Object.fromEntries(NB_KEYS.map(k => [k, true]));
const nbOf = (St) => St !== S ? (St.nb || null) : DEBUG && S.brushV === 'old' ? null : Object.assign({}, DEBUG ? S.nb : NB_ON, { ink: !!S.inkRun });
const dip = { L: 1 }; // 墨の減り: how much ink the brush has left, carried from stroke to stroke

/* ---------- engine parameters ---------- */
// St/E: settings and engine (the time-lapse replays with a stroke's own settings on its own small engine)
function simParams(St = S, E = eng) {
  const k = PAPERS[St.paper], b = St.bleed;
  return {
    sub: clamp(Math.round(3 * Math.pow(E.ppm / 2.8, 2)), 2, 6), flow: 0.11, theta: 0.2 * (1.55 - 1.1 * b) * k.theta, phi: 0.85, phiF: 0.38,
    abs: 1.1 * k.absorb * (1.25 - 0.5 * b), absMin: 0.12, dep: 0.55, depAbs: 0.25, edge: 6.0,
    dampGain: 1.6, dampDecay: 0.16, glue: 0.0015, glueTint: [0.22, 0.3, 0.55], grav: 0.012,
    settle: 3.8, margin: Math.ceil((2 + 10 * b) * E.ppm / TS), spreadRate: (2 + 4 * b) * E.ppm, wmax: 2.3,
    dripThr: 1.75, gridAbs: 0.009, dripVol: 1.0, dripSpeed: 24, dripLoss: 0.5, wetK: 0.6,
    unify: !!(nbOf(St) || {}).kuro, matte: !!(nbOf(St) || {}).teri,
  };
}
/* the footprint is round (aniso 1): the width doesn't depend on which way the stroke goes */
function strokeCfg(pen, St = S, E = eng, simPerCss = E.W / view.rect.w) {
  const B = brushAt(St.bstep), Rmm = B.R;
  const A = inkA(St), dens = 0.1 + 0.9 * Math.pow(St.density, 1.35), dilute = 1 + 0.9 * (1 - St.density), nb = nbOf(St);
  // 墨のもち: one dip writes a length of line, about the same with any brush — 1.3 m at 少なめ, 1.8 m at the
  // usual amount — so a whole あ or 之 goes in one stroke. (By area alone, a thin brush ran dry in a few
  // centimetres.) Strokes recorded before this keep the old measure, to replay as they were written.
  const long = !!nb && (St === S || St.inkV >= 2), area = B.cap * Rmm * Rmm * (0.7 + 2.3 * St.amount);
  // かすれ: up to the middle of the slider as it always was; the upper half opens onto a wild dry brush (飛白)
  const kx = clamp((St.kasure - 0.5) / 0.5, 0, 1); // inkV 3 rose more slowly; 4 opens up early in the upper half, with the same maximum
  const wild = !nb || !nb.kasure ? 0 : St === S || St.inkV >= 4 ? Math.pow(kx, 0.28) : St.inkV === 3 ? Math.pow(kx, 0.8) : 0;
  const dyn = !!nb && St.touch === 'dyn'; // 書き味 躍動 (brush2.js, Brush3)
  return {
    wild, long, pace: St.pace, R: Rmm * E.ppm, tip: B.tip, dyn, tear: dyn ? 1.9 * St.kasure * (1.2 - 0.2 * St.kasure) : 0, aniso: dyn ? 1.36 : 1, angle: dyn ? 1.1 : 0.6, cap: long ? Math.max(area, 1.2 * Rmm * (1000 + 1400 * St.amount)) : area, // 多め ≈ a whole long stroke of 太筆 across the 半紙
    lanes: clamp(2 * Rmm * B.lanes, 6, 90), rough: (0.25 + 0.016 * Rmm) * E.ppm,
    flow: (0.7 + 0.6 * St.amount) * dilute, kas: 0.3 + 1.4 * St.kasure,
    splat: St.splatter ? B.splat * (0.3 + 1.4 * St.amount) : 0,
    dropChance: St.drops ? B.drop * (0.03 + 0.07 * St.amount) : 0,
    A, metal: inkMetal(St), dens, wet: A.map(v => inkMetal(St) ? 0 : v * dens * 0.6), wetK: 0.6, wk: 4.2, tau: 0.0018,
    load0: nb && nb.ink ? (St === S ? dip.L : St.load ?? 1) : long ? clamp(0.7 + 0.6 * St.amount, 0.7, 1) : clamp(0.42 + 0.95 * St.amount, 0.42, 1), nb, harai: !!St.harai, feel: St.feel,
    ppm: E.ppm, simPerCss, pen, rand, seed: rand() * 100,
  };
}

/* ---------- paper + view ---------- */
const view = { z: 1, px: 0, py: 0, rect: { x: 0, y: 0, w: 1, h: 1 }, sw: 1, sh: 1, dpr: 1, bg: [0.89, 0.89, 0.93] };
let needDraw = true;
function setupPaper() {
  const k = paperOf(S.paper, S.tone);
  const budget = coarse ? 1.0e6 : 2.1e6;
  let ppm = coarse ? 2.8 : 4.0;
  ppm = Math.min(ppm, Math.sqrt(budget / (k.w * k.h)));
  eng.setup(k, ppm, { seed: (rand() * 1e9) | 0, undoMB: coarse ? 96 : 320 });
  eng.params = simParams();
  eng.setVertical(S.vertical);
  view.z = 1; view.px = view.py = 0;
  layout();
  drawGuide();
  updateUndo();
}
function layout() {
  const r = stage.getBoundingClientRect();
  view.sw = r.width; view.sh = r.height;
  view.dpr = Math.min(window.devicePixelRatio || 1, coarse ? 2 : 2.5);
  const W = Math.max(1, Math.round(r.width * view.dpr)), H = Math.max(1, Math.round(r.height * view.dpr));
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  placePaper();
}
function placePaper() {
  if (!eng || !eng.kind) return;
  const k = eng.kind, m = PLAY_ID ? 0 : view.sw < 600 ? 14 : 28; // replay: the sheet fills its frame
  const fit = Math.max(0.1, Math.min((view.sw - 2 * m) / k.w, (view.sh - 2 * m) / k.h));
  const s = fit * view.z;
  // replay: exactly the frame, which the work's page sizes to the finished image, so the sheet fills it
  // edge to edge like the still (any difference in shape is a fraction of a percent)
  const w = PLAY_ID ? view.sw : k.w * s, h = PLAY_ID ? view.sh : k.h * s;
  if (view.z <= 1.001) { view.px = 0; view.py = 0; }
  const lx = Math.max(0, (w - view.sw) / 2 + 60), ly = Math.max(0, (h - view.sh) / 2 + 60);
  view.px = clamp(view.px, -lx, lx); view.py = clamp(view.py, -ly, ly);
  view.rect = { x: view.sw / 2 + view.px - w / 2, y: view.sh / 2 + view.py - h / 2, w, h, s, fit };
  $('fitBtn').hidden = view.z <= 1.01;
  needDraw = true; kick();
  miniBox();
}

/* 縮尺図: while zoomed in, a small faint map of the whole sheet in the corner with the visible part
   outlined. Never takes touches; the thumbnail refreshes at most twice a second, only while ink moves. */
var MINI_MAX_H = 96, MINI_MAX_W = 72, miniT = 0, miniStale = true, miniRetry = 0; // var: placePaper may run first
function miniBox() {
  const el = $('mini'), on = !!(eng && eng.kind) && view.z > 1.05;
  el.classList.toggle('on', on);
  if (!on) return;
  const k = eng.kind, sc = Math.min(MINI_MAX_H / k.h, MINI_MAX_W / k.w), w = Math.round(k.w * sc), h = Math.round(k.h * sc);
  const c = $('miniC');
  if (c.style.width !== w + 'px') { c.style.width = w + 'px'; c.style.height = h + 'px'; miniStale = true; }
  // the part of the sheet that is on screen, as fractions of the sheet
  const r = view.rect, fx0 = clamp(-r.x / r.w, 0, 1), fy0 = clamp(-r.y / r.h, 0, 1);
  const fx1 = clamp((view.sw - r.x) / r.w, 0, 1), fy1 = clamp((view.sh - r.y) / r.h, 0, 1);
  const v = $('miniV').style;
  v.left = (fx0 * w) + 'px'; v.top = (fy0 * h) + 'px'; v.width = Math.max(4, (fx1 - fx0) * w) + 'px'; v.height = Math.max(4, (fy1 - fy0) * h) + 'px';
  if (miniStale) miniThumb();
}
function miniThumb() {
  if (!eng || !eng.kind || view.z <= 1.05) return;
  const now = performance.now();
  if (now - miniT < 500) { miniStale = true; clearTimeout(miniRetry); miniRetry = setTimeout(miniThumb, 520 - (now - miniT)); return; }
  miniT = now; miniStale = false;
  const c = $('miniC'), d = Math.min(2, view.dpr || 1), k = eng.kind;
  const sc = Math.min(MINI_MAX_H / k.h, MINI_MAX_W / k.w), W = Math.round(k.w * sc * d), H = Math.round(k.h * sc * d);
  const { w, h, data } = eng.exportPixels(Math.min(W / eng.W, H / eng.H));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
}
function readBg() {
  let c = (getComputedStyle(document.documentElement).getPropertyValue('--desk').trim() || '#f2f2f7').toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(c)) c = '#' + c.slice(1).split('').map(ch => ch + ch).join('');
  view.bg = /^#[0-9a-f]{6}$/.test(c) ? hexToLin(c) : [0.89, 0.89, 0.93];
  view.dark = view.bg[0] < 0.2;
  needDraw = true; kick();
}
const toSim = (cx, cy) => [(cx - view.rect.x) / view.rect.w * eng.W, (cy - view.rect.y) / view.rect.h * eng.H];

/* ---------- お手本 (seen through the paper) ---------- */
const fontCss = {};
function ensureFont(key) {
  const f = GFONTS[key];
  if (f.server) return f;
  if (!fontCss[key]) fontCss[key] = new Promise((res) => {
    const l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = `https://cdn.jsdelivr.net/npm/@fontsource/${f.pkg}/${f.w || 400}.css`;
    l.onload = l.onerror = () => res();
    document.head.appendChild(l);
    setTimeout(res, 5000);
  });
  return f;
}
// server fonts come as one small picture per character (/api/glyph), never as outlines
const glyphImgs = new Map();
function glyphImg(id, ch, em) {
  const s = em <= 128 ? 128 : em <= 256 ? 256 : 512, key = `${id}|${ch}|${s}`;
  let p = glyphImgs.get(key);
  if (!p) {
    p = new Promise((res) => {
      const im = new Image();
      im.onload = () => { im.em = s; res(im); };
      im.onerror = () => { glyphImgs.delete(key); res(null); }; // missing glyph or offline: 楷書 instead
      im.src = `api/glyph?f=${encodeURIComponent(id)}&c=${encodeURIComponent(ch)}&s=${s}`;
    });
    glyphImgs.set(key, p);
  }
  return p;
}
async function serverGlyphs(id, chars, em) {
  const out = {};
  await Promise.all([...new Set(chars)].map(async (ch) => { const im = await glyphImg(id, ch, em); if (im) out[ch] = im; }));
  return out;
}
// tint a black-on-transparent glyph picture into the red channel the guide canvas uses
const tinted = new WeakMap();
function redGlyph(im) {
  let c = tinted.get(im);
  if (!c) {
    c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#f00'; x.fillRect(0, 0, c.width, c.height);
    tinted.set(im, c);
  }
  return c;
}
/* ---------- 落款 (the red seal) ---------- */
// size and place on the sheet, in mm: lower left, under where the name goes
function sealBox(k) {
  const s = clamp(k.w * 0.085, 14, 30);
  return { s, cx: k.w * 0.12, cy: k.h * 0.955 - s / 2 };
}
function sealChars() {
  const t = Array.from((S.seal.text || '').replace(/\s+/g, ''));
  if (t.length) return t.slice(0, 4);
  const n = Array.from((S.guide.name || '').replace(/\s+/g, '')).filter(c => !/[0-9０-９一二三四五六年組小中高]/.test(c));
  return n.length ? n.slice(-2) : ['書'];
}
// a canvas of the sheet's size: black, with the seal in white (the engine reads the red channel)
function sealMask(W, H, k) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), sc = W / k.w, b = sealBox(k), s = b.s * sc, x0 = b.cx * sc - s / 2, y0 = b.cy * sc - s / 2;
  const chars = sealChars(), haku = S.seal.style !== 'shu', fam = `"${GFONTS.kaisho.family}","Hiragino Mincho ProN","Yu Mincho",serif`;
  let seed = 0; for (const ch of chars.join('') + S.seal.style) seed = (seed * 31 + ch.codePointAt(0)) | 0;
  const rnd = mulberryApp(seed);
  const rr = (w, h, r) => { x.beginPath(); x.moveTo(x0 + r, y0); x.arcTo(x0 + w, y0, x0 + w, y0 + h, r); x.arcTo(x0 + w, y0 + h, x0, y0 + h, r); x.arcTo(x0, y0 + h, x0, y0, r); x.arcTo(x0, y0, x0 + w, y0, r); x.closePath(); };
  x.fillStyle = '#fff'; x.strokeStyle = '#fff';
  if (haku) { rr(s, s, s * 0.05); x.fill(); }
  else { const lw = s * 0.075; x.lineWidth = lw; x.save(); x.translate(lw / 2, lw / 2); rr(s - lw, s - lw, s * 0.05); x.stroke(); x.restore(); }
  // characters: right column first, top to bottom (as seals are read)
  const n = chars.length, cols = n <= 2 ? 1 : 2, per = Math.ceil(n / cols), m = s * (haku ? 0.12 : 0.15);
  const cw = (s - m * 2) / cols, chh = (s - m * 2) / per;
  x.save(); x.globalCompositeOperation = haku ? 'destination-out' : 'source-over';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  chars.forEach((ch, i) => {
    const col = Math.floor(i / per), row = i % per, cx = x0 + s - m - cw * (col + 0.5), cy = y0 + m + chh * (row + 0.5);
    // seal characters are cut to fill their cell: stretch the glyph's ink box to it
    const fs = 100; x.font = `400 ${fs}px ${fam}`; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    const mt = x.measureText(ch), num = (v, f) => Number.isFinite(v) ? v : f; // 0 is a real value here
    const l = num(mt.actualBoundingBoxLeft, fs * 0.45), r = num(mt.actualBoundingBoxRight, fs * 0.45);
    const a = num(mt.actualBoundingBoxAscent, fs * 0.8), d = num(mt.actualBoundingBoxDescent, fs * 0.1), gw = Math.max(1, l + r), gh = Math.max(1, a + d);
    const kx = cw * 0.9 / gw, ky = chh * 0.86 / gh;
    x.save(); x.translate(cx, cy); x.scale(kx, ky); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    x.lineWidth = fs * (haku ? 0.05 : 0.07); x.fillText(ch, (l - r) / 2, (a - d) / 2); x.strokeText(ch, (l - r) / 2, (a - d) / 2);
    x.restore();
  });
  x.restore();
  // paste that didn't take: small specks and nicks along the edges
  x.save(); x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000';
  for (let i = 0; i < 90; i++) { const r = s * (0.004 + rnd() * rnd() * 0.02); x.beginPath(); x.arc(x0 + rnd() * s, y0 + rnd() * s, r, 0, 7); x.globalAlpha = 0.35 + rnd() * 0.65; x.fill(); }
  for (let i = 0; i < 26; i++) {
    const t = rnd() * s, side = (rnd() * 4) | 0, r = s * (0.006 + rnd() * 0.016);
    const px = side === 0 ? x0 + t : side === 1 ? x0 + s : side === 2 ? x0 + t : x0, py = side === 0 ? y0 : side === 1 ? y0 + t : side === 2 ? y0 + s : y0 + t;
    x.globalAlpha = 1; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
  }
  x.restore();
  x.globalCompositeOperation = 'destination-over'; x.globalAlpha = 1; x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  return c;
}
// the sample beside 印の文字: the very seal that goes on the sheet
function paintSealPrev() {
  if (!S.seal.on || PLAY_ID) return;
  const k = { w: 100, h: 100 }, b = sealBox(k), c = $('sealPrev'), n = c.width, W = Math.round(n * k.w / b.s), sc = W / k.w, x = c.getContext('2d');
  x.clearRect(0, 0, n, n); x.drawImage(sealMask(W, W, k), -(b.cx - b.s / 2) * sc, -(b.cy - b.s / 2) * sc);
  const id = x.getImageData(0, 0, n, n), a = id.data;
  for (let i = 0; i < a.length; i += 4) { a[i + 3] = a[i]; a[i] = 184; a[i + 1] = 58; a[i + 2] = 40; }
  x.putImageData(id, 0, 0);
}
function mulberryApp(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
async function sealFontReady() {
  if (!S.seal.on) return;
  ensureFont('kaisho');
  try { await fontCss.kaisho; await Promise.race([document.fonts.load(`400 64px "${GFONTS.kaisho.family}"`, sealChars().join('')), new Promise(r => setTimeout(r, 4000))]); } catch (e) {}
}
let guideTicket = 0;
async function drawGuide() {
  if (!eng || !eng.kind) return;
  const g = S.guide, fkey = fontReady(g.font) ? g.font : 'kaisho', ticket = ++guideTicket;
  const f = ensureFont(fkey), fb = ensureFont('kaisho');
  const lines = (g.text || '').split('\n').map(l => Array.from(l.replace(/\s+/g, ''))).filter(l => l.length);
  const text = lines.flat(), name = Array.from((g.name || '').replace(/\s+/g, ''));
  let sg = null;
  if (g.show && (text.length || name.length)) {
    try {
      // rough size of one character on the guide canvas: picks the picture size to ask for
      if (f.server) sg = await serverGlyphs(f.server, text.concat(name), Math.min(512, Math.max(eng.GW, eng.GH) * 0.8 / Math.max(1, Math.ceil(Math.sqrt(text.length)))));
      const fam0 = f.server ? fb.family : f.family;
      await fontCss[f.server ? 'kaisho' : fkey];
      await Promise.race([document.fonts.load(`${f.server ? 400 : f.w || 400} 64px "${fam0}"`, text.concat(name).join('') || '永'), new Promise(r => setTimeout(r, 4000))]);
    } catch (e) { /* fallback face */ }
  }
  await sealFontReady();
  if (ticket !== guideTicket || !eng.kind) return;
  const k = eng.kind, GW = eng.GW, GH = eng.GH, sc = GW / k.w;
  const cv = drawGuide.cv || (drawGuide.cv = document.createElement('canvas'));
  cv.width = GW; cv.height = GH;
  const x = cv.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, GW, GH);
  x.globalCompositeOperation = 'lighter';
  const fam = `"${f.server ? fb.family : f.family}","Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif`, gw = f.server ? 400 : f.w || 400;
  const top = k.h * 0.075, bot = k.h * 0.925, hasName = name.length > 0;
  const left = k.w * (hasName ? 0.25 : 0.08), right = k.w * 0.93;
  const n = text.length;
  // columns (縦書きの行): 'one' = all in one, 'manual' = split where the user typed a newline, 'auto' = balanced
  let colsArr;
  if (g.wrap === 'one') colsArr = [text];
  else if (g.wrap === 'manual' && lines.length > 1) colsArr = lines.slice(0, 5);
  else {
    let c = 1;
    if (k.id === 'kakizome') c = n <= 6 ? 1 : 2;
    else c = n <= 3 ? 1 : n <= 8 ? 2 : 3;
    const pp = Math.max(1, Math.ceil(n / c));
    colsArr = []; for (let i = 0; i < n; i += pp) colsArr.push(text.slice(i, i + pp));
  }
  if (!colsArr.length) colsArr = [[]];
  const cols = colsArr.length;
  const per = Math.max(1, ...colsArr.map(c => c.length)), cellH = (bot - top) / per, cellW = (right - left) / cols;
  const lift = k.h * 0.01; // optical centre: just above the middle
  const zoom = clamp(+g.size || 1, 0.5, 1.3);
  const fs = Math.min(cellH * 0.9, cellW * 0.9) * zoom;
  const glyph = (ch, cx, cy, size) => {
    x.save(); x.translate(cx * sc, cy * sc);
    if ('ー〜～－…‥—―'.includes(ch)) x.rotate(Math.PI / 2);
    if ('、。，．'.includes(ch)) x.translate(size * sc * 0.32, -size * sc * 0.3);
    const sv = sg && sg[ch];
    if (sv) { // server picture: drawn at an em of its bucket size and centred on its ink box
      const k2 = size * sc / sv.em;
      x.imageSmoothingQuality = 'high';
      x.drawImage(redGlyph(sv), -sv.naturalWidth * k2 / 2, -sv.naturalHeight * k2 / 2, sv.naturalWidth * k2, sv.naturalHeight * k2);
      x.restore(); return;
    }
    x.font = `${gw} ${size * sc}px ${fam}`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    // centre the actual ink box of the glyph (font em-boxes sit low in the Yuji faces)
    const m = x.measureText(ch), a = m.actualBoundingBoxAscent, d = m.actualBoundingBoxDescent;
    const oy = (isFinite(a) && isFinite(d) && a + d > 0) ? (a - d) / 2 : size * sc * 0.35;
    x.fillText(ch, 0, oy);
    x.restore();
  };
  if (g.show) {
    x.fillStyle = '#f00';
    colsArr.forEach((col, c) => col.forEach((ch, r) => {
      const cxm = right - cellW * (c + 0.5), cym = top + cellH * (r + 0.5) - lift;
      glyph(ch, cxm, cym, fs);
    }));
    if (hasName) {
      const nb = S.seal.on ? (sealBox(k).cy - sealBox(k).s * 0.75) : bot; // leave room for the seal under the name
      const ny0 = k.h * (k.id === 'kakizome' ? 0.6 : 0.5), avail = nb - ny0;
      const ns = Math.min(k.w * 0.1, avail / name.length * 0.95, fs / zoom * 0.42);
      const nx = k.w * 0.12, start = nb - ns * name.length;
      name.forEach((ch, i) => glyph(ch, nx, start + ns * (i + 0.5), ns));
    }
    if (g.grid) {
      x.strokeStyle = '#0f0'; x.lineWidth = Math.max(1, sc * 0.45);
      for (let c = 0; c < cols; c++) for (let r = 0; r < per; r++) {
        const x0 = right - cellW * (c + 1), y0 = top + cellH * r;
        x.strokeRect(x0 * sc, y0 * sc, cellW * sc, cellH * sc);
        x.setLineDash([sc * 2, sc * 2]);
        x.beginPath(); x.moveTo((x0 + cellW / 2) * sc, y0 * sc); x.lineTo((x0 + cellW / 2) * sc, (y0 + cellH) * sc);
        x.moveTo(x0 * sc, (y0 + cellH / 2) * sc); x.lineTo((x0 + cellW) * sc, (y0 + cellH / 2) * sc); x.stroke();
        x.setLineDash([]);
      }
    }
  }
  eng.setGuide(cv);
  paintSealPrev();
  if (!PLAY_ID) eng.setSeal(S.seal.on ? sealMask(eng.W, eng.H, k) : null); // the replay presses it itself, at the end
  needDraw = true; kick();
  paintPreview();
  paintFontList();
}

/* live preview inside the お手本 sheet: the paper with the お手本 as it will show through */
function paintPreview() {
  const pc = $('gPrev'), src = drawGuide.cv;
  if (!pc || !src || !eng || !eng.kind || !(openSheet && openSheet.id === 'guideSheet')) return;
  const k = eng.kind, box = pc.parentElement.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const ch = Math.max(120, box.height - 4), cw = Math.min(box.width - 4, ch * k.w / k.h), hh = cw * k.h / k.w;
  pc.style.width = cw + 'px'; pc.style.height = hh + 'px';
  const W = Math.round(cw * dpr), H = Math.round(hh * dpr);
  if (pc.width !== W || pc.height !== H) { pc.width = W; pc.height = H; }
  const x = pc.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, W, H);
  const id = x.getImageData(0, 0, W, H), a = id.data, g = S.guide;
  const op = g.show ? g.opacity : 0, gop = g.show && g.grid ? op * 0.55 : 0;
  const tint = g.color === 'shu' ? [0.98, 0.42, 0.3] : [0.42, 0.42, 0.44], P = k.rgb, dk = k.dark ? guideTints(k) : null;
  if (dk) for (let i = 0; i < a.length; i += 4) {
    const t = Math.min(1, a[i] / 255 * op), gr = a[i + 1] / 255 * gop;
    for (let c = 0; c < 3; c++) a[i + c] = t || gr ? linToSrgb(k.paperLin[c] * (1 + t * (dk.guideTint[c] - 1)) * (1 + gr * (dk.gridTint[c] - 1))) : P[c];
    a[i + 3] = 255;
  } else
  for (let i = 0; i < a.length; i += 4) {
    const t = Math.min(1, a[i] / 255 * op * 1.25), gr = a[i + 1] / 255 * gop;
    for (let c = 0; c < 3; c++) a[i + c] = P[c] * (1 - t * (1 - tint[c])) * (1 - gr * 0.5);
    a[i + 3] = 255;
  }
  x.putImageData(id, 0, 0);
  if (k.border) { x.strokeStyle = '#c9a54a'; x.lineWidth = Math.max(2, W * 0.025); x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, W - x.lineWidth, H - x.lineWidth); }
}

/* font list: each row shows the お手本 text in that face */
function sampleText() { const t = Array.from((S.guide.text || '').replace(/\s+/g, '')); return (t.length ? t : ['永']).slice(0, 8); } // 8: about what a phone's row holds
async function paintFontList() {
  const el = $('gFontList'); if (!el || !(openSheet && openSheet.id === 'guideSheet')) return;
  const chars = sampleText(), more = Array.from((S.guide.text || '').replace(/\s+/g, '')).length > chars.length ? '…' : '', keys = Object.keys(GFONTS).filter(fontReady);
  const esc = (c) => c.replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m]);
  const rows = await Promise.all(keys.map(async (key) => {
    const f = GFONTS[key];
    let sample;
    if (f.server) {
      const gl = await serverGlyphs(f.server, chars, 128);
      sample = `<span class="fs fimg" aria-hidden="true">` + chars.map((c) => gl[c] ? `<img src="${gl[c].src}" alt="">` : `<span class="miss" style="font-family:'${GFONTS.kaisho.family}',serif">${esc(c)}</span>`).join('') + more + '</span>';
    } else {
      ensureFont(key);
      sample = `<span class="fs" style="font-family:'${f.family}',serif;font-weight:${f.w || 400}" aria-hidden="true">${esc(chars.join('')) + more}</span>`;
    }
    return `<button role="radio" aria-checked="${S.guide.font === key || (!fontReady(S.guide.font) && key === 'kaisho')}" data-v="${key}"><span class="fl">${f.label}</span>${sample}</button>`;
  }));
  if (!(openSheet && openSheet.id === 'guideSheet')) return;
  el.innerHTML = rows.join('');
  const fit = () => el.querySelectorAll('.fs').forEach((s) => { // a long text shrinks to fit its row
    s.style.fontSize = ''; const w = s.clientWidth, need = s.scrollWidth;
    if (w && need > w) s.style.fontSize = Math.max(16, Math.floor(34 * w / need * 0.98)) + 'px';
  });
  fit();
  el.querySelectorAll('.fimg img').forEach((i) => { if (!i.complete) i.addEventListener('load', fit, { once: true }); });
  if (document.fonts && document.fonts.status === 'loading') document.fonts.ready.then(fit);
}

/* ---------- frame loop ---------- */
let raf = 0, lastT = 0, acc = 0, brush = null, frozen = false;
function kick() { if (!raf && eng && !frozen) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0;
  if (frozen) return;
  const now = performance.now();
  if (!lastT) lastT = now - STEP * 1000;
  acc += Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (brush && stab) stabAdvance(now);
  if (brush) brush.update(now, false);
  if (brush && brush.nb && brush.nb.ink && Math.abs(brush.L - dip.shown) > 0.02) dipLevel(brush.L);
  if (play.on) playTick(now);
  if (brush && S.feel.hud) { const h = $('hud'); h.hidden = false; h.textContent = `${Math.round(brush.vmm)} mm/秒 ・ 太さ ${Math.round(brush.p * 100)}% ・ 溜め ${Math.round(brush.press * 100)}%`; }
  let n = 0;
  while (acc >= STEP && n < 3) { eng.step(rand, scratch); acc -= STEP; n++; }
  if (n === 3) acc = Math.min(acc, STEP);
  if (eng.dirty || needDraw) { eng.render(viewUniforms(), 0); needDraw = false; }
  if (view.z > 1.05 && (brush || eng.isBusy() || miniStale)) miniThumb();
  if (brush || eng.isBusy() || play.on) {
    kick();
    // ink still running (drips, wet pools): keep a recent copy too, so a reload doesn't lose the stroke
    if (!brush && sheetChanged && now - lastSaveT > 3000) { lastSaveT = now; saveSheet(true); }
  } else { lastT = 0; acc = 0; if (sheetChanged) scheduleSave(); }
}
function viewUniforms() {
  const g = S.guide, d = view.dpr, r = view.rect;
  return {
    rect: [r.x * d, r.y * d, r.w * d, r.h * d], bg: view.bg, shadow: view.dark || PLAY_ID ? 0.0 : 0.16,
    guide: g.show ? g.opacity : 0, grid: g.show && g.grid ? g.opacity * 0.55 : 0,
    ...guideTints(eng.kind),
  };
}
// what the お手本 and its grid multiply the paper by: darker on white paper, paler on a dark sheet
function guideTints(k) {
  const shu = S.guide.color === 'shu';
  if (!k || !k.dark) return { guideTint: shu ? [0.98, 0.42, 0.3] : [0.42, 0.42, 0.44], gridTint: [0, 0, 0] };
  const to = (c) => c.map((v, i) => v / k.paperLin[i]);
  return { guideTint: to(shu ? [0.34, 0.06, 0.035] : [0.2, 0.21, 0.24]), gridTint: to([0.2, 0.21, 0.24]) };
}

/* ---------- input ---------- */
const ptrs = new Map();
// finger contact diameter in css px (0 when the browser doesn't report it, e.g. most iPhones)
const contact = (e) => { const w = +e.width || 0, h = +e.height || 0; return w > 1 && h > 1 ? Math.sqrt(w * h) : 0; };
let gesture = null, strokeId = null, strokeInfo = null;
const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
/* 手ぶれ補正 (option): the brush trails the finger like a weight on a short spring, so tremor is
   filtered out and curves come out round. It keeps catching up while the finger rests, and on lift
   it carries on at the finger's own speed, so a flick still ends in a はらい and a stop in a 止め. */
const STAB_TAU = { off: 0, low: 0.03, mid: 0.06, high: 0.11 };
let stab = null;
function stabFeed(sx, sy, t, pr) {
  if (!stab) { brush.add(sx, sy, t, pr); return; }
  stabAdvance(t);
  stab.tx = sx; stab.ty = sy; stab.pr = pr;
  stab.raw.push([sx, sy, t]); if (stab.raw.length > 24) stab.raw.shift();
}
function stabAdvance(t) {
  while (stab.t < t - 0.5) {
    const dt = Math.min(8, t - stab.t); stab.t += dt;
    const k = 1 - Math.exp(-dt / 1000 / stab.tau);
    stab.x += (stab.tx - stab.x) * k; stab.y += (stab.ty - stab.y) * k;
    brush.add(stab.x, stab.y, stab.t, stab.pr);
  }
}
function stabFinish(t) {
  stabAdvance(t);
  const r = stab.raw, last = r[r.length - 1] || [stab.tx, stab.ty, t];
  let j = r.length - 1; while (j > 0 && last[2] - r[j - 1][2] < 45) j--;
  const a = r[Math.max(0, j)] || last, dtv = Math.max(8, last[2] - a[2]);
  const v = Math.hypot(last[0] - a[0], last[1] - a[1]) / dtv * 1000, vCss = t - last[2] > 70 ? 0 : v / (eng.W / view.rect.w);
  const d = Math.hypot(stab.tx - stab.x, stab.ty - stab.y);
  if (vCss > 150 && d > 0.5) {
    // still moving: run on to where the finger left, at its speed
    const n = Math.max(1, Math.ceil(d / Math.max(1, v * 0.008))), ux = (stab.tx - stab.x) / n, uy = (stab.ty - stab.y) / n;
    for (let i = 0; i < n; i++) { stab.x += ux; stab.y += uy; stab.t += d / n / v * 1000; brush.add(stab.x, stab.y, stab.t, stab.pr); }
  } else stabAdvance(stab.t + stab.tau * 4000); // settle onto it
  return stab.t;
}
// Apple Pencil's angle: 0 at a normal writing slant (60° and up), 1 when it lies almost flat (17°)
function penTilt(e) {
  if (!brush || !brush.tilt || !brush.nb.tilt || e.pointerType !== 'pen') return;
  let alt = e.altitudeAngle, az = e.azimuthAngle;
  if (typeof alt !== 'number') { // browsers that only give tiltX / tiltY
    const tx = Math.tan((e.tiltX || 0) * Math.PI / 180), ty = Math.tan((e.tiltY || 0) * Math.PI / 180);
    alt = Math.atan(1 / Math.max(1e-6, Math.hypot(tx, ty))); az = Math.atan2(ty, tx);
  }
  const k = Math.round(clamp((1.05 - alt) / 0.75, 0, 1) * 50) / 50; az = Math.round((az || 0) * 20) / 20;
  if (penTilt.b === brush && penTilt.k === k && penTilt.az === az) return;
  Object.assign(penTilt, { b: brush, k, az }); brush.tilt(k, az);
}
function beginStroke(e) {
  const [cx, cy] = local(e), [sx, sy] = toSim(cx, cy);
  const pen = e.pointerType === 'pen', t0 = e.timeStamp || performance.now();
  const area0 = e.pointerType === 'touch' ? contact(e) : 0;
  brush = makeBrush(eng, strokeCfg(pen), sx, sy, t0, pen ? e.pressure : -1, area0);
  tlBegin(brush, pen, sx, sy, t0, pen ? e.pressure : -1, area0);
  penTilt(e);
  const tau = STAB_TAU[S.stab] || 0;
  stab = tau ? { x: sx, y: sy, tx: sx, ty: sy, t: t0, tau, pr: pen ? e.pressure : -1, raw: [[sx, sy, t0]] } : null;
  strokeId = e.pointerId; strokeInfo = { t: performance.now(), x: cx, y: cy, moved: 0 };
  hideToast(true);
  kick();
}
function endStroke(t) {
  if (!brush) return;
  if (stab) { t = stabFinish(t); stab = null; }
  tlEnd(t);
  if (S.feel.hud) { clearTimeout(endStroke.hudT); endStroke.hudT = setTimeout(() => { if (!brush) $('hud').hidden = true; }, 1500); }
  brush.end(t);
  if (brush.nb && brush.nb.ink) { 
    dip.L = clamp(brush.L + 0.015, 0.05, 1);
    if (S.autoRefill && dip.L < 0.5) dip.L = 1; // 自動で継ぐ: only between strokes, so one long stroke can still run dry
    dipNote(); paintDip();
  }
  if (brush.pace) { S.pace = Math.round(brush.pace); save(); } // 躍動 remembers how fast this hand usually goes
  brush = null; strokeId = null; sheetChanged = true; workV++; miniStale = true; inked = true; paintInkUI();
  updateUndo(); kick();
}
function cancelStroke() {
  if (!brush) return;
  brush = null; stab = null; strokeId = null; tlCancel(); eng.cancelRecord(); updateUndo(); paintDip(); kick();
}
canvas.addEventListener('pointerdown', (e) => {
  if (PLAY_ID) return; // replay only
  if (!eng || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
  const [x, y] = local(e);
  ptrs.set(e.pointerId, { x, y, x0: x, y0: y });
  if (ptrs.size === 1 && !gesture) { beginStroke(e); if (brush) { inkLv(); inkLvNear(x, y); } return; }
  if (ptrs.size >= 2) {
    // a second finger right after the first: it was a gesture, not a stroke
    // (a finger that has hardly moved wasn't writing, however long ago it landed; one just landed may have slid a little)
    if (brush && strokeInfo && strokeInfo.moved < (performance.now() - strokeInfo.t < 220 ? 24 : 9)) cancelStroke();
    if (!brush && !gesture) startGesture();
    else if (gesture) { gesture.count = Math.max(gesture.count, ptrs.size); resetGestureBase(); }
  }
}, { passive: false });
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const [x, y] = local(e); p.x = x; p.y = y;
  if (e.pointerId === strokeId && brush) {
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const evs = list.length ? list : [e];
    const r = canvas.getBoundingClientRect(), lastT0 = brush.pts[brush.pts.length - 1].t;
    evs.forEach((ev, i) => {
      const cx = ev.clientX - r.left, cy = ev.clientY - r.top, [sx, sy] = toSim(cx, cy);
      let t = ev.timeStamp || e.timeStamp;
      if (evs.length > 1 && evs[0].timeStamp === evs[evs.length - 1].timeStamp) t = lastT0 + (e.timeStamp - lastT0) * (i + 1) / evs.length;
      if (ev.pointerType === 'touch') brush.touchSize(contact(ev));
      penTilt(ev);
      stabFeed(sx, sy, t, ev.pointerType === 'pen' ? ev.pressure : -1);
    });
    strokeInfo.moved = Math.max(strokeInfo.moved, Math.hypot(x - strokeInfo.x, y - strokeInfo.y));
    inkLvNear(x, y);
    kick();
  } else if (gesture) moveGesture();
});
const up = (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (e.pointerId === strokeId) { if (e.type === 'pointercancel') cancelStroke(); else endStroke(e.timeStamp || performance.now()); }
  if (gesture && ptrs.size === 0) endGesture();
  else if (gesture) resetGestureBase();
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('lostpointercapture', (e) => { if (ptrs.has(e.pointerId)) up(e); });
canvas.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function centroid() { let x = 0, y = 0; for (const p of ptrs.values()) { x += p.x; y += p.y; } return [x / ptrs.size, y / ptrs.size]; }
function spread() { const a = [...ptrs.values()]; return a.length < 2 ? 1 : Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); }
function startGesture() { gesture = { t: performance.now(), count: ptrs.size, travel: 0, view0: [view.z, view.px, view.py] }; resetGestureBase(); }
function resetGestureBase() {
  const [mx, my] = centroid();
  Object.assign(gesture, { m0: [mx, my], d0: spread(), z0: view.z, u: [(mx - view.rect.x) / view.rect.s, (my - view.rect.y) / view.rect.s] });
}
function moveGesture() {
  const g = gesture, [mx, my] = centroid();
  g.travel = Math.max(g.travel, Math.hypot(mx - g.m0[0], my - g.m0[1]), Math.abs(spread() - g.d0));
  if (g.travel < 18 && performance.now() - g.t < 300) return; // may still be a tap: two fingers never land or lift quite still
  view.z = clamp(g.z0 * (ptrs.size >= 2 ? spread() / g.d0 : 1), 1, 8);
  const s = view.rect.fit * view.z, w = eng.kind.w * s, h = eng.kind.h * s;
  view.px = mx - g.u[0] * s + w / 2 - view.sw / 2; view.py = my - g.u[1] * s + h / 2 - view.sh / 2;
  placePaper();
}
function endGesture() {
  const g = gesture; gesture = null;
  if (g.travel < 18 && performance.now() - g.t < 600) {
    if (g.count >= 2) { [view.z, view.px, view.py] = g.view0; placePaper(); } // a tap leaves the view as it was
    if (g.count >= 3) { if (doRedo()) toast('やり直しました'); }
    else if (g.count === 2) { if (doUndo()) toast('一画取り消しました'); }
  }
}
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [mx, my] = local(e);
  if (e.ctrlKey || e.metaKey) {
    const u = [(mx - view.rect.x) / view.rect.s, (my - view.rect.y) / view.rect.s];
    view.z = clamp(view.z * Math.exp(-e.deltaY * 0.01), 1, 8);
    const s = view.rect.fit * view.z;
    view.px = mx - u[0] * s + eng.kind.w * s / 2 - view.sw / 2; view.py = my - u[1] * s + eng.kind.h * s / 2 - view.sh / 2;
  } else if (view.z > 1) { view.px -= e.deltaX; view.py -= e.deltaY; }
  placePaper();
}, { passive: false });
$('fitBtn').addEventListener('click', () => { view.z = 1; placePaper(); });

/* ---------- undo / redo ---------- */
function updateUndo() {
  $('undoBtn').disabled = !eng || !eng.canUndo();
  $('redoBtn').disabled = !eng || !eng.canRedo();
}
/* 保存・共有 are off while the sheet is blank. A stroke always inks it; after undo / redo / 新しい紙 /
   restoring, look at the pigment itself (a quick read of the sheet, only at those moments). */
var inked = false, inkCheckT = 0;
function paintInkUI() { $('shareBtn').disabled = !inked; $('miSave').disabled = !inked; }
function checkInkSoon() {
  clearTimeout(inkCheckT);
  inkCheckT = setTimeout(() => {
    if (!eng || !eng.kind) { inked = false; paintInkUI(); return; }
    const d = eng.snapshot().data; let any = false;
    for (let i = 0; i < d.length; i += 4 * 3) if (d[i] > 1 || d[i + 1] > 1 || d[i + 2] > 1) { any = true; break; }
    inked = any; paintInkUI();
  }, 60);
}
// 墨の量 goes back and forth with the strokes: undo gives the ink there was before that stroke, redo what
// there was next (a refill in between included)
function dipBack() { const r = tl.recs[tl.pos], L = r && (r.clear ? r.load : r.s.load); if (typeof L === 'number') { dip.L = L; paintDip(); } }
function dipForth() {
  const d = tl.recs[tl.pos - 1], n = tl.recs[tl.pos], nl = n && (n.clear ? n.load : n.s.load), L = typeof nl === 'number' ? nl : d && d.after;
  if (typeof L === 'number') { dip.L = L; paintDip(); }
}
const dipNote = () => { const r = tl.recs[tl.pos - 1]; if (r) r.after = dip.L; };
function doUndo() { if (brush || !eng.undo()) return false; { tlUndo(); dipBack(); sheetChanged = true; workV++; miniStale = true; updateUndo(); checkInkSoon(); kick(); } return true; }
function doRedo() { if (brush || !eng.redo()) return false; { tlRedo(); dipForth(); sheetChanged = true; workV++; miniStale = true; updateUndo(); checkInkSoon(); kick(); } return true; }
$('undoBtn').addEventListener('click', doUndo);
$('redoBtn').addEventListener('click', doRedo);
document.addEventListener('keydown', (e) => {
  if (PLAY_ID) return;
  if (!eng || e.target.closest('input, textarea, select')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
  else if (!mod && /^[1-5]$/.test(e.key) && !openSheet) { S.bstep = KEY_STEPS[+e.key - 1]; save(); renderDock(); }
  else if (e.key === 'Escape') { if (alertOpen) closeAlert(false); else if (openSheet) closeSheet(); else closeMenu(); }
});

/* ---------- dock ---------- */
function renderDock() {
  if ($('paperBtn')) paintPaperBtn();
  paintBrush();
  const inks = $('inks');
  const cur = inkId(), side = isDark(S) ? 'dark' : 'light';
  inks.innerHTML = INKS.filter(i => !i.on || i.on === side).map(i => `<button class="sw" role="radio" aria-checked="${i.id === cur}" aria-label="${i.name}" title="${i.name}" data-i="${i.id}" style="--c:${swatchFill(i)}"><i></i></button>`).join('')
    + `<label class="sw custom${S.ink === 'custom' ? ' picked' : ''}" role="radio" aria-checked="${S.ink === 'custom'}" aria-label="好きな色" title="好きな色" style="--c:${S.custom}"><i></i><input type="color" id="customInk" value="${S.custom}" aria-label="好きな色を選ぶ"></label>`;
  const sel = inks.querySelector('[aria-checked=true]');
  if (sel && sel.scrollIntoView && renderDock.ready) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderDock.ready = true;
}
function paintBrush() {
  const el = $('bSize'), z = zoneOf(S.bstep), r = stepR(S.bstep);
  el.value = S.bstep; el.style.setProperty('--p', ((S.bstep - 1) / (STEPS - 1) * 100) + '%');
  el.setAttribute('aria-valuetext', `${z[0]}（${S.bstep}／${STEPS}）`);
  $('bName').textContent = z[0]; $('bStep').textContent = `${S.bstep}／${STEPS}`;
  const d = 6 + 30 * Math.log(r / R_MIN) / Math.log(R_MAX / R_MIN);
  $('bDot').style.setProperty('--d', d.toFixed(1) + 'px');
  $('bZones').querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', ZONES[i] === z));
}
(function buildBrushSlider() {
  const el = $('bSize'); el.min = 1; el.max = STEPS; el.step = 1;
  // zone labels centred on their range; boundaries drawn as ticks
  const pos = (v) => (v - 1) / (STEPS - 1) * 100;
  $('bZones').innerHTML = ZONES.map(([n, a, b]) => `<span style="left:${pos((a + b) / 2)}%">${n}</span>`).join('');
  $('bTicks').innerHTML = ZONES.slice(1).map(([, a]) => `<i style="left:${pos(a - 0.5)}%"></i>`).join('');
  el.addEventListener('input', () => { S.bstep = +el.value; paintBrush(); });
  el.addEventListener('change', () => { save(); });
})();
$('inks').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; S.ink = b.dataset.i; save(); renderDock(); paintDip(); });
$('inks').addEventListener('input', (e) => { if (e.target.id !== 'customInk') return; S.custom = e.target.value; S.ink = 'custom'; save(); paintDip(); const l = e.target.parentElement; l.style.setProperty('--c', S.custom); l.classList.add('picked'); $('inks').querySelectorAll('[role=radio]').forEach(x => x.setAttribute('aria-checked', x === l)); });
$('inks').addEventListener('change', (e) => { if (e.target.id === 'customInk') renderDock(); });

/* ---------- menu ---------- */
let menuOpen = false;
function openMenu(byKey) {
  closePop();
  const m = $('menu'), b = $('moreBtn').getBoundingClientRect();
  m.hidden = false; m.style.top = (b.bottom + 6) + 'px'; m.style.right = Math.max(8, innerWidth - b.right) + 'px';
  requestAnimationFrame(() => m.classList.add('on'));
  $('moreBtn').setAttribute('aria-expanded', 'true'); menuOpen = true;
  if (byKey) m.querySelector('.mi').focus({ preventScroll: true });
}
function closeMenu() {
  if (!menuOpen) return;
  const m = $('menu'); m.classList.remove('on'); menuOpen = false;
  $('moreBtn').setAttribute('aria-expanded', 'false');
  setTimeout(() => { if (!menuOpen) m.hidden = true; }, 220);
}
$('moreBtn').addEventListener('click', (e) => { e.stopPropagation(); menuOpen ? closeMenu() : openMenu(e.detail === 0); });
document.addEventListener('pointerdown', (e) => { if (menuOpen && !e.target.closest('#menu') && !e.target.closest('#moreBtn')) closeMenu(); }, true);
$('miSave').addEventListener('click', () => { closeMenu(); openSave(); });
$('miHelp').addEventListener('click', () => { closeMenu(); showSheet('helpSheet'); });
$('miAbout').addEventListener('click', () => { closeMenu(); showSheet('aboutSheet'); });
$('shareRules').addEventListener('click', (e) => { e.preventDefault(); showSheet('aboutSheet'); setTimeout(() => $('rules').scrollIntoView({ block: 'center' }), 350); });
$('miShares').addEventListener('click', () => { closeMenu(); paintShares(); showSheet('sharesSheet'); });

/* ---------- 用紙 (toolbar) and 新しい紙 (top bar) menus ---------- */
// each paper's shape at a fixed height (h px), so even the small ones read at icon size
var toneBg = (p) => p.dark ? `;background:rgb(${p.rgb});box-shadow:0 0 0 1px rgba(150,150,155,.65)${p.border ? ',inset 0 0 0 1.5px #c9a64a' : ''}` : '';
const PAPER_ICON = (p, h) => `<span class="pv${p.border ? ' gold' : ''}" style="width:${(h * p.w / p.h).toFixed(1)}px;height:${h}px${toneBg(p)}"></span>`;
const here = (id) => paperOf(id, S.tone); // each paper in the colour in use
const toneRow = () => `<div class="tones" role="radiogroup" aria-label="紙の色"><span>紙の色</span>${Object.entries(TONES).map(([t, o]) => `<button role="radio" aria-checked="${t === S.tone}" data-t="${t}"><i style="background:rgb(${o.rgb || PAPERS.hanshi.rgb})"></i>${o.name}</button>`).join('')}</div>`;
function paintPaperBtn() {
  const p = paperOf(S.paper, S.tone); $('paperIcon').outerHTML = PAPER_ICON(p, 19).replace('<span class="pv', '<span id="paperIcon" aria-hidden="true" class="pv');
  $('paperName').textContent = PAPERS[S.paper].name; $('paperBtn').setAttribute('aria-label', `用紙：${p.name}`);
}
let popOpen = null;
function openPop(menu, btn, html, up, byKey) {
  closePop(); closeMenu();
  menu.innerHTML = html; const b = btn.getBoundingClientRect();
  menu.hidden = false; menu.style.right = Math.max(8, innerWidth - b.right) + 'px';
  if (up) { menu.style.top = 'auto'; menu.style.bottom = (innerHeight - b.top + 8) + 'px'; } else { menu.style.bottom = 'auto'; menu.style.top = (b.bottom + 6) + 'px'; }
  requestAnimationFrame(() => menu.classList.add('on'));
  btn.setAttribute('aria-expanded', 'true'); popOpen = { menu, btn };
  // focus the first item only when opened from the keyboard: a tap shouldn't leave a focus ring on it
  const f = menu.querySelector('.mi'); if (f && byKey) f.focus({ preventScroll: true });
}
function closePop() {
  if (!popOpen) return;
  const { menu, btn } = popOpen; popOpen = null;
  menu.classList.remove('on'); btn.setAttribute('aria-expanded', 'false');
  setTimeout(() => { if (!popOpen || popOpen.menu !== menu) menu.hidden = true; }, 220);
}
document.addEventListener('pointerdown', (e) => { if (popOpen && !e.target.closest('#paperMenu,#newMenu,#paperBtn,#newBtn')) closePop(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popOpen) { const b = popOpen.btn; closePop(); b.focus(); } });
const paperItem = (p, label, checked) => `<button class="mi" role="${checked === null ? 'menuitem' : 'menuitemradio'}"${checked === null ? '' : ` aria-checked="${checked}"`} data-p="${p.id}"><span class="pvw">${PAPER_ICON(p, 24)}</span><span class="pl">${label}<small>${(p.w / 10).toFixed(1).replace(/\.0$/, '')}×${(p.h / 10).toFixed(1).replace(/\.0$/, '')} cm</small></span>${checked ? '<svg class="i ck" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : ''}</button>`;
const NEW_ITEM = '<button class="mi danger" role="menuitem" data-new="1">新しい紙にする<svg class="i" viewBox="0 0 24 24"><path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3.5V8h4.5"/></svg></button>';
$('paperBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (popOpen && popOpen.btn.id === 'paperBtn') return closePop();
  openPop($('paperMenu'), $('paperBtn'), Object.values(PAPERS).map(p => paperItem(here(p.id), p.name, p.id === S.paper)).join('') +
    '<div class="msep"></div>' + toneRow() + '<div class="msep"></div>' + NEW_ITEM, true, e.detail === 0);
});
$('paperMenu').addEventListener('click', (e) => {
  const tb = e.target.closest('[data-t]'); if (tb) { closePop(); if (tb.dataset.t !== S.tone) startPaper(S.paper, { tone: tb.dataset.t }); return; }
  const b = e.target.closest('.mi'); if (!b) return; closePop();
  if (b.dataset.new) { if (!brush) newSheet(); return; }
  if (b.dataset.p !== S.paper) startPaper(b.dataset.p);
});
$('newBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (popOpen && popOpen.btn.id === 'newBtn') return closePop();
  openPop($('newMenu'), $('newBtn'), Object.values(PAPERS).map(p => here(p.id)).map(p => paperItem(p, `${p.name}で始める`, null)).join('') + '<div class="msep"></div>' + NEW_ITEM, false, e.detail === 0);
});
$('newMenu').addEventListener('click', (e) => {
  const b = e.target.closest('.mi'); if (!b) return; closePop();
  if (b.dataset.new) { if (!brush) newSheet(); return; }
  startPaper(b.dataset.p);
});
paintPaperBtn();

/* ---------- sheets ---------- */
let openSheet = null, lastFocus = null;
function showSheet(id) {
  if (openSheet) closeSheet(true);
  const sh = $(id), sc = $('scrim');
  lastFocus = document.activeElement;
  sh.hidden = false; sc.hidden = false;
  sh.getBoundingClientRect();
  sh.classList.add('on'); sc.classList.add('on');
  openSheet = sh; if (id === 'setSheet') sampleSoon();
  setTimeout(() => { const f = id === 'welcomeSheet' ? sh : sh.querySelector('.done'); if (f) f.focus({ preventScroll: true }); }, 60);
}
function closeSheet(instant) {
  const sh = openSheet; if (!sh) return;
  openSheet = null; if (sh.id === 'setSheet') sampleFree();
  sh.classList.remove('on'); $('scrim').classList.remove('on');
  sh.style.transform = '';
  const fin = () => { if (openSheet !== sh) sh.hidden = true; if (!openSheet) $('scrim').hidden = true; };
  instant ? fin() : setTimeout(fin, 380);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}
$('scrim').addEventListener('click', () => closeSheet());
$('wSet').addEventListener('click', () => showSheet('setSheet'));
$('welcomeAgain').addEventListener('click', () => showSheet('welcomeSheet'));
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet()));
document.querySelectorAll('.sheet').forEach(sh => {
  // drag the grabber / header down to dismiss
  const head = sh.querySelector('.sh'), grab = sh.querySelector('.grab');
  let y0 = null, dy = 0;
  const down = (e) => { if (e.target.closest('button')) return; y0 = e.clientY; dy = 0; sh.style.transition = 'none'; e.target.setPointerCapture(e.pointerId); };
  const move = (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sh.style.transform = `translateY(${dy}px)`; };
  const upH = () => { if (y0 == null) return; y0 = null; sh.style.transition = ''; if (dy > 90) closeSheet(); else sh.style.transform = ''; };
  [head, grab].forEach(el => { el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', upH); el.addEventListener('pointercancel', upH); });
});

/* ---------- controls inside sheets ---------- */
// each control's repaint, by the sheet it sits in (for 初期設定に戻す)
var PAINTS = {};
const keepPaint = (el, paint) => { const sh = el.closest('section'); if (sh) (PAINTS[sh.id] = PAINTS[sh.id] || []).push(paint); return paint; };
function segment(id, items, get, set) {
  const el = $(id);
  const paint = () => { el.innerHTML = (typeof items === 'function' ? items() : items).map(([v, l]) => `<button role="radio" aria-checked="${get() === v}" data-v="${v}">${l}</button>`).join(''); };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; set(b.dataset.v); paint(); });
  paint();
  return keepPaint(el, paint);
}
/* A tick under the finger. iOS Safari has no vibration API: the Taptic Engine only answers a real finger on a
   native switch (since 26.5 a scripted click no longer counts), so an invisible native switch lies over ours,
   takes the touch and passes it on. (Buttons, and Android: public/haptic.js) */
const NATIVE_SWITCH = 'switch' in HTMLInputElement.prototype;
function toggle(id, get, set) {
  const el = $(id); let sw = null;
  const paint = () => { el.setAttribute('aria-checked', String(!!get())); if (sw) sw.checked = !!get(); };
  el.addEventListener('click', () => { set(!get()); paint(); });
  if (NATIVE_SWITCH) {
    const box = document.createElement('span'); box.className = 'sww';
    sw = document.createElement('input'); sw.type = 'checkbox'; sw.setAttribute('switch', ''); sw.tabIndex = -1; sw.setAttribute('aria-hidden', 'true');
    el.replaceWith(box); box.append(el, sw);
    sw.addEventListener('change', () => el.click());
  }
  paint();
  return keepPaint(el, paint);
}
function slider(id, get, set) {
  const el = $(id), paint = () => { el.value = get(); el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min) * 100) + '%'); };
  el.addEventListener('input', () => { set(+el.value); el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min) * 100) + '%'); });
  paint();
  return keepPaint(el, paint);
}
const applySim = () => { if (eng && eng.kind) eng.params = simParams(); };
let guideTimer = 0;
const guideSoon = () => { clearTimeout(guideTimer); guideTimer = setTimeout(drawGuide, 120); };

toggle('gShow', () => S.guide.show, v => { S.guide.show = v; save(); drawGuide(); });
toggle('gGrid', () => S.guide.grid, v => { S.guide.grid = v; save(); drawGuide(); });
const wrapPaint = segment('gWrap', [['auto', '自動'], ['one', '1行'], ['manual', '改行どおり']], () => S.guide.wrap || 'auto', v => { S.guide.wrap = v; save(); drawGuide(); });
slider('gSize', () => S.guide.size || 1, v => { S.guide.size = v; save(); guideSoon(); });
slider('gOpacity', () => S.guide.opacity, v => { S.guide.opacity = v; save(); needDraw = true; kick(); paintPreview(); });
$('gFontList').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; S.guide.font = b.dataset.v; save(); $('gFontList').querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-checked', x === b)); drawGuide(); });
segment('gColor', [['sumi', '墨'], ['shu', '朱']], () => S.guide.color, v => { S.guide.color = v; save(); needDraw = true; kick(); paintPreview(); });
const chipsPaint = () => { $('gChips').innerHTML = WORDS.map(w => `<button class="chip" aria-pressed="${w === S.guide.text}">${w}</button>`).join(''); };
$('gChips').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (!b) return; S.guide.text = b.textContent; S.guide.show = true; $('gText').value = S.guide.text; $('gShow').setAttribute('aria-checked', 'true'); save(); chipsPaint(); drawGuide(); });
$('gText').value = S.guide.text; $('gName').value = S.guide.name;
$('gText').addEventListener('input', (e) => {
  let v = e.target.value.replace(/\r/g, '');
  const ls = v.split('\n'); if (ls.length > 5) { v = ls.slice(0, 5).join('\n'); e.target.value = v; }
  if (v.includes('\n') && S.guide.wrap !== 'manual') { S.guide.wrap = 'manual'; wrapPaint(); }
  S.guide.text = v; save(); chipsPaint(); guideSoon(); });
$('gName').addEventListener('input', (e) => { S.guide.name = e.target.value; save(); guideSoon(); });
const paintSealRows = () => { $('sealTextRow').hidden = $('sealStyleRow').hidden = !S.seal.on; };
toggle('sealOn', () => S.seal.on, v => { S.seal.on = v; save(); paintSealRows(); guideSoon(); });
$('sealText').value = S.seal.text;
$('sealText').addEventListener('input', (e) => { S.seal.text = e.target.value; save(); guideSoon(); });
segment('sealStyle', [['haku', '白文'], ['shu', '朱文']], () => S.seal.style, v => { S.seal.style = v; save(); guideSoon(); });
paintSealRows();
// one-line fields close the keyboard on Enter; the お手本 textarea keeps Enter for line breaks.
// Skip while the IME is composing (the Enter that confirms 変換 must not count).
document.querySelectorAll('input.field').forEach(f => f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.target.blur(); }));
chipsPaint();

slider('sDensity', () => S.density, v => { S.density = v; save(); });
const touchNote = () => { $('touchNote').textContent = S.touch === 'dyn'
  ? '躍動：ゆっくりで太く、速く動かすと糸のように細くなります。紙から離さず続け書きすると映えます。かすれを少にすると縁がなめらかに、多にすると荒々しくなります。'
  : '標準：太さがそろいやすく、楷書やかなが書きやすい筆です。'; };
const touchPaint = () => { for (const id of ['sTouch', 'wTouch']) $(id).innerHTML = touchCards(); };
for (const id of ['sTouch', 'wTouch']) $(id).addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b) return;
  S.touch = b.dataset.v; save(); touchNote();
  document.querySelectorAll('.tch [data-v]').forEach(x => x.setAttribute('aria-checked', String(x.dataset.v === S.touch))); // no redraw: the pictures would blink
});
touchPaint(); keepPaint($('sTouch'), touchPaint);
touchNote();
slider('sAmount', () => S.amount, v => { S.amount = v; save(); });
slider('sKasure', () => S.kasure, v => { S.kasure = v; save(); });
slider('sBleed', () => S.bleed, v => { S.bleed = v; save(); applySim(); });
/* 手触り調整（開発用） */
const pct = v => `${Math.round(v * 100)}%`;
const FEEL_KEYS = [['fThick', 'thick', v => `${v} mm/秒`], ['fFast', 'fast', v => `${v} mm/秒`], ['fMin', 'min', pct], ['fPress', 'press', v => `${(+v).toFixed(1)} 秒`], ['fWet', 'wet', pct],
  ['fLean', 'lean', pct], ['fInDep', 'inDep', v => `×${(1 + +v).toFixed(1)}`], ['fRKeep', 'rKeep', pct], ['fRTurn', 'rTurn', v => `${Math.round(v * 57)}°`]];
const feelPaints = [];
const paintFeelValues = () => FEEL_KEYS.forEach(([id, k, f]) => { $(id + 'V').textContent = f(S.feel[k]); });
FEEL_KEYS.forEach(([id, k]) => feelPaints.push(slider(id, () => S.feel[k], v => { S.feel[k] = v; S.feel.preset = 'custom'; $('fPreset').value = 'custom'; paintFeelValues(); save(); })));
$('devFeel').hidden = !DEBUG;
$('fPreset').value = S.feel.preset;
$('fPreset').addEventListener('change', (e) => {
  const v = e.target.value; S.feel.preset = v;
  if (FEELS[v]) Object.assign(S.feel, FEELS[v]);
  feelPaints.forEach(p => p()); paintFeelValues(); save();
});
paintFeelValues();
/* 描き方: 旧型 / 新型, and each of the new brush's points on its own switch */
const NB_UI = [['最優先', [['tome', '止めの形', '丸い玉をやめ、斜めの角で止まる'], ['range', '太い細いの幅', '速さで線の太さがもっと変わる']]],
  ['形', [['harai', '左払い・はねの先', '速さで先の長さと細さが変わる'], ['migi', '右払い', '角ばらず、なめらかに抜ける'], ['kado', '転折の肩', '折れる所を角ばらせる'], ['iri', '書き始め', '離れた点・針・首のくびれをなくす']]],
  ['墨の味', [['kasure', 'かすれ', '毛が割れ、紙の目に引っかかる'], ['kuro', '重なりの黒', '濃墨の重なりを一つの黒にする（紙全体に効く）'], ['teri', '照りを消す', '濡れた灰色の光をなくす（紙全体に効く）'], ['tilt', 'ペンの傾き', '寝かせると太く、かすれる']]]];
$('nbList').innerHTML = NB_UI.map(([h, L]) => `<p class="gh">${h}</p><div class="grp">` + L.map(([k, n, d]) => `<div class="r"><span id="nb_${k}L" class="nbl">${n}<small>${d}</small></span><button class="sw2" role="switch" id="nb_${k}" aria-labelledby="nb_${k}L"></button></div>`).join('') + '</div>').join('');
const nbPaint = () => { $('nbBox').hidden = S.brushV === 'old'; $('sRefillRow').hidden = $('sLeftRow').hidden = !S.inkRun; paintDip(); applySim(); needDraw = true; kick(); };
segment('sBrushV', [['old', '旧型'], ['new', '新型']], () => S.brushV, v => { S.brushV = v; save(); nbPaint(); });
const NB_SW = NB_KEYS.filter(k => k !== 'ink');
NB_SW.forEach(k => toggle('nb_' + k, () => S.nb[k], v => { S.nb[k] = v; save(); nbPaint(); }));
// 墨が減っていく / 自動で墨を継ぐ
toggle('sInkRun', () => S.inkRun, v => { S.inkRun = v; dip.L = 1; dipNote(); save(); nbPaint(); });
const handed = () => document.body.classList.toggle('lefty', !!S.lefty); handed();
toggle('sLeft', () => S.lefty, v => { S.lefty = v; save(); handed(); inkLv(); });
toggle('sRefill', () => S.autoRefill, v => { S.autoRefill = v; if (v && dip.L < 0.5) { dip.L = 1; dipNote(); } save(); paintDip(); });
const nbAll = (v) => { NB_SW.forEach(k => { S.nb[k] = v; $('nb_' + k).setAttribute('aria-checked', v); }); save(); nbPaint(); };
$('nbOn').addEventListener('click', () => nbAll(true)); $('nbOff').addEventListener('click', () => nbAll(false));
const dipLevel = (L) => { if (dip.shown !== undefined && Math.abs(L - dip.shown) > 0.005) inkLv(L); dip.shown = L; $('dipInk').style.transform = `translateY(${(9.5 + (1 - L) * 27).toFixed(1)}px)`; }; // a full brush is inked to about 八分目
/* the level shows itself beside the paper while the ink changes, then slips away; left of the sheet, clear of
   a right hand (right of it with 左手で書く), and it fades when the brush itself comes near */
function inkLv(L = dip.L) {
  const nb = nbOf(S), el = $('inkLv'); if (!eng || !(nb && nb.ink)) { el.classList.remove('on'); return; }
  el.style.left = (S.lefty ? Math.min(view.sw - 40, view.rect.x + view.rect.w + 16) : Math.max(10, view.rect.x - 46)) + 'px';
  el.firstElementChild.style.setProperty('--lv', clamp(L, 0, 1).toFixed(3)); el.classList.toggle('low', L < 0.2);
  el.classList.add('on'); clearTimeout(inkLv.t); inkLv.t = setTimeout(inkLvOff, 1300);
}
function inkLvOff() { if (brush) inkLv.t = setTimeout(inkLvOff, 600); else $('inkLv').classList.remove('on', 'near'); }
function inkLvNear(x, y) { const el = $('inkLv'); el.classList.toggle('near', Math.abs(x - el.offsetLeft - 15) < 62 && Math.abs(y - view.sh / 2) < 84 + 46); }
function paintDip(L = dip.L) {
  const nb = nbOf(S), b = $('dipBtn'); b.hidden = !(nb && nb.ink);
  // the brush tip holds the ink: as it runs out, bare hair shows from the top down. The stone never runs low.
  dipLevel(L);
  const col = inkMetal() === 1 || inkMetal() === 2 ? INKS.find(i => i.id === S.ink).ramp[1] : swatchColor(inkA());
  // pale ink (白墨): dark hair, or the level could not be read
  const rgb = col.match(/^rgb/) ? col.match(/[\d.]+/g).map(Number) : [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16)), pale = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2] > 185;
  for (const el of [b, $('inkLv')]) { el.style.setProperty('--ink', col); el.classList.toggle('pale', pale); }
  $('dipT').textContent = S.autoRefill ? '自動補充' : '墨を継ぐ';
  b.setAttribute('aria-label', `墨を継ぐ（筆の墨 残り${Math.round(L * 100)}%${S.autoRefill ? '、自動補充オン' : ''}）`);
}
$('dipBtn').addEventListener('click', () => { if (brush) return; dip.L = 1; dipNote(); paintDip(); });
nbPaint();
toggle('fHud', () => S.feel.hud, v => { S.feel.hud = v; save(); if (!v) $('hud').hidden = true; });
segment('sStab', [['off', 'なし'], ['low', '弱'], ['mid', '中'], ['high', '強']], () => S.stab || 'off', v => { S.stab = v; save(); });
toggle('sHarai', () => S.harai, v => { S.harai = v; save(); });
toggle('sSplatter', () => S.splatter, v => { S.splatter = v; save(); });
toggle('sDrops', () => S.drops, v => { S.drops = v; save(); });
toggle('sVertical', () => S.vertical, v => { S.vertical = v; save(); if (eng) eng.setVertical(v); });
// 初期設定に戻す: お手本 (text, name, typeface, layout) / 筆・墨・印 (everything in its sheet but the paper)
const clone = (o) => JSON.parse(JSON.stringify(o));
$('gReset').addEventListener('click', () => {
  S.guide = clone(DEF.guide); save();
  $('gText').value = S.guide.text; $('gName').value = S.guide.name;
  (PAINTS.guideSheet || []).forEach(p => p()); chipsPaint(); paintFontList(); drawGuide();
  toast('お手本を初期設定に戻しました');
});
$('sReset').addEventListener('click', () => {
  for (const k of ['density', 'amount', 'kasure', 'bleed', 'touch', 'stab', 'harai', 'splatter', 'drops', 'vertical', 'inkRun', 'autoRefill']) S[k] = clone(DEF[k]);
  S.seal = clone(DEF.seal); $('sealText').value = S.seal.text; paintSealRows(); drawGuide();
  S.feel = clone(DEF.feel); $('fPreset').value = S.feel.preset; save();
  dip.L = 1; (PAINTS.setSheet || []).forEach(p => p()); paintFeelValues(); touchNote(); nbPaint(); if (eng) eng.setVertical(S.vertical);
  toast('筆・墨・印を初期設定に戻しました');
});
const paperNote = () => { $('paperNote').textContent = PAPERS[S.paper].note + (isDark(S) ? ' 濃い紙では、墨は白墨になります。' : '') + ' 紙を変えると、いま書いている作品は消えます。'; };
// each paper drawn to one common scale (the tallest, 書初, 44 px high), so the sizes compare at a glance
const PAPER_PX = 44 / Math.max(...Object.values(PAPERS).map(p => p.h));
const paperLabel = (p) => `<span class="pv${p.border ? ' gold' : ''}" style="width:${(p.w * PAPER_PX).toFixed(1)}px;height:${(p.h * PAPER_PX).toFixed(1)}px${toneBg(here(p.id))}" aria-hidden="true"></span><span class="pn">${p.name}</span><span class="pd">${(p.w / 10).toFixed(1).replace(/\.0$/, '')}×${(p.h / 10).toFixed(1).replace(/\.0$/, '')} cm</span>`;
// 新しい紙: the same paper again (undo brings the work back) or another paper (it can't come back)
function newSheet() { setSheetShare(null); eng.clearSheet(); tlClear(dip.L); dip.L = 1; dipNote(); paintDip(); inked = false; paintInkUI(); sheetChanged = true; workV++; updateUndo(); kick(); toast('新しい紙にしました。取り消しで戻せます'); }
async function startPaper(v, { ask = true, tone = S.tone } = {}) {
  if (brush) return;
  const has = eng && (eng.canUndo() || inked), same = v === S.paper && tone === S.tone, to = paperOf(v, tone).name, wasDark = isDark(S);
  if (has && ask) {
    const ok = await confirmBox(same ? `${to}で新しく始めますか？` : `${tone === 'white' && tone !== S.tone ? '白の' : ''}${to}に変えますか？`,
      same ? 'いまの作品は消えます（取り消しで戻せます）。' : 'いまの作品は消えて、取り消しでも戻せません。', same ? '新しくする' : '紙を変える');
    if (!ok) { paintPaper(); paintTone(); return; }
  }
  if (same) { if (has) newSheet(); return; }
  dip.L = 1; paintDip(); S.paper = v; S.tone = tone; save(); setSheetShare(null); setupPaper(); tlReset(); inked = false; paintInkUI(); sheetChanged = true; workV++; renderDock(); paperNote(); paintPaper(); paintTone(); paintPaperBtn(); paintDip();
  if (wasDark !== isDark(S) && ['sumi', 'shiro'].includes(inkId())) toast(isDark(S) ? '濃い紙に合わせて、白墨にしました' : '黒い墨に戻しました');
}
const paintPaper = segment('sPaper', () => Object.values(PAPERS).map(p => [p.id, paperLabel(p)]), () => S.paper, v => { if (v !== S.paper) startPaper(v); });
const paintTone = segment('sTone', Object.entries(TONES).map(([t, o]) => [t, `<i style="background:rgb(${o.rgb || PAPERS.hanshi.rgb})" aria-hidden="true"></i>${o.name}`]), () => S.tone, v => { if (v !== S.tone) startPaper(S.paper, { tone: v }); });
paperNote();
$('guideBtn').addEventListener('click', () => { showSheet('guideSheet'); requestAnimationFrame(() => { paintPreview(); paintFontList(); }); });
$('setBtn').addEventListener('click', () => showSheet('setSheet'));

/* ---------- alert ---------- */
let alertOpen = null;
function confirmBox(title, msg, yes) {
  $('aT').textContent = title; $('aM').textContent = msg; $('aYes').textContent = yes;
  const a = $('alert'); a.classList.add('on'); $('scrim').hidden = false; $('scrim').classList.add('on');
  setTimeout(() => $('aNo').focus({ preventScroll: true }), 30);
  return new Promise(res => { alertOpen = res; });
}
function closeAlert(v) {
  const r = alertOpen; alertOpen = null;
  $('alert').classList.remove('on');
  if (!openSheet) { $('scrim').classList.remove('on'); setTimeout(() => { if (!openSheet && !alertOpen) $('scrim').hidden = true; }, 300); }
  if (r) r(v);
}
$('aNo').addEventListener('click', () => closeAlert(false));
$('aYes').addEventListener('click', () => closeAlert(true));

/* ---------- toast ---------- */
let toastT = 0;
function toast(msg, ms) {
  if (openSheet) { sheetToast(msg, ms); return; } // the usual place is behind the sheet
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms || 1600);
}
function hideToast(firstStroke) {
  if (firstStroke && !S.tipsSeen) { S.tipsSeen = true; save(); }
  clearTimeout(toastT); $('toast').classList.remove('on');
}

/* ---------- save ---------- */
let dl = null, blob = null, blobUrl = '';
try { if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then(d => { dl = d; }).catch(() => { dl = null; }); } catch (e) { dl = null; }
// on our own site (not inside Claude) there is no downloads capability: use a plain <a download>
const OWN_SITE = !(window.claude && typeof window.claude.use === 'function');
function workCanvas(sc) {
  const { w, h, data } = eng.exportPixels(sc);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return c;
}
const fileStamp = () => { const d = new Date(), pad = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`; };
/* save formats: full-colour PNG, 256-colour PNG (≈ a third of the size), WebP (smallest, where the
   browser can write it) */
// still image (256-colour PNG) or the 書き順 as a ≤ 6 s time-lapse (GIF / MP4)
const SAVE_FMTS = [['png8', 'PNG', 'image/png', 'png'], ['gif', 'GIF', 'image/gif', 'gif'], ['mp4', 'MP4', 'video/mp4', 'mp4']]
  .filter(([k]) => (k !== 'png8' || canPalettePNG) && (k !== 'mp4' || canMP4));
if (!SAVE_FMTS.some(f => f[0] === S.saveFmt)) S.saveFmt = SAVE_FMTS[0][0];
/* What was made stays while the work is the same (saveKey), so opening the sheet again shows it at once; a file
   still being made when the sheet closes is finished and kept too. saveCache: format -> { p: promise, b: file, pct } */
var workV = 0; // counts every change to the work
let saveCanvas = null, saveTicket = 0, saveCache = {}, saveKey = '', saveWet = false, saveShown = null;
const workKey = () => JSON.stringify([workV, S.paper, S.tone, S.seal, S.seal.on && !S.seal.text ? S.guide.name : '']);
const saveNoteText = (pct) => `書き順を再生しています… ${Math.round(pct * 100)}%`;
const saveFmtPaint = segment('saveFmt', SAVE_FMTS.map(f => [f[0], f[1]]), () => S.saveFmt, v => { S.saveFmt = v; save(); encodeForSave(); });
// which of the two buttons this format will get, known before the file is, so nothing moves when it arrives
function saveButtons(fmt) {
  const f = SAVE_FMTS.find(x => x[0] === fmt) || SAVE_FMTS[0]; let can = false;
  try { can = OWN_SITE && !!navigator.canShare && navigator.canShare({ files: [new File([new Uint8Array(1)], `a.${f[3]}`, { type: f[2] })] }); } catch (e) { /* no */ }
  $('savePhotos').hidden = !can; $('saveGo').hidden = can || !(dl || OWN_SITE);
}
async function encodeForSave() {
  if (!saveCanvas) return;
  const go = $('saveGo'), note = $('saveNote'), img = $('prevImg'), t = ++saveTicket;
  const ready = saveCache[S.saveFmt] && saveCache[S.saveFmt].b;
  if (!ready) {
    go.disabled = true; $('savePhotos').disabled = true; note.textContent = '画像をつくっています…'; saveButtons(S.saveFmt);
    await new Promise(r => setTimeout(r, 30));
    if (t !== saveTicket) return;
  }
  const fmt = S.saveFmt, anim = fmt === 'gif' || fmt === 'mp4', vid = $('prevVid');
  if (anim && !tlHasStrokes() && !tl.base) { note.textContent = '書き順の記録がありません。この機能を入れてから書いた分が動画になります。'; go.hidden = true; $('savePhotos').hidden = true; return; }
  const cache = saveCache; // a change of the work starts another one
  let c = cache[fmt];
  if (!c) {
    c = cache[fmt] = { pct: 0 };
    c.p = (anim ? makeTimelapse(fmt, (p) => { c.pct = p; if (c === saveCache[S.saveFmt] && !c.b) note.textContent = saveNoteText(p); }) : encodeImage(saveCanvas, fmt))
      .catch(() => null).then(x => { c.b = x; if (!x) delete cache[fmt]; return x; });
  } else if (anim && !c.b) note.textContent = saveNoteText(c.pct);
  const b = c.b || await c.p;
  if (t !== saveTicket) return;
  if (!b) { note.textContent = 'この端末では作れませんでした。'; go.hidden = true; $('savePhotos').hidden = true; return; }
  blob = b;
  const isVid = blob.type.startsWith('video/');
  if (saveShown !== b) { // the same file still on show is left alone
    const oldUrl = blobUrl, url = blobUrl = URL.createObjectURL(b); saveShown = b;
    if (oldUrl) setTimeout(() => URL.revokeObjectURL(oldUrl), 1000);
    if (isVid) { vid.src = url; vid.onloadeddata = () => { if (saveShown === b) { img.hidden = true; vid.hidden = false; } }; }
    else { const im = new Image(); im.src = url; try { await im.decode(); } catch (e) { /* shown all the same */ } if (saveShown !== b) return; vid.hidden = true; vid.removeAttribute('src'); img.hidden = false; img.src = url; }
  }
  if (isVid) vid.play().catch(() => {});
  const f = SAVE_FMTS.find(x => x[0] === fmt) || SAVE_FMTS[0];
  const what = anim ? `書き順の${f[1]}（6秒以内）` : `${saveCanvas.width} × ${saveCanvas.height} px の${f[1]}`;
  const info = `${what} ・ ${fmtSize(blob.size)}`;
  // phones: the share sheet's 「画像を保存」 puts it straight into Photos; the plain download stays as a second button
  // where the share sheet can take the file (phones), 「写真に保存」 is the only button
  const ph = $('savePhotos'), file = shareFile();
  ph.hidden = !file; ph.disabled = false;
  if (file) { go.hidden = true; note.textContent = `${info}。お手本の透かしは写りません。`; }
  else if (dl || OWN_SITE) { go.hidden = false; go.disabled = false; note.textContent = `${info}。お手本の透かしは写りません。`; }
  else { go.hidden = true; note.textContent = `${info}。画像を長押し（パソコンでは右クリック）して保存できます。`; }
}
async function openSave() {
  if (!eng || brush || !inked) return;
  const key = workKey(), same = key === saveKey && !!saveCanvas, kept = same && !saveWet, img = $('prevImg'), vid = $('prevVid');
  img.style.aspectRatio = vid.style.aspectRatio = `${eng.W} / ${eng.H}`;
  if (same && saveWet) delete saveCache.png8; // the still was taken from wet ink: take it again
  if (!(same && saveCache[S.saveFmt] && saveCache[S.saveFmt].b)) {
    // until the file is there, the work as it is now, never the one before it
    vid.hidden = true; vid.removeAttribute('src'); vid.load(); img.hidden = false;
    img.src = workCanvas(Math.min(1, 640 / eng.H)).toDataURL('image/jpeg', 0.85); needDraw = true; saveShown = null;
  }
  showSheet('saveSheet'); saveFmtPaint();
  const made = same && saveCache[S.saveFmt] && saveCache[S.saveFmt].b;
  if (kept || made) await encodeForSave(); // at once, nothing to wait for
  if (kept) return;
  if (!same) { saveCache = {}; saveKey = key; saveCanvas = null; }
  const t = ++saveTicket;
  if (!made) { $('saveGo').disabled = $('savePhotos').disabled = true; $('saveNote').textContent = '画像をつくっています…'; saveButtons(S.saveFmt); }
  await new Promise(r => setTimeout(r, 30));
  if (t !== saveTicket) return;
  saveWet = eng.isBusy();
  const sc = Math.min(coarse ? 1.5 : 2, 4096 / eng.H, 4096 / eng.W);
  saveCanvas = workCanvas(sc);
  needDraw = true; kick();
  if (!made) await encodeForSave();
}
const extOf = (b) => ({ 'image/png': 'png', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/webp': 'webp' })[b.type] || 'png';
function shareFile() {
  if (!blob || !OWN_SITE || !navigator.canShare) return null;
  // the Photos app takes PNG, GIF and MP4 (not WebM / WebP everywhere)
  if (!['image/png', 'image/gif', 'video/mp4'].includes(blob.type)) return null;
  const f = new File([blob], `web-shodo-${fileStamp()}.${extOf(blob)}`, { type: blob.type });
  try { return navigator.canShare({ files: [f] }) ? f : null; } catch (e) { return null; }
}
$('savePhotos').addEventListener('click', async () => {
  const f = shareFile(); if (!f) return;
  try { await navigator.share({ files: [f] }); closeSheet(); }
  catch (e) { /* cancelled */ }
});
$('saveGo').addEventListener('click', async () => {
  if (!blob) return;
  const name = `web-shodo-${fileStamp()}.${extOf(blob)}`;
  if (!dl) { const a = document.createElement('a'); a.href = blobUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove(); closeSheet(); return; }
  const go = $('saveGo'); go.disabled = true;
  try { const r = await dl.save({ filename: name, data: blob }); if (r && r.status === 'saved') { closeSheet(); toast('保存しました'); } else closeSheet(); }
  catch (err) {
    const code = err && err.code;
    if (code === 'declined') { /* viewer said no */ }
    else if (code === 'rate_limited') $('saveNote').textContent = '少し待ってから、もう一度お試しください。';
    else { go.hidden = true; $('saveNote').textContent = 'ここでは保存できません。画像を長押しして保存してください。'; }
  }
  go.disabled = false;
});

/* ---------- share (own site only: needs the /api endpoints on Cloudflare) ---------- */
let shareUrl = '', shareId = '', shareOgUrl = '', shareBlobs = null;
const SHARE_DAYS = 90; // must match the server's SHARE_DAYS (and the R2 lifecycle rule on s/)
document.querySelectorAll('.keepDays').forEach(e => { e.textContent = SHARE_DAYS; });
// the part of the sheet that has ink (or the seal) on it, with a margin; the whole sheet if it's nearly full
function inkBox(work) {
  const W = work.width, H = work.height, d = work.getContext('2d').getImageData(0, 0, W, H).data;
  const st = Math.max(1, Math.round(Math.min(W, H) / 400)), cols = new Float64Array(W), rows = new Float64Array(H);
  // paper brightness from the corners' neighbourhood
  const lum = (i) => d[i] * 0.3 + d[i + 1] * 0.55 + d[i + 2] * 0.15, ref = lum(((H >> 3) * W + (W >> 3)) * 4);
  let tot = 0;
  for (let y = 0; y < H; y += st) for (let x = 0; x < W; x += st) {
    const i = (y * W + x) * 4;
    if ((isDark(S) ? Math.abs(lum(i) - ref) > 40 : lum(i) < ref - 40) || d[i] - d[i + 1] > 60) { cols[x]++; rows[y]++; tot++; }
  }
  if (!tot) return { x: 0, y: 0, w: W, h: H };
  // the box that holds nearly all the ink: stray drops and specks far off (a fraction of a percent of it)
  // don't stretch it, so the writing sits in the middle of the card the way it does on the sheet
  const cut = (a, n) => { const k = tot * 0.004; let s = 0, lo = 0, hi = n - 1; while (lo < n && (s += a[lo]) <= k) lo++; s = 0; while (hi > 0 && (s += a[hi]) <= k) hi--; return [lo, hi]; };
  let [x0, x1] = cut(cols, W), [y0, y1] = cut(rows, H);
  const m = Math.max(x1 - x0, y1 - y0) * 0.12 + Math.min(W, H) * 0.03;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W, x1 + m); y1 = Math.min(H, y1 + m);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function ogCanvas(work) {
  // 1200×630 card: the written part of the paper, as large as it fits, on a desk tone; site name small
  const W = 1200, H = 630, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#e8e3d8'; x.fillRect(0, 0, W, H);
  const b = inkBox(work), pad = 30, s = Math.min((H - 2 * pad) / b.h, (W - 2 * pad - 140) / b.w);
  const w = b.w * s, h = b.h * s, ox = (W - w) / 2, oy = (H - h) / 2;
  x.save(); x.shadowColor = 'rgba(60,45,25,.28)'; x.shadowBlur = 24; x.shadowOffsetY = 6;
  x.fillStyle = '#fff'; x.fillRect(ox, oy, w, h); x.restore();
  x.imageSmoothingQuality = 'high'; x.drawImage(work, b.x, b.y, b.w, b.h, ox, oy, w, h);
  // site logo (the same outlines as the title bar), 28px tall at the bottom right
  const lps = document.querySelectorAll('.title .logo path'), lp = lps[0], vb = lp && lp.ownerSVGElement.viewBox.baseVal;
  if (lp && vb && vb.height) {
    const k = 28 / vb.height;
    x.save(); x.translate(W - 34 - vb.width * k, H - 30 - 28); x.scale(k, k);
    x.fillStyle = 'rgba(70,60,45,.75)'; lps.forEach((q) => x.fill(new Path2D(q.getAttribute('d')))); x.restore();
  }
  return c;
}
const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
// iPhone/iPad Safari cannot encode WebP from a canvas, so for sharing we load libwebp (WebAssembly,
// self-hosted under vendor/webp, ~300 KB) on demand and encode on the device. If anything fails, JPEG.
let webpEnc = null;
function loadWebP() {
  if (!webpEnc) webpEnc = (async () => {
    const simd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));
    const m = await import(new URL(simd ? 'vendor/webp/webp_enc_simd.js' : 'vendor/webp/webp_enc.js', location.href).href);
    return m.default({ noInitialRun: true });
  })();
  return webpEnc;
}
const WEBP_OPT = { quality: 80, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0,
  filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0,
  alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0,
  thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0 };
async function shareImageBlob(c) {
  if (canWebP) return toBlob(c, 'image/webp', 0.84);
  try {
    const mod = await loadWebP();
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const out = mod.encode(d.data, d.width, d.height, WEBP_OPT);
    if (out && out.length > 12) return new Blob([out], { type: 'image/webp' });
  } catch (e) { webpEnc = null; }
  return toBlob(c, 'image/jpeg', 0.82);
}
/* links this browser made: { id, url, key, at, exp } — the delete key never leaves this device except to delete */
const SHARES_KEY = 'shodo.shares', DAILY_SHARES = 10;
function myShares() {
  let a = [];
  try { a = JSON.parse(localStorage.getItem(SHARES_KEY) || '[]'); } catch (e) { a = []; }
  return Array.isArray(a) ? a.filter(x => x && x.id && (!x.exp || Date.parse(x.exp) > Date.now())) : [];
}
function setShares(a) { try { localStorage.setItem(SHARES_KEY, JSON.stringify(a.slice(-100))); } catch (e) {} }
const sharesToday = () => myShares().filter(x => Date.now() - Date.parse(x.at) < 864e5).length;
async function deleteShare(id) {
  const it = myShares().find(x => x.id === id); if (!it) return false;
  try {
    const r = await fetch('api/share/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, key: it.key }) });
    if (!r.ok) return false;
  } catch (e) { return false; }
  setShares(myShares().filter(x => x.id !== id));
  const ss = sheetShare(); if (!ss || ss.id === id) setSheetShare(null);
  return true;
}
// the link made for the sheet on the paper now: reopening 共有 shows it again instead of making a new
// one, until the sheet is replaced (新しい紙 / another paper) or the link is deleted or expires
const SHEET_SHARE_KEY = 'shodo.sheetShare';
function sheetShare() {
  let v = null; try { v = JSON.parse(localStorage.getItem(SHEET_SHARE_KEY) || 'null'); } catch (e) {}
  if (!v || !v.id || (v.exp && Date.parse(v.exp) < Date.now()) || !myShares().some(x => x.id === v.id)) return null;
  return v;
}
function setSheetShare(v) { try { if (v) localStorage.setItem(SHEET_SHARE_KEY, JSON.stringify(v)); else localStorage.removeItem(SHEET_SHARE_KEY); } catch (e) {} }
const strokeCount = () => { try { return tlPlan().recs.length; } catch (e) { return 0; } };
const mdJa = (d) => `${d.getMonth() + 1}月${d.getDate()}日`;
function paintShares() {
  const ul = $('sharesList'), a = myShares().slice().reverse();
  if (!a.length) { ul.innerHTML = '<li><span class="m">まだありません</span></li>'; return; }
  const origin = (u) => { try { return new URL(u).origin; } catch (e) { return ''; } };
  ul.innerHTML = a.map(x => `<li data-id="${x.id}"><img src="${x.og || origin(x.url) + '/i/' + x.id + '/og.jpg'}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <span class="m">${mdJa(new Date(x.at))}に共有<small>${x.exp ? mdJa(new Date(x.exp)) + 'まで表示' : ''}</small></span>
    <button data-a="copy">コピー</button><button class="dan" data-a="del">削除</button></li>`).join('');
}
$('sharesList').addEventListener('click', async (e) => {
  const b = e.target.closest('button'), li = e.target.closest('li'); if (!b || !li) return;
  const it = myShares().find(x => x.id === li.dataset.id); if (!it) return;
  if (b.dataset.a === 'copy') {
    try { await navigator.clipboard.writeText(it.url); b.textContent = '済み'; setTimeout(() => { b.textContent = 'コピー'; }, 1500); } catch (er) { $('sharesNote').textContent = it.url; }
  } else if (await confirmBox('リンクを削除しますか？', 'このリンクを開いても、作品は表示されなくなります。元に戻せません。', '削除')) {
    b.disabled = true;
    if (await deleteShare(it.id)) paintShares();
    else { b.disabled = false; $('sharesNote').textContent = '削除できませんでした。通信を確かめて、もう一度お試しください。'; }
  }
});

// opening the sheet only prepares the images on this device; nothing leaves it until 「リンクをつくる」
// a promise that gives up after ms (and never throws)
const within = (ms, p, fallback) => Promise.race([Promise.resolve(p).catch(() => fallback), new Promise(r => setTimeout(() => r(fallback), ms))]);
function showLinked(url, exp, canDelete) {
  const go = $('shareGo'), cp = $('shareCopy'), del = $('shareDel');
  $('shareMake').hidden = true; $('shareConsent').hidden = true; $('shareRedo').hidden = true;
  cp.hidden = false; cp.disabled = false; cp.textContent = 'リンクをコピー';
  go.hidden = !navigator.share; go.disabled = false;
  del.hidden = !canDelete; del.disabled = false;
}
async function openShare(fresh) {
  if (!eng || brush || !inked) return;
  showSheet('shareSheet');
  const ss = fresh === true ? null : sheetShare();
  if (ss) { // already shared: show that link again
    shareUrl = ss.url; shareId = ss.id; shareBlobs = null;
    const im = $('ogImg'); im.style.visibility = ''; im.src = ss.og || '';
    const e = new Date(ss.exp || Date.now() + SHARE_DAYS * 864e5), more = strokeCount() !== ss.n;
    $('shareNote').textContent = `このリンクで共有しています（${e.getMonth() + 1}月${e.getDate()}日ごろまで表示）。` + (more ? '共有したあとに書き足した分は、このリンクには入っていません。' : '');
    showLinked(ss.url, ss.exp, true);
    $('shareRedo').hidden = !more;
    return;
  }
  const mk = $('shareMake'), note = $('shareNote');
  $('shareGo').hidden = $('shareCopy').hidden = $('shareDel').hidden = $('shareRedo').hidden = true; $('shareConsent').hidden = false;
  mk.hidden = false; mk.disabled = true; shareUrl = ''; shareBlobs = null;
  shareTextConf(); // read the season's share line now, so the share button doesn't wait on it
  // the seal (often made from a real name) is part of the image: say so before it goes public
  const sw = $('sealWarn'), sc = S.seal.on && (S.seal.text || S.guide.name || '').trim() ? sealChars().join('') : '';
  sw.hidden = !sc; if (sc) sw.textContent = `印の「${sc}」も画像に入って公開されます。本名のときは、共有する前に確かめてください。`;
  note.textContent = '共有用の画像をつくっています…';
  $('ogImg').style.visibility = 'hidden';
  await new Promise(r => setTimeout(r, 30));
  // the uploaded image only backs the share page, so it is kept small for R2 (long side 1280 px);
  // 「写真に保存」 renders its own full-resolution image separately
  const SHARE_MAX = 1280;
  // nothing here may hang the sheet: the font for the card's label, the WebP encoder and the stroke
  // packing each get a short time limit and a fallback
  const work = workCanvas(Math.min(SHARE_MAX / eng.H, SHARE_MAX / eng.W));
  const og = ogCanvas(work);
  const [ogB, imgB] = await Promise.all([toBlob(og, 'image/jpeg', 0.82), within(6000, shareImageBlob(work), null).then(b => b || toBlob(work, 'image/jpeg', 0.82))]);
  if (shareOgUrl) URL.revokeObjectURL(shareOgUrl);
  shareOgUrl = URL.createObjectURL(ogB); $('ogImg').src = shareOgUrl; $('ogImg').style.visibility = '';
  needDraw = true; kick();
  const tlB = await within(4000, tlPack(), null);
  shareBlobs = { ogB, imgB, tl: tlB };
  if (sharesToday() >= DAILY_SHARES) { note.textContent = `共有できるのは1日${DAILY_SHARES}件までです。明日またお試しください。`; return; }
  note.textContent = 'リンクを送ると、この画像つきで表示されます。';
  mk.disabled = false;
}
/* 共有ボタンの文: share-text.json (periods by date, Japan time) so it can change with the season
   without touching the code; the built-in line if the file can't be read */
const SHARE_TEXT_DEFAULT = '#Web書道 で書きました。';
let shareTextP = null;
function shareTextConf() {
  if (!shareTextP) shareTextP = Promise.race([fetch('/share-text.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null), new Promise(r => setTimeout(() => r(null), 1500))]).catch(() => null);
  return shareTextP;
}
async function shareText(url) {
  const conf = await shareTextConf();
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // JST date, YYYY-MM-DD
  let t = conf && typeof conf.default === 'string' ? conf.default : SHARE_TEXT_DEFAULT;
  // what the sheet is showing right now, for a period's `when`
  const g = S.guide || {}, chars = Array.from(String(g.text || '').replace(/\s/g, '')).length;
  const fits = (w) => !w || ((w.guideShown === undefined || !!g.show === !!w.guideShown) && (w.guideChars === undefined || chars === +w.guideChars));
  for (const p of (conf && Array.isArray(conf.periods) ? conf.periods : [])) {
    if (p && typeof p.text === 'string' && (!p.from || today >= p.from) && (!p.to || today <= p.to) && fits(p.when)) { t = p.text; break; }
  }
  t = t.slice(0, 200);
  return t.includes('{url}') ? t.replace('{url}', url) : `${t}\n${url}`;
}
// a toast that shows above an open sheet (the usual one sits under it)
let ftoastT = 0;
function sheetToast(msg, ms) { const t = $('ftoast'); t.textContent = msg; t.classList.add('on'); clearTimeout(ftoastT); ftoastT = setTimeout(() => t.classList.remove('on'), ms || 2200); }
$('shareMake').addEventListener('click', async () => {
  if (!shareBlobs) return;
  const mk = $('shareMake'), note = $('shareNote');
  // copy the link as soon as it exists. The clipboard is claimed now, inside the tap, with the text to
  // follow: Safari refuses a copy that starts after the upload's wait.
  let gotUrl, noUrl; const urlP = new Promise((res, rej) => { gotUrl = res; noUrl = rej; }); urlP.catch(() => {});
  let copied = null;
  try {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write)
      copied = navigator.clipboard.write([new ClipboardItem({ 'text/plain': urlP.then(u => new Blob([u], { type: 'text/plain' })) })]);
  } catch (e) { copied = null; }
  mk.disabled = true; note.textContent = 'リンクをつくっています…';
  try {
    const fd = new FormData(); fd.append('og', shareBlobs.ogB, 'og.jpg');
    if (shareBlobs.tl) fd.append('tl', shareBlobs.tl, 'strokes.bin');
    fd.append('tone', S.tone);
    fd.append('img', shareBlobs.imgB, shareBlobs.imgB.type === 'image/webp' ? 'img.webp' : 'img.jpg');
    const res = await fetch('api/share', { method: 'POST', body: fd });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.url) throw new Error(j.error || 'upload');
    shareUrl = j.url; shareId = j.id;
    if (j.delKey) {
      const a = myShares(); a.push({ id: j.id, url: j.url, og: j.og, key: j.delKey, at: new Date().toISOString(), exp: j.expires }); setShares(a);
      setSheetShare({ id: j.id, url: j.url, og: j.og, exp: j.expires, n: strokeCount() });
    }
    const exp = j.expires ? new Date(j.expires) : new Date(Date.now() + SHARE_DAYS * 864e5);
    note.textContent = `リンクができました。${exp.getMonth() + 1}月${exp.getDate()}日ごろまで表示されます。`;
    showLinked(j.url, j.expires, !!j.delKey);
    gotUrl(j.url);
    let ok = false;
    if (copied) ok = await copied.then(() => true, () => false);
    if (!ok) ok = await (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(j.url).then(() => true, () => false) : Promise.resolve(false));
    if (ok) sheetToast('リンクをコピーしました');
  } catch (e) {
    noUrl(e);
    note.textContent = e.message === 'rate_limited' ? '短い時間に共有しすぎています。少し待ってからお試しください。' : 'リンクをつくれませんでした。通信を確かめて、もう一度お試しください。';
    mk.disabled = false;
  }
});
$('shareRedo').addEventListener('click', () => openShare(true));
$('shareDel').addEventListener('click', async () => {
  if (!shareId || !(await confirmBox('リンクを削除しますか？', 'このリンクを開いても、作品は表示されなくなります。元に戻せません。', '削除'))) return;
  const b = $('shareDel'); b.disabled = true;
  if (await deleteShare(shareId)) {
    shareUrl = ''; $('shareNote').textContent = 'リンクを削除しました。';
    $('shareGo').hidden = $('shareCopy').hidden = b.hidden = true;
  } else { b.disabled = false; $('shareNote').textContent = '削除できませんでした。もう一度お試しください。'; }
});
$('shareGo').addEventListener('click', async () => {
  if (!shareUrl) return;
  // the link goes inside the text: given text and url separately, the X app (and some others) keep only the url
  try { await navigator.share({ text: await shareText(shareUrl) }); }
  catch (e) { /* cancelled */ }
});
$('shareCopy').addEventListener('click', async () => {
  if (!shareUrl) return;
  // feedback on the button itself: the toast sits under the open sheet
  const btn = $('shareCopy');
  try {
    await navigator.clipboard.writeText(shareUrl);
    btn.textContent = 'コピーしました'; clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = 'リンクをコピー'; }, 1800);
  } catch (e) { $('shareNote').textContent = shareUrl; } // couldn't copy: show the link so it can be selected
});
$('shareBtn').addEventListener('click', openShare);
if (OWN_SITE && location.protocol !== 'file:' && !PLAY_ID) {
  // keyed by the server fonts this build knows, so a release that adds one asks again at once
  fetch('api/health?f=' + Object.values(GFONTS).filter(f => f.server).map(f => f.server).join(',')).then(r => r.ok ? r.json() : null).then(j => {
    if (!j) return;
    if (j.ok === true) $('shareBtn').hidden = false;
    serverFonts = new Set(Array.isArray(j.fonts) ? j.fonts : []);
    if (GFONTS[S.guide.font] && GFONTS[S.guide.font].server) drawGuide(); else paintFontList();
  }).catch(() => {});
}

/* ---------- keep the sheet between visits (IndexedDB: the pigment as a small PNG) ---------- */
let sheetChanged = false, saveTimer = 0;
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('web-shodo', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const idbDo = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', mode), q = fn(tx.objectStore('kv')); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); }); };
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveSheet, 400); }
let lastSaveT = 0;
async function saveSheet(keepFlag) {
  if (PLAY_ID) return;
  if (!eng || !eng.kind || brush || !window.indexedDB) return;
  lastSaveT = performance.now();
  if (!keepFlag) sheetChanged = false;
  try {
    const { w, h, data } = eng.snapshot();
    let ink = false; for (let i = 0; i < data.length; i += 4) if (data[i] | data[i + 1] | data[i + 2]) { ink = true; break; }
    if (!ink) { await idbDo('readwrite', st => st.delete('sheet')); return; }
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    if (blob) await idbDo('readwrite', st => st.put({ paper: S.paper, tone: S.tone, blob, t: Date.now(), tl: { recs: tlLive(), base: tl.base } }, 'sheet'));
  } catch (e) { console.warn('save failed', e); }
}
async function restoreSheet() {
  if (PLAY_ID) return;
  if (!window.indexedDB || !window.createImageBitmap) return;
  try {
    const v = await idbDo('readonly', st => st.get('sheet'));
    if (!v || !v.blob || v.paper !== S.paper || (v.tone || 'white') !== S.tone || eng.canUndo() || brush) return;
    const bmp = await createImageBitmap(v.blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    if (eng.canUndo() || brush) return; // already writing: don't paint over it
    eng.restore(bmp); if (bmp.close) bmp.close(); checkInkSoon();
    // 書き順: carry on the saved record; without one, the restored sheet is where the time-lapse starts
    if (v.tl && Array.isArray(v.tl.recs)) { tl.recs = v.tl.recs; tl.pos = v.tl.recs.length; tl.base = v.tl.base || null; const r = tl.recs[tl.pos - 1]; if (r && typeof r.after === 'number') { dip.L = r.after; paintDip(); } }
    else { tlReset(); tl.base = v.blob; }
    needDraw = true; kick();
  } catch (e) { /* nothing saved, or unreadable */ }
}
const flushSave = () => { if (sheetChanged || (eng && eng.isBusy && eng.isBusy())) { clearTimeout(saveTimer); saveSheet(); } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
window.addEventListener('pagehide', flushSave);


/* ---------- 書いているところ: the strokes shared with a work, replayed on its page ---------- */
// Packed as gzip JSON. Positions in 1/20 mm, times in ms, pressure in 1/100, all delta-coded per stroke;
// each stroke keeps the settings it was written with (paper, brush, ink, …), nothing else.
async function tlPack() {
  const { recs, base } = tlPlan();
  if (base || !recs.length || recs.length > 400 || !window.CompressionStream) return null; // a restored sheet can't be replayed
  const out = { v: 1, paper: S.paper, tone: S.tone, seal: S.seal.on ? { chars: sealChars().join(''), style: S.seal.style } : null, recs: [] };
  for (const r of recs) {
    let px = 0, py = 0, pt = 0;
    const ev = r.ev.map((e) => {
      if (e[0] === 'b') { px = Math.round(e[1] * 20); py = Math.round(e[2] * 20); pt = 0; return ['b', px, py, Math.round((e[4] ?? -1) * 100), Math.round(e[5] || 0)]; }
      if (e[0] === 'a') { const x = Math.round(e[1] * 20), y = Math.round(e[2] * 20), t = Math.round(e[3]); const d = [x - px, y - py, t - pt, Math.round((e[4] ?? -1) * 100)]; px = x; py = y; pt = t; return d; }
      if (e[0] === 's') return ['s', Math.round(e[1])];
      if (e[0] === 'k') return ['k', Math.round(e[1] * 100), Math.round(e[2] * 100)];
      return ['e', Math.round(e[1])];
    });
    const fx = Array.isArray(r.fx) && r.fx.length ? r.fx.map(e => [Math.round(e[0] * 20), Math.round(e[1] * 20), Math.round(e[2] * 20), Math.round(e[3] * 20), Math.round(e[4] * 100), Math.round(e[5] * 100), Math.round(e[6] * 100), e[7] | 0, Math.round(e[8] * 1000), Math.round(e[9]), Math.round((e[10] ?? 0.5) * 1000)]) : undefined;
    out.recs.push({ s: r.s, pen: r.pen ? 1 : 0, cpm: +(+r.cpm).toFixed(4), sd: typeof r.sd === 'number' ? +r.sd.toFixed(4) : undefined, fx, ev });
  }
  const blob = await new Response(new Blob([JSON.stringify(out)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return blob.size <= 250 * 1024 ? blob : null;
}

const num = (v, a, b, d) => (typeof v === 'number' && isFinite(v) ? clamp(v, a, b) : d);
// someone else's data: rebuild every setting from known values, with the defaults for anything odd
function tlSettingsSafe(s0, paper, tone) {
  const s = s0 && typeof s0 === 'object' ? s0 : {}, f = s.feel && typeof s.feel === 'object' ? s.feel : {};
  return {
    paper, tone, bstep: Math.round(num(s.bstep, 1, STEPS, DEF.bstep)),
    ink: s.ink === 'custom' || INKS.some(i => i.id === s.ink) ? s.ink : 'sumi',
    custom: /^#[0-9a-f]{6}$/i.test(s.custom || '') ? s.custom : DEF.custom,
    density: num(s.density, 0, 1, DEF.density), amount: num(s.amount, 0, 1, DEF.amount), bleed: num(s.bleed, 0, 1, DEF.bleed),
    kasure: num(s.kasure, 0, 1, DEF.kasure), touch: s.touch === 'dyn' ? 'dyn' : 'std', pace: num(s.pace, 90, 900, DEF.pace), splatter: !!s.splatter, drops: !!s.drops, vertical: !!s.vertical, harai: s.harai !== false,
    feel: { thick: num(f.thick, 1, 80, 8), fast: num(f.fast, 20, 3000, 250), min: num(f.min, 0.1, 1, 0.45), press: num(f.press, 0.1, 5, 1.6), wet: num(f.wet, 0, 2, 0.5), lean: num(f.lean, 0, 1, 0.85),
      inDep: num(f.inDep, 0, 8, 3), rKeep: num(f.rKeep, 0, 1, 0.7), rLen: num(f.rLen, 0.05, 0.6, 0.2), rTurn: num(f.rTurn, 0, 0.8, 0.22) },
    ...(s.nb && typeof s.nb === 'object' ? { nb: Object.fromEntries(NB_KEYS.map(k => [k, s.nb[k] === true])), load: num(s.load, 0, 1, 1), inkV: [2, 3, 4].includes(s.inkV) ? s.inkV : 1 } : {}),
  };
}
async function tlUnpack(blob) {
  const rd = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > 4e6) throw new Error('too big'); parts.push(value); }
  const d = JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
  if (!d || d.v !== 1 || !PAPERS[d.paper] || !Array.isArray(d.recs) || d.recs.length > 400) throw new Error('bad data');
  const tone = TONES[d.tone] ? d.tone : 'white', k = PAPERS[d.paper], lim = (v, hi) => num(v, -hi, hi * 2, 0);
  let total = 0;
  const recs = d.recs.map((r) => {
    if (!r || !Array.isArray(r.ev) || r.ev.length < 2 || (total += r.ev.length) > 300000) throw new Error('bad stroke');
    let x = 0, y = 0, t = 0;
    const ev = [];
    for (const e of r.ev) {
      if (!Array.isArray(e)) continue;
      if (e[0] === 'b') { x = num(e[1], -1e6, 1e6, 0); y = num(e[2], -1e6, 1e6, 0); t = 0; ev.push(['b', lim(x / 20, k.w), lim(y / 20, k.h), 0, num(e[3], -100, 100, -100) / 100, num(e[4], 0, 400, 0)]); }
      else if (e[0] === 's') ev.push(['s', num(e[1], 0, 400, 0)]);
      else if (e[0] === 'k') ev.push(['k', num(e[1], 0, 100, 0) / 100, num(e[2], -700, 700, 0) / 100]);
      else if (e[0] === 'e') ev.push(['e', num(e[1], 0, 600000, t)]);
      else { x += num(e[0], -1e5, 1e5, 0); y += num(e[1], -1e5, 1e5, 0); t += num(e[2], 0, 60000, 16); ev.push(['a', lim(x / 20, k.w), lim(y / 20, k.h), t, num(e[3], -100, 100, -100) / 100]); }
    }
    if (ev[0][0] !== 'b') throw new Error('bad stroke');
    if (ev[ev.length - 1][0] !== 'e') ev.push(['e', t]);
    // drops and splashes as recorded (absent in older shares: none are made up then)
    const fx = (Array.isArray(r.fx) ? r.fx.slice(0, 200) : []).filter(e => Array.isArray(e) && e.length >= 10).map(e => [
      lim(e[0] / 20, k.w), lim(e[1] / 20, k.h), lim(e[2] / 20, k.w), lim(e[3] / 20, k.h), num(e[4], 1, 3000, 50) / 100,
      num(e[5], 0, 400, 100) / 100, num(e[6], 0, 100, 90) / 100, Math.round(num(e[7], 3, 12, 6)), num(e[8], 0, 300, 50) / 1000, num(e[9], 0, 600000, 0), num(e[10], 0, 1000, 500) / 1000]);
    return { s: tlSettingsSafe(r.s, d.paper, tone), pen: !!r.pen, cpm: num(r.cpm, 0.2, 40, 3), sd: num(r.sd, 0, 100, null), fx, ev };
  });
  const seal = d.seal && typeof d.seal.chars === 'string' ? { chars: Array.from(d.seal.chars).slice(0, 4).join(''), style: d.seal.style === 'shu' ? 'shu' : 'haku' } : null;
  return { paper: d.paper, tone, seal, recs };
}

var play = { on: false, recs: [], i: 0, B: null, local: 0, ei: 0, wait: 0, speed: 1, last: 0, seal: null, fin: null };
const PLAY_GAP = 0.45, PLAY_FADE = 0.4;
// how early the dissolve into the real image starts, and how long it takes (s); the work's page can tune
// these with ?debug-mode (passed as &lead=&settle= and live via postMessage)
const playTune = (() => { const q = new URLSearchParams(location.search), n = (k, a, b, d) => { const v = parseFloat(q.get(k)); return isFinite(v) ? clamp(v, a, b) : d; };
  const m = q.get('morph');
  return { lead: n('lead', -3, 3, -0.3), settle: n('settle', 0.1, 3, 1.2), mode: m === 'auto' || m === 'off' ? m : 'on' }; })();
// 自動: scaled to how long the replay runs on screen (≤ about 5 s): a short piece dissolves quickly,
// a long one more slowly; 5 s gives about the hand-tuned 0.4 s / 1.5 s
const autoTune = (dur) => ({ lead: clamp(dur * 0.08, 0.15, 0.5), settle: clamp(dur * 0.3, 0.5, 1.8) });
const playDur = () => (play.total || 0) / (play.speed || 1);
function tuneNow() {
  if (playTune.mode === 'off') return { lead: 0, settle: 0 }; // no dissolve: cut to the real image at the end
  if (playTune.mode === 'auto') return autoTune(playDur());
  return playTune;
}
// Plays by itself once, then stays on the finished work; the ↺ button plays it again. The simulation
// never comes out exactly as the original (the ink runs a little differently each time), so as the
// last stroke settles the picture dissolves slowly into the real finished image.
async function playLoad(id) {
  try {
    const r = await fetch(`i/${id}/strokes.bin`);
    if (!r.ok) throw new Error('http ' + r.status);
    const d = await tlUnpack(await r.blob());
    play.recs = d.recs; play.seal = d.seal;
    S.paper = d.paper; S.tone = d.tone; S.seal = d.seal ? { on: true, text: d.seal.chars, style: d.seal.style } : { on: false, text: '', style: 'haku' };
    // like the video export: at most 6 s a round — the writing within 5 s (real time when it's shorter,
    // sped up when longer), then about 1 s of the finished work
    const total = d.recs.reduce((a, r) => a + (r.ev[r.ev.length - 1][1] || 0) / 1000 + PLAY_GAP, 0) + 0.3;
    play.speed = Math.max(1, total / 5);
    play.total = total - PLAY_GAP; // when the last stroke ends (total already holds the opening wait)
    play.fin = finishedImage();
    setupPaper();
    // the first round starts on blank paper (the work's page keeps the finished image hidden until then)
    try { parent.postMessage({ shodo: 'ready', dur: playDur(), auto: autoTune(playDur()) }, location.origin); } catch (e) {}
    setTimeout(playStart, 250);
  } catch (e) {
    console.warn(e);
    try { parent.postMessage({ shodo: 'fail' }, location.origin); } catch (er) {}
  }
}
// the work's real image, laid exactly over the sheet (only from this site or its image host)
function finishedImage() {
  const q = new URLSearchParams(location.search).get('img');
  let u; try { u = new URL(q, location.href); } catch (e) { return null; }
  if (!(u.origin === location.origin || u.origin === 'https://hanshi.yuya.im')) return null;
  const im = document.createElement('img'); im.className = 'playfin'; im.alt = ''; im.src = u.href;
  stage.appendChild(im); return im;
}
// the work's page asks for another round (its ↺ button)
if (PLAY_ID) addEventListener('message', (e) => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.shodo === 'again' && !play.on) playStart();
  if (e.data.shodo === 'tune') { playTune.lead = clamp(+e.data.lead || 0, -3, 3); playTune.settle = clamp(+e.data.settle || 1.2, 0.1, 3); if (['on', 'auto', 'off'].includes(e.data.mode)) playTune.mode = e.data.mode; }
});
function fade(to, sec) { const f = play.fin; if (!f) return Promise.resolve(); f.style.transition = `opacity ${sec}s ease-in-out`; f.style.opacity = String(to); return new Promise(r => setTimeout(r, sec * 1000)); }
async function playStart() {
  setupPaper(); eng.wipe(); eng.setSeal(null);
  Object.assign(play, { on: true, i: 0, B: null, local: 0, ei: 0, wait: 0.3, last: performance.now(), el: 0, fading: false });
  await fade(0, PLAY_FADE);
  kick();
}
// the dissolve into the real image starts while the last stroke is still being written (PLAY_LEAD
// before the end), so there's no pause in which the replay's small differences can be noticed
function playFadeIn() {
  if (play.fading) return play.fading;
  return (play.fading = fade(1, tuneNow().settle)); // the real image already carries the seal
}
async function playDone() {
  await playFadeIn();
  try { parent.postMessage({ shodo: 'done' }, location.origin); } catch (e) {}
}
function playTick(now) {
  const dt = Math.min(0.1, (now - play.last) / 1000) * play.speed; play.last = now;
  play.el += dt;
  if (!play.fading && play.total - play.el <= tuneNow().lead * play.speed) playFadeIn();
  if (play.wait > 0) { play.wait -= dt; return; }
  const r = play.recs[play.i];
  if (!r) {
    // a negative 溶け込み開始 (debug) waits that long after the last stroke before dissolving
    if (!play.fading && play.total - play.el > tuneNow().lead * play.speed) return;
    play.on = false; playDone(); return;
  }
  const ev = r.ev, T0 = 1e7;
  if (!play.B) {
    eng.params = simParams(r.s); eng.setVertical(!!r.s.vertical);
    // sizes follow the paper (mm), so the stroke comes out the same on any screen
    const cfg = strokeCfg(r.pen, r.s, eng, eng.ppm / r.cpm), b0 = ev[0];
    if (r.sd != null) cfg.seed = r.sd; // the same かすれ pattern as when it was written
    cfg.fxPlay = r.fx; // the same drops and splashes, no new random ones
    play.B = makeBrush(eng, cfg, b0[1] * eng.ppm, b0[2] * eng.ppm, T0, b0[4], b0[5]);
    play.ei = 1; play.local = 0;
  }
  play.local += dt;
  const B = play.B, ms = play.local * 1000;
  while (play.ei < ev.length && ev[play.ei][0] !== 'e' && (ev[play.ei][0] === 's' || ev[play.ei][0] === 'k' || ev[play.ei][3] <= ms)) {
    const e = ev[play.ei++];
    if (e[0] === 'a') B.add(e[1] * eng.ppm, e[2] * eng.ppm, T0 + e[3], e[4]); else if (e[0] === 's') B.touchSize(e[1]); else if (B.tilt) B.tilt(e[1], e[2]);
  }
  B.update(T0 + ms, false);
  if (play.ei < ev.length && ev[play.ei][0] === 'e' && ev[play.ei][1] <= ms) {
    B.end(T0 + ev[play.ei][1]);
    play.B = null; play.i++; play.wait = PLAY_GAP;
  }
  needDraw = true;
}
// keep the real image over the sheet when the frame changes size
if (PLAY_ID) new ResizeObserver(() => { const f = play.fin, r = view.rect; if (f) Object.assign(f.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); }).observe(stage);

/* no page zoom. iOS Safari ignores user-scalable=no, so: block its pinch gestures (the sheet's own
   two-finger zoom runs on pointer events and isn't affected), and if the page ends up zoomed anyway,
   snap it back by re-setting the viewport. An empty touchstart listener lets :active (the logo's press)
   show on iOS. */
document.addEventListener('touchstart', () => {}, { passive: true });
['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
if (window.visualViewport) {
  const vp = document.querySelector('meta[name=viewport]'), vc = vp && vp.content;
  let unzoomT = 0;
  visualViewport.addEventListener('resize', () => {
    if (!vp || visualViewport.scale <= 1.01) return;
    clearTimeout(unzoomT);
    unzoomT = setTimeout(() => { vp.content = vc + ', minimum-scale=1'; requestAnimationFrame(() => { vp.content = vc; }); }, 120);
  });
}
/* 画面の書体: Noto Serif JP, headings ExtraBold (800), the rest Medium (500) */
try { localStorage.removeItem('shodo.uiFont'); } catch (e) {} // left over from the typeface picker (removed)
/* ---------- tips ---------- */
const TIP_ICON = '<svg class="i" viewBox="0 0 24 24"><path d="M4 18c4-1 7-4 9-9l2-5 2 1-2 5c-2 5-5 8-11 9z"/></svg>';
$('tips').innerHTML = [
  ['ゆっくり書くと太く', '筆を押しつけたように太く濃くなり、墨がじわっとにじみます。'],
  ['速く払うとかすれる', '勢いよく払うと細くなり、毛先がかすれます。墨が少ないほどかすれます。'],
  ['長く押さえると太く', '筆を止めて押さえるほど、筆が紙に沈んで線が太くなります。動かすと少しずつ戻ります。マウスならボタンを押したまま止めます。'],
  ['止めて待つと墨だまり', '筆を止めたままにすると墨が紙に吸われて、にじみが広がります。'],
  ['止め・はね・払い', '止めてから離すと角のある止めに、速さを落とさず離すと払いになります。勢いがあるほど先が長く伸びます。'],
  ['画をまたいで墨が減る', '「設定」でオンにすると、一画ごとに満タンに戻らず、書くほどかすれていきます。硯をタップすると墨を継げます。'],
  ['二本指でタップすると取り消し', '三本指タップでやり直し。二本指で広げると拡大、動かすと移動します。パソコンでは ⌘Z / Ctrl+Z で取り消し、⌘ を押しながらスクロールで拡大します。'],
  ['ペンなら筆圧', 'Apple Pencil などのペンでは筆圧で太さが変わります。寝かせると太く、かすれやすくなります。'],
].map(([b, t]) => `<li>${TIP_ICON}<span><b>${b}</b><br>${t}</span></li>`).join('');

/* ---------- start ---------- */
new ResizeObserver(() => { if (eng && eng.kind) layout(); }).observe(stage);
const mq = matchMedia('(prefers-color-scheme: dark)');
(mq.addEventListener ? mq.addEventListener('change', readBg) : mq.addListener(readBg));
new MutationObserver(readBg).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
renderDock();
if (eng) {
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); toast('画面を読み込み直してください', 6000); });
  readBg();
  if (PLAY_ID) document.body.classList.add('play');
  setupPaper();
  paintInkUI();
  restoreSheet();
  if (PLAY_ID) playLoad(PLAY_ID);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { needDraw = true; kick(); });
  if (!S.tipsSeen && !PLAY_ID) setTimeout(() => {
    // the first visit: a short guide, once. Where nothing can be remembered it would come every time, so not there
    let kept = false; if (!S.welcomed) { S.welcomed = true; save(); try { kept = JSON.parse(localStorage.getItem(KEY)).welcomed === true; } catch (e) { /* no storage */ } }
    if (kept && !openSheet && !brush) showSheet('welcomeSheet'); else toast('ゆっくり書くと太く、速く払うとかすれます', 5200);
  }, 600);
}
/*__TEST__*/
