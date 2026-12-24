const QUICK_PRESETS = [
  { label: '緊急警戒モード', prompt: '緊急警戒モードにして' },
  { label: '静かな雨の夜', prompt: '静かな雨の夜にして' },
  { label: '米国株ランキング', prompt: '米国株をランキング表示にして' },
  { label: 'チャート拡大', prompt: 'チャートを拡大表示してローソク足にして' },
  { label: 'ラインチャート', prompt: 'ラインチャートに切り替えて' },
  { label: 'チャート戻す', prompt: 'チャートを通常サイズに戻して' },
];

const MODEL_SUGGESTIONS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];
const MAX_LOGS = 2;

function formatToolChips(executedTools = []) {
  const chips = [];
  for (const tool of executedTools) {
    if (!tool || !tool.name) continue;
    const applied = tool.applied && typeof tool.applied === 'object' ? tool.applied : {};
    const pairs = Object.entries(applied).map(([k, v]) => `${k}: ${String(v)}`);
    chips.push({
      ok: Boolean(tool.ok),
      text: pairs.length > 0 ? `${tool.name}(${pairs.join(', ')})` : tool.name,
    });
  }
  return chips;
}

/**
 * SFコマンダーUI（テキスト/音声入力・プリセットチップ・実行ログ・API設定モーダル）を構築する。
 */
export function createAICommanderUI({ geminiClient }) {
  let disposed = false;
  let isBusy = false;
  let isCollapsed = false;
  let isListening = false;
  let recognition = null;
  const logs = [];

  // ============================
  // 1. メインパネル DOM 構築
  // ============================
  const panelEl = document.createElement('section');
  panelEl.className = 'ai-commander';
  panelEl.setAttribute('aria-label', 'AI Commander');

  const headerEl = document.createElement('div');
  headerEl.className = 'ai-header';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'ai-title-group';

  const dotEl = document.createElement('span');
  dotEl.className = 'ai-dot';
  dotEl.setAttribute('aria-hidden', 'true');

  const titleEl = document.createElement('span');
  titleEl.className = 'ai-title';
  titleEl.textContent = 'AI COMMANDER';

  const modeBadgeEl = document.createElement('span');
  modeBadgeEl.className = 'ai-mode-badge';

  titleGroup.append(dotEl, titleEl, modeBadgeEl);

  const headerActions = document.createElement('div');
  headerActions.className = 'ai-header-actions';

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'ai-icon-btn';
  settingsBtn.title = 'Gemini API 設定';
  settingsBtn.setAttribute('aria-label', 'Gemini API 設定を開く');
  settingsBtn.textContent = '⚙';

  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'ai-icon-btn';
  collapseBtn.title = 'パネルを折りたたむ';
  collapseBtn.setAttribute('aria-label', 'パネルを折りたたむ');
  collapseBtn.setAttribute('aria-expanded', 'true');
  collapseBtn.textContent = '−';

  headerActions.append(settingsBtn, collapseBtn);
  headerEl.append(titleGroup, headerActions);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'ai-body';

  // プリセット指示チップ
  const chipsRow = document.createElement('div');
  chipsRow.className = 'ai-chips';

  for (const preset of QUICK_PRESETS) {
    const chipBtn = document.createElement('button');
    chipBtn.type = 'button';
    chipBtn.className = 'ai-chip';
    chipBtn.textContent = preset.label;
    chipBtn.addEventListener('click', () => {
      if (isBusy || disposed) return;
      inputEl.value = preset.prompt;
      submitPrompt(preset.prompt);
    });
    chipsRow.appendChild(chipBtn);
  }

  // 入力フォーム
  const formEl = document.createElement('form');
  formEl.className = 'ai-form';

  const inputEl = document.createElement('input');
  inputEl.type = 'text';
  inputEl.className = 'ai-input';
  inputEl.placeholder = '自然言語で指示（例: 緊急警戒モードにして / 紫の霧を濃くして）';
  inputEl.setAttribute('aria-label', 'AIコマンダー指示入力');

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition || null
      : null;

  let micBtn = null;
  if (SpeechRecognitionCtor) {
    micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'ai-mic-btn';
    micBtn.title = '音声入力 (日本語)';
    micBtn.setAttribute('aria-label', '音声入力を開始');
    micBtn.textContent = '🎤';
    micBtn.addEventListener('click', toggleVoiceInput);
  }

  const sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.className = 'ai-send-btn';
  sendBtn.textContent = '送信';

  formEl.append(inputEl);
  if (micBtn) formEl.append(micBtn);
  formEl.append(sendBtn);

  // 実行ログ表示エリア
  const logListEl = document.createElement('div');
  logListEl.className = 'ai-log-list';
  logListEl.setAttribute('aria-live', 'polite');

  bodyEl.append(chipsRow, formEl, logListEl);
  panelEl.append(headerEl, bodyEl);
  document.body.appendChild(panelEl);

  // ============================
  // 2. API設定モーダル DOM 構築
  // ============================
  const backdropEl = document.createElement('div');
  backdropEl.className = 'ai-settings-backdrop';
  backdropEl.hidden = true;

  const modalEl = document.createElement('div');
  modalEl.className = 'ai-settings-modal';
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.setAttribute('aria-labelledby', 'ai-settings-title');

  const modalHeader = document.createElement('div');
  modalHeader.className = 'ai-modal-header';

  const modalTitle = document.createElement('h2');
  modalTitle.id = 'ai-settings-title';
  modalTitle.className = 'ai-modal-title';
  modalTitle.textContent = 'CYBER COMMANDER // API SETTINGS';

  const modalCloseBtn = document.createElement('button');
  modalCloseBtn.type = 'button';
  modalCloseBtn.className = 'ai-icon-btn';
  modalCloseBtn.setAttribute('aria-label', '設定を閉じる');
  modalCloseBtn.textContent = '✕';

  modalHeader.append(modalTitle, modalCloseBtn);

  const modalStatusRow = document.createElement('div');
  modalStatusRow.className = 'ai-modal-status-row';

  const modalStatusLabel = document.createElement('span');
  modalStatusLabel.className = 'ai-modal-label';
  modalStatusLabel.textContent = '現在の稼働モード:';

  const modalModeBadge = document.createElement('span');
  modalModeBadge.className = 'ai-mode-badge';

  modalStatusRow.append(modalStatusLabel, modalModeBadge);

  const keyGroup = document.createElement('div');
  keyGroup.className = 'ai-modal-field';

  const keyLabel = document.createElement('label');
  keyLabel.className = 'ai-modal-label';
  keyLabel.htmlFor = 'ai-api-key-input';
  keyLabel.textContent = 'Gemini API Key';

  const keyInputRow = document.createElement('div');
  keyInputRow.className = 'ai-modal-input-row';

  const apiKeyInput = document.createElement('input');
  apiKeyInput.id = 'ai-api-key-input';
  apiKeyInput.type = 'password';
  apiKeyInput.className = 'ai-modal-input';
  apiKeyInput.placeholder = 'AIza...';
  apiKeyInput.autocomplete = 'off';

  const toggleKeyVisBtn = document.createElement('button');
  toggleKeyVisBtn.type = 'button';
  toggleKeyVisBtn.className = 'ai-secondary-btn';
  toggleKeyVisBtn.textContent = '表示';
  toggleKeyVisBtn.addEventListener('click', () => {
    const isHidden = apiKeyInput.type === 'password';
    apiKeyInput.type = isHidden ? 'text' : 'password';
    toggleKeyVisBtn.textContent = isHidden ? '隠す' : '表示';
  });

  keyInputRow.append(apiKeyInput, toggleKeyVisBtn);
  keyGroup.append(keyLabel, keyInputRow);

  const modelGroup = document.createElement('div');
  modelGroup.className = 'ai-modal-field';

  const modelLabel = document.createElement('label');
  modelLabel.className = 'ai-modal-label';
  modelLabel.htmlFor = 'ai-model-input';
  modelLabel.textContent = 'モデル名';

  const modelListId = 'ai-gemini-model-list';
  const modelDatalist = document.createElement('datalist');
  modelDatalist.id = modelListId;
  for (const name of MODEL_SUGGESTIONS) {
    const opt = document.createElement('option');
    opt.value = name;
    modelDatalist.appendChild(opt);
  }

  const modelInput = document.createElement('input');
  modelInput.id = 'ai-model-input';
  modelInput.type = 'text';
  modelInput.className = 'ai-modal-input';
  modelInput.setAttribute('list', modelListId);
  modelInput.placeholder = 'gemini-2.5-flash';

  modelGroup.append(modelLabel, modelInput, modelDatalist);

  const securityNote = document.createElement('p');
  securityNote.className = 'ai-modal-note';
  securityNote.textContent =
    'キーはブラウザ内（sessionStorage）のみで使用されサーバーには送信されません。タブを閉じると自動消去されます。';

  const modalFooter = document.createElement('div');
  modalFooter.className = 'ai-modal-footer';

  const deleteKeyBtn = document.createElement('button');
  deleteKeyBtn.type = 'button';
  deleteKeyBtn.className = 'ai-danger-btn';
  deleteKeyBtn.textContent = 'キーを削除';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'ai-primary-btn';
  saveBtn.textContent = '保存して適用';

  modalFooter.append(deleteKeyBtn, saveBtn);
  modalEl.append(modalHeader, modalStatusRow, keyGroup, modelGroup, securityNote, modalFooter);
  backdropEl.appendChild(modalEl);
  document.body.appendChild(backdropEl);

  // ============================
  // 3. 状態・描画同期
  // ============================
  function syncModeBadges() {
    const isLive = geminiClient.getMode() === 'live';
    const text = isLive ? 'GEMINI LIVE' : 'DEMO MODE';

    for (const badge of [modeBadgeEl, modalModeBadge]) {
      badge.textContent = text;
      badge.classList.toggle('is-live', isLive);
      badge.classList.toggle('is-demo', !isLive);
    }
  }

  function renderLogs() {
    if (logs.length === 0) {
      logListEl.innerHTML = '';
      logListEl.classList.remove('is-visible');
      return;
    }

    logListEl.classList.add('is-visible');
    logListEl.innerHTML = '';

    for (const entry of logs) {
      const item = document.createElement('div');
      item.className = `ai-log-item ${entry.ok ? '' : 'is-error'}`.trim();

      const replyEl = document.createElement('div');
      replyEl.className = 'ai-log-reply';
      replyEl.textContent = entry.reply;
      item.appendChild(replyEl);

      if (entry.chips.length > 0) {
        const chipsWrap = document.createElement('div');
        chipsWrap.className = 'ai-tool-chips';
        for (const chip of entry.chips) {
          const span = document.createElement('span');
          span.className = `ai-tool-chip ${chip.ok ? '' : 'is-error'}`.trim();
          span.textContent = chip.text;
          chipsWrap.appendChild(span);
        }
        item.appendChild(chipsWrap);
      }

      logListEl.appendChild(item);
    }
  }

  function pushLog({ ok, reply, executedTools = [] }) {
    logs.unshift({
      ok: Boolean(ok),
      reply,
      chips: formatToolChips(executedTools),
    });
    if (logs.length > MAX_LOGS) {
      logs.length = MAX_LOGS;
    }
    renderLogs();
  }

  function setBusy(busy) {
    isBusy = busy;
    sendBtn.disabled = busy;
    inputEl.disabled = busy;
    sendBtn.textContent = busy ? '通信中...' : '送信';
    if (micBtn) micBtn.disabled = busy;
  }

  async function submitPrompt(rawText) {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text || isBusy || disposed) return;

    if (isCollapsed) {
      setCollapsed(false);
    }

    setBusy(true);
    try {
      const result = await geminiClient.sendCommand(text);
      if (disposed) return;
      pushLog(result);
      syncModeBadges();
      if (result.ok) {
        inputEl.value = '';
      }
    } catch (err) {
      if (!disposed) {
        pushLog({
          ok: false,
          reply: err instanceof Error ? err.message : 'コマンド処理に失敗しました。',
          executedTools: [],
        });
      }
    } finally {
      if (!disposed) {
        setBusy(false);
      }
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

  function stopVoiceInput() {
    if (recognition && isListening) {
      try {
        recognition.stop();
      } catch {
        // 停止済みエラーは無視
      }
    }
    isListening = false;
    if (micBtn) {
      micBtn.classList.remove('is-listening');
      micBtn.setAttribute('aria-label', '音声入力を開始');
    }
  }

  function toggleVoiceInput() {
    if (!SpeechRecognitionCtor || isBusy || disposed) return;

    if (isListening) {
      stopVoiceInput();
      return;
    }

    try {
      recognition = new SpeechRecognitionCtor();
      recognition.lang = 'ja-JP';
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalTranscript = '';

      recognition.onstart = () => {
        if (disposed) return;
        isListening = true;
        micBtn?.classList.add('is-listening');
        micBtn?.setAttribute('aria-label', '音声入力を停止');
      };

      recognition.onresult = (event) => {
        if (disposed) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const part = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += part;
          } else {
            interim += part;
          }
        }
        inputEl.value = (finalTranscript || interim).trim();
      };

      recognition.onerror = (event) => {
        if (disposed) return;
        stopVoiceInput();
        const reason =
          event.error === 'not-allowed'
            ? 'マイクの使用が許可されていません。ブラウザ権限をご確認ください。'
            : `音声認識エラー: ${event.error}`;
        pushLog({ ok: false, reply: reason, executedTools: [] });
      };

      recognition.onend = () => {
        const captured = (finalTranscript || inputEl.value).trim();
        stopVoiceInput();
        if (!disposed && captured) {
          submitPrompt(captured);
        }
      };

      recognition.start();
    } catch {
      stopVoiceInput();
      pushLog({ ok: false, reply: '音声入力を開始できませんでした。', executedTools: [] });
    }
  }

  function openSettingsModal() {
    apiKeyInput.value = geminiClient.getApiKey();
    modelInput.value = geminiClient.getModel();
    apiKeyInput.type = 'password';
    toggleKeyVisBtn.textContent = '表示';
    syncModeBadges();
    backdropEl.hidden = false;
    apiKeyInput.focus();
  }

  function closeSettingsModal() {
    backdropEl.hidden = true;
  }

  // イベント登録
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    submitPrompt(inputEl.value);
  });

  collapseBtn.addEventListener('click', () => {
    setCollapsed(!isCollapsed);
  });

  settingsBtn.addEventListener('click', openSettingsModal);
  modalCloseBtn.addEventListener('click', closeSettingsModal);

  backdropEl.addEventListener('click', (e) => {
    if (e.target === backdropEl) {
      closeSettingsModal();
    }
  });

  saveBtn.addEventListener('click', () => {
    geminiClient.setApiKey(apiKeyInput.value);
    geminiClient.setModel(modelInput.value);
    syncModeBadges();
    closeSettingsModal();
    pushLog({
      ok: true,
      reply:
        geminiClient.getMode() === 'live'
          ? `GEMINI LIVE モードへ切替えました（モデル: ${geminiClient.getModel()}）。`
          : 'DEMO MODE へ切替えました。',
      executedTools: [],
    });
  });

  deleteKeyBtn.addEventListener('click', () => {
    geminiClient.clearApiKey();
    apiKeyInput.value = '';
    syncModeBadges();
    pushLog({
      ok: true,
      reply: 'API キーを削除し、DEMO MODE に戻りました。',
      executedTools: [],
    });
  });

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && !backdropEl.hidden) {
      closeSettingsModal();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  syncModeBadges();

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopVoiceInput();
    window.removeEventListener('keydown', onKeyDown);
    panelEl.remove();
    backdropEl.remove();
  }

  return {
    dispose,
  };
}
