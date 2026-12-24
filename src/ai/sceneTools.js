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
  {
    name: 'set_stock_dashboard',
    description: '3D株価ホログラムダッシュボードの表示ON/OFFおよび3種類のレイアウト切替を行う。',
    parameters: {
      type: 'OBJECT',
      properties: {
        enabled: {
          type: 'BOOLEAN',
          description: '株価ホログラムを表示するかどうか（true: ON / false: OFF）',
        },
        layout: {
          type: 'STRING',
          enum: ['ORBIT', 'SECTOR', 'RANK'],
          description:
            'レイアウト: ORBIT（中央デッキ周囲に円形配置）/ SECTOR（セクター別クラスター）/ RANK（騰落率順の3D階段バー）',
        },
      },
    },
  },
  {
    name: 'focus_stock',
    description:
      '指定された銘柄（ティッカーまたは銘柄名の一部による曖昧一致）を選択し、カメラをその3Dノードへ滑らかにフォーカスして詳細カードを表示する。',
    parameters: {
      type: 'OBJECT',
      properties: {
        ticker: {
          type: 'STRING',
          description: '対象銘柄のティッカーまたは銘柄名（例: NVDA, 6758, ソニー, トレンドマイクロ）',
        },
      },
      required: ['ticker'],
    },
  },
  {
    name: 'filter_stocks',
    description: '市場・セクター・騰落傾向の条件で株価ホログラムの該当銘柄を強調表示し、非該当銘柄を半透明・縮小する。',
    parameters: {
      type: 'OBJECT',
      properties: {
        market: {
          type: 'STRING',
          enum: ['ALL', 'US', 'JP'],
          description: '市場フィルタ（ALL: 全市場 / US: 米国株 / JP: 日本株）',
        },
        sector: {
          type: 'STRING',
          description:
            'セクター名の部分一致フィルタ（例: サイバーセキュリティ, AI / 半導体, クラウド / 通信, テック / エンタメ）。解除する場合は "ALL" または空文字',
        },
        trend: {
          type: 'STRING',
          enum: ['ALL', 'UP', 'DOWN'],
          description: '騰落傾向フィルタ（ALL: すべて / UP: 上昇銘柄のみ / DOWN: 下落銘柄のみ）',
        },
      },
    },
  },
  {
    name: 'set_chart_view',
    description:
      '選択中銘柄の株価チャート表示モード（パネルサイズ・チャート種別・表示期間）を変更する。必要な項目のみ指定可能。',
    parameters: {
      type: 'OBJECT',
      properties: {
        size: {
          type: 'STRING',
          enum: ['COMPACT', 'NORMAL', 'EXPANDED'],
          description:
            'パネルサイズ: COMPACT（省スペース）/ NORMAL（標準）/ EXPANDED（画面中央のワイドチャート拡大表示）',
        },
        chartType: {
          type: 'STRING',
          enum: ['CANDLE', 'LINE'],
          description: 'チャート種別: CANDLE（ローソク足）/ LINE（終値ライン）',
        },
        range: {
          type: 'STRING',
          enum: ['1M', '3M'],
          description: '表示期間: 1M（直近約22営業日）/ 3M（全取得期間）',
        },
      },
    },
  },
  {
    name: 'manage_watchlist',
    description:
      '3D株価ホログラム上の監視銘柄の表示/非表示を切り替え、または全非表示銘柄を再表示する。',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          enum: ['HIDE', 'SHOW', 'RESET_ALL'],
          description: '操作種別: HIDE（非表示化）/ SHOW（再表示）/ RESET_ALL（全銘柄再表示）',
        },
        ticker: {
          type: 'STRING',
          description:
            '対象銘柄のティッカーまたは銘柄名の一部（HIDE / SHOW 時に使用。例: 9984, ソフトバンク, NVDA）',
        },
      },
      required: ['action'],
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
  stockHologram,
  stockPanel,
  watchlistController = null,
  controllers = {},
}) {
  const extraState = {
    rainSpeed: 1.0,
    scanEnabled: true,
    scanIntensity: 1.0,
    cameraPreset: 'OVERVIEW',
  };

  function getState() {
    const stockState = stockHologram?.getState?.();
    const chartState = stockPanel?.getChartState?.() ?? null;
    const allStocks = watchlistController?.getAllStocks?.() ?? stockState?.stocks ?? [];
    const hiddenTickers = watchlistController?.getHiddenTickers?.() ?? [];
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
      stockDashboardEnabled: stockState?.enabled ?? params.stockDashboardEnabled ?? false,
      stockLayout: stockState?.layout ?? 'ORBIT',
      stockFilter: stockState?.filter ?? { market: 'ALL', sector: '', trend: 'ALL' },
      selectedTicker: stockState?.selectedStock?.ticker ?? null,
      chart: chartState,
      watchlist: {
        total: allStocks.length,
        visible: Math.max(0, allStocks.length - hiddenTickers.length),
        hiddenTickers,
      },
    };
  }

  function getStockCatalogSummary() {
    const list = watchlistController?.getAllStocks?.() ?? stockHologram?.getStocks?.() ?? [];
    if (list.length === 0) {
      return '現在展開中の銘柄データはありません。';
    }
    const hiddenSet = new Set(
      (watchlistController?.getHiddenTickers?.() || []).map((t) => String(t).toUpperCase())
    );
    return list
      .map((s) => {
        const sign = Number(s.changePct) >= 0 ? '+' : '';
        const status = hiddenSet.has(String(s.ticker).toUpperCase()) ? 'HIDDEN' : 'VISIBLE';
        return `- ${s.ticker} (${s.name}) | ${s.market} | ${s.sector} | ${sign}${Number(s.changePct).toFixed(1)}% | [${status}]`;
      })
      .join('\n');
  }

  function getStocks() {
    return stockHologram?.getStocks?.() || [];
  }

  function getAllStocks() {
    return watchlistController?.getAllStocks?.() ?? getStocks();
  }

  function resolveStock(query) {
    if (watchlistController?.findStockInCatalog) {
      return watchlistController.findStockInCatalog(query);
    }
    const lower = String(query ?? '').trim().toLowerCase();
    if (!lower) return null;
    const list = getAllStocks();
    return (
      list.find((s) => s.ticker.toLowerCase() === lower) ||
      list.find((s) => s.ticker.toLowerCase().includes(lower)) ||
      list.find((s) => (s.name || '').toLowerCase().includes(lower)) ||
      list.find(
        (s) => lower.includes(s.ticker.toLowerCase()) || ((s.name || '').length >= 2 && lower.includes(s.name.toLowerCase()))
      ) ||
      null
    );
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

  function applyStockDashboard(args = {}) {
    const applied = {};

    if (typeof args.enabled === 'boolean') {
      params.stockDashboardEnabled = args.enabled;
      stockHologram?.setEnabled?.(args.enabled);
      controllers.stockDashboardEnabled?.updateDisplay?.();
      applied.enabled = args.enabled;
    }

    if (args.layout !== undefined) {
      const ok = stockHologram?.setLayout?.(args.layout);
      if (ok) {
        const st = stockHologram?.getState?.();
        applied.layout = st?.layout ?? String(args.layout).toUpperCase();
      }
    }

    stockPanel?.sync?.();

    return {
      ok: Object.keys(applied).length > 0,
      name: 'set_stock_dashboard',
      applied,
      summary: `株価ホログラムを更新 (${Object.keys(applied).join(', ') || '変更なし'})`,
    };
  }

  function applyFocusStock(args = {}) {
    const query = typeof args.ticker === 'string' ? args.ticker.trim() : '';
    if (!query) {
      return {
        ok: false,
        name: 'focus_stock',
        applied: {},
        error: '銘柄ティッカーまたは銘柄名を指定してください',
      };
    }

    const resolved = resolveStock(query);
    if (resolved && watchlistController?.isTickerHidden?.(resolved.ticker)) {
      return {
        ok: false,
        name: 'focus_stock',
        applied: { ticker: resolved.ticker },
        error: `${resolved.ticker}（${resolved.name}）は現在非表示です。先に再表示してください。`,
      };
    }

    const stock = stockHologram?.focusStock?.(resolved ? resolved.ticker : query);
    if (!stock) {
      return {
        ok: false,
        name: 'focus_stock',
        applied: {},
        error: `該当する銘柄が見つかりませんでした: ${query}`,
      };
    }

    params.stockDashboardEnabled = true;
    controllers.stockDashboardEnabled?.updateDisplay?.();
    stockPanel?.sync?.();

    return {
      ok: true,
      name: 'focus_stock',
      applied: { ticker: stock.ticker, name: stock.name },
      summary: `${stock.ticker}（${stock.name}）へフォーカス`,
    };
  }

  function applyFilterStocks(args = {}) {
    const criteria = {};
    if (args.market !== undefined) criteria.market = args.market;
    if (args.sector !== undefined) criteria.sector = args.sector;
    if (args.trend !== undefined) criteria.trend = args.trend;

    const matchedCount = stockHologram?.applyFilter?.(criteria) ?? 0;
    const state = stockHologram?.getState?.();
    if (state && !state.enabled) {
      params.stockDashboardEnabled = true;
      stockHologram?.setEnabled?.(true);
      controllers.stockDashboardEnabled?.updateDisplay?.();
    }
    stockPanel?.sync?.();

    return {
      ok: true,
      name: 'filter_stocks',
      applied: {
        ...(args.market !== undefined ? { market: state?.filter?.market ?? args.market } : {}),
        ...(args.sector !== undefined ? { sector: state?.filter?.sector || 'ALL' } : {}),
        ...(args.trend !== undefined ? { trend: state?.filter?.trend ?? args.trend } : {}),
        matched: matchedCount,
      },
      summary: `銘柄フィルタを適用（一致 ${matchedCount} 件）`,
    };
  }

  function applyChartView(args = {}) {
    if (!stockPanel?.setChartView) {
      return {
        ok: false,
        name: 'set_chart_view',
        applied: {},
        error: 'チャートUIが初期化されていません',
      };
    }

    const stockState = stockHologram?.getState?.();
    if (!stockState?.selectedStock) {
      const firstVisible = getStocks()[0];
      if (firstVisible) {
        stockHologram?.selectStockByTicker?.(firstVisible.ticker, false);
      }
    }

    const payload = {};
    if (args.size !== undefined) payload.size = args.size;
    if (args.chartType !== undefined) payload.chartType = args.chartType;
    if (args.range !== undefined) payload.range = args.range;

    const applied = stockPanel.setChartView(payload);
    stockPanel?.sync?.();

    return {
      ok: Object.keys(applied).length > 0,
      name: 'set_chart_view',
      applied,
      summary: `チャート表示を更新 (${Object.keys(applied).join(', ') || '変更なし'})`,
    };
  }

  function applyManageWatchlist(args = {}) {
    if (!watchlistController) {
      return {
        ok: false,
        name: 'manage_watchlist',
        applied: {},
        error: 'ウォッチリスト管理機能が利用できません',
      };
    }

    const action = String(args.action ?? '').trim().toUpperCase();
    const tickerQuery = typeof args.ticker === 'string' ? args.ticker.trim() : '';

    if (action === 'RESET_ALL') {
      const restored = watchlistController.resetAllHidden();
      stockPanel?.sync?.();
      return {
        ok: true,
        name: 'manage_watchlist',
        applied: { action: 'RESET_ALL', restored },
        summary: `非表示銘柄をすべて再表示しました（復元 ${restored} 件）`,
      };
    }

    if (action === 'HIDE' || action === 'SHOW') {
      if (!tickerQuery) {
        return {
          ok: false,
          name: 'manage_watchlist',
          applied: { action },
          error: '対象銘柄のティッカーまたは銘柄名を指定してください',
        };
      }
      const res =
        action === 'HIDE'
          ? watchlistController.hideByQuery(tickerQuery)
          : watchlistController.showByQuery(tickerQuery);
      if (!res?.ok) {
        return {
          ok: false,
          name: 'manage_watchlist',
          applied: { action },
          error: res?.error || `対象銘柄が見つかりませんでした: ${tickerQuery}`,
        };
      }
      stockPanel?.sync?.();
      return {
        ok: true,
        name: 'manage_watchlist',
        applied: { action, ticker: res.stock.ticker, name: res.stock.name },
        summary:
          action === 'HIDE'
            ? `${res.stock.ticker}（${res.stock.name}）を非表示にしました`
            : `${res.stock.ticker}（${res.stock.name}）を再表示しました`,
      };
    }

    return {
      ok: false,
      name: 'manage_watchlist',
      applied: {},
      error: `未対応のアクションです: ${action}`,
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
      case 'set_stock_dashboard':
        return applyStockDashboard(safeArgs);
      case 'focus_stock':
        return applyFocusStock(safeArgs);
      case 'filter_stocks':
        return applyFilterStocks(safeArgs);
      case 'set_chart_view':
        return applyChartView(safeArgs);
      case 'manage_watchlist':
        return applyManageWatchlist(safeArgs);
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
    getStocks,
    getAllStocks,
    resolveStock,
    getStockCatalogSummary,
  };
}
