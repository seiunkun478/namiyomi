"""気象庁 潮位表（天文潮・毎時潮位）を取得し data/tides/<CODE>.json に変換する。

usage: python3 scripts/build_tides.py 2026 2027
"""
import json
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
URL = "https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt/{year}/{code}.txt"


def parse_line(line):
    hourly = [int(line[i * 3:i * 3 + 3]) for i in range(24)]
    yy, mm, dd = int(line[72:74]), int(line[74:76]), int(line[76:78])
    date = f"{2000 + yy:04d}-{mm:02d}-{dd:02d}"
    ext = []
    for kind, start in (("H", 80), ("L", 108)):
        for k in range(4):
            seg = line[start + k * 7:start + k * 7 + 7]
            hhmm, cm = seg[:4], seg[4:]
            if hhmm.strip() == "9999":
                continue
            ext.append([f"{date}T{int(hhmm[:2]):02d}:{int(hhmm[2:]):02d}", int(cm), kind])
    return date, hourly, ext


def build(code, years):
    days, ext = {}, []
    for y in years:
        req = urllib.request.Request(URL.format(year=y, code=code), headers={"User-Agent": "namiyomi"})
        text = urllib.request.urlopen(req, timeout=30).read().decode("ascii", "ignore")
        for line in text.splitlines():
            if len(line) < 136:
                continue
            d, h, e = parse_line(line)
            days[d] = h
            ext.extend(e)
        time.sleep(0.5)
    ext.sort()
    return {"code": code, "unit": "cm", "datum": "潮位表基準面", "days": days, "ext": ext}


def main():
    years = [int(a) for a in sys.argv[1:]] or [2026, 2027]
    spots = json.load(open(ROOT / "data/spots.src.json", encoding="utf-8"))["spots"]
    codes = sorted({s["tide"] for s in spots})
    out = ROOT / "data/tides"
    out.mkdir(parents=True, exist_ok=True)
    for code in codes:
        data = build(code, years)
        write_monthly(out, code, data)
        print(code, len(data["days"]), "days")


def write_monthly(out, code, data):
    """アプリが必要な月だけ読めるよう data/tides/<CODE>/<YYYY-MM>.json に分割する。"""
    months = {}
    for d, h in data["days"].items():
        months.setdefault(d[:7], {"days": {}, "ext": []})["days"][d] = h
    for e in data["ext"]:
        months.setdefault(e[0][:7], {"days": {}, "ext": []})["ext"].append(e)
    (out / code).mkdir(parents=True, exist_ok=True)
    for m, v in months.items():
        v.update(code=code, unit="cm", datum=data["datum"])
        (out / code / f"{m}.json").write_text(json.dumps(v, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
