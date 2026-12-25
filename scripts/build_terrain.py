"""海岸地形データを生成する。

入力:  data/spots.src.json（手入力の地形知識）
出力:  data/spots.json（+ 海底断面・勾配・スウェルウィンドウ）

- 海底断面: GEBCO 2020 (15秒 ≒ 450m) を OpenTopoData API から取得
- スウェルウィンドウ: ETOPO1 (1分) を NOAA ERDDAP から取得し、沖から放射状にレイを飛ばして陸地までの距離を算出
"""
import json
import math
import time
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
GEBCO = "https://api.opentopodata.org/v1/gebco2020?locations="
ETOPO_URL = ("https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.csv?"
             "altitude%5B({la0}):1:({la1})%5D%5B({lo0}):1:({lo1})%5D")
BBOX = (30.0, 41.0, 129.0, 142.5)
PROFILE_STEP = 100
PROFILE_INLAND = 3000
PROFILE_LEN = 3000
RAY_STEP_DEG = 5
RAY_MAX_KM = 200


def move(lat, lon, bearing, meters):
    d = meters / 111_320
    return (lat + d * math.cos(math.radians(bearing)),
            lon + d * math.sin(math.radians(bearing)) / math.cos(math.radians(lat)))


def gebco(points):
    out = []
    for i in range(0, len(points), 100):
        chunk = points[i:i + 100]
        q = "|".join(f"{a:.5f},{b:.5f}" for a, b in chunk)
        req = urllib.request.Request(GEBCO + q, headers={"User-Agent": "namiyomi"})
        for attempt in range(5):
            try:
                res = json.load(urllib.request.urlopen(req, timeout=60))
                break
            except Exception:
                time.sleep(3 * (attempt + 1))
        else:
            raise RuntimeError("GEBCO request failed")
        out += [r["elevation"] for r in res["results"]]
        time.sleep(1.1)
    return out


def load_etopo():
    CACHE.mkdir(exist_ok=True)
    npz = CACHE / "etopo_jp.npz"
    if npz.exists():
        z = np.load(npz)
        return z["lat"], z["lon"], z["alt"]
    url = ETOPO_URL.format(la0=BBOX[0], la1=BBOX[1], lo0=BBOX[2], lo1=BBOX[3])
    raw = CACHE / "etopo_jp.csv"
    if not raw.exists():
        urllib.request.urlretrieve(url, raw)
    data = np.genfromtxt(raw, delimiter=",", skip_header=2)
    lat = np.unique(data[:, 0])
    lon = np.unique(data[:, 1])
    alt = data[:, 2].reshape(len(lat), len(lon))
    np.savez_compressed(npz, lat=lat, lon=lon, alt=alt)
    return lat, lon, alt


def etopo_at(grid, la, lo):
    lat, lon, alt = grid
    i = int(round((la - lat[0]) / (lat[1] - lat[0])))
    j = int(round((lo - lon[0]) / (lon[1] - lon[0])))
    if not (0 <= i < len(lat) and 0 <= j < len(lon)):
        return -1000.0
    return float(alt[i, j])


def swell_window(grid, lat, lon, facing):
    """方位ごとの外洋への開け具合 (0-1)。陸地（島・岬）までの距離から算出。"""
    window, fetch = [], []
    for k in range(0, 360, RAY_STEP_DEG):
        rel = abs((k - facing + 540) % 360 - 180)
        if rel > 100:
            window.append(0.0)
            fetch.append(0)
            continue
        hit = RAY_MAX_KM
        for km in range(2, RAY_MAX_KM + 1, 2):
            la, lo = move(lat, lon, k, km * 1000)
            if etopo_at(grid, la, lo) > 0:
                hit = km
                break
        e = min(1.0, max(0.0, math.log(hit / 4) / math.log(RAY_MAX_KM / 4)))
        window.append(round(e, 2))
        fetch.append(hit)
    return window, fetch


def estimate_facing(grid, lat, lon):
    best, best_depth = None, 1e9
    for k in range(0, 360, 5):
        la, lo = move(lat, lon, k, 4000)
        z = etopo_at(grid, la, lo)
        if z < best_depth:
            best, best_depth = k, z
    return best


def slope_metrics(profile):
    """profile: 汀線(0m)から沖へ100m毎の標高(m)。"""
    depths = [max(0.0, -z) for z in profile]

    def dist_to(depth):
        for i, d in enumerate(depths):
            if d >= depth:
                return i * PROFILE_STEP
        return None

    d5, d10 = dist_to(5), dist_to(10)
    tan_1km = depths[10] / 1000 if len(depths) > 10 else None
    return {"dist5m": d5, "dist10m": d10, "depth500": depths[5], "depth1000": depths[10],
            "depth2000": depths[20], "tan1km": round(tan_1km, 4) if tan_1km is not None else None}


def find_shore(raw):
    """入力座標に最も近い「陸→海」の境界（その先500mの大半が海）を汀線とみなす。"""
    origin = PROFILE_INLAND // PROFILE_STEP
    cands = [i for i in range(1, len(raw) - 5)
             if raw[i - 1] >= -0.5 and raw[i] < -0.5 and sum(z < -0.5 for z in raw[i:i + 6]) >= 5]
    if cands:
        return min(cands, key=lambda i: abs(i - origin))
    if raw[origin] < -0.5:  # 入力座標が既に海上（データ上の陸が無い）
        return origin
    return None


def main():
    src = json.load(open(ROOT / "data/spots.src.json", encoding="utf-8"))
    grid = load_etopo()
    cache_path = CACHE / "gebco_profiles.json"
    cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
    spots = []
    for s in src["spots"]:
        key = f"{s['lat']},{s['lon']},{s['facing']}"
        if key not in cache:
            pts = [move(s["lat"], s["lon"], s["facing"], d)
                   for d in range(-PROFILE_INLAND, PROFILE_LEN + 1001, PROFILE_STEP)]
            cache[key] = gebco(pts)
            cache_path.write_text(json.dumps(cache))
        raw = cache[key]
        shore_idx = find_shore(raw)
        if shore_idx is None:
            print("!! no sea found", s["id"])
            shore_idx = PROFILE_INLAND // PROFILE_STEP
        n = PROFILE_LEN // PROFILE_STEP + 1
        profile = raw[shore_idx:shore_idx + n]
        profile += [profile[-1]] * (n - len(profile))
        shore_off = shore_idx * PROFILE_STEP - PROFILE_INLAND
        sla, slo = move(s["lat"], s["lon"], s["facing"], shore_off)
        offshore = move(sla, slo, s["facing"], 3000)
        window, fetch = swell_window(grid, *offshore, s["facing"])
        facing_est = estimate_facing(grid, sla, slo)
        metrics = slope_metrics(profile)
        diff = abs((facing_est - s["facing"] + 540) % 360 - 180)
        flag = "  <-- facing?" if diff > 45 else ""
        if abs(shore_off) > 1200:
            flag += "  <-- shore far from given coord"
        print(f"{s['id']:14s} {s['slope']:5s} shore_off={shore_off:5d}m d500={metrics['depth500']:5.1f} "
              f"d1k={metrics['depth1000']:5.1f} d2k={metrics['depth2000']:5.1f} 5m@{metrics['dist5m']} "
              f"facingEst={facing_est}{flag}")
        spots.append({**s, "shore": [round(sla, 5), round(slo, 5)],
                      "offshore": [round(offshore[0], 4), round(offshore[1], 4)],
                      "profile": [round(z, 1) for z in profile], "bathy": metrics,
                      "window": window, "fetchKm": fetch, "facingEst": facing_est})
    out = {"generated": time.strftime("%Y-%m-%d"), "areas": src["areas"], "spots": spots,
           "sources": {"profile": "GEBCO 2020 Grid (15 arc-second) via OpenTopoData",
                       "window": "ETOPO1 (1 arc-minute) via NOAA ERDDAP"}}
    (ROOT / "data/spots.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")),
                                          encoding="utf-8")
    print("wrote", len(spots), "spots")


if __name__ == "__main__":
    main()
