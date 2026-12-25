// Point-in-time evolving logic scorers (ZERO future review or future knowledge leakage!)
// Starts from a base version 3 months ago and strictly unlocks each insight ONLY AFTER its actual date.

import { countConsecutiveLimitUps, isMainBoard } from './indicators.mjs';
import { scoreStockL1At, getWclTier } from './scoring.mjs';
import { scoreStockL2At } from './scoring_l2.mjs';

export const L1_EVOLUTION = [
  { version: 'v0.6 基础版', from: '2026-09-01', to: '2026-12-05', summary: '基础短线强势周期模型：均线多头 + 连板/放量突破 + 换手弹性（尚未引入12月复盘结论与席位联动剔除）' },
  { version: 'v0.8 分歧缩圈', from: '2026-12-06', to: '2026-12-09', summary: '吸收 12/06–12/09 复盘：加入分歧缩圈低吸、5日线趋势容错与控异动穿越偏好' },
  { version: 'v0.9 席位风控', from: '2026-12-10', to: '2026-12-15', summary: '吸收 12/10–12/15 复盘：加入历史当日龙虎榜净买席位溢价、首阴减仓与量化多杀多防守' },
  { version: 'v1.0 终版', from: '2026-12-16', to: '2099-12-31', summary: '吸收 12/16 复盘：完整纳入新旧周期跷跷板回避与联动出货剔除，与当前实盘 L1 拔神完全一致' }
];

export const L2_EVOLUTION = [
  { version: 'v0.6 基础版', from: '2026-09-01', to: '2026-11-23', summary: '基础主板双金叉模型：仅做沪深主板 + RSI/KDJ 双金叉 + 基础一进二确认' },
  { version: 'v0.8 冲板未离场', from: '2026-11-24', to: '2026-12-13', summary: '吸收 11/24 荣联科技 & 12/09 一鸣股份实盘：新增“一进二冲板失败主力未离场”洗盘低吸模式' },
  { version: 'v0.9 倍仓降本', from: '2026-12-14', to: '2026-12-15', summary: '吸收 12/14–12/15 国光电器实盘：新增“符合预期回撤未破位倍仓摊低成本”仓位纪律' },
  { version: 'v1.0 终版', from: '2026-12-16', to: '2099-12-31', summary: '完整纳入无主线时的 EXPMA(MA1/2/3顺上 + 距MA4大空间) 安全波段，与当前实盘 L2 小小完全一致' }
];

export function getLogicVersionAt(logicId, date) {
  const list = logicId === 'L1' ? L1_EVOLUTION : L2_EVOLUTION;
  return list.find((v) => date >= v.from && date <= v.to) || list[0];
}

// Point-in-time L1 scorer: strictly uses only rules & LHB data known on `date`
export function scoreL1PointInTime(stock, idx, pitLhbInfo = null) {
  const cur = stock.klines[idx];
  if (!cur) return null;
  const date = cur.date;

  // From 2026-12-16 onward, exact final v1.0 logic
  if (date >= '2026-12-16') {
    const res = scoreStockL1At(stock, idx, pitLhbInfo);
    if (res) res.logicVersion = 'v1.0 终版';
    return res;
  }

  // Earlier dates: base & intermediate versions without future December review insights
  if (idx < 20) return null;
  const prev = stock.klines[idx - 1];
  const high20 = Math.max(...stock.klines.slice(idx - 19, idx + 1).map((x) => x.high));
  const limitUps = countConsecutiveLimitUps(stock.klines, idx, stock.code);
  const amountYi = cur.amount / 1e8;

  let score = 20;
  if (limitUps >= 2) score += 22;
  else if (limitUps === 1) score += 15;
  else if (cur.pct >= 4) score += 8;

  if (cur.ma5 && cur.ma10 && cur.ma20 && cur.ma5 > cur.ma10 && cur.ma10 > cur.ma20) score += 14;
  if (cur.ma5 && cur.close >= cur.ma5) score += 8;
  if (cur.close >= high20 * 0.96) score += 7;
  if (cur.turnover >= 5 && cur.turnover <= 35) score += 8;
  if (cur.dif > cur.dea && cur.macd > 0) score += 6;
  if (amountYi >= 4 && amountYi <= 80) score += 5;
  if (cur.pct <= -6) score -= 12;

  let ver = 'v0.6 基础版';
  if (date >= '2026-12-06') {
    ver = 'v0.8 分歧缩圈';
    // 12/06-12/09 insight: trend resilience on pullback near MA5
    if (cur.ma5 && cur.close >= cur.ma5 && prev.pct < 0 && cur.pct > 0) score += 6;
  }
  if (date >= '2026-12-10') {
    ver = 'v0.9 席位风控';
    if (pitLhbInfo && pitLhbInfo.netAmtWan > 0) score += 8;
    if (pitLhbInfo && pitLhbInfo.netAmtWan < -3000) score -= 8;
  }

  score = Math.max(0, Math.min(98, Math.round(score)));
  return {
    code: stock.code,
    name: stock.name,
    score,
    logicVersion: ver,
    spaceTag: limitUps >= 2 ? '连板加速' : limitUps === 1 ? '首板突破' : '趋势跟踪',
    tier: getWclTier(score)
  };
}

// Point-in-time L2 scorer: strictly mainboard, unlocks new patterns ONLY on/after their real dates
export function scoreL2PointInTime(stock, idx) {
  if (!isMainBoard(stock.code)) return null;
  const cur = stock.klines[idx];
  if (!cur || idx < 20) return null;
  const date = cur.date;

  // From 2026-12-16 onward, exact final v1.0 logic
  if (date >= '2026-12-16') {
    const res = scoreStockL2At(stock, idx);
    if (res) res.logicVersion = 'v1.0 终版';
    return res;
  }

  const prev = stock.klines[idx - 1];
  const prev2 = stock.klines[idx - 2];
  const limitUps = countConsecutiveLimitUps(stock.klines, idx, stock.code);
  const kdjCross = (cur.k > cur.d && prev.k <= prev.d) || (prev.k > prev.d && prev2.k <= prev2.d && cur.k >= cur.d);
  const rsiCross = (cur.rsi6 > cur.rsi12 && prev.rsi6 <= prev.rsi12) || (prev.rsi6 > prev.rsi12 && prev2.rsi6 <= prev2.rsi12 && cur.rsi6 >= cur.rsi12);
  const bothBull = cur.k > cur.d && cur.rsi6 > cur.rsi12;

  let score = 20;
  let tag = '主板双金叉';
  if (kdjCross && rsiCross) score += 22;
  else if ((kdjCross || rsiCross) && bothBull) score += 16;
  else if (bothBull) score += 10;

  if (cur.macd <= 0 && cur.macd >= prev.macd) score += 10;
  else if (cur.macd > 0) score += 5;

  if (limitUps === 2) { score += 18; tag = '一进二确认'; }
  else if (limitUps === 1) { score += 14; tag = '首板预演'; }
  else if (cur.pct >= 3 && cur.close >= cur.open) score += 8;

  if (cur.turnover >= 4 && cur.turnover <= 32) score += 7;
  if (cur.pct <= -6) score -= 12;

  let ver = 'v0.6 基础版';
  // Unlock failed 1-to-2 chip-lock pattern ONLY from 2026-11-24 onward
  if (date >= '2026-11-24') {
    ver = date >= '2026-12-14' ? 'v0.9 倍仓降本' : 'v0.8 冲板未离场';
    const failed1to2 =
      prev.pct >= 9.6 && cur.high >= prev.close * 1.065 && cur.pct < 9.5 && cur.close >= prev.open * 0.99 && cur.turnover <= 42;
    if (failed1to2) {
      score += 18;
      tag = '冲板未离场低吸';
    }
  }

  score = Math.max(0, Math.min(98, Math.round(score)));
  return {
    code: stock.code,
    name: stock.name,
    score,
    logicVersion: ver,
    spaceTag: tag,
    tier: getWclTier(score)
  };
}
