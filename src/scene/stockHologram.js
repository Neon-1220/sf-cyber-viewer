import * as THREE from 'three';

const UP_COLOR = 0x00e4be;
const DOWN_COLOR = 0xff3370;
const SECTOR_GUIDE_COLOR = 0x3bc9db;

const LAYOUT_MODES = ['ORBIT', 'SECTOR', 'RANK'];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeLayout(mode) {
  if (typeof mode !== 'string') return null;
  const upper = mode.trim().toUpperCase();
  if (upper === 'ORBIT' || upper === 'CIRCLE') return 'ORBIT';
  if (upper === 'SECTOR' || upper === 'CLUSTER') return 'SECTOR';
  if (upper === 'RANK' || upper === 'RANKING' || upper === 'BAR') return 'RANK';
  return null;
}

function normalizeMarket(value) {
  if (typeof value !== 'string') return 'ALL';
  const upper = value.trim().toUpperCase();
  if (upper === 'US' || upper === 'JP') return upper;
  return 'ALL';
}

function normalizeTrend(value) {
  if (typeof value !== 'string') return 'ALL';
  const upper = value.trim().toUpperCase();
  if (upper === 'UP' || upper === 'DOWN') return upper;
  return 'ALL';
}

function normalizeSector(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') return '';
  return trimmed;
}

function formatChangePct(value) {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const sign = num >= 0 ? '+' : '';
  return `${sign}${num.toFixed(1)}%`;
}

function createLabelTexture(stock) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const isUp = Number(stock.changePct) >= 0;
  // UnrealBloomPass (threshold: 0.62) での白飛びを防ぐため、明度・彩度を抑制した配色を使用
  const bgFill = 'rgba(5, 15, 34, 0.86)';
  const borderColor = isUp ? 'rgba(64, 178, 150, 0.72)' : 'rgba(196, 82, 118, 0.72)';
  const tickerColor = '#9ed4e2';
  const pctColor = isUp ? '#52ce9f' : '#d65d82';

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 角丸背景カード
  const r = 14;
  const x = 6;
  const y = 8;
  const w = canvas.width - 12;
  const h = canvas.height - 16;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fillStyle = bgFill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  // 左アクセントバー
  ctx.fillStyle = borderColor;
  ctx.fillRect(x + 12, y + 18, 5, h - 36);

  // ティッカー
  ctx.fillStyle = tickerColor;
  ctx.font = 'bold 34px "Segoe UI", "Cascadia Mono", Consolas, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(String(stock.ticker || ''), 34, 42);

  // 市場タグ
  ctx.fillStyle = 'rgba(140, 188, 206, 0.78)';
  ctx.font = '600 18px "Segoe UI", Consolas, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(stock.market || ''), canvas.width - 24, 38);

  // 騰落率
  ctx.fillStyle = pctColor;
  ctx.font = 'bold 30px "Cascadia Mono", Consolas, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(formatChangePct(stock.changePct), 34, 78);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function normalizeStockItem(raw, index = 0) {
  const ticker = String(raw?.ticker ?? `STK${index + 1}`).trim();
  const market = String(raw?.market ?? 'US').trim().toUpperCase() === 'JP' ? 'JP' : 'US';
  const currency =
    String(raw?.currency ?? (market === 'JP' ? 'JPY' : 'USD')).trim().toUpperCase() === 'JPY'
      ? 'JPY'
      : 'USD';

  const parseOptionalNumber = (value) => {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
      return null;
    }
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  };

  return {
    ticker,
    symbol: String(raw?.symbol ?? (market === 'JP' ? `${ticker}.T` : ticker)).trim(),
    name: String(raw?.name ?? ticker).trim(),
    market,
    sector: String(raw?.sector ?? 'その他').trim() || 'その他',
    price: Number.isFinite(Number(raw?.price)) ? Number(raw.price) : 0,
    currency,
    changePct: Number.isFinite(Number(raw?.changePct)) ? Number(raw.changePct) : 0,
    weight: clamp(Number.isFinite(Number(raw?.weight)) ? Number(raw.weight) : 5, 1, 10),
    per: parseOptionalNumber(raw?.per),
    dividendYield: parseOptionalNumber(raw?.dividendYield),
    memo: String(raw?.memo ?? '').trim(),
    history: Array.isArray(raw?.history) ? raw.history : [],
    isCustom: Boolean(raw?.isCustom),
  };
}

function matchesFilter(stock, filter) {
  if (filter.market !== 'ALL' && stock.market !== filter.market) {
    return false;
  }
  if (filter.trend === 'UP' && stock.changePct < 0) {
    return false;
  }
  if (filter.trend === 'DOWN' && stock.changePct >= 0) {
    return false;
  }
  if (filter.sector) {
    const query = filter.sector.toLowerCase();
    if (!stock.sector.toLowerCase().includes(query)) {
      return false;
    }
  }
  return true;
}

/**
 * 3D株価ホログラムダッシュボード空間を構築する。
 */
export function createStockHologram(scene, options = {}) {
  const {
    camera = null,
    renderer = null,
    initialStocks = [],
    onSelectStock = null,
    onStateChange = null,
    onFocusRequest = null,
  } = options;

  let enabled = Boolean(options.enabled ?? true);
  let layout = normalizeLayout(options.layout) ?? 'ORBIT';
  let filter = { market: 'ALL', sector: '', trend: 'ALL' };
  let stocks = [];
  let nodes = [];
  let hitTargets = [];
  let selectedTicker = null;
  let hoveredTicker = null;
  let disposed = false;

  const rootGroup = new THREE.Group();
  rootGroup.name = 'StockHologramRoot';
  rootGroup.visible = enabled;
  scene.add(rootGroup);

  const guideLinesGroup = new THREE.Group();
  guideLinesGroup.name = 'StockSectorGuides';
  rootGroup.add(guideLinesGroup);

  let sectorGuideLines = null;

  // 共有ジオメトリ
  const coreGeo = new THREE.OctahedronGeometry(0.36, 0);
  const ringGeo = new THREE.TorusGeometry(0.58, 0.025, 10, 36);
  const selectRingGeo = new THREE.TorusGeometry(0.8, 0.022, 8, 36);
  const barGeo = new THREE.CylinderGeometry(0.14, 0.14, 1, 8);
  const baseDotGeo = new THREE.CircleGeometry(0.14, 16);

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const pointerDownPos = { x: 0, y: 0, active: false };
  const tempCamOffset = new THREE.Vector3();
  const tempFocusPos = new THREE.Vector3();
  const tempTargetPos = new THREE.Vector3();

  function emitStateChange() {
    onStateChange?.(getState());
  }

  function clearSectorGuides() {
    if (sectorGuideLines) {
      guideLinesGroup.remove(sectorGuideLines);
      sectorGuideLines.geometry.dispose();
      sectorGuideLines.material.dispose();
      sectorGuideLines = null;
    }
  }

  function disposeNodes() {
    clearSectorGuides();
    for (const node of nodes) {
      rootGroup.remove(node.holder);
      rootGroup.remove(node.dropLine);
      rootGroup.remove(node.rankBar);
      rootGroup.remove(node.baseDot);

      node.coreMat.dispose();
      node.ringMat.dispose();
      node.selectRingMat.dispose();
      node.dropLineGeo.dispose();
      node.dropLineMat.dispose();
      node.rankBarMat.dispose();
      node.baseDotMat.dispose();
      if (node.labelTexture) node.labelTexture.dispose();
      node.labelMat.dispose();
    }
    nodes = [];
    hitTargets = [];
  }

  function computeLayoutTargets() {
    clearSectorGuides();
    const count = nodes.length;
    if (count === 0) return;

    if (layout === 'ORBIT') {
      const radius = count <= 10 ? 6.4 : 7.0;
      for (let i = 0; i < count; i++) {
        const node = nodes[i];
        const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        const y = clamp(2.5 + node.stock.changePct * 0.42, 0.9, 5.4);
        node.targetPos.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      }
      return;
    }

    if (layout === 'SECTOR') {
      const sectorGroups = new Map();
      for (const node of nodes) {
        const key = node.stock.sector || 'その他';
        if (!sectorGroups.has(key)) {
          sectorGroups.set(key, []);
        }
        sectorGroups.get(key).push(node);
      }

      const sectorEntries = Array.from(sectorGroups.entries());
      const clusterRadius = sectorEntries.length <= 2 ? 5.6 : 7.4;
      const linePositions = [];

      sectorEntries.forEach(([, groupNodes], sIdx) => {
        const clusterAngle = (sIdx / sectorEntries.length) * Math.PI * 2 - Math.PI / 4;
        const cx = Math.cos(clusterAngle) * clusterRadius;
        const cz = Math.sin(clusterAngle) * clusterRadius;
        const subRadius = groupNodes.length === 1 ? 0 : Math.min(2.0, 1.35 + groupNodes.length * 0.16);

        groupNodes.forEach((node, idx) => {
          const subAngle = (idx / groupNodes.length) * Math.PI * 2 + clusterAngle;
          const x = cx + Math.cos(subAngle) * subRadius;
          const z = cz + Math.sin(subAngle) * subRadius;
          const y = clamp(2.4 + node.stock.changePct * 0.42, 0.95, 5.3);
          node.targetPos.set(x, y, z);
        });

        // 同セクター同士を薄いガイドラインで接続
        for (let a = 0; a < groupNodes.length; a++) {
          for (let b = a + 1; b < groupNodes.length; b++) {
            const pA = groupNodes[a].targetPos;
            const pB = groupNodes[b].targetPos;
            linePositions.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
          }
        }
      });

      if (linePositions.length > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
        const mat = new THREE.LineBasicMaterial({
          color: SECTOR_GUIDE_COLOR,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        sectorGuideLines = new THREE.LineSegments(geo, mat);
        guideLinesGroup.add(sectorGuideLines);
      }
      return;
    }

    // RANK: changePct 降順に横一列の3D階段バー状へ整列
    const sorted = [...nodes].sort((a, b) => b.stock.changePct - a.stock.changePct);
    const totalWidth = Math.min(20.0, Math.max(8.0, (count - 1) * 1.9));
    const startX = -totalWidth * 0.5;
    const stepX = count > 1 ? totalWidth / (count - 1) : 0;

    sorted.forEach((node, rankIdx) => {
      const t = count > 1 ? 1 - rankIdx / (count - 1) : 0.5;
      const x = startX + rankIdx * stepX;
      const y = 1.0 + t * 4.2;
      const z = -4.2;
      node.targetPos.set(x, y, z);
    });
  }

  function updateNodeVisualTargets() {
    for (const node of nodes) {
      const isMatch = matchesFilter(node.stock, filter);
      const isSelected = selectedTicker === node.stock.ticker;
      const isHovered = hoveredTicker === node.stock.ticker;

      node.isMatch = isMatch;
      node.targetOpacity = isMatch ? 1.0 : 0.16;

      let scaleFactor = isMatch ? 1.0 : 0.56;
      if (isHovered) scaleFactor *= 1.18;
      if (isSelected) scaleFactor *= 1.15;
      node.targetScale = node.baseScale * scaleFactor;
      node.selectRing.visible = isSelected;
    }
  }

  function buildNodes(stockList, snapPositions = false) {
    disposeNodes();
    stocks = stockList.map((raw, idx) => normalizeStockItem(raw, idx));

    nodes = stocks.map((stock, idx) => {
      const isUp = stock.changePct >= 0;
      const colorHex = isUp ? UP_COLOR : DOWN_COLOR;
      const baseScale = 0.72 + ((stock.weight - 1) / 9) * 0.65;

      const holder = new THREE.Group();
      holder.userData.ticker = stock.ticker;

      const coreMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 1.05,
        roughness: 0.25,
        metalness: 0.35,
        transparent: true,
        opacity: 1.0,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.userData.ticker = stock.ticker;
      holder.add(core);
      hitTargets.push(core);

      const ringMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI * 0.42;
      ring.userData.ticker = stock.ticker;
      holder.add(ring);

      const selectRingMat = new THREE.MeshBasicMaterial({
        color: isUp ? 0x6ef7df : 0xff6b9d,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      });
      const selectRing = new THREE.Mesh(selectRingGeo, selectRingMat);
      selectRing.rotation.x = Math.PI / 2;
      selectRing.visible = false;
      holder.add(selectRing);

      const labelTexture = createLabelTexture(stock);
      const labelMat = new THREE.SpriteMaterial({
        map: labelTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.96,
      });
      const labelSprite = new THREE.Sprite(labelMat);
      labelSprite.position.set(0, 1.05, 0);
      labelSprite.scale.set(2.05, 0.72, 1);
      labelSprite.userData.ticker = stock.ticker;
      holder.add(labelSprite);
      hitTargets.push(labelSprite);

      // デッキ面 (Y=0) への垂直ドロップライン
      const dropLineGeo = new THREE.BufferGeometry();
      dropLineGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3));
      const dropLineMat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const dropLine = new THREE.Line(dropLineGeo, dropLineMat);
      dropLine.frustumCulled = false;

      // RANKモード用の半透明3D階段バー
      const rankBarMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const rankBar = new THREE.Mesh(barGeo, rankBarMat);
      rankBar.visible = layout === 'RANK';

      // 床面着弾ドット
      const baseDotMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const baseDot = new THREE.Mesh(baseDotGeo, baseDotMat);
      baseDot.rotation.x = -Math.PI / 2;
      baseDot.position.y = 0.025;

      rootGroup.add(holder, dropLine, rankBar, baseDot);

      return {
        stock,
        index: idx,
        baseScale,
        holder,
        core,
        coreMat,
        ring,
        ringMat,
        selectRing,
        selectRingMat,
        labelSprite,
        labelTexture,
        labelMat,
        dropLine,
        dropLineGeo,
        dropLineMat,
        rankBar,
        rankBarMat,
        baseDot,
        baseDotMat,
        targetPos: new THREE.Vector3(),
        currentPos: new THREE.Vector3(),
        targetScale: baseScale,
        currentScale: baseScale,
        targetOpacity: 1.0,
        currentOpacity: 1.0,
        isMatch: true,
        phase: idx * 0.75,
      };
    });

    computeLayoutTargets();

    for (const node of nodes) {
      if (snapPositions) {
        node.currentPos.copy(node.targetPos);
        node.holder.position.copy(node.targetPos);
      } else {
        node.currentPos.set(0, 1.5, 0);
        node.holder.position.copy(node.currentPos);
      }
      syncNodeGeometry(node, node.currentPos);
    }

    if (selectedTicker && !nodes.some((n) => n.stock.ticker === selectedTicker)) {
      selectedTicker = null;
    }

    updateNodeVisualTargets();
    emitStateChange();
  }

  function syncNodeGeometry(node, pos) {
    const linePos = node.dropLineGeo.attributes.position;
    linePos.setXYZ(0, pos.x, 0.025, pos.z);
    linePos.setXYZ(1, pos.x, pos.y, pos.z);
    linePos.needsUpdate = true;

    node.baseDot.position.set(pos.x, 0.025, pos.z);

    const barVisible = layout === 'RANK';
    node.rankBar.visible = barVisible;
    if (barVisible) {
      const barHeight = Math.max(pos.y, 0.1);
      node.rankBar.position.set(pos.x, barHeight * 0.5, pos.z);
      node.rankBar.scale.set(node.currentScale, barHeight, node.currentScale);
    }
  }

  function findNodeByQuery(query) {
    if (typeof query !== 'string') return null;
    const raw = query.trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();

    // 1. ティッカー完全一致
    let found = nodes.find((n) => n.stock.ticker.toLowerCase() === lower);
    if (found) return found;

    // 2. ティッカー部分一致
    found = nodes.find((n) => n.stock.ticker.toLowerCase().includes(lower));
    if (found) return found;

    // 3. 銘柄名の部分一致（日英・大小不問）
    found = nodes.find((n) => n.stock.name.toLowerCase().includes(lower));
    if (found) return found;

    // 4. 逆方向部分一致（「ソニーグループを見せて」等の文字列から銘柄名検出）
    found = nodes.find(
      (n) => lower.includes(n.stock.ticker.toLowerCase()) || lower.includes(n.stock.name.toLowerCase())
    );
    return found || null;
  }

  function requestFocusOnNode(node) {
    if (!node || !onFocusRequest) return;
    tempTargetPos.copy(node.targetPos);

    if (layout === 'RANK') {
      tempFocusPos.set(tempTargetPos.x * 0.9, Math.max(tempTargetPos.y + 1.0, 2.0), tempTargetPos.z + 5.6);
    } else if (camera) {
      tempCamOffset.set(tempTargetPos.x, 0, tempTargetPos.z);
      if (tempCamOffset.lengthSq() < 0.01) {
        tempCamOffset.set(0, 0, 1);
      } else {
        tempCamOffset.normalize();
      }
      tempFocusPos.copy(tempTargetPos).addScaledVector(tempCamOffset, 4.9);
      tempFocusPos.y = Math.max(tempTargetPos.y + 1.15, 1.8);
    } else {
      tempFocusPos.set(tempTargetPos.x + 3.8, tempTargetPos.y + 1.3, tempTargetPos.z + 3.8);
    }

    onFocusRequest(tempFocusPos.clone(), tempTargetPos.clone());
  }

  function selectStockByTicker(ticker, shouldFocus = true) {
    const node = ticker ? findNodeByQuery(ticker) : null;
    if (!node) {
      selectedTicker = null;
      updateNodeVisualTargets();
      onSelectStock?.(null);
      emitStateChange();
      return null;
    }

    if (!enabled) {
      enabled = true;
      rootGroup.visible = true;
    }

    selectedTicker = node.stock.ticker;
    updateNodeVisualTargets();
    if (shouldFocus) {
      requestFocusOnNode(node);
    }
    onSelectStock?.(node.stock);
    emitStateChange();
    return node.stock;
  }

  function focusStock(query) {
    const node = findNodeByQuery(query);
    if (!node) return null;
    return selectStockByTicker(node.stock.ticker, true);
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
    rootGroup.visible = enabled;
    if (!enabled) {
      hoveredTicker = null;
      if (renderer?.domElement) {
        renderer.domElement.style.cursor = '';
      }
    }
    emitStateChange();
  }

  function setLayout(mode) {
    const normalized = normalizeLayout(mode);
    if (!normalized) return false;
    layout = normalized;
    computeLayoutTargets();
    updateNodeVisualTargets();
    emitStateChange();
    return true;
  }

  function applyFilter(criteria = {}) {
    const next = { ...filter };
    if (criteria.market !== undefined) next.market = normalizeMarket(criteria.market);
    if (criteria.sector !== undefined) next.sector = normalizeSector(criteria.sector);
    if (criteria.trend !== undefined) next.trend = normalizeTrend(criteria.trend);
    filter = next;
    updateNodeVisualTargets();
    emitStateChange();
    return getMatchedCount();
  }

  function resetFilter() {
    filter = { market: 'ALL', sector: '', trend: 'ALL' };
    updateNodeVisualTargets();
    emitStateChange();
  }

  function getMatchedCount() {
    let count = 0;
    for (const node of nodes) {
      if (matchesFilter(node.stock, filter)) count++;
    }
    return count;
  }

  function getSelectedStock() {
    if (!selectedTicker) return null;
    const node = nodes.find((n) => n.stock.ticker === selectedTicker);
    return node ? node.stock : null;
  }

  function getStocks() {
    return stocks.map((s) => ({ ...s }));
  }

  function getState() {
    return {
      enabled,
      layout,
      filter: { ...filter },
      totalCount: stocks.length,
      matchedCount: getMatchedCount(),
      selectedStock: getSelectedStock(),
      stocks: getStocks(),
    };
  }

  // Raycasting（ホバー拡大＆クリック選択）
  function pickTicker(clientX, clientY) {
    if (!enabled || !camera || !renderer?.domElement || hitTargets.length === 0) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;

    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (hits.length === 0) return null;
    return hits[0].object.userData?.ticker ?? null;
  }

  function onPointerMove(event) {
    if (disposed || !enabled) return;
    const hitTicker = pickTicker(event.clientX, event.clientY);
    if (hitTicker !== hoveredTicker) {
      hoveredTicker = hitTicker;
      updateNodeVisualTargets();
      if (renderer?.domElement) {
        renderer.domElement.style.cursor = hitTicker ? 'pointer' : '';
      }
    }
  }

  function onPointerDown(event) {
    if (disposed || !enabled || event.button !== 0) return;
    pointerDownPos.x = event.clientX;
    pointerDownPos.y = event.clientY;
    pointerDownPos.active = true;
  }

  function onPointerUp(event) {
    if (disposed || !enabled || !pointerDownPos.active) return;
    pointerDownPos.active = false;
    const dist = Math.hypot(event.clientX - pointerDownPos.x, event.clientY - pointerDownPos.y);
    if (dist > 6) return; // カメラドラッグ操作は選択として扱わない

    const hitTicker = pickTicker(event.clientX, event.clientY);
    if (hitTicker) {
      selectStockByTicker(hitTicker, true);
    }
  }

  if (renderer?.domElement) {
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
  }

  function update(elapsed, delta) {
    if (disposed || !enabled) return;
    const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0.016;
    const lerpAlpha = 1 - Math.exp(-5.0 * dt);

    for (const node of nodes) {
      node.currentPos.lerp(node.targetPos, lerpAlpha);
      const bobY = Math.sin(elapsed * 1.45 + node.phase) * 0.08;
      node.holder.position.set(node.currentPos.x, node.currentPos.y + bobY, node.currentPos.z);

      node.currentScale += (node.targetScale - node.currentScale) * lerpAlpha;
      node.holder.scale.setScalar(node.currentScale);

      node.currentOpacity += (node.targetOpacity - node.currentOpacity) * lerpAlpha;
      const op = node.currentOpacity;
      node.coreMat.opacity = op;
      node.ringMat.opacity = 0.72 * op;
      node.labelMat.opacity = 0.96 * op;
      node.dropLineMat.opacity = 0.42 * op;
      node.baseDotMat.opacity = 0.55 * op;
      node.rankBarMat.opacity = (node.isMatch ? 0.28 : 0.05) * (node.stock.ticker === selectedTicker ? 1.5 : 1.0);

      node.core.rotation.y += dt * 0.65;
      node.core.rotation.x += dt * 0.25;
      node.ring.rotation.z -= dt * 0.9;

      if (node.selectRing.visible) {
        const pulse = 1.0 + Math.sin(elapsed * 4.5) * 0.1;
        node.selectRing.scale.setScalar(pulse);
        node.selectRingMat.opacity = 0.75 + Math.sin(elapsed * 4.5) * 0.2;
      }

      syncNodeGeometry(node, node.holder.position);
    }

    if (sectorGuideLines) {
      const hasActiveFilter = filter.market !== 'ALL' || Boolean(filter.sector) || filter.trend !== 'ALL';
      sectorGuideLines.material.opacity = hasActiveFilter ? 0.14 : 0.34;
    }
  }

  function setStocks(stockList, opts = {}) {
    if (!Array.isArray(stockList)) return false;
    const prevSelectedTicker = opts?.preserveSelection ? selectedTicker : null;

    if (stockList.length === 0) {
      stocks = [];
      selectedTicker = null;
      hoveredTicker = null;
      disposeNodes();
      onSelectStock?.(null);
      emitStateChange();
      return true;
    }

    selectedTicker = prevSelectedTicker;
    hoveredTicker = null;
    buildNodes(stockList, Boolean(opts?.snap));

    if (opts?.preserveSelection) {
      const preserved = getSelectedStock();
      onSelectStock?.(preserved);
    }
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (renderer?.domElement) {
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.style.cursor = '';
    }
    disposeNodes();
    coreGeo.dispose();
    ringGeo.dispose();
    selectRingGeo.dispose();
    barGeo.dispose();
    baseDotGeo.dispose();
    scene.remove(rootGroup);
  }

  if (Array.isArray(initialStocks) && initialStocks.length > 0) {
    buildNodes(initialStocks, true);
  }

  return {
    setEnabled,
    setLayout,
    applyFilter,
    resetFilter,
    focusStock,
    selectStockByTicker,
    setStocks,
    getStocks,
    getState,
    update,
    dispose,
    LAYOUT_MODES,
  };
}
