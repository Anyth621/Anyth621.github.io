// L0: Universal A-share trading rules & shared display helpers.
// NOT a standalone strategy logic. Imported by L1, L2, and all future logics.
// Strict isolation: L1 and L2 must NEVER import from each other — only from L0.

export const L0_RULES = {
  id: 'L0',
  name: 'A股通用交易规则',
  tPlusOne: true,
  maxTotalPosition: 1.0,
  boardLot: 100,
  slippageRate: 0.001,
  commissionRate: 0.00025,
  minCommissionYuan: 5,
  stampDutyRate: 0.0005,
  forbidLimitUpBuy: true,
  forbidLimitDownSell: true,
  forbidSuspended: true,
  forbidStOrDelisting: true,
  forbidSameDayRebuy: true
};

export function getWclTier(score) {
  if (score >= 95) return { key: 'legendary', label: '传说首选', color: '#ff8000', stars: 5 };
  if (score >= 75) return { key: 'epic', label: '史诗优先', color: '#a335ee', stars: 4 };
  if (score >= 55) return { key: 'rare', label: '精良关注', color: '#0070ff', stars: 3 };
  if (score >= 35) return { key: 'uncommon', label: '优秀观察', color: '#1eff00', stars: 2 };
  return { key: 'common', label: '暂不介入', color: '#888888', stars: 1 };
}

export function getPriceLimits(prevClose, code = '') {
  const ratio = code.startsWith('30') || code.startsWith('68') ? 0.20 : 0.10;
  return {
    up: Number((prevClose * (1 + ratio)).toFixed(2)),
    down: Number((prevClose * (1 - ratio)).toFixed(2))
  };
}

export function isAtLimitUp(price, prevClose, code = '') {
  return price >= getPriceLimits(prevClose, code).up - 0.011;
}

export function isAtLimitDown(price, prevClose, code = '') {
  return price <= getPriceLimits(prevClose, code).down + 0.011;
}

export function isTradable(bar) {
  return Boolean(bar && bar.open > 0 && bar.close > 0 && bar.volume > 0);
}

export function isForbiddenName(name = '') {
  return name.includes('ST') || name.includes('退');
}

export function roundToBoardLot(budget, unitPrice) {
  if (!unitPrice || unitPrice <= 0 || budget <= 0) return 0;
  return Math.floor(budget / unitPrice / L0_RULES.boardLot) * L0_RULES.boardLot;
}

export function calcBuyCost(shares, price) {
  const gross = shares * price * (1 + L0_RULES.slippageRate);
  const comm = Math.max(L0_RULES.minCommissionYuan, gross * L0_RULES.commissionRate);
  return gross + comm;
}

export function calcSellProceeds(shares, price) {
  const gross = shares * price * (1 - L0_RULES.slippageRate);
  const comm = Math.max(L0_RULES.minCommissionYuan, gross * L0_RULES.commissionRate);
  const stamp = gross * L0_RULES.stampDutyRate;
  return gross - comm - stamp;
}
