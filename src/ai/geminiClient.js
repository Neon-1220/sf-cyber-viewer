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
    return t.name;
  });
  return `了解。${labels.join('・')}のシーケンスを更新しました。`;
}

function runDemoIntentMatcher(userText, sceneTools) {
  const text = userText.trim();
  const lower = text.toLowerCase();
  const calls = [];
  let reply = '';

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
      { name: 'set_camera_preset', args: { preset: 'OVERVIEW' } }
    );
    reply = '全システムを標準ステータス（シアン基準・OVERVIEW）へ初期化しました。';
  } else {
    // 個別・複合キーワードによる柔軟なフォールバック解釈
    const visualsArgs = {};
    const weatherArgs = {};
    const droneArgs = {};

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

    if (Object.keys(visualsArgs).length > 0) {
      calls.push({ name: 'set_scene_visuals', args: visualsArgs });
    }
    if (Object.keys(weatherArgs).length > 0) {
      calls.push({ name: 'set_weather', args: weatherArgs });
    }
    if (Object.keys(droneArgs).length > 0) {
      calls.push({ name: 'set_drone_behavior', args: droneArgs });
    }

    if (hasAny(['デッキに降り', 'デッキレベル', 'デッキ上', '一人称', 'deck'])) {
      calls.push({ name: 'set_camera_preset', args: { preset: 'DECK LEVEL' } });
    } else if (hasAny(['ローアングル', '下から', '見上げ', 'low'])) {
      calls.push({ name: 'set_camera_preset', args: { preset: 'LOW ANGLE' } });
    } else if (hasAny(['全体', '俯瞰', '戻', 'overview'])) {
      calls.push({ name: 'set_camera_preset', args: { preset: 'OVERVIEW' } });
    }

    if (calls.length === 0) {
      return {
        ok: true,
        mode: 'demo',
        reply:
          'デモモード待機中。「緊急警戒モード」「静かな雨の夜」「デッキに降りる」「デフォルトに戻す」等の指示をお試しください（設定⚙から Gemini API キー登録で自由な自然言語操作が有効になります）。',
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
    const body = {
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }],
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
