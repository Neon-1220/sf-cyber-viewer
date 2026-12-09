import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { XRButton } from 'three/addons/webxr/XRButton.js';

/**
 * OrbitControls による滑らかなマウス操作と WebXR 起動ボタンを組み込む。
 */
export function setupControlsAndXR(camera, renderer) {
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = 2.5;
  controls.maxDistance = 42;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = Math.PI * 0.58;
  controls.target.set(0, 1.0, 0);
  controls.update();

  renderer.xr.enabled = true;

  let xrButton = null;
  try {
    xrButton = XRButton.createButton(renderer);
    xrButton.classList.add('xr-button-overlay');
    document.body.appendChild(xrButton);
  } catch (err) {
    console.warn('WebXR initialization skipped:', err);
  }

  return {
    controls,
    xrButton,
  };
}
