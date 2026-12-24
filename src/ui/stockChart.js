import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
} from 'lightweight-charts';

const VALID_CHART_TYPES = ['CANDLE', 'LINE'];
const VALID_RANGES = ['1M', '3M'];

function normalizeChartType(value) {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  if (upper === 'CANDLE' || upper === 'CANDLESTICK') return 'CANDLE';
  if (upper === 'LINE') return 'LINE';
  return null;
}

function normalizeRange(value) {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  if (upper === '1M' || upper === '1MO') return '1M';
  if (upper === '3M' || upper === '3MO' || upper === 'ALL') return '3M';
  return null;
}

function sanitizeHistory(history) {
  if (!Array.isArray(history) || history.length === 0) return [];

  const byTime = new Map();
  for (const item of history) {
    if (!item || typeof item !== 'object') continue;
    const rawTime = typeof item.time === 'string' ? item.time.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawTime)) continue;

    const close = Number(item.close);
    if (!Number.isFinite(close)) continue;

    const open = Number.isFinite(Number(item.open)) ? Number(item.open) : close;
    const high = Number.isFinite(Number(item.high))
      ? Math.max(Number(item.high), open, close)
      : Math.max(open, close);
    const low = Number.isFinite(Number(item.low))
      ? Math.min(Number(item.low), open, close)
      : Math.min(open, close);
    const volume = Number.isFinite(Number(item.volume)) && Number(item.volume) > 0
      ? Number(item.volume)
      : 0;

    // 同一 time が重複している場合は後勝ちで上書き（昇順・重複排除）
    byTime.set(rawTime, { time: rawTime, open, high, low, close, volume });
  }

  return Array.from(byTime.values()).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

/**
 * lightweight-charts (v5 API) を用いた SF ダーク透過テーマの株価チャートを生成する。
 */
export function createStockChart({ container, onStateChange } = {}) {
  if (!container) {
    throw new Error('createStockChart requires a container element');
  }

  let disposed = false;
  let chartType = 'CANDLE';
  let range = '3M';
  let currentStock = null;
  let hasData = false;
  let lastCount = 0;

  // DOM 構成
  const rootEl = document.createElement('div');
  rootEl.className = 'stock-chart-box';

  const toolbarEl = document.createElement('div');
  toolbarEl.className = 'stock-chart-toolbar';

  const leftTools = document.createElement('div');
  leftTools.className = 'stock-chart-toggle-row';

  const typeGroup = document.createElement('div');
  typeGroup.className = 'stock-chart-seg';
  const typeButtons = new Map();
  for (const type of VALID_CHART_TYPES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stock-chart-btn';
    btn.textContent = type;
    btn.dataset.chartType = type;
    btn.addEventListener('click', () => {
      setChartType(type);
    });
    typeGroup.appendChild(btn);
    typeButtons.set(type, btn);
  }

  const rangeGroup = document.createElement('div');
  rangeGroup.className = 'stock-chart-seg';
  const rangeButtons = new Map();
  for (const rng of VALID_RANGES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stock-chart-btn';
    btn.textContent = rng;
    btn.dataset.range = rng;
    btn.addEventListener('click', () => {
      setRange(rng);
    });
    rangeGroup.appendChild(btn);
    rangeButtons.set(rng, btn);
  }

  leftTools.append(typeGroup, rangeGroup);

  const statusEl = document.createElement('span');
  statusEl.className = 'stock-chart-status';
  statusEl.textContent = 'NO DATA';

  toolbarEl.append(leftTools, statusEl);

  const stageEl = document.createElement('div');
  stageEl.className = 'stock-chart-stage';

  const canvasEl = document.createElement('div');
  canvasEl.className = 'stock-chart-canvas';

  const emptyEl = document.createElement('div');
  emptyEl.className = 'stock-chart-empty';
  const emptyTitle = document.createElement('div');
  emptyTitle.className = 'stock-chart-empty-title';
  emptyTitle.textContent = 'チャート履歴データなし';
  const emptySub = document.createElement('div');
  emptySub.className = 'stock-chart-empty-sub';
  emptySub.textContent = 'OHLCV履歴を含むスナップショットまたはJSON読込で表示されます';
  emptyEl.append(emptyTitle, emptySub);

  stageEl.append(canvasEl, emptyEl);
  rootEl.append(toolbarEl, stageEl);
  container.appendChild(rootEl);

  // OrbitControls とのドラッグ・ホイール競合を防止（チャート内ズームは維持）
  const stopBubble = (e) => e.stopPropagation();
  rootEl.addEventListener('pointerdown', stopBubble);
  rootEl.addEventListener('mousedown', stopBubble);
  rootEl.addEventListener('wheel', stopBubble, { passive: true });

  // lightweight-charts v5 初期化
  const chart = createChart(canvasEl, {
    width: Math.max(container.clientWidth || 280, 180),
    height: 170,
    layout: {
      background: { type: ColorType.Solid, color: 'rgba(4, 12, 26, 0.28)' },
      textColor: 'rgba(158, 212, 226, 0.78)',
      fontSize: 10,
      fontFamily: "'Cascadia Mono', 'Consolas', 'Segoe UI', sans-serif",
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: 'rgba(0, 240, 255, 0.08)' },
      horzLines: { color: 'rgba(0, 240, 255, 0.08)' },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        color: 'rgba(0, 240, 255, 0.35)',
        labelBackgroundColor: 'rgba(8, 28, 58, 0.92)',
      },
      horzLine: {
        color: 'rgba(0, 240, 255, 0.35)',
        labelBackgroundColor: 'rgba(8, 28, 58, 0.92)',
      },
    },
    rightPriceScale: {
      borderColor: 'rgba(0, 240, 255, 0.18)',
      scaleMargins: { top: 0.1, bottom: 0.24 },
    },
    timeScale: {
      borderColor: 'rgba(0, 240, 255, 0.18)',
      timeVisible: false,
      rightOffset: 2,
    },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: false,
    },
    handleScale: {
      axisPressedMouseMove: true,
      mouseWheel: true,
      pinch: true,
    },
  });

  const candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: '#00e4be',
    downColor: '#ff3370',
    borderUpColor: '#00e4be',
    borderDownColor: '#ff3370',
    wickUpColor: 'rgba(0, 228, 190, 0.8)',
    wickDownColor: 'rgba(255, 51, 112, 0.8)',
    visible: chartType === 'CANDLE',
  });

  const lineSeries = chart.addSeries(LineSeries, {
    color: '#00e4be',
    lineWidth: 2,
    priceLineColor: 'rgba(0, 228, 190, 0.5)',
    crosshairMarkerBackgroundColor: '#00e4be',
    visible: chartType === 'LINE',
  });

  const volumeSeries = chart.addSeries(HistogramSeries, {
    priceScaleId: '',
    priceFormat: { type: 'volume' },
    lastValueVisible: false,
    priceLineVisible: false,
  });

  chart.priceScale('').applyOptions({
    scaleMargins: {
      top: 0.8,
      bottom: 0,
    },
  });

  function syncToolbar() {
    for (const [type, btn] of typeButtons.entries()) {
      const active = chartType === type;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const [rng, btn] of rangeButtons.entries()) {
      const active = range === rng;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    statusEl.textContent = hasData ? `${lastCount}D` : 'NO DATA';
    statusEl.classList.toggle('is-empty', !hasData);
  }

  function emitChange() {
    onStateChange?.(getState());
  }

  function renderData() {
    if (disposed) return;

    const cleanHistory = sanitizeHistory(currentStock?.history);
    const sliced = range === '1M' ? cleanHistory.slice(-22) : cleanHistory;

    if (sliced.length === 0) {
      hasData = false;
      lastCount = 0;
      candleSeries.setData([]);
      lineSeries.setData([]);
      volumeSeries.setData([]);
      canvasEl.style.opacity = '0';
      canvasEl.style.pointerEvents = 'none';
      emptyEl.hidden = false;
      syncToolbar();
      return;
    }

    hasData = true;
    lastCount = sliced.length;
    emptyEl.hidden = true;
    canvasEl.style.opacity = '1';
    canvasEl.style.pointerEvents = 'auto';

    const candleData = sliced.map((bar) => ({
      time: bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }));

    const lineData = sliced.map((bar) => ({
      time: bar.time,
      value: bar.close,
    }));

    const hasVolume = sliced.some((bar) => bar.volume > 0);
    const volumeData = hasVolume
      ? sliced.map((bar) => ({
          time: bar.time,
          value: bar.volume,
          color: bar.close >= bar.open ? 'rgba(0, 228, 190, 0.24)' : 'rgba(255, 51, 112, 0.24)',
        }))
      : [];

    const isUpTrend = sliced[sliced.length - 1].close >= sliced[0].open;
    lineSeries.applyOptions({
      color: isUpTrend ? '#00e4be' : '#ff4d84',
      priceLineColor: isUpTrend ? 'rgba(0, 228, 190, 0.5)' : 'rgba(255, 77, 132, 0.5)',
      crosshairMarkerBackgroundColor: isUpTrend ? '#00e4be' : '#ff4d84',
      visible: chartType === 'LINE',
    });
    candleSeries.applyOptions({
      visible: chartType === 'CANDLE',
    });

    const isJpy = currentStock?.currency === 'JPY';
    chart.applyOptions({
      localization: {
        priceFormatter: (price) => {
          if (!Number.isFinite(price)) return '';
          return isJpy
            ? `¥${Math.round(price).toLocaleString('ja-JP')}`
            : `$${price.toFixed(2)}`;
        },
      },
    });

    candleSeries.setData(candleData);
    lineSeries.setData(lineData);
    volumeSeries.setData(volumeData);

    chart.timeScale().fitContent();
    syncToolbar();
  }

  function resize() {
    if (disposed) return;
    const rect = stageEl.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w > 0 && h > 0) {
      chart.applyOptions({ width: w, height: h });
      if (hasData) {
        chart.timeScale().fitContent();
      }
    }
  }

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      resize();
    });
    resizeObserver.observe(stageEl);
  }

  function setStock(stock) {
    currentStock = stock || null;
    renderData();
    requestAnimationFrame(() => resize());
  }

  function setChartType(type) {
    const normalized = normalizeChartType(type);
    if (!normalized) return false;
    chartType = normalized;
    candleSeries.applyOptions({ visible: chartType === 'CANDLE' });
    lineSeries.applyOptions({ visible: chartType === 'LINE' });
    syncToolbar();
    emitChange();
    return true;
  }

  function setRange(nextRange) {
    const normalized = normalizeRange(nextRange);
    if (!normalized) return false;
    range = normalized;
    renderData();
    emitChange();
    return true;
  }

  function getState() {
    return {
      chartType,
      range,
      hasData,
      points: lastCount,
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    resizeObserver?.disconnect();
    resizeObserver = null;
    rootEl.removeEventListener('pointerdown', stopBubble);
    rootEl.removeEventListener('mousedown', stopBubble);
    rootEl.removeEventListener('wheel', stopBubble);
    chart.remove();
    rootEl.remove();
  }

  renderData();

  return {
    setStock,
    setChartType,
    setRange,
    getState,
    resize,
    dispose,
  };
}
