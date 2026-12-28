// Dual-source A-share data fetcher: Tencent Finance (rock-solid primary) + Eastmoney (LHB & fallback)

import { parseKlines, enrichIndicators } from './indicators.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

export function toSecId(code) {
  if (code.includes('.')) return code;
  return code.startsWith('6') ? `1.${code}` : `0.${code}`;
}

export function toTencentSymbol(code) {
  if (code.includes('.')) {
    const [mkt, num] = code.split('.');
    return (mkt === '1' ? 'sh' : 'sz') + num;
  }
  return (code.startsWith('6') ? 'sh' : 'sz') + code;
}

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function parseTencentKlines(rows = [], floatSharesWan = 0) {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const [date, o, c, h, l, v] = rows[i];
    const open = Number(o);
    const close = Number(c);
    const high = Number(h);
    const low = Number(l);
    const volume = Number(v); // in lots (手)
    const prevClose = i > 0 ? Number(rows[i - 1][2]) : open;
    const chg = Number((close - prevClose).toFixed(3));
    const pct = prevClose > 0 ? Number((((close - prevClose) / prevClose) * 100).toFixed(2)) : 0;
    const amplitude = prevClose > 0 ? Number((((high - low) / prevClose) * 100).toFixed(2)) : 0;
    const amount = Number((volume * 100 * ((open + close + high + low) / 4)).toFixed(0));
    const turnover = floatSharesWan > 0 ? Number(((volume / (floatSharesWan * 100)) * 100).toFixed(2)) : 0;
    out.push({ date, open, close, high, low, volume, amount, amplitude, pct, chg, turnover });
  }
  return out;
}

export async function fetchStockKline(code, limit = 100) {
  const sym = toTencentSymbol(code);
  try {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},day,,,${limit},qfq`;
    const json = await fetchJson(url);
    const node = json?.data?.[sym];
    const rawDays = node?.qfqday || node?.day;
    if (rawDays && rawDays.length) {
      const qt = node?.qt?.[sym] || [];
      const name = qt[1] || code;
      const floatCapYi = Number(qt[44] || 0);
      const latestTurnover = Number(qt[38] || 0);
      const curPrice = Number(qt[3] || rawDays[rawDays.length - 1][2] || 1);
      const floatSharesWan = floatCapYi > 0 && curPrice > 0 ? (floatCapYi * 1e4) / curPrice : 0;
      const parsed = parseTencentKlines(rawDays, floatSharesWan);
      if (parsed.length && latestTurnover > 0) {
        parsed[parsed.length - 1].turnover = latestTurnover;
      }
      return {
        code: sym.slice(2),
        secid: toSecId(code),
        name,
        floatCapYi: Number(floatCapYi.toFixed(1)),
        klines: enrichIndicators(parsed)
      };
    }
  } catch {
    // fallback to Eastmoney
  }

  // Fallback 2: Sina Finance (100+ trading days, very reliable)
  try {
    const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${sym}&scale=240&ma=no&datalen=${limit}`;
    const rows = await fetchJson(url, 8000);
    if (Array.isArray(rows) && rows.length) {
      const parsed = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const open = Number(r.open);
        const close = Number(r.close);
        const high = Number(r.high);
        const low = Number(r.low);
        const volShares = Number(r.volume);
        const volume = Math.round(volShares / 100); // lots
        const prevClose = i > 0 ? Number(rows[i - 1].close) : open;
        const chg = Number((close - prevClose).toFixed(3));
        const pct = prevClose > 0 ? Number((((close - prevClose) / prevClose) * 100).toFixed(2)) : 0;
        const amplitude = prevClose > 0 ? Number((((high - low) / prevClose) * 100).toFixed(2)) : 0;
        const amount = Math.round(volShares * ((open + close + high + low) / 4));
        parsed.push({ date: r.day, open, close, high, low, volume, amount, amplitude, pct, chg, turnover: 0 });
      }
      return {
        code: sym.slice(2),
        secid: toSecId(code),
        name: code,
        floatCapYi: 0,
        klines: enrichIndicators(parsed)
      };
    }
  } catch {
    // fallback to Eastmoney
  }

  try {
    const secid = toSecId(code);
    const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=1&end=20500101&lmt=${limit}`;
    const json = await fetchJson(url);
    if (!json?.data?.klines) return null;
    return {
      code: json.data.code,
      secid,
      name: json.data.name,
      floatCapYi: 0,
      klines: enrichIndicators(parseKlines(json.data.klines))
    };
  } catch {
    return null;
  }
}

export async function fetchLiveQuotesBatch(codes = []) {
  const unique = [...new Set(codes.filter(Boolean))];
  const map = new Map();
  const chunkSize = 45;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const syms = chunk.map(toTencentSymbol).join(',');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const res = await fetch(`https://qt.gtimg.cn/q=${syms}`, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const text = new TextDecoder('gbk').decode(await res.arrayBuffer());
      for (const line of text.split(';')) {
        const m = line.match(/v_((?:sh|sz)\d{6})="([^"]+)"/);
        if (!m) continue;
        const sym = m[1];
        const code = sym.slice(2);
        const f = m[2].split('~');
        const name = f[1] || code;
        const close = Number(f[3]);
        const prevClose = Number(f[4]);
        const open = Number(f[5]);
        const volume = Number(f[6]); // lots (手)
        const rawDate = String(f[30] || '').slice(0, 8);
        const date = rawDate.length === 8 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : '';
        const pct = Number(f[32]);
        const high = Number(f[33]);
        const low = Number(f[34]);
        const amountWan = Number(f[37]);
        const turnover = Number(f[38]);
        const floatCapYi = Number(f[44] || 0);
        if (date && close > 0) {
          map.set(code, {
            code,
            sym,
            name,
            floatCapYi: Number(floatCapYi.toFixed(1)),
            bar: {
              date,
              open: open > 0 ? open : close,
              close,
              high: high > 0 ? high : Math.max(open || close, close),
              low: low > 0 ? low : Math.min(open || close, close),
              volume,
              amount: Math.round(amountWan * 1e4),
              amplitude: prevClose > 0 ? Number((((high - low) / prevClose) * 100).toFixed(2)) : 0,
              pct: Number.isFinite(pct) ? pct : 0,
              chg: Number((close - prevClose).toFixed(3)),
              turnover: Number.isFinite(turnover) ? turnover : 0
            }
          });
        }
      }
    } catch { /* skip failed chunk */ }
  }
  return map;
}

export async function fetchStockMeta(code) {
  try {
    const secid = toSecId(code);
    const url = `https://push2.eastmoney.com/api/qt/stock/get?secid=${secid}&fields=f117,f127`;
    const json = await fetchJson(url, 4000);
    const d = json?.data || {};
    return {
      industry: d.f127 || '热点主线',
      floatCapYi: d.f117 ? Number((d.f117 / 1e8).toFixed(1)) : 0
    };
  } catch {
    return { industry: '热点主线', floatCapYi: 0 };
  }
}

export async function fetchMarketSnapshot() {
  const indices = [
    ['1.000001', 'sh000001', '上证指数'],
    ['0.399001', 'sz399001', '深证成指'],
    ['0.399006', 'sz399006', '创业板指'],
    ['1.000688', 'sh000688', '科创50']
  ];
  // Primary: Tencent batch live index quote (fast, always up-to-date intraday & post-close)
  const liveBySym = new Map();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://qt.gtimg.cn/q=${indices.map((x) => x[1]).join(',')}`, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const text = new TextDecoder('gbk').decode(await res.arrayBuffer());
      for (const line of text.split(';')) {
        const m = line.match(/v_((?:sh|sz)\d{6})="([^"]+)"/);
        if (!m) continue;
        const f = m[2].split('~');
        const close = Number(f[3]);
        const pct = Number(f[32]);
        const amountWan = Number(f[37]);
        const rawDate = String(f[30] || '').slice(0, 8);
        const date = rawDate.length === 8 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : '';
        if (date && close > 0) {
          liveBySym.set(m[1], { close, pct, amountYi: Number((amountWan / 1e4).toFixed(0)), date });
        }
      }
    }
  } catch { /* fallback below */ }

  const results = [];
  for (const [secid, sym, label] of indices) {
    const q = liveBySym.get(sym);
    if (q) {
      results.push({ name: label, ...q });
      continue;
    }
    try {
      const k = await fetchStockKline(secid, 5);
      const last = k?.klines?.[k.klines.length - 1];
      if (last) {
        results.push({
          name: label,
          close: last.close,
          pct: last.pct,
          amountYi: Number((last.amount / 1e8).toFixed(0)),
          date: last.date
        });
      }
    } catch { /* ignore */ }
  }
  return results;
}

export async function fetchRecentLhb(daysBack = 7) {
  const d = new Date();
  d.setDate(d.getDate() - daysBack);
  const minDate = d.toISOString().slice(0, 10);
  const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=TRADE_DATE,BILLBOARD_NET_AMT&sortTypes=-1,-1&pageSize=120&pageNumber=1&reportName=RPT_DAILYBILLBOARD_DETAILSNEW&columns=SECURITY_CODE,SECURITY_NAME_ABBR,TRADE_DATE,EXPLAIN,CLOSE_PRICE,CHANGE_RATE,BILLBOARD_NET_AMT,TURNOVERRATE&filter=(TRADE_DATE%3E%3D%27${minDate}%27)`;
  try {
    const json = await fetchJson(url, 8000);
    const rows = json?.result?.data || [];
    const byCode = new Map();
    for (const r of rows) {
      const code = r.SECURITY_CODE;
      if (!code || r.SECURITY_NAME_ABBR?.includes('ST')) continue;
      if (!byCode.has(code)) {
        byCode.set(code, {
          code,
          name: r.SECURITY_NAME_ABBR,
          latestDate: String(r.TRADE_DATE).slice(0, 10),
          explain: r.EXPLAIN || '',
          netAmtWan: Number(((r.BILLBOARD_NET_AMT || 0) / 1e4).toFixed(0)),
          appearances: 1
        });
      } else {
        byCode.get(code).appearances += 1;
      }
    }
    return byCode;
  } catch {
    return new Map();
  }
}

const FALLBACK_ACTIVE_POOL = [
  { code: '000888', name: '峨眉山A', industry: '旅游消费/主板' },
  { code: '002724', name: '海洋王', industry: '玄学/工业主板' },
  { code: '002212', name: '天融信', industry: '网络安全/主板' },
  { code: '603119', name: '浙江荣泰', industry: '机器人/汽配主板' },
  { code: '600536', name: '中国软件', industry: '国产软件/主板' },
  { code: '000977', name: '浪潮信息', industry: '算力服务器/主板' },
  { code: '002261', name: '拓维信息', industry: '华为鸿蒙/主板' },
  { code: '002362', name: '汉王科技', industry: 'AI应用/主板' },
  { code: '600756', name: '浪潮软件', industry: '国产信创/主板' },
  { code: '000066', name: '中国长城', industry: '国产芯片/主板' },
  { code: '603019', name: '中科曙光', industry: '算力中军/主板' },
  { code: '002230', name: '科大讯飞', industry: 'AI大模型/主板' },
  { code: '000678', name: '襄阳轴承', industry: '机器人/汽配主板' },
  { code: '002086', name: '东方海洋', industry: '老周期观察/主板' }
];

export async function fetchTopActiveCandidates(limit = 22) {
  const urls = [
    `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=35&po=1&np=1&fltt=2&invt=2&fid=f3&fs=m:0+t:6,m:1+t:2&fields=f12,f14,f2,f3,f6,f8,f21,f100`,
    `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=15&po=1&np=1&fltt=2&invt=2&fid=f3&fs=m:0+t:80&fields=f12,f14,f2,f3,f6,f8,f21,f100`
  ];
  const out = [];
  for (const url of urls) {
    try {
      const json = await fetchJson(url, 5000);
      const rows = json?.data?.diff || [];
      for (const r of rows) {
        if (!r.f12 || !r.f14 || r.f14.includes('ST') || r.f14.includes('退')) continue;
        if ((r.f6 || 0) / 1e8 >= 4.5 && (r.f3 || 0) >= 3.5) {
          out.push({
            code: r.f12,
            name: r.f14,
            industry: r.f100 || '热点题材',
            floatCapYi: Number(((r.f21 || 0) / 1e8).toFixed(1))
          });
        }
      }
    } catch { /* fallback below */ }
  }
  return (out.length >= 6 ? out : FALLBACK_ACTIVE_POOL).slice(0, limit);
}

// Cache mapping Eastmoney concept board names -> BKxxxx codes for zero-preset auto-discovery backfill
let _conceptBoardCodeMap = null;
export async function findConceptBoardCode(boardName) {
  if (!boardName) return null;
  if (!_conceptBoardCodeMap) {
    _conceptBoardCodeMap = new Map();
    try {
      const json = await fetchJson(
        `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=500&po=1&np=1&ut=bd1d9ddb04089700cf9c27f6f7426281&fltt=2&invt=2&fid=f3&fs=m:90+t:3+f:!50&fields=f12,f14`,
        6000
      );
      for (const r of (json?.data?.diff || [])) {
        if (r?.f12 && r?.f14) _conceptBoardCodeMap.set(r.f14, r.f12);
      }
    } catch { /* ignore */ }
  }
  return _conceptBoardCodeMap.get(boardName) || null;
}

// Fetch top gainers AND top-turnover core capacity leaders of an Eastmoney concept board (BKxxxx)
// Prevents omitting e.g. 中国稀土 (+4.32%, 23.8亿), 龙蟠科技 (+10.04%), 启明星辰 (+9.98%)
export async function fetchConceptBoardLeaders(boardCode, limitGainers = 14, limitByAmount = 6) {
  if (!boardCode) return [];
  const seen = new Set();
  const out = [];
  const pull = async (fid, pz) => {
    try {
      const url = `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=${pz}&po=1&np=1&ut=bd1d9ddb04089700cf9c27f6f7426281&fltt=2&invt=2&fid=${fid}&fs=b:${boardCode}+f:!50&fields=f12,f14,f2,f3,f6,f100`;
      const json = await fetchJson(url, 5000);
      for (const r of (json?.data?.diff || [])) {
        if (!r?.f12 || !r?.f14 || seen.has(r.f12)) continue;
        if (r.f14.includes('ST') || r.f14.includes('退') || /^[NC]/.test(r.f14)) continue;
        // Skip Beijing Exchange (92/8/4) since Sina daily K-line endpoint focuses on SH/SZ
        if (/^(92|8|4)/.test(r.f12)) continue;
        const pct = Number(r.f3 || 0);
        const amtYi = (r.f6 || 0) / 1e8;
        if (fid === 'f6' && (pct < 2.0 || amtYi < 3.0)) continue;
        if (fid === 'f3' && (pct < 3.5 || amtYi < 1.0)) continue;
        seen.add(r.f12);
        out.push({ code: r.f12, name: r.f14, industry: r.f100 || '', pct, amountYi: Number(amtYi.toFixed(1)) });
      }
    } catch { /* ignore */ }
  };
  await Promise.all([pull('f3', limitGainers), pull('f6', limitByAmount)]);
  return out;
}

// Fetch top surging A-share stocks across Mainboard + ChiNext + STAR purely for L0 mainline discovery
export async function fetchMainlineMarketSurgers(limit = 50) {
  const urls = [
    `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=60&po=1&np=1&fltt=2&invt=2&fid=f3&fs=m:0+t:6,m:1+t:2&fields=f12,f14,f2,f3,f6,f100`,
    `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=40&po=1&np=1&fltt=2&invt=2&fid=f3&fs=m:0+t:80,m:1+t:23&fields=f12,f14,f2,f3,f6,f100`
  ];
  const seen = new Set();
  const out = [];
  for (const url of urls) {
    try {
      const json = await fetchJson(url, 5000);
      for (const r of (json?.data?.diff || [])) {
        if (!r.f12 || !r.f14 || seen.has(r.f12)) continue;
        if (r.f14.includes('ST') || r.f14.includes('退') || /^[NC]/.test(r.f14)) continue;
        const pct = Number(r.f3 || 0);
        const amtYi = (r.f6 || 0) / 1e8;
        const minAmt = pct >= 9.5 ? 0.6 : 1.5;
        if (pct >= 6.5 && amtYi >= minAmt) {
          seen.add(r.f12);
          out.push({ code: r.f12, name: r.f14, industry: r.f100 || '热点题材', pct });
        }
      }
    } catch { /* ignore */ }
  }
  out.sort((a, b) => b.pct - a.pct);
  return out.slice(0, limit);
}
