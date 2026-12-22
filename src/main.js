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

let stockPanel = null;
const stockHologram = createStockHologram(scene, {
  camera,
  renderer,
  initialStocks: stocksSample,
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
    stockHologram.setStocks(list, { snap: true });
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
