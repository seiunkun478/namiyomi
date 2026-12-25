// 波の物理モデル（砕波・地形・風・潮）とスコアリング
export const G = 9.81;

export const SLOPE_TAN = { "遠浅": 0.012, "やや遠浅": 0.018, "普通": 0.025, "やや深い": 0.035, "ドン深": 0.05 };
export const LEVELS = {
  beginner: { label: "初級", ideal: [0.35, 0.9], max: 1.4 },
  intermediate: { label: "中級", ideal: [0.6, 1.5], max: 2.3 },
  advanced: { label: "上級", ideal: [0.9, 2.6], max: 4.0 },
};
export const BOARDS = {
  short: { label: "ショート", xi: [0.45, 1.3] },
  mid: { label: "ミッド/ファン", xi: [0.3, 1.0] },
  long: { label: "ロング", xi: [0.15, 0.6] },
};
const TIDE_TARGET = { low: 0.1, "low-mid": 0.3, mid: 0.5, "mid-high": 0.7, high: 0.9 };
const DIR16 = ["北", "北北東", "北東", "東北東", "東", "東南東", "南東", "南南東", "南", "南南西", "南西", "西南西", "西", "西北西", "北西", "北北西"];

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const angleDiff = (a, b) => ((a - b + 540) % 360) - 180;
export const dirName = (deg) => DIR16[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

export const deepWaterLength = (T) => (G * T * T) / (2 * Math.PI);

// Komar & Gaynor (1972): 砕波高 Hb = 0.39 g^0.2 (T H0^2)^0.4
export function breakerHeight(H0, T) {
  if (!(H0 > 0) || !(T > 0)) return 0;
  return 0.39 * Math.pow(G, 0.2) * Math.pow(T * H0 * H0, 0.4);
}

// 波浪エネルギーフラックス（深海）P ≈ ρg²H²T/64π ≈ 0.49 H² T [kW/m]
export const wavePower = (H, T) => 0.49 * H * H * T;

// Iribarren数 ξb = tanβ / sqrt(Hb/L0)
export const iribarren = (tanB, Hb, T) => (Hb > 0 && T > 0 ? tanB / Math.sqrt(Hb / deepWaterLength(T)) : 0);

export function breakerType(xi) {
  if (xi < 0.4) return { key: "spilling", label: "崩れ波（厚め・ゆるい）", short: "厚め" };
  if (xi < 1.0) return { key: "plunging", label: "巻き波（ほどよく掘れる）", short: "掘れ気味" };
  if (xi < 2.0) return { key: "plunging-hard", label: "強い巻き波（速い・ダンパー気味）", short: "速い" };
  return { key: "surging", label: "砕け寄せ波（岸際でドカ割れ）", short: "ショアブレイク" };
}

export function sizeLabel(h) {
  const t = [[0.15, "フラット"], [0.3, "スネ"], [0.45, "ヒザ"], [0.6, "モモ"], [0.8, "コシ"], [1.0, "ハラ"], [1.2, "ムネ"],
    [1.4, "カタ"], [1.7, "アタマ"], [2.1, "頭オーバー"], [2.6, "頭半"], [3.2, "ダブル"]];
  for (const [lim, name] of t) if (h < lim) return name;
  return "ダブル以上";
}

export function sizeText(Hb) {
  if (Hb < 0.15) return "フラット";
  const lo = sizeLabel(Hb * 0.7), hi = sizeLabel(Hb), set = sizeLabel(Hb * 1.3);
  let s = lo === hi ? lo : `${lo}〜${hi}`;
  if (set !== hi) s += ` set${set}`;
  return s;
}

export function windInfo(windDir, speed, facing) {
  const landDir = (facing + 180) % 360;
  const rel = Math.abs(angleDiff(windDir, landDir));
  let kind;
  if (speed < 1.0) kind = "無風";
  else if (rel <= 30) kind = "オフショア";
  else if (rel <= 75) kind = "サイドオフ";
  else if (rel <= 105) kind = "サイド";
  else if (rel <= 150) kind = "サイドオン";
  else kind = "オンショア";
  const strength = speed < 2 ? "微" : speed < 4 ? "弱" : speed < 7 ? "中" : "強";
  return { kind, strength, rel, offshoreComp: Math.cos((rel * Math.PI) / 180), label: kind === "無風" ? "(ほぼ無風)" : `${kind}(${strength})${dirName(windDir)}` };
}

export function windScore(windDir, speed, gust, facing) {
  const w = windInfo(windDir, speed, facing);
  const f = w.offshoreComp;
  let s;
  if (speed < 1.5) s = 1.0;
  else if (f > 0.5) s = speed <= 6 ? 1.0 : speed <= 10 ? lerp(1.0, 0.55, (speed - 6) / 4) : clamp(0.55 - (speed - 10) * 0.08, 0.2, 0.55);
  else if (f > -0.3) s = speed <= 2 ? 0.9 : clamp(0.9 - (speed - 2) * 0.12, 0.12, 0.9);
  else s = clamp(1 - (speed - 1) * 0.25, 0.05, 1);
  if (gust && gust - speed > 5) s *= 0.9;
  return { score: s, info: w };
}

// 方位ごとのスウェルウィンドウ（地形由来の開け具合）と屈折による減衰
export function exposure(spot, dir) {
  const w = spot.window;
  if (!w || !w.length) return 1;
  const step = 360 / w.length;
  const x = ((((dir % 360) + 360) % 360) / step);
  const i0 = Math.floor(x) % w.length, i1 = (i0 + 1) % w.length, t = x - Math.floor(x);
  return lerp(w[i0], w[i1], t);
}

export function directionFactor(spot, dir, T) {
  const rel = Math.abs(angleDiff(dir, spot.facing));
  if (rel >= 100) return 0.03;
  // 長周期ほど浅海で屈折して岸に正対しやすい → 斜め入射でも減衰が小さい
  const p = clamp(1.0 - (T - 6) * 0.08, 0.35, 1.0);
  const refr = Math.pow(Math.max(Math.cos((rel * Math.PI) / 180), 0.08), p);
  const exp = exposure(spot, dir);
  return Math.sqrt(clamp(refr * (0.15 + 0.85 * exp), 0, 1));
}

function inRange(dir, [a, b]) {
  const d = ((dir - a) % 360 + 360) % 360, w = ((b - a) % 360 + 360) % 360;
  return d <= w;
}
export function swellDirQuality(spot, dir) {
  if (!spot.bestSwell) return 1;
  if (inRange(dir, spot.bestSwell)) return 1;
  const out = Math.min(Math.abs(angleDiff(dir, spot.bestSwell[0])), Math.abs(angleDiff(dir, spot.bestSwell[1])));
  return clamp(1 - out / 70, 0.35, 1);
}

export function periodScore(T) {
  return clamp(smoothstep(4, 11, T) * 0.85 + 0.15, 0.15, 1);
}

function trapezoid(x, lo0, lo1, hi1, hi0) {
  if (x <= lo0 || x >= hi0) return 0;
  if (x < lo1) return (x - lo0) / (lo1 - lo0);
  if (x > hi1) return (hi0 - x) / (hi0 - hi1);
  return 1;
}

export function sizeScore(Hb, levelKey) {
  const L = LEVELS[levelKey] || LEVELS.intermediate;
  const s = trapezoid(Hb, 0.12, L.ideal[0], L.ideal[1], L.max * 1.25);
  return Math.max(s, Hb > L.max * 1.25 ? 0.05 : 0);
}

export function tideScore(spot, level01, rising, rangeM) {
  if (spot.bestTide === "any" || level01 == null) return 1;
  const target = TIDE_TARGET[spot.bestTide] ?? 0.5;
  const sens = (spot.bottom === "reef" ? 1.5 : spot.bottom === "sand-reef" ? 1.2 : 1.0) * clamp(rangeM / 1.2, 0.25, 1);
  let s = 1 - sens * Math.abs(level01 - target) * 1.1;
  if (rising && level01 > 0.15 && level01 < 0.65) s += 0.06; // 上げ始め〜上げ5分の経験則
  return clamp(s, 0.2, 1);
}

export function tideStageLabel(level01, rising) {
  if (level01 == null) return "";
  const pct = Math.round(level01 * 10);
  if (pct <= 1) return "干潮付近";
  if (pct >= 9) return "満潮付近";
  return rising ? `上げ${pct}分` : `下げ${10 - pct}分`;
}

export function wetsuit(sst) {
  if (sst == null) return "";
  if (sst < 13) return "5/4mmセミドライ＋ブーツ・グローブ";
  if (sst < 16) return "5/3mmセミドライ（ブーツ推奨）";
  if (sst < 19) return "3/2mmフルスーツ〜セミドライ";
  if (sst < 22) return "3/2mmフル or スプリング";
  if (sst < 25) return "タッパー/スプリング";
  return "海パン・ラッシュガード";
}

// 1時間分のコンディション評価
export function evaluateHour(spot, h, prefs = {}) {
  const level = prefs.level || "intermediate";
  const board = BOARDS[prefs.board] || BOARDS.short;
  const comps = [
    { kind: "swell", H: h.swellH, T: h.swellT, dir: h.swellDir },
    { kind: "swell2", H: h.swell2H, T: h.swell2T, dir: h.swell2Dir },
    { kind: "wind", H: h.windWaveH, T: h.windWaveT, dir: h.windWaveDir },
  ].filter((c) => c.H > 0.02 && c.T > 0 && c.dir != null);
  if (!comps.length && h.waveH > 0) comps.push({ kind: "swell", H: h.waveH, T: h.waveT || 6, dir: h.waveDir ?? spot.facing });

  let e2 = 0, eT = 0, eWind = 0, eSum = 0, dom = null;
  for (const c of comps) {
    c.k = directionFactor(spot, c.dir, c.T);
    c.Hb = breakerHeight(c.H * c.k, c.T);
    const e = c.Hb * c.Hb;
    e2 += e; eT += e * c.T; eSum += e;
    if (c.kind === "wind") eWind += e;
    if (!dom || c.Hb > dom.Hb) dom = c;
  }
  const Hb = Math.sqrt(e2) * (spot.sizeFactor || 1);
  const T = eSum > 0 ? eT / eSum : (h.swellT || 0);
  const windShare = eSum > 0 ? eWind / eSum : 0;

  // 地形：砕波水深 db = Hb/0.78、潮位で汀線から砕波点までの距離が変わる
  const tanB = SLOPE_TAN[spot.slope] ?? 0.025;
  const db = Hb / 0.78;
  const dEta = h.tideDev ?? 0; // 当日平均潮位からの偏差 [m]
  const breakDist = Math.max(0, (db - dEta) / tanB);
  const reefLike = spot.bottom === "reef" || spot.bottom === "point";
  const xiTan = reefLike ? Math.max(tanB, 0.06) : tanB;
  const xi = iribarren(xiTan, Math.max(Hb, 0.05), Math.max(T, 3));
  const bt = breakerType(xi);

  const sizeS = sizeScore(Hb, level);
  const minHb = spot.minHb || 0.3;
  const breakGate = smoothstep(minHb * 0.55, minHb, Hb);
  const widthS = reefLike ? 1 : smoothstep(12, 45, breakDist);
  const [x0, x1] = board.xi;
  const shapeS = xi < x0 ? clamp(0.6 + 0.4 * xi / x0, 0.6, 1) : xi > x1 ? clamp(1 - (xi - x1) * 0.35, 0.3, 1) : 1;
  const breakS = clamp(breakGate * 0.7 + 0.3, 0.05, 1) * clamp(widthS * 0.7 + 0.3, 0.05, 1) * shapeS;
  const periodS = periodScore(dom ? (dom.kind === "wind" ? T : dom.T) : T);
  const cleanS = clamp(1 - 0.6 * windShare, 0.3, 1);
  const wind = windScore(h.windDir ?? 0, h.windSpeed ?? 0, h.windGust, spot.facing);
  const tideS = tideScore(spot, h.tide01, h.tideRising, h.tideRange ?? 1);
  const dirS = dom ? swellDirQuality(spot, dom.dir) : 1;
  let cross = 0;
  if (h.swell2H > 0.35 * (h.swellH || 0) && h.swell2H > 0.2 && Math.abs(angleDiff(h.swell2Dir, h.swellDir)) > 25) cross = reefLike ? -0.04 : 0.04;

  const parts = [[sizeS, 3], [wind.score, 2.5], [breakS, 2], [periodS, 1.2], [tideS, 1], [cleanS, 1], [dirS, 0.8]];
  let lw = 0, ws = 0;
  for (const [s, w] of parts) { lw += w * Math.log(Math.max(s, 0.03)); ws += w; }
  // 加重幾何平均を1.6乗：全要素が揃って初めて高得点になるようにする
  let score = Math.exp((lw / ws) * 1.6) * (1 + cross);
  score *= smoothstep(0.12, 0.3, Hb);
  score = Math.round(clamp(score * 100, 0, 100));

  return {
    score, Hb, T, xi, breakerType: bt, breakDist, windShare, dom, comps,
    wind: wind.info, power: wavePower(h.swellH || h.waveH || 0, h.swellT || h.waveT || 0), cross,
    factors: { size: sizeS, wind: wind.score, break: breakS, breakGate, width: widthS, shape: shapeS, period: periodS, clean: cleanS, tide: tideS, dir: dirS },
  };
}

export function ratingSymbol(score) {
  if (score >= 80) return "◎";
  if (score >= 60) return "○";
  if (score >= 40) return "△";
  if (score >= 20) return "▽";
  return "×";
}

// 予報誤差を考慮した「良い波に乗れる確率」（モンテカルロ）
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rnd) {
  const u = Math.max(rnd(), 1e-9), v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function goodProbability(spot, h, prefs, leadHours = 0, { n = 120, threshold = 60, seed = 1 } = {}) {
  const rnd = mulberry32(seed);
  const days = Math.max(0, Math.round(leadHours)) / 24;
  const sH = 0.15 + 0.03 * days, sWind = 1.0 + 0.25 * days, sWDir = 20 + 4 * days, sDir = 10 + 2 * days;
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const fH = Math.exp(gauss(rnd) * sH);
    const p = {
      ...h,
      swellH: (h.swellH || 0) * fH, swell2H: (h.swell2H || 0) * fH, windWaveH: (h.windWaveH || 0) * Math.exp(gauss(rnd) * sH),
      swellT: (h.swellT || 0) * (1 + gauss(rnd) * 0.08), swellDir: (h.swellDir || 0) + gauss(rnd) * sDir,
      windSpeed: Math.max(0, (h.windSpeed || 0) + gauss(rnd) * sWind), windDir: (h.windDir || 0) + gauss(rnd) * sWDir,
    };
    // 地形モデル自体の誤差（サンドバーの変化など）として±8点のばらつきも加える
    if (evaluateHour(spot, p, prefs).score + gauss(rnd) * 8 >= threshold) ok++;
  }
  return ok / n;
}
