import { createStockChart } from './stockChart.js';

const LAYOUT_OPTIONS = ['ORBIT', 'SECTOR', 'RANK'];
const SIZE_OPTIONS = [
  { mode: 'COMPACT', label: 'S', title: 'COMPACT（省スペース）' },
  { mode: 'NORMAL', label: 'M', title: 'NORMAL（標準サイズ）' },
  { mode: 'EXPANDED', label: 'L', title: 'EXPANDED（ワイドチャート表示）' },
];
const SECTOR_SUGGESTIONS = [
  'AI / 半導体',
  'サイバーセキュリティ',
  'クラウド / 通信',
  'テック / エンタメ',
  'その他',
];
const GITHUB_WATCHLIST_EDIT_URL =
  'https://github.com/Neon-1220/sf-cyber-viewer/edit/main/scripts/watchlist.json';

function normalizeSizeMode(mode) {
  if (typeof mode !== 'string') return null;
  const upper = mode.trim().toUpperCase();
  if (upper === 'COMPACT' || upper === 'SMALL' || upper === 'S') return 'COMPACT';
  if (upper === 'NORMAL' || upper === 'MEDIUM' || upper === 'DEFAULT' || upper === 'M') return 'NORMAL';
  if (upper === 'EXPANDED' || upper === 'LARGE' || upper === 'WIDE' || upper === 'L') return 'EXPANDED';
  return null;
}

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
    history: Array.isArray(raw.history) ? raw.history : [],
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
 * チャート表示（lightweight-charts）、3段階サイズモード、手動ドラッグリサイズ、
 * 折りたたみ式 WATCHLIST 管理（表示ON/OFF・ローカル一時追加・GitHub編集リンク）を備える。
 */
export function createStockPanelUI({
  stockHologram,
  watchlistController = null,
  onStocksLoaded = null,
} = {}) {
  let disposed = false;
  let isCollapsed = false;
  let sizeMode = 'NORMAL'; // 'COMPACT' | 'NORMAL' | 'EXPANDED'
  let watchlistOpen = false;
  let noticeTimer = null;
  let wlNoticeTimer = null;
  let lastChartKey = '';
  let dataMeta = { source: 'SAMPLE', updatedAt: null };
  let watchlistSnapshot = { allStocks: [], hiddenTickers: [] };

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

  // EXPANDED 用バックドロップ
  const backdropEl = document.createElement('div');
  backdropEl.className = 'stock-panel-backdrop';
  backdropEl.hidden = true;
  backdropEl.addEventListener('click', () => {
    if (sizeMode === 'EXPANDED') {
      setSizeMode('NORMAL');
    }
  });
  document.body.appendChild(backdropEl);

  const panelEl = document.createElement('aside');
  panelEl.className = 'stock-panel is-size-normal';
  panelEl.setAttribute('aria-label', 'Stock Telemetry Panel');

  // OrbitControls との操作競合を遮断（パネル内スクロールやチャートズームは維持）
  const stopBubble = (e) => e.stopPropagation();
  panelEl.addEventListener('pointerdown', stopBubble);
  panelEl.addEventListener('mousedown', stopBubble);
  panelEl.addEventListener('wheel', stopBubble, { passive: true });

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

  const sizeGroup = document.createElement('div');
  sizeGroup.className = 'stock-size-group';
  sizeGroup.setAttribute('role', 'group');
  sizeGroup.setAttribute('aria-label', 'パネルサイズ切替');

  const sizeButtons = new Map();
  for (const opt of SIZE_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stock-size-btn';
    btn.textContent = opt.label;
    btn.title = opt.title;
    btn.dataset.size = opt.mode;
    btn.addEventListener('click', () => {
      setSizeMode(opt.mode);
    });
    sizeGroup.appendChild(btn);
    sizeButtons.set(opt.mode, btn);
  }

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,.csv,application/json,text/csv';
  fileInput.hidden = true;

  const uploadBtn = document.createElement('button');
  uploadBtn.type = 'button';
  uploadBtn.className = 'stock-mini-btn stock-upload-btn';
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

  actionsEl.append(sizeGroup, uploadBtn, collapseBtn);
  headerEl.append(titleWrap, actionsEl, fileInput);

  // 本文
  const bodyEl = document.createElement('div');
  bodyEl.className = 'stock-panel-body';

  // メタ情報行
  const metaRowEl = document.createElement('div');
  metaRowEl.className = 'stock-meta-row';

  const sourceBadgeEl = document.createElement('span');
  sourceBadgeEl.className = 'stock-source-badge is-sample';
  sourceBadgeEl.textContent = 'SAMPLE';

  const updatedAtEl = document.createElement('span');
  updatedAtEl.className = 'stock-updated-at';
  updatedAtEl.textContent = 'DATA UPDATED: --';

  metaRowEl.append(sourceBadgeEl, updatedAtEl);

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

  const noticeEl = document.createElement('div');
  noticeEl.className = 'stock-notice';
  noticeEl.hidden = true;

  // 銘柄詳細カード / サマリー表示領域
  const contentEl = document.createElement('div');
  contentEl.className = 'stock-content';

  // 常設チャートマウント領域（再描画時にチャートインスタンスを維持）
  const chartMountEl = document.createElement('div');
  chartMountEl.className = 'stock-chart-mount';
  chartMountEl.hidden = true;

  // 折りたたみ式 WATCHLIST 管理セクション
  const wlSection = document.createElement('section');
  wlSection.className = 'stock-watchlist-section';
  wlSection.setAttribute('aria-label', 'WATCHLIST 管理');

  const wlToggleBtn = document.createElement('button');
  wlToggleBtn.type = 'button';
  wlToggleBtn.className = 'stock-watchlist-toggle';
  wlToggleBtn.setAttribute('aria-expanded', 'false');

  const wlToggleLabel = document.createElement('span');
  wlToggleLabel.textContent = 'WATCHLIST 管理';

  const wlToggleMeta = document.createElement('span');
  wlToggleMeta.className = 'stock-watchlist-meta';
  wlToggleMeta.textContent = '0 / 0';

  const wlToggleArrow = document.createElement('span');
  wlToggleArrow.className = 'stock-watchlist-arrow';
  wlToggleArrow.textContent = '▸';

  wlToggleBtn.append(wlToggleLabel, wlToggleMeta, wlToggleArrow);

  const wlBody = document.createElement('div');
  wlBody.className = 'stock-watchlist-body';
  wlBody.hidden = true;

  const wlTopRow = document.createElement('div');
  wlTopRow.className = 'stock-wl-top-row';

  const wlResetHiddenBtn = document.createElement('button');
  wlResetHiddenBtn.type = 'button';
  wlResetHiddenBtn.className = 'stock-wl-reset-btn';
  wlResetHiddenBtn.textContent = 'すべて再表示（リセット）';
  wlResetHiddenBtn.disabled = true;
  wlResetHiddenBtn.addEventListener('click', () => {
    const count = watchlistController?.resetAllHidden?.() ?? 0;
    showWatchlistNotice(count > 0 ? `${count}件を再表示しました` : '非表示銘柄はありません');
    sync();
  });

  wlTopRow.appendChild(wlResetHiddenBtn);

  const wlNoticeEl = document.createElement('div');
  wlNoticeEl.className = 'stock-wl-notice';
  wlNoticeEl.hidden = true;

  const wlListEl = document.createElement('div');
  wlListEl.className = 'stock-wl-list';

  // ローカル一時追加フォーム
  const wlForm = document.createElement('form');
  wlForm.className = 'stock-wl-form';

  const wlFormTitle = document.createElement('div');
  wlFormTitle.className = 'stock-wl-form-title';
  wlFormTitle.textContent = 'ローカル一時追加（ブラウザ保存のみ）';

  const wlGrid = document.createElement('div');
  wlGrid.className = 'stock-wl-form-grid';

  const tickerInput = document.createElement('input');
  tickerInput.type = 'text';
  tickerInput.className = 'stock-wl-input';
  tickerInput.placeholder = 'Ticker (例: AMD)';
  tickerInput.required = true;
  tickerInput.maxLength = 12;

  const marketSelect = document.createElement('select');
  marketSelect.className = 'stock-wl-input';
  const optUs = document.createElement('option');
  optUs.value = 'US';
  optUs.textContent = 'US';
  const optJp = document.createElement('option');
  optJp.value = 'JP';
  optJp.textContent = 'JP';
  marketSelect.append(optUs, optJp);

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'stock-wl-input stock-wl-span-2';
  nameInput.placeholder = '銘柄名（例: AMD / エーエムディー）';
  nameInput.required = true;
  nameInput.maxLength = 40;

  const sectorListId = 'stock-wl-sector-list';
  const sectorDatalist = document.createElement('datalist');
  sectorDatalist.id = sectorListId;
  for (const s of SECTOR_SUGGESTIONS) {
    const o = document.createElement('option');
    o.value = s;
    sectorDatalist.appendChild(o);
  }

  const sectorInput = document.createElement('input');
  sectorInput.type = 'text';
  sectorInput.className = 'stock-wl-input stock-wl-span-2';
  sectorInput.placeholder = 'セクター（例: AI / 半導体）';
  sectorInput.setAttribute('list', sectorListId);
  sectorInput.value = 'AI / 半導体';

  const priceInput = document.createElement('input');
  priceInput.type = 'number';
  priceInput.step = 'any';
  priceInput.min = '0';
  priceInput.className = 'stock-wl-input';
  priceInput.placeholder = '価格 (例: 165)';

  const changeInput = document.createElement('input');
  changeInput.type = 'number';
  changeInput.step = '0.01';
  changeInput.className = 'stock-wl-input';
  changeInput.placeholder = '騰落率% (例: 2.4)';

  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.className = 'stock-wl-add-btn stock-wl-span-2';
  addBtn.textContent = '＋ 3D空間へ一時追加';

  wlGrid.append(
    tickerInput,
    marketSelect,
    nameInput,
    sectorInput,
    sectorDatalist,
    priceInput,
    changeInput,
    addBtn
  );
  wlForm.append(wlFormTitle, wlGrid);

  // 恒久更新リンクボタン（GitHub）
  const githubLink = document.createElement('a');
  githubLink.className = 'stock-wl-github-link';
  githubLink.href = GITHUB_WATCHLIST_EDIT_URL;
  githubLink.target = '_blank';
  githubLink.rel = 'noopener noreferrer';
  githubLink.textContent = '恒久的に監視銘柄を追加・削除（GitHub） ↗';

  wlBody.append(wlTopRow, wlNoticeEl, wlListEl, wlForm, githubLink);
  wlSection.append(wlToggleBtn, wlBody);

  // 右下 手動リサイズハンドル
  const resizeHandleEl = document.createElement('div');
  resizeHandleEl.className = 'stock-resize-handle';
  resizeHandleEl.title = 'ドラッグしてパネルサイズを調整';
  resizeHandleEl.setAttribute('aria-hidden', 'true');

  bodyEl.append(
    metaRowEl,
    controlsRow,
    filterBadgeEl,
    noticeEl,
    contentEl,
    chartMountEl,
    wlSection
  );
  panelEl.append(headerEl, bodyEl, resizeHandleEl);
  document.body.appendChild(panelEl);

  // チャートインスタンス生成
  const stockChart = createStockChart({
    container: chartMountEl,
  });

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

  function showWatchlistNotice(message, isError = false) {
    if (wlNoticeTimer) {
      clearTimeout(wlNoticeTimer);
      wlNoticeTimer = null;
    }
    wlNoticeEl.textContent = message;
    wlNoticeEl.classList.toggle('is-error', isError);
    wlNoticeEl.hidden = !message;
    if (message) {
      wlNoticeTimer = setTimeout(() => {
        wlNoticeEl.hidden = true;
      }, 3600);
    }
  }

  function clearManualSize() {
    panelEl.style.width = '';
    panelEl.style.height = '';
    panelEl.style.left = '';
    panelEl.style.top = '';
    panelEl.style.transform = '';
    panelEl.style.maxHeight = '';
  }

  function syncSizeButtons() {
    for (const [mode, btn] of sizeButtons.entries()) {
      const active = sizeMode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function setSizeMode(nextMode) {
    const normalized = normalizeSizeMode(nextMode);
    if (!normalized) return false;

    sizeMode = normalized;
    clearManualSize();
    panelEl.classList.remove('is-size-compact', 'is-size-normal', 'is-size-expanded');
    panelEl.classList.add(`is-size-${sizeMode.toLowerCase()}`);

    if (isCollapsed) {
      setCollapsed(false);
    }

    backdropEl.hidden = sizeMode !== 'EXPANDED';
    syncSizeButtons();

    requestAnimationFrame(() => {
      stockChart.resize();
      setTimeout(() => stockChart.resize(), 120);
    });
    return true;
  }

  function setChartView({ size, chartType, range } = {}) {
    const applied = {};
    if (size !== undefined) {
      const normalizedSize = normalizeSizeMode(size);
      if (normalizedSize && setSizeMode(normalizedSize)) {
        applied.size = normalizedSize;
      }
    }
    if (chartType !== undefined && stockChart.setChartType(chartType)) {
      applied.chartType = stockChart.getState().chartType;
    }
    if (range !== undefined && stockChart.setRange(range)) {
      applied.range = stockChart.getState().range;
    }
    if (isCollapsed && Object.keys(applied).length > 0) {
      setCollapsed(false);
    }
    requestAnimationFrame(() => stockChart.resize());
    return applied;
  }

  function getChartState() {
    return {
      size: sizeMode,
      collapsed: isCollapsed,
      ...stockChart.getState(),
    };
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

    if (stock.isCustom) {
      const localTag = document.createElement('span');
      localTag.className = 'stock-local-badge';
      localTag.textContent = 'LOCAL';
      idWrap.appendChild(localTag);
    }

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

    const infoLine = document.createElement('div');
    infoLine.className = 'stock-card-headline';

    const nameEl = document.createElement('div');
    nameEl.className = 'stock-card-name';
    nameEl.textContent = stock.name;

    const sectorEl = document.createElement('div');
    sectorEl.className = 'stock-card-sector';
    sectorEl.textContent = stock.sector;

    infoLine.append(nameEl, sectorEl);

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

    card.append(topRow, infoLine, priceRow, metricsGrid);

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
    hintEl.textContent =
      list.length > 0
        ? '3Dノードをクリックしてチャート・詳細を表示'
        : '全銘柄が非表示です。WATCHLIST管理から再表示してください';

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

  function renderWatchlist() {
    const allStocks = watchlistController
      ? watchlistController.getAllStocks()
      : watchlistSnapshot.allStocks || [];
    const hiddenList = watchlistController
      ? watchlistController.getHiddenTickers()
      : watchlistSnapshot.hiddenTickers || [];
    const hiddenSet = new Set(hiddenList.map((t) => String(t).toUpperCase()));
    const visibleCount = allStocks.filter((s) => !hiddenSet.has(s.ticker.toUpperCase())).length;

    wlToggleMeta.textContent = `${visibleCount} / ${allStocks.length}`;
    wlResetHiddenBtn.disabled = hiddenSet.size === 0;

    wlListEl.innerHTML = '';
    if (allStocks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'stock-wl-empty';
      empty.textContent = '登録銘柄がありません';
      wlListEl.appendChild(empty);
      return;
    }

    for (const stock of allStocks) {
      const isHidden = hiddenSet.has(stock.ticker.toUpperCase());
      const row = document.createElement('div');
      row.className = `stock-wl-row ${isHidden ? 'is-hidden' : ''}`;

      const toggleLabel = document.createElement('label');
      toggleLabel.className = 'stock-wl-check-wrap';
      toggleLabel.title = isHidden ? '表示をONにする' : '非表示（空間から除外）';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'stock-wl-checkbox';
      checkbox.checked = !isHidden;
      checkbox.addEventListener('change', () => {
        watchlistController?.setTickerHidden?.(stock.ticker, !checkbox.checked);
        sync();
      });
      toggleLabel.appendChild(checkbox);

      const infoBtn = document.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'stock-wl-info-btn';
      infoBtn.disabled = isHidden;
      infoBtn.title = isHidden ? '非表示中です' : `${stock.ticker} へフォーカス`;
      infoBtn.addEventListener('click', () => {
        if (isHidden) return;
        stockHologram?.selectStockByTicker?.(stock.ticker, true);
        sync();
      });

      const tk = document.createElement('span');
      tk.className = 'stock-wl-ticker';
      tk.textContent = stock.ticker;

      const nm = document.createElement('span');
      nm.className = 'stock-wl-name';
      nm.textContent = stock.name;

      infoBtn.append(tk, nm);

      const rightWrap = document.createElement('div');
      rightWrap.className = 'stock-wl-row-right';

      if (stock.isCustom) {
        const badge = document.createElement('span');
        badge.className = 'stock-local-badge';
        badge.textContent = 'LOCAL';
        rightWrap.appendChild(badge);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'stock-wl-del-btn';
        delBtn.title = `${stock.ticker} をローカルリストから削除`;
        delBtn.textContent = '×';
        delBtn.addEventListener('click', () => {
          watchlistController?.removeCustomStock?.(stock.ticker);
          showWatchlistNotice(`${stock.ticker} を削除しました`);
          sync();
        });
        rightWrap.appendChild(delBtn);
      } else {
        const mk = document.createElement('span');
        mk.className = 'stock-wl-market';
        mk.textContent = stock.market;
        rightWrap.appendChild(mk);
      }

      row.append(toggleLabel, infoBtn, rightWrap);
      wlListEl.appendChild(row);
    }
  }

  function setWatchlistData(snapshot = {}) {
    watchlistSnapshot = {
      allStocks: Array.isArray(snapshot.allStocks) ? snapshot.allStocks : [],
      hiddenTickers: Array.isArray(snapshot.hiddenTickers) ? snapshot.hiddenTickers : [],
    };
    renderWatchlist();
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
    syncSizeButtons();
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
      chartMountEl.hidden = false;
      const chartKey = `${state.selectedStock.ticker}:${state.selectedStock.history?.length ?? 0}:${state.selectedStock.price}`;
      if (chartKey !== lastChartKey) {
        lastChartKey = chartKey;
        stockChart.setStock(state.selectedStock);
      } else {
        requestAnimationFrame(() => stockChart.resize());
      }
    } else {
      contentEl.appendChild(renderSummary(state));
      chartMountEl.hidden = true;
      if (lastChartKey !== '') {
        lastChartKey = '';
        stockChart.setStock(null);
      }
    }

    renderWatchlist();
  }

  async function loadFile(file) {
    if (!file || disposed) return false;
    try {
      const text = await file.text();
      const parsedStocks = parseStockDataText(text, file.name);
      if (onStocksLoaded) {
        onStocksLoaded(parsedStocks, file.name);
      } else {
        stockHologram?.setStocks?.(parsedStocks);
      }
      stockHologram?.setEnabled?.(true);
      setDataMeta({ source: 'CUSTOM FILE', updatedAt: new Date().toISOString() });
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
    if (collapsed) {
      backdropEl.hidden = true;
    } else {
      backdropEl.hidden = sizeMode !== 'EXPANDED';
      requestAnimationFrame(() => stockChart.resize());
    }
  }

  // ウォッチリスト折りたたみ
  wlToggleBtn.addEventListener('click', () => {
    watchlistOpen = !watchlistOpen;
    wlBody.hidden = !watchlistOpen;
    wlToggleBtn.setAttribute('aria-expanded', watchlistOpen ? 'true' : 'false');
    wlToggleArrow.textContent = watchlistOpen ? '▾' : '▸';
  });

  // ローカル一時追加フォーム送信
  wlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const ticker = tickerInput.value.trim().toUpperCase();
    const name = nameInput.value.trim();
    if (!ticker || !name) {
      showWatchlistNotice('Ticker と銘柄名を入力してください', true);
      return;
    }
    const market = marketSelect.value === 'JP' ? 'JP' : 'US';
    const sector = sectorInput.value.trim() || 'その他';
    const price = priceInput.value === '' ? 100 : Number(priceInput.value);
    const changePct = changeInput.value === '' ? 0 : Number(changeInput.value);

    const res = watchlistController?.addCustomStock?.({
      ticker,
      name,
      market,
      sector,
      price: Number.isFinite(price) ? price : 100,
      changePct: Number.isFinite(changePct) ? changePct : 0,
    });

    if (res && res.ok === false) {
      showWatchlistNotice(res.error || '追加に失敗しました', true);
      return;
    }

    tickerInput.value = '';
    nameInput.value = '';
    priceInput.value = '';
    changeInput.value = '';
    showWatchlistNotice(`${ticker} を3D空間に一時追加しました`);
    stockHologram?.setEnabled?.(true);
    sync();
  });

  // 右下手動ドラッグリサイズ
  let dragState = null;

  function onResizePointerMove(e) {
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    const maxW = Math.max(260, window.innerWidth - dragState.left - 16);
    const maxH = Math.max(280, window.innerHeight - dragState.top - 16);
    const nextW = Math.min(maxW, Math.max(260, dragState.startW + dx));
    const nextH = Math.min(maxH, Math.max(280, dragState.startH + dy));
    panelEl.style.width = `${Math.round(nextW)}px`;
    panelEl.style.height = `${Math.round(nextH)}px`;
    panelEl.style.maxHeight = `${Math.round(maxH)}px`;
    stockChart.resize();
  }

  function stopResizeDrag() {
    if (!dragState) return;
    dragState = null;
    panelEl.classList.remove('is-resizing');
    window.removeEventListener('pointermove', onResizePointerMove);
    window.removeEventListener('pointerup', stopResizeDrag);
    window.removeEventListener('pointercancel', stopResizeDrag);
  }

  resizeHandleEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || isCollapsed || sizeMode === 'COMPACT') return;
    e.stopPropagation();
    e.preventDefault();
    const rect = panelEl.getBoundingClientRect();
    // EXPANDEDの中央アンカーでもカーソルとズレないよう左上固定座標へ変換
    panelEl.style.left = `${Math.round(rect.left)}px`;
    panelEl.style.top = `${Math.round(rect.top)}px`;
    panelEl.style.transform = 'none';
    panelEl.style.width = `${Math.round(rect.width)}px`;
    panelEl.style.height = `${Math.round(rect.height)}px`;

    dragState = {
      startX: e.clientX,
      startY: e.clientY,
      startW: rect.width,
      startH: rect.height,
      left: rect.left,
      top: rect.top,
    };
    panelEl.classList.add('is-resizing');
    window.addEventListener('pointermove', onResizePointerMove);
    window.addEventListener('pointerup', stopResizeDrag);
    window.addEventListener('pointercancel', stopResizeDrag);
  });

  // Escキーで EXPANDED → NORMAL へ復帰（AI設定モーダルが開いているときは邪魔しない）
  function onKeyDown(e) {
    if (e.key !== 'Escape' || sizeMode !== 'EXPANDED') return;
    const settingsModal = document.querySelector('.ai-settings-backdrop');
    if (settingsModal && !settingsModal.hidden) return;
    setSizeMode('NORMAL');
  }
  window.addEventListener('keydown', onKeyDown);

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
    stopResizeDrag();
    window.removeEventListener('keydown', onKeyDown);
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (wlNoticeTimer) {
      clearTimeout(wlNoticeTimer);
      wlNoticeTimer = null;
    }
    panelEl.removeEventListener('pointerdown', stopBubble);
    panelEl.removeEventListener('mousedown', stopBubble);
    panelEl.removeEventListener('wheel', stopBubble);
    stockChart.dispose();
    backdropEl.remove();
    panelEl.remove();
  }

  return {
    sync,
    setDataMeta,
    setWatchlistData,
    setSizeMode,
    setChartView,
    getChartState,
    loadFile,
    dispose,
  };
}
