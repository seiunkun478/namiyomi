// 地形 × 予報 からアドバイス文を生成
import { dirName, sizeText, sizeLabel, wetsuit, tideStageLabel, exposure, angleDiff, SLOPE_TAN, LEVELS } from "./physics.js";

const fmtH = (h) => `${h}:00`;
const pct = (p) => `${Math.round(p * 100)}%`;

function slopeSentence(spot) {
  const b = spot.bathy || {};
  const deep = b.depth1000 != null ? `沖1kmで水深約${Math.round(b.depth1000)}m` : "";
  const map = {
    "遠浅": "遠浅：沖のサンドバーから岸までゆっくり浅くなるため、小さいうねりでも割れやすく、波は厚め・長く乗れる傾向。",
    "やや遠浅": "やや遠浅：小波から反応しやすいが、サイズが上がるとワイドに閉じやすい。",
    "普通": "標準的な深さ：サイズに応じて割れる位置が素直に変わる。",
    "やや深い": "やや深い：小波だと岸寄りで割れやすく、ある程度のサイズでまとまる。",
    "ドン深": "ドン深（急深）：岸近くまで深いため、小さいうねりは沖で割れずショアブレイクに。並以上のサイズでパワフルに掘れる。",
  };
  return `${map[spot.slope] || ""}${deep ? `（海底地形データ: ${deep}）` : ""}`;
}

function blockedDirs(spot) {
  if (!spot.window) return [];
  const out = [];
  for (let d = 0; d < 360; d += 5) {
    const rel = Math.abs(angleDiff(d, spot.facing));
    if (rel > 70) continue;
    const e = exposure(spot, d);
    if (e < 0.6) out.push({ d, e, km: spot.fetchKm?.[d / 5] });
  }
  return out;
}

export function terrainSummary(spot) {
  const blocked = blockedDirs(spot);
  let windowText = "前面の外洋が大きく開けており、多方向のうねりを受けやすい。";
  if (blocked.length) {
    const names = [...new Set(blocked.map((b) => dirName(b.d)))];
    const near = blocked.reduce((a, b) => ((b.km ?? 999) < (a.km ?? 999) ? b : a));
    windowText = `${names.join("・")}方向は${near.km != null && near.km < 200 ? `約${near.km}km先の陸地/島` : "陸地"}に遮られ、うねりが減衰しやすい。`;
  }
  const off = dirName((spot.facing + 180) % 360);
  return [
    { k: "ボトム", v: { sand: "砂", reef: "岩・リーフ", "sand-reef": "砂＋岩混じり", gravel: "玉砂利", rivermouth: "河口（リバーマウス）", point: "ポイント" }[spot.bottom] || spot.bottom },
    { k: "勾配", v: slopeSentence(spot) },
    { k: "向き", v: `${dirName(spot.facing)}向き（オフショアは${off}寄りの風）` },
    { k: "得意なうねり", v: `${dirName(spot.bestSwell[0])}〜${dirName(spot.bestSwell[1])}` },
    { k: "スウェルウィンドウ", v: windowText },
    { k: "得意な潮", v: { low: "干潮", "low-mid": "干潮〜潮半分", mid: "潮半分前後", "mid-high": "潮半分〜満潮", high: "満潮", any: "潮の影響は小さい" }[spot.bestTide] },
    { k: "割れ始める目安", v: `ブレイク波高 ${sizeLabel(spot.minHb)} 前後から` },
    { k: "レベル", v: spot.level },
  ];
}

export function buildAdvice(spot, day, ctx = {}) {
  const tips = [];
  if (!day?.best) return tips;
  const b = day.best, h = b.h;
  const L = LEVELS[ctx.prefs?.level] || LEVELS.intermediate;

  // 1. ベストタイム
  const probTxt = b.prob != null ? `、良い波に乗れる確率 ${pct(b.prob)}` : "";
  const reasons = [];
  if (b.factors.wind >= 0.9) reasons.push(`風が${b.wind.label}`);
  if (b.factors.tide >= 0.9 && spot.bestTide !== "any") reasons.push(`潮が${tideStageLabel(h.tide01, h.tideRising)}で${spot.name}の得意な潮位`);
  if (b.factors.size >= 0.9) reasons.push(`サイズ${sizeText(b.Hb)}が適正`);
  if (b.factors.period >= 0.8) reasons.push(`うねり周期${b.T.toFixed(0)}秒でパワーがある`);
  if (b.factors.width >= 0.9 && spot.bottom !== "reef") reasons.push("沖のバーでまとまって割れる");
  tips.push({
    icon: "⏰", title: `狙い目: ${fmtH(day.from)}〜${fmtH(day.to)}`,
    text: `スコア${b.score}${probTxt}。${reasons.length ? reasons.join("、") + "。" : "他の時間帯より条件が揃う。"}`,
    level: b.score >= 60 ? "good" : b.score >= 40 ? "ok" : "bad",
  });

  // 2. 地形 × 今日の波：割れ方
  const minHb = spot.minHb || 0.3;
  if (b.Hb < minHb) {
    tips.push({ icon: "🏖", title: "地形的に割れづらいサイズ",
      text: `${spot.slope}${spot.bottom === "reef" ? "のリーフ" : ""}の${spot.name}はブレイク波高${sizeLabel(minHb)}程度から割れ始めますが、予想は${sizeText(b.Hb)}。${spot.slope === "ドン深" || spot.slope === "やや深い" ? "岸際のショアブレイク中心になりそうです。" : "割れても単発になりやすいです。"}`, level: "bad" });
  } else if (b.breakDist < 20 && spot.bottom !== "reef") {
    tips.push({ icon: "🏖", title: "岸寄りでのブレイク",
      text: `推定ブレイク位置は岸から約${Math.round(b.breakDist)}m。${spot.slope}のため、潮が${h.tideDev > 0 ? "満ちている" : "動く"}と更に岸寄りで速く割れます。干き気味の時間帯の方がまとまりやすいです。`, level: "ok" });
  } else {
    tips.push({ icon: "🌊", title: `ブレイク: ${b.breakerType.label}`,
      text: `イリバーレン数 ξ=${b.xi.toFixed(2)}（海底勾配と波形勾配の比）。推定ブレイク位置は岸から約${Math.round(b.breakDist)}m。${b.breakerType.key === "spilling" ? "遠浅で波がゆっくり崩れるため、ロング・ミッドやテイクオフ練習向き。" : b.breakerType.key === "plunging" ? "ショートボードで当て込みやすい適度な掘れ具合。" : "速く掘れてダンパーになりやすいので、ピークの見極めとレイトテイクオフに注意。"}`, level: "info" });
  }

  // 3. 近隣の地形違いでの比較
  if (ctx.alternatives?.length) {
    const alt = ctx.alternatives[0];
    if (alt.score >= b.score + 8) {
      tips.push({ icon: "🧭", title: `今日は${alt.spot.name}の方が良さそう`,
        text: `${alt.spot.name}（${alt.spot.slope}・${dirName(alt.spot.facing)}向き）は${fmtH(alt.from)}〜にスコア${alt.score}。${alt.spot.slope !== spot.slope ? `地形が${spot.slope}→${alt.spot.slope}と違い、` : ""}今日のうねり・風の条件に合っています。`, level: "good" });
    }
  }

  // 4. うねりの向きとスウェルウィンドウ
  if (b.dom) {
    const e = exposure(spot, b.dom.dir);
    const rel = Math.abs(angleDiff(b.dom.dir, spot.facing));
    let t = `主なうねり: ${dirName(b.dom.dir)} ${(b.dom.H).toFixed(1)}m ${b.dom.T.toFixed(0)}秒`;
    if (e < 0.6) t += ` → この方向は地形（島・岬）に遮られ、沖の予報値より小さく入ります（到達率${Math.round(b.dom.k * 100)}%）。`;
    else if (rel > 45) t += ` → 斜めから入るため屈折で減衰（到達率${Math.round(b.dom.k * 100)}%）。${b.dom.T >= 10 ? "長周期なので屈折して回り込みやすいです。" : ""}`;
    else t += " → 正面から入る向きで、地形の影響を受けにくいです。";
    if (b.cross > 0) t += " 2方向のうねりが交差しており、ビーチではピーク（A字）が立ちやすい条件です。";
    if (b.cross < 0) t += " 2方向のうねりが交差しており、リーフではセクションが乱れやすいです。";
    tips.push({ icon: "🧭", title: "うねりの向き", text: t, level: e < 0.6 ? "ok" : "info" });
  }

  // 5. 周期・パワー
  tips.push({ icon: "⚡", title: `波のパワー ${b.power.toFixed(1)} kW/m`,
    text: `沖のエネルギーフラックス（0.49×H²×T）。同じ波高でも周期が長いほど浅瀬で大きく立ち上がり、押しが強くなります。${b.T < 7 ? "今日は短周期の風波主体で、まとまりに欠けやすいです。" : b.T >= 11 ? "長周期のグランドスウェルで、セット間隔が長く一発が重い日です。" : ""}${b.windShare > 0.4 ? " 風波成分が多く、面が乱れやすいです。" : ""}`, level: "info" });

  // 6. 風
  const offDir = dirName((spot.facing + 180) % 360);
  const windDay = day.day.map((e) => e.factors.wind);
  const goodWindHours = day.day.filter((e) => e.factors.wind >= 0.85).map((e) => e.h.hour);
  tips.push({ icon: "🍃", title: `風: ${b.wind.label} ${h.windSpeed?.toFixed(1)}m/s`,
    text: `${spot.name}のオフショアは${offDir}寄り。${goodWindHours.length ? `風が良い時間帯: ${goodWindHours[0]}時〜${goodWindHours[goodWindHours.length - 1] + 1}時。` : "日中は風が合わない予報。"}${Math.min(...windDay) < 0.5 ? "日中に海風（オンショア）が強まると面が崩れるので早い時間が有利です。" : ""}`, level: b.factors.wind >= 0.85 ? "good" : "ok" });

  // 7. 潮
  if (spot.bestTide !== "any" && h.tide01 != null) {
    const ext = (ctx.ext || []).filter((e) => e[0].startsWith(day.date)).map((e) => `${e[2] === "H" ? "満潮" : "干潮"} ${e[0].slice(11)}（${e[1]}cm）`);
    tips.push({ icon: "🌙", title: `潮: ${tideStageLabel(h.tide01, h.tideRising)}（${h.tideCm}cm）`,
      text: `${spot.name}は${{ low: "干潮", "low-mid": "干潮〜潮半分", mid: "潮半分前後", "mid-high": "潮半分〜満潮", high: "満潮" }[spot.bestTide]}が得意。${ext.join(" / ")}。潮位差${(h.tideRange * 100).toFixed(0)}cm${h.tideRange > 1.2 ? "（大きめ：潮で割れ方が大きく変わる日）" : ""}。`, level: b.factors.tide >= 0.85 ? "good" : "ok" });
  }

  // 8. サイズ×レベル
  if (b.Hb > L.max) tips.push({ icon: "⚠️", title: "オーバーサイズ注意", text: `${L.label}向けの上限（${sizeLabel(L.max)}）を超える予想です。湾内・風裏など小さく入るポイントを検討してください。`, level: "bad" });

  // 9. 水温
  if (h.sst != null) tips.push({ icon: "🌡", title: `水温 ${h.sst.toFixed(1)}℃`, text: `推奨: ${wetsuit(h.sst)}。気温 ${h.temp?.toFixed(0) ?? "-"}℃。`, level: "info" });

  // 10. 注意点
  if (spot.hazards) tips.push({ icon: "🚩", title: "地形由来の注意点", text: spot.hazards, level: "info" });
  return tips;
}
