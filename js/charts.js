// SVGチャート（依存ライブラリなし）
import { dirName, sizeLabel } from "./physics.js";

const scoreColor = (s) => (s >= 80 ? "#e8432f" : s >= 60 ? "#f5733b" : s >= 40 ? "#f39c12" : s >= 20 ? "#2e86de" : "#b0bec5");

export function daySvg(list, day, nowHour = "") {
  if (!list.length) return "";
  const W = 720, H = 170, L = 30, R = 30, T = 12, B = 22;
  const n = 24, cw = (W - L - R) / n;
  const maxHb = Math.max(1.0, ...list.map((e) => e.Hb)) * 1.15;
  const tides = list.map((e) => e.h.tideCm).filter((v) => v != null);
  const tMin = Math.min(...tides), tMax = Math.max(...tides);
  const x = (hr) => L + hr * cw + cw / 2;
  const yH = (v) => H - B - (v / maxHb) * (H - T - B);
  const yT = (v) => H - B - ((v - tMin) / (tMax - tMin || 1)) * (H - T - B) * 0.9;
  const yS = (v) => H - B - (v / 100) * (H - T - B);
  let g = "";
  if (day?.best) g += `<rect x="${L + day.from * cw}" y="${T}" width="${(day.to - day.from) * cw}" height="${H - T - B}" fill="#fff1c9"/>`;
  for (const e of list) {
    if (!e.daylight || e.h.time.slice(0, 13) < nowHour) g += `<rect x="${L + e.h.hour * cw}" y="${T}" width="${cw}" height="${H - T - B}" fill="#f0f3f7"/>`;
  }
  for (const e of list) {
    g += `<rect x="${x(e.h.hour) - cw * 0.32}" y="${yH(e.Hb)}" width="${cw * 0.64}" height="${H - B - yH(e.Hb)}" fill="${scoreColor(e.score)}" opacity=".85"><title>${e.h.hour}時 ${sizeLabel(e.Hb)} ${e.Hb.toFixed(2)}m score ${e.score}</title></rect>`;
  }
  if (tides.length > 1) {
    const pts = list.filter((e) => e.h.tideCm != null).map((e) => `${x(e.h.hour)},${yT(e.h.tideCm)}`).join(" ");
    g += `<polyline points="${pts}" fill="none" stroke="#1f7fd1" stroke-width="2" stroke-dasharray="4 3"/>`;
  }
  g += `<polyline points="${list.map((e) => `${x(e.h.hour)},${yS(e.score)}`).join(" ")}" fill="none" stroke="#333" stroke-width="1.5"/>`;
  for (let hr = 0; hr < 24; hr += 3) g += `<text x="${x(hr)}" y="${H - 6}" font-size="11" text-anchor="middle" fill="#6b7b8c">${hr}</text>`;
  for (const v of [0.5, 1, 1.5, 2, 3].filter((v) => v < maxHb)) g += `<text x="${L - 4}" y="${yH(v) + 4}" font-size="10" text-anchor="end" fill="#6b7b8c">${v}</text><line x1="${L}" x2="${W - R}" y1="${yH(v)}" y2="${yH(v)}" stroke="#e3e9ef"/>`;
  g += `<text x="${W - R + 4}" y="${yS(60) + 4}" font-size="10" fill="#333">60</text><line x1="${L}" x2="${W - R}" y1="${yS(60)}" y2="${yS(60)}" stroke="#333" stroke-dasharray="2 4" opacity=".4"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="時間別グラフ">${g}</svg>
  <div class="legend">棒=ブレイク波高[m]（色=評価）／黒線=スコア（点線60=○）／青破線=潮位／黄帯=狙い目／灰=夜間</div>`;
}

export function profileSvg(spot, best) {
  const p = spot.profile;
  if (!p?.length) return '<div class="note">地形データなし</div>';
  const W = 360, H = 170, L = 34, R = 8, T = 18, B = 22;
  const depths = p.map((z) => Math.max(0, -z));
  const maxD = Math.max(10, ...depths) * 1.1, maxX = (p.length - 1) * 100;
  const x = (m) => L + (m / maxX) * (W - L - R);
  const y = (d) => T + (d / maxD) * (H - T - B);
  const pts = depths.map((d, i) => `${x(i * 100)},${y(d)}`).join(" ");
  let g = `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="#d9efff"/>`;
  g += `<polygon points="${x(0)},${H - B} ${pts} ${x(maxX)},${H - B}" fill="#e2c891" stroke="#b08d4f"/>`;
  g += `<line x1="${L}" x2="${W - R}" y1="${T}" y2="${T}" stroke="#1f7fd1" stroke-width="2"/>`;
  if (best) {
    const db = best.Hb / 0.78;
    const bd = Math.min(best.breakDist, maxX);
    g += `<line x1="${L}" x2="${W - R}" y1="${y(db)}" y2="${y(db)}" stroke="#e8432f" stroke-dasharray="3 3"/>`;
    g += `<text x="${W - R - 2}" y="${y(db) - 3}" font-size="10" text-anchor="end" fill="#e8432f">砕波水深 ${db.toFixed(1)}m</text>`;
    g += `<text x="${x(bd)}" y="${T - 4}" font-size="12" text-anchor="middle">🌊</text>`;
  }
  for (const m of [0, 1000, 2000, 3000].filter((m) => m <= maxX)) g += `<text x="${x(m)}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#6b7b8c">${m / 1000}km</text>`;
  for (const d of [5, 10, 20, 40, 80].filter((d) => d < maxD)) g += `<text x="${L - 3}" y="${y(d) + 3}" font-size="9" text-anchor="end" fill="#6b7b8c">-${d}m</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="海底断面">${g}</svg>`;
}

export function windowSvg(spot, best) {
  const w = spot.window;
  if (!w?.length) return '<div class="note">データなし</div>';
  const S = 200, c = S / 2, R = 78;
  const pt = (deg, r) => [c + r * Math.sin((deg * Math.PI) / 180), c - r * Math.cos((deg * Math.PI) / 180)];
  const step = 360 / w.length;
  const poly = w.map((v, i) => pt(i * step, 12 + v * (R - 12)).join(",")).join(" ");
  let g = `<circle cx="${c}" cy="${c}" r="${R}" fill="#eef6ff" stroke="#c7d6e6"/><circle cx="${c}" cy="${c}" r="${R / 2}" fill="none" stroke="#dde7f1"/>`;
  g += `<polygon points="${poly}" fill="#3fb6ff" fill-opacity=".45" stroke="#1f7fd1"/>`;
  const [fx, fy] = pt(spot.facing, R);
  g += `<line x1="${c}" y1="${c}" x2="${fx}" y2="${fy}" stroke="#0b3a6e" stroke-width="2"/>`;
  if (spot.bestSwell) for (const d of spot.bestSwell) { const [x, y] = pt(d, R); g += `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="#2ecc71" stroke-dasharray="3 2"/>`; }
  if (best?.dom) { const [x, y] = pt(best.dom.dir, R + 4); g += `<circle cx="${x}" cy="${y}" r="6" fill="#e8432f"/>`; }
  for (const [d, t] of [[0, "N"], [90, "E"], [180, "S"], [270, "W"]]) { const [x, y] = pt(d, R + 14); g += `<text x="${x}" y="${y + 4}" font-size="11" text-anchor="middle" fill="#4b5d70">${t}</text>`; }
  g += `<circle cx="${c}" cy="${c}" r="3" fill="#0b3a6e"/>`;
  return `<svg viewBox="0 0 ${S} ${S}" width="100%" style="max-height:230px" role="img" aria-label="スウェルウィンドウ">${g}</svg>
  <div class="legend">青=うねりが届く方位（外側ほど開けている）／紺線=ポイントの向き(${dirName(spot.facing)})／緑破線=得意なうねり範囲／赤点=狙い目時刻の主うねり</div>`;
}
