// "小小复盘" Interactive Dashboard Controller

(() => {
  let DATA = window.DASHBOARD_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div style="padding:40px;color:#ef4444;">未找到行情数据文件 dashboard_data.js，请先运行 node material/engine/update_data.mjs</div>';
    return;
  }

  const STAR_KEY = 'xx_fupan_starred_v1';
  const loadStars = () => {
    try { return new Set(JSON.parse(localStorage.getItem(STAR_KEY) || '[]')); }
    catch { return new Set(); }
  };
  let starredSet = loadStars();
  const saveStars = () => localStorage.setItem(STAR_KEY, JSON.stringify([...starredSet]));

  let state = {
    logicId: DATA.activeLogicId || 'L1',
    view: 'rankings',
    dayMode: 'today',
    filter: 'all',
    search: '',
    btRange: '1m'
  };

  const $ = (sel) => document.querySelector(sel);
  const fmtPct = (v) => `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`;
  const eastmoneyUrl = (code) => `https://quote.eastmoney.com/${code.startsWith('6') ? 'sh' : 'sz'}${code}.html`;

  function init() {
    renderHeader();
    renderLogicTabs();
    bindNav();
    bindControls();
    renderActiveView();
  }

  function renderHeader() {
    const lockTag = DATA.intradayLive
      ? ` · 盘中实时(${DATA.intradayDate || '交易中'}仅更新价格与主线，收盘后刷新执行完整分析)`
      : DATA.lockedNonTrading ? ' · 非开盘唯一锁定快照' : '';
    $('#metaTradeDate').textContent = `最新交易日：${DATA.latestTradeDate}${lockTag}`;
    const strip = $('#mainlineStrip');
    const mainlines = DATA.mainlines || [];
    if (!mainlines.length) {
      strip.innerHTML = `<div class="ml-pill retreat"><span class="ml-temp" style="color:var(--text-muted)">--°</span><span class="ml-name">无明确主线</span><span class="ml-advice">轮动行情，严控杂毛或空仓防守</span></div>`;
    } else {
      strip.innerHTML = mainlines.map((m, idx) => {
        const isRetreat = m.stage === '大幅退潮' || m.stage === '退潮预警';
        const isRevival = m.stage === '老主线复辟';
        const tempColor = isRetreat ? '#4ade80' : isRevival ? '#facc15' : m.temperature >= 80 ? '#ff8000' : m.temperature >= 62 ? '#c084fc' : '#38bdf8';
        const newBadge = m.isNew ? '<span class="ml-new-badge">新</span>' : '';
        return `<button class="ml-pill ${isRetreat ? 'retreat' : ''}" data-ml="${idx}" title="点击查看【${m.name}】相关核心股（${m.stage}）">
          ${newBadge}
          <span class="ml-temp" style="color:${tempColor}">${m.temperature}°</span>
          <span class="ml-name">${m.name}${isRevival ? '·复辟' : ''}</span>
          <span class="ml-advice">${m.advice}</span>
        </button>`;
      }).join('');
      strip.querySelectorAll('.ml-pill[data-ml]').forEach((b) => {
        b.addEventListener('click', () => openMainlineModal(mainlines[Number(b.dataset.ml)]));
      });
    }
    const mlClose = $('#mlModalClose');
    if (mlClose) mlClose.onclick = () => $('#mainlineModal').classList.add('hidden');
    const mlModal = $('#mainlineModal');
    if (mlModal) mlModal.onclick = (e) => { if (e.target === mlModal) mlModal.classList.add('hidden'); };
    const tickers = (DATA.marketIndices || []).map((idx) => {
      const cls = idx.pct >= 0 ? 'up' : 'down';
      return `<div class="ticker-item">
        <span class="ticker-name">${idx.name}</span>
        <span class="ticker-val">${idx.close.toFixed(2)}</span>
        <span class="${cls}">${fmtPct(idx.pct)}</span>
      </div>`;
    }).join('');
    $('#marketTickers').innerHTML = tickers;

    const btn = $('#btnRefresh');
    btn.onclick = async () => {
      if (location.protocol === 'file:') {
        alert('当前为本地文件模式。请双击 material/start_xiaoxiao.bat 启动本地服务后即可一键刷新。');
        return;
      }
      btn.disabled = true;
      btn.innerHTML = '<span class="dot-live"></span>校对快照中...';
      try {
        const res = await fetch('/api/refresh', { method: 'POST' });
        const json = await res.json();
        if (!json.ok) throw new Error(json.stderr || '刷新接口返回失败');
        const dataRes = await fetch(`./data/dashboard_data.json?t=${Date.now()}`, { cache: 'no-store' });
        const fresh = await dataRes.json();
        if (!fresh?.rankings?.L1?.length) throw new Error('返回数据为空，已保留当前页面内容');
        DATA = fresh;
        window.DASHBOARD_DATA = fresh;
        renderHeader();
        renderLogicTabs();
        renderActiveView();
      } catch (e) {
        alert('刷新提示：' + e.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<span class="dot-live"></span>刷新复盘快照';
      }
    };
  }

  function openMainlineModal(ml) {
    if (!ml) return;
    const isRetreat = ml.stage === '大幅退潮' || ml.stage === '退潮预警';
    const isRevival = ml.stage === '老主线复辟';
    const tempColor = isRetreat ? '#4ade80' : isRevival ? '#facc15' : ml.temperature >= 80 ? '#ff8000' : ml.temperature >= 62 ? '#c084fc' : '#38bdf8';
    $('#mlModalTitle').innerHTML = `<span style="color:${tempColor};font-family:var(--mono);margin-right:8px;">${ml.temperature}°</span>${ml.name} <span class="limit-badge" style="margin-left:6px;">${ml.stage}</span>`;
    $('#mlModalMeta').textContent = `总龙头：${ml.leaderName}(区间+${ml.maxWave ?? '--'}%) · 梯队上涨 ${ml.upCount}/${ml.totalCount} · 涨停${ml.limitUpCount}只 · 退潮${ml.retreatCount ?? 0}只 · 均涨 ${ml.avgPct >= 0 ? '+' : ''}${ml.avgPct}%`;

    const rows = (ml.members || []).map((m) => {
      const pctCls = m.pct >= 0 ? 'up' : 'down';
      const roleCls = m.role === '退潮' ? 'role-badge role-down' : 'role-badge';
      const limitTag = m.limitUps >= 1 ? `<span class="limit-badge">${m.limitUps}连板</span>` : '';
      const clarTag = m.clarification ? `<span class="role-badge role-down" style="margin-left:4px;background:rgba(245,158,11,0.16);color:#fcd34d;border-color:rgba(245,158,11,0.5);">⚠ ${m.clarification}</span>` : '';
      return `<tr>
        <td><span class="${roleCls}">${m.role}</span></td>
        <td>
          <a class="stock-link stock-name-hover" href="${eastmoneyUrl(m.code)}" target="_blank" rel="noopener noreferrer" data-code="${m.code}">${m.name}</a>
          ${limitTag}${clarTag}
          <span class="muted" style="margin-left:4px;font-family:var(--mono)">${m.code}</span>
        </td>
        <td class="${pctCls}" style="font-family:var(--mono);font-weight:700">${fmtPct(m.pct)}</td>
        <td style="font-family:var(--mono);color:#cbd5e1">${m.cycleStartDate || '--'}</td>
        <td class="up" style="font-family:var(--mono);font-weight:700">+${m.maxWaveGainPct ?? 0}% <span class="muted" style="font-weight:400;font-size:10px">(${m.minLow}→${m.maxHigh})</span></td>
        <td style="font-size:11px;color:#e2e8f0">${m.latestAnomaly || '近期无异动'}</td>
      </tr>`;
    }).join('');

    $('#mlModalBody').innerHTML = `
      <div class="plan-summary" style="margin-bottom:8px;"><strong>操作思路：</strong>${ml.advice}</div>
      ${ml.retreatNote ? `<div class="ml-retreat-warn">${ml.retreatNote}</div>` : ''}
      <table class="ml-table">
        <thead><tr><th>定位</th><th>相关标的（按区间涨幅与启动早晚排序）</th><th>今日涨跌幅度</th><th>最早启动日期</th><th>区间最大涨幅</th><th>最近异动公告</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;

    $('#mainlineModal').classList.remove('hidden');
    if (document.body.classList.contains('compact-mode')) {
      try { history.pushState({ mlModal: true }, ''); } catch { /* ignore */ }
    }
    // Bind hover K-line chart inside modal
    const modalStocks = (ml.members || []).map((m) => {
      const ref = (DATA.rankings.L1 || []).find((x) => x.code === m.code) || (DATA.rankings.L2 || []).find((x) => x.code === m.code);
      return ref || m;
    });
    const popover = $('#klinePopover');
    const canvas = $('#klineCanvas');
    const map = new Map(modalStocks.map((s) => [s.code, s]));
    $('#mlModalBody').querySelectorAll('.stock-name-hover').forEach((el) => {
      el.addEventListener('mouseenter', (e) => {
        const stock = map.get(el.dataset.code);
        const kl = DATA.klines[el.dataset.code] || DATA.mainlineKlines?.[el.dataset.code] || DATA.prevDay?.klines?.[el.dataset.code];
        if (!stock || !kl) return;
        const last = kl[kl.length - 1];
        $('#popoverTitle').textContent = stock.score != null
          ? `${stock.name} (${stock.code}) · ${stock.tier?.label || ''} ${stock.score}分`
          : `${stock.name} (${stock.code}) · 主线跟踪`;
        $('#popoverOhlc').textContent = `${last.date}  开:${last.open}  高:${last.high}  低:${last.low}  收:${last.close} (${fmtPct(last.pct)})`;
        $('#popoverFoot').innerHTML = stock.sweetSpot != null ? `<span>甜点 ${stock.sweetSpot} / 确认 ${stock.confirmPrice} / 止损 ${stock.stopLoss}</span><span>MACD:${last.macd} · KDJ(${last.k}/${last.d}/${last.j}) · RSI6:${last.rsi6}</span>` : '';
        popover.classList.remove('hidden');
        positionPopover(e);
        window.XXCharts.renderHoverKline(canvas, kl, stock);
      });
      el.addEventListener('mousemove', positionPopover);
      el.addEventListener('mouseleave', () => popover.classList.add('hidden'));
    });
  }

  function renderLogicTabs() {
    const selectable = DATA.logics.filter((lg) => lg.selectable !== false && lg.status !== 'base' && lg.status !== 'disabled');
    const html = selectable.map((lg) => {
      const active = lg.id === state.logicId ? 'active' : '';
      const ph = lg.status === 'placeholder' ? 'placeholder' : '';
      const displayName = lg.id === 'L1' ? '拔神（测试）' : lg.name;
      const subHtml = `
        <div class="logic-accordion-sub ${lg.id === state.logicId ? 'open' : ''}" data-parent-logic="${lg.id}">
          <button type="button" class="acc-sub-btn" data-acc-logic="${lg.id}" data-acc-view="rankings">个股打分排行</button>
          <button type="button" class="acc-sub-btn" data-acc-logic="${lg.id}" data-acc-view="plans">盘前盘后预案</button>
          <button type="button" class="acc-sub-btn" data-acc-logic="${lg.id}" data-acc-view="backtest">历史回测（近三月）</button>
          <button type="button" class="acc-sub-btn" data-acc-logic="${lg.id}" data-acc-view="logic">逻辑说明书与迭代</button>
        </div>`;
      return `<div class="logic-tab-wrap">
        <button class="logic-tab ${active} ${ph}" data-logic="${lg.id}">
          <span class="logic-pill">${lg.id}</span>
          <span>${displayName}</span>
        </button>
        ${subHtml}
      </div>`;
    }).join('');
    $('#logicTabs').innerHTML = html;

    const current = selectable.find((l) => l.id === state.logicId);
    $('#logicTagline').textContent = current ? `已继承 L0 通用规则 · ${current.subtitle} · 文档：${current.docFile}` : '';

    document.querySelectorAll('.logic-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clickedId = btn.dataset.logic;
        if (document.body.classList.contains('compact-mode') && document.body.classList.contains('compact-home')) {
          const sub = btn.parentElement?.querySelector('.logic-accordion-sub');
          const wasOpen = sub?.classList.contains('open');
          document.querySelectorAll('.logic-accordion-sub').forEach((el) => el.classList.remove('open'));
          document.querySelectorAll('.logic-tab').forEach((el) => el.classList.remove('active'));
          state.logicId = clickedId;
          if (!wasOpen && sub) {
            btn.classList.add('active');
            sub.classList.add('open');
          }
          return;
        }
        state.logicId = clickedId;
        renderLogicTabs();
        renderActiveView();
      });
    });

    document.querySelectorAll('.acc-sub-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.logicId = btn.dataset.accLogic;
        state.view = btn.dataset.accView;
        renderLogicTabs();
        document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
        document.querySelectorAll('.view-panel').forEach((p) => p.classList.toggle('active', p.id === `view-${state.view}`));
        document.body.classList.remove('compact-home');
        document.body.classList.add('compact-subpage');
        try { history.pushState({ compactView: state.view }, ''); } catch { /* ignore */ }
        renderActiveView();
      });
    });
  }

  function bindNav() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        document.querySelectorAll('.nav-tab').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.view-panel').forEach((p) => p.classList.toggle('active', p.id === `view-${state.view}`));
        if (document.body.classList.contains('compact-mode')) {
          document.body.classList.remove('compact-home');
          document.body.classList.add('compact-subpage');
          try { history.pushState({ compactView: state.view }, ''); } catch { /* ignore */ }
        }
        renderActiveView();
      });
    });
    const backBtn = $('#btnCompactBack');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        document.body.classList.remove('compact-subpage');
        document.body.classList.add('compact-home');
        window.scrollTo(0, 0);
      });
    }
    window.addEventListener('popstate', () => {
      const mlModal = $('#mainlineModal');
      if (mlModal && !mlModal.classList.contains('hidden')) {
        mlModal.classList.add('hidden');
        return;
      }
      if (document.body.classList.contains('compact-mode') && document.body.classList.contains('compact-subpage')) {
        document.body.classList.remove('compact-subpage');
        document.body.classList.add('compact-home');
        window.scrollTo(0, 0);
      }
    });
  }

  function bindControls() {
    $('#searchInput').addEventListener('input', (e) => {
      state.search = e.target.value.trim().toLowerCase();
      renderRankings();
    });
    document.querySelectorAll('#filterPills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        document.querySelectorAll('#filterPills .pill').forEach((b) => b.classList.toggle('active', b === btn));
        renderRankings();
      });
    });
    document.querySelectorAll('#daySwitchPills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.day === 'prev' && !DATA.prevDay) {
          alert('暂无昨日快照存档（首次生成后，次日更新将自动保留昨日列表）。');
          return;
        }
        state.dayMode = btn.dataset.day;
        document.querySelectorAll('#daySwitchPills .pill').forEach((b) => b.classList.toggle('active', b === btn));
        renderRankings();
      });
    });
  }

  function renderActiveView() {
    if (state.view === 'rankings') renderRankings();
    else if (state.view === 'plans') renderPlans();
    else if (state.view === 'backtest') renderBacktest();
    else if (state.view === 'logic') renderLogicDoc();
  }

  function renderPlaceholder(container, title) {
    container.innerHTML = `<div class="empty-state">
      <h3>${title} · 等待您的自然语言指令</h3>
      <p>第二套逻辑（L2）已预留完整接口、文档槽位与回测框架。</p>
      <p style="margin-top:6px;">只需在对话中发送您的选股思路、交割单或复盘文字，系统将自动补充写入 <code>L2_待定义逻辑.md</code> 并生成实时榜单与回测日历。</p>
    </div>`;
  }

  function renderRankings() {
    const wrap = $('#rankingTableWrap');
    const btnToday = $('#btnDayToday');
    const btnPrev = $('#btnDayPrev');
    const validPrev = DATA.prevDay && DATA.prevDay.tradeDate < DATA.latestTradeDate ? DATA.prevDay : null;
    if (btnToday) btnToday.textContent = `今日 (${DATA.latestTradeDate.slice(5)})`;
    if (btnPrev) {
      btnPrev.textContent = validPrev ? `昨日 (${validPrev.tradeDate.slice(5)})` : '昨日 (暂无)';
      btnPrev.style.opacity = validPrev ? '1' : '0.45';
    }
    const isPrev = state.dayMode === 'prev' && validPrev;
    const list = isPrev ? (validPrev.rankings?.[state.logicId] || []) : (DATA.rankings[state.logicId] || []);
    const allLogicMeta = (DATA.logics || [])
      .filter((lg) => lg.selectable !== false && lg.status !== 'base' && lg.status !== 'disabled')
      .map((lg) => ({ id: lg.id, name: lg.name }));
    const multiScoreMap = new Map();
    for (const lm of allLogicMeta) {
      const lList = isPrev ? (validPrev.rankings?.[lm.id] || []) : (DATA.rankings[lm.id] || []);
      for (const item of lList) {
        if (!multiScoreMap.has(item.code)) multiScoreMap.set(item.code, []);
        multiScoreMap.get(item.code).push({ id: lm.id, name: lm.name, score: item.score });
      }
    }
    const buildAvgScoreBadge = (code) => {
      const entries = multiScoreMap.get(code) || [];
      if (!entries.length) return '';
      const avg = entries.reduce((sum, e) => sum + e.score, 0) / entries.length;
      const lines = entries.map((e) => `${e.name}(${e.id}): ${e.score}分`);
      lines.push(`平均分: ${avg.toFixed(1)}分`);
      const titleText = lines.join('\n');
      return `<span class="other-logic-score" title="${titleText}">(${Math.round(avg)})</span>`;
    };
    if (!list.length) {
      renderPlaceholder(wrap, `${state.logicId} 暂无标的`);
      return;
    }

    const filtered = list.filter((s) => {
      if (state.filter === 'multi' && !s.isMultiLogic) return false;
      if (state.filter === 'starred' && !starredSet.has(s.code)) return false;
      if (state.filter === 'epic' && s.score < 75) return false;
      if (state.filter === 'limitup' && s.limitUps < 1) return false;
      if (state.filter === 'lhb' && !s.lhbInfo) return false;
      if (state.search) {
        const hay = `${s.code} ${s.name} ${s.industry} ${s.note || ''}`.toLowerCase();
        if (!hay.includes(state.search)) return false;
      }
      return true;
    });

    const rows = filtered.map((s) => {
      const stars = '★'.repeat(s.tier.stars);
      const pctCls = s.pct >= 0 ? 'up' : 'down';
      const limitTag = s.limitUps >= 1 ? `<span class="limit-badge">${s.limitUps}连板</span>` : '';
      const noteTag = s.note ? `<span class="tag-note">${s.note}</span>` : '';
      const reasons = (s.selectReasons || []).map((r) => `<span class="cond-chip">${r}</span>`).join('');
      const exitLine = s.exitConditions?.[0] || '跌破止损位离场';

      const isStar = starredSet.has(s.code);
      const otherScHtml = buildAvgScoreBadge(s.code);
      const mls = Array.isArray(s.matchedMainlines) ? s.matchedMainlines : [];
      const isMultiMl = Boolean(s.isMultiMainline && mls.length >= 2);
      const mlTags = mls.map((name) => `<span class="tag-logic tag-ml-chip">${name}</span>`).join('');
      const multiTag = isMultiMl ? `<span class="tag-multi" title="${mls.join(' / ')}">${mls.length}主线共振</span>` : '';
      const nextBadge = isPrev && s.nextDayPct != null
        ? `<span class="tag-note" style="color:${s.nextDayPct >= 0 ? '#fca5a5' : '#86efac'};border-color:${s.nextDayPct >= 0 ? 'rgba(239,68,68,0.5)' : 'rgba(34,197,94,0.5)'};">今日实走 ${fmtPct(s.nextDayPct)}</span>`
        : '';
      return `<tr class="${isMultiMl ? 'row-multi' : ''}">
        <td class="score-cell">
          <div class="score-box">
            <div class="score-num" style="color:${s.tier.color}">${s.score}</div>
            <div class="score-meta">
              <span class="rank-idx">#${s.rank}</span>
              <span class="stars">${stars}</span>
            </div>
          </div>
        </td>
        <td class="stock-cell">
          <div class="stock-title-row">
            <button class="star-btn ${isStar ? 'starred' : ''}" data-star="${s.code}" title="加入/移出明日自选">★</button>
            <a class="stock-link stock-name-hover ${isMultiMl ? 'multi-name' : ''}" href="${eastmoneyUrl(s.code)}" target="_blank" rel="noopener noreferrer" data-code="${s.code}" title="点击跳转东方财富详情页 · 悬停查看日K与四副图">${s.name}</a>${otherScHtml}
            ${limitTag}
          </div>
          <div class="stock-sub">${s.code} · ${s.industry}${s.floatCapYi ? ` · 流通${s.floatCapYi}亿` : ''}</div>
          <div class="stock-tags">
            ${mlTags}
            ${multiTag}
            ${nextBadge}
            ${noteTag}
          </div>
        </td>
        <td class="price-cell">
          <div class="price-main">${s.close.toFixed(2)}</div>
          <div class="price-pct ${pctCls}">${fmtPct(s.pct)}</div>
          <div class="price-amt">${s.amountYi}亿 · 换${s.turnover}%</div>
        </td>
        <td class="levels-cell">
          <div class="level-pill pill-sweet"><span>甜点</span><strong>${s.sweetSpot.toFixed(2)}</strong></div>
          <div class="level-pill pill-confirm"><span>确认</span><strong>${s.confirmPrice.toFixed(2)}</strong></div>
          <div class="level-pill pill-stop"><span>止损</span><strong>${s.stopLoss.toFixed(2)}</strong></div>
        </td>
        <td class="resist-cell">
          <div class="resist-val">${s.resistance.toFixed(2)}</div>
          <div class="resist-pct">+${s.resistancePct}%</div>
        </td>
        <td class="space-cell">
          <div class="space-box">
            <div class="space-pct">+${s.predictedSpacePct}%</div>
            <div class="space-tag">${s.spaceTag}</div>
          </div>
        </td>
        <td class="cond-cell">
          <div class="cond-group">
            <div class="cond-label">选股条件</div>
            <div>${reasons || '<span class="cond-chip">趋势活跃跟踪</span>'}</div>
          </div>
          <div class="cond-group">
            <div class="cond-label">离场条件</div>
            <div class="exit-line">${exitLine}</div>
          </div>
        </td>
      </tr>`;
    }).join('');

    wrap.innerHTML = `<table class="rank-table">
      <thead>
        <tr>
          <th>推荐分</th>
          <th>个股 / 逻辑</th>
          <th>当前价位</th>
          <th>甜点 / 确认 / 止损</th>
          <th>压力价位</th>
          <th>预测空间</th>
          <th>选股条件 & 离场条件</th>
        </tr>
      </thead>
      <tbody>${rows || '<tr><td colspan="7" style="text-align:center;padding:30px;color:#8b93a7;">无匹配标的</td></tr>'}</tbody>
    </table>`;

    renderRankingCards(filtered, buildAvgScoreBadge);
    bindHoverCharts(filtered);
    document.querySelectorAll('.star-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = btn.dataset.star;
        if (starredSet.has(c)) starredSet.delete(c); else starredSet.add(c);
        saveStars();
        renderRankings();
      });
    });
  }

  function isCompactMode() {
    return window.innerWidth <= 980 || (window.innerHeight > window.innerWidth && window.innerWidth <= 1120);
  }

  function syncCompactMode() {
    const compact = isCompactMode();
    const changed = document.body.classList.contains('compact-mode') !== compact;
    document.body.classList.toggle('compact-mode', compact);
    if (compact) {
      if (!document.body.classList.contains('compact-subpage')) {
        document.body.classList.add('compact-home');
      }
    } else {
      document.body.classList.remove('compact-home', 'compact-subpage');
    }
    const deck = $('#rankingCardDeck');
    if (deck) deck.classList.toggle('hidden', !compact);
    if (changed && state.view === 'rankings') renderRankings();
  }

  function renderRankingCards(filtered, buildAvgScoreBadge = () => '') {
    const deck = $('#rankingCardDeck');
    if (!deck) return;
    if (!document.body.classList.contains('compact-mode')) {
      deck.classList.add('hidden');
      return;
    }
    deck.classList.remove('hidden');
    if (!filtered.length) {
      deck.innerHTML = '<div class="empty-state"><h3>无匹配标的</h3><p>请切换日期或逻辑查看</p></div>';
      return;
    }
    const total = filtered.length;
    deck.innerHTML = filtered.map((s, idx) => {
      const pctCls = s.pct >= 0 ? 'up' : 'down';
      const stars = '★'.repeat(s.tier.stars);
      const mls = Array.isArray(s.matchedMainlines) ? s.matchedMainlines : [];
      const isMulti = Boolean(s.isMultiMainline && mls.length >= 2);
      const mlTags = mls.map((name) => `<span class="tag-logic tag-ml-chip">${name}</span>`).join('');
      const multiTag = isMulti ? `<span class="tag-multi" title="${mls.join(' / ')}">${mls.length}主线共振</span>` : '';
      const otherScHtml = buildAvgScoreBadge(s.code);
      const limitTag = s.limitUps > 0 ? `<span class="limit-badge">${s.limitUps}连板</span>` : '';
      const isStar = starredSet.has(s.code);
      const reasons = (s.selectReasons || []).map((r) => `<span class="cond-chip">${r}</span>`).join('');
      const exitLine = (s.exitConditions || []).slice(0, 2).join(' ｜ ');
      const emUrl = eastmoneyUrl(s.code);
      return `<article class="stock-card ${isMulti ? 'card-multi' : ''}">
        <div class="sc-top">
          <div class="sc-score-wrap">
            <div class="sc-score-num" style="color:${s.tier.color}">${s.score}</div>
            <div class="sc-score-meta">
              <span class="sc-rank">#${s.rank}</span>
              <span class="stars">${stars}</span>
            </div>
          </div>
          <div class="sc-page-badge">${idx + 1}/${total}</div>
        </div>
        <div class="sc-hero-center">
          <div class="sc-name-row">
            <button class="star-btn ${isStar ? 'starred' : ''}" data-star="${s.code}" title="收藏明日自选">${isStar ? '★' : '☆'}</button>
            <a class="stock-link ${isMulti ? 'multi-name' : ''}" href="${emUrl}" target="_blank" rel="noopener">${s.name}</a>${otherScHtml}
            ${limitTag}
          </div>
          <div class="sc-sub-hero">${s.code} · ${s.industry}${s.floatCapYi ? ` · 流通${s.floatCapYi}亿` : ''}</div>
          <div class="stock-tags sc-tags-hero">${mlTags}${multiTag}</div>
        </div>
        <div class="sc-conds">
          <div class="cond-group">
            <div class="cond-label">选股条件</div>
            <div class="sc-chips-wrap">${reasons || '<span class="cond-chip">趋势活跃跟踪</span>'}</div>
          </div>
          <div class="cond-group" style="margin-bottom:0;">
            <div class="cond-label">离场条件</div>
            <div class="exit-line">${exitLine}</div>
          </div>
        </div>
        <div class="sc-bottom-half">
          <div class="sc-levels-col">
            <div class="sc-lvl price"><span class="sc-lvl-k">现价</span><span class="sc-lvl-v">${s.close.toFixed(2)}</span></div>
            <div class="sc-lvl"><span class="sc-lvl-k">涨跌</span><span class="sc-lvl-v ${pctCls}">${fmtPct(s.pct)}</span></div>
            <div class="sc-lvl"><span class="sc-lvl-k">额/换</span><span class="sc-lvl-v" style="font-size:11px;">${s.amountYi}亿/${s.turnover}%</span></div>
            <div class="sc-lvl sweet"><span class="sc-lvl-k">甜点</span><span class="sc-lvl-v">${s.sweetSpot.toFixed(2)}</span></div>
            <div class="sc-lvl confirm"><span class="sc-lvl-k">确认</span><span class="sc-lvl-v">${s.confirmPrice.toFixed(2)}</span></div>
            <div class="sc-lvl stop"><span class="sc-lvl-k">止损</span><span class="sc-lvl-v">${s.stopLoss.toFixed(2)}</span></div>
            <div class="sc-lvl"><span class="sc-lvl-k">压力</span><span class="sc-lvl-v">${s.resistance.toFixed(2)}</span></div>
            <div class="sc-lvl space"><span class="sc-lvl-k">空间</span><span class="sc-lvl-v">+${s.predictedSpacePct}%</span></div>
          </div>
          <div class="sc-chart-col">
            <canvas class="sc-kline-canvas" data-code="${s.code}" width="320" height="430"></canvas>
          </div>
        </div>
      </article>`;
    }).join('');

    // Render transparent compact K-line main chart + 4 sub-charts filling the entire bottom-right 2/3 × 1/2 region
    deck.querySelectorAll('.sc-kline-canvas').forEach((canvas) => {
      const code = canvas.dataset.code;
      const stock = filtered.find((x) => x.code === code);
      const kl = DATA.klines[code] || DATA.mainlineKlines?.[code] || DATA.prevDay?.klines?.[code];
      if (stock && kl && kl.length) {
        const box = canvas.parentElement;
        const cw = Math.max(220, Math.round((box?.clientWidth || 260) - 4));
        const ch = Math.max(260, Math.round((box?.clientHeight || 380) - 4));
        window.XXCharts.renderHoverKline(canvas, kl, stock, { transparent: true, compact: true, bars: 20, width: cw, height: ch });
      }
    });
  }

  function bindHoverCharts(list) {
    const popover = $('#klinePopover');
    const canvas = $('#klineCanvas');
    const map = new Map(list.map((s) => [s.code, s]));

    document.querySelectorAll('.stock-name-hover').forEach((el) => {
      el.addEventListener('mouseenter', (e) => {
        const stock = map.get(el.dataset.code);
        const kl = DATA.klines[el.dataset.code] || DATA.mainlineKlines?.[el.dataset.code] || DATA.prevDay?.klines?.[el.dataset.code];
        if (!stock || !kl) return;
        const last = kl[kl.length - 1];
        $('#popoverTitle').textContent = `${stock.name} (${stock.code}) · ${stock.tier.label} ${stock.score}分`;
        $('#popoverOhlc').textContent = `${last.date}  开:${last.open}  高:${last.high}  低:${last.low}  收:${last.close} (${fmtPct(last.pct)})`;
        $('#popoverFoot').innerHTML = `<span>甜点 ${stock.sweetSpot} / 确认 ${stock.confirmPrice} / 止损 ${stock.stopLoss}</span><span>MACD:${last.macd} · KDJ(${last.k}/${last.d}/${last.j}) · RSI6:${last.rsi6}</span>`;
        popover.classList.remove('hidden');
        positionPopover(e);
        window.XXCharts.renderHoverKline(canvas, kl, stock);
      });
      el.addEventListener('mousemove', positionPopover);
      el.addEventListener('mouseleave', () => popover.classList.add('hidden'));
    });
  }

  function positionPopover(e) {
    const pop = $('#klinePopover');
    const pad = 16;
    const w = 644;
    const h = 535;
    let left = e.clientX + 20;
    let top = e.clientY - 120;
    if (left + w > window.innerWidth - pad) left = Math.max(pad, e.clientX - w - 20);
    if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - h - pad);
    if (top < pad) top = pad;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function getSessionWindow() {
    const now = new Date();
    const day = now.getDay();
    const isWeekday = day >= 1 && day <= 5;
    const mins = now.getHours() * 60 + now.getMinutes();
    const isTrading = isWeekday && mins >= 9 * 60 && mins < 15 * 60;
    const waitingLhb = isWeekday && mins >= 15 * 60 && mins < 16 * 60 + 30;
    const prevDate = DATA.prevDay?.tradeDate || '--';
    return {
      isTrading,
      waitingLhb,
      preWindowText: isTrading
        ? '昨日收盘后 ~ 今日09:00开盘前'
        : `当前未开盘/已收盘 · ${DATA.latestTradeDate}`,
      postWindowText: `上一次15:00收盘后（核验 ${prevDate} 盘后→${DATA.latestTradeDate} 09:00前预案）`
    };
  }

  function buildPostVerification(logicId) {
    const prevList = (DATA.prevDay?.rankings?.[logicId] || []).slice(0, 5);
    const tradeDate = DATA.latestTradeDate;
    return prevList.map((p) => {
      const kl = DATA.klines[p.code] || DATA.mainlineKlines?.[p.code] || [];
      const bar = kl.find((b) => b.date === tradeDate) || kl[kl.length - 1];
      if (!bar) {
        return { name: p.name, code: p.code, score: p.score, status: 'skip', badge: '无当日数据', color: '#9aa5bc', detail: '缺少当日 K 线数据，暂跳过验证。', fix: '' };
      }
      const prevClose = p.close || bar.open;
      const limitPrice = +(prevClose * (p.code.startsWith('30') || p.code.startsWith('68') ? 1.2 : 1.1)).toFixed(2);
      const isLimitUpClose = bar.close >= limitPrice * 0.995;
      const isOneWordUp = bar.low >= limitPrice * 0.995;

      // Determine realistic entry price matching sweetSpot / confirmPrice
      let entryPrice = null;
      let entryTag = '';
      if (isOneWordUp) {
        return {
          name: p.name, code: p.code, score: p.score, status: 'miss',
          badge: '一字涨停未给买点', color: '#38bdf8',
          detail: `原预案甜点 ${p.sweetSpot} / 确认 ${p.confirmPrice}；当日一字板 ${bar.open}（涨停禁买，严守 L0 纪律）。`,
          fix: '可关注同主线前排低位换手替补标的，避免挂单排队踏空。'
        };
      }
      if (bar.low <= p.sweetSpot && bar.open <= limitPrice * 0.992) {
        entryPrice = bar.open <= p.sweetSpot ? bar.open : p.sweetSpot;
        entryTag = bar.open <= p.sweetSpot ? '低开介入' : '甜点回踩介入';
      } else if (bar.high >= p.confirmPrice && bar.open < limitPrice * 0.992) {
        entryPrice = Math.max(bar.open, p.confirmPrice);
        entryTag = '突破确认介入';
      }

      if (entryPrice == null) {
        return {
          name: p.name, code: p.code, score: p.score, status: 'untriggered',
          badge: '未触发买点', color: '#9aa5bc',
          detail: `当日波动 ${bar.low.toFixed(2)}~${bar.high.toFixed(2)}（收 ${fmtPct(bar.pct)}），未触及甜点 ${p.sweetSpot} 或确认 ${p.confirmPrice}，按纪律空仓观察。`,
          fix: bar.pct > 4 ? '若强势股持续踏空，可复核确认位阈值是否设得偏高。' : '未达条件回避震荡，规则执行有效。'
        };
      }

      const retPct = ((bar.close - entryPrice) / entryPrice) * 100;
      const breachedStop = bar.low < p.stopLoss;
      const openBelowStop = bar.open < p.stopLoss;

      if (retPct > 0 && (breachedStop || openBelowStop)) {
        return {
          name: p.name, code: p.code, score: p.score, status: 'lucky',
          badge: '⚠ 不合预期但成功', color: '#facc15',
          detail: `${entryTag} @${entryPrice.toFixed(2)} → 收 ${bar.close.toFixed(2)}（${fmtPct(retPct)}）${isLimitUpClose ? ' 封板' : ''}；盘中最低 ${bar.low.toFixed(2)} 一度跌破原止损 ${p.stopLoss} 后拉回。`,
          fix: '需修正逻辑：盘中分歧洗盘承接强但止损缓冲偏窄，建议放宽主线核心回踩容错带并结合承接量能确认。'
        };
      }
      if (retPct > 0) {
        return {
          name: p.name, code: p.code, score: p.score, status: 'win',
          badge: '✓ 验证成功', color: '#4ade80',
          detail: `${entryTag} @${entryPrice.toFixed(2)} → 收 ${bar.close.toFixed(2)}（${fmtPct(retPct)}）${isLimitUpClose ? ' 封板' : ''}；最低 ${bar.low.toFixed(2)} 未破止损 ${p.stopLoss}，走势完全符合预案。`,
          fix: '总结记录：有效触发点位与风控锚定准确，保留当前因子权重。'
        };
      }

      // Failure multi-angle analysis
      const angles = [];
      if (bar.open > prevClose * 1.03 && bar.close < bar.open) angles.push('高开低走兑现压力大');
      if (bar.high > bar.close * 1.045) angles.push('冲高长上影抛压较重');
      if (breachedStop) angles.push(`有效跌破原止损 ${p.stopLoss}`);
      if (bar.pct < -4) angles.push('日内单边负反馈，承接不足');
      if (!angles.length) angles.push('盘中动能不足、收盘低于介入成本');
      return {
        name: p.name, code: p.code, score: p.score, status: 'fail',
        badge: '✗ 验证失败', color: '#f87171',
        detail: `${entryTag} @${entryPrice.toFixed(2)} → 收 ${bar.close.toFixed(2)}（${fmtPct(retPct)}），最低 ${bar.low.toFixed(2)}。归因：${angles.join('；')}。`,
        fix: `规避修正：下次对同类高分票增加开盘竞价承接过滤${bar.open > prevClose * 1.03 ? '（谨防一致性高开砸盘）' : ''}，跌破确认中枢果断降仓/剔除。`
      };
    });
  }

  function renderPlans() {
    const box = $('#plansContainer');
    const logicPlans = DATA.plans?.[state.logicId];
    if (!logicPlans) {
      renderPlaceholder(box, `${state.logicId} 盘前盘后预案`);
      return;
    }
    const win = getSessionWindow();
    const pre = logicPlans.preMarket;
    const post = logicPlans.postMarket;
    const checks = buildPostVerification(state.logicId);
    const verifyHtml = checks.length
      ? checks.map((c) => {
          const borderCol = c.status === 'win' ? 'rgba(74,222,128,0.45)' : c.status === 'lucky' ? 'rgba(250,204,21,0.55)' : c.status === 'fail' ? 'rgba(248,113,113,0.5)' : 'var(--border)';
          return `<li style="border-left:3px solid ${borderCol};">
            <div class="factor-row">
              <span><strong style="color:var(--gold)">${c.name}</strong> <span class="muted">(${c.code} · ${c.score}分)</span></span>
              <span class="factor-badge" style="color:${c.color};border:1px solid ${borderCol};background:rgba(15,20,30,0.65);">${c.badge}</span>
            </div>
            <div style="color:#dbe4f3;font-size:12px;margin-top:4px;">${c.detail}</div>
            ${c.fix ? `<div class="muted" style="font-size:11px;margin-top:3px;">${c.fix}</div>` : ''}
          </li>`;
        }).join('')
      : `<li><span class="muted">暂无上一交易日盘前预案存档（次日更新后自动启用逐笔验证）。</span></li>`;

    const displayName = state.logicId === 'L1' ? '拔神（测试）' : '小小';
    // Merge stock-specific risk / T+0 instructions right into each stock's execution bubble
    const getStockHint = (f) => {
      if (state.logicId === 'L1') {
        if (f.code === '002017') return '风控/做T：四重BUFF叠加高换手，开盘不及预期不急追；若持筹可留2成底仓做日内T。';
        if (f.code === '002724') return '风控/做T：六天四板老周期活跃核心，警惕与网安/量子跷跷板抽血，分歧不破甜点可低吸做T。';
        if (f.code === '002368' || f.code === '002467') return '风控/做T：与电科/东信组成 2-2-2 持筹结构，网安锁仓，活仓日内做T降低成本。';
        if (f.code === '002460' || f.code === '002700' || f.code === '002979') return '风控/做T：普涨看强上强或弱分歧核心，若大分歧则先锚定宇树再决定是否介入。';
      }
      return f.riskHint || '';
    };
    const preSummary = (pre.summary || '').trim();
    const postSummary = (post.summary || '').trim();

    box.innerHTML = `
      <div class="card">
        <div class="card-header"><span>${displayName} · 盘前竞价与执行预案</span><span class="muted">${pre.date}</span></div>
        <div class="muted" style="margin:-6px 0 10px;font-size:11px;">🕒 ${win.preWindowText}</div>
        ${preSummary ? `<div class="plan-summary">${preSummary}</div>` : ''}
        <div class="cond-label" style="margin-bottom:6px;">重点关注 Top 5 执行预案</div>
        <ul class="plan-list">
          ${pre.focusList.map((f) => {
            const hint = getStockHint(f);
            return `<li><strong style="color:#e5cc80">${f.name} (${f.code})</strong> · <span style="color:#a335ee;font-weight:700">${f.score}分</span><div style="color:#cbd5e1;margin-top:3px;">${f.action}</div>${hint ? `<div style="color:#7dd3fc;font-size:11px;margin-top:4px;padding-top:4px;border-top:1px dashed rgba(255,255,255,0.1);">${hint}</div>` : ''}</li>`;
          }).join('')}
        </ul>
      </div>
      <div class="card">
        <div class="card-header"><span>${displayName} · 盘后验证与形态复盘</span><span class="muted">${post.date}</span></div>
        <div class="muted" style="margin:-6px 0 10px;font-size:11px;">🕒 ${win.postWindowText}</div>
        ${postSummary ? `<div class="plan-summary">${postSummary}</div>` : ''}
        <div class="cond-label" style="margin-bottom:6px;">上一次 09:00 前预案逐笔复盘验证（成功/不合预期但成功/失败归因与修正）</div>
        <ul class="plan-list">${verifyHtml}</ul>
      </div>`;
  }

  function renderBacktest() {
    const bt = DATA.backtests[state.logicId];
    const kpiBox = $('#backtestKpis');
    const layout = document.querySelector('.backtest-layout');
    const grid = $('#calendarGrid');
    const detail = $('#calendarDetail');
    const rangeBox = $('#btRangePills');
    if (!bt || !bt.calendar?.length) {
      kpiBox.innerHTML = '';
      layout.style.display = 'none';
      let ph = document.getElementById('backtestEmpty');
      if (!ph) {
        ph = document.createElement('div');
        ph.id = 'backtestEmpty';
        $('#view-backtest').appendChild(ph);
      }
      renderPlaceholder(ph, `${state.logicId} 历史回测`);
      return;
    }
    const existingPh = document.getElementById('backtestEmpty');
    if (existingPh) existingPh.remove();
    layout.style.display = 'grid';

    const m1Cls = bt.recent1mReturnPct >= 0 ? 'up' : 'down';
    const m3Cls = bt.totalReturnPct >= 0 ? 'up' : 'down';
    kpiBox.innerHTML = `
      <div class="kpi-card"><div class="kpi-label">近一月收益率（近22交易日）</div><div class="kpi-value ${m1Cls}">${fmtPct(bt.recent1mReturnPct)}</div></div>
      <div class="kpi-card"><div class="kpi-label">近三月累计收益（${bt.periodDays}交易日）</div><div class="kpi-value ${m3Cls}">${fmtPct(bt.totalReturnPct)}</div></div>
      <div class="kpi-card"><div class="kpi-label">胜率 / 最大回撤</div><div class="kpi-value" style="color:var(--gold);font-size:20px;">${bt.winRatePct}% <span class="down" style="font-size:15px;">/ -${bt.maxDrawdownPct}%</span></div></div>
      <div class="kpi-card"><div class="kpi-label">日均仓位（上限≤100%）</div><div class="kpi-value" style="color:var(--cyan)">${bt.avgPositionPct}%</div></div>
      <div class="kpi-card"><div class="kpi-label">T+1 模拟成交笔数</div><div class="kpi-value" style="font-size:20px;">买${bt.buyCount} / 卖${bt.sellCount}</div></div>
    `;

    // Build range pills: 近一月, 近三月全览, + individual months
    const months = [...new Set(bt.calendar.map((d) => d.date.slice(0, 7)))].reverse();
    const pills = [
      { key: '1m', label: '近一月' },
      { key: '3m', label: `近三月(${bt.periodDays}天)` },
      ...months.map((m) => ({ key: m, label: m }))
    ];
    if (!pills.some((p) => p.key === state.btRange)) state.btRange = '1m';
    rangeBox.innerHTML = pills.map((p) => `<button class="pill ${state.btRange === p.key ? 'active' : ''}" data-range="${p.key}">${p.label}</button>`).join('');
    rangeBox.querySelectorAll('.pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.btRange = btn.dataset.range;
        renderBacktest();
      });
    });

    const visibleDays =
      state.btRange === '1m'
        ? bt.calendar.slice(-22)
        : state.btRange === '3m'
          ? bt.calendar
          : bt.calendar.filter((d) => d.date.startsWith(state.btRange));

    grid.innerHTML = visibleDays.map((d, idx) => {
      const cls = d.pct > 0 ? 'up' : d.pct < 0 ? 'down' : '';
      const bg = d.pct > 2 ? 'rgba(239,68,68,0.18)' : d.pct > 0 ? 'rgba(239,68,68,0.08)' : d.pct < -2 ? 'rgba(34,197,94,0.18)' : d.pct < 0 ? 'rgba(34,197,94,0.08)' : '#171a24';
      const holdHtml = d.holdings?.length
        ? d.holdings.map((h) => `<span class="cal-stock-tag">${h.name}</span>`).join('')
        : `<span class="cal-stock-tag" style="color:var(--text-muted)">${d.mode || '空仓防守'}</span>`;
      return `<div class="cal-cell" data-idx="${idx}" style="background:${bg}">
        <div class="cal-top">
          <span class="cal-date">${d.date.slice(5)}</span>
          <span class="cal-pos">仓${Math.round(d.positionPct)}%</span>
        </div>
        <div class="cal-pct ${cls}">${d.pct > 0 ? '+' : ''}${d.pct.toFixed(2)}%</div>
        <div class="cal-stocks">${holdHtml}</div>
      </div>`;
    }).join('');

    const showDay = (idx) => {
      const d = visibleDays[idx];
      if (!d) return;
      document.querySelectorAll('.cal-cell').forEach((c, i) => c.classList.toggle('selected', i === idx));
      const actHtml = d.actions?.length
        ? d.actions.map((a) => {
            const label = a.type === 'BUY' ? `买入 ${a.weightPct}%仓` : a.type === 'ADD' ? '倍仓加仓' : `卖出 ${fmtPct(a.ret)}`;
            const scTag = a.score != null ? `<span style="color:var(--gold);font-family:var(--mono)">[${a.score}分]</span>` : '';
            return `<span class="diary-act act-${a.type}"><strong>[${label}]</strong> ${a.name}${scTag} @${a.price} · ${a.reason}</span>`;
          }).join('')
        : '<span class="muted">当日无买卖操作（按纪律观察现有持仓或空仓防守）</span>';

      const holdHtml = d.holdings?.length
        ? d.holdings.map((h) => `<span class="hold-chip">${h.name} <span>${h.weightPct}%仓</span> <span>T+${h.holdDays}</span> <strong class="${h.pnlPct >= 0 ? 'up' : 'down'}">${fmtPct(h.pnlPct)}</strong></span>`).join('')
        : '<span class="muted">收盘空仓（现金 100%）</span>';

      const topRankHtml = d.topRanked?.length
        ? d.topRanked.map((r, i) => `<span class="cond-chip">#${i + 1} <strong>${r.name}</strong>(${r.score}分·${r.tag}${r.sweetSpot ? `·甜${r.sweetSpot}/止${r.stopLoss}` : ''})</span>`).join('')
        : '<span class="muted">无达标候选</span>';

      detail.innerHTML = `
        <div class="diary-head">
          <strong>${d.date} [${d.mode}] · 当日收益 <span class="${d.pct >= 0 ? 'up' : 'down'}">${fmtPct(d.pct)}</span></strong>
          <span class="muted" style="font-family:var(--mono)">模拟总资产 ${d.equity}万 · 总仓位 ${d.positionPct}%</span>
        </div>
        ${d.planSummary ? `<div class="plan-summary" style="margin:6px 0 8px;padding:7px 10px;font-size:12px;"><strong>当日盘前预案留档：</strong>${d.planSummary}</div>` : ''}
        <div class="diary-section"><div class="cond-label">当日盘前逻辑演算排行 Top 3（含预案点位 · 仅用昨日及更早数据）</div><div>${topRankHtml}</div></div>
        <div class="diary-section"><div class="cond-label">当日交易流水（严格 T+1 · 附个股当日逻辑评分）</div><div>${actHtml}</div></div>
        <div class="diary-section"><div class="cond-label">收盘持仓明细</div><div>${holdHtml}</div></div>
      `;
    };

    document.querySelectorAll('.cal-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        const idx = Number(cell.dataset.idx);
        showDay(idx);
        if (document.body.classList.contains('compact-mode')) {
          const d = visibleDays[idx];
          const modal = $('#btDetailModal');
          if (d && modal) {
            $('#btModalTitle').textContent = `${d.date} · 当日交易与持仓明细`;
            $('#btModalBody').innerHTML = detail.innerHTML;
            modal.classList.remove('hidden');
          }
        }
      });
      cell.addEventListener('mouseenter', () => {
        if (!document.body.classList.contains('compact-mode')) showDay(Number(cell.dataset.idx));
      });
    });
    showDay(visibleDays.length - 1);
    window.XXCharts.renderEquityCurve($('#equityCanvas'), visibleDays);
  }

  function renderLogicDoc() {
    const box = $('#logicDocContainer');
    const lg = DATA.logics.find((l) => l.id === state.logicId);
    if (!lg || lg.status === 'placeholder') {
      renderPlaceholder(box, `${state.logicId} 逻辑说明书`);
      return;
    }
    const weights = Object.entries(lg.weights || {}).map(([k, v]) => {
      const names = {
        seatPremium: '游资席位溢价', cyclePosition: '周期地位与容量', trendStructure: '均线趋势结构',
        volumeElasticity: '量价与做T弹性', techResonance: '技术共振风控',
        doubleCrossMacd: 'RSI+KDJ双金叉与MACD赔率', patternChipLock: '一进二/冲板未离场形态',
        expmaSpace: 'EXPMA顺上与MA4空间', tElasticity: '筹码锁定与做T弹性', mainboardFilter: '主板风控与流动性'
      };
      return `<li><div style="display:flex;justify-content:space-between;"><span>${names[k] || k}</span><strong style="color:var(--gold)">${v} 分</strong></div></li>`;
    }).join('');
    const factorsHtml = (lg.factors || []).map((f) => {
      const retired = f.status === 'deprecated';
      return `<li>
        <div class="factor-row">
          <strong class="${retired ? 'factor-retired-text' : ''}">${f.name}</strong>
          <span class="factor-badge ${retired ? 'factor-deprecated' : 'factor-active'}">${retired ? '已剔除(过时效)' : '生效中'}</span>
        </div>
        <div class="muted" style="margin-top:3px;">${f.note} (${f.updatedAt})</div>
      </li>`;
    }).join('');

    const replays = DATA.caseReplays?.[state.logicId] || [];
    const replayHtml = replays.length
      ? `<div class="cond-label" style="margin:14px 0 6px;">历史实盘案例复现校验（当日模型打分命中情况）</div>
         <ul class="plan-list">${replays.map((r) => `<li>
           <div class="factor-row">
             <strong>${r.name} (${r.code}) · <span class="muted">${r.date}</span></strong>
             <span class="factor-badge ${r.score >= 75 ? 'factor-active' : ''}" style="${r.score >= 65 && r.score < 75 ? 'background:rgba(56,189,248,0.16);color:#7dd3fc;border:1px solid rgba(56,189,248,0.45);' : ''}">${r.score != null ? `${r.score}分 · ${r.status}` : r.status}</span>
           </div>
           <div class="muted" style="margin-top:3px;">${r.note}${r.reasons?.length ? ` ｜ 触发：${r.reasons.join(' / ')}` : ''}</div>
         </li>`).join('')}</ul>`
      : '';

    box.innerHTML = `
      <div class="card">
        <div class="card-header"><span>${lg.id} · ${lg.id === 'L1' ? '拔神（测试）' : lg.name}（核心铁律与实盘复现）</span><span class="muted">已继承 L0 通用规则 · ${lg.docFile}</span></div>
        <div class="plan-summary" style="margin-bottom:10px;padding:7px 10px;font-size:12px;">
          <strong>隔离边界：</strong>仅继承 <code>L0_通用交易规则.md</code>（T+1 / 涨停禁买 / 跌停禁卖 / 停牌与ST过滤 / 佣金印花税 / 防同日回购 / 仓位≤100%），与其余逻辑严格隔离、互不读取。
        </div>
        <ul class="plan-list" style="margin-bottom:14px;">${lg.corePillars.map((p, i) => `<li><strong style="color:var(--gold)">0${i + 1}.</strong> ${p}</li>`).join('')}</ul>
        <div class="cond-label" style="margin-bottom:6px;">因子生命周期管理（失效观念自动剔除）</div>
        <ul class="plan-list">${factorsHtml}</ul>
        ${replayHtml}
      </div>
      <div class="card">
        <div class="card-header"><span>量化打分权重与铁血离场规则</span><span class="muted">满分 100 分</span></div>
        <ul class="plan-list" style="margin-bottom:14px;">${weights}</ul>
        <div class="cond-label" style="margin-bottom:6px;">铁血离场条件</div>
        <ul class="plan-list" style="margin-bottom:14px;">${lg.exitRules.map((r) => `<li class="exit-line">• ${r}</li>`).join('')}</ul>
        <div class="cond-label" style="margin-bottom:6px;">自然语言迭代日志（只增不删，冲突覆盖留痕）</div>
        <ul class="plan-list">${lg.changelog.map((c) => `<li><strong style="color:var(--cyan)">${c.version}</strong>：${c.summary}</li>`).join('')}</ul>
      </div>`;
  }

  syncCompactMode();
  window.addEventListener('resize', syncCompactMode);
  const btModal = $('#btDetailModal');
  if (btModal) {
    $('#btModalClose')?.addEventListener('click', () => btModal.classList.add('hidden'));
    btModal.addEventListener('click', (e) => { if (e.target === btModal) btModal.classList.add('hidden'); });
  }
  init();
})();
