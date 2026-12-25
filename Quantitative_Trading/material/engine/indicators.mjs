// Technical indicator calculations for A-share daily OHLCV K-lines

export function parseKlines(rawKlines = []) {
  return rawKlines.map((row) => {
    const [date, open, close, high, low, volume, amount, amp, pct, chg, turnover] = row.split(',');
    return {
      date,
      open: Number(open),
      close: Number(close),
      high: Number(high),
      low: Number(low),
      volume: Number(volume),
      amount: Number(amount),
      amplitude: Number(amp),
      pct: Number(pct),
      chg: Number(chg),
      turnover: Number(turnover)
    };
  });
}

function calcEMA(values, period) {
  const k = 2 / (period + 1);
  const out = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    prev = i === 0 ? v : v * k + prev * (1 - k);
    out.push(Number(prev.toFixed(4)));
  }
  return out;
}

function calcMA(values, period) {
  return values.map((_, idx) => {
    if (idx + 1 < period) return null;
    let sum = 0;
    for (let j = idx - period + 1; j <= idx; j++) sum += values[j];
    return Number((sum / period).toFixed(3));
  });
}

export function enrichIndicators(klines) {
  if (!klines.length) return [];
  const closes = klines.map((k) => k.close);
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const expma1 = calcEMA(closes, 5);
  const expma2 = calcEMA(closes, 10);
  const expma3 = calcEMA(closes, 20);
  const expma4 = calcEMA(closes, 60);

  // MACD (12, 26, 9)
  const ema12 = calcEMA(closes, 12);
  const ema26 = calcEMA(closes, 26);
  const dif = ema12.map((v, i) => Number((v - ema26[i]).toFixed(4)));
  const dea = calcEMA(dif, 9);
  const macd = dif.map((v, i) => Number(((v - dea[i]) * 2).toFixed(4)));

  // KDJ (9, 3, 3)
  let kVal = 50;
  let dVal = 50;
  const kArr = [];
  const dArr = [];
  const jArr = [];
  for (let i = 0; i < klines.length; i++) {
    const start = Math.max(0, i - 8);
    let low9 = Infinity;
    let high9 = -Infinity;
    for (let j = start; j <= i; j++) {
      if (klines[j].low < low9) low9 = klines[j].low;
      if (klines[j].high > high9) high9 = klines[j].high;
    }
    const rsv = high9 === low9 ? 50 : ((klines[i].close - low9) / (high9 - low9)) * 100;
    kVal = (2 / 3) * kVal + (1 / 3) * rsv;
    dVal = (2 / 3) * dVal + (1 / 3) * kVal;
    const jVal = 3 * kVal - 2 * dVal;
    kArr.push(Number(kVal.toFixed(2)));
    dArr.push(Number(dVal.toFixed(2)));
    jArr.push(Number(jVal.toFixed(2)));
  }

  // RSI (6, 12, 24)
  const calcRSI = (period) => {
    const res = [];
    let avgGain = 0;
    let avgLoss = 0;
    for (let i = 0; i < closes.length; i++) {
      if (i === 0) {
        res.push(50);
        continue;
      }
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      if (i <= period) {
        avgGain += gain / period;
        avgLoss += loss / period;
      } else {
        avgGain = (avgGain * (period - 1) + gain) / period;
        avgLoss = (avgLoss * (period - 1) + loss) / period;
      }
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
      res.push(Number(rsi.toFixed(2)));
    }
    return res;
  };
  const rsi6 = calcRSI(6);
  const rsi12 = calcRSI(12);
  const rsi24 = calcRSI(24);

  return klines.map((k, i) => ({
    ...k,
    ma5: ma5[i],
    ma10: ma10[i],
    ma20: ma20[i],
    expma1: Number(expma1[i].toFixed(3)),
    expma2: Number(expma2[i].toFixed(3)),
    expma3: Number(expma3[i].toFixed(3)),
    expma4: Number(expma4[i].toFixed(3)),
    dif: dif[i],
    dea: dea[i],
    macd: macd[i],
    k: kArr[i],
    d: dArr[i],
    j: jArr[i],
    rsi6: rsi6[i],
    rsi12: rsi12[i],
    rsi24: rsi24[i]
  }));
}

export function isMainBoard(code = '') {
  return code.startsWith('00') || code.startsWith('60');
}

export function countConsecutiveLimitUps(klines, idx, code = '') {
  let count = 0;
  const threshold = code.startsWith('30') || code.startsWith('68') ? 19.5 : 9.75;
  for (let i = idx; i >= 0; i--) {
    if (klines[i].pct >= threshold) {
      count++;
    } else {
      break;
    }
  }
  return count;
}
