/* Global Asset Watch front-end: renders data/watch.json with ECharts. */
(() => {
  const C = { yang: '#c8442f', yin: '#2f5d8a', ink: '#1f2a44', muted: '#7b8291', line: '#e4ded1', gold: '#b8892b', green: '#3d8b5a' };
  const SEASON = {
    復甦: { color: '#7fb28a', fill: 'rgba(127,178,138,.16)', word: '春' },
    過熱: { color: '#d9805f', fill: 'rgba(217,128,95,.16)', word: '夏' },
    滯脹: { color: '#c9a34a', fill: 'rgba(201,163,74,.18)', word: '秋' },
    衰退: { color: '#6f8fb3', fill: 'rgba(111,143,179,.16)', word: '冬' },
  };
  const PHASES = ['少陽', '太陽', '少陰', '太陰'];
  const PHASE_DESC = { 少陽: '陽初生：價格站上均線，但均線仍下彎', 太陽: '陽盛：價格在上、均線上揚', 少陰: '陰初生：價格跌破均線，但均線仍上揚', 太陰: '陰盛：價格在下、均線下彎' };
  const GROUP_ORDER = ['股票', '產業', '不動產', '債券', '信用', '利率', '匯率', '商品', '加密', '波動'];
  const $ = (s) => document.querySelector(s);
  const charts = [];
  let D, A, W;   // data, asset map, weeks

  const mk = (el) => { const c = echarts.init(typeof el === 'string' ? $(el) : el, null, { renderer: 'canvas' }); charts.push(c); return c; };
  window.addEventListener('resize', () => charts.forEach((c) => c.resize()));

  // ---------- formatting
  function tColor(t) {
    if (t == null) return '#d9d4c7';
    const mix = (a, b, k) => '#' + [0, 2, 4].map((i) => Math.round(parseInt(a.substr(i, 2), 16) * (1 - k) + parseInt(b.substr(i, 2), 16) * k).toString(16).padStart(2, '0')).join('');
    return t < 50 ? mix('2f5d8a', 'd9d4c7', t / 50) : mix('d9d4c7', 'c8442f', (t - 50) / 50);
  }
  const fmtNum = (v) => {
    if (v == null) return '—';
    const a = Math.abs(v);
    return v.toLocaleString('en-US', { maximumFractionDigits: a >= 1000 ? 0 : a >= 100 ? 1 : a >= 10 ? 2 : 3 });
  };
  function fmtChg(v, kind) {
    if (v == null) return '<span class="muted">—</span>';
    const cls = v > 0 ? 'up' : v < 0 ? 'down' : '';
    const s = kind === 'level' ? (v > 0 ? '+' : '') + v.toFixed(2) : (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
    return `<span class="${cls}">${s}</span>`;
  }
  const badge = (p) => p ? `<span class="badge b-${p}">${p}</span>` : '—';
  const smooth = (xs, n) => xs.map((_, i) => { const w = xs.slice(Math.max(0, i - n + 1), i + 1).filter((v) => v != null); return w.length === Math.min(n, i + 1) && w.length ? +(w.reduce((a, b) => a + b, 0) / w.length).toFixed(1) : null; });
  const firstIdx = (arr) => arr.findIndex((v) => v != null);
  const lastIdx = (arr) => { for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return i; return -1; };

  // ---------- load
  fetch('data/watch.json', { cache: 'no-cache' }).then((r) => r.json()).then((d) => {
    D = d; W = d.weeks; A = {};
    d.assets.forEach((a, i) => { a.order = i; A[a.id] = a; });
    $('#stamp').textContent = '更新：' + d.updated;
    $('#footStamp').textContent = '最後更新 ' + d.updated + '（台北時間）';
    const steps = { renderHero, renderClock, renderSeasons, table: () => renderTable('group'), renderHeat, renderBalance, renderPhaseBoard, renderSignals, detail: () => showDetail('^GSPC', false) };
    Object.entries(steps).forEach(([k, f]) => { try { f(); } catch (e) { console.error(k, e); } });
  }).catch((e) => { $('#narrative').textContent = '資料載入失敗：' + e; });

  // ---------- hero
  function renderHero() {
    const cyc = D.cycle, i = lastIdx(cyc.phase), now = cyc.phase[i];
    let run = 0; for (let j = i; j >= 0 && cyc.phase[j] === now; j--) run++;
    // smoothed: majority of last 8 weeks
    const cnt = {}; cyc.phase.slice(i - 7, i + 1).forEach((p) => p && (cnt[p] = (cnt[p] || 0) + 1));
    const major = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
    const ys = D.balance.yang_share, yi = lastIdx(ys);
    const rt = D.balance.risk_temp[yi], st = D.balance.safe_temp[yi];
    const rt13 = D.balance.risk_temp[yi - 13], ys13 = ys[yi - 13];
    $('#heroPhase').textContent = `${SEASON[now].word}・${now}`;

    const ms = D.assets.map((a) => ({ a, m: D.metrics[a.id] })).filter((x) => x.m.temp != null);
    const hot = [...ms].sort((x, y) => y.m.temp - x.m.temp).slice(0, 3);
    const cold = [...ms].sort((x, y) => x.m.temp - y.m.temp).slice(0, 3);
    const names = (xs) => xs.map((x) => `${x.a.name}（${Math.round(x.m.temp)}）`).join('、');
    const g = cyc.growth[i], f = cyc.inflation[i];
    const tone = st > rt + 10 ? '資金明顯偏向<b>防守</b>' : rt > st + 10 ? '資金明顯偏向<b>進攻</b>' : '攻守大致均衡';
    const soft = D.signals.filter((s) => s.status === 'soft').length, hard = D.signals.filter((s) => s.status === 'hard').length;
    const sigTxt = soft || hard ? `三組轉折訊號中，${soft} 組亮出軟著陸綠燈、${hard} 組亮出硬著陸紅燈。` : '三組轉折訊號都還沒觸發。';
    $('#narrative').innerHTML =
      `市場價格推估的景氣位置在<b>${now}</b>（成長動能 ${g.toFixed(2)}、通膨動能 ${f.toFixed(2)}），已持續 ${run} 週` +
      (major !== now ? `；近 8 週以「${major}」居多，季節正在交替` : '') + `。` +
      `風險資產只有 <b>${Math.round(ys[yi])}%</b> 站在陽面（13 週前是 ${Math.round(ys13)}%），風險資產平均溫度 ${Math.round(rt)}、避險資產 ${Math.round(st)}，${tone}。` +
      `最熱的是 ${names(hot)}；最冷的是 ${names(cold)}。${sigTxt}`;

    const kpi = (k, v, d, t) => `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${d}</div>${t != null ? `<div class="meter"><i style="left:${t}%"></i></div>` : ''}</div>`;
    $('#kpis').innerHTML =
      kpi('經濟季節', `<span style="color:${SEASON[now].color}">${now}</span>`, `持續 ${run} 週・近 8 週多為${major}`) +
      kpi('陽氣比例', Math.round(ys[yi]) + '%', `13 週前 ${Math.round(ys13)}%`, ys[yi]) +
      kpi('風險資產溫度', Math.round(rt), `13 週前 ${Math.round(rt13)}`, rt) +
      kpi('避險資產溫度', Math.round(st), `差距 ${Math.round(st - rt) > 0 ? '+' : ''}${Math.round(st - rt)}`, st);
  }

  // ---------- clock
  function renderClock() {
    const { growth, inflation, phase } = D.cycle;
    const i = lastIdx(phase), from = Math.max(0, i - 52);
    const pts = []; for (let j = from; j <= i; j++) if (growth[j] != null && inflation[j] != null) pts.push([growth[j], inflation[j], W[j], phase[j]]);
    const lim = Math.max(2, Math.ceil(Math.max(...pts.flatMap((p) => [Math.abs(p[0]), Math.abs(p[1])])) * 1.15 * 2) / 2);
    const quad = (x0, y0, x1, y1, name) => [{ xAxis: x0, yAxis: y0, itemStyle: { color: SEASON[name].fill }, label: { show: true, position: x0 < 0 ? (y0 < 0 ? 'insideBottomLeft' : 'insideTopLeft') : (y0 < 0 ? 'insideBottomRight' : 'insideTopRight'), formatter: `${SEASON[name].word}・${name}`, color: SEASON[name].color, fontSize: 15, fontWeight: 700 } }, { xAxis: x1, yAxis: y1 }];
    mk('#chartClock').setOption({
      grid: { left: 46, right: 20, top: 16, bottom: 40 },
      tooltip: { trigger: 'item', formatter: (p) => p.data && p.data[2] ? `${p.data[2]}<br>成長 ${p.data[0].toFixed(2)}・通膨 ${p.data[1].toFixed(2)}<br>${p.data[3]}` : '' },
      xAxis: { min: -lim, max: lim, name: '成長動能 →', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { min: -lim, max: lim, name: '通膨動能 →', nameLocation: 'middle', nameGap: 32, splitLine: { show: false } },
      series: [
        { type: 'line', data: pts, symbol: 'circle', symbolSize: (v, p) => 3 + 6 * (p.dataIndex / pts.length), smooth: 0.3,
          lineStyle: { color: C.ink, width: 1.4, opacity: .55 }, itemStyle: { color: C.ink, opacity: .7 },
          markArea: { silent: true, data: [quad(0, -lim, lim, 0, '復甦'), quad(0, 0, lim, lim, '過熱'), quad(-lim, 0, 0, lim, '滯脹'), quad(-lim, -lim, 0, 0, '衰退')] },
          markLine: { silent: true, symbol: 'none', lineStyle: { color: '#bdb6a6', type: 'solid' }, label: { show: false }, data: [{ xAxis: 0 }, { yAxis: 0 }] } },
        { type: 'effectScatter', data: [pts[pts.length - 1]], symbolSize: 16, itemStyle: { color: C.yang }, rippleEffect: { scale: 2.6 },
          label: { show: true, position: 'right', formatter: '本週', color: C.yang, fontWeight: 700 } },
        { type: 'scatter', data: [pts[0]], symbolSize: 9, itemStyle: { color: '#fff', borderColor: C.ink }, label: { show: true, position: 'left', formatter: '一年前', color: C.muted } },
      ],
    });
  }

  function renderSeasons() {
    const { growth, inflation, phase } = D.cycle;
    const bands = []; let s = null;
    for (let j = 0; j < phase.length; j++) {
      if (phase[j] !== (s && s.p)) {
        if (s && s.p) bands.push([{ xAxis: W[s.i], itemStyle: { color: SEASON[s.p].fill } }, { xAxis: W[j] }]);
        s = { p: phase[j], i: j };
      }
    }
    if (s && s.p) bands.push([{ xAxis: W[s.i], itemStyle: { color: SEASON[s.p].fill } }, { xAxis: W[W.length - 1] }]);
    mk('#chartSeasons').setOption({
      grid: { left: 40, right: 16, top: 30, bottom: 56 },
      legend: { top: 0, data: ['成長動能', '通膨動能'] },
      tooltip: { trigger: 'axis', formatter: (ps) => `${ps[0].axisValue}<br>` + ps.map((p) => `${p.marker}${p.seriesName} ${p.value == null ? '—' : p.value.toFixed(2)}`).join('<br>') + `<br>季節：${phase[ps[0].dataIndex] || '—'}` },
      xAxis: { type: 'category', data: W, axisLabel: { formatter: (v) => v.slice(0, 4) } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: C.line } } },
      dataZoom: [{ type: 'inside', startValue: firstIdx(phase) }, { type: 'slider', height: 18, bottom: 8, startValue: firstIdx(phase) }],
      series: [
        { name: '成長動能', type: 'line', data: growth, showSymbol: false, lineStyle: { width: 1.5, color: C.green }, itemStyle: { color: C.green }, markArea: { silent: true, data: bands } },
        { name: '通膨動能', type: 'line', data: inflation, showSymbol: false, lineStyle: { width: 1.5, color: C.gold }, itemStyle: { color: C.gold } },
      ],
    });
  }

  // ---------- table
  function renderTable(mode) {
    const rows = D.assets.map((a) => ({ a, m: D.metrics[a.id] }));
    const head = '<thead><tr><th>資產</th><th>最新</th><th style="text-align:left">溫度（13 週前→現在）</th><th>四象</th><th>距 40 週線</th><th>4 週</th><th>13 週</th><th>52 週</th><th>今年</th><th>資料日</th></tr></thead>';
    const row = ({ a, m }) => {
      const arrow = m.temp13 == null ? '' : m.temp - m.temp13 > 5 ? `↑${Math.round(m.temp13)}` : m.temp - m.temp13 < -5 ? `↓${Math.round(m.temp13)}` : `→${Math.round(m.temp13)}`;
      return `<tr class="row" data-id="${a.id}"><td>${a.name}</td><td class="num">${fmtNum(m.last)}</td>` +
        `<td style="text-align:left"><span class="tbar"><span class="arrow">${arrow}</span><span class="bar"><i style="width:${m.temp ?? 0}%;background:${tColor(m.temp)}"></i></span><b>${m.temp == null ? '—' : Math.round(m.temp)}</b></span></td>` +
        `<td>${badge(m.phase)}</td><td class="num">${fmtChg(m.dev, a.kind)}</td><td class="num">${fmtChg(m.c4, a.kind)}</td><td class="num">${fmtChg(m.c13, a.kind)}</td><td class="num">${fmtChg(m.c52, a.kind)}</td><td class="num">${fmtChg(m.ytd, a.kind)}</td><td class="num" style="color:${C.muted}">${a.last_date.slice(5)}</td></tr>`;
    };
    let body = '';
    if (mode === 'group') {
      GROUP_ORDER.forEach((g) => {
        const rs = rows.filter((r) => r.a.group === g);
        if (!rs.length) return;
        body += `<tr class="grp"><td colspan="10">${g}</td></tr>` + rs.map(row).join('');
      });
    } else {
      const sgn = mode === 'hot' ? -1 : 1;
      body = rows.filter((r) => r.m.temp != null).sort((x, y) => sgn * (x.m.temp - y.m.temp)).map(row).join('');
    }
    $('#tempTable').innerHTML = head + '<tbody>' + body + '</tbody>';
    $('#tempTable').querySelectorAll('tr.row').forEach((tr) => tr.addEventListener('click', () => showDetail(tr.dataset.id, true)));
    markSel();
  }
  $('#sortSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#sortSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderTable(b.dataset.s);
  });

  // ---------- detail
  let detailId = null, detailYears = 10, detailChart = null;
  function markSel() { document.querySelectorAll('#tempTable tr.row').forEach((tr) => tr.classList.toggle('sel', tr.dataset.id === detailId)); }
  function showDetail(id, scroll) {
    detailId = id; markSel();
    const a = A[id], m = D.metrics[id], xs = D.series[id], ts = D.temp[id], ph = D.phase[id];
    $('#detailCard').hidden = false;
    $('#detailTitle').innerHTML = `${a.name} ${badge(m.phase)}`;
    $('#detailNote').textContent = `上圖：${a.kind === 'level' ? '數值' : '價格'}與 40 週均線（底色紅為陽、藍為陰）；下圖：溫度（0–100）。目前溫度 ${m.temp == null ? '—' : Math.round(m.temp)}，${PHASE_DESC[m.phase] || ''}。`;
    const ma = xs.map((_, i) => { if (i < 39) return null; let s = 0; for (let j = i - 39; j <= i; j++) { if (xs[j] == null) return null; s += xs[j]; } return +(s / 40).toPrecision(6); });
    const from = Math.max(0, W.length - detailYears * 52);
    const idx = [...Array(W.length - from).keys()].map((k) => k + from);
    const bands = []; let s = null;
    idx.forEach((j) => { const yang = ph[j] ? (ph[j].endsWith('陽')) : null; if (!s || yang !== s.y) { if (s && s.y != null) bands.push([{ xAxis: W[s.i], itemStyle: { color: s.y ? 'rgba(200,68,47,.07)' : 'rgba(47,93,138,.07)' } }, { xAxis: W[j] }]); s = { y: yang, i: j }; } });
    if (s && s.y != null) bands.push([{ xAxis: W[s.i], itemStyle: { color: s.y ? 'rgba(200,68,47,.07)' : 'rgba(47,93,138,.07)' } }, { xAxis: W[idx[idx.length - 1]] }]);
    if (!detailChart) detailChart = mk('#chartDetail');
    detailChart.setOption({
      animation: false,
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross', link: [{ xAxisIndex: 'all' }] } },
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      grid: [{ left: 64, right: 20, top: 16, height: '56%' }, { left: 64, right: 20, top: '72%', bottom: 28 }],
      xAxis: [
        { type: 'category', data: idx.map((j) => W[j]), gridIndex: 0, axisLabel: { show: false } },
        { type: 'category', data: idx.map((j) => W[j]), gridIndex: 1, axisLabel: { formatter: (v) => v.slice(0, 7) } },
      ],
      yAxis: [
        { scale: true, gridIndex: 0, splitLine: { lineStyle: { color: C.line } }, axisLabel: { formatter: (v) => fmtNum(v) } },
        { min: 0, max: 100, interval: 50, gridIndex: 1, splitLine: { lineStyle: { color: C.line } } },
      ],
      series: [
        { name: a.name, type: 'line', data: idx.map((j) => xs[j]), showSymbol: false, lineStyle: { color: C.ink, width: 1.5 }, itemStyle: { color: C.ink }, markArea: { silent: true, data: bands } },
        { name: '40 週均線', type: 'line', data: idx.map((j) => ma[j]), showSymbol: false, lineStyle: { color: C.gold, width: 1.5, type: 'dashed' }, itemStyle: { color: C.gold } },
        { name: '溫度', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: idx.map((j) => ({ value: ts[j], itemStyle: { color: tColor(ts[j]) } })), barCategoryGap: 0 },
      ],
    }, true);
    if (scroll) $('#detailCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  $('#detailRange').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#detailRange').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    detailYears = +b.dataset.y; showDetail(detailId, false);
  });

  // ---------- heatmap
  function renderHeat() {
    const months = []; // last week index of each month
    for (let j = 0; j < W.length; j++) {
      if (!(j === W.length - 1 || W[j + 1].slice(0, 7) !== W[j].slice(0, 7))) continue;
      if (!months.length && D.assets.filter((a) => D.temp[a.id][j] != null).length < 10) continue;
      months.push(j);
    }
    const assets = [...D.assets].sort((x, y) => GROUP_ORDER.indexOf(x.group) - GROUP_ORDER.indexOf(y.group) || x.order - y.order);
    const ylab = assets.map((a) => a.name).reverse();
    const data = [];
    assets.slice().reverse().forEach((a, yi) => months.forEach((j, xi) => { const t = D.temp[a.id][j]; if (t != null) data.push([xi, yi, Math.round(t)]); }));
    const xlab = months.map((j) => W[j].slice(0, 7));
    mk('#chartHeat').setOption({
      grid: { left: 170, right: 20, top: 10, bottom: 70 },
      tooltip: { formatter: (p) => `${ylab[p.data[1]]}<br>${xlab[p.data[0]]}　溫度 <b>${p.data[2]}</b>` },
      xAxis: { type: 'category', data: xlab, axisLabel: { interval: (i, v) => v.endsWith('-01'), formatter: (v) => v.slice(0, 4) }, splitArea: { show: false } },
      yAxis: { type: 'category', data: ylab, axisLabel: { fontSize: 12 } },
      visualMap: { min: 0, max: 100, calculable: false, orient: 'horizontal', left: 'center', bottom: 6, itemHeight: 240, itemWidth: 12, text: ['熱（陽）', '冷（陰）'], inRange: { color: ['#2f5d8a', '#9cb7d1', '#e7e2d6', '#e9a48f', '#c8442f'] } },
      series: [{ type: 'heatmap', data, progressive: 0, emphasis: { itemStyle: { borderColor: C.ink, borderWidth: 1 } } }],
    });
  }

  // ---------- balance
  function renderBalance() {
    const b = D.balance;
    const base = { grid: { left: 40, right: 16, top: 30, bottom: 56 }, tooltip: { trigger: 'axis' }, xAxis: { type: 'category', data: W, axisLabel: { formatter: (v) => v.slice(0, 4) } }, dataZoom: [{ type: 'inside', startValue: firstIdx(b.risk_temp) }, { type: 'slider', height: 18, bottom: 8, startValue: firstIdx(b.risk_temp) }] };
    mk('#chartYang').setOption({ ...base,
      yAxis: { min: 0, max: 100, splitLine: { lineStyle: { color: C.line } } },
      series: [{ name: '陽氣比例', type: 'line', data: b.yang_share, showSymbol: false, lineStyle: { width: 1.4, color: C.yang }, itemStyle: { color: C.yang },
        areaStyle: { origin: 50, color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: 'rgba(200,68,47,.35)' }, { offset: 0.5, color: 'rgba(200,68,47,.02)' }, { offset: 0.5, color: 'rgba(47,93,138,.02)' }, { offset: 1, color: 'rgba(47,93,138,.35)' }]) } },
        { name: '陰陽分界', type: 'line', data: W.map(() => 50), showSymbol: false, silent: true, lineStyle: { color: '#bdb6a6', width: 1, type: 'dashed' }, itemStyle: { color: '#bdb6a6' }, tooltip: { show: false } }],
    });
    mk('#chartRiskSafe').setOption({ ...base, legend: { top: 0 },
      yAxis: { min: 0, max: 100, splitLine: { lineStyle: { color: C.line } } },
      series: [
        { name: '風險資產溫度', type: 'line', data: smooth(b.risk_temp, 4), showSymbol: false, lineStyle: { width: 1.4, color: C.yang }, itemStyle: { color: C.yang } },
        { name: '避險資產溫度', type: 'line', data: smooth(b.safe_temp, 4), showSymbol: false, lineStyle: { width: 1.4, color: C.yin }, itemStyle: { color: C.yin } },
      ],
    });
  }

  function renderPhaseBoard() {
    $('#phaseBoard').innerHTML = PHASES.map((p) => {
      const xs = D.assets.filter((a) => D.metrics[a.id].phase === p).sort((x, y) => (D.metrics[y.id].temp ?? 0) - (D.metrics[x.id].temp ?? 0));
      return `<div class="pcol p-${p}"><h4>${p}（${xs.length}）</h4><p>${PHASE_DESC[p]}</p><div class="chips">${xs.map((a) => `<span>${a.name}</span>`).join('')}</div></div>`;
    }).join('');
  }

  // ---------- signals
  function renderSignals() {
    const ST = { wait: '尚未見頂，維持觀察', soft: '已見頂，對應資產上漲 → 軟著陸訊號', hard: '已見頂，但對應資產不漲 → 硬著陸警訊' };
    $('#signalGrid').innerHTML = D.signals.map((s, k) => {
      const la = A[s.lead], fa = A[s.follow], lvl = la.kind === 'level';
      return `<div class="sig ${s.status}"><h3>${s.label}</h3><div class="st">${ST[s.status]}</div><ul>` +
        `<li>${la.name}：離 26 週高點 ${lvl ? s.off_high.toFixed(2) + ' 個百分點' : (s.off_high * 100).toFixed(1) + '%'}，${s.below_ma13 ? '已跌破' : '仍在'} 13 週均線${s.below_ma13 ? '' : '之上'}</li>` +
        `<li>${fa.name}：13 週報酬 ${s.c13 == null ? '—' : (s.c13 * 100).toFixed(1) + '%'}，${s.rising ? '處於上漲' : '尚未上漲'}</li></ul><div class="mini" id="sig${k}"></div></div>`;
    }).join('');
    D.signals.forEach((s, k) => {
      const from = W.length - 52, idx = [...Array(52).keys()].map((i) => i + from);
      const norm = (id) => { const xs = D.series[id]; const b = xs[from]; return idx.map((j) => xs[j] == null || !b ? null : +(100 * xs[j] / b).toFixed(2)); };
      mk('#sig' + k).setOption({
        grid: { left: 34, right: 8, top: 18, bottom: 18 }, tooltip: { trigger: 'axis' },
        legend: { top: 0, itemWidth: 12, textStyle: { fontSize: 11 } },
        xAxis: { type: 'category', data: idx.map((j) => W[j]), axisLabel: { show: false } },
        yAxis: { scale: true, splitLine: { lineStyle: { color: C.line } }, axisLabel: { fontSize: 10 } },
        series: [
          { name: A[s.lead].name, type: 'line', data: norm(s.lead), showSymbol: false, lineStyle: { color: C.ink, width: 1.3 }, itemStyle: { color: C.ink } },
          { name: A[s.follow].name, type: 'line', data: norm(s.follow), showSymbol: false, lineStyle: { color: C.yang, width: 1.3 }, itemStyle: { color: C.yang } },
        ],
      });
    });
  }
})();
