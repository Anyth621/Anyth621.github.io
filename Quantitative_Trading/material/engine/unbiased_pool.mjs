// Date-neutral, broad-market A-share universe (multi-sector, no Dec-2026 hindsight bias)
// Used for honest zero-lookahead 3-month backtesting alongside point-in-time historical LHB.

export const BROAD_MARKET_BENCHMARK_POOL = [
  // 科技 / 软件 / 半导体 / 算力
  { code: '000066', name: '中国长城', industry: '国产芯片' },
  { code: '000977', name: '浪潮信息', industry: '算力服务器' },
  { code: '002230', name: '科大讯飞', industry: '人工智能' },
  { code: '002371', name: '北方华创', industry: '半导体设备' },
  { code: '600536', name: '中国软件', industry: '国产软件' },
  { code: '603019', name: '中科曙光', industry: '算力中军' },
  { code: '002156', name: '通富微电', industry: '芯片封测' },
  { code: '600584', name: '长电科技', industry: '芯片封测' },
  { code: '002049', name: '紫光国微', industry: '特种芯片' },
  { code: '603501', name: '韦尔股份', industry: '半导体设计' },
  { code: '000063', name: '中兴通讯', industry: '通信设备' },
  { code: '600050', name: '中国联通', industry: '通信运营' },
  { code: '300059', name: '东方财富', industry: '互联网金融' },
  { code: '300033', name: '同花顺', industry: '金融科技' },
  { code: '300308', name: '中际旭创', industry: '光模块' },
  { code: '300502', name: '新易盛', industry: '光模块' },
  // 消费 / 医药 / 酿酒 / 家电 / 旅游
  { code: '000858', name: '五粮液', industry: '白酒消费' },
  { code: '600887', name: '伊利股份', industry: '乳品消费' },
  { code: '000333', name: '美的集团', industry: '白色家电' },
  { code: '000651', name: '格力电器', industry: '白色家电' },
  { code: '601888', name: '中国中免', industry: '免税零售' },
  { code: '600276', name: '恒瑞医药', industry: '创新药' },
  { code: '603259', name: '药明康德', industry: 'CXO医药' },
  { code: '000538', name: '云南白药', industry: '中药消费' },
  { code: '002304', name: '洋河股份', industry: '白酒消费' },
  { code: '600690', name: '海尔智家', industry: '家电消费' },
  { code: '000729', name: '燕京啤酒', industry: '啤酒消费' },
  // 汽车 / 机器人 / 机械 / 军工 / 新能源
  { code: '002594', name: '比亚迪', industry: '新能源汽车' },
  { code: '601127', name: '赛力斯', industry: '华为汽车' },
  { code: '000625', name: '长安汽车', industry: '整车制造' },
  { code: '600104', name: '上汽集团', industry: '整车制造' },
  { code: '002050', name: '三花智控', industry: '机器人/汽配' },
  { code: '601689', name: '拓普集团', industry: '机器人/汽配' },
  { code: '002475', name: '立讯精密', industry: '消费电子' },
  { code: '002241', name: '歌尔股份', industry: '消费电子' },
  { code: '600031', name: '三一重工', industry: '工程机械' },
  { code: '000157', name: '中联重科', industry: '工程机械' },
  { code: '600760', name: '中航沈飞', industry: '航空军工' },
  { code: '600893', name: '航发动力', industry: '航空军工' },
  { code: '300750', name: '宁德时代', industry: '锂电池' },
  { code: '601012', name: '隆基绿能', industry: '光伏设备' },
  { code: '002459', name: '晶澳科技', industry: '光伏设备' },
  { code: '300274', name: '阳光电源', industry: '储能逆变器' },
  // 金融 / 周期 / 化工 / 有色 / 基建
  { code: '600030', name: '中信证券', industry: '券商金融' },
  { code: '601688', name: '华泰证券', industry: '券商金融' },
  { code: '601318', name: '中国平安', industry: '保险金融' },
  { code: '601899', name: '紫金矿业', industry: '有色金属' },
  { code: '600309', name: '万华化学', industry: '基础化工' },
  { code: '601600', name: '中国铝业', industry: '有色铝业' },
  { code: '601088', name: '中国神华', industry: '煤炭能源' },
  { code: '601668', name: '中国建筑', industry: '建筑基建' },
  { code: '601919', name: '中远海控', industry: '航运周期' },
  { code: '000725', name: '京东方A', industry: '面板电子' },
  { code: '000100', name: 'TCL科技', industry: '面板电子' },
  // 中小盘活跃样本（跨周期自然涨跌，非仅12月强势股）
  { code: '002195', name: '岩山科技', industry: 'AI/智驾主板' },
  { code: '600733', name: '北汽蓝谷', industry: '新能源车主板' },
  { code: '002229', name: '鸿博股份', industry: '算力主板' },
  { code: '600171', name: '上海贝岭', industry: '半导体主板' },
  { code: '002131', name: '利欧股份', industry: 'AI营销主板' },
  { code: '600611', name: '大众交通', industry: '网约车主板' },
  { code: '000831', name: '中国稀土', industry: '稀土永磁主板' },
  { code: '002384', name: '东山精密', industry: '电子PCB主板' },
  { code: '603986', name: '兆易创新', industry: '存储芯片主板' },
  { code: '002415', name: '海康威视', industry: '安防AI主板' }
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// Fetch point-in-time historical Dragon-Tiger List evenly across 3 monthly windows (Sep-Oct, Oct-Nov, Nov-Dec)
export async function fetchHistoricalLhbByDate() {
  const windows = [
    ['2026-09-15', '2026-10-15'],
    ['2026-10-16', '2026-11-15'],
    ['2026-11-16', '2026-12-22']
  ];
  const byDate = new Map();
  for (const [beg, end] of windows) {
    for (let page = 1; page <= 2; page++) {
      const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?sortColumns=TRADE_DATE&sortTypes=-1&pageSize=500&pageNumber=${page}&reportName=RPT_DAILYBILLBOARD_DETAILSNEW&columns=SECURITY_CODE,SECURITY_NAME_ABBR,TRADE_DATE,EXPLAIN,BILLBOARD_NET_AMT&filter=(TRADE_DATE%3E%3D%27${beg}%27)(TRADE_DATE%3C%3D%27${end}%27)`;
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA } });
        if (!res.ok) break;
        const json = await res.json();
        const rows = json?.result?.data || [];
        if (!rows.length) break;
        for (const r of rows) {
          const date = String(r.TRADE_DATE || '').slice(0, 10);
          const code = r.SECURITY_CODE;
          if (!date || !code) continue;
          if (!byDate.has(date)) byDate.set(date, new Map());
          const dm = byDate.get(date);
          const netAmtWan = Math.round((r.BILLBOARD_NET_AMT || 0) / 1e4);
          if (!dm.has(code)) {
            dm.set(code, { code, name: r.SECURITY_NAME_ABBR, netAmtWan, explain: r.EXPLAIN || '', appearances: 1 });
          } else {
            dm.get(code).appearances += 1;
          }
        }
      } catch {
        break;
      }
    }
  }
  return byDate;
}
