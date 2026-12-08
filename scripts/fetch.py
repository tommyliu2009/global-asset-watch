"""Global Asset Watch: fetch ~20 years of daily data, resample to weekly,
compute each asset's long-term "temperature", its yin-yang phase (四象),
the growth/inflation cycle clock, and the turn signals. Pure stdlib + requests.

Output: data/watch.json (read by index.html).
"""
import bisect
import csv
import io
import json
import math
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import portfolio as pf  # noqa: E402
import western as wa  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "watch.json"
UA = {"User-Agent": "Mozilla/5.0 (global-asset-watch)"}
YEARS = 20
MA_W = 40          # 40 weeks ~ 200 trading days
WIN = 520          # 10-year window for percentiles / z-scores

# kind: price -> % deviation and % returns; level -> absolute deviation (rates, spreads)
# role: risk / safe / rate / fx (used for yin-yang balance)
ASSETS = [
    # 股票
    ("^GSPC", "yahoo", "美股 標普500", "股票", "price", "risk"),
    ("^NDX", "yahoo", "美股 那斯達克100", "股票", "price", "risk"),
    ("^RUT", "yahoo", "美股 羅素2000（小型股）", "股票", "price", "risk"),
    ("^SOX", "yahoo", "美國 費城半導體指數", "股票", "price", "risk"),
    ("^STOXX", "yahoo", "歐洲 STOXX 600", "股票", "price", "risk"),
    ("^N225", "yahoo", "日本 日經225", "股票", "price", "risk"),
    ("^TWII", "yahoo", "台灣 加權指數", "股票", "price", "risk"),
    ("^KS11", "yahoo", "韓國 KOSPI", "股票", "price", "risk"),
    ("000001.SS", "yahoo", "中國 上證綜指", "股票", "price", "risk"),
    ("^HSI", "yahoo", "香港 恒生指數", "股票", "price", "risk"),
    ("^BSESN", "yahoo", "印度 Sensex", "股票", "price", "risk"),
    ("EEM", "yahoo", "新興市場 ETF", "股票", "price", "risk"),
    ("SOXX", "yahoo", "半導體 ETF", "產業", "price", "risk"),
    ("XHB", "yahoo", "房屋建築 ETF", "產業", "price", "risk"),
    ("XRT", "yahoo", "零售消費 ETF", "產業", "price", "risk"),
    ("XLY", "yahoo", "非必需消費 ETF", "產業", "price", "risk"),
    ("XLP", "yahoo", "必需消費 ETF", "產業", "price", "safe"),
    ("VNQ", "yahoo", "美國不動產 REITs", "不動產", "price", "risk"),
    # 債券與利率
    ("^TNX", "yahoo", "美國10年期公債殖利率", "利率", "level", "rate"),
    ("^IRX", "yahoo", "美國3個月國庫券殖利率", "利率", "level", "rate"),
    ("DFII10", "fred", "美國10年期實質利率", "利率", "level", "rate"),
    ("T10Y2Y", "fred", "殖利率曲線 10年−2年", "利率", "level", "rate"),
    ("T10YIE", "fred", "10年期通膨預期", "利率", "level", "rate"),
    ("TLT", "yahoo", "美國長天期公債 ETF", "債券", "price", "safe"),
    ("LQD", "yahoo", "投資級公司債 ETF", "債券", "price", "safe"),
    ("HYG", "yahoo", "高收益債 ETF", "債券", "price", "risk"),
    ("BAMLH0A0HYM2", "fred", "高收益債信用利差", "信用", "level", "rate"),
    # 匯率
    ("DX-Y.NYB", "yahoo", "美元指數 DXY", "匯率", "price", "safe"),
    ("EURUSD=X", "yahoo", "歐元／美元", "匯率", "price", "fx"),
    ("JPY=X", "yahoo", "美元／日圓", "匯率", "price", "fx"),
    ("CNY=X", "yahoo", "美元／人民幣", "匯率", "price", "fx"),
    ("TWD=X", "yahoo", "美元／新台幣", "匯率", "price", "fx"),
    ("KRW=X", "yahoo", "美元／韓元", "匯率", "price", "fx"),
    ("INR=X", "yahoo", "美元／印度盧比", "匯率", "price", "fx"),
    ("HKD=X", "yahoo", "美元／港幣", "匯率", "price", "fx"),
    # 商品
    ("CL=F", "yahoo", "WTI 原油", "商品", "price", "risk"),
    ("HG=F", "yahoo", "銅", "商品", "price", "risk"),
    ("GC=F", "yahoo", "黃金", "商品", "price", "safe"),
    ("SI=F", "yahoo", "白銀", "商品", "price", "risk"),
    ("DBC", "yahoo", "綜合商品 ETF", "商品", "price", "risk"),
    ("DBA", "yahoo", "農產品 ETF", "商品", "price", "risk"),
    # 加密
    ("BTC-USD", "yahoo", "比特幣", "加密", "price", "risk"),
    ("ETH-USD", "yahoo", "以太幣", "加密", "price", "risk"),
    # 波動
    ("^VIX", "yahoo", "VIX 恐慌指數", "波動", "level", "safe"),
]


# ---------------------------------------------------------------- fetching
def get(url, params=None, tries=4):
    for i in range(tries):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=45)
            if r.status_code == 200:
                return r
        except requests.RequestException:
            pass
        time.sleep(2 + 3 * i)
    raise RuntimeError(f"failed: {url}")


def fetch_yahoo(sym, adjusted=False):
    """Daily closes. adjusted=True returns (rows, used_adjclose): dividend-adjusted closes
    (total return) when Yahoo provides them, else plain closes."""
    p2 = int(time.time())
    p1 = p2 - YEARS * 366 * 86400
    params = {"period1": p1, "period2": p2, "interval": "1d"}
    if adjusted:
        params["events"] = "div,splits"
    r = get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}", params)
    res = r.json()["chart"]["result"][0]
    ts = res.get("timestamp") or []
    gmt = res["meta"].get("gmtoffset", 0)
    close = res["indicators"]["quote"][0]["close"]
    used_adj = False
    if adjusted:
        adj = (res["indicators"].get("adjclose") or [{}])[0].get("adjclose")
        if adj and len(adj) == len(close) and sum(a is not None for a in adj) >= 0.9 * sum(c is not None for c in close):
            close, used_adj = adj, True
    out = []
    for t, c in zip(ts, close):
        if c is None or not math.isfinite(c):
            continue
        out.append((datetime.fromtimestamp(t + gmt, timezone.utc).date(), float(c)))
    return (out, used_adj) if adjusted else out


def fetch_fred(sid):
    r = get("https://fred.stlouisfed.org/graph/fredgraph.csv", {"id": sid})
    out = []
    start = date.today() - timedelta(days=YEARS * 366)
    for row in csv.DictReader(io.StringIO(r.text)):
        d, v = row.get("observation_date"), row.get(sid)
        if not d or v in (None, "", "."):
            continue
        dd = date.fromisoformat(d)
        if dd >= start:
            out.append((dd, float(v)))
    return out


# ---------------------------------------------------------------- weekly grid
def week_end(d):
    return d + timedelta(days=(4 - d.weekday()) % 7)  # Friday of that week


def weekly(daily, grid):
    """Last close of each week, forward-filled at most 3 weeks."""
    last = {}
    for d, v in daily:
        last[week_end(d)] = v
    out, prev, gap = [], None, 0
    for w in grid:
        if w in last:
            prev, gap = last[w], 0
            out.append(prev)
        elif prev is not None and gap < 3:
            gap += 1
            out.append(prev)
        else:
            out.append(None)
    return out


# ---------------------------------------------------------------- math helpers
def sma(xs, n):
    out, s, q = [], 0.0, []
    for x in xs:
        if x is None:
            out.append(None)
            continue
        q.append(x)
        s += x
        if len(q) > n:
            s -= q.pop(0)
        out.append(s / n if len(q) == n else None)
    return out


def pct_rank(window, x):
    vals = sorted(v for v in window if v is not None)
    if len(vals) < 104 or x is None:
        return None
    lo = bisect.bisect_left(vals, x)
    hi = bisect.bisect_right(vals, x)
    return 100.0 * (lo + hi) / 2 / len(vals)


def zscore(window, x):
    vals = [v for v in window if v is not None]
    if len(vals) < 156 or x is None:
        return None
    m = sum(vals) / len(vals)
    sd = math.sqrt(sum((v - m) ** 2 for v in vals) / len(vals))
    return (x - m) / sd if sd > 0 else 0.0


def change(xs, i, n, kind):
    if i - n < 0 or xs[i] is None or xs[i - n] is None:
        return None
    if kind == "level":
        return xs[i] - xs[i - n]
    if xs[i - n] <= 0:
        return None
    return xs[i] / xs[i - n] - 1


def rnd(x, k=4):
    if x is None:
        return None
    return round(x, k) if abs(x) >= 1 else float(f"{x:.{k}g}")


# 四象: phase by price vs 40w MA and MA slope (13 weeks).
# 少陽(陽初生) -> 太陽(陽盛) -> 少陰(陰初生) -> 太陰(陰盛) -> 少陽 ...
def phase(price, ma, ma_prev):
    if price is None or ma is None or ma_prev is None:
        return None
    up = ma >= ma_prev
    if price >= ma:
        return "太陽" if up else "少陽"
    return "少陰" if up else "太陰"


# 六爻: bit0 = 初爻 (shortest) ... bit5 = 上爻 (longest). 1 = 陽, 0 = 陰.
# 下卦（內卦）= 近勢 4~13 週；上卦（外卦）= 長勢 13~40 週。
def hexagram(xs, ma4, ma13, ma40, i, kind):
    if i < 13 or None in (xs[i], ma4[i], ma13[i], ma40[i], ma13[i - 4], ma40[i - 13], xs[i - 4]):
        return None
    lines = [
        xs[i] >= ma4[i],              # 初爻：價格在 4 週線上
        xs[i] >= xs[i - 4],           # 二爻：4 週漲跌
        xs[i] >= ma13[i],             # 三爻：價格在 13 週線上
        ma13[i] >= ma13[i - 4],       # 四爻：13 週線上揚
        xs[i] >= ma40[i],             # 五爻：價格在 40 週線上
        ma40[i] >= ma40[i - 13],      # 上爻：40 週線上揚
    ]
    return sum(1 << b for b, on in enumerate(lines) if on)


# ---------------------------------------------------------------- main
def main():
    today = date.today()
    first = week_end(today - timedelta(days=YEARS * 365))
    grid = []
    w = first
    while w <= week_end(today):
        grid.append(w)
        w += timedelta(days=7)

    series, meta, failed, lastdate = {}, [], [], {}
    for sym, src, name, group, kind, role in ASSETS:
        try:
            daily = fetch_yahoo(sym) if src == "yahoo" else fetch_fred(sym)
            if len(daily) < 200:
                raise RuntimeError("too few points")
        except Exception as e:  # keep going; one bad source should not kill the page
            print(f"  ! {sym}: {e}", file=sys.stderr)
            failed.append(sym)
            continue
        series[sym] = weekly(daily, grid)
        lastdate[sym] = daily[-1][0].isoformat()
        meta.append({"id": sym, "name": name, "group": group, "kind": kind,
                     "role": role, "src": src, "last_date": lastdate[sym]})
        print(f"  {sym:14s} {len(daily):5d} daily -> last {daily[-1][0]} {daily[-1][1]:.4g}")
        time.sleep(0.3)

    n = len(grid)
    temp_hist, phase_hist, hex_hist, metrics = {}, {}, {}, {}
    for m in meta:
        sym, kind = m["id"], m["kind"]
        xs = series[sym]
        ma = sma(xs, MA_W)
        dev = []
        for x, a in zip(xs, ma):
            if x is None or a is None:
                dev.append(None)
            elif kind == "level":
                dev.append(x - a)
            else:
                dev.append(x / a - 1 if a > 0 else None)
        ma4, ma13 = sma(xs, 4), sma(xs, 13)
        hexes = [hexagram(xs, ma4, ma13, ma, i, kind) for i in range(n)]
        hex_hist[sym] = hexes
        temps, phases = [], []
        for i in range(n):
            temps.append(pct_rank(dev[max(0, i - WIN + 1):i + 1], dev[i]))
            phases.append(phase(xs[i], ma[i], ma[i - 13] if i >= 13 else None))
        temp_hist[sym] = [rnd(t, 3) if t is not None else None for t in temps]
        phase_hist[sym] = phases
        i = n - 1
        while i > 0 and xs[i] is None:
            i -= 1
        # YTD: last weekly value of previous year
        ytd_base = None
        for j in range(n):
            if grid[j].year < today.year and xs[j] is not None:
                ytd_base = xs[j]
        ytd = None
        if ytd_base is not None and xs[i] is not None:
            ytd = xs[i] - ytd_base if kind == "level" else (xs[i] / ytd_base - 1 if ytd_base > 0 else None)
        recent = [x for x in xs[max(0, i - 51):i + 1] if x is not None]
        metrics[sym] = {
            "last": rnd(xs[i], 6), "ma40": rnd(ma[i], 6), "dev": rnd(dev[i]),
            "temp": rnd(temps[i], 3), "temp13": rnd(temps[i - 13], 3) if i >= 13 else None,
            "phase": phases[i],
            "hex": hexes[i], "hex4": hexes[i - 4] if i >= 4 else None, "hex13": hexes[i - 13] if i >= 13 else None,
            "c4": rnd(change(xs, i, 4, kind)), "c13": rnd(change(xs, i, 13, kind)),
            "c52": rnd(change(xs, i, 52, kind)), "ytd": rnd(ytd),
            "hi52": rnd(max(recent), 6) if recent else None,
            "lo52": rnd(min(recent), 6) if recent else None,
        }

    # ---------- yin-yang balance over time: share of risk assets in 陽 phases,
    # and average temperature of risk vs safe assets.
    risk = [m["id"] for m in meta if m["role"] == "risk"]
    safe = [m["id"] for m in meta if m["role"] == "safe"]
    # market hexagram: each line is yang when most risk assets have that line yang
    mhex = []
    for i in range(n):
        hs = [hex_hist[s][i] for s in risk if hex_hist[s][i] is not None]
        if len(hs) < 8:
            mhex.append(None)
            continue
        mhex.append(sum(1 << b for b in range(6) if sum((h >> b) & 1 for h in hs) * 2 > len(hs)))
    yang_share, risk_t, safe_t = [], [], []
    for i in range(n):
        ph = [phase_hist[s][i] for s in risk if phase_hist[s][i]]
        yang_share.append(rnd(100 * sum(p in ("太陽", "少陽") for p in ph) / len(ph), 3) if len(ph) >= 8 else None)
        rt = [temp_hist[s][i] for s in risk if temp_hist[s][i] is not None]
        st = [temp_hist[s][i] for s in safe if temp_hist[s][i] is not None]
        risk_t.append(rnd(sum(rt) / len(rt), 3) if len(rt) >= 8 else None)
        safe_t.append(rnd(sum(st) / len(st), 3) if len(st) >= 3 else None)

    # ---------- cycle clock (growth x inflation), 26-week changes, 10y z-scores
    def ratio(a, b):
        if a not in series or b not in series:
            return None
        return [x / y if x is not None and y not in (None, 0) else None
                for x, y in zip(series[a], series[b])]

    def comp(parts):
        """parts: list of (series, kind). mean of available z-scores of 26w change."""
        chs = []
        for xs, kind in parts:
            if xs is None:
                continue
            chs.append([change(xs, i, 26, kind) if kind == "level" else
                        (math.log(1 + change(xs, i, 26, kind)) if change(xs, i, 26, kind) is not None else None)
                        for i in range(n)])
        out = []
        for i in range(n):
            zs = [zscore(c[max(0, i - WIN + 1):i + 1], c[i]) for c in chs]
            zs = [z for z in zs if z is not None]
            out.append(rnd(sum(zs) / len(zs), 3) if len(zs) >= max(1, len(chs) - 1) else None)
        return out

    growth = comp([(ratio("HG=F", "GC=F"), "price"),       # 銅/金
                   (ratio("^GSPC", "TLT"), "price"),       # 股/債
                   (ratio("XLY", "XLP"), "price"),         # 景氣循環/防禦
                   (series.get("^TNX"), "level")])         # 長端利率
    infl = comp([(series.get("CL=F"), "price"),
                 (series.get("DBC"), "price"),
                 (series.get("T10YIE"), "level")])
    clock = []
    for g, f in zip(growth, infl):
        if g is None or f is None:
            clock.append(None)
        elif g >= 0 and f < 0:
            clock.append("復甦")
        elif g >= 0:
            clock.append("過熱")
        elif f >= 0:
            clock.append("滯脹")
        else:
            clock.append("衰退")

    # ---------- turn signals (三組「見頂＋對應資產上漲」配對)
    def peaked(sym):
        xs = series.get(sym)
        if not xs:
            return None
        i = n - 1
        ma13 = sma(xs, 13)
        hi = max(x for x in xs[i - 25:i + 1] if x is not None)
        x = xs[i]
        kind = next(m["kind"] for m in meta if m["id"] == sym)
        off = (hi - x) if kind == "level" else (1 - x / hi)
        thr = 0.25 if kind == "level" else 0.03
        return {"peaked": bool(x < ma13[i] and ma13[i] < ma13[i - 4] and off >= thr),
                "off_high": rnd(off), "below_ma13": bool(x < ma13[i])}

    def rising(sym):
        xs = series.get(sym)
        if not xs:
            return None
        i = n - 1
        ma13 = sma(xs, 13)
        c = change(xs, i, 13, "price")
        return {"rising": bool(xs[i] > ma13[i] and (c or 0) > 0), "c13": rnd(c)}

    signals = []
    for a, b, label in [("DX-Y.NYB", "EEM", "美元見頂 → 新興市場上漲"),
                        ("^TNX", "XHB", "美債殖利率見頂 → 房屋建築商上漲"),
                        ("CL=F", "XRT", "油價見頂 → 消費零售上漲")]:
        pa, rb = peaked(a), rising(b)
        if pa is None or rb is None:
            continue
        if not pa["peaked"]:
            status = "wait"
        elif rb["rising"]:
            status = "soft"
        else:
            status = "hard"
        signals.append({"label": label, "lead": a, "follow": b, "status": status, **pa, **rb})

    # ================= Western analytics on the same data =================
    irx = series.get("^IRX") or [None] * n
    rf_w = [(v / 100) / 52 if v is not None else None for v in irx]
    kind_of = {m["id"]: m["kind"] for m in meta}
    for m in meta:
        sym = m["id"]
        t = wa.tech(series[sym], m["kind"])
        rs = wa.risk_stats(series[sym], rf_w, 3) if m["kind"] == "price" else None
        rs10 = wa.risk_stats(series[sym], rf_w, 10) if m["kind"] == "price" else None
        g = metrics[sym]["hex"]
        east = None if g is None else 100.0 * bin(g).count("1") / 6
        west = t["score"]
        metrics[sym]["w"] = {
            "rsi": rnd(t["rsi"], 3), "macd_up": t["macd_up"], "pctb": rnd(t["pctb"], 3),
            "mom": rnd(t["mom121"]), "score": rnd(west, 3), "east": rnd(east, 3),
            "dd": rnd(wa.drawdown_now(series[sym])) if m["kind"] == "price" else None,
            "r3": {k: rnd(v) for k, v in rs.items()} if rs else None,
            "r10": {k: rnd(v) for k, v in rs10.items()} if rs10 else None,
        }

    # breadth / regime (West)
    risk_ids = [m["id"] for m in meta if m["role"] == "risk"]
    rsis = [metrics[s]["w"]["rsi"] for s in risk_ids if metrics[s]["w"]["rsi"] is not None]
    moms = [metrics[s]["w"]["mom"] for s in risk_ids if metrics[s]["w"]["mom"] is not None]
    br = yang_share[-1]
    rk, sf = risk_t[-1], safe_t[-1]
    regime = "Risk-on 風險偏好" if br >= 60 and rk > sf else "Risk-off 風險趨避" if br <= 40 and sf > rk else "Transition 過渡"

    # correlation (52w weekly returns) and rolling average correlation of risk assets
    core = ["^GSPC", "^NDX", "^SOX", "^STOXX", "^N225", "^TWII", "^KS11", "000001.SS", "EEM", "TLT", "HYG",
            "DX-Y.NYB", "GC=F", "CL=F", "HG=F", "BTC-USD", "^TNX", "^VIX"]
    core = [c for c in core if c in series]
    rr = {c: wa.returns_of(series, c, kind_of[c]) for c in set(core) | set(risk_ids)}
    cmat = [[rnd(wa.corr(rr[a][-52:], rr[b][-52:]), 3) for b in core] for a in core]
    eq = [c for c in risk_ids if c in rr]
    avgcorr = [None] * n
    for i in range(104, n, 2):
        cs = []
        for x in range(len(eq)):
            for y in range(x + 1, len(eq)):
                c = wa.corr(rr[eq[x]][i - 25:i + 1], rr[eq[y]][i - 25:i + 1])
                if c is not None:
                    cs.append(c)
        if len(cs) > 20:
            avgcorr[i] = rnd(sum(cs) / len(cs), 3)
            if i + 1 < n:
                avgcorr[i + 1] = avgcorr[i]

    # risk parity (inverse 52w volatility) on a multi-asset core basket
    rp_basket = [c for c in ["^GSPC", "^STOXX", "EEM", "TLT", "LQD", "HYG", "GC=F", "DBC", "VNQ"] if c in series]
    inv = {}
    for c in rp_basket:
        v = [x for x in wa.rets(series[c])[-52:] if x is not None]
        m_ = sum(v) / len(v)
        sd = math.sqrt(sum((x - m_) ** 2 for x in v) / (len(v) - 1)) * math.sqrt(52)
        inv[c] = (1 / sd, sd)
    tot = sum(a for a, _ in inv.values())
    risk_parity = [{"id": c, "w": rnd(inv[c][0] / tot), "vol": rnd(inv[c][1])} for c in rp_basket]

    # Antonacci Global Equities Momentum (12-month): US vs international vs T-bills -> bonds
    def r12(c):
        xs = series.get(c)
        return xs[-1] / xs[-53] - 1 if xs and xs[-1] and xs[-53] else None
    tbill = sum(v for v in rf_w[-52:] if v is not None)
    us, intl = r12("^GSPC"), r12("EEM")
    pick = ("^GSPC" if us >= intl else "EEM") if max(us, intl) > tbill else "LQD"
    gem = {"us": rnd(us), "intl": rnd(intl), "tbill": rnd(tbill), "pick": pick}

    clock_ret = {k: {p: {kk: rnd(vv) for kk, vv in d.items()} for p, d in v.items()}
                 for k, v in wa.clock_returns(series, meta, clock).items()}
    fx_attr = wa.fx_attribution(series, grid, today.year)
    for row in fx_attr:
        for k in ("ytd", "y1"):
            if k in row:
                row[k] = {kk: (rnd(vv) if isinstance(vv, float) else vv) for kk, vv in row[k].items()}

    # 費半 → 台股 linkage: 52w correlation and beta of weekly returns (TWII on SOX)
    sox_tw = None
    if "^SOX" in rr and "^TWII" in rr:
        pairs = [(x, y) for x, y in zip(rr["^SOX"][-52:], rr["^TWII"][-52:]) if x is not None and y is not None]
        mx = sum(p[0] for p in pairs) / len(pairs)
        my = sum(p[1] for p in pairs) / len(pairs)
        vx = sum((p[0] - mx) ** 2 for p in pairs)
        sox_tw = {"corr": rnd(wa.corr(rr["^SOX"][-52:], rr["^TWII"][-52:]), 3),
                  "corr3y": rnd(wa.corr(rr["^SOX"][-156:], rr["^TWII"][-156:]), 3),
                  "beta": rnd(sum((p[0] - mx) * (p[1] - my) for p in pairs) / vx, 3) if vx else None}
    west = {"regime": regime, "sox_tw": sox_tw, "breadth": br, "avg_rsi": rnd(sum(rsis) / len(rsis), 3) if rsis else None,
            "mom_pos": rnd(100 * sum(1 for v in moms if v > 0) / len(moms), 3) if moms else None,
            "corr_ids": core, "corr": cmat, "avg_corr": avgcorr, "risk_parity": risk_parity,
            "gem": gem, "clock_ret": clock_ret, "fx_attr": fx_attr}

    # ================= 一億美元配置（示範組合的長期淨值） =================
    main_failed = len(failed)
    alloc = None
    try:
        def fetch_tr(sym):
            rows, adj = fetch_yahoo(sym, adjusted=True)
            time.sleep(0.3)
            return rows, adj
        alloc, af = pf.build(grid, series, fetch_tr, weekly, log=lambda m: print(m, file=sys.stderr if "!" in m else sys.stdout))
        failed += af
    except Exception as e:  # never let the allocation block break the daily update
        print(f"  ! alloc: {e}", file=sys.stderr)
        failed.append("alloc")

    data = {
        "updated": datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M"),
        "weeks": [w.isoformat() for w in grid],
        "assets": meta, "failed": failed,
        "series": {k: [rnd(v, 6) for v in xs] for k, xs in series.items()},
        "temp": temp_hist,
        "phase": phase_hist,
        "hex": hex_hist,
        "market_hex": mhex,
        "metrics": metrics,
        "balance": {"yang_share": yang_share, "risk_temp": risk_t, "safe_temp": safe_t},
        "cycle": {"growth": growth, "inflation": infl, "phase": clock},
        "signals": signals,
        "west": west,
    }
    if alloc:
        data["alloc"] = alloc
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    write_journal(data)
    print(f"wrote {OUT} ({OUT.stat().st_size/1024:.0f} KB), {len(meta)} assets, failed={failed}")
    return 1 if main_failed > len(ASSETS) // 4 else 0


def write_journal(d):
    """Daily observation log (one entry per data date) -> data/journal.json."""
    path = OUT.parent / "journal.json"
    try:
        log = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        log = []
    last = next(a["last_date"] for a in d["assets"] if a["id"] == "^GSPC")
    mh = next(x for x in reversed(d["market_hex"]) if x is not None)
    cyc = next(x for x in reversed(d["cycle"]["phase"]) if x is not None)
    b = d["balance"]
    entry = {"date": last, "updated": d["updated"], "hex": mh, "season": cyc,
             "yang": b["yang_share"][-1], "risk_t": b["risk_temp"][-1], "safe_t": b["safe_temp"][-1],
             "regime": d["west"]["regime"], "avg_rsi": d["west"]["avg_rsi"], "gem": d["west"]["gem"]["pick"],
             "signals": [s["status"] for s in d["signals"]],
             "hot": sorted(((m["temp"], k) for k, m in d["metrics"].items() if m["temp"] is not None), reverse=True)[:3],
             "cold": sorted((m["temp"], k) for k, m in d["metrics"].items() if m["temp"] is not None)[:3]}
    obs = (d.get("alloc") or {}).get("obs_nav")
    if obs:  # 一億美元配置：觀察起點以來各組合淨值（美元）
        entry["alloc"] = obs
    log = [e for e in log if e["date"] != last] + [entry]
    log.sort(key=lambda e: e["date"])
    path.write_text(json.dumps(log[-400:], ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
