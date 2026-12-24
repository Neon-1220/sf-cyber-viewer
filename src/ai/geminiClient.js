const API_KEY_STORAGE = 'sf_cyber_viewer_gemini_api_key';
const MODEL_STORAGE = 'sf_cyber_viewer_gemini_model';
const DEFAULT_MODEL = 'gemini-2.5-flash';

const SYSTEM_INSTRUCTION = `あなたはSFサイバー空間の管制AI「CYBER COMMANDER」です。
ユーザーの曖昧な要望や雰囲気の指示を解釈し、適切なツールを複数同時に呼び出して空間を変化させ、SF風の簡潔な日本語で実行結果を報告してください。

利用ガイドライン:
- ネオンカラー・発光(Bloom)・霧(Fog)・リング速度・サイバー雨・ドローン・カメラ視点を柔軟に組み合わせて、ユーザーの求める情景を演出すること。
- 変更不要なパラメータは無理に指定せず、意図に関係あるパラメータのみを渡すこと。
- 応答メッセージは管制AIらしく簡潔で臨場感のある日本語（1〜2文程度）にすること。`;

function safeGetSession(key) {
  try {
    return window.sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeSetSession(key, value) {
  try {
    if (value) {
      window.sessionStorage.setItem(key, value);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // sessionStorage 無効環境ではメモリフォールバックのみで継続
  }
}

function extractTextFromParts(parts = []) {
  return parts
    .filter((p) => typeof p?.text === 'string' && p.text.trim())
    .map((p) => p.text.trim())
    .join('\n')
    .trim();
}

function buildLocalExecutionSummary(executedTools) {
  const succeeded = executedTools.filter((t) => t.ok);
  if (succeeded.length === 0) {
    return '管制コマンドのパラメータ適用対象が見つかりませんでした。';
  }
  const labels = succeeded.map((t) => {
    if (t.name === 'set_camera_preset' && t.applied?.preset) {
      return `視点[${t.applied.preset}]`;
    }
    if (t.name === 'set_scene_visuals') {
      return '空間ビジュアル';
    }
    if (t.name === 'set_weather') {
      return '気象システム';
    }
    if (t.name === 'set_drone_behavior') {
      return '軌道ドローン';
    }
    if (t.name === 'set_stock_dashboard') {
      return t.applied?.layout ? `株価レイアウト[${t.applied.layout}]` : '株価ホログラム';
    }
    if (t.name === 'focus_stock' && t.applied?.ticker) {
      return `銘柄フォーカス[${t.applied.ticker}]`;
    }
    if (t.name === 'filter_stocks') {
      return `銘柄フィルタ(${t.applied?.matched ?? '-'}件)`;
    }
    if (t.name === 'set_chart_view') {
      const parts = [t.applied?.size, t.applied?.chartType, t.applied?.range].filter(Boolean);
      return parts.length > 0 ? `チャート表示[${parts.join('/')}]` : 'チャート表示';
    }
    if (t.name === 'manage_watchlist') {
      if (t.applied?.action === 'RESET_ALL') return 'ウォッチリスト全再表示';
      if (t.applied?.action === 'HIDE') return `非表示[${t.applied?.ticker ?? '-'}]`;
      if (t.applied?.action === 'SHOW') return `再表示[${t.applied?.ticker ?? '-'}]`;
      return 'ウォッチリスト更新';
    }
    return t.name;
  });
  return `了解。${labels.join('・')}のシーケンスを更新しました。`;
}

function findTopOrBottomStock(stocks, pickTop = true) {
  if (!Array.isArray(stocks) || stocks.length === 0) return null;
  return stocks.reduce((best, cur) => {
    if (!best) return cur;
    return pickTop ? (cur.changePct > best.changePct ? cur : best) : (cur.changePct < best.changePct ? cur : best);
  }, null);
}

function runDemoIntentMatcher(userText, sceneTools) {
  const text = userText.trim();
  const lower = text.toLowerCase();
  const calls = [];
  let reply = '';
  const stocks = sceneTools.getStocks?.() || [];

  const hasAny = (keywords) => keywords.some((kw) => lower.includes(kw));

  if (hasAny(['緊急', '警戒', 'アラート', 'alert', '戦闘', '危険'])) {
    calls.push(
      {
        name: 'set_scene_visuals',
        args: { neonColor: '#ff2442', bloomStrength: 1.2, fogDensity: 0.018, ringSpeed: 3.1 },
      },
      { name: 'set_weather', args: { rainEnabled: true, rainSpeed: 2.3 } },
      { name: 'set_drone_behavior', args: { droneSpeed: 2.5, scanEnabled: true, scanIntensity: 1.8 } },
      { name: 'set_camera_preset', args: { preset: 'LOW ANGLE' } }
    );
    reply = '警告レベル引き上げ。全照明をレッドアラートへ切替え、ドローン警戒軌道およびローアングル監視へ移行しました。';
  } else if (hasAny(['静かな雨', '静か', '落ち着', '穏やか', 'リラックス', 'ヒーリング'])) {
    calls.push(
      {
        name: 'set_scene_visuals',
        args: { neonColor: '#38b6ff', bloomStrength: 0.45, fogDensity: 0.022, ringSpeed: 0.45 },
      },
      { name: 'set_weather', args: { rainEnabled: true, rainSpeed: 0.55 } },
      { name: 'set_drone_behavior', args: { droneSpeed: 0.45, scanEnabled: true, scanIntensity: 0.5 } },
      { name: 'set_camera_preset', args: { preset: 'OVERVIEW' } }
    );
    reply = '空間出力を鎮静モードへ調整。深い霧と穏やかなサイバー雨を展開しました。';
  } else if (hasAny(['スキャン強化', '精密スキャン', 'スキャンを強', 'デッキ上でスキャン'])) {
    calls.push(
      { name: 'set_scene_visuals', args: { bloomStrength: 0.85, ringSpeed: 1.6 } },
      { name: 'set_drone_behavior', args: { droneSpeed: 1.85, scanEnabled: true, scanIntensity: 1.9 } },
      { name: 'set_camera_preset', args: { preset: 'DECK LEVEL' } }
    );
    reply = 'デッキ上へカメラを降下し、軌道ドローン3機のスキャンビーム出力を最大域へ引き上げました。';
  } else if (hasAny(['デフォルト', 'リセット', '初期', '元に戻', 'reset', 'default'])) {
    calls.push(
      {
        name: 'set_scene_visuals',
        args: { neonColor: '#00f0ff', bloomStrength: 0.55, fogDensity: 0.012, ringSpeed: 1.0 },
      },
      { name: 'set_weather', args: { rainEnabled: true, rainSpeed: 1.0 } },
      { name: 'set_drone_behavior', args: { droneSpeed: 1.0, scanEnabled: true, scanIntensity: 1.0 } },
      { name: 'set_stock_dashboard', args: { enabled: true, layout: 'ORBIT' } },
      { name: 'filter_stocks', args: { market: 'ALL', sector: 'ALL', trend: 'ALL' } },
      { name: 'set_chart_view', args: { size: 'NORMAL' } },
      { name: 'set_camera_preset', args: { preset: 'OVERVIEW' } }
    );
    reply = '全システムおよび株価ホログラム（ORBIT・全銘柄・標準チャート）を標準ステータスへ初期化しました。';
  } else {
    // 個別・複合キーワードによる柔軟なフォールバック解釈
    const visualsArgs = {};
    const weatherArgs = {};
    const droneArgs = {};
    const dashboardArgs = {};
    const filterArgs = {};
    const chartArgs = {};
    let handledWatchlist = false;

    if (hasAny(['赤', 'レッド', '紅', 'crimson'])) visualsArgs.neonColor = '#ff2a55';
    else if (hasAny(['マゼンタ', 'ピンク', 'magenta', '桃'])) visualsArgs.neonColor = '#ff2a85';
    else if (hasAny(['紫', 'パープル', 'バイオレット', 'purple'])) visualsArgs.neonColor = '#a855f7';
    else if (hasAny(['緑', 'グリーン', 'エメラルド', 'matrix', 'green'])) visualsArgs.neonColor = '#00ff88';
    else if (hasAny(['黄', '金', 'アンバー', 'オレンジ', 'amber', 'gold'])) visualsArgs.neonColor = '#ffaa2b';
    else if (hasAny(['青', 'ブルー', 'blue'])) visualsArgs.neonColor = '#2979ff';
    else if (hasAny(['シアン', '水色', 'cyan'])) visualsArgs.neonColor = '#00f0ff';

    if (hasAny(['まぶしく', '強く光', '発光強', 'ネオン強', '派手'])) visualsArgs.bloomStrength = 1.25;
    else if (hasAny(['光を抑', '発光弱', '控えめ'])) visualsArgs.bloomStrength = 0.35;

    if (hasAny(['霧を濃', '霧濃', '濃霧', 'フォグ濃'])) visualsArgs.fogDensity = 0.032;
    else if (hasAny(['霧を薄', '霧な', '晴れ', 'クリア', '見通し'])) visualsArgs.fogDensity = 0.004;

    if (hasAny(['リング速', 'リング早', '高速回転'])) visualsArgs.ringSpeed = 2.8;
    else if (hasAny(['リング止', 'リング遅'])) visualsArgs.ringSpeed = 0.2;

    if (hasAny(['雨を止', '雨止め', '雨オフ', '雨off', '雨を消', '雨なし'])) {
      weatherArgs.rainEnabled = false;
    } else if (hasAny(['大雨', '豪雨', '激しい雨', '雨強'])) {
      weatherArgs.rainEnabled = true;
      weatherArgs.rainSpeed = 2.4;
    } else if (hasAny(['小雨', '弱い雨', '雨を降', '雨オン', '雨on'])) {
      weatherArgs.rainEnabled = true;
      weatherArgs.rainSpeed = hasAny(['小雨', '弱い雨']) ? 0.6 : 1.1;
    }

    if (hasAny(['ドローン停止', 'ドローン止め'])) droneArgs.droneSpeed = 0.0;
    else if (hasAny(['ドローン速', 'ドローン早', 'ドローン高速'])) droneArgs.droneSpeed = 2.4;

    if (hasAny(['スキャンオフ', 'スキャン停止', 'ビーム消'])) droneArgs.scanEnabled = false;
    else if (hasAny(['スキャン', 'ビーム'])) {
      droneArgs.scanEnabled = true;
      droneArgs.scanIntensity = 1.65;
    }

    // 株価ホログラムの表示・レイアウト
    if (hasAny(['株価オフ', '株価を消', '株価非表示', 'ダッシュボードオフ'])) {
      dashboardArgs.enabled = false;
    } else if (hasAny(['株価オン', '株価表示', 'ダッシュボードオン'])) {
      dashboardArgs.enabled = true;
    }

    if (hasAny(['ランキング', '順位', 'ランク', 'rank'])) {
      dashboardArgs.enabled = true;
      dashboardArgs.layout = 'RANK';
    } else if (hasAny(['セクター別', 'セクター表示', '業種別', 'クラスター', 'sector'])) {
      dashboardArgs.enabled = true;
      dashboardArgs.layout = 'SECTOR';
    } else if (hasAny(['オービット', '円形', 'orbit'])) {
      dashboardArgs.enabled = true;
      dashboardArgs.layout = 'ORBIT';
    }

    // 株価フィルタ判定
    if (hasAny(['フィルタ解除', 'フィルター解除', 'フィルタを解除', '全銘柄', '全部表示', 'すべて表示'])) {
      filterArgs.market = 'ALL';
      filterArgs.sector = 'ALL';
      filterArgs.trend = 'ALL';
    } else {
      if (hasAny(['米国株', 'アメリカ株', 'us株', '米国のみ', '米国だけ'])) filterArgs.market = 'US';
      else if (hasAny(['日本株', '国内株', 'jp株', '日本のみ', '日本だけ'])) filterArgs.market = 'JP';

      if (hasAny(['サイバーセキュリティ', 'サイバー関連', 'セキュリティ関連', 'セキュリティ'])) {
        filterArgs.sector = 'サイバーセキュリティ';
      } else if (hasAny(['半導体', 'ai関連', 'ai / 半導体'])) {
        filterArgs.sector = 'AI / 半導体';
      } else if (hasAny(['クラウド', '通信'])) {
        filterArgs.sector = 'クラウド / 通信';
      } else if (hasAny(['エンタメ', 'テック / エンタメ'])) {
        filterArgs.sector = 'テック / エンタメ';
      }

      const wantsTop = hasAny(['一番上が', '最も上が', 'トップ', '上昇トップ', '一番上昇']);
      const wantsBottom = hasAny(['一番下が', '最も下が', 'ワースト', '一番下落']);

      if (!wantsTop && !wantsBottom) {
        if (hasAny(['上がっている', '上昇銘柄', '上昇のみ', 'プラスのみ', 'プラスだけ', '上がって'])) {
          filterArgs.trend = 'UP';
        } else if (hasAny(['下がっている', '下落銘柄', '下落のみ', 'マイナスのみ', 'マイナスだけ', '下がって'])) {
          filterArgs.trend = 'DOWN';
        }
      } else {
        const picked = findTopOrBottomStock(stocks, wantsTop);
        if (picked) {
          calls.push({ name: 'focus_stock', args: { ticker: picked.ticker } });
          reply = wantsTop
            ? `現在の上昇トップ銘柄 ${picked.ticker}（${picked.name} / +${picked.changePct.toFixed(1)}%）へフォーカスしました。`
            : `現在の下落最大銘柄 ${picked.ticker}（${picked.name} / ${picked.changePct.toFixed(1)}%）へフォーカスしました。`;
        }
      }
    }

    // チャート表示モード・種別・期間
    if (hasAny(['チャート拡大', 'チャートを拡大', 'チャートを大きく', 'ワイドチャート', '拡大表示'])) {
      chartArgs.size = 'EXPANDED';
    } else if (hasAny(['小さく戻', 'チャート小さく', 'チャートを小さ', 'コンパクト', 'ミニチャート'])) {
      chartArgs.size = 'COMPACT';
    } else if (hasAny(['チャート戻', 'チャートを戻', '通常サイズ', '標準サイズ', 'サイズを戻'])) {
      chartArgs.size = 'NORMAL';
    }

    if (hasAny(['ローソク足', 'ろうそく足', 'キャンドル', 'candle'])) {
      chartArgs.chartType = 'CANDLE';
    } else if (hasAny(['ラインチャート', 'ライン表示', '折れ線', 'line'])) {
      chartArgs.chartType = 'LINE';
    }

    if (hasAny(['1か月', '1ヶ月', '直近1', '1m'])) {
      chartArgs.range = '1M';
    } else if (hasAny(['3か月', '3ヶ月', '全期間', '3m'])) {
      chartArgs.range = '3M';
    }

    // ウォッチリスト表示管理（HIDE / SHOW / RESET_ALL）
    const matchedCatalogStock = sceneTools.resolveStock?.(text) || null;
    if (hasAny(['すべて再表示', '全部再表示', 'ウォッチリストリセット', '非表示を解除', '非表示解除'])) {
      calls.push({ name: 'manage_watchlist', args: { action: 'RESET_ALL' } });
      handledWatchlist = true;
    } else if (
      matchedCatalogStock &&
      hasAny(['非表示', '隠して', '隠す', '除外', '一旦消'])
    ) {
      calls.push({
        name: 'manage_watchlist',
        args: { action: 'HIDE', ticker: matchedCatalogStock.ticker },
      });
      handledWatchlist = true;
    } else if (
      matchedCatalogStock &&
      hasAny(['再表示', '復活', '表示に戻', '戻して表示'])
    ) {
      calls.push({
        name: 'manage_watchlist',
        args: { action: 'SHOW', ticker: matchedCatalogStock.ticker },
      });
      handledWatchlist = true;
    }

    if (Object.keys(visualsArgs).length > 0) {
      calls.push({ name: 'set_scene_visuals', args: visualsArgs });
    }
    if (Object.keys(weatherArgs).length > 0) {
      calls.push({ name: 'set_weather', args: weatherArgs });
    }
    if (Object.keys(droneArgs).length > 0) {
      calls.push({ name: 'set_drone_behavior', args: droneArgs });
    }
    if (Object.keys(dashboardArgs).length > 0) {
      calls.push({ name: 'set_stock_dashboard', args: dashboardArgs });
    }
    if (Object.keys(filterArgs).length > 0) {
      calls.push({ name: 'filter_stocks', args: filterArgs });
    }

    // 銘柄名・ティッカーの直接指定によるフォーカス（非表示/再表示コマンド時は誤発火させない）
    if (!handledWatchlist && !calls.some((c) => c.name === 'focus_stock')) {
      const matchedStock = matchedCatalogStock || stocks.find(
        (s) =>
          (s.ticker && lower.includes(s.ticker.toLowerCase())) ||
          (s.name && s.name.length >= 2 && lower.includes(s.name.toLowerCase())) ||
          (s.name && lower.includes(s.name.replace(/グループ|株式会社/g, '').toLowerCase()) && s.name.replace(/グループ|株式会社/g, '').length >= 2)
      );
      if (matchedStock) {
        calls.push({ name: 'focus_stock', args: { ticker: matchedStock.ticker } });
      }
    }

    // チャート指定はフォーカス後に適用する
    if (Object.keys(chartArgs).length > 0) {
      calls.push({ name: 'set_chart_view', args: chartArgs });
    }

    if (hasAny(['デッキに降り', 'デッキレベル', 'デッキ上', '一人称', 'deck'])) {
      calls.push({ name: 'set_camera_preset', args: { preset: 'DECK LEVEL' } });
    } else if (hasAny(['ローアングル', '下から', '見上げ', 'low'])) {
      calls.push({ name: 'set_camera_preset', args: { preset: 'LOW ANGLE' } });
    } else if (hasAny(['全体', '俯瞰', 'overview'])) {
      calls.push({ name: 'set_camera_preset', args: { preset: 'OVERVIEW' } });
    }

    if (calls.length === 0) {
      return {
        ok: true,
        mode: 'demo',
        reply:
          'デモモード待機中。「エヌビディアにズームしてチャート拡大」「ラインチャート」「ソフトバンクを非表示」「チャート戻す」「緊急警戒モード」等をお試しください。',
        executedTools: [],
      };
    }
  }

  const executedTools = calls.map((call) => sceneTools.executeToolCall(call.name, call.args));
  return {
    ok: true,
    mode: 'demo',
    reply: reply || buildLocalExecutionSummary(executedTools),
    executedTools,
  };
}

/**
 * Gemini REST API クライアント（Function Calling 複数同時実行 ＋ 未設定時デモモード対応）。
 */
export function createGeminiClient({ sceneTools, defaultModel = DEFAULT_MODEL }) {
  let memoryApiKey = safeGetSession(API_KEY_STORAGE);
  let memoryModel = safeGetSession(MODEL_STORAGE) || defaultModel;

  function getApiKey() {
    return memoryApiKey;
  }

  function setApiKey(key) {
    memoryApiKey = typeof key === 'string' ? key.trim() : '';
    safeSetSession(API_KEY_STORAGE, memoryApiKey);
  }

  function clearApiKey() {
    memoryApiKey = '';
    safeSetSession(API_KEY_STORAGE, '');
  }

  function getModel() {
    return memoryModel || defaultModel;
  }

  function setModel(model) {
    const cleaned = typeof model === 'string' ? model.trim() : '';
    memoryModel = cleaned || defaultModel;
    safeSetSession(MODEL_STORAGE, memoryModel);
  }

  function getMode() {
    return memoryApiKey ? 'live' : 'demo';
  }

  async function requestGenerateContent(apiKey, model, contents) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const catalogSummary = sceneTools.getStockCatalogSummary?.() || '';
    const dynamicInstruction = catalogSummary
      ? `${SYSTEM_INSTRUCTION}\n\n現在空間に展開されている銘柄一覧（ticker | name | market | sector | changePct | status）:\n${catalogSummary}\nユーザーの要望に応じて focus_stock / filter_stocks / set_stock_dashboard / set_chart_view / manage_watchlist も積極的に組み合わせてください。`
      : SYSTEM_INSTRUCTION;

    const body = {
      systemInstruction: {
        parts: [{ text: dynamicInstruction }],
      },
      contents,
      tools: [
        {
          functionDeclarations: sceneTools.declarations,
        },
      ],
      toolConfig: {
        functionCallingConfig: {
          mode: 'AUTO',
        },
      },
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const apiMsg = data?.error?.message || `HTTP ${response.status}`;
      throw new Error(`Gemini API エラー (${response.status}): ${apiMsg}`);
    }

    return data;
  }

  async function sendCommand(userText) {
    const trimmed = typeof userText === 'string' ? userText.trim() : '';
    if (!trimmed) {
      return {
        ok: false,
        mode: getMode(),
        reply: 'コマンドを入力してください。',
        executedTools: [],
      };
    }

    const apiKey = getApiKey();
    if (!apiKey) {
      return runDemoIntentMatcher(trimmed, sceneTools);
    }

    const model = getModel();
    const stateSnapshot = JSON.stringify(sceneTools.getState());
    const userMessage = `現在の空間状態: ${stateSnapshot}\nユーザー指示: ${trimmed}`;
    const initialContents = [{ role: 'user', parts: [{ text: userMessage }] }];

    try {
      const firstData = await requestGenerateContent(apiKey, model, initialContents);
      const candidateContent = firstData?.candidates?.[0]?.content;
      const parts = Array.isArray(candidateContent?.parts) ? candidateContent.parts : [];

      const functionCalls = parts
        .filter((part) => part?.functionCall && typeof part.functionCall.name === 'string')
        .map((part) => part.functionCall);

      if (functionCalls.length === 0) {
        const textReply = extractTextFromParts(parts);
        return {
          ok: true,
          mode: 'live',
          reply: textReply || '管制応答を受信しましたが、パラメータ変更は不要と判断されました。',
          executedTools: [],
        };
      }

      // 1回の応答に含まれる複数 functionCall をすべて順次実行
      const executedTools = functionCalls.map((fc) =>
        sceneTools.executeToolCall(fc.name, fc.args || {})
      );

      let finalText = extractTextFromParts(parts);
      if (!finalText) {
        try {
          const functionResponseParts = executedTools.map((result) => ({
            functionResponse: {
              name: result.name,
              response: {
                ok: result.ok,
                applied: result.applied || {},
                summary: result.summary || result.error || '',
              },
            },
          }));

          const followUpContents = [
            ...initialContents,
            candidateContent,
            { role: 'user', parts: functionResponseParts },
          ];
          const secondData = await requestGenerateContent(apiKey, model, followUpContents);
          const secondParts = secondData?.candidates?.[0]?.content?.parts || [];
          finalText = extractTextFromParts(secondParts);
        } catch {
          // 2往復目の要約取得失敗時はツール実行自体が成功しているためローカル要約で補完
        }
      }

      return {
        ok: true,
        mode: 'live',
        reply: finalText || buildLocalExecutionSummary(executedTools),
        executedTools,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'live',
        reply: err instanceof Error ? err.message : 'Gemini API の呼び出しに失敗しました。',
        executedTools: [],
      };
    }
  }

  return {
    getApiKey,
    setApiKey,
    clearApiKey,
    getModel,
    setModel,
    getMode,
    sendCommand,
  };
}
