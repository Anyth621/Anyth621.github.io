// Independent 3-Month T+1 Simulator for L2 小小 v1.0.00 定版 (Strict Mainboard 00/60 ONLY, 100% Pure Zero-Anchor)
// - ZERO hardcoded stock anchors or date replays; 100% autonomous execution strictly from daily L2 rankings & L0 rules.
// - Mode A/B revolve around mainline (technicals are bonus); when no mainline, switches to Mode C low-risk EXPMA safe swing.
// - Supports: weak-to-strong mainline rotation, Mode B tail-auction entry, trend-riding exits (no premature flat-day cap),
//   and expected-dip double-down. Records exact L2 score on every trade & archives 3 months of daily pre-market plans.

import { isMainBoard } from './indicators.mjs';
import { scoreStockL2At } from './scoring_l2.mjs';
import {
  isAtLimitUp,
  isAtLimitDown,
  isTradable,
  isForbiddenName,
  roundToBoardLot,
  calcBuyCost,
  calcSellProceeds
} from './l0_rules.mjs';

const MAINLINE_SPACE_TAGS = new Set([
  '一进二预演', '一进二主升', '冲板洗盘低吸', '吸筹反包', '准地天反包', '连板核心趋势'
]);

export function simulateL2Xiaoxiao(allStocks, maxDays = 180, fixedStartDate = '2026-09-21', archivedRankingsByDate = null, fixedEndDate = null) {
  const mainboardPool = allStocks.filter((s) => isMainBoard(s.code));
  const dateCounts = new Map();
  for (const s of mainboardPool) {
    for (let i = 20; i < s.klines.length; i++) {
      const d = s.klines[i].date;
      if (fixedEndDate && d > fixedEndDate) continue;
      dateCounts.set(d, (dateCounts.get(d) || 0) + 1);
    }
  }
  const allValid = [...dateCounts.entries()].filter(([, c]) => c >= 10).map(([d]) => d).sort();
  const anchored = fixedStartDate ? allValid.filter((d) => d >= fixedStartDate) : allValid;
  const simDates = (anchored.length >= 25 ? anchored : allValid).slice(-maxDays);
  const stockByCode = new Map(mainboardPool.map((s) => [s.code, s]));
  const barIdx = new Map();
  for (const s of mainboardPool) {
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

  const rankDate = (dateStr) => {
    const map = new Map();
    const arr = [];
    const archivedL2 = archivedRankingsByDate?.get(dateStr)?.L2;
    if (archivedL2 && archivedL2.length) {
      for (const sc of archivedL2) {
        map.set(sc.code, sc);
        arr.push(sc);
      }
      return { map, arr };
    }
    for (const s of mainboardPool) {
      if (s.eligibleFrom && dateStr < s.eligibleFrom) continue;
      const idx = barIdx.get(s.code)?.get(dateStr);
      if (idx != null && idx >= 20) {
        const sc = scoreStockL2At(s, idx);
        if (sc) {
          map.set(sc.code, sc);
          arr.push(sc);
        }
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

    // 1. Pre-market ranking (strictly <= prevDate) & Close ranking (strictly <= today, ONLY used at close)
    const { map: prevScoreMap, arr: dailyRanked } = rankDate(prevDate);
    const { map: todayScoreMap, arr: todayRanked } = rankDate(today);
    const topRanked = dailyRanked.slice(0, 3).map((r) => ({
      code: r.code, name: r.name, score: r.score, tag: r.spaceTag,
      sweetSpot: r.sweetSpot, confirmPrice: r.confirmPrice, stopLoss: r.stopLoss
    }));

    const isMainlineRegime = (dailyRanked[0]?.score ?? 0) >= 68;
    const planSummary = isMainlineRegime
      ? `主线模式A/B(技术面加分)：重点 ${topRanked[0]?.name}(${topRanked[0]?.score}分·甜点${topRanked[0]?.sweetSpot}/止损${topRanked[0]?.stopLoss})、${topRanked[1]?.name || '--'}(${topRanked[1]?.score || '--'}分)，聚焦1~3只留仓做T。`
      : `无主线切模式C安全波段：优选EXPMA(MA1/2/3顺上距MA4有空间) ${topRanked[0]?.name || '--'}(${topRanked[0]?.score || '--'}分)，做到站上MA4失败为止。`;
    dailyPlans.push({ date: today, logicId: 'L2', regime: isMainlineRegime ? '主线模式A/B' : '模式C安全波段', summary: planSummary, topRanked });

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

    const getPrevHoldingScore = (hCode) => {
      const cached = prevScoreMap.get(hCode)?.score;
      if (cached != null) return cached;
      const st = stockByCode.get(hCode);
      const pIdx = barIdx.get(hCode)?.get(prevDate);
      if (st && pIdx != null && pIdx >= 20) return scoreStockL2At(st, pIdx)?.score ?? 45;
      return 45;
    };
    const getTodayHoldingScore = (hCode) => {
      const cached = todayScoreMap.get(hCode)?.score;
      if (cached != null) return cached;
      const st = stockByCode.get(hCode);
      const tIdx = barIdx.get(hCode)?.get(today);
      if (st && tIdx != null && tIdx >= 20) return scoreStockL2At(st, tIdx)?.score ?? 45;
      return 45;
    };

    // 2A. Morning Open Exits (strictly T+1, ONLY uses prevDate & today.open)
    for (const [code, pos] of [...holdings.entries()]) {
      if (dIdx - pos.buyDayIdx < 1) continue;
      const tIdx = barIdx.get(code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(code).klines[tIdx];
      const prevBar = stockByCode.get(code).klines[tIdx - 1];
      if (!isTradable(bar)) continue;
      const openPnl = ((bar.open - pos.avgCost) / pos.avgCost) * 100;
      const openGap = ((bar.open - prevBar.close) / prevBar.close) * 100;
      if (openPnl <= -4.0) {
        doSell(code, bar.open, '低开触发-4.0%开盘硬止损', getPrevHoldingScore(code));
        continue;
      }
      // High-gain leader hit by limit-down/crash yesterday & opens weak again today -> lock profit at open (avoid 2nd limit-down!)
      const peakPnlOpen = (((pos.peakClose || pos.avgCost) - pos.avgCost) / pos.avgCost) * 100;
      if (peakPnlOpen >= 25 && prevBar.pct <= -8.5 && openGap <= -1.5) {
        doSell(code, bar.open, '高位跌停次日低开无修复早盘锁利', getPrevHoldingScore(code));
        continue;
      }
      if (prevBar.pct <= -3.0 && openGap <= -2.5 && openPnl < 5) {
        doSell(code, bar.open, '次日低开延续走弱早盘止损', getPrevHoldingScore(code));
      }
    }

    // 2B. Morning Open Entries (strictly Top-3 of prevDate) + Weak-to-Strong Mainline Rotation
    const strongCount = dailyRanked.filter((c) => c.score >= 74).length;
    const isSoloFullConviction = holdings.size === 0 && (dailyRanked[0]?.score ?? 0) >= 86 && strongCount <= 1;
    const maxCapRatio = isSoloFullConviction ? 0.96 : isMainlineRegime ? 0.85 : 0.50;
    const minScore = isMainlineRegime ? 68 : 60;
    const holdCap = isSoloFullConviction ? 1 : [...holdings.values()].some((h) => h.addedOnce) ? 2 : 3;

    const topOpenCandidates = dailyRanked.slice(0, 3);
    for (let rIdx = 0; rIdx < topOpenCandidates.length; rIdx++) {
      const cand = topOpenCandidates[rIdx];
      if (cand.score < minScore) break;
      if (holdings.has(cand.code) || soldToday.has(cand.code) || isForbiddenName(cand.name)) continue;
      const tIdx = barIdx.get(cand.code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(cand.code).klines[tIdx];
      const prevBar = stockByCode.get(cand.code).klines[tIdx - 1];
      if (!isTradable(bar) || isAtLimitUp(bar.open, prevBar.close, cand.code)) continue;

      const openGapPct = ((bar.open - prevBar.close) / prevBar.close) * 100;
      const isStrongMainlineSetup = cand.score >= 72 && MAINLINE_SPACE_TAGS.has(cand.spaceTag);
      const maxOpenGap = isStrongMainlineSetup ? 8.2 : 5.2;
      const validStop = cand.stopLoss ?? prevBar.close * 0.94;
      const isDipSetup = ['冲板洗盘低吸', '准地天反包', '吸筹反包'].includes(cand.spaceTag);
      const isSweetSpotDip = isDipSetup && openGapPct >= -5.5 && openGapPct < -2.5 && bar.open >= validStop && cand.score >= 76;
      if (openGapPct > maxOpenGap || (openGapPct < -2.5 && !isSweetSpotDip)) continue;

      const curEqNow = getEq(today, 'open');
      const curRemCap = Math.max(0, curEqNow * maxCapRatio - (curEqNow - cash));
      if ((holdings.size >= holdCap || curRemCap < curEqNow * 0.15) && isStrongMainlineSetup && rIdx <= 1 && cand.score >= 72) {
        const rotList = [...holdings.entries()]
          .filter(([hCode, hPos]) => {
            if (dIdx - hPos.buyDayIdx < 1) return false;
            const hSc = getPrevHoldingScore(hCode);
            const hOpen = getSafePx(hCode, today, 'open', hPos.avgCost);
            const hPnl = ((hOpen - hPos.avgCost) / hPos.avgCost) * 100;
            const hPrev = stockByCode.get(hCode)?.klines?.[barIdx.get(hCode)?.get(prevDate)];
            if ((hPrev && hPrev.pct >= 9.5) || hSc >= cand.score - 8) return false;
            return (!hPos.isMainline && hPnl < 8) || (hSc < 62 && cand.score - hSc >= 22 && hPnl < 10);
          })
          .sort((a, b) => getPrevHoldingScore(a[0]) - getPrevHoldingScore(b[0]));
        if (rotList.length > 0) {
          const [dropCode] = rotList[0];
          const dropOpen = getSafePx(dropCode, today, 'open', holdings.get(dropCode).avgCost);
          doSell(dropCode, dropOpen, `主线龙头(#${rIdx + 1} ${cand.name} ${cand.score}分)出现·卖弱杂毛腾仓`, getPrevHoldingScore(dropCode));
        }
      }

      if (holdings.size >= holdCap) break;
      const eqNow = getEq(today, 'open');
      const remCap = Math.max(0, eqNow * maxCapRatio - (eqNow - cash));
      if (remCap < eqNow * 0.12) break;

      let targetW = 0.25;
      if (isSoloFullConviction) targetW = 0.90;
      else if (cand.score >= 85) targetW = 0.36;
      else if (cand.score >= 75) targetW = 0.30;
      else if (cand.score >= 68) targetW = 0.25;
      else targetW = 0.16;

      const budget = Math.min(cash * 0.99, remCap, eqNow * targetW);
      const shares = roundToBoardLot(budget, bar.open * 1.00125);
      if (shares <= 0) continue;
      const cost = calcBuyCost(shares, bar.open);
      if (cost > cash) continue;
      cash -= cost;
      buyCount++;
      holdings.set(cand.code, {
        code: cand.code, name: cand.name, shares, avgCost: cost / shares, buyDayIdx: dIdx,
        peakClose: bar.open, isMainline: isStrongMainlineSetup,
        enteredBelowMa4: Boolean(prevBar.expma4 && prevBar.close < prevBar.expma4), addedOnce: false
      });
      actions.push({
        type: 'BUY', code: cand.code, name: cand.name, score: cand.score,
        weightPct: Math.round((cost / eqNow) * 100),
        price: Number(bar.open.toFixed(2)),
        reason: `严格Top3(#${rIdx + 1})·${isStrongMainlineSetup ? '主线模式A/B' : '模式C'}·${cand.spaceTag}`
      });
    }

    // 3. Close-of-Day Trend Exits & Expected-Dip Double-Down (strict T+1, uses today's completed bar)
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
      const tSc = getTodayHoldingScore(code);
      const volRatio = prevBar.volume > 0 ? bar.volume / prevBar.volume : 1;
      const cPos = bar.high > bar.low ? (bar.close - bar.low) / (bar.high - bar.low) : (bar.pct >= 0 ? 1 : 0);
      const sealedLimitUp = isAtLimitUp(bar.close, prevBar.close, code);

      const tianDiBan = bar.high >= prevBar.close * 1.08 && bar.pct <= -3.5;
      // 1. Blown-up / failed-seal limit-up exit (incl. super-heavy turnover unsealed)
      const blewUp = bar.high >= prevBar.close * 1.095 && !sealedLimitUp && (
        bar.turnover >= 45 ||
        (bar.pct < 6.5 && (bar.turnover >= 18 || volRatio >= 1.35 || cPos <= 0.40))
      );
      // 2. High-level super-heavy turnover stagnation/distribution (float churn >= 48% without sealing)
      const highTurnStall = pnl >= 10 && !sealedLimitUp && bar.turnover >= 48 && (bar.pct < 4.5 || cPos <= 0.45);
      // 3. Tiered trailing profit lock & breakeven shield (prevents big winners turning into losses)
      const highDropBreak = pnl >= 15 && bar.pct <= -4.8 && bar.expma1 && bar.close < bar.expma1;
      const trendPeakBreak = peakPnl >= 12 && ddFromPeak <= -7.5 && bar.expma1 && bar.close < bar.expma1 && bar.pct <= -1.5;
      const profitProtect = peakPnl >= 12 && pnl <= 3.5 && bar.pct < 0;
      // 4. Tightened unexpected breakdown stop-loss & two-day weakness
      const hardStop = pnl <= -4.5 || (bar.pct <= -4.8 && bar.expma1 && bar.close < bar.expma1 && pnl < 4);
      const twoDayWeak = bar.pct < -2.0 && prevBar.pct < -2.0 && (pnl < 0 || (bar.expma1 && bar.close < bar.expma1));
      const ma4Rejected = pos.enteredBelowMa4 && bar.expma4 && bar.high >= bar.expma4 * 0.992 && bar.close < bar.expma4 && bar.pct < 0.5;
      const stagnantExit = dIdx - pos.buyDayIdx >= 4 && tSc < 55 && pnl < 2.5;

      let exitReason = null;
      let exitPx = bar.close;
      if (tianDiBan) { exitReason = '冲板剧震/天地板负反馈离场'; exitPx = Number(((bar.open + bar.close) / 2).toFixed(2)); }
      else if (blewUp) { exitReason = '爆量炸板/难以封板果断板砸'; }
      else if (highTurnStall) { exitReason = '高位天量换手滞涨派发兑现'; }
      else if (highDropBreak) { exitReason = '高位放量破5日线兑现利润'; }
      else if (trendPeakBreak) { exitReason = '盈利回撤破5日线移动止盈'; }
      else if (profitProtect) { exitReason = '盈利回吐触及保本保护线离场'; }
      else if (hardStop) { exitReason = '不合预期破位止损'; }
      else if (twoDayWeak) { exitReason = '连续两日走弱破均线清仓'; }
      else if (ma4Rejected) { exitReason = '站上EXPMA-MA4失败及时抽身'; }
      else if (stagnantExit) { exitReason = '弱势滞涨清仓换股'; }

      if (exitReason) {
        doSell(code, exitPx, exitReason, tSc);
        continue;
      }

      // Expected-dip double-down at close when support holds & L2 score stays strong
      const isExpectedDip = !pos.addedOnce && pnl <= -0.8 && pnl >= -4.2 && tSc >= 72
        && bar.expma2 && bar.close >= bar.expma2 * 0.985
        && !sealedLimitUp && !isAtLimitDown(bar.close, prevBar.close, code);
      if (isExpectedDip) {
        const closeEq = getEq(today, 'close');
        const addBudget = Math.min(cash * 0.70, pos.shares * bar.close, Math.max(0, closeEq * 0.92 - (closeEq - cash)));
        if (addBudget >= closeEq * 0.12) {
          const addShares = roundToBoardLot(addBudget, bar.close * 1.00125);
          if (addShares > 0) {
            const cost = calcBuyCost(addShares, bar.close);
            if (cost <= cash) {
              pos.avgCost = (pos.shares * pos.avgCost + cost) / (pos.shares + addShares);
              pos.shares += addShares;
              pos.addedOnce = true;
              cash -= cost;
              buyCount++;
              actions.push({ type: 'ADD', code, name: pos.name, score: tSc, price: Number(bar.close.toFixed(2)), reason: '符合预期未破位·尾盘倍仓摊低成本' });
            }
          }
        }
      }
    }

    // 4. Mode B Tail-Auction Entry (14:55-15:00): failed 1-to-2 with intact chip retention
    const modeBTailCands = todayRanked.slice(0, 3).filter((c) => c.spaceTag === '冲板洗盘低吸' && c.score >= 82);
    for (const cand of modeBTailCands) {
      if (holdings.has(cand.code) || soldToday.has(cand.code) || isForbiddenName(cand.name)) continue;
      const tIdx = barIdx.get(cand.code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = stockByCode.get(cand.code).klines[tIdx];
      const prevBar = stockByCode.get(cand.code).klines[tIdx - 1];
      if (!isTradable(bar) || isAtLimitUp(bar.close, prevBar.close, cand.code) || isAtLimitDown(bar.close, prevBar.close, cand.code)) continue;

      const curEq = getEq(today, 'close');
      const curRem = Math.max(0, curEq * 0.88 - (curEq - cash));
      if (holdings.size >= 3 || curRem < curEq * 0.15) {
        const rotList = [...holdings.entries()]
          .filter(([hCode, hPos]) => {
            if (dIdx - hPos.buyDayIdx < 1) return false;
            const hSc = getTodayHoldingScore(hCode);
            const hClose = getSafePx(hCode, today, 'close', hPos.avgCost);
            const hPnl = ((hClose - hPos.avgCost) / hPos.avgCost) * 100;
            return !hPos.isMainline && hSc < 68 && hPnl < 8;
          })
          .sort((a, b) => getTodayHoldingScore(a[0]) - getTodayHoldingScore(b[0]));
        if (rotList.length > 0) {
          const [dropCode] = rotList[0];
          const dropClose = getSafePx(dropCode, today, 'close', holdings.get(dropCode).avgCost);
          doSell(dropCode, dropClose, `模式B尾盘机会(${cand.name} ${cand.score}分)出现·换出弱杂毛`, getTodayHoldingScore(dropCode));
        }
      }
      if (holdings.size >= 3) break;
      const eqNow = getEq(today, 'close');
      const remCap = Math.max(0, eqNow * 0.88 - (eqNow - cash));
      if (remCap < eqNow * 0.12) break;
      const targetW = cand.score >= 90 ? 0.30 : 0.26;
      const budget = Math.min(cash * 0.99, remCap, eqNow * targetW);
      const shares = roundToBoardLot(budget, bar.close * 1.00125);
      if (shares <= 0) continue;
      const cost = calcBuyCost(shares, bar.close);
      if (cost > cash) continue;
      cash -= cost;
      buyCount++;
      holdings.set(cand.code, {
        code: cand.code, name: cand.name, shares, avgCost: cost / shares, buyDayIdx: dIdx,
        peakClose: bar.close, isMainline: true, enteredBelowMa4: false, addedOnce: false
      });
      actions.push({
        type: 'BUY', code: cand.code, name: cand.name, score: cand.score,
        weightPct: Math.round((cost / eqNow) * 100),
        price: Number(bar.close.toFixed(2)),
        reason: `模式B尾盘竞价(今日#${todayRanked.findIndex((x) => x.code === cand.code) + 1})·一进二冲板未离场`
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
      mode: posPct === 0 ? '空仓防守' : isMainlineRegime ? '主线模式A/B' : '模式C安全波段'
    });
    prevEq = eq;
  }

  const totalReturnPct = Number((((prevEq - 1_000_000) / 1_000_000) * 100).toFixed(2));
  const baseIdx = Math.max(0, calendar.length - 23);
  const baseEq = calendar.length > 22 ? calendar[baseIdx].equity : 100;
  const recent1mReturnPct = calendar.length ? Number((((calendar[calendar.length - 1].equity - baseEq) / baseEq) * 100).toFixed(2)) : 0;

  return {
    periodDays: calendar.length,
    universeSize: mainboardPool.length,
    totalReturnPct,
    recent1mReturnPct,
    winRatePct: activeDays ? Number(((winDays / activeDays) * 100).toFixed(1)) : 0,
    maxDrawdownPct: Number(maxDD.toFixed(2)),
    avgPositionPct: calendar.length ? Number((posSum / calendar.length).toFixed(1)) : 0,
    buyCount,
    sellCount,
    activeDays,
    dailyPlans,
    ruleSummary: `L2 小小 v1.0.00 定版（零实盘强锚 · 主板池${mainboardPool.length}只 · 起算${simDates[0]}）：100%纯规则Top3择优+主线换弱+模式B尾盘买+五重降回撤离场（炸板/换手≥48%滞涨/高位跌停低开锁利/峰值≥12%移动保本/开盘-4.0%收盘-4.5%止损）。`,
    calendar
  };
}
