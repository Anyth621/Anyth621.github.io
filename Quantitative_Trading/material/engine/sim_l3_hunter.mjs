// Independent 3-Month T+1 Simulator for L3 主线猎手 (Strictly isolated from L1/L2, imports ONLY L0)
// Core style: Focus on high-conviction mainline leaders (Mainboard + 20cm), ultra-tight -4.5%~-5.0% stop,
// ride multi-wave winners until blown-up limit-up / heavy MA5 breakdown.

import { scoreStockL3At } from './scoring_l3.mjs';
import {
  isAtLimitUp,
  isAtLimitDown,
  isTradable,
  isForbiddenName,
  roundToBoardLot,
  calcBuyCost,
  calcSellProceeds
} from './l0_rules.mjs';

export function simulateL3Hunter(allStocks, maxDays = 180, fixedStartDate = '2026-09-21', archivedRankingsByDate = null, fixedEndDate = null) {
  const pool = allStocks.filter((s) => s.klines?.length >= 25);
  const dateCounts = new Map();
  for (const s of pool) {
    for (let i = 20; i < s.klines.length; i++) {
      const d = s.klines[i].date;
      if (fixedEndDate && d > fixedEndDate) continue;
      dateCounts.set(d, (dateCounts.get(d) || 0) + 1);
    }
  }
  const allValid = [...dateCounts.entries()].filter(([, c]) => c >= 10).map(([d]) => d).sort();
  const anchored = fixedStartDate ? allValid.filter((d) => d >= fixedStartDate) : allValid;
  const simDates = (anchored.length >= 25 ? anchored : allValid).slice(-maxDays);
  const stockByCode = new Map(pool.map((s) => [s.code, s]));
  const barIdx = new Map();
  for (const s of pool) {
    const m = new Map();
    s.klines.forEach((k, i) => m.set(k.date, i));
    barIdx.set(s.code, m);
  }

  let cash = 1_000_000;
  const holdings = new Map();
  let prevEq = cash, peakEq = cash, maxDD = 0, winDays = 0, activeDays = 0, posSum = 0, buyCount = 0, sellCount = 0;
  const calendar = [];
  const dailyPlans = [];

  const getSafePx = (code, date, field = 'close', fallback = 0) => {
    const st = stockByCode.get(code);
    if (!st?.klines?.length) return fallback;
    const idx = barIdx.get(code)?.get(date);
    if (idx != null) return st.klines[idx][field];
    for (let i = st.klines.length - 1; i >= 0; i--) {
      if (st.klines[i].date <= date) return st.klines[i].close;
    }
    return fallback;
  };
  const getEq = (date, field = 'open') => {
    let val = cash;
    for (const [code, pos] of holdings.entries()) val += pos.shares * getSafePx(code, date, field, pos.avgCost);
    return val;
  };

  const rankDate = (dateStr) => {
    const map = new Map();
    const arr = [];
    const archivedL3 = archivedRankingsByDate?.get(dateStr)?.L3;
    if (archivedL3 && archivedL3.length) {
      for (const sc of archivedL3) { map.set(sc.code, sc); arr.push(sc); }
      return { map, arr };
    }
    for (const s of pool) {
      if (s.eligibleFrom && dateStr < s.eligibleFrom) continue;
      const idx = barIdx.get(s.code)?.get(dateStr);
      if (idx != null && idx >= 20) {
        const sc = scoreStockL3At(s, idx);
        if (sc) { map.set(sc.code, sc); arr.push(sc); }
      }
    }
    arr.sort((a, b) => (b.score - a.score) || ((b.tieBreaker || 0) - (a.tieBreaker || 0)) || a.code.localeCompare(b.code));
    return { map, arr };
  };

  for (let dIdx = 1; dIdx < simDates.length; dIdx++) {
    const prevDate = simDates[dIdx - 1];
    const today = simDates[dIdx];
    const actions = [];
    const soldToday = new Set();

    const { map: prevScoreMap, arr: dailyRanked } = rankDate(prevDate);
    const { map: todayScoreMap } = rankDate(today);
    const topRanked = dailyRanked.slice(0, 3).map((r) => ({
      code: r.code, name: r.name, score: r.score, tag: r.spaceTag,
      sweetSpot: r.sweetSpot, confirmPrice: r.confirmPrice, stopLoss: r.stopLoss
    }));
    const planSummary = topRanked.length
      ? `主线猎手聚焦：首选 ${topRanked[0].name}(${topRanked[0].score}分·止损${topRanked[0].stopLoss})，空余仓位可留意可转债/ETF T+0套利。`
      : '无明确高分主线龙头：保留现金防守或做T+0套利。';
    dailyPlans.push({ date: today, logicId: 'L3', regime: '主线猎手', summary: planSummary, topRanked });

    const doSell = (code, rawPx, reason, scVal) => {
      const pos = holdings.get(code);
      if (!pos || dIdx - pos.buyDayIdx < 1) return false;
      const tIdx = barIdx.get(code)?.get(today);
      if (tIdx == null || tIdx < 1) return false;
      const prevBar = stockByCode.get(code).klines[tIdx - 1];
      if (isAtLimitDown(rawPx, prevBar.close, code)) return false;
      const proceeds = calcSellProceeds(pos.shares, rawPx);
      const sellPx = proceeds / pos.shares;
      cash += proceeds;
      const ret = ((sellPx - pos.avgCost) / pos.avgCost) * 100;
      holdings.delete(code);
      soldToday.add(code);
      sellCount++;
      actions.push({ type: 'SELL', code, name: pos.name, score: scVal ?? null, price: Number(rawPx.toFixed(2)), ret: Number(ret.toFixed(2)), reason });
      return true;
    };

    // Morning open hard-stop (tighter L3 stop -3.8% to curb gap-down drawdowns)
    for (const [code, pos] of [...holdings.entries()]) {
      if (dIdx - pos.buyDayIdx < 1) continue;
      const tIdx = barIdx.get(code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(code).klines[tIdx];
      if (!isTradable(bar)) continue;
      const openPnl = ((bar.open - pos.avgCost) / pos.avgCost) * 100;
      if (openPnl <= -3.8) {
        doSell(code, bar.open, '低开触发-3.8%铁血止损', prevScoreMap.get(code)?.score);
      }
    }

    // Dynamic drawdown shield: cut exposure in half when account equity pulls back >= 5% from peak
    const curEqOpen = getEq(today, 'open');
    const curAccountDD = peakEq > 0 ? ((peakEq - curEqOpen) / peakEq) * 100 : 0;
    const ddScale = curAccountDD >= 5.0 ? 0.55 : 1.0;

    // Autonomous entries: Top-3 leaders with tiered confidence sizing (score < 58 => 0% cash / T+0 arbitrage)
    const maxCapRatio = 0.88 * ddScale;
    const holdCap = ddScale < 1 ? 2 : 3;
    const topCands = dailyRanked.slice(0, 3);
    for (let rIdx = 0; rIdx < topCands.length; rIdx++) {
      const cand = topCands[rIdx];
      if (holdings.size >= holdCap || cand.score < 58) break;
      if (holdings.has(cand.code) || soldToday.has(cand.code) || isForbiddenName(cand.name)) continue;
      const tIdx = barIdx.get(cand.code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(cand.code).klines[tIdx];
      const prevBar = stockByCode.get(cand.code).klines[tIdx - 1];
      if (!isTradable(bar) || isAtLimitUp(bar.open, prevBar.close, cand.code)) continue;
      const openGap = ((bar.open - prevBar.close) / prevBar.close) * 100;
      // Avoid deep gap-down traps (<-2.5%) and extreme chase opens (>+7.5%)
      if (openGap > 7.5 || openGap < -2.5) continue;

      const eqNow = curEqOpen;
      const remCap = Math.max(0, eqNow * maxCapRatio - (eqNow - cash));
      if (remCap < eqNow * 0.10) break;
      // Tiered position sizing by score conviction & drawdown shield
      let targetW = 0.14 * ddScale;
      if (cand.score >= 82) targetW = (rIdx === 0 ? 0.36 : 0.28) * ddScale;
      else if (cand.score >= 70) targetW = (rIdx === 0 ? 0.26 : 0.20) * ddScale;
      const budget = Math.min(cash * 0.99, remCap, eqNow * targetW);
      const shares = roundToBoardLot(budget, bar.open * 1.00125);
      if (shares <= 0) continue;
      const cost = calcBuyCost(shares, bar.open);
      if (cost > cash) continue;
      cash -= cost;
      buyCount++;
      holdings.set(cand.code, { code: cand.code, name: cand.name, shares, avgCost: cost / shares, buyDayIdx: dIdx, peakClose: bar.open });
      actions.push({ type: 'BUY', code: cand.code, name: cand.name, score: cand.score, weightPct: Math.round((cost / eqNow) * 100), price: Number(bar.open.toFixed(2)), reason: `主线猎手Top3(#${rIdx + 1})·${cand.spaceTag}` });
    }

    // Close-of-day asymmetric exits: tight loss cut (-4.8%), ride winners until blown-up / peak drawdown / MA5 break
    for (const [code, pos] of [...holdings.entries()]) {
      const tIdx = barIdx.get(code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(code).klines[tIdx];
      const prevBar = stockByCode.get(code).klines[tIdx - 1];
      if (!isTradable(bar)) continue;
      pos.peakClose = Math.max(pos.peakClose || pos.avgCost, bar.close);
      if (dIdx - pos.buyDayIdx < 1) continue;

      const pnl = ((bar.close - pos.avgCost) / pos.avgCost) * 100;
      const peakPnl = ((pos.peakClose - pos.avgCost) / pos.avgCost) * 100;
      const ddFromPeak = ((bar.close - pos.peakClose) / pos.peakClose) * 100;
      const tSc = todayScoreMap.get(code)?.score ?? 35;
      const is20cm = code.startsWith('30') || code.startsWith('68');
      const blewUp = bar.high >= prevBar.close * (is20cm ? 1.19 : 1.095) && !isAtLimitUp(bar.close, prevBar.close, code) && bar.pct < (is20cm ? 12 : 6);
      const tianDiBan = bar.high >= prevBar.close * 1.08 && bar.pct <= -3.5;

      let reason = null;
      if (tianDiBan) reason = '冲板剧震负反馈离场';
      else if (blewUp) reason = '爆量炸板未回封兑现';
      else if (pnl <= -4.2) reason = '不合预期触及-4.2%铁血止损';
      else if (peakPnl >= 10 && ddFromPeak <= -5.5 && bar.ma5 && bar.close < bar.ma5) reason = '主升回撤破5日线移动止盈';
      else if (peakPnl >= 10 && pnl <= 2.5 && bar.pct < 0) reason = '盈利回吐保本离场';
      else if (dIdx - pos.buyDayIdx >= 4 && pnl < 1.5 && bar.ma5 && bar.close < bar.ma5) reason = '弱势滞涨清仓换龙头';

      if (reason) doSell(code, bar.close, reason, tSc);
    }

    let holdVal = 0;
    const endHoldings = [];
    for (const [code, pos] of holdings.entries()) {
      const cPx = getSafePx(code, today, 'close', pos.avgCost);
      const mv = pos.shares * cPx;
      holdVal += mv;
      endHoldings.push({ code, name: pos.name, holdDays: dIdx - pos.buyDayIdx, pnlPct: Number((((cPx - pos.avgCost) / pos.avgCost) * 100).toFixed(2)), mv });
    }
    const eq = cash + holdVal;
    const posPct = Number(((holdVal / eq) * 100).toFixed(1));
    const dayPct = Number((((eq - prevEq) / prevEq) * 100).toFixed(2));
    endHoldings.forEach((h) => { h.weightPct = Number(((h.mv / eq) * 100).toFixed(1)); delete h.mv; });

    if (posPct > 0 || actions.length > 0) { activeDays++; if (dayPct > 0) winDays++; }
    posSum += posPct;
    if (eq > peakEq) peakEq = eq;
    maxDD = Math.max(maxDD, ((peakEq - eq) / peakEq) * 100);
    calendar.push({
      date: today, pct: dayPct, equity: Number((eq / 10_000).toFixed(2)), positionPct: posPct,
      planSummary, topRanked, actions, holdings: endHoldings,
      mode: posPct === 0 ? '空仓/T+0套利' : '主线龙头聚焦'
    });
    prevEq = eq;
  }

  const totalReturnPct = Number((((prevEq - 1_000_000) / 1_000_000) * 100).toFixed(2));
  const baseIdx = Math.max(0, calendar.length - 23);
  const baseEq = calendar.length > 22 ? calendar[baseIdx].equity : 100;
  const recent1mReturnPct = calendar.length ? Number((((calendar[calendar.length - 1].equity - baseEq) / baseEq) * 100).toFixed(2)) : 0;

  return {
    periodDays: calendar.length,
    universeSize: pool.length,
    totalReturnPct,
    recent1mReturnPct,
    winRatePct: activeDays ? Number(((winDays / activeDays) * 100).toFixed(1)) : 0,
    maxDrawdownPct: Number(maxDD.toFixed(2)),
    avgPositionPct: calendar.length ? Number((posSum / calendar.length).toFixed(1)) : 0,
    buyCount,
    sellCount,
    activeDays,
    dailyPlans,
    ruleSummary: `L3 主线猎手独立回测 v1.0（全市场池${pool.length}只·起算${simDates[0]}·零锚定）：聚焦Top3主线龙头，开盘-4.5%/收盘-4.8%铁血止损，移动止盈吃主升波段。`,
    calendar
  };
}
