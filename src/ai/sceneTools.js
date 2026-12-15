const PRESET_MAP = new Map([
  ['overview', 'OVERVIEW'],
  ['deck', 'DECK LEVEL'],
  ['decklevel', 'DECK LEVEL'],
  ['deck_level', 'DECK LEVEL'],
  ['deck-level', 'DECK LEVEL'],
  ['low', 'LOW ANGLE'],
  ['lowangle', 'LOW ANGLE'],
  ['low_angle', 'LOW ANGLE'],
  ['low-angle', 'LOW ANGLE'],
]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toFiniteNumber(value) {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeHexColor(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (fullMatch) {
    return `#${fullMatch[1].toLowerCase()}`;
  }
  return null;
}

function normalizePreset(value) {
  if (typeof value !== 'string') return null;
  const compact = value.trim().toLowerCase().replace(/\s+/g, '');
  return PRESET_MAP.get(compact) ?? PRESET_MAP.get(value.trim().toLowerCase()) ?? null;
}

export const SCENE_TOOL_DECLARATIONS = [
  {
    name: 'set_scene_visuals',
    description:
      '空間全体のネオンカラー・Bloom発光強度・フォグの濃さ・ホログラムリング回転速度を変更する。必要な項目のみ指定可能。',
    parameters: {
      type: 'OBJECT',
      properties: {
        neonColor: {
          type: 'STRING',
          description: '空間全体のネオンメインカラー（#RRGGBB形式のHEXカラー文字列。例: #00f0ff, #ff2442）',
        },
        bloomStrength: {
          type: 'NUMBER',
          description: 'Bloom（発光）の強さ（0.0〜1.5、標準は 0.55）',
        },
        fogDensity: {
          type: 'NUMBER',
          description: '空間のフォグ（霧）の濃さ（0.002〜0.05、標準は 0.012）',
        },
        ringSpeed: {
          type: 'NUMBER',
          description: '中央ホログラムリングの回転速度倍率（0.0〜4.0、標準は 1.0）',
        },
      },
    },
  },
  {
    name: 'set_weather',
    description: '空間に降り注ぐサイバー雨のON/OFFおよび降下速度を制御する。',
    parameters: {
      type: 'OBJECT',
      properties: {
        rainEnabled: {
          type: 'BOOLEAN',
          description: 'サイバー雨を表示するかどうか（true: ON / false: OFF）',
        },
        rainSpeed: {
          type: 'NUMBER',
          description: 'サイバー雨の降下速度倍率（0.2〜3.0、標準は 1.0）',
        },
      },
    },
  },
  {
    name: 'set_drone_behavior',
    description: '外周を周回する軌道データドローンの速度およびスキャンビーム演出を制御する。',
    parameters: {
      type: 'OBJECT',
      properties: {
        droneSpeed: {
          type: 'NUMBER',
          description: '軌道ドローンの周回・自転速度倍率（0.0〜3.0、標準は 1.0）',
        },
        scanEnabled: {
          type: 'BOOLEAN',
          description: 'ドローンから中央デッキへのスキャンビーム照射をON/OFFする',
        },
        scanIntensity: {
          type: 'NUMBER',
          description: 'スキャンビームおよび着弾リングの明るさ倍率（0.0〜2.0、標準は 1.0）',
        },
      },
    },
  },
  {
    name: 'set_camera_preset',
    description: 'カメラを定義済みの3種類の視点プリセットへ滑らかに移動させる。',
    parameters: {
      type: 'OBJECT',
      properties: {
        preset: {
          type: 'STRING',
          enum: ['OVERVIEW', 'DECK LEVEL', 'LOW ANGLE'],
          description:
            '視点プリセット名: OVERVIEW（全体俯瞰）/ DECK LEVEL（デッキ上の視点）/ LOW ANGLE（下から見上げる視点）',
        },
      },
      required: ['preset'],
    },
  },
];

/**
 * Gemini Function Calling のツール実行を3Dシーン各モジュールと lil-gui へ橋渡しする。
 */
export function createSceneTools({
  params,
  bloomPass,
  environment,
  holograms,
  cockpitHud,
  controllers = {},
}) {
  const extraState = {
    rainSpeed: 1.0,
    scanEnabled: true,
    scanIntensity: 1.0,
    cameraPreset: 'OVERVIEW',
  };

  function getState() {
    return {
      neonColor: params.neonColor,
      bloomStrength: params.bloomStrength,
      fogDensity: params.fogDensity,
      ringSpeed: params.rotationSpeed,
      rainEnabled: params.rainEnabled,
      rainSpeed: extraState.rainSpeed,
      droneSpeed: params.droneSpeed,
      scanEnabled: extraState.scanEnabled,
      scanIntensity: extraState.scanIntensity,
      cameraPreset: extraState.cameraPreset,
    };
  }

  function applySceneVisuals(args = {}) {
    const applied = {};

    if (args.neonColor !== undefined) {
      const hex = normalizeHexColor(args.neonColor);
      if (hex) {
        params.neonColor = hex;
        environment?.setNeonColor?.(hex);
        holograms?.setNeonColor?.(hex);
        document.documentElement.style.setProperty('--neon-color', hex);
        controllers.neonColor?.updateDisplay?.();
        applied.neonColor = hex;
      }
    }

    if (args.bloomStrength !== undefined) {
      const num = toFiniteNumber(args.bloomStrength);
      if (num !== null) {
        const clamped = Number(clamp(num, 0.0, 1.5).toFixed(2));
        params.bloomStrength = clamped;
        if (bloomPass) {
          bloomPass.strength = clamped;
        }
        controllers.bloomStrength?.updateDisplay?.();
        applied.bloomStrength = clamped;
      }
    }

    if (args.fogDensity !== undefined) {
      const num = toFiniteNumber(args.fogDensity);
      if (num !== null) {
        const clamped = Number(clamp(num, 0.002, 0.05).toFixed(4));
        params.fogDensity = clamped;
        environment?.setFogDensity?.(clamped);
        controllers.fogDensity?.updateDisplay?.();
        applied.fogDensity = clamped;
      }
    }

    if (args.ringSpeed !== undefined) {
      const num = toFiniteNumber(args.ringSpeed);
      if (num !== null) {
        const clamped = Number(clamp(num, 0.0, 4.0).toFixed(2));
        params.rotationSpeed = clamped;
        controllers.rotationSpeed?.updateDisplay?.();
        applied.ringSpeed = clamped;
      }
    }

    return {
      ok: true,
      name: 'set_scene_visuals',
      applied,
      summary: `ビジュアルパラメータを更新 (${Object.keys(applied).join(', ') || '変更なし'})`,
    };
  }

  function applyWeather(args = {}) {
    const applied = {};

    if (typeof args.rainEnabled === 'boolean') {
      params.rainEnabled = args.rainEnabled;
      environment?.setRainEnabled?.(args.rainEnabled);
      controllers.rainEnabled?.updateDisplay?.();
      applied.rainEnabled = args.rainEnabled;
    }

    if (args.rainSpeed !== undefined) {
      const num = toFiniteNumber(args.rainSpeed);
      if (num !== null) {
        const clamped = Number(clamp(num, 0.2, 3.0).toFixed(2));
        extraState.rainSpeed = clamped;
        environment?.setRainSpeed?.(clamped);
        applied.rainSpeed = clamped;
      }
    }

    return {
      ok: true,
      name: 'set_weather',
      applied,
      summary: `気象制御を更新 (${Object.keys(applied).join(', ') || '変更なし'})`,
    };
  }

  function applyDroneBehavior(args = {}) {
    const applied = {};

    if (args.droneSpeed !== undefined) {
      const num = toFiniteNumber(args.droneSpeed);
      if (num !== null) {
        const clamped = Number(clamp(num, 0.0, 3.0).toFixed(2));
        params.droneSpeed = clamped;
        holograms?.setDroneSpeed?.(clamped);
        controllers.droneSpeed?.updateDisplay?.();
        applied.droneSpeed = clamped;
      }
    }

    if (typeof args.scanEnabled === 'boolean') {
      extraState.scanEnabled = args.scanEnabled;
      holograms?.setScanEnabled?.(args.scanEnabled);
      applied.scanEnabled = args.scanEnabled;
    }

    if (args.scanIntensity !== undefined) {
      const num = toFiniteNumber(args.scanIntensity);
      if (num !== null) {
        const clamped = Number(clamp(num, 0.0, 2.0).toFixed(2));
        extraState.scanIntensity = clamped;
        holograms?.setScanIntensity?.(clamped);
        applied.scanIntensity = clamped;
      }
    }

    return {
      ok: true,
      name: 'set_drone_behavior',
      applied,
      summary: `ドローン挙動を更新 (${Object.keys(applied).join(', ') || '変更なし'})`,
    };
  }

  function applyCameraPreset(args = {}) {
    const preset = normalizePreset(args.preset);
    if (!preset) {
      return {
        ok: false,
        name: 'set_camera_preset',
        applied: {},
        error: `未対応のカメラプリセットです: ${String(args.preset ?? '')}`,
      };
    }

    const switched = cockpitHud?.setPreset?.(preset) ?? false;
    extraState.cameraPreset = preset;

    return {
      ok: Boolean(switched),
      name: 'set_camera_preset',
      applied: { preset },
      summary: `カメラ視点を ${preset} へ移行`,
    };
  }

  function executeToolCall(name, args = {}) {
    const safeArgs = args && typeof args === 'object' ? args : {};
    switch (name) {
      case 'set_scene_visuals':
        return applySceneVisuals(safeArgs);
      case 'set_weather':
        return applyWeather(safeArgs);
      case 'set_drone_behavior':
        return applyDroneBehavior(safeArgs);
      case 'set_camera_preset':
        return applyCameraPreset(safeArgs);
      default:
        return {
          ok: false,
          name: String(name || 'unknown'),
          applied: {},
          error: `未定義のツールです: ${String(name || '')}`,
        };
    }
  }

  return {
    declarations: SCENE_TOOL_DECLARATIONS,
    executeToolCall,
    getState,
  };
}
