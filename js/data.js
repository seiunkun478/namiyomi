// データ取得：Open-Meteo（波・風）、気象庁潮位表（事前生成JSON）、地形DB
const MARINE = "https://marine-api.open-meteo.com/v1/marine";
const WEATHER = "https://api.open-meteo.com/v1/forecast";
const MARINE_VARS = ["wave_height", "wave_direction", "wave_period", "swell_wave_height", "swell_wave_direction", "swell_wave_period",
  "secondary_swell_wave_height", "secondary_swell_wave_direction", "secondary_swell_wave_period", "wind_wave_height",
  "wind_wave_direction", "wind_wave_period", "sea_surface_temperature", "sea_level_height_msl"];
const WEATHER_VARS = ["wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "temperature_2m", "weather_code"];
const CACHE_MIN = 30;
export const FORECAST_DAYS = 7;

let spotsPromise;
export function loadSpots(base = ".") {
  spotsPromise ??= fetch(`${base}/data/spots.json`).then((r) => r.json());
  return spotsPromise;
}

async function cachedJson(url, minutes = CACHE_MIN) {
  const key = "nm:" + url;
  try {
    const c = JSON.parse(localStorage.getItem(key) || "null");
    if (c && Date.now() - c.t < minutes * 60000) return c.v;
  } catch { /* ignore */ }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  const v = await res.json();
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { pruneCache(); }
  return v;
}
function pruneCache() {
  for (const k of Object.keys(localStorage)) if (k.startsWith("nm:")) localStorage.removeItem(k);
}

const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

// 複数地点まとめて取得（Open-Meteoは緯度経度のカンマ区切りに対応）
export async function fetchForecasts(spots) {
  const out = {};
  for (const group of chunk(spots, 40)) {
    const mq = new URLSearchParams({
      latitude: group.map((s) => s.offshore[0]).join(","), longitude: group.map((s) => s.offshore[1]).join(","),
      hourly: MARINE_VARS.join(","), timezone: "Asia/Tokyo", forecast_days: FORECAST_DAYS, cell_selection: "sea",
    });
    const wq = new URLSearchParams({
      latitude: group.map((s) => s.shore[0]).join(","), longitude: group.map((s) => s.shore[1]).join(","),
      hourly: WEATHER_VARS.join(","), daily: "sunrise,sunset", timezone: "Asia/Tokyo", forecast_days: FORECAST_DAYS, wind_speed_unit: "ms",
    });
    const [m, w] = await Promise.all([cachedJson(`${MARINE}?${mq}`), cachedJson(`${WEATHER}?${wq}`)]);
    const ma = Array.isArray(m) ? m : [m], wa = Array.isArray(w) ? w : [w];
    group.forEach((s, i) => { out[s.id] = { marine: ma[i], weather: wa[i] }; });
  }
  return out;
}

const tideCache = {};
export function loadTideMonth(code, ym, base = ".") {
  const k = `${code}/${ym}`;
  tideCache[k] ??= fetch(`${base}/data/tides/${k}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return tideCache[k];
}

export async function loadTides(codes, dates, base = ".") {
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const res = {};
  await Promise.all([...new Set(codes)].map(async (c) => {
    const parts = (await Promise.all(months.map((m) => loadTideMonth(c, m, base)))).filter(Boolean);
    if (!parts.length) return;
    res[c] = { days: Object.assign({}, ...parts.map((p) => p.days)), ext: parts.flatMap((p) => p.ext) };
  }));
  return res;
}

// APIレスポンス → 時間ごとの入力配列
export function buildHours(spot, fc, tide) {
  const m = fc.marine?.hourly || {}, w = fc.weather?.hourly || {};
  const times = m.time || w.time || [];
  const wIdx = Object.fromEntries((w.time || []).map((t, i) => [t, i]));
  const hours = times.map((t, i) => {
    const j = wIdx[t];
    const date = t.slice(0, 10), hr = +t.slice(11, 13);
    let tideCm = tide?.days?.[date]?.[hr];
    let src = "jma";
    if (tideCm == null && m.sea_level_height_msl?.[i] != null) { tideCm = Math.round(m.sea_level_height_msl[i] * 100); src = "model"; }
    return {
      time: t, date, hour: hr,
      waveH: m.wave_height?.[i], waveT: m.wave_period?.[i], waveDir: m.wave_direction?.[i],
      swellH: m.swell_wave_height?.[i], swellT: m.swell_wave_period?.[i], swellDir: m.swell_wave_direction?.[i],
      swell2H: m.secondary_swell_wave_height?.[i], swell2T: m.secondary_swell_wave_period?.[i], swell2Dir: m.secondary_swell_wave_direction?.[i],
      windWaveH: m.wind_wave_height?.[i], windWaveT: m.wind_wave_period?.[i], windWaveDir: m.wind_wave_direction?.[i],
      sst: m.sea_surface_temperature?.[i],
      windSpeed: j != null ? w.wind_speed_10m[j] : null, windDir: j != null ? w.wind_direction_10m[j] : null,
      windGust: j != null ? w.wind_gusts_10m[j] : null, temp: j != null ? w.temperature_2m[j] : null,
      weatherCode: j != null ? w.weather_code[j] : null, tideCm, tideSrc: src,
    };
  });
  // 潮位：当日の範囲で正規化（0=干潮, 1=満潮）、上げ/下げ、平均からの偏差[m]
  const byDate = {};
  for (const h of hours) (byDate[h.date] ??= []).push(h);
  for (const list of Object.values(byDate)) {
    const vals = list.map((h) => h.tideCm).filter((v) => v != null);
    if (!vals.length) continue;
    const lo = Math.min(...vals), hi = Math.max(...vals), mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    for (const h of list) {
      if (h.tideCm == null) continue;
      h.tide01 = hi > lo ? (h.tideCm - lo) / (hi - lo) : 0.5;
      h.tideRange = (hi - lo) / 100;
      h.tideDev = (h.tideCm - mean) / 100;
    }
  }
  hours.forEach((h, i) => {
    const nx = hours[i + 1]?.tideCm, pv = hours[i - 1]?.tideCm;
    if (h.tideCm != null) h.tideRising = nx != null ? nx > h.tideCm : pv != null ? h.tideCm > pv : null;
  });
  const daily = fc.weather?.daily;
  const sun = {};
  daily?.time?.forEach((d, i) => { sun[d] = { rise: daily.sunrise[i], set: daily.sunset[i] }; });
  return { hours, sun, ext: tide?.ext || [] };
}
