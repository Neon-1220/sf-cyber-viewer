import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function disposeObject3D(root) {
  root.traverse((child) => {
    if (child.geometry) {
      child.geometry.dispose();
    }
    if (child.material) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of materials) {
        for (const key of Object.keys(mat)) {
          const val = mat[key];
          if (val && typeof val === 'object' && val.isTexture) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

/**
 * GLTFLoader を用いて .glb モデルのドラッグ＆ドロップ読込と中央正規化配置を行う。
 */
export function setupModelLoader(scene, options = {}) {
  const deckSurfaceY = options.deckSurfaceY ?? 0;
  const targetSize = options.targetSize ?? 2.8;
  const dropOverlayEl = options.dropOverlayEl ?? null;
  const statusEl = options.statusEl ?? null;
  const onDataFileDrop = typeof options.onDataFileDrop === 'function' ? options.onDataFileDrop : null;

  const loader = new GLTFLoader();
  const modelRoot = new THREE.Group();
  modelRoot.name = 'LoadedModelRoot';
  scene.add(modelRoot);

  let currentModel = null;
  let mixer = null;
  let dragCounter = 0;

  function setStatus(message, type = 'info') {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.remove('is-visible', 'is-success', 'is-error');
    if (message) {
      statusEl.classList.add('is-visible');
      if (type === 'success') statusEl.classList.add('is-success');
      if (type === 'error') statusEl.classList.add('is-error');
    }
  }

  function setDropActive(active) {
    if (!dropOverlayEl) return;
    dropOverlayEl.classList.toggle('active', active);
  }

  function clearModel() {
    if (mixer) {
      mixer.stopAllAction();
      mixer = null;
    }
    if (currentModel) {
      modelRoot.remove(currentModel);
      disposeObject3D(currentModel);
      currentModel = null;
    }
  }

  function placeNormalizedModel(gltf, fileName) {
    clearModel();

    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim > 0 && Number.isFinite(maxDim)) {
      const scale = targetSize / maxDim;
      model.scale.multiplyScalar(scale);
    }

    model.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);

    // 水平中央かつ底面が展望デッキ上面 (deckSurfaceY) に接地するよう配置
    model.position.x -= scaledCenter.x;
    model.position.z -= scaledCenter.z;
    model.position.y -= scaledBox.min.y - deckSurfaceY;

    modelRoot.add(model);
    currentModel = model;

    if (gltf.animations && gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(model);
      const action = mixer.clipAction(gltf.animations[0]);
      action.play();
    }

    setStatus(`配置完了: ${fileName}`, 'success');
  }

  async function loadGlbFile(file) {
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setStatus('エラー: .glb 形式のファイルを選択してください', 'error');
      return;
    }

    setStatus(`読込中: ${file.name}...`, 'info');

    try {
      const buffer = await file.arrayBuffer();
      loader.parse(
        buffer,
        '',
        (gltf) => {
          placeNormalizedModel(gltf, file.name);
        },
        (error) => {
          console.error('GLB parse error:', error);
          setStatus('モデルの解析に失敗しました (.glb が破損している可能性があります)', 'error');
        }
      );
    } catch (err) {
      console.error('GLB file read error:', err);
      setStatus('ファイルの読み込みに失敗しました', 'error');
    }
  }

  function onDragEnter(event) {
    event.preventDefault();
    dragCounter++;
    setDropActive(true);
  }

  function onDragOver(event) {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  function onDragLeave(event) {
    event.preventDefault();
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) {
      setDropActive(false);
    }
  }

  function onDrop(event) {
    event.preventDefault();
    dragCounter = 0;
    setDropActive(false);

    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    const lowerName = file.name.toLowerCase();

    if ((lowerName.endsWith('.json') || lowerName.endsWith('.csv')) && onDataFileDrop) {
      onDataFileDrop(file);
      return;
    }

    if (lowerName.endsWith('.glb')) {
      loadGlbFile(file);
      return;
    }

    setStatus('エラー: .glb / .json / .csv 形式のファイルを選択してください', 'error');
  }

  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);

  function update(delta) {
    if (mixer) {
      mixer.update(delta);
    }
  }

  return {
    update,
    clearModel,
  };
}
