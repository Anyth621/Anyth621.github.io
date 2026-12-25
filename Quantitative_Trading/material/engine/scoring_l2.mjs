// L2 (小小) v1.0.00 定版 quantitative scoring: Mainboard-only, RSI+KDJ double golden cross (non-positive MACD preferred),
// Failed 1-to-2 limit-up with intact chip retention, L0 mainline resonance, and EXPMA (MA1/2/3 ascending, room to MA4) swing setup.

import { countConsecutiveLimitUps, isMainBoard } from './indicators.mjs';
import { getWclTier } from './l0_rules.mjs';

export function scoreStockL2At(stock, idx, mainlineInfo = null) {
  if (!isMainBoard(stock.code)) return null;
  const kl = stock.klines;
  if (!kl || idx < 20 || idx >= kl.length) return null;

  const cur = kl[idx];
  const prev = kl[idx - 1];
  const prev2 = kl[idx - 2];
  const win20 = kl.slice(idx - 19, idx + 1);
  const high20 = Math.max(...win20.map((x) => x.high));
  const avgVol5 = kl.slice(Math.max(0, idx - 5), idx).reduce((a, b) => a + b.volume, 0) / Math.min(5, idx) || cur.volume;
  const volRatio = cur.volume / (avgVol5 || 1);
  const range = cur.high - cur.low;
  const closePos = range > 0 ? (cur.close - cur.low) / range : (cur.pct >= 0 ? 1 : 0);
  const amountYi = cur.amount / 1e8;
  const limitUps = countConsecutiveLimitUps(kl, idx, stock.code);
  const prevRange = prev.high - prev.low;
  const prevClosePos = prevRange > 0 ? (prev.close - prev.low) / prevRange : 0.5;
  const isDistributionTrap = closePos < 0.42 && prevClosePos < 0.42 && limitUps === 0;
  const expmaSlopeUp = cur.expma1 > prev.expma1 && cur.expma2 >= prev.expma2;
  const selectReasons = [];

  // 1. RSI + KDJ Double Golden Cross & MACD odds (0-28)
  let crossScore = 4;
  const kdjCrossRecent =
    (cur.k > cur.d && prev.k <= prev.d) ||
    (prev.k > prev.d && prev2.k <= prev2.d && cur.k >= cur.d);
  const rsiCrossRecent =
    (cur.rsi6 > cur.rsi12 && prev.rsi6 <= prev.rsi12) ||
    (prev.rsi6 > prev.rsi12 && prev2.rsi6 <= prev2.rsi12 && cur.rsi6 >= cur.rsi12);
  const bothBull = cur.k > cur.d && cur.rsi6 > cur.rsi12;

  if (kdjCrossRecent && rsiCrossRecent) {
    crossScore += 16;
    selectReasons.push('RSI+KDJ双金叉共振');
  } else if ((kdjCrossRecent || rsiCrossRecent) && bothBull) {
    crossScore += 13;
    selectReasons.push('双指标金叉延续');
  } else if (bothBull) {
    crossScore += 9;
    selectReasons.push('RSI/KDJ多头区间');
  }

  // MACD non-positive preferred (higher odds), positive also allowed
  if (cur.macd <= 0 && cur.macd >= prev.macd) {
    crossScore += 8;
    selectReasons.push('负MACD拐头高赔率');
  } else if (cur.macd <= 0) {
    crossScore += 5;
  } else if (cur.macd > 0 && cur.dif >= cur.dea) {
    crossScore += 4;
  }
  crossScore = Math.max(0, Math.min(28, crossScore));

  // 2. Pattern: Mainboard 1-to-2 OR Failed 1-to-2 with chip retention (calibrated with 11/24 荣联科技, 12/09 一鸣, 12/14 国光)
  let patternScore = 6;
  const failed1to2ChipLock =
    prev.pct >= 9.5 &&
    cur.high >= prev.close * 1.045 &&
    cur.pct < 9.5 &&
    cur.close >= prev.open * 0.97 &&
    cur.turnover <= 42;
  const washingAfterFail =
    prev2.pct >= 9.5 &&
    prev.high >= prev2.close * 1.045 &&
    prev.pct < 9.5 &&
    cur.close >= prev.low * 0.985 &&
    cur.pct > -4.5;

  const isQuasiDiTian =
    prev && cur.low <= prev.close * 0.955 && cur.close >= prev.close * 1.03 && closePos >= 0.72;
  let spaceTag = '主板波段';
  if (isQuasiDiTian) {
    patternScore += 24;
    selectReasons.push('分歧长下影准地天强承接');
    spaceTag = '准地天反包';
  } else if (failed1to2ChipLock) {
    patternScore += 23; // Mode B mainline chip-lock priority
    selectReasons.push('一进二冲板失败主力未离场');
    spaceTag = '冲板洗盘低吸';
  } else if (washingAfterFail) {
    patternScore += 19;
    selectReasons.push('冲板失败后洗盘吸筹承接');
    spaceTag = '吸筹反包';
  } else if (limitUps >= 3) {
    patternScore += 20; // Mainline 3+ board leader continuation
    selectReasons.push(`${limitUps}连板主线核心`);
    spaceTag = '连板核心趋势';
  } else if (limitUps === 2) {
    patternScore += 21; // Mode A mainline 1-to-2 priority
    selectReasons.push('主板一进二确认');
    spaceTag = '一进二主升';
  } else if (limitUps === 1) {
    patternScore += 15;
    selectReasons.push('主板首板(明日一进二备选)');
    spaceTag = '一进二预演';
  } else if (cur.pct >= 3 && cur.close >= cur.expma1) {
    patternScore += 11;
    selectReasons.push('沿均线强趋势延续');
  } else if (cur.pct >= 3 && cur.close >= cur.open && closePos >= 0.7) {
    patternScore += 8;
  }
  patternScore = Math.max(0, Math.min(29, patternScore));

  // 3. EXPMA (MA1=5, MA2=10, MA3=20, MA4=60) ascending & headroom to MA4 (prune MA4-overhead trap <4%)
  let expmaScore = 4;
  const e1 = cur.expma1;
  const e2 = cur.expma2;
  const e3 = cur.expma3;
  const e4 = cur.expma4;
  const ma123Up = e1 > e2 && e2 >= e3 * 0.992;
  const distToMa4Pct = ((e4 - cur.close) / cur.close) * 100;

  if (ma123Up && expmaSlopeUp && distToMa4Pct >= 6 && distToMa4Pct <= 28) {
    expmaScore += 18;
    selectReasons.push(`EXPMA顺上加速·距MA4+${distToMa4Pct.toFixed(1)}%`);
    if (spaceTag === '主板波段') spaceTag = 'EXPMA顺上波段';
  } else if (distToMa4Pct > 0 && distToMa4Pct < 4.0 && limitUps === 0 && !failed1to2ChipLock) {
    expmaScore -= 5; // High-failure factor: buying right beneath MA4 resistance ceiling
  } else if (ma123Up && expmaSlopeUp && cur.close >= e4) {
    expmaScore += 14;
    selectReasons.push('站稳EXPMA-MA4多头');
  } else if (e1 > e2 && expmaSlopeUp) {
    expmaScore += 8;
  } else if (!expmaSlopeUp && limitUps === 0 && !failed1to2ChipLock) {
    expmaScore -= 4; // Prune flat/down-sloping EXPMA weak bounce
  }
  if (isDistributionTrap && !failed1to2ChipLock) expmaScore -= 8; // Prune consecutive upper-shadow distribution
  expmaScore = Math.max(-4, Math.min(22, expmaScore));

  // 4. Chip stability, VolRatio confirmation & CloseStrength (guard missing turnover === 0)
  let tScore = 4;
  if (cur.turnover > 0) {
    if (limitUps >= 1 && cur.turnover <= 12) tScore += 7;
    else if (cur.turnover >= 4 && cur.turnover <= 30) tScore += 5;
    else if (cur.turnover > 45) tScore -= 5;
  } else if (limitUps >= 1 || isQuasiDiTian) {
    tScore += 4;
  }
  if (volRatio >= 1.1 && volRatio <= 3.0) {
    tScore += 4;
    selectReasons.push('温和放量确认');
  } else if (volRatio < 0.78 && limitUps === 0 && !failed1to2ChipLock) {
    tScore -= 5; // Prune low-volume fake golden cross
  }
  if (closePos >= 0.72 || failed1to2ChipLock || isQuasiDiTian) tScore += 2;
  else if (closePos < 0.35 && !failed1to2ChipLock && !isQuasiDiTian) tScore -= 5; // Prune upper-shadow rejection
  if (cur.j > 94 && limitUps === 0 && !failed1to2ChipLock && !isQuasiDiTian) tScore -= 5; // Prune KDJ short-term overbought
  tScore = Math.max(0, Math.min(16, tScore));

  // 5. Mainboard liquidity & risk filter (0-10)
  let mbScore = 4;
  if (amountYi >= 3 && amountYi <= 55) mbScore += 4;
  if (cur.pct > -6.5) mbScore += 2;
  else mbScore = Math.max(0, mbScore - 4);
  mbScore = Math.max(0, Math.min(10, mbScore));

  // L2 (小小) Mainline Understanding: Mainboard-only Mode A/B embraces both active & revival mainlines (+5),
  // penalizes retreat (-6 / -3), and switches cleanly to Mode C EXPMA swing when outside mainlines
  let mlDelta = 0;
  if (mainlineInfo) {
    if (mainlineInfo.stage === '大幅退潮' || mainlineInfo.stage === '退潮预警') {
      mlDelta = -6;
      selectReasons.unshift(`退潮主线警惕:${mainlineInfo.name}`);
    } else if (mainlineInfo.role === '退潮') {
      mlDelta = -3;
      selectReasons.unshift(`主线掉队/退潮:${mainlineInfo.name}`);
    } else {
      mlDelta = 5;
      selectReasons.unshift(`主线共振(模式A/B):${mainlineInfo.name}`);
    }
  } else if (ma123Up && expmaSlopeUp && distToMa4Pct >= 6 && distToMa4Pct <= 28) {
    selectReasons.unshift('模式C·无主线安全波段');
  }

  const totalScore = Math.max(10, Math.min(99, Math.round(crossScore + patternScore + expmaScore + tScore + mbScore + mlDelta)));
  const tieBreaker = Number((closePos * 10 + Math.min(6, volRatio * 2) - Math.min(5, cur.turnover * 0.05)).toFixed(3));
  const tier = getWclTier(totalScore);

  // Refined Actionable Price Levels (甜点 / 确认 / 止损 / 压力 / 预测空间)
  // - 准地天/冲板未离场/强势分歧标：允许深水回踩 -4.5% ~ -5.5% 至 EXPMA1/2 支撑作为黄金甜点低吸位
  // - 正常趋势/一进二标：甜点位于 EXPMA1 支撑附近，止损严格设在甜点下方且守住 EXPMA3
  const e1v = cur.expma1 || cur.close * 0.96;
  const e2v = cur.expma2 || cur.close * 0.94;
  const e3v = cur.expma3 || cur.close * 0.91;
  let sweetBase;
  if (isQuasiDiTian || failed1to2ChipLock) {
    sweetBase = Math.max(cur.close * 0.945, Math.min(cur.close * 0.985, (e1v + e2v) / 2));
  } else if (limitUps >= 1) {
    sweetBase = Math.max(cur.close * 0.965, Math.min(cur.close * 1.015, cur.close * 0.985));
  } else {
    sweetBase = Math.max(cur.close * 0.955, Math.min(cur.close * 0.99, e1v * 1.005));
  }
  const sweetSpot = Number(sweetBase.toFixed(2));
  const confirmPrice = Number((limitUps >= 1 ? cur.close * 1.032 : Math.max(cur.close * 1.028, high20 * 1.002)).toFixed(2));
  const stopLoss = Number(Math.min(sweetSpot * 0.955, Math.max(e3v * 0.975, cur.close * 0.91)).toFixed(2));
  const resistance = Number((distToMa4Pct >= 4 && distToMa4Pct <= 30 ? e4 : Math.max(high20 * 1.045, cur.close * 1.075)).toFixed(2));
  const resistancePct = Number((((resistance - cur.close) / cur.close) * 100).toFixed(1));
  const predictedSpacePct = Number(
    Math.min(32, Math.max(7.5, distToMa4Pct >= 6 && distToMa4Pct <= 28 ? distToMa4Pct : (totalScore - 42) * 0.4 + 6)).toFixed(1)
  );

  const exitConditions = [
    limitUps >= 1 || failed1to2ChipLock
      ? '爆量炸板/换手≥45%封不住或高位天量滞涨(换手≥48%)果断板砸兑现；高位跌停次日低开无修复早盘锁利'
      : `EXPMA波段做到站上MA4(${e4.toFixed(2)})失败为止；浮盈≥12%后回撤破5日线或触及保本线(+3.5%)移动止盈`,
    `不合预期跌破 ${stopLoss}（开盘-4.0%/收盘-4.5%或大阴破5日线）严格止损；符合预期未破EXPMA2可倍仓做T`
  ];

  return {
    code: stock.code,
    name: stock.name,
    industry: stock.industry || '沪深主板',
    floatCapYi: stock.floatCapYi || 0,
    logicId: 'L2',
    score: totalScore,
    tieBreaker,
    breakdown: { crossScore, patternScore, expmaScore, tScore, mbScore },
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
    selectReasons: selectReasons.slice(0, 4),
    exitConditions,
    lhbInfo: null,
    date: cur.date
  };
}
