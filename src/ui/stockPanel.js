const LAYOUT_OPTIONS = ['ORBIT', 'SECTOR', 'RANK'];

function formatPrice(price, currency) {
  const num = Number.isFinite(Number(price)) ? Number(price) : 0;
  if (currency === 'JPY') {
    return `¥${Math.round(num).toLocaleString('ja-JP')}`;
  }
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatChangePct(value) {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const sign = num >= 0 ? '+' : '';
  return `${sign}${num.toFixed(2)}%`;
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeParsedStock(raw, index) {
  const ticker = String(raw.ticker ?? '').trim();
  if (!ticker) return null;

  const rawMarket = String(raw.market ?? '').trim().toUpperCase();
  const market = rawMarket === 'JP' ? 'JP' : 'US';
  const rawCurrency = String(raw.currency ?? (market === 'JP' ? 'JPY' : 'USD')).trim().toUpperCase();
  const currency = rawCurrency === 'JPY' ? 'JPY' : 'USD';

  const price = Number(raw.price);
  const changePct = Number(raw.changePct ?? raw.changepct ?? raw.change_pct ?? 0);
  const weight = Number(raw.weight ?? 5);
  const per = raw.per !== '' && raw.per !== null && raw.per !== undefined ? Number(raw.per) : null;
  const divRaw = raw.dividendYield ?? raw.dividendyield ?? raw.dividend_yield;
  const dividendYield = divRaw !== '' && divRaw !== null && divRaw !== undefined ? Number(divRaw) : null;

  return {
    ticker,
    name: String(raw.name ?? ticker).trim() || ticker,
    market,
    sector: String(raw.sector ?? 'その他').trim() || 'その他',
    price: Number.isFinite(price) ? price : 0,
    currency,
    changePct: Number.isFinite(changePct) ? changePct : 0,
    weight: Number.isFinite(weight) ? Math.min(10, Math.max(1, weight)) : 5,
    per: per !== null && Number.isFinite(per) ? per : null,
    dividendYield: dividendYield !== null && Number.isFinite(dividendYield) ? dividendYield : null,
    memo: String(raw.memo ?? `ローカル読込データ #${index + 1}`).trim(),
  };
}

/**
 * JSON または CSV テキストを株価ホログラム用配列へパースする。
 */
export function parseStockDataText(text, fileName = '') {
  const cleaned = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('ファイルが空です');
  }

  const lowerName = String(fileName).toLowerCase();
  const isJson = lowerName.endsWith('.json') || cleaned.startsWith('[') || cleaned.startsWith('{');

  let rawItems = [];
  if (isJson) {
    const parsed = JSON.parse(cleaned);
    rawItems = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.stocks) ? parsed.stocks : null;
    if (!rawItems) {
      throw new Error('JSONは配列または { "stocks": [...] } 形式にしてください');
    }
  } else {
    const lines = cleaned.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('CSVにはヘッダー行と1行以上のデータが必要です');
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      rawItems.push(obj);
    }
  }

  const normalized = rawItems
    .map((item, idx) => normalizeParsedStock(item, idx))
    .filter(Boolean);

  if (normalized.length === 0) {
    throw new Error('有効な銘柄レコードが見つかりませんでした（ticker 列を確認してください）');
  }

  return normalized;
}

/**
 * 画面左側中段の折りたたみ式 STOCK TELEMETRY パネルを構築する。
 */
export function createStockPanelUI({ stockHologram, onStocksLoaded } = {}) {
  let disposed = false;
  let isCollapsed = false;
  let noticeTimer = null;
  let dataMeta = { source: 'SAMPLE', updatedAt: null };

  function formatUpdatedAtJst(isoString) {
    if (!isoString) return 'DATA UPDATED: --';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'DATA UPDATED: --';
    const jstMs = d.getTime() + 9 * 60 * 60 * 1000;
    const jst = new Date(jstMs);
    const yyyy = jst.getUTCFullYear();
    const mm = String(jst.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(jst.getUTCDate()).padStart(2, '0');
    const hh = String(jst.getUTCHours()).padStart(2, '0');
    const min = String(jst.getUTCMinutes()).padStart(2, '0');
    return `DATA UPDATED: ${yyyy}-${mm}-${dd} ${hh}:${min} JST`;
  }

  const panelEl = document.createElement('aside');
  panelEl.className = 'stock-panel';
  panelEl.setAttribute('aria-label', 'Stock Telemetry Panel');

  // ヘッダー
  const headerEl = document.createElement('div');
  headerEl.className = 'stock-panel-header';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'stock-title-wrap';

  const dotEl = document.createElement('span');
  dotEl.className = 'stock-dot';
  dotEl.setAttribute('aria-hidden', 'true');

  const titleEl = document.createElement('span');
  titleEl.className = 'stock-title';
  titleEl.textContent = 'STOCK TELEMETRY';

  const countBadgeEl = document.createElement('span');
  countBadgeEl.className = 'stock-count-badge';
  countBadgeEl.textContent = '0/0';

  titleWrap.append(dotEl, titleEl, countBadgeEl);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'stock-header-actions';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,.csv,application/json,text/csv';
  fileInput.hidden = true;

  const uploadBtn = document.createElement('button');
  uploadBtn.type = 'button';
  uploadBtn.className = 'stock-mini-btn';
  uploadBtn.title = 'JSON / CSV ファイルを読込';
  uploadBtn.textContent = '読込';
  uploadBtn.addEventListener('click', () => fileInput.click());

  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'stock-icon-btn';
  collapseBtn.title = 'パネルを折りたたむ';
  collapseBtn.setAttribute('aria-label', 'STOCK TELEMETRY を折りたたむ');
  collapseBtn.setAttribute('aria-expanded', 'true');
  collapseBtn.textContent = '−';

  actionsEl.append(uploadBtn, collapseBtn);
  headerEl.append(titleWrap, actionsEl, fileInput);

  // 本文
  const bodyEl = document.createElement('div');
  bodyEl.className = 'stock-panel-body';

  // レイアウト切替 & フィルタ解除
  const controlsRow = document.createElement('div');
  controlsRow.className = 'stock-controls-row';

  const layoutGroup = document.createElement('div');
  layoutGroup.className = 'stock-layout-group';

  const layoutButtons = new Map();
  for (const mode of LAYOUT_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stock-layout-btn';
    btn.textContent = mode;
    btn.dataset.layout = mode;
    btn.addEventListener('click', () => {
      stockHologram?.setEnabled?.(true);
      stockHologram?.setLayout?.(mode);
      sync();
    });
    layoutGroup.appendChild(btn);
    layoutButtons.set(mode, btn);
  }

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'stock-reset-btn';
  resetBtn.textContent = '解除';
  resetBtn.title = 'フィルタを解除';
  resetBtn.addEventListener('click', () => {
    stockHologram?.resetFilter?.();
    sync();
  });

  controlsRow.append(layoutGroup, resetBtn);

  const filterBadgeEl = document.createElement('div');
  filterBadgeEl.className = 'stock-filter-badge';
  filterBadgeEl.hidden = true;

  const metaRowEl = document.createElement('div');
  metaRowEl.className = 'stock-meta-row';

  const sourceBadgeEl = document.createElement('span');
  sourceBadgeEl.className = 'stock-source-badge is-sample';
  sourceBadgeEl.textContent = 'SAMPLE';

  const updatedAtEl = document.createElement('span');
  updatedAtEl.className = 'stock-updated-at';
  updatedAtEl.textContent = 'DATA UPDATED: --';

  metaRowEl.append(sourceBadgeEl, updatedAtEl);

  const noticeEl = document.createElement('div');
  noticeEl.className = 'stock-notice';
  noticeEl.hidden = true;

  const contentEl = document.createElement('div');
  contentEl.className = 'stock-content';

  bodyEl.append(metaRowEl, controlsRow, filterBadgeEl, noticeEl, contentEl);
  panelEl.append(headerEl, bodyEl);
  document.body.appendChild(panelEl);

  function showNotice(message, isError = false) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    noticeEl.textContent = message;
    noticeEl.classList.toggle('is-error', isError);
    noticeEl.hidden = !message;
    if (message) {
      noticeTimer = setTimeout(() => {
        noticeEl.hidden = true;
      }, 4500);
    }
  }

  function renderSelectedCard(stock) {
    const isUp = Number(stock.changePct) >= 0;
    const card = document.createElement('div');
    card.className = 'stock-card';

    const topRow = document.createElement('div');
    topRow.className = 'stock-card-top';

    const idWrap = document.createElement('div');
    idWrap.className = 'stock-card-id';

    const tickerEl = document.createElement('span');
    tickerEl.className = 'stock-card-ticker';
    tickerEl.textContent = stock.ticker;

    const marketEl = document.createElement('span');
    marketEl.className = 'stock-market-tag';
    marketEl.textContent = stock.market;

    idWrap.append(tickerEl, marketEl);

    const clearSelBtn = document.createElement('button');
    clearSelBtn.type = 'button';
    clearSelBtn.className = 'stock-clear-sel-btn';
    clearSelBtn.title = '選択解除';
    clearSelBtn.textContent = '×';
    clearSelBtn.addEventListener('click', () => {
      stockHologram?.selectStockByTicker?.(null, false);
      sync();
    });

    topRow.append(idWrap, clearSelBtn);

    const nameEl = document.createElement('div');
    nameEl.className = 'stock-card-name';
    nameEl.textContent = stock.name;

    const sectorEl = document.createElement('div');
    sectorEl.className = 'stock-card-sector';
    sectorEl.textContent = stock.sector;

    const priceRow = document.createElement('div');
    priceRow.className = 'stock-price-row';

    const priceEl = document.createElement('span');
    priceEl.className = 'stock-price';
    priceEl.textContent = formatPrice(stock.price, stock.currency);

    const changeEl = document.createElement('span');
    changeEl.className = `stock-change ${isUp ? 'is-up' : 'is-down'}`;
    changeEl.textContent = formatChangePct(stock.changePct);

    priceRow.append(priceEl, changeEl);

    const metricsGrid = document.createElement('div');
    metricsGrid.className = 'stock-metrics-grid';

    const metrics = [
      ['予想PER', stock.per !== null ? `${stock.per.toFixed(1)}x` : 'N/A'],
      ['配当利回り', stock.dividendYield !== null ? `${stock.dividendYield.toFixed(2)}%` : 'N/A'],
      ['比重', `${stock.weight} / 10`],
    ];
    for (const [label, val] of metrics) {
      const m = document.createElement('div');
      m.className = 'stock-metric';
      const l = document.createElement('span');
      l.className = 'stock-metric-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'stock-metric-value';
      v.textContent = val;
      m.append(l, v);
      metricsGrid.appendChild(m);
    }

    card.append(topRow, nameEl, sectorEl, priceRow, metricsGrid);

    if (stock.memo) {
      const memoEl = document.createElement('p');
      memoEl.className = 'stock-memo';
      memoEl.textContent = stock.memo;
      card.appendChild(memoEl);
    }

    return card;
  }

  function renderSummary(state) {
    const wrap = document.createElement('div');
    wrap.className = 'stock-summary';

    const list = state.stocks || [];
    const upCount = list.filter((s) => s.changePct >= 0).length;
    const downCount = list.length - upCount;
    const avg =
      list.length > 0
        ? list.reduce((sum, s) => sum + Number(s.changePct || 0), 0) / list.length
        : 0;

    const statsRow = document.createElement('div');
    statsRow.className = 'stock-summary-stats';

    const statItems = [
      ['上昇', `${upCount}`, 'is-up'],
      ['下落', `${downCount}`, 'is-down'],
      ['平均', formatChangePct(avg), avg >= 0 ? 'is-up' : 'is-down'],
    ];
    for (const [label, value, cls] of statItems) {
      const box = document.createElement('div');
      box.className = 'stock-stat-box';
      const l = document.createElement('span');
      l.className = 'stock-stat-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = `stock-stat-value ${cls}`;
      v.textContent = value;
      box.append(l, v);
      statsRow.appendChild(box);
    }

    const hintEl = document.createElement('div');
    hintEl.className = 'stock-hint';
    hintEl.textContent = '3Dノードをクリックして詳細表示 & フォーカス';

    const listEl = document.createElement('div');
    listEl.className = 'stock-quick-list';
    for (const s of list) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `stock-quick-chip ${s.changePct >= 0 ? 'is-up' : 'is-down'}`;
      chip.textContent = `${s.ticker}`;
      chip.title = `${s.name} (${formatChangePct(s.changePct)})`;
      chip.addEventListener('click', () => {
        stockHologram?.selectStockByTicker?.(s.ticker, true);
        sync();
      });
      listEl.appendChild(chip);
    }

    wrap.append(statsRow, hintEl, listEl);
    return wrap;
  }

  function syncMetaUI() {
    const src = String(dataMeta.source || 'SAMPLE').toUpperCase();
    sourceBadgeEl.textContent = src;
    sourceBadgeEl.classList.remove('is-live', 'is-sample', 'is-custom');
    if (src === 'LIVE SNAPSHOT') {
      sourceBadgeEl.classList.add('is-live');
    } else if (src === 'CUSTOM FILE') {
      sourceBadgeEl.classList.add('is-custom');
    } else {
      sourceBadgeEl.classList.add('is-sample');
    }
    updatedAtEl.textContent = formatUpdatedAtJst(dataMeta.updatedAt);
  }

  function setDataMeta(meta = {}) {
    if (meta.source !== undefined) {
      dataMeta.source = String(meta.source || 'SAMPLE').toUpperCase();
    }
    if (meta.updatedAt !== undefined) {
      dataMeta.updatedAt = meta.updatedAt || null;
    }
    syncMetaUI();
  }

  function sync() {
    if (disposed || !stockHologram) return;
    const state = stockHologram.getState();

    syncMetaUI();
    panelEl.classList.toggle('is-hidden-mode', !state.enabled);
    countBadgeEl.textContent = `${state.matchedCount}/${state.totalCount}`;

    for (const [mode, btn] of layoutButtons.entries()) {
      const active = state.layout === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    const filterParts = [];
    if (state.filter.market !== 'ALL') filterParts.push(state.filter.market);
    if (state.filter.sector) filterParts.push(state.filter.sector);
    if (state.filter.trend !== 'ALL') filterParts.push(state.filter.trend);

    if (filterParts.length > 0) {
      filterBadgeEl.hidden = false;
      filterBadgeEl.textContent = `FILTER: ${filterParts.join(' / ')}`;
      resetBtn.disabled = false;
    } else {
      filterBadgeEl.hidden = true;
      resetBtn.disabled = true;
    }

    contentEl.innerHTML = '';
    if (state.selectedStock) {
      contentEl.appendChild(renderSelectedCard(state.selectedStock));
    } else {
      contentEl.appendChild(renderSummary(state));
    }
  }

  async function loadFile(file) {
    if (!file || disposed) return false;
    try {
      const text = await file.text();
      const parsedStocks = parseStockDataText(text, file.name);
      stockHologram?.setStocks?.(parsedStocks);
      stockHologram?.setEnabled?.(true);
      setDataMeta({ source: 'CUSTOM FILE', updatedAt: new Date().toISOString() });
      onStocksLoaded?.(parsedStocks, file.name);
      if (isCollapsed) setCollapsed(false);
      showNotice(`読込完了: ${file.name} (${parsedStocks.length}銘柄)`, false);
      sync();
      return true;
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'データ読込に失敗しました', true);
      return false;
    }
  }

  function setCollapsed(collapsed) {
    isCollapsed = collapsed;
    panelEl.classList.toggle('is-collapsed', collapsed);
    collapseBtn.textContent = collapsed ? '+' : '−';
    collapseBtn.title = collapsed ? 'パネルを展開する' : 'パネルを折りたたむ';
    collapseBtn.setAttribute('aria-label', collapseBtn.title);
    collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }

  collapseBtn.addEventListener('click', () => setCollapsed(!isCollapsed));

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) {
      loadFile(file);
    }
    fileInput.value = '';
  });

  sync();

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    panelEl.remove();
  }

  return {
    sync,
    setDataMeta,
    loadFile,
    dispose,
  };
}
