// L1 (Bashen) quantitative scoring, price levels, and 1-month historical backtest

import { countConsecutiveLimitUps } from './indicators.mjs';
import { getWclTier } from './l0_rules.mjs';

export { getWclTier };

export function scoreStockL1At(stock, idx, lhbInfo = null, mainlineInfo = null) {
  const kl = stock.klines;
  if (!kl || idx < 20 || idx >= kl.length) return null;
  const cur = kl[idx];
  const prev = kl[idx - 1];
  const win20 = kl.slice(idx - 19, idx + 1);
  const high20 = Math.max(...win20.map((x) => x.high));
  const avgVol5 = kl.slice(Math.max(0, idx - 5), idx).reduce((a, b) => a + b.volume, 0) / Math.min(5, idx) || cur.volume;
  const volRatio = cur.volume / (avgVol5 || 1);
  const range = cur.high - cur.low;
  const closePos = range > 0 ? (cur.close - cur.low) / range : (cur.pct >= 0 ? 1 : 0);
  const amountYi = cur.amount / 1e8;
  const limitUps = countConsecutiveLimitUps(kl, idx, stock.code);
  const ret5 = ((cur.close - kl[idx - 5].close) / kl[idx - 5].close) * 100;
  const ret20 = ((cur.close - kl[idx - 20].close) / kl[idx - 20].close) * 100;
  const prevRange = prev.high - prev.low;
  const prevClosePos = prevRange > 0 ? (prev.close - prev.low) / prevRange : 0.5;
  // DistributionTrap: two consecutive upper-shadow stalls or high-volume engulfing drop
  const isDistributionTrap = (closePos < 0.45 && prevClosePos < 0.45 && limitUps === 0) || (volRatio > 2.2 && cur.pct < -3.5 && cur.close < (prev.open + prev.close) / 2);

  // 1. Seat & LHB premium (0-25)
  let seatScore = 8;
  const selectReasons = [];
  if (lhbInfo) {
    seatScore += Math.min(10, lhbInfo.appearances * 4);
    if (lhbInfo.netAmtWan > 0) {
      seatScore += Math.min(7, Math.round(lhbInfo.netAmtWan / 1500) + 3);
      selectReasons.push(`龙虎榜净买${lhbInfo.netAmtWan}万`);
    } else if (lhbInfo.netAmtWan < -3000) {
      seatScore -= 6;
    }
    if (lhbInfo.explain) selectReasons.push(lhbInfo.explain.slice(0, 18));
  } else if (cur.pct >= 9.7 && amountYi >= 8) {
    seatScore += 9;
  } else if (ret5 >= 15) {
    seatScore += 6;
  }
  seatScore = Math.max(0, Math.min(25, seatScore));

  // 2. Cycle position & liquidity capacity (0-25)
  let cycleScore = 6;
  if (limitUps >= 3) {
    cycleScore += 14;
    selectReasons.push(`${limitUps}连板周期核心`);
  } else if (limitUps === 2) {
    cycleScore += 14;
    selectReasons.push('2连板梯队先锋');
  } else if (limitUps === 1) {
    cycleScore += 12;
    selectReasons.push('首板启动/反包');
  } else if (ret5 >= 12 && cur.pct > 0) {
    cycleScore += 11;
    selectReasons.push(`5日趋势+${ret5.toFixed(1)}%`);
  }
  const isQuasiDiTian =
    prev && cur.low <= prev.close * 0.955 && cur.close >= prev.close * 1.03 && closePos >= 0.72;
  if (isQuasiDiTian) {
    cycleScore += 10;
    selectReasons.push('分歧长下影准地天强承接');
  }
  if (amountYi >= 5 && amountYi <= 75) {
    cycleScore += 5;
  } else if (amountYi > 85) {
    // 12/21 Bashen rule: 85亿-100亿+ mega-cap mid-army is prone to linked-seat dumping; small size only
    cycleScore -= 3;
    selectReasons.push('超大容量中军(防联动出货·宜小仓)');
  } else if (amountYi > 75) {
    cycleScore += 2;
  }
  cycleScore = Math.max(0, Math.min(25, cycleScore));

  // 3. Trend & MA structure (0-20) — calibrated with 12/08 荣联科技 MA10 dip & 12/09 华东重机 3-day MA5 climb
  let trendScore = 0;
  const hadRecentLimitUp = kl.slice(Math.max(0, idx - 7), idx).some((x) => x.pct >= 9.6);
  const isLeaderMa10Dip =
    cur.ma5 && cur.ma10 && cur.ma20 && cur.ma5 > cur.ma10 && cur.ma10 > cur.ma20 &&
    hadRecentLimitUp && cur.pct <= -4 && cur.close >= cur.ma10 * 0.985;
  const isThreeDayMa5Climb =
    idx >= 2 && cur.ma5 && cur.close >= cur.ma5 && ((cur.close - cur.ma5) / cur.ma5) <= 0.06 &&
    cur.pct > 0 && kl[idx - 1].pct > 0 && kl[idx - 2].pct > 0;
  if (isThreeDayMa5Climb && cycleScore < 16) {
    cycleScore += 6;
    selectReasons.push('沿5日线三连阳蓄势');
  }

  if (cur.ma5 && cur.ma10 && cur.ma20) {
    if (cur.ma5 > cur.ma10 && cur.ma10 > cur.ma20) {
      trendScore += 9;
      selectReasons.push('均线多头排列');
    } else if (cur.ma5 > cur.ma10) {
      trendScore += 5;
    }
    const bias5 = ((cur.close - cur.ma5) / cur.ma5) * 100;
    if (cur.close >= cur.ma5 && bias5 <= 12) {
      trendScore += 7;
      selectReasons.push('沿5日线强趋势');
    } else if (isLeaderMa10Dip) {
      trendScore += 14;
      selectReasons.push('主升龙头回踩MA10甜点低吸');
    } else if (cur.close >= cur.ma10) {
      trendScore += 4;
    }
    if (cur.close >= high20 * 0.94 && cur.close >= cur.ma5) {
      trendScore += 5;
      selectReasons.push('平台净空突破');
    } else if (isThreeDayMa5Climb) {
      trendScore += 9;
      selectReasons.push('沿5日线连阳蓄势');
    }
  }
  // RS20 Relative Strength leader bonus (core cycle leaders vs weak laggards)
  if (ret20 >= 15 && ret20 <= 85 && cur.close > cur.ma20) {
    trendScore += 5;
    selectReasons.push(`20日强势领涨+${ret20.toFixed(0)}%`);
  }
  trendScore = Math.max(0, Math.min(26, trendScore));

  // 4. Volume, chip-lock & CloseStrength (guard missing turnover === 0 from fallback feed)
  let volScore = 4;
  if (cur.turnover > 0) {
    if (limitUps >= 1 && cur.turnover <= 12) {
      volScore += 8;
      selectReasons.push('缩量锁筹强封板');
    } else if (cur.turnover >= 8 && cur.turnover <= 35) {
      volScore += 6;
    } else if (cur.turnover > 46) {
      volScore -= 6;
    } else if (cur.turnover >= 4) {
      volScore += 3;
    }
  } else if (limitUps >= 1 || isQuasiDiTian) {
    volScore += 5;
  }
  if (closePos >= 0.78) {
    volScore += 4;
    selectReasons.push('收盘强势承接');
  } else if (closePos < 0.35 && !isLeaderMa10Dip) {
    volScore -= 6; // Prune long upper-shadow rejection trap
  }
  if (volRatio >= 1.15 && volRatio <= 3.0) volScore += 3;
  else if (volRatio > 3.8 && limitUps === 0) volScore -= 5; // High-volume stall trap
  else if (volRatio < 0.72 && limitUps === 0 && !isLeaderMa10Dip) volScore -= 4; // Weak volume drift
  volScore = Math.max(0, Math.min(18, volScore));

  // 5. Technical resonance & OverheatGuard (prune >14% MA5 overextension nuclear-button risk)
  let techScore = 0;
  if (cur.dif > cur.dea && cur.macd > 0) techScore += 6;
  else if (cur.macd > prev.macd) techScore += 3;
  if (cur.k > cur.d && cur.k >= 45 && cur.k <= 88) techScore += 5;
  if (cur.rsi6 >= 55 && cur.rsi6 <= 85) techScore += 4;
  if (cur.ma5 && ((cur.close - cur.ma5) / cur.ma5) * 100 > 14 && limitUps < 2) {
    techScore -= 8; // OverheatGuard: avoid next-day nuclear gap-down
  }
  if (cur.pct <= -7 && !isLeaderMa10Dip) techScore = Math.max(0, techScore - 6);
  if (isDistributionTrap && !isLeaderMa10Dip) {
    techScore -= 10; // Prune high-failure distribution / consecutive upper-shadow trap
  }
  techScore = Math.max(-8, Math.min(15, techScore));

  // L1 (拔神) Mainline Understanding: strongly favors NEW active mainline core leaders (+7),
  // penalizes old-cycle seesaw revival (-2) and strictly avoids retreating mainlines (-5 to -8)
  let mlDelta = 0;
  if (mainlineInfo) {
    if (mainlineInfo.stage === '大幅退潮' || mainlineInfo.stage === '退潮预警') {
      mlDelta = -8;
      selectReasons.unshift(`退潮主线坚决回避:${mainlineInfo.name}`);
    } else if (mainlineInfo.role === '退潮') {
      mlDelta = -5;
      selectReasons.unshift(`主线掉队/退潮:${mainlineInfo.name}`);
    } else if (mainlineInfo.stage === '老主线复辟') {
      mlDelta = -2;
      selectReasons.unshift(`老周期警惕跷跷板:${mainlineInfo.name}`);
    } else if (mainlineInfo.role === '总龙头' || mainlineInfo.role === '核心龙头') {
      mlDelta = 7;
      selectReasons.unshift(`主线核心先锋:${mainlineInfo.name}`);
    } else {
      mlDelta = 3;
      selectReasons.unshift(`主线补涨:${mainlineInfo.name}`);
    }
  }

  // Re-normalize raw sum (theoretical max ~114) into a crisp 0-98 spread to eliminate bunching at 99
  const rawTotal = seatScore + cycleScore + trendScore + volScore + techScore + mlDelta;
  const totalScore = Math.max(10, Math.min(98, Math.round((rawTotal / 114) * 100)));
  const tieBreaker = Number((closePos * 10 + Math.min(10, Math.max(-5, ret5 * 0.2)) - Math.min(5, cur.turnover * 0.05)).toFixed(3));
  const tier = getWclTier(totalScore);

  // Refined Actionable Price Levels (甜点 / 确认 / 止损 / 压力 / 预测空间)
  // - 准地天/龙头回踩MA10：甜点下移至 -4.5% ~ MA5/MA10 强支撑区间，避免误杀健康低开承接
  const ma5 = cur.ma5 || cur.close * 0.96;
  const ma10 = cur.ma10 || cur.close * 0.92;
  let rawSweet;
  if (isQuasiDiTian || isLeaderMa10Dip) {
    rawSweet = Math.max(cur.close * 0.945, Math.min(cur.close * 0.985, (ma5 + ma10) / 2));
  } else if (limitUps >= 1) {
    rawSweet = Math.max(cur.close * 0.965, cur.close * 0.99);
  } else {
    rawSweet = Math.max(cur.close * 0.955, Math.min(cur.close * 0.992, ma5 * 1.012));
  }
  const sweetSpot = Number(rawSweet.toFixed(2));
  const confirmPrice = Number((limitUps >= 1 ? cur.close * 1.035 : Math.max(cur.close * 1.028, high20 * 1.005)).toFixed(2));
  const stopLoss = Number(Math.min(sweetSpot * 0.955, Math.max(ma10 * 0.975, cur.close * 0.91)).toFixed(2));
  const resistance = Number(Math.max(high20 * 1.045, cur.close * 1.068).toFixed(2));
  const resistancePct = Number((((resistance - cur.close) / cur.close) * 100).toFixed(1));
  const predictedSpacePct = Number(
    Math.min(35, Math.max(8, (totalScore - 40) * 0.42 + (limitUps >= 1 ? 6 : 2))).toFixed(1)
  );
  const spaceTag =
    limitUps >= 2 ? '主升加速' : limitUps === 1 ? '突破确认' : cur.close >= high20 * 0.97 ? '趋势二波' : '回踩做T';

  const exitConditions = [
    `有效跌破止损位 ${stopLoss} 或放量失守MA5(${ma5.toFixed(2)})`,
    cur.turnover > 35 ? '换手已偏高，次日若>45%爆量滞涨果断兑现' : '早盘急拉+5%以上可先卖后接做T降成本',
    '若出现首阴叠加游资席位出清，立即清仓保利润'
  ];

  return {
    code: stock.code,
    name: stock.name,
    industry: stock.industry || '热点主线',
    floatCapYi: stock.floatCapYi || 0,
    logicId: 'L1',
    score: totalScore,
    tieBreaker,
    breakdown: { seatScore, cycleScore, trendScore, volScore, techScore },
    tier,
    limitUps,
    close: cur.close,
    pct: cur.pct,
    amountYi: Number(amountYi.toFixed(1)),
    turnover: cur.turnover,
    sweetSpot,
    confirmPrice,
    stopLoss,
    resistance,
    resistancePct,
    predictedSpacePct,
    spaceTag,
    selectReasons: selectReasons.slice(0, 5),
    exitConditions,
    lhbInfo: lhbInfo || null,
    date: cur.date
  };
}

export function runMonthlyBacktest(stockUniverse, days = 22, scoreFn = scoreStockL1At, config = {}) {
  const {
    topN = 2,
    minScore = 65,
    stopLossPct = -4.8,
    slippagePct = 0.15,
    feePct = 0.1,
    holdDays = 1,
    ruleSummary = '每日收盘仅用历史K线打分，次日开盘介入并严格执行硬止损，杜绝未来函数。'
  } = config;

  const dateSet = new Set();
  for (const s of stockUniverse) {
    for (const k of s.klines) dateSet.add(k.date);
  }
  const allDates = [...dateSet].sort();
  const targetDates = allDates.slice(-(days + 1));
  const calendar = [];
  let equity = 1.0;
  let peak = 1.0;
  let maxDrawdown = 0;
  let winDays = 0;
  let activeDays = 0;

  for (let i = 0; i < targetDates.length - 1; i++) {
    const signalDate = targetDates[i];
    const tradeDate = targetDates[i + 1];
    const scored = [];
    for (const s of stockUniverse) {
      const idx = s.klines.findIndex((k) => k.date === signalDate);
      if (idx >= 20 && idx + 1 < s.klines.length && s.klines[idx + 1].date === tradeDate) {
        const res = scoreFn(s, idx, null);
        if (res && res.score >= minScore) {
          scored.push({ res, nextBar: s.klines[idx + 1], prevBar: s.klines[idx], stock: s, nextIdx: idx + 1 });
        }
      }
    }
    scored.sort((a, b) => (b.res.score - a.res.score) || a.res.code.localeCompare(b.res.code));
    const picks = scored.slice(0, topN);

    if (!picks.length) {
      calendar.push({ date: tradeDate, pct: 0, trades: [], mode: '空仓/防守' });
      continue;
    }

    activeDays++;
    const trades = picks.map(({ res, nextBar, prevBar, stock, nextIdx }) => {
      const limitTh = stock.code.startsWith('30') || stock.code.startsWith('68') ? 1.195 : 1.096;
      const isOneWordLimitUp = nextBar.open >= prevBar.close * limitTh && nextBar.low === nextBar.high;
      if (isOneWordLimitUp) {
        return { code: res.code, name: res.name, score: res.score, ret: 0 };
      }
      const entry = nextBar.open * (1 + slippagePct / 100);
      let exitPrice = nextBar.close;

      // Multi-day swing mode (e.g. L2 Xiaoxiao holding strong/intact setups up to holdDays)
      if (holdDays > 1 && nextIdx + 1 < stock.klines.length) {
        const day1Ret = ((nextBar.close - entry) / entry) * 100;
        const blewUpLimit = nextBar.high >= prevBar.close * 1.095 && nextBar.pct < 6 && nextBar.turnover > 35;
        if (!blewUpLimit && day1Ret > stopLossPct) {
          const day2 = stock.klines[nextIdx + 1];
          // Blend day1 close & day2 close to reflect staged T+0 / swing exit without peeking intraday lows
          exitPrice = (nextBar.close + day2.close) / 2;
        }
      }

      const rawRet = ((exitPrice - entry) / entry) * 100 - feePct;
      const finalRet = Math.max(stopLossPct, Math.min(14.0, rawRet));
      return {
        code: res.code,
        name: res.name,
        score: res.score,
        ret: Number(finalRet.toFixed(2))
      };
    });

    const dayPct = Number((trades.reduce((a, b) => a + b.ret, 0) / trades.length).toFixed(2));
    if (dayPct > 0) winDays++;
    equity *= 1 + dayPct / 100;
    if (equity > peak) peak = equity;
    const dd = ((peak - equity) / peak) * 100;
    if (dd > maxDrawdown) maxDrawdown = dd;

    calendar.push({
      date: tradeDate,
      pct: dayPct,
      trades,
      mode: dayPct >= 0 ? '主线进攻' : '风控止损'
    });
  }

  return {
    periodDays: calendar.length,
    totalReturnPct: Number(((equity - 1) * 100).toFixed(2)),
    winRatePct: activeDays ? Number(((winDays / activeDays) * 100).toFixed(1)) : 0,
    maxDrawdownPct: Number(maxDrawdown.toFixed(2)),
    activeDays,
    ruleSummary,
    calendar
  };
}
