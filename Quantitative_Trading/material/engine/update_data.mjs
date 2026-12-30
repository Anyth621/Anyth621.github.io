// Main data update pipeline for "小小复盘"
// Deterministic in non-trading hours + atomic writes (prevents blank page on refresh)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  fetchMarketSnapshot,
  fetchRecentLhb,
  fetchTopActiveCandidates,
  fetchMainlineMarketSurgers,
  findConceptBoardCode,
  fetchConceptBoardLeaders,
  fetchStockKline,
  fetchStockMeta,
  fetchLiveQuotesBatch
} from './eastmoney.mjs';
import { enrichIndicators } from './indicators.mjs';
import { scoreStockL1At } from './scoring.mjs';
import { scoreStockL2At } from './scoring_l2.mjs';
import { scoreStockL3At } from './scoring_l3.mjs';
import { simulateL1Bashen } from './sim_l1_bashen.mjs';
import { simulateL2Xiaoxiao } from './sim_l2_xiaoxiao.mjs';
import { simulateL3Hunter } from './sim_l3_hunter.mjs';
import { detectMainlines, MAINLINE_EXTRA_WATCH } from './mainlines.mjs';
import { BROAD_MARKET_BENCHMARK_POOL, fetchHistoricalLhbByDate } from './unbiased_pool.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY_PATH = path.join(__dirname, 'logic_registry.json');
const WEB_DATA_DIR = path.join(PROJECT_ROOT, 'material', 'web', 'data');
const SNAPSHOT_DIR = path.join(WEB_DATA_DIR, 'snapshots');

const CORE_WATCHLIST = [
  { code: '002268', name: '电科网安', industry: '国产软件/网安', note: '拔神现持仓(-6.623成本)·彩田路本体' },
  { code: '002368', name: '太极股份', industry: '国产软件/信创', note: '12/23双席位拉准地天·锚定263' },
  { code: '002017', name: '东信和平', industry: '网安/数字货币', note: '12/23双席位跟拉小弟·锚定电科周期' },
  { code: '002685', name: '华东重机', industry: '算力/国产芯片', note: '紫阳东路高标·12月核心主升' },
  { code: '002642', name: '荣联科技', industry: '华为链/算力', note: '拔神&小小双逻辑跟踪标' },
  { code: '002045', name: '国光电器', industry: '消费电子/主板', note: '小小一进二失败未离场持仓做T样本' },
  { code: '605179', name: '一鸣食品', industry: '消费主板', note: '小小一进二失败吸筹反包样本' },
  { code: '002578', name: '闽发铝业', industry: '有色主板', note: '小小主板一进二样本' },
  { code: '002242', name: '九阳股份', industry: '消费/机器人', note: '双逻辑经典周期标杆' },
  { code: '000158', name: '常山北明', industry: '华为鸿蒙', note: '华为链容量中军' },
  { code: '600410', name: '华胜天成', industry: '算力/华为', note: '大周期容量趋势中军' },
  { code: '002197', name: '证通电子', industry: '算力/金融科技', note: '连板加速样本' },
  { code: '002467', name: '二六三', industry: '算力/通信', note: '电科周期伴生补涨' },
  { code: '003029', name: '吉大正元', industry: '网络安全', note: '电科周期伴生标' },
  { code: '000555', name: '神州信息', industry: '华为/信创', note: '国产替代伴生标' },
  { code: '301391', name: '卡莱特', industry: '20cm/监管试探', note: '异动监管风向标' }
];

function atomicWrite(filePath, content) {
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function isMarketClosedCN() {
  const now = new Date();
  const day = now.getDay();
  if (day === 0 || day === 6) return true;
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins < 9 * 60 + 15 || mins >= 15 * 60 + 1;
}

function calcSentiment(l1Ranked) {
  const total = l1Ranked.length || 1;
  const limitUps = l1Ranked.filter((s) => s.limitUps >= 1).length;
  const redCount = l1Ranked.filter((s) => s.pct > 0).length;
  const bigDrop = l1Ranked.filter((s) => s.pct <= -5).length;
  const avgPct = l1Ranked.reduce((a, b) => a + b.pct, 0) / total;
  const temp = Math.max(10, Math.min(95, Math.round(45 + avgPct * 5 + (limitUps / total) * 35 - (bigDrop / total) * 40)));

  let phase = '分歧缩圈';
  let advice = '聚焦1~2只核心，留足仓位做T';
  if (temp >= 75) { phase = '高潮防分歧'; advice = '持股做T为主，警惕爆量炸板兑现'; }
  else if (temp >= 58) { phase = '主升发酵'; advice = '积极围绕1~3只主线核心与一进二进攻'; }
  else if (temp <= 35) { phase = '冰点防守'; advice = '空仓逆回购 / EXPMA低位防守 / 严控回撤'; }

  return { temperature: temp, phase, advice, limitUps, redRatio: Math.round((redCount / total) * 100), bigDrop };
}

function buildPlans(latestDate, l1, l2, l3, bt1, bt2, bt3) {
  return {
    L1: {
      preMarket: {
        title: '神秘人（测试） · 盘前竞价与执行预案',
        date: latestDate,
        summary: '网安/量子铺摊子过开、高度有限，大概率轮动上板走强趋势：维持 电科网安/263/太极或东信 2-2-2 持筹（网安锁仓，4成活仓日内做T）；关注老周期（东海洋/海洋王）与新周期跷跷板回流。圣诞外围休市窗口：若普涨找强上强或弱分歧机器人核心；若大分歧，机器人先看宇树再决定是否介入。',
        focusList: l1.slice(0, 5).map((s) => ({
          code: s.code, name: s.name, score: s.score,
          action: s.limitUps >= 1 ? `关注确认位 ${s.confirmPrice}，分歧回踩 ${s.sweetSpot} 低吸` : `沿MA5甜点位 ${s.sweetSpot} 承接低吸，跌破 ${s.stopLoss} 止损`
        })),
        riskChecklist: []
      },
      postMarket: {
        title: '神秘人（测试） · 盘后验证与形态复盘',
        date: latestDate,
        summary: '12/24盘后复盘：恒宝/天融信一字，东信叠加四重BUFF开盘不及预期且反复炸板，砸盘王格局、彩田路主动加仓；高换手接力出榜且彩田路不主动卖出即可延续趋势。老周期东海洋伪三板、海洋王六天四板，留意跷跷板切换。',
        seatHighlights: []
      }
    },
    L2: {
      preMarket: {
        title: '小小 · 盘前竞价与执行预案',
        date: latestDate,
        summary: '',
        focusList: l2.slice(0, 5).map((s) => ({
          code: s.code, name: s.name, score: s.score,
          action: `${s.spaceTag} · 甜点 ${s.sweetSpot} / 确认 ${s.confirmPrice} / 止损 ${s.stopLoss}`
        })),
        riskChecklist: []
      },
      postMarket: {
        title: '小小 · 盘后验证与形态复盘',
        date: latestDate,
        summary: '',
        seatHighlights: []
      }
    },
    L3: {
      preMarket: {
        title: '主线猎手 · 盘前竞价与执行预案',
        date: latestDate,
        summary: '聚焦全主线龙头与跨题材双属性核心，严格执行极窄止损（-4.5%~-4.8%）；空余仓位或分歧等待期可关注可转债/行业ETF进行 T+0 套利。',
        focusList: (l3 || []).slice(0, 5).map((s) => ({
          code: s.code, name: s.name, score: s.score,
          action: `${s.spaceTag} · 甜点 ${s.sweetSpot} / 确认 ${s.confirmPrice} / 止损 ${s.stopLoss}`
        })),
        riskChecklist: []
      },
      postMarket: {
        title: '主线猎手 · 盘后验证与形态复盘',
        date: latestDate,
        summary: bt3 ? `近一月回测 ${bt3.recent1mReturnPct >= 0 ? '+' : ''}${bt3.recent1mReturnPct}% · 近三月 ${bt3.totalReturnPct >= 0 ? '+' : ''}${bt3.totalReturnPct}% · 胜率 ${bt3.winRatePct}% · 最大回撤 -${bt3.maxDrawdownPct}%` : '',
        seatHighlights: []
      }
    }
  };
}

function backfillTurnover(klines, floatCapYi) {
  if (!Array.isArray(klines) || !floatCapYi || floatCapYi <= 0) return;
  for (const bar of klines) {
    if (!bar.turnover && bar.close > 0 && bar.volume > 0) {
      const floatShares = (floatCapYi * 1e8) / bar.close;
      bar.turnover = Number((((bar.volume * 100) / floatShares) * 100).toFixed(2));
    }
  }
}

async function main() {
  const force = process.argv.includes('--force');
  const rescoreOnly = process.argv.includes('--rescore');
  const regRaw = fs.readFileSync(REGISTRY_PATH, 'utf8');
  const registry = JSON.parse(regRaw);
  const regHash = crypto.createHash('sha1').update(regRaw).digest('hex').slice(0, 10);

  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  const existingSnaps = fs.readdirSync(SNAPSHOT_DIR).filter((f) => f.startsWith('snapshot_') && f.endsWith('.json')).sort();
  const latestSnapFile = existingSnaps.length ? path.join(SNAPSHOT_DIR, existingSnaps[existingSnaps.length - 1]) : null;
  const fallbackSnap = latestSnapFile ? JSON.parse(fs.readFileSync(latestSnapFile, 'utf8')) : null;

  let marketIndices = rescoreOnly ? (fallbackSnap?.marketIndices || []) : await fetchMarketSnapshot();
  if (!marketIndices.length && fallbackSnap?.marketIndices?.length) marketIndices = fallbackSnap.marketIndices;
  // Never allow a hiccupping upstream API to roll latestDate backward below the latest saved snapshot!
  const apiDate = marketIndices[0]?.date || '';
  const snapDate = fallbackSnap?.latestTradeDate || '';
  const latestDate = (apiDate && snapDate)
    ? (apiDate >= snapDate ? apiDate : snapDate)
    : (apiDate || snapDate || new Date().toISOString().slice(0, 10));
  const snapPath = path.join(SNAPSHOT_DIR, `snapshot_${latestDate}.json`);

  // Non-trading-hours deterministic lock: return identical unique snapshot per trade date
  if (!force && !rescoreOnly && isMarketClosedCN() && fs.existsSync(snapPath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
      if (cached.registryHash === regHash && cached.rankings?.L1?.length > 0 && cached.rankings?.L2?.length > 0) {
        atomicWrite(path.join(WEB_DATA_DIR, 'dashboard_data.json'), JSON.stringify(cached, null, 2));
        atomicWrite(path.join(WEB_DATA_DIR, 'dashboard_data.js'), `window.DASHBOARD_DATA = ${JSON.stringify(cached)};\n`);
        console.log(`[小小复盘] 非开盘时段已命中 ${latestDate} 唯一锁定快照（结果保持一致不变）。`);
        return;
      }
    } catch { /* fall through */ }
  }

  // INTRADAY RULE (weekday 09:15-15:00):
  // Update live prices/pct/turnover & check mainlines ONLY via unified Tencent batch quotes;
  // defer full scoring/backtest/plan analysis until post-close (>= 15:01)!
  const forceAnalyze = process.argv.includes('--force-analyze');
  if (!forceAnalyze && !rescoreOnly && !isMarketClosedCN() && fallbackSnap?.rankings?.L1?.length) {
    console.log('[小小复盘] 盘中时段：批量刷新实时价格/涨跌幅与主线梯队，跳过完整打分与回测分析...');
    const liveSnap = JSON.parse(JSON.stringify(fallbackSnap));
    liveSnap.intradayLive = true;
    liveSnap.lockedNonTrading = false;
    liveSnap.generatedAt = new Date().toISOString();
    liveSnap.logics = registry.logics;
    if (marketIndices.length) liveSnap.marketIndices = marketIndices;
    const liveDate = marketIndices[0]?.date || new Date().toISOString().slice(0, 10);
    liveSnap.intradayDate = liveDate;
    liveSnap.mainlineKlines = liveSnap.mainlineKlines || {};

    // Collect ALL tracked codes (rankings, klines, mainlineKlines, MAINLINE_EXTRA_WATCH, last 2 snaps' mainlines, prevDay Top-5)
    const codeSet = new Set([
      ...MAINLINE_EXTRA_WATCH,
      ...Object.keys(liveSnap.klines || {}),
      ...Object.keys(liveSnap.mainlineKlines || {}),
      ...(liveSnap.rankings?.L1 || []).map((x) => x.code),
      ...(liveSnap.rankings?.L2 || []).map((x) => x.code),
      ...(liveSnap.prevDay?.rankings?.L1 || []).slice(0, 5).map((x) => x.code),
      ...(liveSnap.prevDay?.rankings?.L2 || []).slice(0, 5).map((x) => x.code),
    ]);
    const mlMetaMap = new Map();
    for (const r of [...(liveSnap.rankings?.L1 || []), ...(liveSnap.rankings?.L2 || []), ...(liveSnap.prevDay?.rankings?.L1 || []), ...(liveSnap.prevDay?.rankings?.L2 || [])]) {
      if (r?.code && !mlMetaMap.has(r.code) && r.name && r.name !== r.code) {
        mlMetaMap.set(r.code, { name: r.name, industry: r.industry || '', note: r.note || '' });
      }
    }
    for (const sf of existingSnaps.slice(-2)) {
      try {
        const snapObj = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, sf), 'utf8'));
        for (const ml of (snapObj?.mainlines || [])) {
          for (const m of (ml.members || [])) {
            if (m?.code) {
              codeSet.add(m.code);
              if (!mlMetaMap.has(m.code) && m.name && m.name !== m.code) {
                mlMetaMap.set(m.code, { name: m.name, industry: m.industry || '', note: '' });
              }
            }
          }
        }
      } catch { /* ignore */ }
    }

    // Backfill base K-line history for any code missing from klines & mainlineKlines (e.g. prevDay Top-5 or carried-forward members)
    const missingBase = [...codeSet].filter((c) => !liveSnap.klines?.[c]?.length && !liveSnap.mainlineKlines?.[c]?.length);
    await Promise.all(missingBase.map(async (code) => {
      try {
        const kd = await fetchStockKline(code, 45);
        if (kd?.klines?.length >= 5) {
          liveSnap.mainlineKlines[code] = kd.klines;
          if (!mlMetaMap.has(code) && kd.name && kd.name !== code) {
            mlMetaMap.set(code, { name: kd.name, industry: '', note: '' });
          }
        }
      } catch { /* skip */ }
    }));

    // Single fast unified batch live quote fetch (qt.gtimg.cn) -> guarantees 100% synchronized intradayDate across ALL stocks!
    const liveQuotes = await fetchLiveQuotesBatch([...codeSet]);
    const mergeLiveBar = (kl, q) => {
      if (!Array.isArray(kl) || !kl.length || !q?.bar) return kl;
      const base = kl.filter((b) => b.date < q.bar.date);
      base.push(q.bar);
      return enrichIndicators(base);
    };

    for (const code of codeSet) {
      const q = liveQuotes.get(code);
      if (!q) continue;
      if (!mlMetaMap.has(code) && q.name && q.name !== code) {
        mlMetaMap.set(code, { name: q.name, industry: '', note: '' });
      }
      if (liveSnap.klines?.[code]?.length) {
        liveSnap.klines[code] = mergeLiveBar(liveSnap.klines[code], q).slice(-95);
      } else if (liveSnap.mainlineKlines?.[code]?.length) {
        liveSnap.mainlineKlines[code] = mergeLiveBar(liveSnap.mainlineKlines[code], q);
      }
    }

    // Patch live close / pct / amountYi / turnover onto rankings WITHOUT changing scores, ranks, levels, plans, or backtests!
    const patchList = (arr) => (arr || []).map((item) => {
      const q = liveQuotes.get(item.code);
      if (!q?.bar) return item;
      return {
        ...item,
        close: q.bar.close,
        pct: q.bar.pct,
        amountYi: q.bar.amount ? Number((q.bar.amount / 1e8).toFixed(1)) : item.amountYi,
        turnover: q.bar.turnover > 0 ? q.bar.turnover : item.turnover,
      };
    });
    liveSnap.rankings.L1 = patchList(liveSnap.rankings.L1);
    liveSnap.rankings.L2 = patchList(liveSnap.rankings.L2);

    // Re-check mainlines ONLY using unified synchronized live K-lines (retain >= 2 trading days via fallbackSnap.mainlines)
    const mlKlineMap = { ...(liveSnap.klines || {}), ...(liveSnap.mainlineKlines || {}) };
    liveSnap.mainlines = await detectMainlines(liveSnap.rankings.L1, liveSnap.rankings.L2, mlKlineMap, mlMetaMap, fallbackSnap?.mainlines || []);

    atomicWrite(path.join(WEB_DATA_DIR, 'dashboard_data.json'), JSON.stringify(liveSnap, null, 2));
    atomicWrite(path.join(WEB_DATA_DIR, 'dashboard_data.js'), `window.DASHBOARD_DATA = ${JSON.stringify(liveSnap)};\n`);
    console.log(`[小小复盘] 盘中更新完成(${liveDate})：批量同步 ${liveQuotes.size} 只实时行情与 ${liveSnap.mainlines.length} 条主线（完整分析留待盘后执行）。`);
    return;
  }

  let lhbMap = new Map();
  let universe = [];

  if (!rescoreOnly) {
    console.log('[小小复盘] 正在拉取最新 A 股真实行情与龙虎榜...');
    const [fetchedLhb, liveCandidates] = await Promise.all([fetchRecentLhb(7), fetchTopActiveCandidates(22)]);
    lhbMap = fetchedLhb;

    const mergedMap = new Map();
    for (const item of CORE_WATCHLIST) mergedMap.set(item.code, item);
    for (const item of liveCandidates) {
      if (!mergedMap.has(item.code)) mergedMap.set(item.code, item);
    }
    const pool = [...mergedMap.values()].sort((a, b) => a.code.localeCompare(b.code)).slice(0, 36);

    const prevMeta = new Map();
    for (const r of [...(fallbackSnap?.rankings?.L1 || []), ...(fallbackSnap?.rankings?.L2 || [])]) {
      if (!prevMeta.has(r.code)) prevMeta.set(r.code, r);
      if (r.lhbInfo && !lhbMap.has(r.code)) lhbMap.set(r.code, r.lhbInfo);
    }

    for (const item of pool) {
      try {
        const kData = await fetchStockKline(item.code, 100);
        if (!kData || kData.klines.length < 25) continue;
        const old = prevMeta.get(item.code) || {};
        const floatCapYi = kData.floatCapYi || item.floatCapYi || old.floatCapYi || 0;
        backfillTurnover(kData.klines, floatCapYi);
        universe.push({
          ...kData,
          name: kData.name !== kData.code ? kData.name : (item.name || old.name || kData.code),
          industry: item.industry || old.industry || '热点主线',
          floatCapYi,
          note: item.note || old.note || ''
        });
      } catch { /* skip */ }
    }
  }

  // Fallback to local snapshot K-lines when rescoring rules or when upstream rate-limits
  if (universe.length < 8 && fallbackSnap?.klines) {
    console.log(`[小小复盘] 使用本地 ${fallbackSnap.latestTradeDate} 真实日K缓存重新执行打分与回测...`);
    const metaByCode = new Map();
    const prevRankSources = [
      ...(fallbackSnap.rankings?.L1 || []),
      ...(fallbackSnap.rankings?.L2 || []),
      ...(fallbackSnap.prevDay?.rankings?.L1 || []),
      ...(fallbackSnap.prevDay?.rankings?.L2 || [])
    ];
    for (const r of prevRankSources) {
      if (!metaByCode.has(r.code) && r.name && r.name !== r.code) metaByCode.set(r.code, r);
      if (r.lhbInfo && !lhbMap.has(r.code)) lhbMap.set(r.code, r.lhbInfo);
    }
    universe = Object.entries(fallbackSnap.klines).map(([code, rawKlines]) => {
      const m = metaByCode.get(code) || {};
      const floatCapYi = m.floatCapYi || 0;
      const klines = rawKlines.filter((b) => b.date <= latestDate);
      backfillTurnover(klines, floatCapYi);
      return {
        code,
        name: m.name || code,
        industry: m.industry || '热点主线',
        floatCapYi,
        note: m.note || '',
        klines
      };
    }).filter((s) => {
      const lastBarDate = s.klines?.[s.klines.length - 1]?.date;
      return s.klines.length >= 25 && lastBarDate === latestDate && s.name !== s.code;
    });

    // Ensure newly added CORE_WATCHLIST stocks (e.g. 002368 太极股份, 002017 东信和平) are always loaded even in --rescore
    const existingCodes = new Set(universe.map((s) => s.code));
    for (const cw of CORE_WATCHLIST) {
      if (!existingCodes.has(cw.code)) {
        try {
          const kData = await fetchStockKline(cw.code, 100);
          if (kData && kData.klines.length >= 25) {
            const cutKl = kData.klines.filter((b) => b.date <= latestDate);
            const floatCapYi = kData.floatCapYi || metaByCode.get(cw.code)?.floatCapYi || 100;
            backfillTurnover(cutKl, floatCapYi);
            if (cutKl.length >= 25) {
              universe.push({
                ...kData,
                klines: cutKl,
                name: kData.name !== kData.code ? kData.name : cw.name,
                industry: cw.industry,
                floatCapYi,
                note: cw.note || ''
              });
              existingCodes.add(cw.code);
            }
          }
        } catch { /* skip */ }
      }
    }
  }

  if (universe.length < 8) {
    throw new Error(`行情接口返回不足(${universe.length}只)，已中止覆盖以保护现有数据`);
  }

  // Synchronize any universe stock whose K-line lagged behind latestDate (e.g. Sina midday/post-close cache lag)
  // BEFORE scoring L1/L2 rankings & detecting mainlines!
  const staleUni = universe.filter((s) => s.klines?.length && s.klines[s.klines.length - 1].date < latestDate);
  if (staleUni.length) {
    const pqUni = await fetchLiveQuotesBatch(staleUni.map((s) => s.code));
    for (const s of staleUni) {
      const q = pqUni.get(s.code);
      if (q?.bar?.date === latestDate) {
        const base = s.klines.filter((b) => b.date < latestDate);
        base.push(q.bar);
        s.klines = enrichIndicators(base);
        backfillTurnover(s.klines, s.floatCapYi || 0);
      }
    }
  }

  const l1Ranked = [];
  const l2Ranked = [];
  const l3Ranked = [];
  const klineMap = {};
  for (const stock of universe) {
    const idx = stock.klines.length - 1;
    const s1 = scoreStockL1At(stock, idx, lhbMap.get(stock.code) || null);
    if (s1) { s1.note = stock.note; l1Ranked.push(s1); }
    const s2 = scoreStockL2At(stock, idx);
    if (s2) { s2.note = stock.note; l2Ranked.push(s2); }
    const s3 = scoreStockL3At(stock, idx, null, []);
    if (s3) { s3.note = stock.note; l3Ranked.push(s3); }
    klineMap[stock.code] = stock.klines.slice(-95);
  }

  const sortDet = (a, b) => (b.score - a.score) || ((b.tieBreaker || 0) - (a.tieBreaker || 0)) || a.code.localeCompare(b.code);
  l1Ranked.sort(sortDet); l1Ranked.forEach((x, i) => { x.rank = i + 1; });
  l2Ranked.sort(sortDet); l2Ranked.forEach((x, i) => { x.rank = i + 1; });
  l3Ranked.sort(sortDet); l3Ranked.forEach((x, i) => { x.rank = i + 1; });

  // Multi-logic resonance detection: highlight stocks scoring >= 70 across multiple logics
  const resonanceThreshold = 70;
  const logicHitMap = new Map();
  const addHits = (arr, id) => {
    for (const item of arr) {
      if (item.score >= resonanceThreshold) {
        if (!logicHitMap.has(item.code)) logicHitMap.set(item.code, []);
        logicHitMap.get(item.code).push(id);
      }
    }
  };
  addHits(l1Ranked, 'L1');
  addHits(l2Ranked, 'L2');
  addHits(l3Ranked, 'L3');

  const attachResonance = (arr, selfId) => {
    for (const item of arr) {
      const hits = logicHitMap.get(item.code) || [selfId];
      item.matchedLogics = hits.includes(selfId) ? hits : [selfId, ...hits];
      item.isMultiLogic = item.matchedLogics.length > 1;
    }
  };
  attachResonance(l1Ranked, 'L1');
  attachResonance(l2Ranked, 'L2');
  attachResonance(l3Ranked, 'L3');

  // PERMANENTLY LOCKED DATE-INVARIANT BENCHMARK POOL (never drifts across days!)
  // Seeded once from bt_benchmark_2026-12-21.json (or earliest available), only appends new trailing bars!
  const lockedBenchPath = path.join(SNAPSHOT_DIR, 'bt_benchmark_locked.json');
  const seedBenchPath = path.join(SNAPSHOT_DIR, 'bt_benchmark_2026-12-21.json');
  const uniByCode = new Map(universe.map((s) => [s.code, s]));
  let btUniverse = [];
  if (fs.existsSync(lockedBenchPath)) {
    try { btUniverse = JSON.parse(fs.readFileSync(lockedBenchPath, 'utf8')); } catch { btUniverse = []; }
  } else if (fs.existsSync(seedBenchPath)) {
    try { btUniverse = JSON.parse(fs.readFileSync(seedBenchPath, 'utf8')); } catch { btUniverse = []; }
  }
  if (btUniverse.length < 40) {
    console.log(`[小小复盘] 首次初始化永久锁定的跨行业无偏基准池 (${BROAD_MARKET_BENCHMARK_POOL.length}只)...`);
    const loaded = [];
    for (const item of BROAD_MARKET_BENCHMARK_POOL) {
      try {
        const kData = await fetchStockKline(item.code, 100);
        if (kData && kData.klines.length >= 60) {
          loaded.push({ ...kData, name: item.name, industry: item.industry, floatCapYi: kData.floatCapYi || 200 });
        }
      } catch { /* skip */ }
    }
    if (loaded.length >= 30) btUniverse = loaded;
  } else {
    // Only append strictly NEW bars (> existing lastDate) for already-locked stocks; NEVER alter historical bars!
    const btLatest = btUniverse[0]?.klines?.[btUniverse[0].klines.length - 1]?.date || '';
    if (!rescoreOnly && latestDate > btLatest) {
      for (const st of btUniverse) {
        const lastDt = st.klines[st.klines.length - 1]?.date || '';
        const live = uniByCode.get(st.code);
        let candidateBars = live?.klines || [];
        if (!candidateBars.length || candidateBars[candidateBars.length - 1]?.date <= lastDt) {
          try {
            const kData = await fetchStockKline(st.code, 15);
            if (kData?.klines?.length) candidateBars = kData.klines;
          } catch { /* skip */ }
        }
        const newBars = candidateBars.filter((b) => b.date > lastDt);
        if (newBars.length) st.klines.push(...newBars);
      }
    }
  }
  if (btUniverse.length >= 30) {
    atomicWrite(lockedBenchPath, JSON.stringify(btUniverse));
  }

  const historicalLhbByDate = await fetchHistoricalLhbByDate();
  const pitPool = btUniverse.map((s) => ({ ...s, eligibleFrom: '2026-09-01' }));
  const requiredAnchors = [
    { code: '605179', name: '一鸣食品', industry: '消费主板' },
    { code: '002242', name: '九阳股份', industry: '消费主板' },
    { code: '002578', name: '闽发铝业', industry: '有色主板' },
    { code: '002642', name: '荣联科技', industry: '算力主板' },
    { code: '002045', name: '国光电器', industry: '电子主板' },
    { code: '002197', name: '证通电子', industry: '算力主板' },
    { code: '002685', name: '华东重机', industry: '算力主板' },
    { code: '002268', name: '电科网安', industry: '网安主板' },
    { code: '002368', name: '太极股份', industry: '国产软件/信创' },
    { code: '002017', name: '东信和平', industry: '网安/数字货币' }
  ];
  const pitByCode = new Map(pitPool.map((s) => [s.code, s]));
  for (const anc of requiredAnchors) {
    if (!pitByCode.has(anc.code)) {
      let st = uniByCode.get(anc.code);
      if (!st) {
        try {
          const kData = await fetchStockKline(anc.code, 100);
          if (kData && kData.klines.length >= 40) {
            const cutKl = kData.klines.filter((b) => b.date <= latestDate);
            const fCap = kData.floatCapYi || 80;
            backfillTurnover(cutKl, fCap);
            st = { ...kData, klines: cutKl, name: anc.name, industry: anc.industry, floatCapYi: fCap };
          }
        } catch { /* ignore */ }
      }
      if (st) {
        pitPool.push({ ...st, eligibleFrom: '2026-09-01' });
        pitByCode.set(anc.code, st);
      }
    }
  }
  // Load real historical daily snapshots for 1-to-1 ranking replay ONLY on their own date (eligibleFrom = sDate)
  const archivedRankingsByDate = new Map();
  const allSnapFiles = fs.readdirSync(SNAPSHOT_DIR).filter((f) => f.startsWith('snapshot_') && f.endsWith('.json')).sort();
  for (const sf of allSnapFiles) {
    try {
      const sObj = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, sf), 'utf8'));
      const sDate = sObj.latestTradeDate;
      if (!sDate || !sObj.rankings) continue;
      archivedRankingsByDate.set(sDate, sObj.rankings);
      // Merge klines ONLY with eligibleFrom = sDate for trade execution/MTM on days >= sDate
      for (const [code, kl] of Object.entries(sObj.klines || {})) {
        if (!pitByCode.has(code) && Array.isArray(kl) && kl.length >= 25) {
          const meta = [...(sObj.rankings.L1 || []), ...(sObj.rankings.L2 || [])].find((r) => r.code === code) || {};
          const latestSt = uniByCode.get(code);
          const mergedKl = latestSt?.klines?.length >= kl.length ? latestSt.klines : kl;
          const stObj = { code, name: meta.name || code, industry: meta.industry || '热点主线', floatCapYi: meta.floatCapYi || 0, klines: mergedKl, eligibleFrom: sDate };
          pitPool.push(stObj);
          pitByCode.set(code, stObj);
        } else if (pitByCode.has(code) && uniByCode.has(code)) {
          const existing = pitByCode.get(code);
          const latestSt = uniByCode.get(code);
          const lastDt = existing.klines[existing.klines.length - 1]?.date || '';
          const newBars = latestSt.klines.filter((b) => b.date > lastDt);
          if (newBars.length) existing.klines.push(...newBars);
        }
      }
    } catch { /* ignore unreadable snapshot */ }
  }
  // Backfill latest bars for any archived snapshot Top-5 stock so backtest can simulate its next-day open/close!
  for (const [, rkObj] of archivedRankingsByDate.entries()) {
    const topCodes = new Set([...(rkObj.L1 || []).slice(0, 5), ...(rkObj.L2 || []).slice(0, 5)].map((r) => r.code));
    for (const code of topCodes) {
      const existing = pitByCode.get(code);
      if (!existing) continue;
      const lastDt = existing.klines[existing.klines.length - 1]?.date || '';
      if (lastDt < latestDate) {
        try {
          const kData = await fetchStockKline(code, 30);
          if (kData?.klines?.length) {
            const newBars = kData.klines.filter((b) => b.date > lastDt && b.date <= latestDate);
            backfillTurnover(newBars, existing.floatCapYi || kData.floatCapYi || 0);
            if (newBars.length) existing.klines.push(...newBars);
          }
        } catch { /* skip */ }
      }
    }
  }
  pitPool.sort((a, b) => a.code.localeCompare(b.code));

  // Completely decoupled independent T+1 simulators (PERMANENT fixed start 2026-09-21 & strict endDate <= latestDate!)
  const bt1 = simulateL1Bashen(pitPool, historicalLhbByDate, 180, '2026-11-23', archivedRankingsByDate, latestDate);
  const bt2 = simulateL2Xiaoxiao(pitPool, 180, '2026-09-21', archivedRankingsByDate, latestDate);
  const bt3 = simulateL3Hunter(pitPool, 180, '2026-09-21', archivedRankingsByDate, latestDate);

  // Archive 3-month daily pre-market plans to disk for historical review
  const plansArchiveDir = path.join(WEB_DATA_DIR, 'history_plans');
  fs.mkdirSync(plansArchiveDir, { recursive: true });
  atomicWrite(path.join(plansArchiveDir, 'L1_plans_3m.json'), JSON.stringify(bt1.dailyPlans || [], null, 2));
  atomicWrite(path.join(plansArchiveDir, 'L2_plans_3m.json'), JSON.stringify(bt2.dailyPlans || [], null, 2));
  atomicWrite(path.join(plansArchiveDir, 'L3_plans_3m.json'), JSON.stringify(bt3.dailyPlans || [], null, 2));
  delete bt1.dailyPlans;
  delete bt2.dailyPlans;
  delete bt3.dailyPlans;

  // Live trade case replay audit (verify real historical trades score as top/secondary picks)
  const klineLookup = new Map([...universe, ...btUniverse, ...pitPool].map((s) => [s.code, s]));
  const replayCases = (cases, fn) => cases.map((c) => {
    const st = klineLookup.get(c.code);
    const idx = st?.klines?.findIndex((k) => k.date === c.date) ?? -1;
    if (!st || idx < 20) return { ...c, score: null, status: '样本待补齐', reasons: [] };
    const res = fn(st, idx, historicalLhbByDate.get(c.date)?.get(c.code) || null);
    const sc = res?.score ?? 0;
    return {
      ...c,
      score: sc,
      status: sc >= 75 ? '首选命中' : sc >= 65 ? '次选命中' : '观察区',
      reasons: res?.selectReasons || []
    };
  });

  const caseReplays = {
    L1: replayCases([
      { code: '002197', name: '证通电子', date: '2026-11-26', note: '11/27连板排板→12/02爆量开板+32%' },
      { code: '002642', name: '荣联科技', date: '2026-12-01', note: '一波趋势低吸→12/07清仓+24.52%' },
      { code: '002642', name: '荣联科技', date: '2026-12-08', note: '二波深水回踩MA10低吸→12/10涨停+15.61%' },
      { code: '002685', name: '华东重机', date: '2026-12-09', note: '沿5日线连阳蓄势+次日最大封单→12/16+33.75%' },
      { code: '002268', name: '电科网安', date: '2026-12-03', note: '首板启动→高频做T成本做到-6.623' }
    ], scoreStockL1At),
    L2: replayCases([
      { code: '002242', name: '九阳股份', date: '2026-09-29', note: '一进二介入→做T至11/30爆量炸板清仓' },
      { code: '002578', name: '闽发铝业', date: '2026-11-03', note: '一进二介入→11/11-12走弱清仓' },
      { code: '002642', name: '荣联科技', date: '2026-11-24', note: '一进二失败主力未离场尾盘买→做T至12/04' },
      { code: '605179', name: '一鸣食品', date: '2026-12-09', note: '12/09一进二失败未离场吸筹→12/10买入→12/14爆量炸板清仓' },
      { code: '002045', name: '国光电器', date: '2026-12-14', note: '一进二失败主力未离场尾盘买+12/15倍仓至今' }
    ], scoreStockL2At)
  };
  const sentiment = calcSentiment(l1Ranked);
  // Load extra watch stocks solely for mainline clustering (with real names!)
  const mlKlineMap = { ...klineMap };
  const mlMetaMap = new Map();
  for (const s of [...universe, ...pitPool]) {
    if (!mlMetaMap.has(s.code) && s.name && s.name !== s.code) {
      mlMetaMap.set(s.code, { name: s.name, industry: s.industry || '', note: s.note || '' });
    }
  }
  const EXTRA_NAMES = {
    '000573': '粤宏远A', '000026': '飞亚达', '002708': '光洋股份', '002086': '东方海洋',
    '002696': '百洋股份', '603330': '天洋新材', '600721': '百花医药', '688265': '南模生物', '603127': '昭衍新药',
    '600664': '哈药股份', '000721': '西安饮食', '600857': '宁波中百', '600838': '上海九百',
    '002212': '天融信'
  };
  // Automatically carry forward mainline members from the last 2 snapshots AND discover today's market-wide surging stocks
  // (so brand-new mainlines like 固态电池 are ALWAYS discovered automatically, and yesterday's mainlines like 医药/CRO stay >= 2 days!)
  const extraCodeSet = new Set(MAINLINE_EXTRA_WATCH);
  const prevTradeSnaps = existingSnaps.filter((sf) => sf.replace('snapshot_', '').replace('.json', '') < latestDate);
  let prevMainlines = [];
  if (prevTradeSnaps.length) {
    try {
      const prevObj = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, prevTradeSnaps[prevTradeSnaps.length - 1]), 'utf8'));
      prevMainlines = prevObj?.mainlines || [];
    } catch { /* ignore */ }
  }
  for (const sf of existingSnaps.slice(-2)) {
    try {
      const snapObj = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, sf), 'utf8'));
      for (const prevMl of (snapObj?.mainlines || [])) {
        for (const pm of (prevMl.members || [])) {
          if (pm?.code) {
            extraCodeSet.add(pm.code);
            if (!mlMetaMap.has(pm.code) && pm.name && pm.name !== pm.code) {
              mlMetaMap.set(pm.code, { name: pm.name, industry: pm.industry || '', note: '' });
            }
          }
        }
      }
    } catch { /* ignore */ }
  }
  // Carry forward existing mainlineKlines in --rescore, or fetch market-wide top surgers in full refresh
  if (rescoreOnly && fallbackSnap?.mainlineKlines) {
    for (const [c, kl] of Object.entries(fallbackSnap.mainlineKlines)) {
      if (!mlKlineMap[c] && Array.isArray(kl) && kl.length >= 5) {
        const cut = kl.filter((b) => b.date <= latestDate);
        if (cut.length >= 5) mlKlineMap[c] = cut;
      }
    }
  } else {
    const surgers = await fetchMainlineMarketSurgers(50);
    for (const sg of surgers) {
      extraCodeSet.add(sg.code);
      if (!mlMetaMap.has(sg.code)) {
        mlMetaMap.set(sg.code, { name: sg.name, industry: sg.industry || '', note: '' });
      }
    }
  }
  const missingExtra = [...extraCodeSet].filter((c) => !mlKlineMap[c]);
  for (let i = 0; i < missingExtra.length; i += 8) {
    await Promise.all(missingExtra.slice(i, i + 8).map(async (code) => {
      try {
        const kd = await fetchStockKline(code, 40);
        if (kd?.klines?.length >= 5) {
          const cut = kd.klines.filter((b) => b.date <= latestDate);
          if (cut.length >= 5) {
            mlKlineMap[code] = cut;
            if (!mlMetaMap.has(code)) {
              mlMetaMap.set(code, { name: kd.name !== code ? kd.name : (EXTRA_NAMES[code] || code), industry: '', note: '' });
            }
          }
        }
      } catch { /* skip */ }
    }));
  }
  for (const code of extraCodeSet) {
    if (!mlMetaMap.has(code) && EXTRA_NAMES[code]) {
      mlMetaMap.set(code, { name: EXTRA_NAMES[code], industry: '', note: '' });
    }
  }
  // Safety sync: patch any stock whose K-line lagged behind latestDate (e.g. Sina fallback lag)
  const staleMlCodes = Object.entries(mlKlineMap)
    .filter(([, kl]) => Array.isArray(kl) && kl.length && kl[kl.length - 1].date < latestDate)
    .map(([c]) => c);
  if (staleMlCodes.length) {
    const patchQuotes = await fetchLiveQuotesBatch(staleMlCodes);
    for (const c of staleMlCodes) {
      const q = patchQuotes.get(c);
      if (q?.bar?.date === latestDate) {
        const base = mlKlineMap[c].filter((b) => b.date < latestDate);
        base.push(q.bar);
        mlKlineMap[c] = enrichIndicators(base);
        if (klineMap[c]) klineMap[c] = mlKlineMap[c].slice(-95);
      }
    }
  }
  let mainlines = await detectMainlines(l1Ranked, l2Ranked, mlKlineMap, mlMetaMap, prevMainlines);

  // Pass 2 Backfill: For EVERY active mainline (preset OR auto-discovered), pull actual Eastmoney board leaders
  // (top gainers + high-turnover capacity cores like 中国稀土 +4.32% 23.8亿, 龙蟠科技 +10.04%, 启明星辰 +9.98%)
  if (!rescoreOnly) {
    const boardCodesToFetch = new Set();
    for (const ml of mainlines) {
      if (ml.stage === '大幅退潮' || (ml.inactiveDays || 0) > 0) continue;
      if (ml.boardCode) {
        boardCodesToFetch.add(ml.boardCode);
      } else if (ml.id?.startsWith('auto_')) {
        const bk = await findConceptBoardCode(ml.name);
        if (bk) boardCodesToFetch.add(bk);
      }
    }
    const boardMissing = [];
    const seenBoardCode = new Set();
    for (const bk of boardCodesToFetch) {
      const leaders = await fetchConceptBoardLeaders(bk, 14, 6);
      for (const ld of leaders) {
        if (!mlKlineMap[ld.code] && !seenBoardCode.has(ld.code)) {
          seenBoardCode.add(ld.code);
          boardMissing.push(ld);
        }
        if (!mlMetaMap.has(ld.code)) {
          mlMetaMap.set(ld.code, { name: ld.name, industry: ld.industry || '', note: '' });
        }
      }
    }
    if (boardMissing.length) {
      for (let i = 0; i < boardMissing.length; i += 8) {
        await Promise.all(boardMissing.slice(i, i + 8).map(async (ld) => {
          try {
            const kd = await fetchStockKline(ld.code, 40);
            if (kd?.klines?.length >= 5) {
              const cut = kd.klines.filter((b) => b.date <= latestDate);
              if (cut.length >= 5) {
                mlKlineMap[ld.code] = cut;
                extraCodeSet.add(ld.code);
                if (!mlMetaMap.has(ld.code)) {
                  mlMetaMap.set(ld.code, { name: kd.name !== ld.code ? kd.name : ld.name, industry: ld.industry || '', note: '' });
                }
              }
            }
          } catch { /* skip */ }
        }));
      }
      // Patch any newly fetched board member lagging behind latestDate
      const staleBoardCodes = boardMissing
        .map((x) => x.code)
        .filter((c) => mlKlineMap[c]?.length && mlKlineMap[c][mlKlineMap[c].length - 1].date < latestDate);
      if (staleBoardCodes.length) {
        const pq = await fetchLiveQuotesBatch(staleBoardCodes);
        for (const c of staleBoardCodes) {
          const q = pq.get(c);
          if (q?.bar?.date === latestDate) {
            const base = mlKlineMap[c].filter((b) => b.date < latestDate);
            base.push(q.bar);
            mlKlineMap[c] = enrichIndicators(base);
          }
        }
      }
      mainlines = await detectMainlines(l1Ranked, l2Ranked, mlKlineMap, mlMetaMap, prevMainlines);
    }
  }
  // Build live mainline membership map (preferring active/revival > retreating) so L1 & L2 truly understand L0 mainlines
  const stockMainlineMap = new Map();
  const stockAllMainlinesMap = new Map();
  for (const ml of mainlines) {
    for (const m of (ml.members || [])) {
      if (!stockAllMainlinesMap.has(m.code)) stockAllMainlinesMap.set(m.code, []);
      const arr = stockAllMainlinesMap.get(m.code);
      if (!arr.includes(ml.name)) arr.push(ml.name);
      const prev = stockMainlineMap.get(m.code);
      const isRet = ml.stage === '大幅退潮' || ml.stage === '退潮预警';
      if (!prev || (prev.isRet && !isRet)) {
        stockMainlineMap.set(m.code, { name: ml.name, stage: ml.stage, role: m.role, isRet });
      }
    }
  }
  // Re-score today's L1, L2 & L3 with real L0 mainline context (anchored single source of truth!)
  const l1MainlineScored = [];
  const l2MainlineScored = [];
  const l3MainlineScored = [];
  for (const stock of universe) {
    const idx = stock.klines.length - 1;
    const mlInfo = stockMainlineMap.get(stock.code) || null;
    const matchedMls = stockAllMainlinesMap.get(stock.code) || [];
    const s1 = scoreStockL1At(stock, idx, lhbMap.get(stock.code) || null, mlInfo);
    if (s1) { s1.note = stock.note; l1MainlineScored.push(s1); }
    const s2 = scoreStockL2At(stock, idx, mlInfo);
    if (s2) { s2.note = stock.note; l2MainlineScored.push(s2); }
    const s3 = scoreStockL3At(stock, idx, mlInfo, matchedMls);
    if (s3) { s3.note = stock.note; l3MainlineScored.push(s3); }
  }
  l1MainlineScored.sort(sortDet); l1MainlineScored.forEach((x, i) => { x.rank = i + 1; });
  l2MainlineScored.sort(sortDet); l2MainlineScored.forEach((x, i) => { x.rank = i + 1; });
  l3MainlineScored.sort(sortDet); l3MainlineScored.forEach((x, i) => { x.rank = i + 1; });
  l1Ranked.length = 0; l1Ranked.push(...l1MainlineScored);
  l2Ranked.length = 0; l2Ranked.push(...l2MainlineScored);
  l3Ranked.length = 0; l3Ranked.push(...l3MainlineScored);
  logicHitMap.clear();
  addHits(l1Ranked, 'L1');
  addHits(l2Ranked, 'L2');
  addHits(l3Ranked, 'L3');
  attachResonance(l1Ranked, 'L1');
  attachResonance(l2Ranked, 'L2');
  attachResonance(l3Ranked, 'L3');
  for (const item of [...l1Ranked, ...l2Ranked, ...l3Ranked]) {
    const mls = stockAllMainlinesMap.get(item.code) || [];
    item.matchedMainlines = mls;
    item.isMultiMainline = mls.length >= 2;
  }

  // Keep extra mainline K-lines in a dedicated field so hover K-line works for 100% of modal stocks
  // WITHOUT polluting today's klines pool during --rescore!
  const mainlineKlines = {};
  for (const ml of mainlines) {
    for (const m of (ml.members || [])) {
      if (!klineMap[m.code] && mlKlineMap[m.code]) {
        mainlineKlines[m.code] = mlKlineMap[m.code];
      }
    }
  }

  // Preserve previous trade day's rankings — STRICTLY date < latestDate (never show a future date as "昨日"!)
  const prevSnapFiles = fs.readdirSync(SNAPSHOT_DIR)
    .filter((f) => {
      if (!f.startsWith('snapshot_') || !f.endsWith('.json')) return false;
      const dStr = f.slice('snapshot_'.length, -'.json'.length);
      return dStr < latestDate;
    })
    .sort();
  let prevDay = null;
  if (prevSnapFiles.length) {
    try {
      const prevSnap = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, prevSnapFiles[prevSnapFiles.length - 1]), 'utf8'));
      const prevDate = prevSnap.latestTradeDate;
      const todayCloseMap = new Map([...universe, ...pitPool].map((s) => [s.code, s.klines[s.klines.length - 1]]));
      const prevLhb = historicalLhbByDate.get(prevDate) || null;
      const prevKlines = {};
      const prevL1 = [];
      const prevL2 = [];
      const prevL3 = [];

      // Collect meta from prev snapshot + today's universe (for names/industries/notes)
      const prevMetaMap = new Map();
      for (const r of [...(prevSnap.rankings?.L1 || []), ...(prevSnap.rankings?.L2 || []), ...(prevSnap.rankings?.L3 || []), ...l1Ranked, ...l2Ranked, ...l3Ranked]) {
        if (!prevMetaMap.has(r.code) && r.name && r.name !== r.code) prevMetaMap.set(r.code, r);
      }

      // Build prev-day stock pool strictly from prevSnap.klines + CORE_WATCHLIST (cutoff strictly <= prevDate!)
      const prevCodeSet = new Set(Object.keys(prevSnap.klines || {}));
      for (const cw of CORE_WATCHLIST) prevCodeSet.add(cw.code);

      // Preserve the EXACT locked rankings from prevSnap (what was actually shown in yesterday's pre-market plan!)
      // Only attach today's real nextDayPct so post-market verification matches 1-to-1 with yesterday's plan!
      if (prevSnap.rankings?.L1?.length && prevSnap.rankings?.L2?.length) {
        const attachNextPct = (arr) => arr.map((item) => {
          const tBar = todayCloseMap.get(item.code);
          const nextDayPct = tBar && tBar.date === latestDate ? tBar.pct : null;
          if (!klineMap[item.code] && prevSnap.klines?.[item.code]) {
            prevKlines[item.code] = prevSnap.klines[item.code];
          }
          return { ...item, nextDayPct };
        });
        prevL1.push(...attachNextPct(prevSnap.rankings.L1));
        prevL2.push(...attachNextPct(prevSnap.rankings.L2));
        if (prevSnap.rankings?.L3?.length) {
          prevL3.push(...attachNextPct(prevSnap.rankings.L3));
        } else {
          for (const code of prevCodeSet) {
            const rawKl = prevSnap.klines?.[code] || uniByCode.get(code)?.klines || pitByCode.get(code)?.klines;
            if (!Array.isArray(rawKl)) continue;
            const cutKl = rawKl.filter((k) => k.date <= prevDate);
            if (cutKl.length < 25 || cutKl[cutKl.length - 1].date !== prevDate) continue;
            const meta = prevMetaMap.get(code) || {};
            const stObj = {
              code, name: meta.name || code, industry: meta.industry || '热点主线',
              floatCapYi: meta.floatCapYi || 0, note: meta.note || '', klines: cutKl
            };
            if (stObj.name === stObj.code) continue;
            const tBar = todayCloseMap.get(code);
            const nextDayPct = tBar && tBar.date === latestDate ? tBar.pct : null;
            const s3 = scoreStockL3At(stObj, cutKl.length - 1, null, []);
            if (s3) { s3.note = stObj.note; s3.nextDayPct = nextDayPct; prevL3.push(s3); }
          }
          prevL3.sort(sortDet); prevL3.forEach((x, i) => { x.rank = i + 1; });
        }
      } else {
        for (const code of prevCodeSet) {
          const rawKl = prevSnap.klines?.[code] || uniByCode.get(code)?.klines || pitByCode.get(code)?.klines;
          if (!Array.isArray(rawKl)) continue;
          const cutKl = rawKl.filter((k) => k.date <= prevDate);
          if (cutKl.length < 25 || cutKl[cutKl.length - 1].date !== prevDate) continue;
          const meta = prevMetaMap.get(code) || {};
          const stObj = {
            code,
            name: meta.name || code,
            industry: meta.industry || '热点主线',
            floatCapYi: meta.floatCapYi || 0,
            note: meta.note || '',
            klines: cutKl
          };
          if (stObj.name === stObj.code) continue;
          const tBar = todayCloseMap.get(code);
          const nextDayPct = tBar && tBar.date === latestDate ? tBar.pct : null;
          const pIdx = cutKl.length - 1;
          const s1 = scoreStockL1At(stObj, pIdx, prevLhb?.get(code) || null);
          if (s1) { s1.note = stObj.note; s1.nextDayPct = nextDayPct; prevL1.push(s1); }
          const s2 = scoreStockL2At(stObj, pIdx);
          if (s2) { s2.note = stObj.note; s2.nextDayPct = nextDayPct; prevL2.push(s2); }
          const s3 = scoreStockL3At(stObj, pIdx, null, []);
          if (s3) { s3.note = stObj.note; s3.nextDayPct = nextDayPct; prevL3.push(s3); }
          if (!klineMap[code]) prevKlines[code] = cutKl;
        }
        prevL1.sort(sortDet); prevL1.forEach((x, i) => { x.rank = i + 1; });
        prevL2.sort(sortDet); prevL2.forEach((x, i) => { x.rank = i + 1; });
        prevL3.sort(sortDet); prevL3.forEach((x, i) => { x.rank = i + 1; });
      }

      // Attach multi-logic resonance tags for yesterday too
      const prevHits = new Map();
      for (const x of prevL1) if (x.score >= 70) prevHits.set(x.code, ['L1']);
      for (const x of prevL2) if (x.score >= 70) prevHits.set(x.code, [...(prevHits.get(x.code) || []), 'L2']);
      for (const x of prevL3) if (x.score >= 70) prevHits.set(x.code, [...(prevHits.get(x.code) || []), 'L3']);
      for (const x of prevL1) { const h = prevHits.get(x.code) || ['L1']; x.matchedLogics = h.includes('L1') ? h : ['L1', ...h]; x.isMultiLogic = x.matchedLogics.length > 1; }
      for (const x of prevL2) { const h = prevHits.get(x.code) || ['L2']; x.matchedLogics = h.includes('L2') ? h : ['L2', ...h]; x.isMultiLogic = x.matchedLogics.length > 1; }
      for (const x of prevL3) { const h = prevHits.get(x.code) || ['L3']; x.matchedLogics = h.includes('L3') ? h : ['L3', ...h]; x.isMultiLogic = x.matchedLogics.length > 1; }

      // Keep yesterday's re-scored rankings in sync with the backtest's prevDate entry too!
      archivedRankingsByDate.set(prevDate, { L1: prevL1, L2: prevL2, L3: prevL3 });
      prevDay = {
        tradeDate: prevDate,
        rankings: { L1: prevL1, L2: prevL2, L3: prevL3 },
        klines: prevKlines
      };
    } catch { /* ignore unreadable prev snapshot */ }
  }

  // PERMANENT FIX: Always ensure prevDay Top-5 stocks have latestDate K-line inside mainlineKlines
  // so clicking "刷新复盘快照" NEVER loses post-market plan verification data!
  if (prevDay) {
    const verifyCodes = new Set([
      ...(prevDay.rankings?.L1 || []).slice(0, 5).map((x) => x.code),
      ...(prevDay.rankings?.L2 || []).slice(0, 5).map((x) => x.code),
    ]);
    for (const vc of verifyCodes) {
      const existing = klineMap[vc] || mainlineKlines[vc];
      const hasLatest = Array.isArray(existing) && existing.some((b) => b.date === latestDate);
      if (!hasLatest) {
        try {
          const kd = await fetchStockKline(vc, 45);
          if (kd?.klines?.length >= 5) {
            mainlineKlines[vc] = kd.klines;
          }
        } catch { /* skip */ }
      }
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    latestTradeDate: latestDate,
    registryHash: regHash,
    lockedNonTrading: isMarketClosedCN(),
    marketIndices,
    sentiment,
    mainlines,
    logics: registry.logics,
    activeLogicId: 'L1',
    plans: buildPlans(latestDate, l1Ranked, l2Ranked, l3Ranked, bt1, bt2, bt3),
    backtests: { L1: bt1, L2: bt2, L3: bt3 },
    caseReplays,
    rankings: { L1: l1Ranked, L2: l2Ranked, L3: l3Ranked },
    prevDay,
    mainlineKlines,
    klines: klineMap
  };

  atomicWrite(snapPath, JSON.stringify(payload, null, 2));
  atomicWrite(path.join(WEB_DATA_DIR, 'dashboard_data.json'), JSON.stringify(payload, null, 2));
  atomicWrite(path.join(WEB_DATA_DIR, 'dashboard_data.js'), `window.DASHBOARD_DATA = ${JSON.stringify(payload)};\n`);

  const mdLines = [
    `# 小小复盘 · 盘前盘后预案与近一月回测记录`,
    ``,
    `> 最新交易日：**${latestDate}** | 市场情绪：**${sentiment.phase}（${sentiment.temperature}°）** | ${sentiment.advice}`,
    ``,
    `## 一、L1 拔神（测试） · 真实账户 T+1 回测（近一月 \`${bt1.recent1mReturnPct >= 0 ? '+' : ''}${bt1.recent1mReturnPct}%\` · 近三月 \`${bt1.totalReturnPct >= 0 ? '+' : ''}${bt1.totalReturnPct}%\` · 胜率 \`${bt1.winRatePct}%\` · 最大回撤 \`-${bt1.maxDrawdownPct}%\`）`,
    `| 排名 | 评分 | 个股 | 现价(涨跌幅) | 甜点 | 确认 | 止损 | 压力位 | 预测空间 |`,
    `| :---: | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |`,
    ...l1Ranked.slice(0, 6).map((s) => `| #${s.rank} | **${s.score}** | ${s.name}(${s.code}) | ${s.close} (${s.pct >= 0 ? '+' : ''}${s.pct}%) | ${s.sweetSpot} | ${s.confirmPrice} | ${s.stopLoss} | ${s.resistance} (+${s.resistancePct}%) | +${s.predictedSpacePct}% (${s.spaceTag}) |`),
    ``,
    `## 二、L2 小小（仅主板）· 真实账户 T+1 回测（近一月 \`${bt2.recent1mReturnPct >= 0 ? '+' : ''}${bt2.recent1mReturnPct}%\` · 近三月 \`${bt2.totalReturnPct >= 0 ? '+' : ''}${bt2.totalReturnPct}%\` · 胜率 \`${bt2.winRatePct}%\` · 最大回撤 \`-${bt2.maxDrawdownPct}%\`）`,
    `| 排名 | 评分 | 个股 | 现价(涨跌幅) | 甜点 | 确认 | 止损 | 压力位 | 形态标签 |`,
    `| :---: | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |`,
    ...l2Ranked.slice(0, 6).map((s) => `| #${s.rank} | **${s.score}** | ${s.name}(${s.code}) | ${s.close} (${s.pct >= 0 ? '+' : ''}${s.pct}%) | ${s.sweetSpot} | ${s.confirmPrice} | ${s.stopLoss} | ${s.resistance} (+${s.resistancePct}%) | ${s.spaceTag} |`)
  ];
  atomicWrite(path.join(PROJECT_ROOT, '复盘预案与回测记录.md'), mdLines.join('\n') + '\n');
  console.log(`[小小复盘] 完成：L1(拔神) ${l1Ranked.length}只 / L2(小小主板) ${l2Ranked.length}只 / L3(主线猎手) ${l3Ranked.length}只，已写入 ${latestDate} 唯一快照。`);
}

main().catch((err) => {
  console.error('[小小复盘] 更新失败:', err.message);
  process.exit(1);
});
