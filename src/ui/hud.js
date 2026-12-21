import * as THREE from 'three';

const CAMERA_PRESETS = [
  {
    key: 'overview',
    label: 'OVERVIEW',
    position: [12.2, 7.6, 14.6],
    target: [0, 1.0, 0],
  },
  {
    key: 'deck',
    label: 'DECK LEVEL',
    position: [0.0, 1.75, 4.4],
    target: [0, 1.4, -2.5],
  },
  {
    key: 'low',
    label: 'LOW ANGLE',
    position: [9.5, -2.4, 11.2],
    target: [0, 2.8, 0],
  },
];

const PRESET_ALIASES = new Map([
  ['overview', 'overview'],
  ['deck', 'deck'],
  ['decklevel', 'deck'],
  ['deck_level', 'deck'],
  ['deck-level', 'deck'],
  ['low', 'low'],
  ['lowangle', 'low'],
  ['low_angle', 'low'],
  ['low-angle', 'low'],
]);

const FPS_UPDATE_INTERVAL = 0.3;
const LERP_SPEED = 4.5;
const ARRIVAL_EPSILON = 0.015;
const MAX_TRANSITION_SECONDS = 2.2;

function resolvePreset(key) {
  if (typeof key !== 'string') return null;
  const normalized = key.trim().toLowerCase().replace(/\s+/g, '');
  const canonicalKey = PRESET_ALIASES.get(normalized) ?? PRESET_ALIASES.get(key.trim().toLowerCase());
  if (!canonicalKey) return null;
  return CAMERA_PRESETS.find((preset) => preset.key === canonicalKey) || null;
}

function formatCoord(value) {
  const safe = Number.isFinite(value) ? value : 0;
  const clampedZero = Math.abs(safe) < 0.005 ? 0 : safe;
  return clampedZero.toFixed(2);
}

function createCornerFrameElement() {
  const frameEl = document.createElement('div');
  frameEl.className = 'cockpit-frame';
  frameEl.setAttribute('aria-hidden', 'true');

  for (const pos of ['tl', 'tr', 'bl', 'br']) {
    const corner = document.createElement('span');
    corner.className = `cockpit-corner cockpit-corner--${pos}`;
    frameEl.appendChild(corner);
  }

  return frameEl;
}

function createTelemetryElement() {
  const telemetryEl = document.createElement('aside');
  telemetryEl.className = 'cockpit-telemetry';
  telemetryEl.setAttribute('aria-label', 'System Telemetry');

  const header = document.createElement('div');
  header.className = 'telemetry-header';

  const pulse = document.createElement('span');
  pulse.className = 'telemetry-pulse';
  pulse.setAttribute('aria-hidden', 'true');

  const title = document.createElement('span');
  title.className = 'telemetry-title';
  title.textContent = 'TELEMETRY // CAM-01';

  header.append(pulse, title);

  const grid = document.createElement('div');
  grid.className = 'telemetry-grid';

  const fpsRow = document.createElement('div');
  fpsRow.className = 'telemetry-row';

  const fpsLabel = document.createElement('span');
  fpsLabel.className = 'telemetry-label';
  fpsLabel.textContent = 'FPS';

  const fpsValueEl = document.createElement('span');
  fpsValueEl.className = 'telemetry-value telemetry-fps';
  fpsValueEl.textContent = '--';

  fpsRow.append(fpsLabel, fpsValueEl);

  const divider = document.createElement('div');
  divider.className = 'telemetry-divider';
  divider.setAttribute('aria-hidden', 'true');

  const coordsRow = document.createElement('div');
  coordsRow.className = 'telemetry-coords';

  const axisEls = {};
  for (const axis of ['x', 'y', 'z']) {
    const item = document.createElement('span');
    item.className = 'telemetry-coord';

    const axisLabel = document.createElement('span');
    axisLabel.className = 'telemetry-axis';
    axisLabel.textContent = axis.toUpperCase();

    const axisValue = document.createElement('span');
    axisValue.className = `telemetry-value telemetry-${axis}`;
    axisValue.textContent = '0.00';

    item.append(axisLabel, axisValue);
    coordsRow.appendChild(item);
    axisEls[axis] = axisValue;
  }

  grid.append(fpsRow, divider, coordsRow);
  telemetryEl.append(header, grid);

  return {
    telemetryEl,
    fpsValueEl,
    axisEls,
  };
}

function createPresetsElement(onSelectPreset) {
  const presetsEl = document.createElement('nav');
  presetsEl.className = 'cockpit-presets';
  presetsEl.setAttribute('aria-label', 'Camera Presets');

  const buttons = new Map();

  for (const preset of CAMERA_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cockpit-preset-btn';
    btn.dataset.preset = preset.key;
    btn.setAttribute('aria-pressed', 'false');

    const indicator = document.createElement('span');
    indicator.className = 'preset-indicator';
    indicator.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'preset-label';
    label.textContent = preset.label;

    btn.append(indicator, label);
    btn.addEventListener('click', () => onSelectPreset(preset.key));

    presetsEl.appendChild(btn);
    buttons.set(preset.key, btn);
  }

  return { presetsEl, buttons };
}

/**
 * SFコックピットHUD（四隅フレーム・FPS/座標テレメトリ・カメラプリセットUI）を生成する。
 */
export function createCockpitHUD({ camera, controls } = {}) {
  let disposed = false;
  let activePresetKey = 'overview';
  let activeTransition = null;

  // FPS 平滑化用状態
  let fpsAccumTime = 0;
  let fpsFrameCount = 0;
  let smoothedFps = 0;
  let lastFpsText = '';
  const lastCoords = { x: '', y: '', z: '' };

  function updateActiveButtonState(presetKey) {
    activePresetKey = presetKey;
    for (const [key, btn] of buttons.entries()) {
      const isActive = key === presetKey;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }

  function toVector3(value) {
    if (!value) return null;
    if (value.isVector3) return value.clone();
    if (Array.isArray(value) && value.length >= 3) {
      const [x, y, z] = value;
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        return new THREE.Vector3(x, y, z);
      }
    }
    if (Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z)) {
      return new THREE.Vector3(value.x, value.y, value.z);
    }
    return null;
  }

  function focusPoint(position, target) {
    if (disposed || !camera || !controls) return false;
    const posVec = toVector3(position);
    const targetVec = toVector3(target);
    if (!posVec || !targetVec) return false;

    updateActiveButtonState(null);
    activeTransition = {
      position: posVec,
      target: targetVec,
      elapsed: 0,
      prevPosDist: Infinity,
      stalledFrames: 0,
    };
    return true;
  }

  function setPreset(key) {
    if (disposed) return false;
    const preset = resolvePreset(key);
    if (!preset) return false;

    updateActiveButtonState(preset.key);

    if (camera && controls) {
      activeTransition = {
        position: new THREE.Vector3(...preset.position),
        target: new THREE.Vector3(...preset.target),
        elapsed: 0,
        prevPosDist: Infinity,
        stalledFrames: 0,
      };
    }

    return true;
  }

  const frameEl = createCornerFrameElement();
  const { telemetryEl, fpsValueEl, axisEls } = createTelemetryElement();
  const { presetsEl, buttons } = createPresetsElement(setPreset);

  document.body.append(frameEl, telemetryEl, presetsEl);
  updateActiveButtonState('overview');

  const onControlsStart = () => {
    // ユーザー操作開始時は即座にプリセット補間をキャンセルする
    activeTransition = null;
  };

  if (controls && typeof controls.addEventListener === 'function') {
    controls.addEventListener('start', onControlsStart);
  }

  function updateTelemetry(delta) {
    if (delta > 0) {
      fpsAccumTime += delta;
      fpsFrameCount += 1;

      if (fpsAccumTime >= FPS_UPDATE_INTERVAL) {
        const measuredFps = fpsFrameCount / fpsAccumTime;
        smoothedFps = smoothedFps === 0 ? measuredFps : smoothedFps * 0.35 + measuredFps * 0.65;
        const fpsText = String(Math.round(smoothedFps));
        if (fpsText !== lastFpsText) {
          fpsValueEl.textContent = fpsText;
          lastFpsText = fpsText;
        }
        fpsAccumTime = 0;
        fpsFrameCount = 0;
      }
    }

    if (camera && camera.position) {
      for (const axis of ['x', 'y', 'z']) {
        const formatted = formatCoord(camera.position[axis]);
        if (formatted !== lastCoords[axis]) {
          axisEls[axis].textContent = formatted;
          lastCoords[axis] = formatted;
        }
      }
    }
  }

  function updateTransition(delta) {
    if (!activeTransition || !camera || !controls || delta <= 0) return;

    activeTransition.elapsed += delta;
    const alpha = 1 - Math.exp(-LERP_SPEED * delta);

    camera.position.lerp(activeTransition.position, alpha);
    controls.target.lerp(activeTransition.target, alpha);

    const posDist = camera.position.distanceTo(activeTransition.position);
    const targetDist = controls.target.distanceTo(activeTransition.target);

    if (posDist < ARRIVAL_EPSILON && targetDist < ARRIVAL_EPSILON) {
      camera.position.copy(activeTransition.position);
      controls.target.copy(activeTransition.target);
      activeTransition = null;
      return;
    }

    // OrbitControls の角度/距離制限で目標位置へ到達できない場合の停滞検知
    if (activeTransition.elapsed > 0.35 && targetDist < 0.025) {
      if (posDist >= activeTransition.prevPosDist - 0.0005) {
        activeTransition.stalledFrames += 1;
      } else {
        activeTransition.stalledFrames = 0;
      }
      if (activeTransition.stalledFrames >= 6) {
        controls.target.copy(activeTransition.target);
        activeTransition = null;
        return;
      }
    }
    activeTransition.prevPosDist = posDist;

    if (activeTransition.elapsed >= MAX_TRANSITION_SECONDS) {
      activeTransition = null;
    }
  }

  function update(delta = 0) {
    if (disposed) return;
    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.1) : 0;
    updateTransition(dt);
    updateTelemetry(dt);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    activeTransition = null;

    if (controls && typeof controls.removeEventListener === 'function') {
      controls.removeEventListener('start', onControlsStart);
    }

    frameEl.remove();
    telemetryEl.remove();
    presetsEl.remove();
    buttons.clear();
  }

  // 初期座標を即時反映
  updateTelemetry(0);

  return {
    update,
    setPreset,
    focusPoint,
    dispose,
  };
}
