// 時間ごとの評価 → その日のベストタイム（良波確率つき）
import { evaluateHour, goodProbability, ratingSymbol } from "./physics.js";

export const GOOD = 60;

export function isDaylight(h, sun) {
  const s = sun?.[h.date];
  if (!s) return h.hour >= 5 && h.hour <= 18;
  const rise = +s.rise.slice(11, 13) + +s.rise.slice(14, 16) / 60, set = +s.set.slice(11, 13) + +s.set.slice(14, 16) / 60;
  return h.hour >= Math.floor(rise - 0.5) && h.hour <= Math.floor(set - 0.5);
}

// 同じスポット・時刻なら画面が違っても同じ確率になるよう、乱数シードを固定する
export function probSeed(spot, h) {
  let x = 7;
  for (const c of spot.id + h.time) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return x;
}

export function evaluateSpot(spot, built, prefs, { withProb = false, now = new Date() } = {}) {
  const { hours, sun } = built;
  const nowMs = now.getTime();
  const evals = hours.map((h, i) => {
    const ev = evaluateHour(spot, h, prefs);
    const next = hours[i + 3] ? evaluateHour(spot, hours[i + 3], prefs) : null;
    ev.trend = next ? (next.Hb > ev.Hb * 1.1 ? "up" : next.Hb < ev.Hb * 0.9 ? "down" : "flat") : "flat";
    ev.daylight = isDaylight(h, sun);
    ev.h = h;
    return ev;
  });
  if (withProb) {
    evals.forEach((ev) => {
      if (!ev.daylight) return;
      const lead = (new Date(ev.h.time + ":00+09:00").getTime() - nowMs) / 3600000;
      ev.prob = goodProbability(spot, ev.h, prefs, lead, { seed: probSeed(spot, ev.h), threshold: GOOD });
    });
  }
  return evals;
}

export function dailyBest(evals, { after = null } = {}) {
  const byDate = {};
  for (const ev of evals) (byDate[ev.h.date] ??= []).push(ev);
  return Object.entries(byDate).map(([date, list]) => {
    const all = list.filter((e) => e.daylight);
    const future = after ? all.filter((e) => e.h.time.slice(0, 13) >= after) : all;
    const day = future.length ? future : all;
    if (!day.length) return { date, best: null };
    const key = (e) => (e.prob != null ? e.prob * 100 + e.score * 0.01 : e.score);
    const best = day.reduce((a, b) => (key(b) > key(a) ? b : a));
    // ベスト時刻の前後で同等（スコア差7以内）の時間帯を連結してウィンドウにする
    let i0 = day.indexOf(best), i1 = i0;
    // 最大4時間まで、スコアが高い側の隣接時刻から広げる
    const ok = (j, ref) => j >= 0 && j < day.length && day[j].score >= best.score - 6 && Math.abs(day[j].h.hour - day[ref].h.hour) === 1;
    while (i1 - i0 < 3) {
      const l = ok(i0 - 1, i0) ? day[i0 - 1].score : -1, r = ok(i1 + 1, i1) ? day[i1 + 1].score : -1;
      if (l < 0 && r < 0) break;
      if (l >= r) i0--; else i1++;
    }
    const window = day.slice(i0, i1 + 1);
    const avg = day.reduce((a, e) => a + e.score, 0) / day.length;
    return {
      date, best, window, from: window[0].h.hour, to: window[window.length - 1].h.hour + 1,
      min: Math.min(...day.map((e) => e.score)), max: Math.max(...day.map((e) => e.score)), avg, day,
      symbol: ratingSymbol(best.score),
    };
  });
}

export function currentEval(evals, now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 13);
  return evals.find((e) => e.h.time.slice(0, 13) === jst) || evals[0];
}
