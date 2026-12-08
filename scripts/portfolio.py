"""一億美元配置：示範組合的長期淨值。

每個組合期初投入 US$100,000,000，依目標比例買進各項資產，之後每年第一週
（週資料的第一個交易週）把比例調回目標（年度再平衡）。淨值用含配息的還原價
（Yahoo adjclose）計算；台股以新台幣計價再除以美元／新台幣匯率換算成美元；
現金用 3 個月國庫券殖利率逐週計息。未計交易成本、稅與匯兌費用。

前端 assets/alloc.js 有一份相同規則的引擎（給起算點、再平衡頻率、自訂組合用）；
這裡的引擎只負責把「觀察起點」以來的淨值每天記進 data/journal.json。
兩邊的規則若要改，必須一起改。
"""
from datetime import date

V0 = 100_000_000          # 期初投入：1 億美元
OBS_START = "2026-12-04"  # 觀察起點：上線前最後一個週五收盤（必須是週資料格點上的週五）
REBAL = "annual"          # 觀察紀錄使用的再平衡頻率

# id, Yahoo 代號（None＝自行計算）, 名稱, 說明, 類別, 換匯（以該代號的「當地貨幣／美元」相除）
SLEEVES = [
    ("US",    "SPY",     "美股（標普500）",        "SPDR S&P 500 ETF（SPY）",                  "股票", None),
    ("QQQ",   "QQQ",     "美股科技（那斯達克100）", "Invesco QQQ Trust（QQQ）",                 "股票", None),
    ("TW",    "0050.TW", "台股（台灣50）",          "元大台灣50（0050），新台幣計價換算美元",     "股票", "TWD=X"),
    ("DM",    "EFA",     "歐日已開發市場",          "iShares MSCI EAFE（EFA）",                  "股票", None),
    ("EM",    "EEM",     "新興市場",                "iShares MSCI Emerging Markets（EEM）",      "股票", None),
    ("UST",   "IEF",     "美國公債（7–10年）",      "iShares 7-10 Year Treasury（IEF）",         "債券", None),
    ("LTB",   "TLT",     "美國長期公債（20年以上）", "iShares 20+ Year Treasury（TLT）",          "債券", None),
    ("IG",    "LQD",     "投資級公司債",            "iShares iBoxx Investment Grade（LQD）",     "債券", None),
    ("REIT",  "VNQ",     "美國不動產（REITs）",     "Vanguard Real Estate ETF（VNQ）",           "不動產", None),
    ("GOLD",  "GLD",     "黃金",                    "SPDR Gold Shares（GLD）",                   "商品", None),
    ("CMDTY", "DBC",     "原物料",                  "Invesco DB Commodity Index（DBC）",         "商品", None),
    ("BTC",   "BTC-USD", "比特幣",                  "Bitcoin（BTC-USD）",                        "加密", None),
    ("ETH",   "ETH-USD", "以太幣",                  "Ethereum（ETH-USD）",                       "加密", None),
    ("CASH",  None,      "現金（美國國庫券）",      "3 個月國庫券殖利率逐週計息（^IRX）",         "現金", None),
]

# 示範組合（比例加總 100%）。僅示範配置方法，不是投資建議。
PRESETS = [
    {"id": "cons", "name": "保守型", "note": "以債券與現金為主，股票約兩成",
     "w": {"US": 15, "TW": 5, "UST": 35, "IG": 15, "GOLD": 10, "REIT": 5, "CASH": 15}},
    {"id": "bal", "name": "平衡型", "note": "股票四成、債券與現金三成五，加黃金、不動產與少量比特幣",
     "w": {"US": 30, "TW": 10, "UST": 25, "GOLD": 10, "REIT": 10, "BTC": 5, "CASH": 10}},
    {"id": "agg", "name": "積極型", "note": "股票六成五，比特幣一成",
     "w": {"US": 40, "TW": 20, "EM": 5, "REIT": 10, "BTC": 10, "GOLD": 5, "UST": 10}},
    {"id": "6040", "name": "股債 60/40", "note": "最經典的基準：美股六成、美國公債四成",
     "w": {"US": 60, "UST": 40}},
    {"id": "aw", "name": "全天候（簡化）", "note": "達利歐 All Weather 常見的公開簡化版",
     "w": {"US": 30, "LTB": 40, "UST": 15, "GOLD": 7.5, "CMDTY": 7.5}},
    {"id": "perm", "name": "永久組合", "note": "Harry Browne：股票、長債、黃金、現金各四分之一",
     "w": {"US": 25, "LTB": 25, "GOLD": 25, "CASH": 25}},
]


def ffill(xs):
    """Forward-fill after the first valid value; leading gaps stay None."""
    out, last = [], None
    for x in xs:
        if x is not None:
            last = x
        out.append(last)
    return out


def due(prev_week, week, rebal):
    """Rebalance at the first weekly close of a new year (or quarter)."""
    if rebal == "annual":
        return week.year != prev_week.year
    if rebal == "quarter":
        return (week.year, (week.month - 1) // 3) != (prev_week.year, (prev_week.month - 1) // 3)
    return False


def run(tr, weights, grid, start, rebal=REBAL, v0=V0):
    """NAV path from grid index `start` (value v0 there). None if a held sleeve has no data at start."""
    tot = sum(weights.values())
    w = {k: v / tot for k, v in weights.items() if v > 0}
    if any(k not in tr for k in w):
        return None
    px = {k: ffill(tr[k]) for k in w}
    if any(px[k][start] in (None, 0) for k in w):
        return None
    units = {k: w[k] * v0 / px[k][start] for k in w}
    nav = [None] * start + [float(v0)]
    for i in range(start + 1, len(grid)):
        v = sum(units[k] * px[k][i] for k in w)
        nav.append(v)
        if due(grid[i - 1], grid[i], rebal):
            units = {k: w[k] * v / px[k][i] for k in w}
    return nav


def cash_index(irx):
    """Weekly compounding at the previous week's 3-month T-bill yield (percent)."""
    out, v, y = [], 1.0, None
    for x in irx:
        if y is not None:
            v *= 1 + y / 100 / 52
        if x is not None:
            y = x
        out.append(v if y is not None else None)
    return out


def build(grid, series, fetch_daily, weekly, log=print):
    """Fetch total-return series for every sleeve and assemble the `alloc` block of watch.json.

    fetch_daily(sym) -> (list[(date, value)], adjusted: bool); weekly(daily, grid) -> list.
    Returns (alloc, failed_symbols)."""
    tr, meta, failed = {}, [], []
    for sid, sym, name, desc, group, fx in SLEEVES:
        try:
            if sid == "CASH":
                if "^IRX" not in series:
                    raise RuntimeError("^IRX missing")
                xs, adj, last = cash_index(series["^IRX"]), True, None
            else:
                daily, adj = fetch_daily(sym)
                if len(daily) < 200:
                    raise RuntimeError("too few points")
                xs, last = weekly(daily, grid), daily[-1][0].isoformat()
                if fx:
                    fs = series.get(fx)
                    if not fs:
                        raise RuntimeError(f"{fx} missing")
                    xs = [x / f if x is not None and f else None for x, f in zip(xs, fs)]
        except Exception as e:  # one bad sleeve must not break the page
            log(f"  ! alloc {sym or sid}: {e}")
            failed.append(f"alloc:{sym or sid}")
            continue
        first = next((grid[i].isoformat() for i, x in enumerate(xs) if x is not None), None)
        tr[sid] = xs
        meta.append({"id": sid, "sym": sym, "name": name, "desc": desc, "group": group,
                     "tr": bool(adj), "first": first, "last_date": last})
        if sym:
            log(f"  alloc {sym:9s} -> {sid:5s} first {first} adj={adj}")

    presets = [dict(p, w={k: v / 100 for k, v in p["w"].items()}) for p in PRESETS]
    obs = {}
    want = date.fromisoformat(OBS_START)
    if want in grid:
        s = grid.index(want)
        for p in presets:
            nav = run(tr, p["w"], grid, s)
            if nav:
                obs[p["id"]] = round(nav[-1], 2)
    alloc = {"v0": V0, "obs_start": OBS_START, "rebalance": REBAL, "sleeves": meta,
             "series": {k: [float(f"{v:.8g}") if v is not None else None for v in xs] for k, xs in tr.items()},
             "presets": presets, "obs_nav": obs}
    return alloc, failed
