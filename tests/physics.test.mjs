import test from "node:test";
import assert from "node:assert/strict";
import { breakerHeight, iribarren, breakerType, windInfo, evaluateHour, goodProbability, sizeLabel, directionFactor } from "../js/physics.js";
import { dailyBest } from "../js/forecast.js";

const kugenuma = { id: "k", facing: 190, slope: "遠浅", bottom: "sand", minHb: 0.35, bestSwell: [150, 220], bestTide: "mid", sizeFactor: 1 };
const tsujido = { ...kugenuma, id: "t", slope: "ドン深", minHb: 0.85 };
const base = { swellH: 0.3, swellT: 9, swellDir: 190, windWaveH: 0.1, windWaveT: 3, windWaveDir: 190, windSpeed: 2, windDir: 10, tide01: 0.5, tideRising: true, tideRange: 1, tideDev: 0, sst: 18 };

test("砕波高は周期が長いほど大きい", () => {
  assert.ok(breakerHeight(1, 12) > breakerHeight(1, 6));
  assert.ok(Math.abs(breakerHeight(1, 10) - 1.55) < 0.05);
});

test("イリバーレン数で砕波タイプを分類", () => {
  assert.equal(breakerType(iribarren(0.012, 0.8, 8)).key, "spilling");
  assert.equal(breakerType(0.7).key, "plunging");
  assert.equal(breakerType(3).key, "surging");
});

test("南向きのポイントで北風はオフショア", () => {
  assert.equal(windInfo(10, 4, 190).kind, "オフショア");
  assert.equal(windInfo(190, 4, 190).kind, "オンショア");
  assert.equal(windInfo(100, 4, 190).kind, "サイド");
});

test("小波の日は遠浅（鵠沼）がドン深（辻堂）より高評価", () => {
  const k = evaluateHour(kugenuma, base), t = evaluateHour(tsujido, base);
  assert.ok(k.score > t.score + 10, `${k.score} vs ${t.score}`);
});

test("サイズが上がるとドン深との差が縮まる", () => {
  const big = { ...base, swellH: 1.4, swellT: 11 };
  const smallGap = evaluateHour(kugenuma, base).score - evaluateHour(tsujido, base).score;
  const bigGap = evaluateHour(kugenuma, big).score - evaluateHour(tsujido, big).score;
  assert.ok(bigGap < smallGap);
});

test("オンショア強風で評価が下がる", () => {
  const on = { ...base, windSpeed: 8, windDir: 190 };
  assert.ok(evaluateHour(kugenuma, on).score < evaluateHour(kugenuma, base).score - 20);
});

test("背後からのうねりはほぼ届かない", () => {
  assert.ok(directionFactor(kugenuma, 10, 10) < 0.2);
  assert.ok(directionFactor(kugenuma, 190, 10) > 0.95);
});

test("確率は0〜1で、良い条件ほど高い", () => {
  const good = goodProbability(kugenuma, { ...base, swellH: 0.8 }, {}, 0);
  const bad = goodProbability(kugenuma, { ...base, swellH: 0.8, windSpeed: 9, windDir: 190 }, {}, 0);
  assert.ok(good >= 0 && good <= 1 && bad >= 0 && bad <= 1);
  assert.ok(good > bad);
});

test("サイズ表記", () => {
  assert.equal(sizeLabel(0.5), "モモ");
  assert.equal(sizeLabel(1.1), "ムネ");
});

test("ベストタイムは風が弱い朝を選ぶ", () => {
  const evals = Array.from({ length: 24 }, (_, hr) => {
    const h = { ...base, swellH: 0.8, time: `2026-12-25T${String(hr).padStart(2, "0")}:00`, date: "2026-12-25", hour: hr,
      windSpeed: hr < 10 ? 2 : 8, windDir: hr < 10 ? 10 : 190 };
    return { ...evaluateHour(kugenuma, h), h, daylight: hr >= 6 && hr <= 17 };
  });
  const [d] = dailyBest(evals);
  assert.ok(d.best.h.hour >= 6 && d.best.h.hour < 10, `best ${d.best.h.hour}`);
  assert.equal(d.from, 6);
});
