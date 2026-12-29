// L3 (主线猎手) quantitative scoring: Strictly isolated from L1/L2 (imports only L0 + indicators).
// Focuses on: Mainline Leaders (35) + Multi-wave Identity (25) + Cross-theme Resonance (20)
// + Intraday T/Elasticity (10) + Tight Stop Discipline & Liquidity (10).
// Covers both Mainboard (10%) and ChiNext/STAR (20%) elastic pioneers.

import { countConsecutiveLimitUps } from './indicators.mjs';
import { getWclTier } from './l0_rules.mjs';

export function scoreStockL3At(stock, idx, mainlineInfo = null, matchedMainlines = []) {
  const kl = stock.klines;
  if (!kl || idx < 20 || idx >= kl.length) return null;

  const cur = kl[idx];
  const prev = kl[idx - 1];
  const win20 = kl.slice(idx - 19, idx + 1);
  const win30 = kl.slice(Math.max(0, idx - 29), idx + 1);
  const high20 = Math.max(...win20.map((x) => x.high));
  const low30 = Math.min(...win30.map((x) => x.low));
  const gain30Pct = low30 > 0 ? ((cur.close - low30) / low30) * 100 : 0;
  const amountYi = (cur.amount || 0) / 1e8;
  const limitUps = countConsecutiveLimitUps(kl, idx, stock.code);
  const is20cm = stock.code.startsWith('30') || stock.code.startsWith('68');
  const range = cur.high - cur.low;
  const closePos = range > 0 ? (cur.close - cur.low) / range : (cur.pct >= 0 ? 1 : 0);
  const selectReasons = [];
  let spaceTag = '主线波段';

  // 1. Mainline Leader & Stage (0-35)
  let mainlineLeader = 8;
  if (mainlineInfo) {
    if (mainlineInfo.stage === '大幅退潮' || mainlineInfo.stage === '退潮预警') {
      mainlineLeader = 4;
      selectReasons.push(`退潮主线警惕:${mainlineInfo.name}`);
    } else if (mainlineInfo.role === '退潮') {
      mainlineLeader = 8;
      selectReasons.push(`主线回调观察:${mainlineInfo.name}`);
    } else {
      mainlineLeader = 22;
      if (mainlineInfo.stage === '高潮主升' || mainlineInfo.stage === '主升发酵') mainlineLeader += 6;
      else if (mainlineInfo.stage === '主升/强化' || mainlineInfo.stage === '老主线复辟') mainlineLeader += 4;
      if (mainlineInfo.role === '总龙头') {
        mainlineLeader += 7;
        selectReasons.push(`主线总龙:${mainlineInfo.name}`);
        spaceTag = '主线总龙加速';
      } else if (mainlineInfo.role === '核心龙头') {
        mainlineLeader += 5;
        selectReasons.push(`主线核心:${mainlineInfo.name}`);
        spaceTag = '主线核心主升';
      } else if (mainlineInfo.role === '前排补涨') {
        mainlineLeader += 4;
        selectReasons.push(`前排先锋:${mainlineInfo.name}`);
        spaceTag = '前排先锋';
      } else {
        selectReasons.push(`主线跟随:${mainlineInfo.name}`);
      }
    }
  } else {
    // Historical backtest fallback (no live L0 mainline cache): infer leader strength from objective price/volume structure
    const maBullProxy = cur.ma5 && cur.ma10 && cur.ma20 && cur.ma5 > cur.ma10 && cur.ma10 >= cur.ma20 * 0.99;
    if (limitUps >= 3) {
      mainlineLeader = 30;
      selectReasons.push(`${limitUps}连板辨识度龙头`);
      spaceTag = '主线总龙加速';
    } else if (limitUps === 2) {
      mainlineLeader = 26;
      selectReasons.push('2连板辨识度先锋');
      spaceTag = '主线核心主升';
    } else if (limitUps === 1 && gain30Pct >= 20) {
      mainlineLeader = 22;
      selectReasons.push('主升趋势首板/反包');
      spaceTag = '前排先锋';
    } else if (limitUps === 1) {
      mainlineLeader = 18;
      selectReasons.push('首板启动先锋');
    } else if (maBullProxy && gain30Pct >= 30 && amountYi >= 5 && cur.pct >= 0) {
      mainlineLeader = 21;
      selectReasons.push('趋势容量核心');
      spaceTag = '主线核心主升';
    } else if (maBullProxy && gain30Pct >= 15 && amountYi >= 3) {
      mainlineLeader = 16;
    }
  }
  mainlineLeader = Math.max(0, Math.min(35, mainlineLeader));

  // 2. Multi-wave Identity & Trend Pullback (0-25)
  let multiWaveIdentity = 4;
  const maBull = cur.ma5 && cur.ma10 && cur.ma20 && cur.ma5 > cur.ma10 && cur.ma10 >= cur.ma20 * 0.99;
  const nearMa5 = cur.ma5 && cur.low <= cur.ma5 * 1.02 && cur.close >= cur.ma5 * 0.985;
  if (gain30Pct >= 25 && gain30Pct <= 130) {
    multiWaveIdentity += 10;
    selectReasons.push(`近30日强势+${gain30Pct.toFixed(0)}%`);
  } else if (gain30Pct >= 12) {
    multiWaveIdentity += 6;
  }
  if (limitUps >= 2) {
    multiWaveIdentity += 8;
    selectReasons.push(`${limitUps}连板主升`);
  } else if (limitUps === 1) {
    multiWaveIdentity += 6;
    selectReasons.push('首板启动/反包');
  } else if (maBull && nearMa5 && cur.pct >= -2.5) {
    multiWaveIdentity += 9;
    selectReasons.push('老龙头回踩MA5二波确认');
    if (spaceTag === '主线波段') spaceTag = '二波低吸确认';
  } else if (maBull && cur.close > prev.close) {
    multiWaveIdentity += 5;
  }
  multiWaveIdentity = Math.max(0, Math.min(25, multiWaveIdentity));

  // 3. Cross-theme Resonance (0-20)
  let crossThemeResonance = 4;
  const mlCount = Array.isArray(matchedMainlines) ? matchedMainlines.length : (mainlineInfo ? 1 : 0);
  if (mlCount >= 3) {
    crossThemeResonance = 20;
    selectReasons.unshift(`${mlCount}主线超级共振`);
  } else if (mlCount === 2) {
    crossThemeResonance = 16;
    selectReasons.unshift(`双主线共振:${matchedMainlines.join('/')}`);
  } else if (mlCount === 1) {
    crossThemeResonance = 10;
  } else if (!mainlineInfo) {
    // Historical backtest fallback: proxy active capital resonance using turnover/amount/elasticity
    if (is20cm && cur.pct >= 12) {
      crossThemeResonance = 14;
      selectReasons.push('20cm弹性先锋');
    } else if (amountYi >= 12 && cur.pct >= 5 && closePos >= 0.72) {
      crossThemeResonance = 13;
    } else if (amountYi >= 6 && cur.pct >= 3) {
      crossThemeResonance = 10;
    } else if (cur.pct >= 0 && cur.close >= (cur.ma5 || 0)) {
      crossThemeResonance = 7;
    }
  } else if (is20cm && cur.pct >= 12) {
    crossThemeResonance = 10;
    selectReasons.push('20cm弹性先锋');
  }

  // 4. Intraday Elasticity & T+0/T+1 Liquidity (0-10)
  let t0Arbitrage = 3;
  const amp = cur.amplitude || (prev.close > 0 ? ((cur.high - cur.low) / prev.close) * 100 : 0);
  if (amp >= 5 && amp <= 16) t0Arbitrage += 4;
  else if (amp > 16) t0Arbitrage += 2;
  if (closePos >= 0.72) t0Arbitrage += 3;
  else if (closePos < 0.35 && limitUps === 0) t0Arbitrage -= 2;
  if (is20cm && cur.pct >= 8) t0Arbitrage += 1;
  t0Arbitrage = Math.max(0, Math.min(10, t0Arbitrage));

  // 5. Tight Stop Discipline & Capacity Filter (0-10)
  let strictStopDiscipline = 4;
  if (amountYi >= 4 && amountYi <= 90) strictStopDiscipline += 4;
  else if (amountYi >= 2) strictStopDiscipline += 2;
  if (cur.turnover > 0 && cur.turnover <= 45) strictStopDiscipline += 2;
  else if (cur.turnover > 55) strictStopDiscipline -= 2;
  if (cur.pct <= -6.0) strictStopDiscipline = Math.max(0, strictStopDiscipline - 3);
  strictStopDiscipline = Math.max(0, Math.min(10, strictStopDiscipline));

  const totalScore = Math.max(10, Math.min(99, Math.round(mainlineLeader + multiWaveIdentity + crossThemeResonance + t0Arbitrage + strictStopDiscipline)));
  const tieBreaker = Number((closePos * 8 + (mlCount * 3) + Math.min(5, amountYi * 0.1)).toFixed(3));
  const tier = getWclTier(totalScore);

  const sweetSpot = Number((limitUps >= 1 ? cur.close * 0.98 : Math.min(cur.close * 0.99, Math.max(cur.ma5 || cur.close * 0.96, cur.close * 0.955))).toFixed(2));
  const confirmPrice = Number((limitUps >= 1 ? cur.close * 1.032 : Math.max(cur.close * 1.028, high20 * 1.002)).toFixed(2));
  // L3 signature: ultra-tight -4.5% ~ -5.0% stop discipline!
  const stopLoss = Number(Math.max(cur.close * 0.92, sweetSpot * 0.952).toFixed(2));
  const resistance = Number((Math.max(high20 * 1.06, cur.close * 1.12)).toFixed(2));
  const resistancePct = Number((((resistance - cur.close) / cur.close) * 100).toFixed(1));
  const predictedSpacePct = Number(Math.min(45, Math.max(10, (totalScore - 40) * 0.55 + (is20cm ? 6 : 0))).toFixed(1));

  const exitConditions = [
    `试错铁律：跌破 ${stopLoss}（约-4.8%）果断截断亏损，绝不扛单`,
    '主线高潮退潮/龙头负反馈时兑现切换；仓位空余时可切换可转债/ETF做T+0套利'
  ];

  return {
    code: stock.code,
    name: stock.name,
    industry: stock.industry || '热点主线',
    floatCapYi: stock.floatCapYi || 0,
    logicId: 'L3',
    score: totalScore,
    tieBreaker,
    breakdown: { mainlineLeader, multiWaveIdentity, crossThemeResonance, t0Arbitrage, strictStopDiscipline },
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
