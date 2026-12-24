import * as THREE from 'three';
import GUI from 'lil-gui';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { createEnvironment } from './scene/environment.js';
import { createHolograms } from './scene/holograms.js';
import { setupModelLoader } from './scene/modelLoader.js';
import { setupControlsAndXR } from './controls/xrSetup.js';
import { createCockpitHUD } from './ui/hud.js';
import { createSceneTools } from './ai/sceneTools.js';
import { createGeminiClient } from './ai/geminiClient.js';
import { createAICommanderUI } from './ui/aiCommander.js';
import { createStockHologram } from './scene/stockHologram.js';
import { createStockPanelUI } from './ui/stockPanel.js';
import stocksSample from './data/stocksSample.json';

const params = {
  neonColor: '#00f0ff',
  bloomStrength: 0.55,
  rotationSpeed: 1.0,
  fogDensity: 0.012,
  rainEnabled: true,
  droneSpeed: 1.0,
  stockDashboardEnabled: true,
};

const container = document.getElementById('canvas-container');
const dropOverlayEl = document.getElementById('drop-overlay');
const statusEl = document.getElementById('hud-status');

const width = window.innerWidth;
const height = window.innerHeight;

// シーン & カメラ
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 400);
camera.position.set(12.2, 7.6, 14.6);

// レンダラー
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(width, height);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

// ポストプロセス（白飛びを抑えた Bloom 設定）
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(width, height),
  params.bloomStrength,
  0.45,
  0.62
);
composer.addPass(bloomPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

// シーン各要素の構築
const environment = createEnvironment(scene, {
  neonColor: params.neonColor,
  fogDensity: params.fogDensity,
  rainEnabled: params.rainEnabled,
});

const holograms = createHolograms(scene, {
  neonColor: params.neonColor,
  droneSpeed: params.droneSpeed,
});

const { controls } = setupControlsAndXR(camera, renderer);
controls.maxPolarAngle = Math.PI * 0.82;

const cockpitHud = createCockpitHUD({ camera, controls });

const HIDDEN_TICKERS_STORAGE = 'sf_cyber_viewer_hidden_tickers';
const CUSTOM_STOCKS_STORAGE = 'sf_cyber_viewer_custom_stocks';

const STOCK_ALIAS_MAP = new Map([
  ['エヌビディア', 'NVDA'],
  ['nvidia', 'NVDA'],
  ['ソフトバンク', '9984'],
  ['softbank', '9984'],
  ['ソニー', '6758'],
  ['sony', '6758'],
  ['パロアルト', 'PANW'],
  ['paloalto', 'PANW'],
  ['クラウドストライク', 'CRWD'],
  ['crowdstrike', 'CRWD'],
  ['マイクロソフト', 'MSFT'],
  ['microsoft', 'MSFT'],
  ['アップル', 'AAPL'],
  ['apple', 'AAPL'],
  ['アマゾン', 'AMZN'],
  ['amazon', 'AMZN'],
  ['トレンドマイクロ', '4704'],
  ['trendmicro', '4704'],
  ['東京エレクトロン', '8035'],
  ['アドバンテスト', '6857'],
  ['advantest', '6857'],
  ['ntt', '9432'],
  ['日本電信電話', '9432'],
]);

function safeReadJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJsonStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage 無効環境ではメモリ保持のみで継続
  }
}

let stockPanel = null;
let stockHologram = null;

// ウォッチリスト（ベース銘柄 + ローカル一時追加 - 非表示ティッカー）管理
function createWatchlistController(initialBaseStocks = []) {
  let baseStocks = Array.isArray(initialBaseStocks) ? [...initialBaseStocks] : [];
  let customStocks = safeReadJsonStorage(CUSTOM_STOCKS_STORAGE, []);
  if (!Array.isArray(customStocks)) customStocks = [];
  customStocks = customStocks
    .filter((s) => s && typeof s.ticker === 'string' && s.ticker.trim())
    .map((s) => ({
      ...s,
      ticker: s.ticker.trim().toUpperCase(),
      isCustom: true,
      history: Array.isArray(s.history) ? s.history : [],
    }));

  const storedHidden = safeReadJsonStorage(HIDDEN_TICKERS_STORAGE, []);
  const hiddenSet = new Set(
    Array.isArray(storedHidden) ? storedHidden.map((t) => String(t).trim().toUpperCase()).filter(Boolean) : []
  );

  function persistHidden() {
    safeWriteJsonStorage(HIDDEN_TICKERS_STORAGE, Array.from(hiddenSet));
  }

  function persistCustom() {
    safeWriteJsonStorage(CUSTOM_STOCKS_STORAGE, customStocks);
  }

  function getAllStocks() {
    const seen = new Set();
    const merged = [];
    for (const s of [...baseStocks, ...customStocks]) {
      const key = String(s?.ticker ?? '').trim().toUpperCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(s);
    }
    return merged;
  }

  function getHiddenTickers() {
    return Array.from(hiddenSet);
  }

  function getVisibleStocks() {
    return getAllStocks().filter((s) => !hiddenSet.has(String(s.ticker).trim().toUpperCase()));
  }

  function isTickerHidden(ticker) {
    return hiddenSet.has(String(ticker ?? '').trim().toUpperCase());
  }

  function syncViews({ snap = true, preserveSelection = true } = {}) {
    const visible = getVisibleStocks();
    stockHologram?.setStocks?.(visible, { snap, preserveSelection });
    stockPanel?.setWatchlistData?.({
      allStocks: getAllStocks(),
      hiddenTickers: getHiddenTickers(),
    });
  }

  function findStockInCatalog(query) {
    if (typeof query !== 'string') return null;
    const raw = query.trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const compact = lower.replace(/\s+/g, '');
    const all = getAllStocks();

    // 1. 日本語・英語エイリアス解決
    for (const [alias, ticker] of STOCK_ALIAS_MAP.entries()) {
      if (compact.includes(alias.replace(/\s+/g, ''))) {
        const hit = all.find((s) => s.ticker.toUpperCase() === ticker);
        if (hit) return hit;
      }
    }

    // 2. ティッカー完全一致
    let found = all.find((s) => s.ticker.toLowerCase() === lower);
    if (found) return found;

    // 3. ティッカー部分一致
    found = all.find((s) => s.ticker.toLowerCase().includes(lower));
    if (found) return found;

    // 4. 銘柄名部分一致
    found = all.find((s) => s.name && s.name.toLowerCase().includes(lower));
    if (found) return found;

    // 5. 逆方向部分一致
    found = all.find((s) => {
      const tk = s.ticker.toLowerCase();
      const nm = (s.name || '').toLowerCase();
      const shortNm = nm.replace(/グループ|株式会社/g, '');
      return (
        (tk && lower.includes(tk)) ||
        (nm.length >= 2 && lower.includes(nm)) ||
        (shortNm.length >= 2 && lower.includes(shortNm))
      );
    });
    return found || null;
  }

  function setBaseStocks(nextBase, opts = { snap: true, preserveSelection: false }) {
    if (!Array.isArray(nextBase)) return;
    baseStocks = [...nextBase];
    syncViews(opts);
  }

  function setTickerHidden(ticker, hidden) {
    const key = String(ticker ?? '').trim().toUpperCase();
    if (!key) return false;
    if (hidden) {
      hiddenSet.add(key);
    } else {
      hiddenSet.delete(key);
    }
    persistHidden();
    syncViews({ snap: true, preserveSelection: true });
    return true;
  }

  function hideByQuery(query) {
    const target = findStockInCatalog(query);
    if (!target) {
      return { ok: false, error: `該当銘柄が見つかりません: ${query}` };
    }
    setTickerHidden(target.ticker, true);
    return { ok: true, stock: target };
  }

  function showByQuery(query) {
    const target = findStockInCatalog(query);
    if (!target) {
      return { ok: false, error: `該当銘柄が見つかりません: ${query}` };
    }
    setTickerHidden(target.ticker, false);
    return { ok: true, stock: target };
  }

  function resetAllHidden() {
    const count = hiddenSet.size;
    hiddenSet.clear();
    persistHidden();
    syncViews({ snap: true, preserveSelection: true });
    return count;
  }

  function addCustomStock(raw = {}) {
    const ticker = String(raw.ticker ?? '').trim().toUpperCase();
    if (!ticker) {
      return { ok: false, error: 'ティッカーを入力してください' };
    }
    if (getAllStocks().some((s) => s.ticker.toUpperCase() === ticker)) {
      return { ok: false, error: `${ticker} は既に存在します` };
    }
    const market = String(raw.market ?? 'US').toUpperCase() === 'JP' ? 'JP' : 'US';
    const item = {
      ticker,
      symbol: market === 'JP' && !ticker.includes('.') ? `${ticker}.T` : ticker,
      name: String(raw.name ?? ticker).trim() || ticker,
      market,
      sector: String(raw.sector ?? 'その他').trim() || 'その他',
      price: Number.isFinite(Number(raw.price)) ? Number(raw.price) : 100,
      currency: market === 'JP' ? 'JPY' : 'USD',
      changePct: Number.isFinite(Number(raw.changePct)) ? Number(raw.changePct) : 0,
      weight: 5,
      per: null,
      dividendYield: null,
      memo: 'ローカル一時追加銘柄（ブラウザ保存のみ）',
      history: [],
      isCustom: true,
    };
    customStocks.push(item);
    hiddenSet.delete(ticker);
    persistCustom();
    persistHidden();
    syncViews({ snap: true, preserveSelection: true });
    stockHologram?.selectStockByTicker?.(ticker, false);
    return { ok: true, stock: item };
  }

  function removeCustomStock(ticker) {
    const key = String(ticker ?? '').trim().toUpperCase();
    const before = customStocks.length;
    customStocks = customStocks.filter((s) => s.ticker.toUpperCase() !== key);
    if (customStocks.length === before) return false;
    hiddenSet.delete(key);
    persistCustom();
    persistHidden();
    syncViews({ snap: true, preserveSelection: true });
    return true;
  }

  return {
    getAllStocks,
    getVisibleStocks,
    getHiddenTickers,
    isTickerHidden,
    findStockInCatalog,
    setBaseStocks,
    setTickerHidden,
    hideByQuery,
    showByQuery,
    resetAllHidden,
    addCustomStock,
    removeCustomStock,
    syncViews,
  };
}

const watchlistController = createWatchlistController(stocksSample);

stockHologram = createStockHologram(scene, {
  camera,
  renderer,
  initialStocks: watchlistController.getVisibleStocks(),
  enabled: params.stockDashboardEnabled,
  layout: 'ORBIT',
  onFocusRequest: (camPos, targetPos) => {
    cockpitHud.focusPoint(camPos, targetPos);
  },
  onSelectStock: () => {
    stockPanel?.sync?.();
  },
  onStateChange: () => {
    stockPanel?.sync?.();
  },
});

stockPanel = createStockPanelUI({
  stockHologram,
  watchlistController,
  onStocksLoaded: (parsedStocks) => {
    watchlistController.setBaseStocks(parsedStocks, { snap: true, preserveSelection: false });
  },
});
stockPanel.setWatchlistData({
  allStocks: watchlistController.getAllStocks(),
  hiddenTickers: watchlistController.getHiddenTickers(),
});

// 起動時に最新スナップショット (public/data/stocks.json) を読込、失敗時は SAMPLE へフォールバック
async function loadLatestStockSnapshot() {
  try {
    const url = `${import.meta.env.BASE_URL}data/stocks.json?t=${Date.now()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = await res.json();
    const list = Array.isArray(payload?.stocks) ? payload.stocks : Array.isArray(payload) ? payload : [];
    if (list.length === 0) {
      throw new Error('Empty stock list');
    }
    watchlistController.setBaseStocks(list, { snap: true, preserveSelection: true });
    stockPanel.setDataMeta({
      source: 'LIVE SNAPSHOT',
      updatedAt: payload?.updatedAt || null,
    });
  } catch {
    stockPanel.setDataMeta({
      source: 'SAMPLE',
      updatedAt: null,
    });
  }
}
loadLatestStockSnapshot();

const modelLoader = setupModelLoader(scene, {
  deckSurfaceY: holograms.deckSurfaceY,
  targetSize: 2.8,
  dropOverlayEl,
  statusEl,
  onDataFileDrop: (file) => {
    stockPanel.loadFile(file);
  },
});

// lil-gui 操作パネル（画面右上・折りたたみ可能）
const gui = new GUI({ title: 'CYBER DECK CONTROLS' });

const guiControllers = {
  neonColor: gui.addColor(params, 'neonColor')
    .name('ネオンカラー')
    .onChange((value) => {
      environment.setNeonColor(value);
      holograms.setNeonColor(value);
      document.documentElement.style.setProperty('--neon-color', value);
    }),

  bloomStrength: gui.add(params, 'bloomStrength', 0, 1.8, 0.01)
    .name('Bloom 強度')
    .onChange((value) => {
      bloomPass.strength = value;
    }),

  rotationSpeed: gui.add(params, 'rotationSpeed', 0, 4.0, 0.05)
    .name('リング回転速度'),

  fogDensity: gui.add(params, 'fogDensity', 0, 0.05, 0.0005)
    .name('フォグの濃さ')
    .onChange((value) => {
      environment.setFogDensity(value);
    }),

  rainEnabled: gui.add(params, 'rainEnabled')
    .name('サイバー雨 ON/OFF')
    .onChange((value) => {
      environment.setRainEnabled(value);
    }),

  droneSpeed: gui.add(params, 'droneSpeed', 0, 3.0, 0.05)
    .name('ドローン速度')
    .onChange((value) => {
      holograms.setDroneSpeed(value);
    }),

  stockDashboardEnabled: gui.add(params, 'stockDashboardEnabled')
    .name('株価ホログラム ON/OFF')
    .onChange((value) => {
      stockHologram.setEnabled(value);
      stockPanel.sync();
    }),
};

// AI コマンダー（Gemini Function Calling 連携）
const sceneTools = createSceneTools({
  params,
  bloomPass,
  environment,
  holograms,
  cockpitHud,
  stockHologram,
  stockPanel,
  watchlistController,
  controllers: guiControllers,
});

const geminiClient = createGeminiClient({
  sceneTools,
  defaultModel: 'gemini-2.5-flash',
});

createAICommanderUI({ geminiClient });

// リサイズ処理
function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();

  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
}
window.addEventListener('resize', onResize);

// メインアニメーションループ
const clock = new THREE.Clock();

renderer.setAnimationLoop(() => {
  const delta = Math.min(clock.getDelta(), 0.1);
  const elapsed = clock.elapsedTime;

  cockpitHud.update(delta);
  controls.update();
  environment.update(elapsed, delta);
  holograms.update(elapsed, delta, params.rotationSpeed, params.droneSpeed);
  stockHologram.update(elapsed, delta);
  modelLoader.update(delta);

  if (renderer.xr.isPresenting) {
    renderer.render(scene, camera);
  } else {
    composer.render();
  }
});
