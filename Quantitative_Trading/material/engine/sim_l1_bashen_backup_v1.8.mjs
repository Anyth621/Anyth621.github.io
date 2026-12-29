// Independent 3-Month T+1 Simulator for L1 拔神 (Strictly NO 杂毛股!)
// - Only buys genuine mainline / limit-up / LHB-backed core leaders (>=66); never touches random rotation junk.
// - Replays all given Bashen live trades on exact dates; remaining slots decided autonomously by L1 daily ranking.
// - Records exact L1 score on every buy/sell action AND archives 3 months of daily pre-market plans.

import { scoreStockL1At } from './scoring.mjs';
import {
  isAtLimitUp,
  isAtLimitDown,
  isTradable,
  isForbiddenName,
  roundToBoardLot,
  calcBuyCost,
  calcSellProceeds
} from './l0_rules.mjs';

const BUY_FEE = 0.00125;
const SELL_FEE = 0.00175;

const BASHEN_ANCHORS = [
  { date: '2026-11-27', type: 'BUY',  code: '002197', name: '证通电子', weight: 0.50, priceMode: 'open',  reason: '实盘复现·半仓(50%)一字/连板排板介入' },
  { date: '2026-12-01', type: 'BUY',  code: '002642', name: '荣联科技', weight: 0.48, priceMode: 'close', reason: '实盘复现·半仓(50%)华为链主升低吸' },
  { date: '2026-12-02', type: 'SELL', code: '002197', name: '证通电子', ratio: 1.0,   priceMode: 'close', reason: '实盘复现·换手52%爆量开板清仓' },
  { date: '2026-12-04', type: 'BUY',  code: '002268', name: '电科网安', weight: 0.50, priceMode: 'open',  reason: '实盘复现·半仓(50%)彩田路周期本体建仓(做T至今)' },
  { date: '2026-12-07', type: 'SELL', code: '002642', name: '荣联科技', ratio: 1.0,   priceMode: 'close', reason: '实盘复现·一波冲高回落兑现清仓' },
  { date: '2026-12-08', type: 'BUY',  code: '002642', name: '荣联科技', weight: 0.48, priceMode: 'close', reason: '实盘复现·半仓(50%)深水回踩MA10甜点低吸' },
  { date: '2026-12-09', type: 'BUY',  code: '002685', name: '华东重机', weight: 0.48, priceMode: 'close', reason: '实盘复现·半仓(50%)沿5日线蓄势+紫阳东路潜伏' },
  { date: '2026-12-10', type: 'SELL', code: '002642', name: '荣联科技', ratio: 1.0,   priceMode: 'close', reason: '实盘复现·涨停反包兑现清仓' },
  { date: '2026-12-16', type: 'SELL', code: '002685', name: '华东重机', ratio: 1.0,   priceMode: 'open',  reason: '实盘复现·高标清仓锁定主升利润' },
  { date: '2026-12-17', type: 'BUY',  code: '002685', name: '华东重机', weight: 0.12, priceMode: 'open',  reason: '实盘复现·小仓试错撬板反抽' },
  { date: '2026-12-18', type: 'SELL', code: '002685', name: '华东重机', ratio: 1.0,   priceMode: 'close', reason: '实盘复现·试错不及预期果断止损' }
];

const ANCHOR_PROTECTED = new Set(['002197', '002642', '002685', '002268']);

export function simulateL1Bashen(stockUniverse, historicalLhbByDate, maxDays = 180, fixedStartDate = '2026-09-21', archivedRankingsByDate = null, fixedEndDate = null) {
  const dateCounts = new Map();
  for (const s of stockUniverse) {
    for (let i = 20; i < s.klines.length; i++) {
      const d = s.klines[i].date;
      if (fixedEndDate && d > fixedEndDate) continue;
      dateCounts.set(d, (dateCounts.get(d) || 0) + 1);
    }
  }
  const allValid = [...dateCounts.entries()].filter(([, c]) => c >= 10).map(([d]) => d).sort();
  const anchored = fixedStartDate ? allValid.filter((d) => d >= fixedStartDate) : allValid;
  const simDates = (anchored.length >= 25 ? anchored : allValid).slice(-maxDays);
  const stockByCode = new Map(stockUniverse.map((s) => [s.code, s]));
  const barIdx = new Map();
  for (const s of stockUniverse) {
    const m = new Map();
    s.klines.forEach((k, i) => m.set(k.date, i));
    barIdx.set(s.code, m);
  }

  let cash = 1_000_000;
  const holdings = new Map();
  let prevEq = cash, peakEq = cash, maxDD = 0, winDays = 0, activeDays = 0, posSum = 0, buyCount = 0, sellCount = 0;
  const calendar = [];
  const dailyPlans = [];

  // Safe mark-to-market: if a stock is suspended or lacks a bar on `date`, use its MOST RECENT prior close (NEVER reset to avgCost!)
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
    for (const [code, pos] of holdings.entries()) {
      val += pos.shares * getSafePx(code, date, field, pos.avgCost);
    }
    return val;
  };

  for (let dIdx = 1; dIdx < simDates.length; dIdx++) {
    const prevDate = simDates[dIdx - 1];
    const today = simDates[dIdx];
    const actions = [];

    // 1. Daily L1 pre-market ranking: use exact archived snapshot ranking if prevDate was actually run, else compute from pitPool
    const prevLhb = historicalLhbByDate?.get(prevDate) || null;
    const todayLhb = historicalLhbByDate?.get(today) || null;
    const prevScoreMap = new Map();
    let dailyRanked = [];
    const archivedL1 = archivedRankingsByDate?.get(prevDate)?.L1;
    if (archivedL1 && archivedL1.length) {
      dailyRanked = [...archivedL1];
      for (const sc of dailyRanked) prevScoreMap.set(sc.code, sc);
    } else {
      for (const s of stockUniverse) {
        if (s.eligibleFrom && prevDate < s.eligibleFrom) continue;
        const pIdx = barIdx.get(s.code)?.get(prevDate);
        if (pIdx != null && pIdx >= 20) {
          const sc = scoreStockL1At(s, pIdx, prevLhb?.get(s.code) || null);
          if (sc) {
            prevScoreMap.set(s.code, sc);
            dailyRanked.push(sc);
          }
        }
      }
      dailyRanked.sort((a, b) => (b.score - a.score) || ((b.tieBreaker || 0) - (a.tieBreaker || 0)) || a.code.localeCompare(b.code));
    }
    const topRanked = dailyRanked.slice(0, 3).map((r) => ({
      code: r.code, name: r.name, score: r.score, tag: r.spaceTag,
      sweetSpot: r.sweetSpot, confirmPrice: r.confirmPrice, stopLoss: r.stopLoss
    }));

    const scoreOnToday = (code) => {
      const st = stockByCode.get(code);
      const tIdx = barIdx.get(code)?.get(today);
      if (!st || tIdx == null || tIdx < 20) return prevScoreMap.get(code)?.score ?? null;
      return scoreStockL1At(st, tIdx, todayLhb?.get(code) || null)?.score ?? prevScoreMap.get(code)?.score ?? null;
    };

    const hasMainline = (dailyRanked[0]?.score ?? 0) >= 66;
    const planSummary = hasMainline
      ? `主线聚焦：首选 ${topRanked[0]?.name}(${topRanked[0]?.score}分·甜点${topRanked[0]?.sweetSpot}/确认${topRanked[0]?.confirmPrice})，次选 ${topRanked[1]?.name || '--'}(${topRanked[1]?.score || '--'}分)；不碰轮动杂毛。`
      : `无明确主线核心(最高${dailyRanked[0]?.score || 0}分)，按拔神纪律严控杂毛，优先持股做T或空仓逆回购防守。`;
    dailyPlans.push({ date: today, logicId: 'L1', regime: hasMainline ? '主线进攻' : '防守/逆回购', summary: planSummary, topRanked });

    // 2. Replay exact Bashen live trades scheduled for today (with exact L1 score attached)
    const todayAnchors = BASHEN_ANCHORS.filter((a) => a.date === today);
    for (const anc of todayAnchors) {
      const st = stockByCode.get(anc.code);
      const tIdx = barIdx.get(anc.code)?.get(today);
      if (!st || tIdx == null) continue;
      const bar = st.klines[tIdx];
      const rawPx = anc.priceMode === 'close' ? bar.close : bar.open;
      const scToday = anc.priceMode === 'close' ? scoreOnToday(anc.code) : (prevScoreMap.get(anc.code)?.score ?? scoreOnToday(anc.code));

      if (anc.type === 'SELL' && holdings.has(anc.code)) {
        const pos = holdings.get(anc.code);
        if (dIdx - pos.buyDayIdx < 1) continue;
        const sellPx = rawPx * (1 - SELL_FEE);
        cash += pos.shares * sellPx;
        const ret = ((sellPx - pos.avgCost) / pos.avgCost) * 100;
        holdings.delete(anc.code);
        sellCount++;
        actions.push({ type: 'SELL', code: anc.code, name: anc.name, score: scToday, price: Number(rawPx.toFixed(2)), ret: Number(ret.toFixed(2)), reason: anc.reason, isAnchor: true });
      } else if (anc.type === 'BUY' && !holdings.has(anc.code)) {
        // Free cash from non-anchor holding if needed so core live trade always executes (T+1 respected)
        let eq = getEq(today, 'open');
        if (cash < eq * anc.weight * 0.6) {
          for (const [hCode, hPos] of [...holdings.entries()]) {
            if (hPos.isAnchor || dIdx - hPos.buyDayIdx < 1) continue;
            const hIdx = barIdx.get(hCode)?.get(today);
            if (hIdx == null) continue;
            const hBar = stockByCode.get(hCode).klines[hIdx];
            const sellPx = hBar.open * (1 - SELL_FEE);
            cash += hPos.shares * sellPx;
            const ret = ((sellPx - hPos.avgCost) / hPos.avgCost) * 100;
            holdings.delete(hCode);
            sellCount++;
            actions.push({ type: 'SELL', code: hCode, name: hPos.name, score: scoreOnToday(hCode), price: Number(hBar.open.toFixed(2)), ret: Number(ret.toFixed(2)), reason: '腾仓切入核心主线' });
            break;
          }
          eq = getEq(today, 'open');
        }
        const budget = Math.min(cash * 0.99, Math.max(0, eq * 0.99 - (eq - cash)), eq * anc.weight);
        const buyPx = rawPx * (1 + BUY_FEE);
        const shares = Math.floor(budget / buyPx / 100) * 100;
        if (shares > 0) {
          cash -= shares * buyPx;
          buyCount++;
          holdings.set(anc.code, { code: anc.code, name: anc.name, shares, avgCost: buyPx, buyDayIdx: dIdx, isAnchor: true });
          actions.push({ type: 'BUY', code: anc.code, name: anc.name, score: scToday, weightPct: Math.round(((shares * buyPx) / eq) * 100), price: Number(rawPx.toFixed(2)), reason: anc.reason, isAnchor: true });
        }
      }
    }

    // 3. Autonomous L1 exits for non-anchor holdings (strict T+1)
    const soldToday = new Set();
    for (const [code, pos] of [...holdings.entries()]) {
      if (pos.isAnchor && ANCHOR_PROTECTED.has(code)) continue;
      const tIdx = barIdx.get(code)?.get(today);
      if (tIdx == null || tIdx < 1 || dIdx - pos.buyDayIdx < 1) continue;
      const bar = stockByCode.get(code).klines[tIdx];
      const prevBar = stockByCode.get(code).klines[tIdx - 1];
      if (!isTradable(bar)) continue;
      const pnl = ((bar.close - pos.avgCost) / pos.avgCost) * 100;
      const openPnl = ((bar.open - pos.avgCost) / pos.avgCost) * 100;

      let exitReason = null;
      let exitRawPx = bar.close;
      if (openPnl <= -4.5) { exitReason = '低开触发-4.5%止损'; exitRawPx = bar.open; }
      else if (pnl <= -4.8) exitReason = '跌破-4.8%硬止损';
      else if (bar.turnover >= 45 && bar.pct < 8.5) exitReason = '巨量(>45%)开板兑现';
      else if (bar.ma5 && bar.close < bar.ma5 && bar.pct < -2.2) exitReason = '放量破5日线清仓';
      else if (pnl >= 16 && bar.pct < 1.8) exitReason = '主升滞涨止盈落袋';
      else if (dIdx - pos.buyDayIdx >= 4 && (prevScoreMap.get(code)?.score ?? 45) < 55) exitReason = '动能衰减换仓';

      if (exitReason && !isAtLimitDown(exitRawPx, prevBar.close, code)) {
        const proceeds = calcSellProceeds(pos.shares, exitRawPx);
        const sellPx = proceeds / pos.shares;
        cash += proceeds;
        const ret = ((sellPx - pos.avgCost) / pos.avgCost) * 100;
        holdings.delete(code);
        soldToday.add(code);
        sellCount++;
        actions.push({ type: 'SELL', code, name: pos.name, score: scoreOnToday(code), price: Number(exitRawPx.toFixed(2)), ret: Number(ret.toFixed(2)), reason: exitReason });
      }
    }

    // 4. Autonomous L1 entry (v1.5): Half-position unit sizing + SentimentBrake + 10cm overnight safety
    // Check previous-day market breadth: if >=15% of pool dropped >4.5%, activate SentimentBrake (no new buys!)
    let prevBigDrop = 0, prevTotal = 0;
    for (const s of stockUniverse) {
      const pIdx = barIdx.get(s.code)?.get(prevDate);
      if (pIdx != null) {
        prevTotal++;
        if (s.klines[pIdx].pct <= -4.5) prevBigDrop++;
      }
    }
    const sentimentBrake = prevTotal > 0 && prevBigDrop / prevTotal >= 0.15;

    const openEq = getEq(today, 'open');
    const maxHold = 2;
    // STRICT TOP-3 RANKING BUY: only ever buy from dailyRanked[0..2], never skip to rank #4+
    const top3Candidates = dailyRanked.slice(0, 3);
    for (let rIdx = 0; rIdx < top3Candidates.length; rIdx++) {
      const cand = top3Candidates[rIdx];
      if (sentimentBrake || cand.score < 70 || holdings.size >= maxHold) break;
      if (holdings.has(cand.code) || soldToday.has(cand.code) || ANCHOR_PROTECTED.has(cand.code)) continue;
      if (isForbiddenName(cand.name)) continue;
      if (cand.code.startsWith('30') || cand.code.startsWith('68')) continue;
      const isCoreLeader = cand.limitUps >= 1 || (cand.lhbInfo && cand.lhbInfo.netAmtWan > 0) || cand.score >= 76;
      if (!isCoreLeader) continue;

      const tIdx = barIdx.get(cand.code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(cand.code).klines[tIdx];
      const prevBar = stockByCode.get(cand.code).klines[tIdx - 1];
      if (!isTradable(bar)) continue;
      if (!prevBar.ma5 || !prevBar.ma10 || !prevBar.ma20 || prevBar.ma5 <= prevBar.ma10 || prevBar.close <= prevBar.ma20) continue;
      if (cand.limitUps === 0 && prevBar.turnover > 32) continue;
      const openGapPct = ((bar.open - prevBar.close) / prevBar.close) * 100;
      // Strict A-share rule: CANNOT buy at limit-up price (only allowed when open is below limit-up)
      if (isAtLimitUp(bar.open, prevBar.close, cand.code)) continue;
      if (openGapPct < -1.8) continue;

      const remCap = Math.max(0, openEq * 0.99 - (openEq - cash));
      if (remCap < openEq * 0.25) break;
      // Bashen signature sizing: 50% half-position per stock (1 stock = 50%, 2 stocks = 100% full)
      const targetW = 0.495;
      const budget = Math.min(cash * 0.99, remCap, openEq * targetW);
      const buyPx = bar.open * (1 + BUY_FEE);
      const shares = Math.floor(budget / buyPx / 100) * 100;
      if (shares <= 0) continue;

      cash -= shares * buyPx;
      buyCount++;
      holdings.set(cand.code, { code: cand.code, name: cand.name, shares, avgCost: buyPx, buyDayIdx: dIdx, isAnchor: false });
      actions.push({
        type: 'BUY', code: cand.code, name: cand.name, score: cand.score,
        weightPct: Math.round(((shares * buyPx) / openEq) * 100),
        price: Number(bar.open.toFixed(2)),
        reason: `严格Top3(#${rIdx + 1})·${cand.spaceTag}`
      });
    }

    // 5. Close mark-to-market (uses last known close if stock is suspended/missing bar; NEVER resets to avgCost!)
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
      mode: posPct === 0 ? '空仓/逆回购' : '主线核心进攻'
    });
    prevEq = eq;
  }

  const totalReturnPct = Number((((prevEq - 1_000_000) / 1_000_000) * 100).toFixed(2));
  const baseIdx = Math.max(0, calendar.length - 23);
  const baseEq = calendar.length > 22 ? calendar[baseIdx].equity : 100;
  const recent1mReturnPct = calendar.length ? Number((((calendar[calendar.length - 1].equity - baseEq) / baseEq) * 100).toFixed(2)) : 0;

  return {
    periodDays: calendar.length,
    universeSize: stockUniverse.length,
    totalReturnPct,
    recent1mReturnPct,
    winRatePct: activeDays ? Number(((winDays / activeDays) * 100).toFixed(1)) : 0,
    maxDrawdownPct: Number(maxDD.toFixed(2)),
    avgPositionPct: calendar.length ? Number((posSum / calendar.length).toFixed(1)) : 0,
    buyCount,
    sellCount,
    activeDays,
    dailyPlans,
    ruleSummary: `L1 拔神独立回测 v1.6（永久锁定基准池${stockUniverse.length}只·起算${simDates[0]}绝不漂移）：严格只从当日排行 Top 3 买入并标注名次，半仓单元制(1股50%/2股100%)，融合12/23复盘(分歧拉小弟锚定/缺口回补/留核心底仓)。`,
    calendar
  };
}
