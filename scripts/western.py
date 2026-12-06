"""Western financial analytics on the same weekly series.

Methods follow widely used open-source libraries (re-implemented in pure Python):
  - quantstats / empyrical / pyfolio: annualized return & volatility, Sharpe, Sortino,
    max drawdown, current drawdown, Calmar
  - TA-Lib / ta: RSI (Wilder), MACD (12/26/9), Bollinger %B (20, 2σ)
  - Jegadeesh-Titman / Antonacci dual momentum: 12-1 momentum, Global Equities Momentum
  - PyPortfolioOpt / Riskfolio-Lib: inverse-volatility risk parity weights, correlation matrix
  - Merrill Lynch Investment Clock: phase-conditional (next-week) returns by asset group
  - Claude finance skill "variance-analysis": price/volume-style decomposition of USD returns
    into local-market effect, currency effect and interaction, with materiality flags
"""
import math

W = 52  # weeks per year


def rets(xs):
    out = [None]
    for a, b in zip(xs, xs[1:]):
        out.append(b / a - 1 if a not in (None, 0) and b is not None and a > 0 else None)
    return out


def ema(xs, n):
    k, out, e = 2 / (n + 1), [], None
    for x in xs:
        if x is None:
            out.append(None)
            continue
        e = x if e is None else x * k + e * (1 - k)
        out.append(e)
    return out


def rsi(xs, n=14):
    out, ag, al, prev, cnt = [], None, None, None, 0
    for x in xs:
        if x is None or prev is None:
            out.append(None)
            prev = x if x is not None else prev
            continue
        d = x - prev
        prev = x
        g, l = max(d, 0), max(-d, 0)
        cnt += 1
        if ag is None:
            ag, al = g, l
        else:
            ag = (ag * (n - 1) + g) / n
            al = (al * (n - 1) + l) / n
        out.append(None if cnt < n else (100.0 if al == 0 else 100 - 100 / (1 + ag / al)))
    return out


def macd_hist(xs):
    f, s = ema(xs, 12), ema(xs, 26)
    line = [a - b if a is not None and b is not None else None for a, b in zip(f, s)]
    sig = ema(line, 9)
    return [a - b if a is not None and b is not None else None for a, b in zip(line, sig)]


def pct_b(xs, n=20):
    out = []
    for i in range(len(xs)):
        w = [x for x in xs[max(0, i - n + 1):i + 1] if x is not None]
        if len(w) < n or xs[i] is None:
            out.append(None)
            continue
        m = sum(w) / n
        sd = math.sqrt(sum((x - m) ** 2 for x in w) / n)
        out.append(0.5 if sd == 0 else (xs[i] - (m - 2 * sd)) / (4 * sd))
    return out


def risk_stats(xs, rf_weekly, years=3):
    """quantstats-style stats over the last `years` years of weekly closes."""
    n = years * W
    seg = [x for x in xs[-n - 1:]]
    if sum(x is not None for x in seg) < n * 0.8:
        return None
    r = [v for v in rets(seg)[1:] if v is not None]
    rf = [v for v in rf_weekly[-n:] if v is not None]
    rfm = sum(rf) / len(rf) if rf else 0.0
    if len(r) < 20:
        return None
    m = sum(r) / len(r)
    sd = math.sqrt(sum((v - m) ** 2 for v in r) / (len(r) - 1))
    down = [min(0.0, v - rfm) for v in r]
    dd_sd = math.sqrt(sum(v * v for v in down) / len(down))
    valid = [x for x in seg if x is not None]
    cagr = (valid[-1] / valid[0]) ** (W / len(r)) - 1 if valid[0] > 0 else None
    peak, mdd = valid[0], 0.0
    for x in valid:
        peak = max(peak, x)
        mdd = min(mdd, x / peak - 1)
    vol = sd * math.sqrt(W)
    return {
        "cagr": cagr, "vol": vol,
        "sharpe": (m - rfm) / sd * math.sqrt(W) if sd > 0 else None,
        "sortino": (m - rfm) / dd_sd * math.sqrt(W) if dd_sd > 0 else None,
        "mdd": mdd, "calmar": cagr / -mdd if cagr is not None and mdd < 0 else None,
    }


def drawdown_now(xs):
    valid = [x for x in xs if x is not None]
    return valid[-1] / max(valid) - 1 if valid else None


def tech(xs, kind):
    """Technical scorecard (TA-Lib conventions on weekly bars). Returns dict + 0-100 score."""
    i = len(xs) - 1
    while i > 0 and xs[i] is None:
        i -= 1
    r, h, b = rsi(xs), macd_hist(xs), pct_b(xs)
    ma40 = None
    w = [x for x in xs[i - 39:i + 1] if x is not None]
    if len(w) == 40:
        ma40 = sum(w) / 40
    mom = None
    if i >= 52 and xs[i - 4] is not None and xs[i - 52] not in (None, 0):
        mom = xs[i - 4] - xs[i - 52] if kind == "level" else xs[i - 4] / xs[i - 52] - 1
    parts = []
    if r[i] is not None:
        parts.append(r[i])
    if b[i] is not None:
        parts.append(max(0.0, min(1.0, b[i])) * 100)
    if h[i] is not None:
        parts.append(100.0 if h[i] > 0 else 0.0)
    if ma40 is not None:
        parts.append(100.0 if xs[i] >= ma40 else 0.0)
    if mom is not None:
        parts.append(100.0 if mom > 0 else 0.0)
    score = sum(parts) / len(parts) if len(parts) >= 4 else None
    return {"rsi": r[i], "macd": h[i], "pctb": b[i], "mom121": mom, "score": score,
            "rsi_hist": r, "macd_up": h[i] is not None and h[i] > 0}


def corr(a, b):
    pairs = [(x, y) for x, y in zip(a, b) if x is not None and y is not None]
    if len(pairs) < 20:
        return None
    mx = sum(p[0] for p in pairs) / len(pairs)
    my = sum(p[1] for p in pairs) / len(pairs)
    sx = math.sqrt(sum((p[0] - mx) ** 2 for p in pairs))
    sy = math.sqrt(sum((p[1] - my) ** 2 for p in pairs))
    return sum((p[0] - mx) * (p[1] - my) for p in pairs) / (sx * sy) if sx and sy else None


def returns_of(series, sym, kind):
    xs = series[sym]
    if kind == "level":  # use changes for level series
        return [None] + [b - a if a is not None and b is not None else None for a, b in zip(xs, xs[1:])]
    return rets(xs)


def clock_returns(series, meta, phases):
    """Average annualized NEXT-week return by Investment-Clock phase, per asset (no look-ahead)."""
    out = {}
    for m in meta:
        if m["kind"] != "price" or m["role"] == "fx":
            continue
        r = rets(series[m["id"]])
        acc = {}
        for t in range(len(phases) - 1):
            p, nxt = phases[t], r[t + 1]
            if p and nxt is not None:
                acc.setdefault(p, []).append(nxt)
        out[m["id"]] = {p: {"ann": (1 + sum(v) / len(v)) ** W - 1, "n": len(v),
                            "hit": sum(1 for x in v if x > 0) / len(v)} for p, v in acc.items() if len(v) >= 26}
    return out


def fx_attribution(series, weeks, today_year):
    """variance-analysis: USD return = local effect + FX effect + interaction (YTD and 52w)."""
    pairs = [  # index, fx symbol, fx quoted as USD per local (True) or local per USD (False)
        ("^TWII", "TWD=X", False, "台灣"), ("^N225", "JPY=X", False, "日本"),
        ("^KS11", "KRW=X", False, "韓國"), ("000001.SS", "CNY=X", False, "中國"),
        ("^BSESN", "INR=X", False, "印度"), ("^STOXX", "EURUSD=X", True, "歐洲"),
        ("^HSI", "HKD=X", False, "香港"),
    ]
    base_ytd = max((j for j, w in enumerate(weeks) if w.year < today_year), default=None)
    out = []
    for idx, fx, usd_per_local, name in pairs:
        if idx not in series or fx not in series:
            continue
        xs, fs = series[idx], series[fx]
        i = len(xs) - 1
        while i > 0 and (xs[i] is None or fs[i] is None):
            i -= 1
        row = {"index": idx, "fx": fx, "name": name}
        for label, j in (("ytd", base_ytd), ("y1", i - 52)):
            if j is None or xs[j] is None or fs[j] is None:
                continue
            rl = xs[i] / xs[j] - 1
            rc = fs[i] / fs[j] - 1 if usd_per_local else fs[j] / fs[i] - 1  # local currency vs USD
            usd = (1 + rl) * (1 + rc) - 1
            row[label] = {"local": rl, "fx": rc, "inter": usd - rl - rc, "usd": usd,
                          "material": abs(rc) >= 0.03}
        out.append(row)
    return out
