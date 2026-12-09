import * as THREE from 'three';

const PILLAR_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PILLAR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    // フレネル効果で輪郭を際立たせ、中央モデルの視認性を保つ
    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnel = pow(max(1.0 - ndotv, 0.0001), 2.2);

    // 上昇するスキャンラインと垂直方向のグラデーション
    float verticalFade = smoothstep(0.0, 0.08, vUv.y) * pow(max(1.0 - vUv.y, 0.0001), 1.85);
    float scan = 0.55 + 0.45 * sin(vUv.y * 42.0 - uTime * 2.8);
    float fineBand = smoothstep(0.65, 1.0, sin(vUv.y * 120.0 - uTime * 6.0));

    float alpha = (0.14 + fresnel * 0.72) * verticalFade * (scan * 0.7 + fineBand * 0.3);
    vec3 col = uColor * (0.85 + fresnel * 0.65);

    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
  }
`;

/**
 * 中央の浮遊展望デッキ、多層回転ホログラムリング、光の柱を構築する。
 */
export function createHolograms(scene, options = {}) {
  const initialNeon = new THREE.Color(options.neonColor ?? '#00f0ff');
  const currentNeonColor = initialNeon.clone();
  const amberColor = new THREE.Color(0xff9e2c);
  const magentaColor = new THREE.Color(0xff2a85);

  let droneSpeed = Number.isFinite(Number(options.droneSpeed))
    ? Number(options.droneSpeed)
    : 1.0;
  let scanEnabled = options.scanEnabled ?? true;
  let scanIntensity = Number.isFinite(Number(options.scanIntensity))
    ? Math.max(0, Number(options.scanIntensity))
    : 1.0;
  let scanTime = 0;

  const group = new THREE.Group();
  scene.add(group);

  // ============================
  // 1. 中央の浮遊展望デッキ (上面 Y = 0)
  // ============================
  const deckGroup = new THREE.Group();
  group.add(deckGroup);

  const deckBodyGeo = new THREE.CylinderGeometry(5.8, 4.9, 0.48, 8);
  const deckBodyMat = new THREE.MeshStandardMaterial({
    color: 0x0a1224,
    metalness: 0.84,
    roughness: 0.28,
  });
  const deckBody = new THREE.Mesh(deckBodyGeo, deckBodyMat);
  deckBody.position.y = -0.26;
  deckGroup.add(deckBody);

  // デッキ外周エッジワイヤー
  const deckEdgeMat = new THREE.LineBasicMaterial({
    color: initialNeon.clone(),
    transparent: true,
    opacity: 0.75,
  });
  const deckEdgeLines = new THREE.LineSegments(
    new THREE.EdgesGeometry(deckBodyGeo),
    deckEdgeMat
  );
  deckEdgeLines.position.copy(deckBody.position);
  deckGroup.add(deckEdgeLines);

  // 中央モデル台座（上面 Y = 0.0）
  const stageGeo = new THREE.CylinderGeometry(3.4, 3.65, 0.06, 32);
  const stageMat = new THREE.MeshStandardMaterial({
    color: 0x0e1a33,
    metalness: 0.88,
    roughness: 0.22,
  });
  const stageMesh = new THREE.Mesh(stageGeo, stageMat);
  stageMesh.position.y = -0.03;
  deckGroup.add(stageMesh);

  // 台座の発光リム
  const neonRimMat = new THREE.MeshStandardMaterial({
    color: initialNeon.clone(),
    emissive: initialNeon.clone(),
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.5,
  });

  const innerRim = new THREE.Mesh(
    new THREE.TorusGeometry(3.52, 0.032, 12, 64),
    neonRimMat
  );
  innerRim.rotation.x = Math.PI / 2;
  innerRim.position.y = 0.01;
  deckGroup.add(innerRim);

  const outerRim = new THREE.Mesh(
    new THREE.TorusGeometry(5.78, 0.035, 8, 8),
    neonRimMat
  );
  outerRim.rotation.x = Math.PI / 2;
  outerRim.rotation.z = Math.PI / 8;
  outerRim.position.y = -0.02;
  deckGroup.add(outerRim);

  // デッキ8角のアンバー/マゼンタ ビーコンポスト
  const amberBeaconMat = new THREE.MeshStandardMaterial({
    color: amberColor,
    emissive: amberColor,
    emissiveIntensity: 1.6,
    roughness: 0.25,
  });
  const magentaBeaconMat = new THREE.MeshStandardMaterial({
    color: magentaColor,
    emissive: magentaColor,
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });

  const postGeo = new THREE.CylinderGeometry(0.05, 0.07, 0.42, 6);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x162442,
    metalness: 0.8,
    roughness: 0.3,
  });
  const tipGeo = new THREE.OctahedronGeometry(0.09, 0);

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 5.45;
    const px = Math.cos(angle) * r;
    const pz = Math.sin(angle) * r;

    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(px, 0.19, pz);
    deckGroup.add(post);

    const tip = new THREE.Mesh(tipGeo, i % 2 === 0 ? amberBeaconMat : magentaBeaconMat);
    tip.position.set(px, 0.46, pz);
    deckGroup.add(tip);
  }

  // デッキ下部の浮遊スラスター／コアリング
  const lowerRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(3.8, 0.04, 10, 48),
    neonRimMat
  );
  lowerRing1.rotation.x = Math.PI / 2;
  lowerRing1.position.y = -0.82;
  deckGroup.add(lowerRing1);

  const lowerRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(2.6, 0.035, 10, 48),
    amberBeaconMat
  );
  lowerRing2.rotation.x = Math.PI / 2;
  lowerRing2.position.y = -1.38;
  deckGroup.add(lowerRing2);

  // ============================
  // 2. 多層回転ホログラムリング
  // ============================
  const ringPivot = new THREE.Group();
  ringPivot.position.y = 2.2;
  group.add(ringPivot);

  const wireHoloMat = new THREE.MeshBasicMaterial({
    color: initialNeon.clone(),
    wireframe: true,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
  });

  const solidHoloMat = new THREE.MeshBasicMaterial({
    color: initialNeon.clone().multiplyScalar(1.25),
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
  });

  const amberHoloMat = new THREE.MeshBasicMaterial({
    color: amberColor.clone().multiplyScalar(1.15),
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
  });

  const magentaHoloMat = new THREE.MeshBasicMaterial({
    color: magentaColor.clone().multiplyScalar(1.15),
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
  });

  // Layer 1: 大径ワイヤーフレームトーラス
  const outerWireRing = new THREE.Mesh(
    new THREE.TorusGeometry(7.2, 0.2, 10, 56),
    wireHoloMat
  );
  outerWireRing.rotation.set(Math.PI * 0.44, 0.2, 0.15);
  ringPivot.add(outerWireRing);

  // Layer 2: 中径セグメントアーク群
  const segmentGroup = new THREE.Group();
  segmentGroup.rotation.set(Math.PI * 0.5 - 0.18, 0.12, 0);
  ringPivot.add(segmentGroup);

  const arcCount = 6;
  const arcSpan = (Math.PI * 2) / arcCount;
  for (let i = 0; i < arcCount; i++) {
    const arcGeo = new THREE.TorusGeometry(5.6, 0.045, 8, 28, arcSpan * 0.62);
    const arcMesh = new THREE.Mesh(arcGeo, i % 3 === 0 ? amberHoloMat : solidHoloMat);
    arcMesh.rotation.z = i * arcSpan;
    segmentGroup.add(arcMesh);
  }

  // Layer 3: 傾斜細密ワイヤーフレームリング
  const innerWireGroup = new THREE.Group();
  innerWireGroup.rotation.set(Math.PI * 0.36, -0.35, 0.24);
  ringPivot.add(innerWireGroup);

  const innerWireRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.75, 0.1, 8, 48),
    wireHoloMat
  );
  innerWireGroup.add(innerWireRing);

  // Layer 4: マゼンタ・ジャイロリング
  const gyroRing = new THREE.Mesh(
    new THREE.TorusGeometry(6.35, 0.032, 8, 64),
    magentaHoloMat
  );
  gyroRing.rotation.set(Math.PI * 0.62, 0.4, -0.25);
  ringPivot.add(gyroRing);

  // Layer 5: 軌道データノード群
  const nodeGroup = new THREE.Group();
  nodeGroup.rotation.set(0.18, 0, -0.14);
  ringPivot.add(nodeGroup);

  const nodeGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const nodeCount = 12;
  for (let i = 0; i < nodeCount; i++) {
    const a = (i / nodeCount) * Math.PI * 2;
    const node = new THREE.Mesh(nodeGeo, i % 4 === 0 ? amberHoloMat : solidHoloMat);
    node.position.set(Math.cos(a) * 5.05, 0, Math.sin(a) * 5.05);
    node.rotation.set(a, a * 0.5, 0);
    nodeGroup.add(node);
  }

  // ============================
  // 3. 光の柱（ライトピラー）
  // ============================
  const pillarUniforms = {
    uTime: { value: 0 },
    uColor: { value: initialNeon.clone() },
  };
  const pillarMat = new THREE.ShaderMaterial({
    vertexShader: PILLAR_VERTEX_SHADER,
    fragmentShader: PILLAR_FRAGMENT_SHADER,
    uniforms: pillarUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const mainPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(3.48, 3.48, 22, 48, 1, true),
    pillarMat
  );
  mainPillar.position.y = 11;
  group.add(mainPillar);

  // 外周の細い垂直ライトビーム（4基）
  const beamMat = new THREE.MeshBasicMaterial({
    color: initialNeon.clone(),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beamGeo = new THREE.CylinderGeometry(0.035, 0.06, 18, 8, 1, true);
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 8;
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(Math.cos(angle) * 5.45, 9.4, Math.sin(angle) * 5.45);
    group.add(beam);
  }

  // ============================
  // 4. 軌道データドローン & 周期的スキャンビーム
  // ============================
  const droneRootGroup = new THREE.Group();
  group.add(droneRootGroup);

  const droneShellMat = new THREE.MeshBasicMaterial({
    color: currentNeonColor.clone(),
    wireframe: true,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
  });

  const droneNeonRingMat = new THREE.MeshBasicMaterial({
    color: currentNeonColor.clone(),
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
  });

  const droneNeonCoreMat = new THREE.MeshStandardMaterial({
    color: currentNeonColor.clone(),
    emissive: currentNeonColor.clone(),
    emissiveIntensity: 1.2,
    roughness: 0.25,
    metalness: 0.3,
  });

  const droneAmberCoreMat = new THREE.MeshStandardMaterial({
    color: amberColor,
    emissive: amberColor,
    emissiveIntensity: 1.25,
    roughness: 0.25,
    metalness: 0.3,
  });

  const droneMagentaCoreMat = new THREE.MeshStandardMaterial({
    color: magentaColor,
    emissive: magentaColor,
    emissiveIntensity: 1.2,
    roughness: 0.25,
    metalness: 0.3,
  });

  const droneAccentRingAmberMat = new THREE.MeshBasicMaterial({
    color: amberColor.clone().multiplyScalar(1.05),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
  });

  const droneAccentRingMagentaMat = new THREE.MeshBasicMaterial({
    color: magentaColor.clone().multiplyScalar(1.05),
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
  });

  const sharedOctaShellGeo = new THREE.OctahedronGeometry(0.36, 0);
  const sharedIcoShellGeo = new THREE.IcosahedronGeometry(0.38, 0);
  const sharedOctaDetailedGeo = new THREE.OctahedronGeometry(0.4, 1);
  const sharedCoreGeo = new THREE.OctahedronGeometry(0.15, 0);
  const sharedMiniRingAGeo = new THREE.TorusGeometry(0.48, 0.014, 6, 32);
  const sharedMiniRingBGeo = new THREE.TorusGeometry(0.56, 0.011, 6, 32);
  const sharedBeamGeo = new THREE.CylinderGeometry(0.012, 0.032, 1, 8, 1, true);
  const sharedScanOuterRingGeo = new THREE.RingGeometry(0.16, 0.22, 24);
  const sharedScanInnerRingGeo = new THREE.RingGeometry(0.04, 0.085, 16);

  const droneConfigs = [
    {
      radius: 7.8,
      baseY: 3.65,
      tiltX: 0.09,
      tiltZ: -0.06,
      orbitSpeed: 0.36,
      orbitDir: 1,
      initialAngle: 0.4,
      bobSpeed: 1.7,
      bobAmp: 0.18,
      bobPhase: 0.0,
      spinSpeed: { x: 0.65, y: 1.15, z: 0.35 },
      scanPhaseOffset: 0.0,
      scanRadiusX: 1.8,
      scanRadiusZ: 1.5,
      scanFreqX: 0.75,
      scanFreqZ: 1.15,
      shellGeo: sharedOctaShellGeo,
      coreMat: droneNeonCoreMat,
      ringBMat: droneNeonRingMat,
    },
    {
      radius: 8.9,
      baseY: 4.15,
      tiltX: -0.08,
      tiltZ: 0.09,
      orbitSpeed: 0.27,
      orbitDir: -1,
      initialAngle: 2.5,
      bobSpeed: 1.45,
      bobAmp: 0.2,
      bobPhase: 2.1,
      spinSpeed: { x: -0.5, y: -0.95, z: 0.55 },
      scanPhaseOffset: 1 / 3,
      scanRadiusX: 2.1,
      scanRadiusZ: 1.7,
      scanFreqX: 0.9,
      scanFreqZ: 0.65,
      shellGeo: sharedIcoShellGeo,
      coreMat: droneAmberCoreMat,
      ringBMat: droneAccentRingAmberMat,
    },
    {
      radius: 10.0,
      baseY: 4.25,
      tiltX: 0.07,
      tiltZ: 0.07,
      orbitSpeed: 0.21,
      orbitDir: 1,
      initialAngle: 4.4,
      bobSpeed: 1.25,
      bobAmp: 0.22,
      bobPhase: 4.2,
      spinSpeed: { x: 0.42, y: 0.88, z: -0.6 },
      scanPhaseOffset: 2 / 3,
      scanRadiusX: 1.6,
      scanRadiusZ: 2.2,
      scanFreqX: 1.1,
      scanFreqZ: 0.7,
      shellGeo: sharedOctaDetailedGeo,
      coreMat: droneMagentaCoreMat,
      ringBMat: droneAccentRingMagentaMat,
    },
  ];

  const drones = droneConfigs.map((cfg) => {
    const root = new THREE.Group();
    droneRootGroup.add(root);

    const shell = new THREE.Mesh(cfg.shellGeo, droneShellMat);
    root.add(shell);

    const core = new THREE.Mesh(sharedCoreGeo, cfg.coreMat);
    root.add(core);

    const ringA = new THREE.Mesh(sharedMiniRingAGeo, droneNeonRingMat);
    ringA.rotation.set(Math.PI * 0.35, 0.25, 0);
    root.add(ringA);

    const ringB = new THREE.Mesh(sharedMiniRingBGeo, cfg.ringBMat);
    ringB.rotation.set(-Math.PI * 0.28, -0.4, Math.PI * 0.25);
    root.add(ringB);

    const orbitTiltQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(cfg.tiltX, 0, cfg.tiltZ)
    );

    const beamMeshMat = new THREE.MeshBasicMaterial({
      color: currentNeonColor.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beamMesh = new THREE.Mesh(sharedBeamGeo, beamMeshMat);
    beamMesh.frustumCulled = false;
    droneRootGroup.add(beamMesh);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3)
    );
    const beamLineMat = new THREE.LineBasicMaterial({
      color: currentNeonColor.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beamLine = new THREE.Line(lineGeo, beamLineMat);
    beamLine.frustumCulled = false;
    droneRootGroup.add(beamLine);

    const scanRingMat = new THREE.MeshBasicMaterial({
      color: currentNeonColor.clone(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const scanRingGroup = new THREE.Group();
    droneRootGroup.add(scanRingGroup);

    const scanRingOuter = new THREE.Mesh(sharedScanOuterRingGeo, scanRingMat);
    scanRingOuter.rotation.x = -Math.PI / 2;
    scanRingGroup.add(scanRingOuter);

    const scanRingInner = new THREE.Mesh(sharedScanInnerRingGeo, scanRingMat);
    scanRingInner.rotation.x = -Math.PI / 2;
    scanRingGroup.add(scanRingInner);

    return {
      cfg,
      root,
      shell,
      core,
      ringA,
      ringB,
      orbitAngle: cfg.initialAngle,
      orbitTiltQuat,
      beamMesh,
      beamMeshMat,
      beamLine,
      beamLineMat,
      scanRingGroup,
      scanRingOuter,
      scanRingInner,
      scanRingMat,
    };
  });

  const SCAN_CYCLE_DURATION = 9.0;
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  const tempPos = new THREE.Vector3();
  const tempTarget = new THREE.Vector3();
  const tempDir = new THREE.Vector3();

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function updateDronesAndScans(dtDrone, dtScan) {
    scanTime += dtScan;

    for (let i = 0; i < drones.length; i++) {
      const drone = drones[i];
      const { cfg } = drone;

      drone.orbitAngle += dtDrone * cfg.orbitSpeed * cfg.orbitDir;
      const cx = Math.cos(drone.orbitAngle) * cfg.radius;
      const cz = Math.sin(drone.orbitAngle) * cfg.radius;

      tempPos.set(cx, 0, cz).applyQuaternion(drone.orbitTiltQuat);
      tempPos.y += cfg.baseY + Math.sin(scanTime * cfg.bobSpeed + cfg.bobPhase) * cfg.bobAmp;
      drone.root.position.copy(tempPos);

      drone.shell.rotation.x += dtDrone * cfg.spinSpeed.x;
      drone.shell.rotation.y += dtDrone * cfg.spinSpeed.y;
      drone.shell.rotation.z += dtDrone * cfg.spinSpeed.z;
      drone.core.rotation.y -= dtDrone * cfg.spinSpeed.y * 1.35;
      drone.core.rotation.x += dtDrone * cfg.spinSpeed.x * 0.85;
      drone.ringA.rotation.z += dtDrone * 1.65 * cfg.orbitDir;
      drone.ringA.rotation.x += dtDrone * 0.65;
      drone.ringB.rotation.y -= dtDrone * 1.85 * cfg.orbitDir;

      const cyclePhase = ((scanTime / SCAN_CYCLE_DURATION) + cfg.scanPhaseOffset) % 1.0;
      const fadeIn = smoothstep(0.0, 0.1, cyclePhase);
      const fadeOut = 1.0 - smoothstep(0.46, 0.58, cyclePhase);
      const cycleAlpha = cyclePhase < 0.58 ? fadeIn * fadeOut : 0.0;
      const isActive = scanEnabled && scanIntensity > 0 && cycleAlpha > 0.001;

      drone.beamMesh.visible = isActive;
      drone.beamLine.visible = isActive;
      drone.scanRingGroup.visible = isActive;

      if (!isActive) continue;

      const sweepT = scanTime * 0.65 + cfg.scanPhaseOffset * Math.PI * 2;
      const tx = Math.sin(sweepT * cfg.scanFreqX) * cfg.scanRadiusX * 0.72
        + Math.cos(sweepT * 0.5) * 0.42;
      const tz = Math.cos(sweepT * cfg.scanFreqZ) * cfg.scanRadiusZ * 0.72
        + Math.sin(sweepT * 0.42) * 0.42;
      tempTarget.set(tx, 0.02, tz);

      const linePos = drone.beamLine.geometry.attributes.position;
      linePos.setXYZ(0, tempPos.x, tempPos.y, tempPos.z);
      linePos.setXYZ(1, tempTarget.x, tempTarget.y, tempTarget.z);
      linePos.needsUpdate = true;

      tempDir.subVectors(tempPos, tempTarget);
      const beamLen = tempDir.length();
      if (beamLen > 0.001) {
        tempDir.divideScalar(beamLen);
        drone.beamMesh.position.lerpVectors(tempPos, tempTarget, 0.5);
        drone.beamMesh.scale.set(1, beamLen, 1);
        drone.beamMesh.quaternion.setFromUnitVectors(UP_AXIS, tempDir);
      }

      drone.scanRingGroup.position.set(tempTarget.x, 0.022, tempTarget.z);
      const pulse = 1.0 + 0.16 * Math.sin(scanTime * 6.5 + i * 2.1);
      drone.scanRingOuter.scale.setScalar(pulse);
      drone.scanRingOuter.rotation.z += dtScan * 1.45 * cfg.orbitDir;
      drone.scanRingInner.scale.setScalar(1.0 - 0.14 * Math.sin(scanTime * 6.5 + i * 2.1));

      const shimmer = 0.88 + 0.12 * Math.sin(scanTime * 14.0 + i * 1.7);
      const strength = cycleAlpha * scanIntensity * shimmer;
      const colorGain = 0.85 + 0.3 * Math.min(scanIntensity, 2.5);

      drone.beamMeshMat.opacity = Math.min(0.32 * strength, 0.85);
      drone.beamLineMat.opacity = Math.min(0.85 * strength, 1.0);
      drone.scanRingMat.opacity = Math.min(0.8 * strength, 1.0);

      drone.beamMeshMat.color.copy(currentNeonColor).multiplyScalar(colorGain);
      drone.beamLineMat.color.copy(currentNeonColor).multiplyScalar(colorGain);
      drone.scanRingMat.color.copy(currentNeonColor).multiplyScalar(colorGain);
    }
  }

  updateDronesAndScans(0, 0);

  function setNeonColor(hexOrColor) {
    const c = new THREE.Color(hexOrColor);
    currentNeonColor.copy(c);
    deckEdgeMat.color.copy(c);
    neonRimMat.color.copy(c);
    neonRimMat.emissive.copy(c);
    wireHoloMat.color.copy(c);
    solidHoloMat.color.copy(c).multiplyScalar(1.25);
    pillarUniforms.uColor.value.copy(c);
    beamMat.color.copy(c);

    droneShellMat.color.copy(c);
    droneNeonRingMat.color.copy(c);
    droneNeonCoreMat.color.copy(c);
    droneNeonCoreMat.emissive.copy(c);

    const colorGain = 0.85 + 0.3 * Math.min(scanIntensity, 2.5);
    for (const drone of drones) {
      drone.beamMeshMat.color.copy(c).multiplyScalar(colorGain);
      drone.beamLineMat.color.copy(c).multiplyScalar(colorGain);
      drone.scanRingMat.color.copy(c).multiplyScalar(colorGain);
    }
  }

  function setDroneSpeed(speed) {
    const parsed = Number(speed);
    if (Number.isFinite(parsed)) {
      droneSpeed = parsed;
    }
  }

  function setScanEnabled(enabled) {
    scanEnabled = Boolean(enabled);
    updateDronesAndScans(0, 0);
  }

  function setScanIntensity(intensity) {
    const parsed = Number(intensity);
    if (Number.isFinite(parsed)) {
      scanIntensity = Math.max(0, parsed);
      updateDronesAndScans(0, 0);
    }
  }

  function update(elapsed, delta, speedMultiplier = 1.0, droneSpeedMultiplier) {
    const safeDelta = Number.isFinite(delta) ? delta : 0;
    const dt = safeDelta * speedMultiplier;
    const effectiveDroneSpeed =
      droneSpeedMultiplier !== undefined &&
      droneSpeedMultiplier !== null &&
      Number.isFinite(Number(droneSpeedMultiplier))
        ? Number(droneSpeedMultiplier)
        : droneSpeed;
    const dtDrone = safeDelta * effectiveDroneSpeed;

    pillarUniforms.uTime.value = elapsed;

    outerWireRing.rotation.z += dt * 0.22;
    outerWireRing.rotation.y += dt * 0.08;

    segmentGroup.rotation.z -= dt * 0.42;
    innerWireGroup.rotation.z += dt * 0.55;
    innerWireGroup.rotation.x += Math.sin(elapsed * 0.5) * dt * 0.08;

    gyroRing.rotation.z -= dt * 0.34;
    gyroRing.rotation.y += dt * 0.28;

    nodeGroup.rotation.y += dt * 0.48;

    // 浮遊リングの呼吸アニメーション
    lowerRing1.scale.setScalar(1 + Math.sin(elapsed * 1.8) * 0.015);
    lowerRing2.scale.setScalar(1 + Math.cos(elapsed * 2.1) * 0.02);

    // ドローン公転・自転 & スキャンビーム更新
    updateDronesAndScans(dtDrone, safeDelta);
  }

  return {
    group,
    deckSurfaceY: 0,
    update,
    setNeonColor,
    setDroneSpeed,
    setScanEnabled,
    setScanIntensity,
  };
}
