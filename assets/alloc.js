/* 一億美元配置：示範組合的長期淨值。由 app.js 在資料載入後呼叫 window.renderAlloc(ctx)。
   淨值規則與 scripts/portfolio.py 相同（兩邊要一起改）：期初 1 億美元依目標比例買進，
   之後按頻率把比例調回目標（預設每年第一週）；資料用含配息的還原價（週收盤）。 */
(() => {
  // dataviz 驗證過的類別色（米白底、相鄰色盲可辨），固定順序：6 組示範組合＋自訂
  const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];
  const CUSTOM_KEY = 'gaw-custom-alloc';
  const REBAL_TXT = { annual: '每年第一週再平衡', quarter: '每季第一週再平衡', none: '不再平衡（買進持有）' };
  const pct = (v, d = 1) => (v == null ? '—' : (v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
  const pctAbs = (v, d = 1) => (v == null ? '—' : (v * 100).toFixed(d) + '%');
  const num = (v, d = 2) => (v == null ? '—' : v.toFixed(d));
  const cls = (v) => (v == null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');
  const yi = (v, d = 2) => (v == null ? '—' : (v / 1e8).toFixed(d) + ' 億');
  const wan = (v) => (v == null ? '—' : (v < 0 ? '−' : '') + Math.round(Math.abs(v) / 1e4).toLocaleString('en-US') + ' 萬');
  const short = (name) => name.replace(/（.*?）/g, '');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  window.renderAlloc = function (X) {
    const { D, W, mk, $, C, tColor } = X;
    const AL = D.alloc;
    if (!AL) {  // 新版程式已上線、但每日更新還沒產生組合資料時
      document.querySelectorAll('#portfolio > :not(.sec-head)').forEach((el) => { el.style.display = 'none'; });
      $('#portfolio').insertAdjacentHTML('beforeend', '<article class="card"><p class="note" style="margin:0">組合淨值會在下一次每日更新（美股收盤後）產生資料後出現。</p></article>');
      return;
    }
    const V0 = AL.v0, N = W.length, E = N - 1;
    const SL = {}; AL.sleeves.forEach((s) => { SL[s.id] = s; });
    const ffill = (xs) => { let last = null; return xs.map((x) => (x != null ? (last = x) : last)); };
    const PX = {}; Object.entries(AL.series).forEach(([k, xs]) => { PX[k] = ffill(xs); });
    const firstOf = (k) => (PX[k] ? PX[k].findIndex((v) => v != null && v !== 0) : -1);
    const lastData = AL.sleeves.map((s) => s.last_date).filter(Boolean).sort().pop() || W[E];

    // ---------- 引擎（與 portfolio.py 的 run() 相同）
    const yq = (w, q) => w.slice(0, 4) + (q ? '-' + Math.floor((+w.slice(5, 7) - 1) / 3) : '');
    const due = (a, b, rebal) => (rebal === 'annual' ? yq(a) !== yq(b) : rebal === 'quarter' ? yq(a, 1) !== yq(b, 1) : false);
    function run(w, s, rebal) {
      const ids = Object.keys(w).filter((k) => w[k] > 0);
      const tot = ids.reduce((a, k) => a + w[k], 0);
      if (!ids.length || ids.some((k) => !PX[k] || PX[k][s] == null || PX[k][s] === 0)) return null;
      const tw = {}; ids.forEach((k) => { tw[k] = w[k] / tot; });
      let units = {}; ids.forEach((k) => { units[k] = tw[k] * V0 / PX[k][s]; });
      const nav = new Array(N).fill(null), pnl = {};
      nav[s] = V0; ids.forEach((k) => { pnl[k] = 0; });
      for (let i = s + 1; i < N; i++) {
        let v = 0;
        ids.forEach((k) => { v += units[k] * PX[k][i]; pnl[k] += units[k] * (PX[k][i] - PX[k][i - 1]); });
        nav[i] = v;
        if (due(W[i - 1], W[i], rebal)) { const u = {}; ids.forEach((k) => { u[k] = tw[k] * v / PX[k][i]; }); units = u; }
      }
      const hold = ids.map((k) => ({ id: k, target: tw[k], value: units[k] * PX[k][E], pnl: pnl[k] }));
      return { nav, s, hold };
    }
    window.__allocRun = run; // 給測試比對用

    // ---------- 統計（口徑同 western.py risk_stats：週報酬、年化 √52、Sharpe 扣國庫券）
    const lastWeekOf = (y) => { for (let i = E; i >= 0; i--) if (+W[i].slice(0, 4) <= y) return i; return -1; };
    function stats(nav, s) {
      const r = [], rf = [];
      for (let i = s + 1; i <= E; i++) {
        r.push(nav[i] / nav[i - 1] - 1);
        rf.push(PX.CASH && PX.CASH[i - 1] ? PX.CASH[i] / PX.CASH[i - 1] - 1 : 0);
      }
      const n = r.length, out = { nav: nav[E], cum: nav[E] / nav[s] - 1 };
      out.cagr = n >= 52 ? Math.pow(nav[E] / nav[s], 52 / n) - 1 : null;
      if (n >= 20) {
        const m = r.reduce((a, b) => a + b, 0) / n, rfm = rf.reduce((a, b) => a + b, 0) / n;
        const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
        out.vol = sd * Math.sqrt(52);
        out.sharpe = sd > 0 ? (m - rfm) / sd * Math.sqrt(52) : null;
      }
      let peak = nav[s], mdd = 0;
      for (let i = s; i <= E; i++) { peak = Math.max(peak, nav[i]); mdd = Math.min(mdd, nav[i] / peak - 1); }
      out.mdd = mdd; out.dd = nav[E] / peak - 1;
      const base = lastWeekOf(+W[E].slice(0, 4) - 1);
      out.ytd = base >= s ? nav[E] / nav[base] - 1 : null;
      out.y1 = E - 52 >= s ? nav[E] / nav[E - 52] - 1 : null;
      out.years = {};
      for (let y = +W[s].slice(0, 4); y <= +W[E].slice(0, 4); y++) {
        const from = Math.max(s, lastWeekOf(y - 1)), to = Math.min(E, lastWeekOf(y));
        if (to > from) out.years[y] = { r: nav[to] / nav[from] - 1, partial: from === s && +W[s].slice(0, 4) === y || to === E };
      }
      return out;
    }

    // ---------- 本卦（與 fetch.py hexagram() 相同的六爻規則，套在淨值上）
    function sma(xs, n) {
      const out = [], q = []; let sum = 0;
      xs.forEach((x) => {
        if (x == null) { out.push(null); return; }
        q.push(x); sum += x;
        if (q.length > n) sum -= q.shift();
        out.push(q.length === n ? sum / n : null);
      });
      return out;
    }
    function hexOf(xs) {
      const i = E, m4 = sma(xs, 4), m13 = sma(xs, 13), m40 = sma(xs, 40);
      if (i < 13 || [xs[i], m4[i], m13[i], m40[i], m13[i - 4], m40[i - 13], xs[i - 4]].some((v) => v == null)) return null;
      const L = [xs[i] >= m4[i], xs[i] >= xs[i - 4], xs[i] >= m13[i], m13[i] >= m13[i - 4], xs[i] >= m40[i], m40[i] >= m40[i - 13]];
      return L.reduce((a, on, b) => a + (on ? 1 << b : 0), 0);
    }

    // ---------- 組合清單（顏色跟著組合走，不跟名次）
    let custom = null;
    try { custom = JSON.parse(localStorage.getItem(CUSTOM_KEY) || 'null'); } catch (e) { custom = null; }
    const list = () => {
      const xs = AL.presets.map((p, k) => ({ ...p, color: COLORS[k] }));
      if (custom) xs.push({ id: 'custom', name: '自訂組合', note: '你自己設定的比例', w: custom, color: COLORS[6], dashed: true });
      return xs;
    };
    const wText = (w) => Object.entries(w).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${SL[k] ? short(SL[k].name) : k} ${+(v * 100).toFixed(1)}`).join('・');
    const missing = (w, s) => Object.keys(w).filter((k) => w[k] > 0 && (!PX[k] || PX[k][s] == null))
      .map((k) => (SL[k] ? `${short(SL[k].name)} ${SL[k].first ? SL[k].first.slice(0, 7) + ' 起才有資料' : '今天沒抓到資料'}` : k));

    // ---------- 狀態
    let startKey = '2015', rebal = 'annual', scale = 'linear', holdId = 'bal';
    const legendSel = {};
    function startIdx(key) {
      if (/^\d{4}$/.test(key)) return Math.max(0, lastWeekOf(+key - 1));
      if (key === '3y') return Math.max(0, E - 156);
      if (key === 'ytd') return Math.max(0, lastWeekOf(+W[E].slice(0, 4) - 1));
      if (key === 'obs') { const i = W.indexOf(AL.obs_start); return i >= 0 ? i : E; }
      return 0;
    }

    // 時間軸：一年一個標籤（期間短時改成一月一個），避免同一年重複出現
    function xAxisOf(x) {
      const span = x.length / 52, step = span > 14 ? 2 : 1, key = span > 2 ? 4 : 7;
      return {
        type: 'category', data: x, boundaryGap: false, axisLine: { lineStyle: { color: '#cfc8b8' } }, axisTick: { show: false },
        axisLabel: { hideOverlap: true, color: C.muted, formatter: (v) => v.slice(0, key),
          interval: (i, v) => (i === 0 && x.length < 30) || (i > 0 && v.slice(0, key) !== x[i - 1].slice(0, key) && (key === 7 || +v.slice(0, 4) % step === 0)) },
      };
    }

    const navChart = mk('#chartPfNav'), ddChart = mk('#chartPfDD'), pnlChart = mk('#chartPfPnl');
    navChart.on('legendselectchanged', (e) => {
      Object.assign(legendSel, e.selected);
      ddChart.setOption({ legend: { selected: { ...legendSel } } });
    });

    function render() {
      const s = startIdx(startKey);
      const P = list().map((p) => {
        const res = run(p.w, s, rebal);
        let first = 0; Object.keys(p.w).forEach((k) => { if (p.w[k] > 0) first = Math.max(first, firstOf(k)); });
        const full = first >= 0 ? run(p.w, first, rebal) : null;
        return { ...p, res, st: res ? stats(res.nav, s) : null, hex: full ? hexOf(full.nav) : null, miss: res ? [] : missing(p.w, s) };
      });
      const ok = P.filter((p) => p.res);
      const x = W.slice(s, E + 1);

      // 說明
      const hidden = P.filter((p) => !p.res);
      $('#pfNavNote').innerHTML = `${W[s]}（週五收盤）各投入 1 億美元・${REBAL_TXT[rebal]}・資料至 ${lastData}。點圖例可隱藏或顯示組合。` +
        (hidden.length ? `<br><span class="warn-t">此起算點不顯示：${hidden.map((p) => `${esc(p.name)}（${p.miss.join('、')}）`).join('；')}</span>` : '') +
        (startKey === 'obs' ? '<br>觀察起點剛開始，週資料點還少；每日的淨值紀錄在本區最下方。' : '');

      // 淨值走勢
      const lineData = (p, f) => p.res.nav.slice(s, E + 1).map(f);
      navChart.setOption({
        animation: false,
        grid: { left: 58, right: 24, top: 44, bottom: 58 },
        legend: { top: 0, type: 'scroll', data: ok.map((p) => p.name), selected: { ...legendSel }, icon: 'roundRect', itemWidth: 14, itemHeight: 4, textStyle: { color: C.ink } },
        tooltip: {
          trigger: 'axis',
          formatter: (ps) => `${ps[0].axisValue}<br>` + [...ps].filter((p) => p.value != null).sort((a, b) => b.value - a.value)
            .map((p) => `${p.marker}${p.seriesName}　<b>${p.value.toFixed(2)} 億</b>（${pct(p.value - 1)}）`).join('<br>'),
        },
        xAxis: xAxisOf(x),
        yAxis: scale === 'log'
          ? { type: 'log', logBase: 10, min: (v) => +(v.min * 0.9).toPrecision(2), max: (v) => +(v.max * 1.1).toPrecision(2), axisLabel: { formatter: (v) => +v.toPrecision(3) + ' 億' }, splitLine: { lineStyle: { color: C.line } } }
          : { type: 'value', scale: true, axisLabel: { formatter: (v) => +v.toFixed(2) + ' 億' }, splitLine: { lineStyle: { color: C.line } } },
        dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }],
        series: ok.map((p, k) => ({
          name: p.name, type: 'line', showSymbol: false, symbolSize: 8, connectNulls: true,
          data: lineData(p, (v) => (v == null ? null : +(v / 1e8).toFixed(5))),
          lineStyle: { width: 2, color: p.color, type: p.dashed ? [6, 4] : 'solid' }, itemStyle: { color: p.color },
          emphasis: { focus: 'series' },
          markLine: k === 0 ? { silent: true, symbol: 'none', lineStyle: { color: '#bdb6a6', width: 1, type: 'solid' }, label: { formatter: '期初 1 億', position: 'insideStartTop', color: C.muted, fontSize: 11 }, data: [{ yAxis: 1 }] } : undefined,
        })),
      }, true);

      // 回撤
      ddChart.setOption({
        animation: false,
        grid: { left: 50, right: 16, top: 14, bottom: 30 },
        legend: { show: false, data: ok.map((p) => p.name), selected: { ...legendSel } },
        tooltip: { trigger: 'axis', formatter: (ps) => `${ps[0].axisValue}<br>` + [...ps].filter((p) => p.value != null).sort((a, b) => a.value - b.value).map((p) => `${p.marker}${p.seriesName}　<b>${p.value.toFixed(1)}%</b>`).join('<br>') },
        xAxis: xAxisOf(x),
        yAxis: { type: 'value', max: 0, axisLabel: { formatter: '{value}%' }, splitLine: { lineStyle: { color: C.line } } },
        series: ok.map((p) => {
          let peak = -Infinity;
          return { name: p.name, type: 'line', showSymbol: false, emphasis: { focus: 'series' }, lineStyle: { width: 1.5, color: p.color, type: p.dashed ? [6, 4] : 'solid' }, itemStyle: { color: p.color },
            data: lineData(p, (v) => { if (v == null) return null; peak = Math.max(peak, v); return +((v / peak - 1) * 100).toFixed(2); }) };
        }),
      }, true);

      // 績效表
      const hexCell = (h) => { if (h == null) return '—'; const g = IChing.info(h); return `<span class="tgua">${IChing.svg(h, 14)}${g.name}</span>`; };
      $('#pfTable').innerHTML = '<thead><tr><th>組合</th><th>目前淨值</th><th>累積報酬</th><th>年化報酬</th><th>年化波動</th><th>Sharpe</th><th>最大回撤</th><th>距高點</th><th>今年以來</th><th>近 52 週</th><th class="e" style="text-align:left">淨值本卦</th></tr></thead><tbody>' +
        P.map((p) => {
          const t = p.st, head = `<td class="pf-name"><span class="sw" style="background:${p.color}"></span><b>${esc(p.name)}</b><small>${esc(wText(p.w))}</small></td>`;
          if (!t) return `<tr>${head}<td colspan="9" class="muted-cell">此起算點沒有完整資料：${esc(p.miss.join('、'))}</td><td class="e"></td></tr>`;
          return `<tr class="row" data-id="${p.id}">${head}<td class="num"><b>${yi(t.nav)}</b></td><td class="num ${cls(t.cum)}">${pct(t.cum)}</td><td class="num ${cls(t.cagr)}">${pct(t.cagr)}</td>` +
            `<td class="num">${pctAbs(t.vol)}</td><td class="num">${num(t.sharpe)}</td><td class="num down">${pct(t.mdd)}</td><td class="num">${pct(t.dd)}</td>` +
            `<td class="num ${cls(t.ytd)}">${pct(t.ytd)}</td><td class="num ${cls(t.y1)}">${pct(t.y1)}</td><td class="e" style="text-align:left">${hexCell(p.hex)}</td></tr>`;
        }).join('') + '</tbody>';
      $('#pfTable').querySelectorAll('tr.row').forEach((tr) => tr.addEventListener('click', () => { holdId = tr.dataset.id; renderHold(P, s); $('#pfHoldCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); }));
      $('#pfTableNote').textContent = `年化報酬、波動、Sharpe 用週報酬計算（未滿一年不年化）；Sharpe 扣除 3 個月國庫券報酬。「淨值本卦」用與個別資產相同的六爻規則，看各組合淨值本身的趨勢結構。`;

      // 每年報酬（列＝年，欄＝組合）
      const years = [...new Set(ok.flatMap((p) => Object.keys(p.st.years)))].sort((a, b) => b - a);
      const cell = (y) => {
        if (!y) return '<td>—</td>';
        const t = Math.max(0, Math.min(100, 50 + y.r * 150));
        return `<td class="num" style="background:${tColor(t)}26"><b class="${cls(y.r)}">${pct(y.r)}</b>${y.partial ? '<small>*</small>' : ''}</td>`;
      };
      const agg = (f) => ok.map((p) => { const v = Object.values(p.st.years).filter((y) => !y.partial).map((y) => y.r); return v.length ? f(v) : null; });
      const best = agg((v) => Math.max(...v)), worst = agg((v) => Math.min(...v)), ups = agg((v) => `${v.filter((r) => r > 0).length}／${v.length}`);
      $('#pfYears').innerHTML = `<thead><tr><th>年度</th>${ok.map((p) => `<th><span class="sw" style="background:${p.color}"></span>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>` +
        years.map((y) => `<tr><td>${y}</td>${ok.map((p) => cell(p.st.years[y])).join('')}</tr>`).join('') +
        `<tr class="grp"><td>最好一年</td>${best.map((v) => `<td class="num ${cls(v)}">${pct(v)}</td>`).join('')}</tr>` +
        `<tr class="grp"><td>最差一年</td>${worst.map((v) => `<td class="num ${cls(v)}">${pct(v)}</td>`).join('')}</tr>` +
        `<tr class="grp"><td>上漲年數</td>${ups.map((v) => `<td class="num">${v ?? '—'}</td>`).join('')}</tr></tbody>`;

      renderHold(P, s);
    }

    // ---------- 持有明細：目前每項資產值多少、賺賠多少
    function renderHold(P, s) {
      const ok = P.filter((p) => p.res);
      if (!ok.length) return;
      if (!ok.some((p) => p.id === holdId)) holdId = ok[0].id;
      $('#pfHoldPick').innerHTML = ok.map((p) => `<option value="${p.id}"${p.id === holdId ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
      const p = ok.find((q) => q.id === holdId), t = p.st, nowV = t.nav;
      const H = p.res.hold.map((h) => ({ ...h, now: h.value / nowV })).sort((a, b) => b.target - a.target || b.value - a.value);
      $('#pfHoldNote').innerHTML = `${W[s]} 投入 <b>1 億美元</b> → 目前 <b>${yi(nowV)}美元</b>（${pct(t.cum)}），累積損益 <b class="${cls(nowV - V0)}">${wan(nowV - V0)}美元</b>。${REBAL_TXT[rebal]}，「目前比例」是距上次再平衡後的漂移。`;
      const byPnl = [...H].sort((a, b) => b.pnl - a.pnl);
      pnlChart.setOption({
        animation: false,
        grid: { left: 8, right: 78, top: 8, bottom: 26, containLabel: true },
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps) => { const h = byPnl[ps[0].dataIndex]; return `${SL[h.id].name}<br>累積損益 <b>${wan(h.pnl)}美元</b><br>貢獻 ${pct(h.pnl / V0)}（百分點）`; } },
        xAxis: { type: 'value', splitNumber: 4, axisLabel: { hideOverlap: true, color: C.muted, formatter: (v) => (Math.abs(v) >= 1e8 ? +(v / 1e8).toFixed(1) + ' 億' : (v / 1e4).toLocaleString('en-US') + ' 萬') }, splitLine: { lineStyle: { color: C.line } } },
        yAxis: { type: 'category', inverse: true, data: byPnl.map((h) => short(SL[h.id].name)), axisTick: { show: false }, axisLabel: { color: C.ink }, axisLine: { lineStyle: { color: '#cfc8b8' } } },
        series: [{ type: 'bar', barMaxWidth: 16, data: byPnl.map((h) => ({ value: Math.round(h.pnl), itemStyle: { color: h.pnl >= 0 ? C.yang : C.yin, borderRadius: h.pnl >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4] } })),
          label: { show: true, position: 'right', formatter: (q) => wan(q.value), color: C.ink, fontSize: 11 } }],
      }, true);
      $('#chartPfPnl').style.height = Math.max(180, 30 * H.length + 40) + 'px'; pnlChart.resize();
      $('#pfHoldTable').innerHTML = '<thead><tr><th>資產</th><th>目標比例</th><th>目前比例</th><th>期初投入</th><th>目前市值</th><th>累積損益</th><th>貢獻</th></tr></thead><tbody>' +
        H.map((h) => `<tr><td title="${esc(SL[h.id].desc)}">${esc(SL[h.id].name)}${SL[h.id].tr ? '' : ' <small>（未含配息）</small>'}</td><td class="num">${pctAbs(h.target)}</td><td class="num">${pctAbs(h.now)}</td>` +
          `<td class="num">${wan(h.target * V0)}</td><td class="num"><b>${wan(h.value)}</b></td><td class="num ${cls(h.pnl)}">${wan(h.pnl)}</td><td class="num ${cls(h.pnl)}">${pct(h.pnl / V0)}</td></tr>`).join('') +
        `<tr class="grp"><td>合計</td><td class="num">100%</td><td class="num">100%</td><td class="num">${wan(V0)}</td><td class="num">${wan(nowV)}</td><td class="num ${cls(nowV - V0)}">${wan(nowV - V0)}</td><td class="num ${cls(t.cum)}">${pct(t.cum)}</td></tr></tbody>`;
    }
    $('#pfHoldPick').addEventListener('change', (e) => { holdId = e.target.value; render(); });

    // ---------- 控制項
    const seg = (sel, f) => $(sel).addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      $(sel).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      f(b.dataset.v); render();
    });
    seg('#pfStart', (v) => { startKey = v; });
    seg('#pfRebal', (v) => { rebal = v; });
    seg('#pfScale', (v) => { scale = v; });

    // ---------- 自訂組合
    const order = AL.sleeves.map((x) => x.id);
    function fillInputs(w) {
      $('#pfInputs').innerHTML = order.map((k) => `<label class="pf-in" title="${esc(SL[k].desc)}"><span>${esc(SL[k].name)}<small>${esc(SL[k].desc)}</small></span>` +
        `<span class="pf-num"><input type="number" min="0" max="100" step="0.5" inputmode="decimal" data-k="${k}" value="${w && w[k] ? +(w[k] * 100).toFixed(2) : ''}" placeholder="0">%</span></label>`).join('');
      updateSum();
    }
    function readInputs() {
      const w = {};
      $('#pfInputs').querySelectorAll('input').forEach((i) => { const v = parseFloat(i.value); if (v > 0) w[i.dataset.k] = v / 100; });
      return w;
    }
    function updateSum() {
      const tot = Object.values(readInputs()).reduce((a, b) => a + b, 0) * 100;
      const good = Math.abs(tot - 100) < 0.01;
      $('#pfSum').innerHTML = `合計 <b class="${good ? 'ok' : 'diverge'}">${+tot.toFixed(2)}%</b>${good ? '' : '（要剛好 100% 才能套用）'}`;
      $('#pfApply').disabled = !good;
    }
    $('#pfInputs').addEventListener('input', updateSum);
    $('#pfApply').addEventListener('click', () => {
      custom = readInputs();
      try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom)); } catch (e) { /* 只是方便，存不了也沒關係 */ }
      holdId = 'custom'; $('#pfRemove').hidden = false; render();
      $('#pfHoldCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    $('#pfFromBal').addEventListener('click', () => fillInputs((AL.presets.find((p) => p.id === 'bal') || AL.presets[0]).w));
    $('#pfClear').addEventListener('click', () => fillInputs(null));
    $('#pfRemove').addEventListener('click', () => {
      custom = null; try { localStorage.removeItem(CUSTOM_KEY); } catch (e) { /* ignore */ }
      $('#pfRemove').hidden = true; if (holdId === 'custom') holdId = 'bal'; render();
    });
    fillInputs(custom || (AL.presets.find((p) => p.id === 'bal') || AL.presets[0]).w);
    $('#pfRemove').hidden = !custom;

    render();

    // ---------- 觀察紀錄（每天收盤後一筆，寫在 data/journal.json）
    fetch('data/journal.json', { cache: 'no-cache' }).then((r) => r.json()).then((log) => {
      const P = AL.presets.map((p, k) => ({ ...p, color: COLORS[k] }));
      const rows = log.filter((e) => e.alloc);
      $('#pfLogNote').innerHTML = `觀察起點 <b>${AL.obs_start}</b>（週五收盤）六個組合各投入 1 億美元，每年第一週再平衡；之後每個交易日收盤後記一筆淨值，留作長期紀錄（不會因日後資料修訂而改寫）。`;
      if (!rows.length) { $('#pfLog').innerHTML = '<tbody><tr><td class="muted-cell">第一筆紀錄會在下一次每日更新後出現。</td></tr></tbody>'; return; }
      $('#pfLog').innerHTML = `<thead><tr><th>資料日</th>${P.map((p) => `<th><span class="sw" style="background:${p.color}"></span>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>` +
        [...rows].reverse().map((e, k, arr) => {
          const prev = arr[k + 1];
          return `<tr><td class="num">${e.date}</td>${P.map((p) => {
            const v = e.alloc[p.id], pv = prev && prev.alloc[p.id];
            return v == null ? '<td>—</td>' : `<td class="num">${(v / 1e8).toFixed(4)} 億${pv ? ` <small class="${cls(v - pv)}">${pct(v / pv - 1, 2)}</small>` : ''}</td>`;
          }).join('')}</tr>`;
        }).join('') + '</tbody>';
    }).catch(() => { $('#pfLog').innerHTML = '<tbody><tr><td class="muted-cell">觀察紀錄暫時讀不到。</td></tr></tbody>'; });
  };
})();
