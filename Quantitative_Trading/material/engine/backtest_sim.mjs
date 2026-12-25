// Realistic A-share Personal Account T+1 Portfolio Backtest Simulator (up to 3 months / ~63 trading days)
// Strictly zero lookahead: Day T decisions use ONLY Day T-1 closing data + Day T real OHLCV.

const BUY_FRICTION = 0.00125;  // 0.025% commission + 0.10% slippage
const SELL_FRICTION = 0.00175; // 0.025% commission + 0.05% stamp duty + 0.10% slippage

function isOneWordLimitUp(bar, prevClose, code) {
  const th = code.startsWith('30') || code.startsWith('68') ? 1.195 : 1.096;
  return bar.open >= prevClose * th && bar.high === bar.low;
}

function isOneWordLimitDown(bar, prevClose, code) {
  const th = code.startsWith('30') || code.startsWith('68') ? 0.805 : 0.904;
  return bar.open <= prevClose * th && bar.high === bar.low;
}

function getTargetWeight(logicId, score, maxTotalPos) {
  if (logicId === 'L1') {
    if (score >= 85) return Math.min(0.48, maxTotalPos);
    if (score >= 75) return Math.min(0.38, maxTotalPos);
    return Math.min(0.28, maxTotalPos);
  }
  // L2 小小: 1~3 stocks, leave cash for T+0 & expected pullback double-down
  if (score >= 82) return Math.min(0.34, maxTotalPos);
  if (score >= 72) return Math.min(0.27, maxTotalPos);
  return Math.min(0.22, maxTotalPos);
}

function evaluateExit(logicId, pos, bar, prevBar, prevScore, holdDays) {
  const pnlPct = ((bar.close - pos.avgCost) / pos.avgCost) * 100;
  const openPnlPct = ((bar.open - pos.avgCost) / pos.avgCost) * 100;
  const limitTh = pos.code.startsWith('30') || pos.code.startsWith('68') ? 1.195 : 1.095;
  const blewUpLimit = bar.high >= prevBar.close * limitTh && bar.pct < 6.0 && bar.turnover >= 28;

  if (logicId === 'L1') {
    if (openPnlPct <= -4.5) return { sell: true, price: bar.open, reason: '低开触发-4.5%止损' };
    if (pnlPct <= -4.8) return { sell: true, price: bar.close, reason: '跌破-4.8%硬止损' };
    if (bar.turnover >= 45 && bar.pct < 8.5) return { sell: true, price: bar.close, reason: '巨量换手(>45%)开板兑现' };
    if (bar.ma5 && bar.close < bar.ma5 && bar.pct < -2.0) return { sell: true, price: bar.close, reason: '放量失守5日线清仓' };
    if (pnlPct >= 18 && bar.pct < 2.0) return { sell: true, price: bar.close, reason: '高位滞涨止盈落袋' };
    if (holdDays >= 3 && prevScore < 60 && pnlPct < 3) return { sell: true, price: bar.close, reason: '动能衰减换仓' };
    return { sell: false };
  }

  // L2 小小
  if (blewUpLimit) return { sell: true, price: bar.close, reason: '爆量炸板不回封板砸' };
  if (openPnlPct <= -5.5 || bar.pct <= -6.2) return { sell: true, price: bar.close, reason: '不合预期破位止损' };
  if (pos.enteredBelowMa4 && bar.expma4 && bar.high >= bar.expma4 * 0.995 && bar.close < bar.expma4 && bar.pct < 0) {
    return { sell: true, price: bar.close, reason: '站上EXPMA-MA4失败抽身' };
  }
  if (pnlPct >= 16 && bar.pct < 1.5) return { sell: true, price: bar.close, reason: '主升滞涨锁利' };
  if (holdDays >= 4 && prevScore < 58 && pnlPct < 2) return { sell: true, price: bar.close, reason: '走弱清仓换股' };
  return { sell: false };
}

export function runPortfolioBacktest(stockUniverse, scoreFn, config = {}) {
  const {
    logicId = 'L1',
    maxMonthsDays = 63,
    recentMonthDays = 22,
    maxHoldings = logicId === 'L1' ? 2 : 3,
    maxTotalPosition = logicId === 'L1' ? 0.92 : 0.88,
    minEntryScore = logicId === 'L1' ? 68 : 65,
    historicalLhbByDate = null,
    evolution = [],
    getVersionAt = null,
    ruleSummary = ''
  } = config;

  // Build sorted trading date axis where enough stocks have >= 20 prior bars
  const dateCounts = new Map();
  for (const s of stockUniverse) {
    for (let i = 20; i < s.klines.length; i++) {
      const d = s.klines[i].date;
      dateCounts.set(d, (dateCounts.get(d) || 0) + 1);
    }
  }
  const validDates = [...dateCounts.entries()]
    .filter(([, cnt]) => cnt >= 8)
    .map(([d]) => d)
    .sort();

  const simDates = validDates.slice(-Math.min(maxMonthsDays, validDates.length));
  if (simDates.length < 5) {
    return { periodDays: 0, totalReturnPct: 0, recent1mReturnPct: 0, winRatePct: 0, maxDrawdownPct: 0, avgPositionPct: 0, buyCount: 0, sellCount: 0, ruleSummary, calendar: [] };
  }

  // Index stock klines by date for O(1) lookup
  const stockByCode = new Map();
  const barIndexMap = new Map();
  for (const s of stockUniverse) {
    stockByCode.set(s.code, s);
    const m = new Map();
    s.klines.forEach((k, idx) => m.set(k.date, idx));
    barIndexMap.set(s.code, m);
  }

  let cash = 1_000_000;
  const holdings = new Map(); // code -> { code, name, shares, avgCost, buyDate, buyDayIdx, addedOnce, enteredBelowMa4 }
  let prevEquity = cash;
  let peakEquity = cash;
  let maxDrawdown = 0;
  let winDays = 0;
  let activeDays = 0;
  let posPctSum = 0;
  let buyCount = 0;
  let sellCount = 0;
  const calendar = [];

  for (let dIdx = 1; dIdx < simDates.length; dIdx++) {
    const prevDate = simDates[dIdx - 1];
    const today = simDates[dIdx];
    const actions = [];

    // 1. Score all stocks using ONLY prevDate (Day T-1) data & point-in-time LHB -> zero lookahead
    const prevLhbDay = historicalLhbByDate?.get(prevDate) || null;
    const prevScores = new Map();
    const candidates = [];
    for (const s of stockUniverse) {
      if (s.eligibleFrom && prevDate < s.eligibleFrom) continue;
      const pIdx = barIndexMap.get(s.code)?.get(prevDate);
      if (pIdx != null && pIdx >= 20) {
        const sc = scoreFn(s, pIdx, prevLhbDay?.get(s.code) || null);
        if (sc) {
          prevScores.set(s.code, sc);
          if (sc.score >= minEntryScore) candidates.push(sc);
        }
      }
    }
    candidates.sort((a, b) => (b.score - a.score) || a.code.localeCompare(b.code));
    const activeVer = getVersionAt ? getVersionAt(logicId, prevDate).version : 'v1.0';

    // 2. Inspect existing holdings (T+1 enforced: only buyDayIdx < dIdx can sell)
    for (const [code, pos] of [...holdings.entries()]) {
      const s = stockByCode.get(code);
      const tIdx = barIndexMap.get(code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = s.klines[tIdx];
      const prevBar = s.klines[tIdx - 1];
      const holdDays = dIdx - pos.buyDayIdx;
      const prevSc = prevScores.get(code)?.score ?? 50;

      if (holdDays >= 1) {
        const decision = evaluateExit(logicId, pos, bar, prevBar, prevSc, holdDays);
        if (decision.sell && !isOneWordLimitDown(bar, prevBar.close, code)) {
          const sellPx = decision.price * (1 - SELL_FRICTION);
          const proceeds = pos.shares * sellPx;
          const tradeRet = ((sellPx - pos.avgCost) / pos.avgCost) * 100;
          cash += proceeds;
          holdings.delete(code);
          sellCount++;
          actions.push({
            type: 'SELL',
            code,
            name: pos.name,
            price: Number(decision.price.toFixed(2)),
            ret: Number(tradeRet.toFixed(2)),
            reason: decision.reason
          });
          continue;
        }

        // L2 小小 special: expected pullback double-down (uniform current logic, strict PIT data)
        const curPnl = ((bar.open - pos.avgCost) / pos.avgCost) * 100;
        if (
          logicId === 'L2' &&
          !pos.addedOnce &&
          curPnl <= -1.5 &&
          curPnl >= -5.0 &&
          prevSc >= 68 &&
          bar.ma10 &&
          bar.open >= bar.ma10 * 0.985 &&
          !isOneWordLimitUp(bar, prevBar.close, code)
        ) {
          const addBudget = Math.min(cash * 0.65, pos.shares * bar.open);
          if (addBudget >= 40_000) {
            const buyPx = bar.open * (1 + BUY_FRICTION);
            const addShares = Math.floor(addBudget / buyPx / 100) * 100;
            if (addShares > 0) {
              const cost = addShares * buyPx;
              pos.avgCost = (pos.shares * pos.avgCost + cost) / (pos.shares + addShares);
              pos.shares += addShares;
              pos.addedOnce = true;
              cash -= cost;
              buyCount++;
              actions.push({
                type: 'ADD',
                code,
                name: pos.name,
                price: Number(bar.open.toFixed(2)),
                reason: '符合预期未破位倍仓摊低成本'
              });
            }
          }
        }
      }
    }

    // 3. Observe current holdings & total exposure, then decide whether to open new positions
    const calcOpenEquity = () => {
      let val = cash;
      for (const [code, pos] of holdings.entries()) {
        const s = stockByCode.get(code);
        const tIdx = barIndexMap.get(code)?.get(today);
        const px = tIdx != null ? s.klines[tIdx].open : pos.avgCost;
        val += pos.shares * px;
      }
      return val;
    };

    const openEquity = calcOpenEquity();
    for (const cand of candidates) {
      if (holdings.size >= maxHoldings) break;
      if (holdings.has(cand.code)) continue;

      const s = stockByCode.get(cand.code);
      const tIdx = barIndexMap.get(cand.code)?.get(today);
      if (tIdx == null || tIdx < 1) continue;
      const bar = s.klines[tIdx];
      const prevBar = s.klines[tIdx - 1];
      if (isOneWordLimitUp(bar, prevBar.close, cand.code)) continue;

      const currentHoldVal = openEquity - cash;
      const remainingCap = Math.max(0, openEquity * maxTotalPosition - currentHoldVal);
      if (remainingCap < openEquity * 0.12) break;

      const targetW = getTargetWeight(logicId, cand.score, maxTotalPosition);
      const budget = Math.min(cash * 0.99, remainingCap, openEquity * targetW);
      const buyPx = bar.open * (1 + BUY_FRICTION);
      const shares = Math.floor(budget / buyPx / 100) * 100;
      if (shares <= 0) continue;

      const cost = shares * buyPx;
      cash -= cost;
      buyCount++;
      holdings.set(cand.code, {
        code: cand.code,
        name: cand.name,
        shares,
        avgCost: buyPx,
        buyDate: today,
        buyDayIdx: dIdx,
        addedOnce: false,
        enteredBelowMa4: Boolean(prevBar.expma4 && prevBar.close < prevBar.expma4)
      });
      actions.push({
        type: 'BUY',
        code: cand.code,
        name: cand.name,
        score: cand.score,
        weightPct: Number(((cost / openEquity) * 100).toFixed(0)),
        price: Number(bar.open.toFixed(2)),
        reason: `${cand.spaceTag}(${cand.score}分)`
      });
    }

    // 4. Mark-to-market at today's close
    let holdValue = 0;
    const endHoldings = [];
    for (const [code, pos] of holdings.entries()) {
      const s = stockByCode.get(code);
      const tIdx = barIndexMap.get(code)?.get(today);
      const closePx = tIdx != null ? s.klines[tIdx].close : pos.avgCost;
      const mv = pos.shares * closePx;
      holdValue += mv;
      endHoldings.push({
        code,
        name: pos.name,
        holdDays: dIdx - pos.buyDayIdx,
        pnlPct: Number((((closePx - pos.avgCost) / pos.avgCost) * 100).toFixed(2)),
        mv
      });
    }

    const totalEquity = cash + holdValue;
    const positionPct = Number(((holdValue / totalEquity) * 100).toFixed(1));
    const dayPct = Number((((totalEquity - prevEquity) / prevEquity) * 100).toFixed(2));
    endHoldings.forEach((h) => {
      h.weightPct = Number(((h.mv / totalEquity) * 100).toFixed(1));
      delete h.mv;
    });

    if (positionPct > 0 || actions.length > 0) {
      activeDays++;
      if (dayPct > 0) winDays++;
    }
    posPctSum += positionPct;
    if (totalEquity > peakEquity) peakEquity = totalEquity;
    const dd = ((peakEquity - totalEquity) / peakEquity) * 100;
    if (dd > maxDrawdown) maxDrawdown = dd;

    calendar.push({
      date: today,
      pct: dayPct,
      equity: Number((totalEquity / 10_000).toFixed(2)), // in 万
      positionPct,
      logicVersion: activeVer,
      actions,
      holdings: endHoldings,
      mode: positionPct === 0 ? '空仓防守' : dayPct >= 0 ? '持股进攻' : '震荡/回撤'
    });
    prevEquity = totalEquity;
  }

  const totalReturnPct = Number((((prevEquity - 1_000_000) / 1_000_000) * 100).toFixed(2));
  const recentSlice = calendar.slice(-recentMonthDays);
  let recent1mReturnPct = totalReturnPct;
  if (recentSlice.length > 0) {
    const startIdx = Math.max(0, calendar.length - recentMonthDays - 1);
    const baseEq = calendar.length > recentMonthDays ? calendar[startIdx].equity : 100;
    const endEq = calendar[calendar.length - 1].equity;
    recent1mReturnPct = Number((((endEq - baseEq) / baseEq) * 100).toFixed(2));
  }

  return {
    periodDays: calendar.length,
    universeSize: stockUniverse.length,
    totalReturnPct,
    recent1mReturnPct,
    winRatePct: activeDays ? Number(((winDays / activeDays) * 100).toFixed(1)) : 0,
    maxDrawdownPct: Number(maxDrawdown.toFixed(2)),
    avgPositionPct: calendar.length ? Number((posPctSum / calendar.length).toFixed(1)) : 0,
    buyCount,
    sellCount,
    activeDays,
    evolution,
    ruleSummary,
    calendar
  };
}
