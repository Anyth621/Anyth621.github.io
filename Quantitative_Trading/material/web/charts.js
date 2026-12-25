// Pure Canvas HiDPI renderer for:
// 1) Hover K-line main chart (Candles + MA5/10/20 + Entry/Stop levels) + 4 Sub-charts (VOL, MACD, KDJ, RSI)
// 2) 1-Month Backtest Equity Curve

window.XXCharts = (() => {
  function setupHiDPI(canvas, cssW, cssH) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function drawLine(ctx, pts, color, width = 1.2) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      if (p == null) { started = false; continue; }
      if (!started) { ctx.moveTo(p[0], p[1]); started = true; }
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
  }

  function renderHoverKline(canvas, klines, stock, opts = {}) {
    const compact = Boolean(opts.compact);
    const W = opts.width || (compact ? 320 : 620);
    const H = opts.height || (compact ? 430 : 470);
    const ctx = setupHiDPI(canvas, W, H);
    if (opts.transparent) {
      ctx.clearRect(0, 0, W, H);
    } else {
      ctx.fillStyle = '#0e1017';
      ctx.fillRect(0, 0, W, H);
    }
    if (!klines || !klines.length) return;

    const data = klines.slice(-(opts.bars || (compact ? 22 : 45)));
    const padL = compact ? 6 : 8;
    const padR = compact ? 44 : 52;
    const plotW = W - padL - padR;
    const step = plotW / data.length;
    const barW = Math.max(compact ? 4 : 3, Math.min(compact ? 11 : 9, step * 0.68));
    const xOf = (i) => padL + i * step + step / 2;

    // Panel vertical layout (scales cleanly to fill the full canvas height)
    const panels = compact
      ? {
          main: { top: 6, h: Math.round(H * 0.39) },
          vol:  { top: Math.round(H * 0.415), h: Math.round(H * 0.115) },
          macd: { top: Math.round(H * 0.55), h: Math.round(H * 0.13) },
          kdj:  { top: Math.round(H * 0.70), h: Math.round(H * 0.13) },
          rsi:  { top: Math.round(H * 0.85), h: Math.round(H * 0.13) }
        }
      : {
          main: { top: 10, h: 175 },
          vol:  { top: 196, h: 52 },
          macd: { top: 260, h: 58 },
          kdj:  { top: 330, h: 58 },
          rsi:  { top: 400, h: 58 }
        };

    const labelFont = compact ? '12px Consolas, monospace' : '10px Consolas, monospace';
    const drawPanelFrame = (p, label) => {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.strokeRect(padL, p.top, plotW, p.h);
      ctx.fillStyle = '#aeb6c8';
      ctx.font = labelFont;
      ctx.fillText(label, padL + 4, p.top + (compact ? 13 : 11));
    };

    // --- 1. Main K-Line + MA5/10/20 (L1) OR EXPMA 5/10/20/60 (L2) ---
    const isL2 = stock?.logicId === 'L2';
    const mp = panels.main;
    drawPanelFrame(
      mp,
      isL2 ? '日K  EXPMA: MA1(黄) MA2(蓝) MA3(紫) MA4-60(绿)' : '日K  MA5(黄) MA10(蓝) MA20(紫)'
    );
    let minP = Infinity;
    let maxP = -Infinity;
    for (const k of data) {
      const refs = isL2 ? [k.expma1, k.expma2, k.expma3, k.expma4] : [k.ma5, k.ma10, k.ma20];
      minP = Math.min(minP, k.low, ...refs.filter((v) => v != null));
      maxP = Math.max(maxP, k.high, ...refs.filter((v) => v != null));
    }
    if (stock && stock.stopLoss != null && stock.resistance != null) {
      minP = Math.min(minP, stock.stopLoss);
      maxP = Math.max(maxP, stock.resistance);
    }
    const spanP = (maxP - minP) || 1;
    const yP = (v) => mp.top + 16 + ((maxP - v) / spanP) * (mp.h - 22);

    // Price grid labels
    ctx.fillStyle = '#6f778d';
    ctx.font = '10px Consolas, monospace';
    for (let g = 0; g <= 3; g++) {
      const val = minP + (spanP * g) / 3;
      const y = yP(val);
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
      ctx.fillText(val.toFixed(2), padL + plotW + 4, y + 3);
    }

    // Sweet spot & Stop-loss reference dashed lines (left-aligned, non-overlapping)
    if (stock && stock.sweetSpot != null && stock.stopLoss != null) {
      const drawRef = (val, color, tag, position) => {
        const y = yP(val);
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + plotW, y); ctx.stroke();
        ctx.restore();

        const text = `${tag} ${val.toFixed(2)}`;
        ctx.font = 'bold 10px Consolas, "Microsoft YaHei", monospace';
        const tw = ctx.measureText(text).width;
        const tx = padL + 6;
        const ty = position === 'above' ? Math.max(mp.top + 22, y - 3) : Math.min(mp.top + mp.h - 4, y + 11);
        ctx.fillStyle = 'rgba(14, 16, 23, 0.82)';
        ctx.fillRect(tx - 2, ty - 10, tw + 4, 12);
        ctx.fillStyle = color;
        ctx.fillText(text, tx, ty);
      };
      drawRef(stock.sweetSpot, '#38bdf8', '甜点', 'above');
      drawRef(stock.stopLoss, '#f87171', '止损', 'below');
    }

    // Candles
    data.forEach((k, i) => {
      const x = xOf(i);
      const isUp = k.close >= k.open;
      const color = isUp ? '#ef4444' : '#22c55e';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, yP(k.high));
      ctx.lineTo(x, yP(k.low));
      ctx.stroke();
      const topY = yP(Math.max(k.open, k.close));
      const botY = yP(Math.min(k.open, k.close));
      ctx.fillRect(x - barW / 2, topY, barW, Math.max(1.5, botY - topY));
    });

    if (isL2) {
      drawLine(ctx, data.map((k, i) => (k.expma1 ? [xOf(i), yP(k.expma1)] : null)), '#facc15', 1.2);
      drawLine(ctx, data.map((k, i) => (k.expma2 ? [xOf(i), yP(k.expma2)] : null)), '#38bdf8', 1.2);
      drawLine(ctx, data.map((k, i) => (k.expma3 ? [xOf(i), yP(k.expma3)] : null)), '#c084fc', 1.2);
      drawLine(ctx, data.map((k, i) => (k.expma4 ? [xOf(i), yP(k.expma4)] : null)), '#22c55e', 1.4);
    } else {
      drawLine(ctx, data.map((k, i) => (k.ma5 ? [xOf(i), yP(k.ma5)] : null)), '#facc15', 1.2);
      drawLine(ctx, data.map((k, i) => (k.ma10 ? [xOf(i), yP(k.ma10)] : null)), '#38bdf8', 1.2);
      drawLine(ctx, data.map((k, i) => (k.ma20 ? [xOf(i), yP(k.ma20)] : null)), '#c084fc', 1.2);
    }

    // --- 2. Sub-chart 1: Volume ---
    const vp = panels.vol;
    drawPanelFrame(vp, '成交量 VOL');
    const maxV = Math.max(...data.map((k) => k.volume)) || 1;
    data.forEach((k, i) => {
      const h = ((k.volume / maxV) * (vp.h - 16));
      ctx.fillStyle = k.close >= k.open ? 'rgba(239,68,68,0.8)' : 'rgba(34,197,94,0.8)';
      ctx.fillRect(xOf(i) - barW / 2, vp.top + vp.h - h - 1, barW, Math.max(1, h));
    });

    // --- 3. Sub-chart 2: MACD ---
    const mcp = panels.macd;
    drawPanelFrame(mcp, 'MACD(12,26,9)  DIF(黄) DEA(紫)');
    const maxM = Math.max(...data.map((k) => Math.max(Math.abs(k.dif), Math.abs(k.dea), Math.abs(k.macd)))) || 1;
    const yM = (v) => mcp.top + mcp.h / 2 + 5 - (v / maxM) * (mcp.h / 2 - 10);
    const zeroM = yM(0);
    data.forEach((k, i) => {
      const y = yM(k.macd);
      ctx.fillStyle = k.macd >= 0 ? 'rgba(239,68,68,0.75)' : 'rgba(34,197,94,0.75)';
      ctx.fillRect(xOf(i) - barW / 3, Math.min(y, zeroM), Math.max(2, (barW * 2) / 3), Math.max(1, Math.abs(y - zeroM)));
    });
    drawLine(ctx, data.map((k, i) => [xOf(i), yM(k.dif)]), '#facc15', 1.1);
    drawLine(ctx, data.map((k, i) => [xOf(i), yM(k.dea)]), '#c084fc', 1.1);

    // --- 4. Sub-chart 3: KDJ ---
    const kp = panels.kdj;
    drawPanelFrame(kp, 'KDJ(9,3,3)  K(白) D(黄) J(紫)');
    const yK = (v) => kp.top + 14 + ((110 - Math.max(-10, Math.min(110, v))) / 120) * (kp.h - 18);
    drawLine(ctx, data.map((k, i) => [xOf(i), yK(k.k)]), '#e2e8f0', 1.1);
    drawLine(ctx, data.map((k, i) => [xOf(i), yK(k.d)]), '#facc15', 1.1);
    drawLine(ctx, data.map((k, i) => [xOf(i), yK(k.j)]), '#c084fc', 1.1);

    // --- 5. Sub-chart 4: RSI ---
    const rp = panels.rsi;
    drawPanelFrame(rp, 'RSI(6,12,24)  R6(青) R12(黄) R24(紫)');
    const yR = (v) => rp.top + 14 + ((100 - Math.max(0, Math.min(100, v))) / 100) * (rp.h - 18);
    drawLine(ctx, data.map((k, i) => [xOf(i), yR(k.rsi6)]), '#38bdf8', 1.1);
    drawLine(ctx, data.map((k, i) => [xOf(i), yR(k.rsi12)]), '#facc15', 1.1);
    drawLine(ctx, data.map((k, i) => [xOf(i), yR(k.rsi24)]), '#c084fc', 1.1);
  }

  function renderEquityCurve(canvas, calendar, hoverIdx = -1) {
    const W = 720;
    const H = 260;
    const ctx = setupHiDPI(canvas, W, H);
    ctx.fillStyle = '#0e1017';
    ctx.fillRect(0, 0, W, H);
    if (!calendar || !calendar.length) return;

    let eq = 100;
    const series = [{ fullDate: '起算点', date: '起点', val: 100, dayPct: 0, cumPct: 0, holdings: [] }];
    for (const d of calendar) {
      eq *= 1 + d.pct / 100;
      series.push({
        fullDate: d.date,
        date: d.date.slice(5),
        val: Number(eq.toFixed(2)),
        dayPct: Number(d.pct),
        cumPct: Number((eq - 100).toFixed(2)),
        holdings: d.holdings || [],
      });
    }
    const vals = series.map((s) => s.val);
    const minV = Math.min(...vals, 98);
    const maxV = Math.max(...vals, 102);
    const span = (maxV - minV) || 1;
    const pad = { l: 48, r: 18, t: 18, b: 28 };
    const xOf = (i) => pad.l + (i / Math.max(1, series.length - 1)) * (W - pad.l - pad.r);
    const yOf = (v) => pad.t + ((maxV - v) / span) * (H - pad.t - pad.b);

    // Baseline 100
    const y100 = yOf(100);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(pad.l, y100); ctx.lineTo(W - pad.r, y100); ctx.stroke();
    ctx.setLineDash([]);

    // Fill area
    const grad = ctx.createLinearGradient(0, pad.t, 0, H - pad.b);
    grad.addColorStop(0, 'rgba(163, 53, 238, 0.35)');
    grad.addColorStop(1, 'rgba(163, 53, 238, 0.02)');
    ctx.beginPath();
    series.forEach((s, i) => {
      const x = xOf(i); const y = yOf(s.val);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(series.length - 1), H - pad.b);
    ctx.lineTo(xOf(0), H - pad.b);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    drawLine(ctx, series.map((s, i) => [xOf(i), yOf(s.val)]), '#e5cc80', 2);

    ctx.fillStyle = '#8b93a7';
    ctx.font = '10px Consolas, monospace';
    ctx.fillText(`${maxV.toFixed(1)}`, 6, pad.t + 6);
    if (Math.abs(y100 - (pad.t + 6)) > 14 && Math.abs(y100 - (H - pad.b)) > 14) {
      ctx.fillText(`100.0`, 6, y100 + 3);
    }
    ctx.fillText(`${minV.toFixed(1)}`, 6, H - pad.b);
    ctx.fillText(series[1]?.date || '', pad.l, H - 10);
    ctx.fillText(series[series.length - 1]?.date || '', W - pad.r - 34, H - 10);

    // Interactive hover crosshair & glowing dot
    if (hoverIdx >= 0 && hoverIdx < series.length) {
      const hx = xOf(hoverIdx);
      const hy = yOf(series[hoverIdx].val);
      ctx.strokeStyle = 'rgba(229, 204, 128, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, H - pad.b); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(229, 204, 128, 0.28)';
      ctx.beginPath(); ctx.arc(hx, hy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe89e';
      ctx.beginPath(); ctx.arc(hx, hy, 3.8, 0, Math.PI * 2); ctx.fill();
    }

    // Bind hover tooltip once per canvas
    canvas._eqSeries = series;
    canvas._eqPad = pad;
    canvas._eqW = W;
    canvas._eqCalendar = calendar;
    if (!canvas._eqBound) {
      canvas._eqBound = true;
      const tip = document.getElementById('equityTooltip');
      canvas.style.cursor = 'crosshair';
      canvas.addEventListener('mousemove', (e) => {
        const sArr = canvas._eqSeries;
        if (!sArr || sArr.length < 2) return;
        const rect = canvas.getBoundingClientRect();
        const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas._eqW;
        const p = canvas._eqPad;
        const frac = Math.max(0, Math.min(1, (mx - p.l) / Math.max(1, canvas._eqW - p.l - p.r)));
        const idx = Math.round(frac * (sArr.length - 1));
        const pt = sArr[idx];
        renderEquityCurve(canvas, canvas._eqCalendar, idx);
        if (tip && pt) {
          const fmt = (v) => `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`;
          const holdHtml = pt.holdings?.length
            ? `<div class="eq-tip-holds">${pt.holdings.map((h) => `<span class="${h.pnlPct >= 0 ? 'up' : 'down'}">${h.name} ${fmt(h.pnlPct)}</span>`).join('')}</div>`
            : `<div class="eq-tip-holds muted">${idx === 0 ? '初始净值 100.00' : '当日空仓防守'}</div>`;
          tip.innerHTML = `<div class="eq-tip-date">${pt.fullDate}</div>
            <div>净值 <strong style="color:var(--gold)">${pt.val.toFixed(2)}</strong></div>
            <div>当日 <strong class="${pt.dayPct >= 0 ? 'up' : 'down'}">${fmt(pt.dayPct)}</strong> ｜ 累计 <strong class="${pt.cumPct >= 0 ? 'up' : 'down'}">${fmt(pt.cumPct)}</strong></div>
            ${holdHtml}`;
          tip.classList.remove('hidden');
          const tx = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 14));
          const ty = Math.max(8, e.clientY - rect.top - 78);
          tip.style.left = `${tx}px`;
          tip.style.top = `${ty}px`;
        }
      });
      canvas.addEventListener('mouseleave', () => {
        if (tip) tip.classList.add('hidden');
        renderEquityCurve(canvas, canvas._eqCalendar, -1);
      });
    }
  }

  return { renderHoverKline, renderEquityCurve };
})();
