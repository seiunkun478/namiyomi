import { loadSpots, fetchForecasts, loadTides, buildHours, FORECAST_DAYS } from "./data.js";
import { evaluateSpot, dailyBest, currentEval, probSeed, GOOD } from "./forecast.js";
import { goodProbability, ratingSymbol, sizeText, sizeLabel, dirName, tideStageLabel, wetsuit, LEVELS, BOARDS } from "./physics.js";
import { buildAdvice, terrainSummary } from "./advice.js";
import { profileSvg, windowSvg, daySvg } from "./charts.js";

const $app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const symCls = (score) => "s" + Math.min(5, Math.floor(score / 20) + (score >= 80 ? 1 : 0));
const sym = (score) => `<span class="sym ${symCls(score)}">${ratingSymbol(score)}</span>`;
const pct = (p) => `${Math.round(p * 100)}%`;
const arrow = (deg) => (deg == null ? "" : `<span class="arrow" style="transform:rotate(${deg + 180}deg)">↑</span>`);
const nowJst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 13);
const fmtDate = (d) => { const dt = new Date(d + "T00:00:00Z"); return `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}(${WD[dt.getUTCDay()]})`; };

const prefs = Object.assign({ level: "intermediate", board: "short", home: [] }, JSON.parse(localStorage.getItem("nm-prefs") || "{}"));
const savePrefs = () => localStorage.setItem("nm-prefs", JSON.stringify(prefs));

const state = { db: null, fc: null, tides: null, built: {}, evals: {}, days: {}, loadedAt: null, error: null };
const byId = (id) => state.db.spots.find((s) => s.id === id);
const areaOf = (id) => state.db.areas.find((a) => a.id === id);

async function ensureData() {
  if (state.fc && Date.now() - state.loadedAt < 30 * 60000) return;
  state.db ??= await loadSpots();
  const spots = state.db.spots;
  const today = nowJst().slice(0, 10);
  const dates = Array.from({ length: FORECAST_DAYS }, (_, i) => new Date(Date.parse(today) + i * 86400000).toISOString().slice(0, 10));
  const [fc, tides] = await Promise.all([fetchForecasts(spots), loadTides(spots.map((s) => s.tide).filter(Boolean), dates)]);
  state.fc = fc; state.tides = tides; state.loadedAt = Date.now();
  recompute();
}

function recompute() {
  state.evals = {}; state.days = {};
  for (const s of state.db.spots) {
    state.built[s.id] = buildHours(s, state.fc[s.id] || {}, state.tides[s.tide]);
    state.evals[s.id] = evaluateSpot(s, state.built[s.id], prefs);
    state.days[s.id] = dailyBest(state.evals[s.id], { after: nowJst() });
  }
}

// 指定スポットの指定日のベスト時間帯に確率を付与
function withProb(spot, day) {
  if (!day?.best || day.best.prob != null) return day;
  const lead = (Date.parse(day.best.h.time + ":00+09:00") - Date.now()) / 3600000;
  day.best.prob = goodProbability(spot, day.best.h, prefs, lead, { seed: probSeed(spot, day.best.h), threshold: GOOD });
  return day;
}

function setTab(name) {
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.tab === name));
}

function spotRow(s, dayIdx = 0) {
  const ev = currentEval(state.evals[s.id]);
  const day = state.days[s.id][dayIdx];
  const best = day?.best;
  const score = dayIdx === 0 ? ev.score : best?.score ?? 0;
  const tags = `<span class="tag t-${esc(s.slope)}">${esc(s.slope)}</span>${s.bottom === "reef" || s.bottom === "sand-reef" ? '<span class="tag reef">リーフ</span>' : ""}`;
  return `<a class="spot-row" href="#/spot/${s.id}">
    ${sym(score)}
    <span><span class="nm">${esc(s.name)}</span> ${tags}<br><span class="sub">${dayIdx === 0 ? `${sizeText(ev.Hb)}・${esc(ev.wind.label)}` : ""}</span></span>
    <span class="rt">${best ? `<span class="best-chip">狙い目 ${day.from}-${day.to}時</span><br><b>${sym(best.score)}</b> ${sizeLabel(best.Hb)}` : "-"}</span>
  </a>`;
}

function updatedLine() {
  const t = new Date(state.loadedAt + 9 * 3600000).toISOString();
  return `<div class="updated">${fmtDate(t.slice(0, 10))} ${t.slice(11, 16)} 更新・${LEVELS[prefs.level].label}/${BOARDS[prefs.board].label}向け評価 <a href="#/settings">変更</a></div>`;
}

function renderHome() {
  setTab("home");
  const spots = state.db.spots;
  const tops = spots.map((s) => ({ s, d: state.days[s.id][0] })).filter((x) => x.d.best).sort((a, b) => b.d.best.score - a.d.best.score);
  const top = tops[0];
  if (top) withProb(top.s, top.d);
  const areas = state.db.areas.map((a) => {
    const ss = spots.filter((s) => s.area === a.id);
    const evs = ss.map((s) => currentEval(state.evals[s.id]));
    const maxS = Math.max(...evs.map((e) => e.score)), hs = evs.map((e) => e.Hb);
    return `<a href="#/area/${a.id}"><span class="an">${esc(a.name)}</span><span>${sym(maxS)}</span><span class="as">${sizeLabel(Math.min(...hs))}〜${sizeLabel(Math.max(...hs))}</span></a>`;
  }).join("");
  const home = prefs.home.map(byId).filter(Boolean);
  $app.innerHTML = `${updatedLine()}
  ${top ? `<div class="hero"><h2>今日いちばんの狙い目（地形×うねり×風×潮で算出）</h2>
    <div class="big"><a href="#/spot/${top.s.id}">${esc(top.s.name)}</a> ${top.d.from}:00〜${top.d.to}:00</div>
    <div class="meta">${ratingSymbol(top.d.best.score)} スコア${top.d.best.score}・良い波の確率 ${pct(top.d.best.prob)}・${sizeText(top.d.best.Hb)}・${esc(top.d.best.wind.label)}</div></div>` : ""}
  ${home.length ? `<div class="sec-title">★ MyHomeSpot</div><div class="card flat-top">${home.map((s) => spotRow(s)).join("")}</div>` : ""}
  <div class="sec-title">エリアから選ぶ <small>記号=現在のコンディション</small></div>
  <div class="card flat-top"><div class="area-grid">${areas}</div></div>
  <div class="sec-title">今日の狙い目ランキング <small><a href="#/best" style="color:#cfe6ff">すべて見る ›</a></small></div>
  <div class="card flat-top">${tops.slice(0, 5).map((x) => spotRow(x.s)).join("")}</div>
  <div class="card"><div class="note">◎=最高 ○=良い △=まずまず ▽=いまいち ×=厳しい。サイズ・風・地形での割れ方・周期・潮・面・うねり向きを物理モデルで統合評価しています。<a href="#/guide">評価方法の解説</a></div></div>`;
}

function renderArea(id) {
  setTab("home");
  const a = areaOf(id);
  if (!a) return renderHome();
  const ss = state.db.spots.filter((s) => s.area === id);
  $app.innerHTML = `<div class="breadcrumb"><a href="#/">トップ</a> › ${esc(a.name)}</div>${updatedLine()}
  <div class="sec-title">${esc(a.name)} <small>記号=現在／右=今日の狙い目</small></div>
  <div class="card flat-top">${ss.map((s) => spotRow(s)).join("")}</div>
  <div class="card"><div class="note">同じエリアでも<b>遠浅</b>のポイントは小波から割れ、<b>ドン深</b>のポイントはサイズが上がらないと割れません。ポイント名をタップすると地形とベストタイムの詳細が見られます。</div></div>`;
}

function renderBest() {
  setTab("best");
  const list = state.db.spots.map((s) => ({ s, d: withProb(s, state.days[s.id][0]) })).filter((x) => x.d.best)
    .sort((a, b) => b.d.best.prob - a.d.best.prob || b.d.best.score - a.d.best.score);
  $app.innerHTML = `${updatedLine()}<div class="sec-title">今日の狙い目タイム（良い波の確率順）</div>
  <div class="card flat-top"><div class="tbl-wrap"><table class="hourly cmp"><tr><th>ポイント</th><th>狙い目</th><th>確率</th><th>評価</th><th>サイズ</th><th>風</th><th>潮</th></tr>
  ${list.map(({ s, d }) => `<tr><td class="nm"><a href="#/spot/${s.id}">${esc(s.name)}</a><br><small>${esc(areaOf(s.area).name)}・${esc(s.slope)}</small></td>
    <td>${d.from}-${d.to}時</td><td class="prob">${pct(d.best.prob)}</td><td>${sym(d.best.score)}${d.best.score}</td><td>${sizeLabel(d.best.Hb)}</td>
    <td>${esc(d.best.wind.kind)}</td><td>${esc(tideStageLabel(d.best.h.tide01, d.best.h.tideRising))}</td></tr>`).join("")}
  </table></div><div class="note">確率 = 予報誤差（波高±15%〜、風向±20°〜、先の時間ほど拡大）を120通り揺らしたとき、スコア60（○）以上になる割合。</div></div>`;
}

function renderMy() {
  setTab("my");
  const home = prefs.home.map(byId).filter(Boolean);
  $app.innerHTML = `${updatedLine()}<div class="sec-title">★ MyHomeSpot</div><div class="card flat-top">
  ${home.length ? home.map((s) => spotRow(s)).join("") : '<div class="note">ポイント詳細の☆をタップすると登録できます。</div>'}</div>`;
}

function hourRow(ev, isBest) {
  const h = ev.h;
  const past = h.time.slice(0, 13) < nowJst();
  return `<tr class="${isBest ? "best" : ""} ${ev.daylight && !past ? "" : "night"}">
    <td>${h.hour}時</td><td>${sym(ev.score)}<br><small>${ev.score}</small></td>
    <td>${ev.prob != null ? `<b class="prob">${pct(ev.prob)}</b>` : "-"}</td>
    <td><b>${sizeLabel(ev.Hb)}</b><br><small>${ev.Hb.toFixed(2)}m</small></td>
    <td>${ev.dom ? `${arrow(ev.dom.dir)}${dirName(ev.dom.dir)}<br><small>${(h.swellH ?? h.waveH ?? 0).toFixed(1)}m ${(ev.dom.T).toFixed(0)}s</small>` : "-"}</td>
    <td>${arrow(h.windDir)}${esc(ev.wind.kind)}<br><small>${h.windSpeed?.toFixed(1) ?? "-"}m/s</small></td>
    <td>${h.tideCm ?? "-"}<br><small>${esc(tideStageLabel(h.tide01, h.tideRising))}</small></td>
    <td>${esc(ev.breakerType.short)}<br><small>${Math.round(ev.breakDist)}m沖</small></td></tr>`;
}

function renderSpot(id, q) {
  setTab("home");
  const s = byId(id);
  if (!s) {
    $app.innerHTML = `<div class="card"><p>ポイント「${esc(id)}」が見つかりません。</p><p><a href="#/">トップへ戻る</a></p></div>`;
    return;
  }
  const area = areaOf(s.area);
  const evals = evaluateSpot(s, state.built[id], prefs, { withProb: true });
  const days = dailyBest(evals, { after: nowJst() });
  const di = Math.min(+(q.get("d") || 0), days.length - 1);
  const day = days[di];
  const b = day.best;
  const isHome = prefs.home.includes(id);
  const nearby = state.db.spots.filter((o) => o.id !== id && (o.area === s.area || Math.hypot(o.lat - s.lat, (o.lon - s.lon) * 0.8) < 0.3));
  const cmp = nearby.map((o) => ({ spot: o, d: withProb(o, state.days[o.id][di]) })).filter((x) => x.d.best)
    .map((x) => ({ spot: x.spot, score: x.d.best.score, prob: x.d.best.prob, from: x.d.from, to: x.d.to, Hb: x.d.best.Hb, wind: x.d.best.wind }))
    .sort((a, b2) => b2.score - a.score);
  const tips = buildAdvice(s, day, { prefs, alternatives: cmp, ext: state.built[id].ext });
  const showAll = q.get("all") === "1";
  const rows = evals.filter((e) => e.h.date === day.date && (showAll || e.daylight));
  const ref = b?.h;

  $app.innerHTML = `<div class="breadcrumb"><a href="#/">トップ</a> › <a href="#/area/${area.id}">${esc(area.name)}</a> › ${esc(s.name)}</div>
  <div class="spot-head"><div><h1>${esc(s.name)}</h1><div class="sub">${esc(area.name)}・${dirName(s.facing)}向き・<span class="tag t-${esc(s.slope)}">${esc(s.slope)}</span>${esc(s.level)}</div></div>
    <button class="star" id="star" title="MyHomeSpot">${isHome ? "★" : "☆"}</button></div>
  <div class="sec-title">ベストタイム予測 <small>${LEVELS[prefs.level].label}/${BOARDS[prefs.board].label}向け</small></div>
  <div class="card flat-top">
    <div class="day-tabs">${days.map((d, i) => `<button data-d="${i}" class="${i === di ? "on" : ""}">${fmtDate(d.date)}${d.best ? sym(d.best.score) : ""}</button>`).join("")}</div>
    ${b ? `<div class="best-box"><div><div class="t">${fmtDate(day.date)} の${day.date === nowJst().slice(0, 10) ? "これからの" : ""}狙い目</div><div class="w">${day.from}:00〜${day.to}:00</div>
      <div>${sym(b.score)} スコア${b.score}・${sizeText(b.Hb)}・${esc(b.wind.label)}</div></div>
      <div class="pr"><small>良い波に乗れる確率</small><div class="n">${pct(b.prob)}</div><small>予報誤差込み</small></div></div>
    <div class="now-grid">
      <div><div class="l">ブレイク波高</div><div class="v">${sizeLabel(b.Hb)}</div><div class="s">${b.Hb.toFixed(2)}m</div></div>
      <div><div class="l">うねり</div><div class="v">${b.dom ? dirName(b.dom.dir) : "-"}</div><div class="s">${(ref.swellH ?? 0).toFixed(1)}m / ${b.T.toFixed(1)}秒</div></div>
      <div><div class="l">潮</div><div class="v">${esc(tideStageLabel(ref.tide01, ref.tideRising)) || "-"}</div><div class="s">${ref.tideCm ?? "-"}cm${ref.tideSrc === "model" ? "(推定)" : ""}</div></div>
      <div><div class="l">水温</div><div class="v">${ref.sst?.toFixed(1) ?? "-"}℃</div><div class="s">${esc(wetsuit(ref.sst).split("（")[0])}</div></div>
    </div>` : '<div class="note">データがありません</div>'}
    <div class="chart-title" style="padding:8px 12px 0">時間別スコア・ブレイク波高・潮位</div>
    ${daySvg(evals.filter((e) => e.h.date === day.date), day, nowJst())}
    <div class="tbl-wrap"><table class="hourly"><tr><th>時刻</th><th>評価</th><th>確率</th><th>波高</th><th>うねり</th><th>風</th><th>潮位</th><th>割れ方</th></tr>
      ${rows.map((e) => hourRow(e, day.window?.includes(e))).join("")}</table></div>
    <button class="toggle" id="toggleAll">${showAll ? "日中のみ表示" : "夜間を含む24時間を表示"}</button>
  </div>

  <div class="sec-title">地形×予報アドバイス</div>
  <div class="card flat-top"><ul class="advice">${tips.map((t) => `<li class="${t.level}"><span class="ic">${t.icon}</span><span class="tt">${esc(t.title)}</span><span class="tx">${esc(t.text)}</span></li>`).join("")}</ul></div>

  <div class="sec-title">${esc(s.name)}の地形</div>
  <div class="card flat-top">
    <dl class="kv">${terrainSummary(s).map((r) => `<dt>${esc(r.k)}</dt><dd>${esc(r.v)}</dd>`).join("")}</dl>
    <div class="terrain-text"><p>${esc(s.terrain)}</p>${s.tips ? `<p><b>攻略:</b> ${esc(s.tips)}</p>` : ""}</div>
    <div class="charts">
      <div><div class="chart-title">沖方向の海底断面（GEBCO 15秒グリッド）</div>${profileSvg(s, b)}</div>
      <div><div class="chart-title">スウェルウィンドウ（うねりが届く方位）</div>${windowSvg(s, b)}</div>
    </div>
    <div class="note">断面・ウィンドウは全球海底地形データ（約450m/1.8km格子）からの推定で、サンドバーや岩の細部は表現できません。地形の分類（遠浅/ドン深等）は現地情報をもとに設定しています。</div>
  </div>

  <div class="sec-title">近くのポイントと比較（${fmtDate(day.date)}）</div>
  <div class="card flat-top"><div class="tbl-wrap"><table class="hourly cmp"><tr><th>ポイント</th><th>地形</th><th>狙い目</th><th>確率</th><th>評価</th><th>サイズ</th></tr>
    ${[{ spot: s, score: b?.score ?? 0, prob: b?.prob ?? 0, from: day.from, to: day.to, Hb: b?.Hb ?? 0, self: true }, ...cmp].sort((x, y) => y.score - x.score).map((x) =>
      `<tr class="${x.self ? "self" : ""}"><td class="nm"><a href="#/spot/${x.spot.id}?d=${di}">${esc(x.spot.name)}</a></td><td><span class="tag t-${esc(x.spot.slope)}">${esc(x.spot.slope)}</span></td>
      <td>${x.from}-${x.to}時</td><td class="prob">${pct(x.prob)}</td><td>${sym(x.score)}${x.score}</td><td>${sizeLabel(x.Hb)}</td></tr>`).join("")}
  </table></div></div>`;

  document.querySelectorAll(".day-tabs button").forEach((bt) => bt.onclick = () => { location.hash = `#/spot/${id}?d=${bt.dataset.d}`; });
  document.getElementById("toggleAll").onclick = () => { location.hash = `#/spot/${id}?d=${di}${showAll ? "" : "&all=1"}`; };
  document.getElementById("star").onclick = () => {
    prefs.home = isHome ? prefs.home.filter((x) => x !== id) : [...prefs.home, id];
    savePrefs(); renderSpot(id, q);
  };
}

function renderSettings() {
  setTab("");
  const seg = (key, opts) => `<div class="seg" data-key="${key}">${Object.entries(opts).map(([k, v]) => `<button data-v="${k}" class="${prefs[key] === k ? "on" : ""}">${v.label}</button>`).join("")}</div>`;
  $app.innerHTML = `<div class="sec-title">評価の設定</div><div class="card flat-top prefs">
    <label>レベル</label>${seg("level", LEVELS)}
    <label>ボード</label>${seg("board", BOARDS)}
    <p class="note">レベルで「理想のサイズ帯」、ボードで「好ましい割れ方（イリバーレン数の範囲）」が変わり、スコア・ベストタイム・確率が再計算されます。</p></div>`;
  document.querySelectorAll(".seg").forEach((g) => g.querySelectorAll("button").forEach((bt) => bt.onclick = () => {
    prefs[g.dataset.key] = bt.dataset.v; savePrefs(); recompute(); renderSettings();
  }));
}

function renderGuide() {
  setTab("");
  $app.innerHTML = `<div class="sec-title">NAMIYOMIの評価ロジック</div><div class="card flat-top guide">
  <h3>1. 地形（勾配）と割れ方</h3>
  <p>波は水深がおよそ波高の1.3倍（<code>h ≈ Hb/0.78</code>）まで浅くなると崩れます。<b>遠浅</b>は沖まで浅いので小さいうねりでも沖のバーで割れ、<b>ドン深</b>は岸際まで深いので、サイズが小さいと岸でドカッと割れるだけになります。各ポイントに「割れ始める最小波高」と海底勾配を設定し、推定ブレイク位置（岸からの距離）を計算しています。</p>
  <h3>2. 砕波波高（周期の効果）</h3>
  <p>沖の波高が同じでも、周期が長いうねりは浅瀬で大きく立ち上がります（浅水変形）。Komar & Gaughan式 <code>Hb = 0.39·g^0.2·(T·H0²)^0.4</code> で「実際に割れる波の高さ」を推定し、それをスネ〜ダブルのサイズ表記に変換しています。</p>
  <h3>3. 波の形（イリバーレン数）</h3>
  <p><code>ξ = tanβ / √(Hb/L0)</code>。ξが小さいと厚い崩れ波（ロング向き）、0.4〜1で掘れる巻き波（ショート向き）、大きいとダンパー/ショアブレイク。ボードの種類ごとに好ましい範囲を変えています。</p>
  <h3>4. うねりの向きとスウェルウィンドウ</h3>
  <p>海底地形データから、各ポイントの沖から方位ごとに陸や島にぶつかるまでの距離を計算し、うねりが届く方位（スウェルウィンドウ）を求めています。斜めに入るうねりは屈折で減衰しますが、長周期ほど回り込みやすくなります。</p>
  <h3>5. 風・面</h3>
  <p>ポイントの向きに対して陸から吹く風（オフショア）は面を整え、海から吹く風（オンショア）は崩します。風速・突風、および風波成分の割合（波のクリーンさ）も評価します。</p>
  <h3>6. 潮</h3>
  <p>気象庁の潮位表（毎時）から当日の潮位の位置（干満の何割か）と上げ下げを求め、ポイントごとの得意な潮位と比較します。リーフや潮位差の大きい日は影響を強く評価します。</p>
  <h3>7. ベストタイムと確率</h3>
  <p>日中の各時刻を上記で0〜100点に評価し、最高点の時間帯を「狙い目」にします。さらに予報誤差（先の日ほど大きく）をランダムに120通り与えて再評価し、○（60点）以上となる割合を「良い波に乗れる確率」として表示します。</p>
  <h3>データ出典・注意</h3>
  <p>波・風・水温: Open-Meteo（ECMWF/DWD等、CC BY 4.0）。潮位: 気象庁 潮位表。海底地形: GEBCO 2020・NOAA ETOPO1。地形の分類やポイント情報は公開情報をもとに作成した参考値です。サンドバーは日々変化するため、現地の状況・ローカルルールを優先してください。</p></div>`;
}

async function route() {
  const [path, qs] = location.hash.slice(1).split("?");
  const q = new URLSearchParams(qs || "");
  const parts = (path || "/").split("/").filter(Boolean);
  if (parts[0] === "guide") return renderGuide();
  if (!state.fc) $app.innerHTML = '<div class="loading">波・風・潮のデータを取得中…</div>';
  try {
    await ensureData();
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="error">データの取得に失敗しました（${esc(e.message)}）。<br><button onclick="location.reload()">再読み込み</button></div>`;
    return;
  }
  if (parts[0] === "area") renderArea(parts[1]);
  else if (parts[0] === "spot") renderSpot(parts[1], q);
  else if (parts[0] === "best") renderBest();
  else if (parts[0] === "my") renderMy();
  else if (parts[0] === "settings") renderSettings();
  else renderHome();
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", route);
route();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
