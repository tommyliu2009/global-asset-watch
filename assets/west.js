/* 西方量化視角 + 東西對照：由 app.js 在資料載入後呼叫 window.renderWest(ctx)。 */
(() => {
  const pct = (v, d = 1) => (v == null ? '—' : (v > 0 ? '+' : '') + (v * 100).toFixed(d) + '%');
  const num = (v, d = 2) => (v == null ? '—' : v.toFixed(d));
  const cls = (v) => (v == null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');

  window.renderWest = function (X) {
    const { D, A, W, mk, $, C, SEASON, tColor, lastIdx, showDetail, GROUP_ORDER } = X;
    const M = D.metrics, WS = D.west;
    const safe = (name, f) => { try { f(); } catch (e) { console.error('west:' + name, e); } };

    // ---------------- 西方總覽
    safe('hero', () => {
      const ys = D.balance.yang_share, yi = lastIdx(ys), cyc = D.cycle.phase[lastIdx(D.cycle.phase)];
      const ac = WS.avg_corr, ai = lastIdx(ac), acPrev = ac[ai - 13];
      const S = SEASON[cyc], g = WS.gem;
      const rp = [...WS.risk_parity].sort((a, b) => b.w - a.w).slice(0, 3).map((r) => `${A[r.id].name} ${(r.w * 100).toFixed(0)}%`).join('、');
      const soft = D.signals.filter((s) => s.status === 'soft').length, hard = D.signals.filter((s) => s.status === 'hard').length;
      $('#wTitle').innerHTML = `Market Regime：<span>${WS.regime}</span>`;
      $('#wNarrative').innerHTML =
        `<b>廣度（breadth）</b>：風險資產只有 ${Math.round(ys[yi])}% 站上 200 日線（13 週前 ${Math.round(ys[yi - 13])}%）。` +
        `<b>投資時鐘</b>落在 <b>${S.en}</b>（${cyc}）。風險資產平均 RSI ${num(WS.avg_rsi, 0)}，${num(WS.mom_pos, 0)}% 的 12-1 動能仍為正——長線動能尚在、短線已轉弱。` +
        `風險資產平均相關係數 ${num(ac[ai])}（13 週前 ${num(acPrev)}），${Math.abs(ac[ai] - acPrev) < 0.03 ? '大致持平' : ac[ai] > acPrev ? '上升中，分散效果變差' : '下降中，個別資產走勢分歧'}。` +
        (WS.sox_tw ? `<b>費半與台股</b>：近 52 週週報酬相關係數 ${num(WS.sox_tw.corr)}（3 年 ${num(WS.sox_tw.corr3y)}），beta ${num(WS.sox_tw.beta)}——費半每動 1%，台股平均跟著動約 ${num(WS.sox_tw.beta)}%；費半目前溫度 ${Math.round(M['^SOX'].temp)}、技術分數 ${Math.round(M['^SOX'].w.score)}，本卦「${IChing.info(M['^SOX'].hex).full}」。` : '') +
        `雙動能（GEM）目前選 <b>${A[g.pick].name}</b>；風險平價權重最大的是 ${rp}。Hartnett 三組訊號：${soft} 組軟著陸、${hard} 組硬著陸、${3 - soft - hard} 組未觸發。`;
      const kpi = (k, v, d, t) => `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${d}</div>${t != null ? `<div class="meter"><i style="left:${Math.max(0, Math.min(100, t))}%"></i></div>` : ''}</div>`;
      $('#wKpis').innerHTML =
        kpi('Investment Clock', `<span style="color:${S.color}">${S.en}</span>`, `${cyc}・成長 ${num(D.cycle.growth.at(-1))}・通膨 ${num(D.cycle.inflation.at(-1))}`) +
        kpi('Breadth（>200DMA）', Math.round(ys[yi]) + '%', `13 週前 ${Math.round(ys[yi - 13])}%`, ys[yi]) +
        kpi('風險資產平均 RSI', num(WS.avg_rsi, 0), '30 以下超賣、70 以上超買', WS.avg_rsi) +
        kpi('平均相關係數', num(ac[ai]), `13 週前 ${num(acPrev)}`, (ac[ai] + 1) * 50);
    });

    // ---------------- 東西對照
    safe('bridge', () => {
      const pts = D.assets.map((a) => ({ a, w: M[a.id].w })).filter((x) => x.w.east != null && x.w.score != null);
      const col = (p) => (p.a.role === 'risk' ? C.yang : p.a.role === 'safe' ? C.yin : p.a.role === 'rate' ? C.gold : C.muted);
      const ch = mk('#chartBridge');
      ch.setOption({
        grid: { left: 50, right: 20, top: 20, bottom: 46 },
        tooltip: { formatter: (p) => `${p.data.name}<br>東方 ${Math.round(p.data.value[0])}（${IChing.info(M[p.data.id].hex).full}）<br>西方 ${Math.round(p.data.value[1])}` },
        xAxis: { min: -5, max: 105, name: '東方分數（陽爻比例）→', nameLocation: 'middle', nameGap: 28, splitLine: { lineStyle: { color: C.line } } },
        yAxis: { min: -5, max: 105, name: '西方技術分數 →', nameLocation: 'middle', nameGap: 34, splitLine: { lineStyle: { color: C.line } } },
        series: [
          { type: 'line', data: [[0, 0], [100, 100]], symbol: 'none', silent: true, lineStyle: { color: '#bdb6a6', type: 'dashed' } },
          { type: 'line', data: [[0, 25], [75, 100]], symbol: 'none', silent: true, lineStyle: { color: '#e4ded1' } },
          { type: 'line', data: [[25, 0], [100, 75]], symbol: 'none', silent: true, lineStyle: { color: '#e4ded1' } },
          { type: 'scatter', symbolSize: 11,
            data: pts.map((p) => ({ name: p.a.name, id: p.a.id, value: [p.w.east + (p.a.order % 5 - 2) * 0.9, p.w.score], itemStyle: { color: col(p), opacity: 0.8 } })),
            label: { show: true, formatter: (p) => (Math.abs(p.data.value[0] - p.data.value[1]) >= 30 ? p.data.name : ''), position: 'right', fontSize: 11, color: C.ink } },
        ],
        graphic: [
          { type: 'text', right: 30, top: 26, style: { text: '東西皆強', fill: C.yang, font: '600 13px sans-serif' } },
          { type: 'text', left: 62, bottom: 56, style: { text: '東西皆弱', fill: C.yin, font: '600 13px sans-serif' } },
          { type: 'text', left: 62, top: 26, style: { text: '西強東弱：短線轉強，長勢未成', fill: C.muted, font: '12px sans-serif' } },
          { type: 'text', right: 30, bottom: 56, style: { text: '東強西弱：長勢仍在，短線轉弱', fill: C.muted, font: '12px sans-serif' } },
        ],
      });
      ch.on('click', (p) => p.data && p.data.id && showDetail(p.data.id, true));
      const agree = pts.filter((p) => Math.abs(p.w.east - p.w.score) < 25).length;
      $('#bridgeNote').textContent = `${pts.length} 項資產中，${agree} 項（${Math.round(100 * agree / pts.length)}%）東西判讀一致（差距 25 分以內）。分歧最大的前 10 項：`;
      const top = [...pts].sort((x, y) => Math.abs(y.w.east - y.w.score) - Math.abs(x.w.east - x.w.score)).slice(0, 10);
      $('#bridgeTable').innerHTML = '<thead><tr><th>資產</th><th style="text-align:left">本卦</th><th>東方</th><th>西方</th><th style="text-align:left">解讀</th></tr></thead><tbody>' +
        top.map((p) => {
          const g = IChing.info(M[p.a.id].hex), d = p.w.score - p.w.east;
          const read = d > 0 ? '指標已轉強，卦象長勢未跟上（可能是反彈初期）' : '卦象仍有長勢，指標已轉弱（可能是高位轉折）';
          return `<tr class="row" data-id="${p.a.id}"><td>${p.a.name}</td><td style="text-align:left"><span class="tgua">${IChing.svg(g.code, 14)}${g.name}</span></td><td class="num">${Math.round(p.w.east)}</td><td class="num">${Math.round(p.w.score)}</td><td style="text-align:left;white-space:normal;font-size:12.5px">${read}</td></tr>`;
        }).join('') + '</tbody>';
      $('#bridgeTable').querySelectorAll('tr.row').forEach((tr) => tr.addEventListener('click', () => showDetail(tr.dataset.id, true)));
    });

    // ---------------- 投資時鐘回測
    safe('clockRet', () => {
      const phases = ['復甦', '過熱', '滯脹', '衰退'];
      const groups = [
        ['美國股市', ['^GSPC', '^NDX', '^RUT']], ['半導體（費半）', ['^SOX', 'SOXX']], ['國際股市', ['^STOXX', '^N225', 'EEM']], ['亞洲股市', ['^TWII', '^KS11', '000001.SS', '^HSI', '^BSESN']],
        ['景氣循環產業', ['XHB', 'XRT', 'XLY']], ['防禦類股', ['XLP']], ['不動產', ['VNQ']],
        ['長天期公債', ['TLT']], ['公司債', ['LQD', 'HYG']], ['美元', ['DX-Y.NYB']],
        ['黃金', ['GC=F']], ['原物料', ['CL=F', 'HG=F', 'DBC', 'DBA', 'SI=F']], ['加密資產', ['BTC-USD', 'ETH-USD']],
      ];
      const cell = (v, h) => {
        if (v == null) return '<td>—</td>';
        const t = Math.max(0, Math.min(100, 50 + v * 150));
        return `<td class="num" style="background:${tColor(t)}22"><b class="${cls(v)}">${pct(v, 0)}</b> <small>(${Math.round(h * 100)}%)</small></td>`;
      };
      const rows = groups.map(([name, ids]) => {
        const cr = ids.map((i) => WS.clock_ret[i]).filter(Boolean);
        return `<tr><td>${name}</td>` + phases.map((p) => {
          const v = cr.map((c) => c[p]).filter(Boolean);
          return v.length ? cell(v.reduce((a, b) => a + b.ann, 0) / v.length, v.reduce((a, b) => a + b.hit, 0) / v.length) : '<td>—</td>';
        }).join('') + '</tr>';
      }).join('');
      const nweeks = phases.map((p) => WS.clock_ret['^GSPC']?.[p]?.n ?? 0);
      $('#clockRetTable').innerHTML = `<thead><tr><th>資產類別</th>${phases.map((p, k) => `<th>${SEASON[p].word}・${p}<br><small>${SEASON[p].en}・${nweeks[k]} 週</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
    });

    // ---------------- 技術評分卡
    let techMode = 'score';
    function renderTech() {
      const rows = D.assets.map((a) => ({ a, w: M[a.id].w, m: M[a.id] })).filter((x) => x.w.score != null);
      const key = { score: (x) => -x.w.score, gap: (x) => -Math.abs((x.w.east ?? 0) - x.w.score), rsi: (x) => -(x.w.rsi ?? 0) }[techMode];
      rows.sort((p, q) => key(p) - key(q));
      const rsiTag = (r) => r == null ? '—' : r >= 70 ? `<b class="up">${r.toFixed(0)} 超買</b>` : r <= 30 ? `<b class="down">${r.toFixed(0)} 超賣</b>` : r.toFixed(0);
      $('#techTable').innerHTML = '<thead><tr><th>資產</th><th>技術分數</th><th>RSI(14)</th><th>MACD 柱</th><th>%B</th><th>12-1 動能</th><th>東方</th><th>一致</th></tr></thead><tbody>' +
        rows.map(({ a, w }) => {
          const gap = w.east == null ? null : w.score - w.east;
          return `<tr class="row" data-id="${a.id}"><td>${a.name}</td><td><span class="tbar"><span class="bar"><i style="width:${w.score}%;background:${tColor(w.score)}"></i></span><b>${Math.round(w.score)}</b></span></td>` +
            `<td class="num">${rsiTag(w.rsi)}</td><td class="num ${w.macd_up ? 'up' : 'down'}">${w.macd_up ? '▲ 正' : '▼ 負'}</td><td class="num">${num(w.pctb)}</td>` +
            `<td class="num ${cls(w.mom)}">${a.kind === 'level' ? num(w.mom) : pct(w.mom)}</td><td class="num">${w.east == null ? '—' : Math.round(w.east)}</td>` +
            `<td>${gap == null ? '—' : Math.abs(gap) < 25 ? '<span class="ok">一致</span>' : `<span class="diverge">分歧 ${gap > 0 ? '+' : ''}${Math.round(gap)}</span>`}</td></tr>`;
        }).join('') + '</tbody>';
      $('#techTable').querySelectorAll('tr.row').forEach((tr) => tr.addEventListener('click', () => showDetail(tr.dataset.id, true)));
    }
    safe('tech', renderTech);
    $('#techSort').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; techMode = b.dataset.s; $('#techSort').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); renderTech(); });

    // ---------------- 風險報酬表
    let riskP = 'r3';
    function renderRisk() {
      const head = '<thead><tr><th>資產</th><th>年化報酬</th><th>年化波動</th><th>Sharpe</th><th>Sortino</th><th>最大回撤</th><th>Calmar</th><th>距高點</th></tr></thead>';
      let body = '';
      GROUP_ORDER.forEach((g) => {
        const rs = D.assets.filter((a) => a.group === g && a.kind === 'price' && M[a.id].w[riskP]);
        if (!rs.length) return;
        body += `<tr class="grp"><td colspan="8">${g}</td></tr>` + rs.map((a) => {
          const r = M[a.id].w[riskP], sh = r.sharpe;
          return `<tr class="row" data-id="${a.id}"><td>${a.name}</td><td class="num ${cls(r.cagr)}">${pct(r.cagr)}</td><td class="num">${pct(r.vol).replace('+', '')}</td>` +
            `<td class="num"><b style="color:${sh == null ? C.ink : sh >= 1 ? C.green : sh < 0 ? C.yang : C.ink}">${num(sh)}</b></td><td class="num">${num(r.sortino)}</td>` +
            `<td class="num down">${pct(r.mdd)}</td><td class="num">${num(r.calmar)}</td><td class="num ${(M[a.id].w.dd ?? 0) < -0.2 ? 'down' : ''}">${pct(M[a.id].w.dd)}</td></tr>`;
        }).join('');
      });
      $('#riskTable').innerHTML = head + '<tbody>' + body + '</tbody>';
      $('#riskTable').querySelectorAll('tr.row').forEach((tr) => tr.addEventListener('click', () => showDetail(tr.dataset.id, true)));
    }
    safe('risk', renderRisk);
    $('#riskSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; riskP = b.dataset.p; $('#riskSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); renderRisk(); });

    // ---------------- 細節：西方指標
    window.westDetail = (id) => {
      const w = M[id].w, a = A[id], r = w.r3;
      $('#detailWest').innerHTML = `<div class="wd"><div><small>技術分數</small><b>${w.score == null ? '—' : Math.round(w.score)}</b></div><div><small>RSI(14)</small><b>${num(w.rsi, 0)}</b></div>` +
        `<div><small>MACD 柱</small><b class="${w.macd_up ? 'up' : 'down'}">${w.macd_up ? '正' : '負'}</b></div><div><small>%B</small><b>${num(w.pctb)}</b></div>` +
        `<div><small>12-1 動能</small><b class="${cls(w.mom)}">${a.kind === 'level' ? num(w.mom) : pct(w.mom)}</b></div>` +
        (r ? `<div><small>3 年 Sharpe</small><b>${num(r.sharpe)}</b></div><div><small>3 年最大回撤</small><b class="down">${pct(r.mdd)}</b></div><div><small>距高點</small><b>${pct(w.dd)}</b></div>` : '') + '</div>';
    };
    safe('detail', () => window.westDetail('^GSPC'));

    // ---------------- 相關性
    safe('corr', () => {
      const ids = WS.corr_ids, names = ids.map((i) => A[i].name.replace(/（.*）/, '').replace(/ ETF$/, ''));
      const data = [];
      WS.corr.forEach((row, y) => row.forEach((v, x) => v != null && data.push([x, ids.length - 1 - y, v])));
      mk('#chartCorr').setOption({
        grid: { left: 110, right: 10, top: 10, bottom: 100 },
        tooltip: { formatter: (p) => `${names[p.data[0]]} × ${names[ids.length - 1 - p.data[1]]}<br>相關係數 <b>${p.data[2].toFixed(2)}</b>` },
        xAxis: { type: 'category', data: names, axisLabel: { rotate: 60, fontSize: 10, interval: 0 } },
        yAxis: { type: 'category', data: [...names].reverse(), axisLabel: { fontSize: 10, interval: 0 } },
        visualMap: { min: -1, max: 1, show: false, inRange: { color: ['#2f5d8a', '#9cb7d1', '#f2eee4', '#e9a48f', '#c8442f'] } },
        series: [{ type: 'heatmap', data, label: { show: false } }],
      });
      const ac = WS.avg_corr, from = ac.findIndex((v) => v != null);
      mk('#chartAvgCorr').setOption({
        grid: { left: 40, right: 16, top: 16, bottom: 56 }, tooltip: { trigger: 'axis' },
        xAxis: { type: 'category', data: W.slice(from), axisLabel: { formatter: (v) => v.slice(0, 4) } },
        yAxis: { scale: true, splitLine: { lineStyle: { color: C.line } } },
        dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }],
        series: [{ name: '平均相關係數', type: 'line', data: ac.slice(from), showSymbol: false, connectNulls: true, lineStyle: { color: C.ink, width: 1.3 }, itemStyle: { color: C.ink }, areaStyle: { opacity: 0.08 } }],
      });
    });

    // ---------------- 配置
    safe('alloc', () => {
      const rp = [...WS.risk_parity].sort((a, b) => b.w - a.w);
      mk('#chartRP').setOption({
        grid: { left: 130, right: 60, top: 10, bottom: 20 },
        tooltip: { formatter: (p) => `${p.name}<br>權重 ${(p.value * 100).toFixed(1)}%<br>年化波動 ${(rp[p.dataIndex].vol * 100).toFixed(1)}%` },
        xAxis: { type: 'value', axisLabel: { formatter: (v) => (v * 100).toFixed(0) + '%' }, splitLine: { lineStyle: { color: C.line } } },
        yAxis: { type: 'category', data: rp.map((r) => A[r.id].name), inverse: true },
        series: [{ type: 'bar', data: rp.map((r) => r.w), itemStyle: { color: C.yin, borderRadius: [0, 4, 4, 0] }, label: { show: true, position: 'right', formatter: (p) => (p.value * 100).toFixed(1) + '%' } }],
      });
      const g = WS.gem;
      const bar = (label, v, on) => `<div class="gem-row${on ? ' on' : ''}"><span>${label}</span><span class="gem-bar"><i style="width:${Math.min(100, Math.abs(v) * 200)}%;background:${v >= 0 ? C.yang : C.yin}"></i></span><b class="${cls(v)}">${pct(v)}</b></div>`;
      $('#gemBox').innerHTML = bar('美股 標普500', g.us, g.pick === '^GSPC') + bar('新興市場 ETF', g.intl, g.pick === 'EEM') + bar('3 個月國庫券', g.tbill, false) +
        `<p class="gem-pick">本月訊號：持有 <b>${A[g.pick].name}</b></p><p class="note">規則：先比美股與國際股誰的 12 個月報酬高（相對動能），再看贏家是否勝過國庫券（絕對動能）；勝過就持有它，否則轉進債券（此處以投資級公司債 ETF 代表）。</p>`;
    });

    // ---------------- 匯率歸因（variance analysis）
    let fxP = 'ytd';
    const fxPick = $('#fxPick');
    fxPick.innerHTML = WS.fx_attr.map((r, k) => `<option value="${k}">${r.name}（${A[r.index].name}）</option>`).join('');
    const fxChart = mk('#chartFx');
    function renderFx() {
      const r = WS.fx_attr[+fxPick.value][fxP];
      if (r) {
        const steps = [['當地股價', r.local], ['匯率', r.fx], ['交互', r.inter]];
        let acc = 0; const base = [], val = [];
        steps.forEach(([, v]) => { base.push(v >= 0 ? acc : acc + v); val.push({ value: Math.abs(v), itemStyle: { color: v >= 0 ? C.yang : C.yin } }); acc += v; });
        base.push(0); val.push({ value: r.usd, itemStyle: { color: C.ink } });
        fxChart.setOption({
          grid: { left: 50, right: 20, top: 20, bottom: 30 },
          tooltip: { trigger: 'axis', formatter: (ps) => { const k = ps[0].dataIndex; return k < 3 ? `${steps[k][0]}效果 ${pct(steps[k][1])}` : `美元總報酬 ${pct(r.usd)}`; } },
          xAxis: { type: 'category', data: ['當地股價效果', '匯率效果', '交互效果', '美元總報酬'] },
          yAxis: { type: 'value', axisLabel: { formatter: (v) => (v * 100).toFixed(0) + '%' }, splitLine: { lineStyle: { color: C.line } } },
          series: [{ type: 'bar', stack: 'w', data: base, itemStyle: { color: 'transparent' }, silent: true },
            { type: 'bar', stack: 'w', data: val, barWidth: '46%', label: { show: true, position: 'top', formatter: (p) => pct(p.dataIndex < 3 ? steps[p.dataIndex][1] : r.usd) } }],
        }, true);
      }
      $('#fxTable').innerHTML = '<thead><tr><th>市場</th><th>當地股價</th><th>匯率</th><th>交互</th><th>美元報酬</th></tr></thead><tbody>' +
        WS.fx_attr.map((x) => { const v = x[fxP]; return v ? `<tr><td>${x.name}</td><td class="num ${cls(v.local)}">${pct(v.local)}</td><td class="num ${cls(v.fx)}">${pct(v.fx)}${v.material ? ' ⚑' : ''}</td><td class="num">${pct(v.inter)}</td><td class="num ${cls(v.usd)}"><b>${pct(v.usd)}</b></td></tr>` : ''; }).join('') + '</tbody>';
      $('#fxNotes').innerHTML = WS.fx_attr.filter((x) => x[fxP] && x[fxP].material).map((x) => {
        const v = x[fxP];
        return `<li><b>${x.name}</b>：當地股價 ${pct(v.local)}，${v.fx < 0 ? '但當地貨幣對美元貶值' : '加上當地貨幣對美元升值'} ${(Math.abs(v.fx) * 100).toFixed(1)}%，${v.fx < 0 ? '吃掉' : '額外貢獻'}約 ${Math.abs(v.fx * 100).toFixed(1)} 個百分點，美元投資人實得 ${pct(v.usd)}。</li>`;
      }).join('') || '<li>沒有市場的匯率效果超過 ±3% 的重大門檻。</li>';
    }
    safe('fx', renderFx);
    fxPick.addEventListener('change', renderFx);
    $('#fxSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; fxP = b.dataset.p; $('#fxSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); renderFx(); });

    // ---------------- 觀察日誌
    safe('journal', () => fetch('data/journal.json', { cache: 'no-cache' }).then((r) => r.json()).then((log) => {
      const ST = { wait: '○', soft: '●綠', hard: '●紅' };
      $('#journalTable').innerHTML = '<thead><tr><th>資料日</th><th style="text-align:left">東方：總卦</th><th>四時</th><th>陽氣</th><th style="text-align:left">西方：Regime</th><th>平均 RSI</th><th>雙動能</th><th>轉折訊號</th><th style="text-align:left">最盛／最衰</th></tr></thead><tbody>' +
        [...log].reverse().map((e) => {
          const g = IChing.info(e.hex);
          return `<tr><td class="num">${e.date}</td><td style="text-align:left"><span class="tgua">${IChing.svg(e.hex, 14)}${g.full}</span></td><td>${SEASON[e.season].word}・${SEASON[e.season].de}</td><td class="num">${Math.round(e.yang)}%</td>` +
            `<td style="text-align:left">${e.regime}</td><td class="num">${Math.round(e.avg_rsi)}</td><td>${A[e.gem] ? A[e.gem].name : e.gem}</td><td>${e.signals.map((s) => ST[s]).join(' ')}</td>` +
            `<td style="text-align:left;font-size:12px">${e.hot.map((h) => A[h[1]] ? A[h[1]].name : h[1]).join('、')}／${e.cold.map((h) => A[h[1]] ? A[h[1]].name : h[1]).join('、')}</td></tr>`;
        }).join('') + '</tbody>';
    }));
  };
})();
