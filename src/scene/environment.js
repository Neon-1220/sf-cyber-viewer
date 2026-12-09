import * as THREE from 'three';

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uNeonColor;
  varying vec3 vWorldDir;

  void main() {
    float h = clamp(vWorldDir.y, -1.0, 1.0);
    vec3 zenith = vec3(0.008, 0.016, 0.051);   // #02040d
    vec3 midSky = vec3(0.018, 0.036, 0.095);
    vec3 horizon = vec3(0.035, 0.088, 0.21);   // #091736
    vec3 nadir = vec3(0.006, 0.012, 0.035);

    vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.35, max(h, 0.0)));
    col = mix(col, zenith, smoothstep(0.25, 0.9, max(h, 0.0)));
    col = mix(col, nadir, smoothstep(0.0, -0.35, h));

    // 地平線付近に控えめな都市のネオン反射グロー
    float horizonBand = exp(-abs(h) * 10.0);
    float azimuthWave = 0.5 + 0.5 * sin(atan(vWorldDir.z, vWorldDir.x) * 3.0 + 0.8);
    vec3 accent = mix(uNeonColor, vec3(1.0, 0.16, 0.52), azimuthWave * 0.45);
    col += accent * horizonBand * 0.14;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const GRID_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying float vViewDist;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPosition = viewMatrix * worldPos;
    vViewDist = length(mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const GRID_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uAccentColor;
  uniform float uFogDensity;
  varying vec3 vWorldPos;
  varying float vViewDist;

  float gridLine(vec2 coord, float spacing, float lineWidth) {
    vec2 p = coord / spacing;
    vec2 grid = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.0001));
    float d = min(grid.x, grid.y);
    return 1.0 - min(d / lineWidth, 1.0);
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    float dist = length(xz);

    float fineGrid = gridLine(xz, 1.5, 1.15);
    float majorGrid = gridLine(xz, 6.0, 1.45);

    // 外側へ広がる控えめなスキャンパルス
    float pulseWave = fract(dist * 0.024 - uTime * 0.16);
    float pulse = smoothstep(0.92, 0.995, pulseWave) * 0.55;

    float radialFade = exp(-dist * 0.0085) * smoothstep(155.0, 42.0, dist);
    float fogFactor = exp(-uFogDensity * uFogDensity * vViewDist * vViewDist * 0.45);
    float intensity = (fineGrid * 0.35 + majorGrid * 0.85 + majorGrid * pulse) * radialFade * fogFactor;

    vec3 col = mix(uColor, uAccentColor, pulse * 0.35) * 1.15;

    if (intensity < 0.004) discard;
    gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.92));
  }
`;

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uFogDensity;
  attribute float aScale;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aAccent;
  varying float vAccent;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float yRange = 34.0;
    float yMin = -10.0;
    float shiftedY = mod(pos.y - yMin + uTime * aSpeed, yRange) + yMin;
    pos.y = shiftedY;
    pos.x += sin(uTime * 0.45 + aPhase) * 0.35;
    pos.z += cos(uTime * 0.4 + aPhase * 1.3) * 0.35;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = length(mvPosition.xyz);
    float fogFactor = exp(-uFogDensity * uFogDensity * viewDist * viewDist);

    float edgeFade = smoothstep(yMin, yMin + 4.0, pos.y) * smoothstep(yMin + yRange, yMin + yRange - 5.0, pos.y);
    vAlpha = edgeFade * fogFactor * (0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 1.6 + aPhase)));
    vAccent = aAccent;

    gl_PointSize = aScale * uPixelRatio * (120.0 / max(-mvPosition.z, 1.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uNeonColor;
  uniform vec3 uAmberColor;
  uniform vec3 uMagentaColor;
  varying float vAccent;
  varying float vAlpha;

  void main() {
    vec2 centered = gl_PointCoord - 0.5;
    float d = length(centered);
    if (d > 0.5) discard;

    float glow = smoothstep(0.5, 0.05, d);
    glow = pow(max(glow, 0.0001), 1.6);

    vec3 color = uNeonColor;
    if (vAccent > 0.78) {
      color = uMagentaColor;
    } else if (vAccent > 0.58) {
      color = uAmberColor;
    }

    gl_FragColor = vec4(color * 1.1, glow * vAlpha * 0.75);
  }
`;

function createPseudoRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * 深夜の近未来サイバー空間環境（背景・遠景都市・グリッド床・フォグ・ライト・パーティクル）を構築する。
 */
export function createEnvironment(scene, options = {}) {
  const initialNeon = new THREE.Color(options.neonColor ?? '#00f0ff');
  const fogDensity = options.fogDensity ?? 0.012;

  scene.background = new THREE.Color(0x030614);
  const fog = new THREE.FogExp2(0x050b1e, fogDensity);
  scene.fog = fog;

  // スカイドーム
  const skyUniforms = {
    uNeonColor: { value: initialNeon.clone() },
  };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(220, 32, 24),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  scene.add(skyDome);

  // 光るグリッド床
  const gridUniforms = {
    uTime: { value: 0 },
    uColor: { value: initialNeon.clone() },
    uAccentColor: { value: new THREE.Color(0xff2a85) },
    uFogDensity: { value: fogDensity },
  };
  const gridFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320),
    new THREE.ShaderMaterial({
      vertexShader: GRID_VERTEX_SHADER,
      fragmentShader: GRID_FRAGMENT_SHADER,
      uniforms: gridUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  gridFloor.rotation.x = -Math.PI / 2;
  gridFloor.position.y = -4.2;
  scene.add(gridFloor);

  // ライティング
  const hemiLight = new THREE.HemisphereLight(0x3a64b0, 0x0b071e, 0.75);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0x102040, 0.45);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0x88ccff, 0.95);
  dirLight.position.set(10, 18, 12);
  scene.add(dirLight);

  const mainPointLight = new THREE.PointLight(initialNeon, 20, 42, 1.5);
  mainPointLight.position.set(0, 6.5, 0);
  scene.add(mainPointLight);

  const amberLight = new THREE.PointLight(0xff8c2b, 14, 36, 1.5);
  amberLight.position.set(-11, 4, -9);
  scene.add(amberLight);

  const magentaLight = new THREE.PointLight(0xff2a85, 14, 36, 1.5);
  magentaLight.position.set(11, 3.5, 9);
  scene.add(magentaLight);

  // 遠景サイバー都市シルエット（InstancedMesh）
  const rand = createPseudoRandom(20261208);
  const buildingCount = 220;
  const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
  const buildingMat = new THREE.MeshStandardMaterial({
    color: 0x060d1f,
    metalness: 0.78,
    roughness: 0.36,
  });
  const buildings = new THREE.InstancedMesh(buildingGeo, buildingMat, buildingCount);

  const stripGeo = new THREE.BoxGeometry(1, 1, 1);
  const neonStripMat = new THREE.MeshBasicMaterial({
    color: initialNeon.clone().multiplyScalar(1.2),
  });
  const neonStrips = new THREE.InstancedMesh(stripGeo, neonStripMat, buildingCount);

  const accentStripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff9e2c),
  });
  const accentCount = Math.floor(buildingCount * 0.45);
  const accentStrips = new THREE.InstancedMesh(stripGeo, accentStripMat, accentCount);

  const dummy = new THREE.Object3D();
  const baseY = -48;
  let accentIdx = 0;

  for (let i = 0; i < buildingCount; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 26 + rand() * 88;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const width = 2.4 + rand() * 5.2;
    const depth = 2.4 + rand() * 5.2;
    const height = 14 + rand() * 38; // 屋上 Y は -34 ～ +4
    const centerY = baseY + height * 0.5;
    const rotY = rand() * Math.PI * 0.5;

    dummy.position.set(x, centerY, z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    buildings.setMatrixAt(i, dummy.matrix);

    // 屋上のネオンリム帯
    const topY = baseY + height - 0.16;
    dummy.position.set(x, topY, z);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(width * 1.02, 0.24, depth * 1.02);
    dummy.updateMatrix();
    neonStrips.setMatrixAt(i, dummy.matrix);

    // 一部のビルに垂直のアンバー系ネオンライン（回転角 rotY に追従）
    if (accentIdx < accentCount && i % 2 === 0) {
      const sideOffset = (rand() > 0.5 ? 1 : -1) * (width * 0.48);
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      dummy.position.set(x + sideOffset * cosR, centerY + height * 0.1, z - sideOffset * sinR);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(0.18, height * 0.72, 0.18);
      dummy.updateMatrix();
      accentStrips.setMatrixAt(accentIdx, dummy.matrix);
      accentIdx++;
    }
  }
  buildings.instanceMatrix.needsUpdate = true;
  neonStrips.instanceMatrix.needsUpdate = true;
  accentStrips.count = accentIdx;
  accentStrips.instanceMatrix.needsUpdate = true;

  scene.add(buildings);
  scene.add(neonStrips);
  scene.add(accentStrips);

  // 浮遊データパーティクル
  const particleCount = 900;
  const positions = new Float32Array(particleCount * 3);
  const scales = new Float32Array(particleCount);
  const phases = new Float32Array(particleCount);
  const speeds = new Float32Array(particleCount);
  const accents = new Float32Array(particleCount);

  for (let i = 0; i < particleCount; i++) {
    const r = 3.5 + rand() * 52;
    const theta = rand() * Math.PI * 2;
    positions[i * 3] = Math.cos(theta) * r;
    positions[i * 3 + 1] = -10 + rand() * 34;
    positions[i * 3 + 2] = Math.sin(theta) * r;
    scales[i] = 0.8 + rand() * 1.8;
    phases[i] = rand() * Math.PI * 2;
    speeds[i] = 0.35 + rand() * 0.85;
    accents[i] = rand();
  }

  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  particleGeo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  particleGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  particleGeo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  particleGeo.setAttribute('aAccent', new THREE.BufferAttribute(accents, 1));

  const particleUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uFogDensity: { value: fogDensity },
    uNeonColor: { value: initialNeon.clone() },
    uAmberColor: { value: new THREE.Color(0xff9e2c) },
    uMagentaColor: { value: new THREE.Color(0xff2a85) },
  };

  const particles = new THREE.Points(
    particleGeo,
    new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      uniforms: particleUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  scene.add(particles);

  function setNeonColor(hexOrColor) {
    const c = new THREE.Color(hexOrColor);
    skyUniforms.uNeonColor.value.copy(c);
    gridUniforms.uColor.value.copy(c);
    particleUniforms.uNeonColor.value.copy(c);
    mainPointLight.color.copy(c);
    neonStripMat.color.copy(c).multiplyScalar(1.2);
  }

  function setFogDensity(density) {
    fog.density = density;
    gridUniforms.uFogDensity.value = density;
    particleUniforms.uFogDensity.value = density;
  }

  function update(elapsed) {
    gridUniforms.uTime.value = elapsed;
    particleUniforms.uTime.value = elapsed;
  }

  return {
    fog,
    update,
    setNeonColor,
    setFogDensity,
  };
}
