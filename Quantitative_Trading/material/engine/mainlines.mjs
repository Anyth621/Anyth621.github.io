// L0 Market-Environment Layer: 100% Automatic Mainline Cluster Detection
// - ZERO manual CONCEPT_OVERRIDES: discovers concepts via Eastmoney F10 concept boards & clarifications via announcements.
// - Mathematical piggyback fake-mainline filter: rejects themes whose strong stocks are just riding a hotter theme!
// - Scans ALL stocks in mlKlineMap (never silently drops 粤宏远A, 天融信, 东方海洋, 南模生物, 昭衍新药, etc.).
// - Prioritizes active mainlines + old-cycle revival ("老主线复辟"); suppresses/sorts retreated lines low.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONCEPT_CACHE_PATH = path.resolve(__dirname, '..', 'web', 'data', 'concept_cache.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

let conceptCache = {};
try {
  if (fs.existsSync(CONCEPT_CACHE_PATH)) {
    conceptCache = JSON.parse(fs.readFileSync(CONCEPT_CACHE_PATH, 'utf8'));
  }
} catch { conceptCache = {}; }

function saveConceptCache() {
  try { fs.writeFileSync(CONCEPT_CACHE_PATH, JSON.stringify(conceptCache, null, 2), 'utf8'); } catch { /* ignore */ }
}

async function fetchConceptBoards(code) {
  if (Array.isArray(conceptCache[code]) && conceptCache[code].length) return conceptCache[code];
  try {
    const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_F10_CORETHEME_BOARDTYPE&columns=BOARD_NAME&filter=(SECURITY_CODE%3D%22${code}%22)&pageSize=120`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = await res.json();
    const boards = (json?.result?.data || []).map((x) => x.BOARD_NAME).filter(Boolean);
    if (boards.length) conceptCache[code] = boards;
    return boards;
  } catch {
    return [];
  }
}

// Known active/old-cycle watch codes ONLY so update_data keeps their K-lines fetched (zero manual concept labels!)
export const MAINLINE_EXTRA_WATCH = [
  '000573', '000026', '002708', '002086', '002696', '603330',
  '600721', '688265', '603127', '600664', '000721', '600857', '600838',
  '002212', // 天融信
  '600241'  // 时代万恒
];

const THEME_DEFS = [
  {
    id: 'robotics',
    name: '人形机器人',
    boardCode: 'BK1184',
    conceptRegex: /机器人|人形|减速器|灵巧手|丝杠|伺服|PEEK|具身/,
    excludeCoreRegex: /冷链物流|物流|电商概念|燃气|天然气|公用事业|石油|电力|旅游|景区|白酒|食品|银行|证券|保险|煤炭|钢铁|有色金属|稀土永磁|软件开发|网络安全|医药/,
    industries: ['通用设备', '自动化设备', '汽车零部件', '电机', '专用设备'],
    keywords: ['机器人', '智驱', '机床', '传感', '精密', '工具', '电机', '雷赛', '柯力', '北特', '模塑', '东睦', '震裕', '翔楼', '斯菱', '襄阳'],
    adviceStrong: '聚焦前排连板与20cm弹性，盯核心龙头爆量分歧承接',
    adviceMid: '去弱留强盯龙头承接，不做后排掉队杂毛',
    adviceWeak: '大幅退潮，严控仓位防补跌'
  },
  {
    id: 'quantum_cyber',
    name: '量子/网安信创',
    boardCode: 'BK0655',
    conceptRegex: /量子|网络安全|信息安全|信创|国产软件|数据安全|密码|数字货币/,
    excludeCoreRegex: /旅游|景区|自然景区|酒店|餐饮|食品|零售|百货|白酒|饮料|社会服务|文娱消费/,
    industries: ['国产软件/网安', '网络安全', '国产软件/信创'],
    keywords: ['电科', '网安', '量子', '太极', '东信', '吉大', '二六三', '楚天龙', '启明星辰', '天融信', '三六零'],
    adviceStrong: '核心本体锁仓做T，盯双席位低位补涨锚定',
    adviceMid: '核心分歧回踩缺口低吸，不补则持底仓控异动',
    adviceWeak: '盯主控席位是否出清，严设止损不脑补'
  },
  {
    id: 'xuanxue_yang',
    name: '洋/羊玄学系',
    isOldCycle: true,
    conceptRegex: null,
    industries: [],
    keywords: ['洋', '羊', '阳'],
    adviceStrong: '老周期批量拉升确认复辟，盯前排换手套利，警惕炸板长上影',
    adviceMid: '老主线局部复辟，快进快出防插针抽血',
    adviceWeak: '老周期高标退潮，坚决回避'
  },
  {
    id: 'solid_state_battery',
    name: '固态电池',
    boardCode: 'BK0968',
    conceptRegex: /固态电池|硫化物|电解质|钠离子电池|锂电池/,
    excludeCoreRegex: /旅游|景区|酒店|餐饮|食品|白酒|软件开发|网络安全|医药|房地产|银行|证券|保险|冷链物流|消费电子|苹果概念|折叠屏/,
    industries: ['电池', '能源金属'],
    keywords: ['电池', '锂电', '锂能', '龙蟠', '金龙羽', '科恒', '容百', '当升', '维科', '宏工', '利元亨', '厦钨新能', '海科新源', '纳科诺尔'],
    adviceStrong: '聚焦20cm弹性先锋与主板连板辨识度，盯核心前排分歧承接',
    adviceMid: '去弱留强盯固态电解质/设备前排，防后排冲高回落',
    adviceWeak: '题材分歧退潮，不追高回落标'
  },
  {
    id: 'medical',
    name: '医药/CRO',
    conceptRegex: /CRO|CXO|创新药|医疗服务|化学制药|中药|医药/,
    excludeCoreRegex: /软件开发|国产软件|网络安全|信息安全|信创|量子科技|数字货币|通信设备|汽车零部件|通用设备|房地产|旅游|景区|白酒|燃气/,
    industries: ['医疗服务', '化学制药', '中药', '生物制品', '医疗器械'],
    keywords: ['医药', '健康', '制药', '医疗', '生物', '新药', '哈药'],
    adviceStrong: '盯主板带头与20cm探路先锋，留意CRO中军趋势',
    adviceMid: '观察CRO普涨持续性，去弱留强不追旧周期跟风',
    adviceWeak: '资金回流主线时及时落袋兑现'
  },
  {
    id: 'huawei_compute',
    name: '华为/算力链',
    isOldCycle: true,
    conceptRegex: /华为概念|鸿蒙|昇腾|欧拉|算力|东数西算|液冷|数据中心/,
    excludeCoreRegex: /量子科技|网络安全|信息安全|数字货币|消费电子|汽车零部件|减速器|医药/,
    industries: ['华为鸿蒙', '华为链/算力', '算力/华为', '算力/国产芯片'],
    keywords: ['华为', '华胜', '常山', '荣联', '华东重机', '算力', '证通', '鸿蒙'],
    adviceStrong: '围绕容量中军与前排先锋，弱转强确认上车',
    adviceMid: '老周期分歧修复，防反复插针',
    adviceWeak: '大幅退潮/跷跷板抽血，暂时回避少抄底'
  },
  {
    id: 'commercial_space',
    name: '商业航天',
    conceptRegex: /商业航天|卫星互联网|卫星导航|火箭/,
    industries: [],
    keywords: ['航天', '卫星', '火箭', '星网'],
    adviceStrong: '聚焦纯正标的，警惕蹭概念澄清公告',
    adviceMid: '分化震荡，剔除澄清无关的伪概念股',
    adviceWeak: '题材退潮，回避高位补跌'
  },
  {
    id: 'consumer',
    name: '消费/零售',
    isOldCycle: true,
    conceptRegex: /零售|百货|食品|旅游|免税|白酒|饮料|预制菜|餐饮/,
    industries: ['消费主板', '旅游及景区', '食品加工', '白酒', '家电'],
    keywords: ['食品', '旅业', '旅游', '峨眉山', '饮品', '零售', '消费', '饮食', '中百', '九百'],
    adviceStrong: '仅在科技主线分歧时关注前排防守高度',
    adviceMid: '主线未崩前不盲目高低切，甄别旧周期无关票',
    adviceWeak: '消费旧周期退潮，回归主线或观望'
  },
  {
    id: 'electronics',
    name: '消费电子/硬件',
    conceptRegex: /消费电子|苹果概念|AI手机|AI眼镜/,
    excludeCoreRegex: /稀土永磁|有色金属|小金属|军工|煤炭|钢铁|旅游|景区|食品|白酒|房地产|银行|保险/,
    industries: ['消费电子', '消费电子/主板'],
    keywords: ['歌尔', '立讯', '国光电器', '蓝思', '领益'],
    adviceStrong: '盯板块中军与前排连板共振，沿均线低吸',
    adviceMid: '冲板未离场标可留意洗盘企稳低吸',
    adviceWeak: '破位走弱严格止损，避免扛单'
  }
];

// Generic/index/regional/financial/umbrella F10 board filter for Pass 3 zero-preset auto-discovery
const GENERIC_BOARD_REGEX = /融资融券|深股通|沪股通|北向|富时罗素|标准普尔|MSCI|上证\d*|深证\d*|深成\d*|沪深\d*|中证\d*|国证\d*|创业板|科创板|北交所|小盘|中盘|大盘|微盘|低价|高价|百元|百亿|千亿|题材股|价值股|成长股|红利|高股息|破净|破发|市净率|市盈率|茅指数|中特估|昨日|最近|连板|涨停|跌停|高振幅|新高|热股|人气|机构|证金|汇金|QFII|社保|养老金|基金|转融券|股权激励|回购|预增|预盈|预亏|亏损|扭亏|业绩|季报|中报|年报|分红|高送转|减持|解禁|定增|增发|ST|退市|摘帽|专精特新|独角兽|央国企|国企|央企|民企|一带一路|西部大开发|长三角|珠三角|粤港澳|京津冀|雄安|自贸|特区|板块$|行业$|概念股$|成指|综指|核心资产|龙头|人工智能|大数据|数字经济|数据要素|物联网|云计算|新能源$|新材料$|高端装备|节能环保|电商概念|跨境电商|区块链|元宇宙|工业互联|乡村振兴|国产替代|自主可控|华为概念|比亚迪概念|特斯拉|苹果概念|小米概念|宁德时代|阿里概念|腾讯概念|百度概念|字节概念/;

function isAlreadyCoveredByPreset(boardName) {
  return THEME_DEFS.some((d) => (d.conceptRegex && d.conceptRegex.test(boardName)) || d.name.includes(boardName));
}

function matchTheme(stock, def) {
  const name = stock.name || '';
  const ind = stock.industry || '';
  const concepts = Array.isArray(stock.concepts) ? stock.concepts : [];
  if (def.industries.some((i) => ind.includes(i))) return true;
  // Match keywords against stock NAME ONLY (never against note strings like "紫阳东路"!)
  if (def.keywords.some((kw) => name.includes(kw))) return true;
  // Exclude stocks whose core identity belongs to a completely unrelated sector BEFORE secondary F10 concept matching
  if (def.excludeCoreRegex) {
    const coreBoards = `${ind} ${concepts.slice(0, 14).join(' ')} ${concepts.filter((b) => /旅游|景区|酒店|餐饮|食品|白酒|冷链物流|稀土永磁|有色金属|燃气|天然气|量子科技|网络安全|软件开发/.test(b)).join(' ')}`;
    if (def.excludeCoreRegex.test(coreBoards)) return false;
  }
  // Auto-discover via real Eastmoney F10 concept boards (multi-concept supported!)
  // Keep strong active wave leaders (maxWaveGainPct >= 30) EVEN on pullback/limit-down days so 粤宏远A NEVER vanishes on a red day!
  if (def.conceptRegex && concepts.some((b) => def.conceptRegex.test(b))) {
    if (stock.pct >= 5.0 || stock.limitUps >= 1 || (stock.maxWaveGainPct || 0) >= 30) return true;
  }
  return false;
}

function calcWaveStats(klines = []) {
  if (!klines || klines.length < 5) {
    return { cycleStartDate: '--', minLow: 0, maxHigh: 0, maxWaveGainPct: 0, drawdownPct: 0, idleRecent: false, gain3d: 0, gain10d: 0, gain30d: 0 };
  }
  const win = klines.slice(-32);
  const lastIdx = win.length - 1;
  const last = win[lastIdx];

  // Detect the CURRENT active wave start (do NOT get fooled by an older higher peak followed by a downtrend!)
  // Walk backward from today to find where the current uptrend leg detached from its prior swing trough.
  let waveStartIdx = lastIdx;
  const recentHigh = Math.max(...win.slice(-5).map((b) => b.high));
  let maxOldHigh = -Infinity, oldPeakIdx = 0;
  for (let i = 0; i < lastIdx; i++) {
    if (win[i].high > maxOldHigh) { maxOldHigh = win[i].high; oldPeakIdx = i; }
  }
  const inOldDrawdown = maxOldHigh > recentHigh * 1.04 && oldPeakIdx <= lastIdx - 6;

  const calcGain = (days) => {
    const base = win[Math.max(0, lastIdx - days)];
    return base?.close > 0 ? Number((((last.close - base.close) / base.close) * 100).toFixed(1)) : 0;
  };
  const last3MaxAbsPct = Math.max(...win.slice(-3).map((b) => Math.abs(b.pct)));
  const finalizeWave = (startDate, rawMinLow, rawMaxHigh) => {
    let minLow = rawMinLow;
    let maxHigh = rawMaxHigh;
    let cycleStartDate = startDate || '--';
    let maxWaveGainPct = minLow > 0 ? Number((((maxHigh - minLow) / minLow) * 100).toFixed(1)) : 0;
    // Hard invariant: 区间最大涨幅 must NEVER be less than 今日涨幅; if so, today is the start and maxWaveGainPct = today's pct!
    if (last.pct > 0 && maxWaveGainPct < last.pct) {
      const prevClose = lastIdx > 0 ? win[lastIdx - 1].close : last.open;
      minLow = prevClose > 0 ? prevClose : last.low;
      maxHigh = Math.max(last.high, last.close);
      maxWaveGainPct = Number(last.pct.toFixed(1));
      cycleStartDate = last.date;
    }
    const drawdownPct = maxHigh > 0 ? Number((((last.close - maxHigh) / maxHigh) * 100).toFixed(1)) : 0;
    return {
      cycleStartDate,
      minLow: Number(minLow.toFixed(2)),
      maxHigh: Number(maxHigh.toFixed(2)),
      maxWaveGainPct,
      drawdownPct,
      idleRecent: drawdownPct <= -12 && last3MaxAbsPct < 4.0,
      gain3d: calcGain(3),
      gain10d: calcGain(10),
      gain30d: calcGain(30)
    };
  };

  if (inOldDrawdown) {
    // Stock fell from an earlier wave and is NOW starting a fresh leg: locate the trough in the last 10 bars
    const segStart = Math.max(oldPeakIdx + 1, lastIdx - 10);
    let troughIdx = segStart;
    for (let i = segStart; i <= lastIdx; i++) {
      if (win[i].low < win[troughIdx].low) troughIdx = i;
    }
    waveStartIdx = troughIdx;
    for (let i = troughIdx; i <= lastIdx; i++) {
      if (win[i].pct >= 4.5) { waveStartIdx = i; break; }
    }
    const minLow = troughIdx > 0 ? Math.min(win[troughIdx].low, win[troughIdx - 1].close) : win[troughIdx].low;
    const maxHigh = Math.max(...win.slice(troughIdx).map((b) => b.high));
    return finalizeWave(win[waveStartIdx]?.date, minLow, maxHigh);
  }

  let maxHigh = -Infinity, peakIdx = 0;
  for (let i = 0; i < win.length; i++) {
    if (win[i].high > maxHigh) { maxHigh = win[i].high; peakIdx = i; }
  }
  let minLow = Infinity, lowIdx = 0;
  for (let i = 0; i <= peakIdx; i++) {
    if (win[i].low < minLow) { minLow = win[i].low; lowIdx = i; }
  }
  let startIdx = lowIdx;
  for (let i = lowIdx; i <= peakIdx; i++) {
    if (win[i].pct >= 5.0) { startIdx = i; break; }
  }
  const adjMinLow = lowIdx > 0 ? Math.min(minLow, win[lowIdx - 1].close) : minLow;
  return finalizeWave(win[startIdx]?.date, adjMinLow, maxHigh);
}

function summarizeAnomalyType(m, noticeDate, noticeTitle = '') {
  const title = noticeTitle || '';
  const datePrefix = noticeDate ? `${noticeDate.slice(5).replace('-', '/')} ` : '';
  // Strictly follow official exchange notice classification (never confuse 32-day maxWave with 10-day anomaly!)
  if (/严重异常/.test(title)) {
    if (m.gain30d >= 170) return `${datePrefix}30日200%严重异动`;
    if (m.gain10d >= 85) return `${datePrefix}10日100%严重异动`;
    return `${datePrefix}严重异常波动`;
  }
  if (/异常波动/.test(title)) {
    // Standard 3-trading-day ±20% deviation notice (A-share exchange rule)
    return `${datePrefix}3日20%异动`;
  }
  if (/风险提示/.test(title)) {
    return `${datePrefix}风险提示`;
  }
  const short = title.replace(/^[^:：]+[:：]/, '').slice(0, 12);
  return short ? `${datePrefix}${short}` : (datePrefix ? `${datePrefix}公告` : '近期无异动');
}

const anomalyCache = new Map();
async function fetchStockNoticeInfo(code, memberStats, latestDate = '') {
  if (anomalyCache.has(code)) return anomalyCache.get(code);
  try {
    const url = `https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=25&page_index=1&ann_type=A&stock_list=${code}&f_node=0&s_node=0`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return { text: '近期无异动', clarification: '' };
    const json = await res.json();
    const list = json?.data?.list || [];
    const hit = list.find((x) => /异常波动|严重异常|风险提示/.test(x.title || ''));
    const clarHit = list.find((x) => /澄清|不涉及|无关联|无关/.test(x.title || ''));
    const clarification = clarHit ? `${String(clarHit.notice_date || '').slice(5, 10).replace('-', '/')} 公告澄清` : '';
    let text = '近期无异动';
    if (hit) {
      const nDate = String(hit.notice_date || '').slice(0, 10);
      const refMs = latestDate ? new Date(`${latestDate}T00:00:00Z`).getTime() : Date.now();
      const noticeMs = nDate ? new Date(`${nDate}T00:00:00Z`).getTime() : 0;
      const ageDays = noticeMs ? (refMs - noticeMs) / 86_400_000 : 999;
      // Rule: anomaly notice older than 2 weeks (14 days) counts as 无异动
      if (ageDays <= 14) {
        text = summarizeAnomalyType(memberStats, nDate, hit.title || '');
      }
    }
    const out = { text, clarification };
    anomalyCache.set(code, out);
    return out;
  } catch {
    const out = { text: '近期无异动', clarification: '' };
    anomalyCache.set(code, out);
    return out;
  }
}

function isMemberRetreating(m) {
  return m.pct <= -4.5 || m.idleRecent || (m.drawdownPct <= -15 && m.pct < 2);
}

function getMemberRole(m, idx, maxWave) {
  if (isMemberRetreating(m)) return '退潮';
  if (idx === 0 && m.maxWaveGainPct === maxWave) return '总龙头';
  if (m.maxWaveGainPct >= maxWave * 0.65 || m.maxWaveGainPct >= 75) return '核心龙头';
  if (m.limitUps >= 2 || m.pct >= 9.5) return '前排补涨';
  return '后排跟随';
}

export async function detectMainlines(rankedL1 = [], rankedL2 = [], klineMap = {}, extraMetaMap = new Map(), prevMainlines = []) {
  const byCode = new Map();
  for (const s of rankedL1) {
    const kl = klineMap[s.code] || [];
    const last = kl.length ? kl[kl.length - 1] : null;
    const pct = last?.pct != null ? last.pct : s.pct;
    const close = last?.close != null ? last.close : s.close;
    const amountYi = last?.amount ? Number((last.amount / 1e8).toFixed(1)) : (s.amountYi || 0);
    let limitUps = s.limitUps || 0;
    if (kl.length >= 2) {
      limitUps = 0;
      const th = s.code.startsWith('30') || s.code.startsWith('68') ? 19.5 : 9.75;
      for (let i = kl.length - 1; i >= 0 && kl[i].pct >= th; i--) limitUps++;
    }
    byCode.set(s.code, {
      code: s.code,
      name: s.name,
      industry: s.industry || '',
      note: s.note || '',
      close,
      pct,
      limitUps,
      amountYi,
      ...calcWaveStats(kl)
    });
  }
  // Include ALL stocks present in mlKlineMap (never silently drop 粤宏远A, 天融信, 东方海洋, 南模生物, 昭衍新药!)
  for (const [code, kl] of Object.entries(klineMap)) {
    if (byCode.has(code) || !Array.isArray(kl) || kl.length < 5) continue;
    const meta = extraMetaMap.get(code) || {};
    if (!meta.name || meta.name === code) continue;
    const last = kl[kl.length - 1];
    let limitUps = 0;
    const th = code.startsWith('30') || code.startsWith('68') ? 19.5 : 9.75;
    for (let i = kl.length - 1; i >= 0 && kl[i].pct >= th; i--) limitUps++;
    byCode.set(code, {
      code,
      name: meta.name,
      industry: meta.industry || '',
      note: meta.note || '',
      close: last.close,
      pct: last.pct,
      limitUps,
      amountYi: Number(((last.amount || 0) / 1e8).toFixed(1)),
      ...calcWaveStats(kl)
    });
  }

  const all = [...byCode.values()];
  await Promise.all(all.map(async (s) => { s.concepts = await fetchConceptBoards(s.code); }));
  saveConceptCache();

  // Pass 1: Build raw candidate clusters
  const rawClusters = [];
  for (const def of THEME_DEFS) {
    const members = all.filter((s) => matchTheme(s, def));
    if (members.length < 2) continue;

    members.sort((a, b) => {
      const aEarly = a.cycleStartDate < b.cycleStartDate ? 8 : 0;
      const bEarly = b.cycleStartDate < a.cycleStartDate ? 8 : 0;
      const aLim = (a.limitUps >= 1 || a.pct >= 9.6) ? 18 : 0;
      const bLim = (b.limitUps >= 1 || b.pct >= 9.6) ? 18 : 0;
      const aScore = a.maxWaveGainPct * 1.15 + aEarly + aLim + (a.pct > 0 ? a.pct * 0.6 : 0);
      const bScore = b.maxWaveGainPct * 1.15 + bEarly + bLim + (b.pct > 0 ? b.pct * 0.6 : 0);
      return bScore - aScore;
    });

    const totalCount = members.length;
    const upCount = members.filter((m) => m.pct > 0).length;
    const strongToday = members.filter((m) => m.pct >= 5 || m.limitUps >= 1);
    const limitUpCount = members.filter((m) => m.limitUps >= 1 || m.pct >= 9.6).length;
    const retreatCount = members.filter(isMemberRetreating).length;
    const retreatRatio = retreatCount / totalCount;
    const maxBoards = Math.max(...members.map((m) => m.limitUps));
    const maxWave = Math.max(...members.map((m) => m.maxWaveGainPct));
    const avgPct = Number((members.reduce((a, b) => a + b.pct, 0) / totalCount).toFixed(2));
    const totalAmtYi = Number(members.reduce((a, b) => a + b.amountYi, 0).toFixed(1));
    if (strongToday.length === 0 && limitUpCount === 0 && maxWave < 30) continue;

    let temp = 38;
    temp += Math.min(18, maxWave * 0.1 + maxBoards * 5);
    temp += Math.min(26, limitUpCount * 6 + strongToday.length * 3);
    temp += Math.max(-18, Math.min(14, avgPct * 1.4));
    temp += Math.min(8, Math.log10(Math.max(1, totalAmtYi)) * 3.5);
    temp -= retreatCount * 9;
    if (retreatRatio >= 0.5) temp = Math.min(42, temp - 16);
    temp = Math.max(12, Math.min(98, Math.round(temp)));

    rawClusters.push({ def, members, totalCount, upCount, strongToday, limitUpCount, retreatCount, retreatRatio, maxBoards, maxWave, avgPct, totalAmtYi, temp });
  }

  // Pass 2: Piggyback fake-mainline filter!
  // Accept clusters from hottest to coolest (active new themes before old cycles);
  // reject a weaker/secondary theme if its strongToday stocks are hijacked from hotter themes!
  rawClusters.sort((a, b) => {
    const aOld = a.def.isOldCycle ? 1 : 0;
    const bOld = b.def.isOldCycle ? 1 : 0;
    if (aOld !== bOld) return aOld - bOld;
    return (b.strongToday.length - a.strongToday.length) || (b.temp - a.temp);
  });
  const claimedStrong = new Set();
  const accepted = [];
  for (const cl of rawClusters) {
    const exclusiveStrong = cl.strongToday.filter((m) => !claimedStrong.has(m.code));
    const exclusiveLimitUp = exclusiveStrong.filter((m) => m.limitUps >= 1 || m.pct >= 9.6).length;
    const hasNameCore = cl.members.some((m) => cl.def.keywords.some((kw) => (m.name || '').includes(kw)));
    const isSecondaryProne = cl.def.id === 'commercial_space' || cl.def.id === 'electronics';
    // Old-cycle revival MUST have its OWN exclusive limit-ups (>= 2) — never hijacked by 量子/网安 stocks!
    const isRevivalKeep = cl.def.isOldCycle && exclusiveLimitUp >= 2;
    const isRetreatKeep = cl.def.isOldCycle && cl.retreatRatio >= 0.5 && cl.maxWave >= 90;
    if (!isRevivalKeep && !isRetreatKeep) {
      if (cl.strongToday.length > 0 && exclusiveStrong.length === 0) continue;
      if (isSecondaryProne && (exclusiveStrong.length < 2 || !hasNameCore)) continue;
      // Old-cycle theme whose own stocks are NOT strongly reviving (all strong stocks borrowed from quantum!)
      if (cl.def.isOldCycle && exclusiveStrong.length < 2 && cl.retreatRatio < 0.5) continue;
    }
    for (const m of cl.strongToday) claimedStrong.add(m.code);
    accepted.push({ ...cl, exclusiveLimitUp, exclusiveStrongCount: exclusiveStrong.length });
  }

  // Pass 3: Zero-Preset Automatic Unknown New Mainline Discovery (F10 Concept Co-occurrence Clustering)
  // Automatically discovers ANY brand-new surging theme not in THEME_DEFS (e.g., 稀土永磁, 低空经济, 可控核聚变, 脑机接口...)
  const unclaimedStrong = all.filter((s) => (s.pct >= 6.5 || s.limitUps >= 1) && !claimedStrong.has(s.code));
  if (unclaimedStrong.length >= 3) {
    const boardHits = new Map();
    for (const s of unclaimedStrong) {
      const seenBoards = new Set();
      for (const b of (s.concepts || [])) {
        if (!b || seenBoards.has(b) || b.length < 2 || b.length > 10) continue;
        if (GENERIC_BOARD_REGEX.test(b) || isAlreadyCoveredByPreset(b)) continue;
        seenBoards.add(b);
        if (!boardHits.has(b)) boardHits.set(b, []);
        boardHits.get(b).push(s);
      }
    }
    const autoCands = [...boardHits.entries()]
      .map(([boardName, hits]) => {
        const limCnt = hits.filter((m) => m.limitUps >= 1 || m.pct >= 9.6).length;
        const avgP = hits.reduce((a, b) => a + b.pct, 0) / hits.length;
        return { boardName, hits, limCnt, score: limCnt * 3 + hits.length * 2 + avgP * 0.15 };
      })
      .filter((x) => x.hits.length >= 3 && x.limCnt >= 2)
      .sort((a, b) => b.score - a.score);

    let autoAdded = 0;
    for (const cand of autoCands) {
      if (autoAdded >= 2) break;
      const freshHits = cand.hits.filter((m) => !claimedStrong.has(m.code));
      const freshLim = freshHits.filter((m) => m.limitUps >= 1 || m.pct >= 9.6).length;
      if (freshHits.length < 3 || freshLim < 2) continue;

      const members = all.filter((s) =>
        (s.concepts || []).includes(cand.boardName) &&
        (s.pct >= 3.5 || s.limitUps >= 1 || (s.maxWaveGainPct || 0) >= 30)
      );
      if (members.length < 3) continue;
      members.sort((a, b) => (b.maxWaveGainPct * 1.15 + (b.pct > 0 ? b.pct * 0.6 : 0)) - (a.maxWaveGainPct * 1.15 + (a.pct > 0 ? a.pct * 0.6 : 0)));

      const totalCount = members.length;
      const upCount = members.filter((m) => m.pct > 0).length;
      const strongToday = members.filter((m) => m.pct >= 5 || m.limitUps >= 1);
      const limitUpCount = members.filter((m) => m.limitUps >= 1 || m.pct >= 9.6).length;
      const retreatCount = members.filter(isMemberRetreating).length;
      const retreatRatio = retreatCount / totalCount;
      const maxBoards = Math.max(...members.map((m) => m.limitUps));
      const maxWave = Math.max(...members.map((m) => m.maxWaveGainPct));
      const avgPct = Number((members.reduce((a, b) => a + b.pct, 0) / totalCount).toFixed(2));
      const totalAmtYi = Number(members.reduce((a, b) => a + b.amountYi, 0).toFixed(1));
      let temp = 40 + Math.min(18, maxWave * 0.1 + maxBoards * 5) + Math.min(26, limitUpCount * 6 + strongToday.length * 3) + Math.max(-18, Math.min(14, avgPct * 1.4)) + Math.min(8, Math.log10(Math.max(1, totalAmtYi)) * 3.5) - retreatCount * 9;
      if (retreatRatio >= 0.5) temp = Math.min(42, temp - 16);
      temp = Math.max(12, Math.min(98, Math.round(temp)));

      const autoDef = {
        id: `auto_${cand.boardName}`,
        name: cand.boardName,
        isOldCycle: false,
        isAutoDiscovered: true,
        adviceStrong: '全自动发现新主线：聚焦前排涨停先锋与20cm弹性，盯次日分歧承接',
        adviceMid: '新题材发酵观察：去弱留强只看前排辨识度，防一日游',
        adviceWeak: '新题材退潮，及时兑现不恋战'
      };
      for (const m of strongToday) claimedStrong.add(m.code);
      accepted.push({ def: autoDef, members, totalCount, upCount, strongToday, limitUpCount, retreatCount, retreatRatio, maxBoards, maxWave, avgPct, totalAmtYi, temp, exclusiveLimitUp: freshLim, exclusiveStrongCount: freshHits.length });
      autoAdded++;
    }
  }

  const results = [];
  let latestDate = '';
  for (const kl of Object.values(klineMap)) {
    const ld = kl?.[kl.length - 1]?.date || '';
    if (ld > latestDate) latestDate = ld;
  }
  const refMs = latestDate ? new Date(`${latestDate}T00:00:00Z`).getTime() : Date.now();

  for (const cl of accepted) {
    const { def, members, totalCount, upCount, strongToday, limitUpCount, retreatCount, retreatRatio, maxBoards, maxWave, avgPct, totalAmtYi, exclusiveLimitUp = 0 } = cl;
    let temp = cl.temp;
    const leader = members[0];
    const upRatio = upCount / totalCount;

    let stage = '分歧震荡';
    let advice = def.adviceMid;
    if (retreatRatio >= 0.5 || (retreatCount >= 2 && upRatio < 0.5) || avgPct < -1.5) {
      stage = '大幅退潮';
      advice = def.adviceWeak;
      temp = Math.min(42, temp); // Strictly cap temperature <= 42° whenever stage is 大幅退潮
    } else if (def.isOldCycle && exclusiveLimitUp >= 2 && strongToday.length >= 2) {
      stage = '老主线复辟';
      advice = def.adviceStrong;
    } else if (temp >= 80 && limitUpCount >= 2) {
      stage = temp >= 90 ? '高潮主升' : '主升发酵';
      advice = def.adviceStrong;
    } else if (temp >= 62 && upRatio >= 0.55) {
      stage = '主升/强化';
      advice = def.adviceStrong;
    } else if (limitUpCount >= 1 && upCount >= 2) {
      stage = '启动/回流';
      advice = def.adviceMid;
    }

    // Carry forward yesterday's members for this active mainline so every stock stays visible for >= 2 trading days
    const prevMlMatch = (prevMainlines || []).find((p) => p.id === def.id);
    const mergedMembers = [...members];
    if (prevMlMatch?.members?.length) {
      const curCodes = new Set(mergedMembers.map((m) => m.code));
      for (const pm of prevMlMatch.members) {
        if (!curCodes.has(pm.code) && byCode.has(pm.code)) {
          mergedMembers.push(byCode.get(pm.code));
          curCodes.add(pm.code);
        }
      }
    }
    const picked = mergedMembers.slice(0, 18);
    const notices = await Promise.all(picked.map((m) => fetchStockNoticeInfo(m.code, m, latestDate)));
    const topMembers = picked.map((m, i) => ({
      ...m,
      role: getMemberRole(m, i, maxWave),
      latestAnomaly: notices[i].text,
      clarification: notices[i].clarification
    }));

    // Detect brand-new mainline: >= 75% of members ignited within the last 7 calendar days (vs month-old mature themes)
    const recentStartCount = picked.filter((m) => {
      if (!m.cycleStartDate || m.cycleStartDate === '--') return false;
      const age = (refMs - new Date(`${m.cycleStartDate}T00:00:00Z`).getTime()) / 86_400_000;
      return age <= 7;
    }).length;
    const isFreshToBoard = prevMainlines.length > 0 && !prevMainlines.some((p) => p.id === def.id);
    const isNew = stage !== '大幅退潮' && !def.isOldCycle && picked.length > 0 && (recentStartCount / picked.length >= 0.75 || isFreshToBoard);

    const retreatNote =
      retreatCount > 0
        ? `警示：梯队内 ${retreatCount}/${totalCount} 只处于大跌/退潮状态（留意高低切换与跷跷板）`
        : '';

    results.push({
      id: def.id,
      name: def.name,
      boardCode: def.boardCode || null,
      temperature: temp,
      stage,
      isNew,
      inactiveDays: 0,
      advice,
      leaderName: leader.name,
      leaderCode: leader.code,
      leaderPct: leader.pct,
      maxBoards,
      maxWave,
      totalCount: mergedMembers.length,
      upCount,
      limitUpCount,
      retreatCount,
      avgPct,
      totalAmtYi,
      retreatNote,
      members: topMembers
    });
  }

  // Strict 2-Trading-Day Retention Rule:
  // Any mainline present on T-1 (with inactiveDays < 1) MUST remain visible on day T (with live updated members!)
  const presentIds = new Set(results.map((r) => r.id));
  for (const prevMl of (prevMainlines || [])) {
    if (!prevMl?.id || presentIds.has(prevMl.id)) continue;
    if ((prevMl.inactiveDays || 0) >= 1) continue;
    const def = THEME_DEFS.find((d) => d.id === prevMl.id);
    const updatedByCode = new Map();
    for (const pm of (prevMl.members || [])) {
      updatedByCode.set(pm.code, byCode.get(pm.code) || pm);
    }
    if (def) {
      for (const s of all) {
        if (!updatedByCode.has(s.code) && matchTheme(s, def)) {
          updatedByCode.set(s.code, s);
        }
      }
    }
    const updatedMembers = [...updatedByCode.values()];
    if (!updatedMembers.length) continue;
    updatedMembers.sort((a, b) => (b.maxWaveGainPct || 0) - (a.maxWaveGainPct || 0));
    const totalCount = updatedMembers.length;
    const upCount = updatedMembers.filter((m) => (m.pct || 0) > 0).length;
    const limitUpCount = updatedMembers.filter((m) => (m.limitUps || 0) >= 1 || (m.pct || 0) >= 9.6).length;
    const retreatCount = updatedMembers.filter(isMemberRetreating).length;
    const maxBoards = Math.max(...updatedMembers.map((m) => m.limitUps || 0));
    const maxWave = Math.max(...updatedMembers.map((m) => m.maxWaveGainPct || 0));
    const avgPct = Number((updatedMembers.reduce((a, b) => a + (b.pct || 0), 0) / totalCount).toFixed(2));
    const totalAmtYi = Number(updatedMembers.reduce((a, b) => a + (b.amountYi || 0), 0).toFixed(1));
    const isRetreat = retreatCount / totalCount >= 0.5 || avgPct < -1.0;
    const temp = Math.max(12, Math.min(isRetreat ? 40 : 52, Math.round(36 + avgPct * 2.5 - retreatCount * 6)));
    const stage = isRetreat ? '大幅退潮' : '分歧/退潮观察';
    const picked = updatedMembers.slice(0, 10);
    const notices = await Promise.all(picked.map((m) => fetchStockNoticeInfo(m.code, m, latestDate)));
    const topMembers = picked.map((m, i) => ({
      ...m,
      role: getMemberRole(m, i, maxWave),
      latestAnomaly: notices[i].text,
      clarification: notices[i].clarification
    }));
    results.push({
      id: prevMl.id,
      name: prevMl.name,
      temperature: temp,
      stage,
      isNew: false,
      inactiveDays: (prevMl.inactiveDays || 0) + 1,
      advice: def?.adviceWeak || '昨日主线退潮保留观察（至少保留2个交易日），谨防补跌',
      leaderName: topMembers[0].name,
      leaderCode: topMembers[0].code,
      leaderPct: topMembers[0].pct,
      maxBoards,
      maxWave,
      totalCount,
      upCount,
      limitUpCount,
      retreatCount,
      avgPct,
      totalAmtYi,
      retreatNote: `保留观察(T+1)：梯队内 ${retreatCount}/${totalCount} 只退潮，按规则至少保留 2 个交易日`,
      members: topMembers
    });
    presentIds.add(prevMl.id);
  }

  results.sort((a, b) => {
    const aRet = (a.stage === '大幅退潮' || (a.inactiveDays || 0) > 0) ? 1 : 0;
    const bRet = (b.stage === '大幅退潮' || (b.inactiveDays || 0) > 0) ? 1 : 0;
    if (aRet !== bRet) return aRet - bRet;
    const aRev = a.stage === '老主线复辟' ? 1 : 0;
    const bRev = b.stage === '老主线复辟' ? 1 : 0;
    if (aRev !== bRev && Math.abs(a.temperature - b.temperature) < 20) return bRev - aRev;
    return b.temperature - a.temperature;
  });
  const activeKeep = results.filter((r) => (r.inactiveDays || 0) === 0).slice(0, 8);
  const retainedKeep = results.filter((r) => (r.inactiveDays || 0) === 1);
  return [...activeKeep, ...retainedKeep];
}
