import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createGalaxy } from './galaxy.js';
import { ship, keys, TILT_Y, GALAXY_RADIUS } from './state.js';
import {
  getProceduralVisualSettings,
  getQualityPresetConfig,
  onProceduralVisualSettingsChanged
} from './proceduralVisualSettings.js';

/**
 * Scene presentation - single ship-orbit camera + classic solar-system look.
 *
 * Replaces the previous scene.js. The galaxy, ship, and editor code are
 * unchanged. The galaxy camera behaves exactly as before.
 *
 * Environments:
 *   setEnvironment('galaxy' | 'solar-system')
 *     'solar-system' hides the whole galaxy (including the 25 destination
 *     stars), turns off the galaxy core light and ambient fill, turns on a
 *     dim system ambient light, shows a fixed star sky and speed dust, and
 *     renders in two passes (see below). The star's own light comes from the
 *     solar system view, which is added to the returned scene.
 *     In this environment the ship's x/y are measured from the system
 *     center, which is the scene origin.
 *   getEnvironment()
 *   scene            the THREE.Scene, so a solar system view can be added.
 *   setSystemRadar(provider)
 *     provider() returns { extent, bodies: [{ x, y, radius, color, reach }] }
 *     in the same x / y units as ship.x / ship.y. Used for the radar and to
 *     choose the camera's near plane. 'reach' is optional: the distance from
 *     the body's center that its moons and rings extend. It defaults to
 *     radius.
 *   setCameraShot(null | { type: 'orbit', focus: () => ({ x, y, radius }) })
 *     'orbit' is the classic establishing shot: a long lens, the camera
 *     outside the ship on the side away from the planet so the planet fills
 *     the background, and a slow camera that lags the ship's motion.
 *     Right-drag adjusts the angle; the wheel still zooms. null returns to
 *     the free camera.
 *   setLetterbox(enabled)  2.35:1 bars. Also in Settings > Ship camera.
 *
 * Two-pass rendering (solar system only):
 *   A system spans millions of units, but the ship is 20 units long, and one
 *   depth range cannot serve both. So the world renders first with a near
 *   plane chosen from the distance to the nearest body, then the depth buffer
 *   is cleared and the ship renders with its own tight near/far. The ship
 *   lives on camera layer 1, the world on layer 0, lights on both.
 *   The galaxy renders in a single pass as before.
 *
 * Speed dust (solar system only):
 *   Specks fixed in space that stream past as the ship moves, so speed is
 *   visible when nothing else is near. They surround the CAMERA in a sphere
 *   that grows as you zoom out and fades smoothly to nothing at its edge,
 *   so no boundary is ever visible.
 *
 * Galaxy-only per-frame work (galaxy.update and the destination twinkle) is
 * skipped inside a system, so it cannot compound destination scale.
 *
 * Camera:
 *   Perspective, centered on the ship.
 *   Right-drag rotates the view without steering.
 *   Mouse wheel zooms from close inspection to the previous wide range.
 *   Starts behind/above the ship but does not automatically turn with it.
 *
 * Camera input/interpolation works while gameplay is paused.
 * No new animation loop or simulation updates.
 *
 * Settings contains Reset camera and the letterbox option. Camera
 * preferences remain session-only, outside expedition saves.
 */
export const SCENE_CAMERA_VERSION = 3;
export const SCENE_ENVIRONMENT_VERSION = 2;

const ENABLE_SCENE_EDITOR = false;
const DEFAULT_MODEL_YAW = 270;

const GALAXY_CLEAR_COLOR = 0x050719;
const SYSTEM_CLEAR_COLOR = 0x000103;
const SYSTEM_AMBIENT_COLOR = 0x1b2436;
// Classic look: a hard key light from the star and very little fill.
const SYSTEM_AMBIENT_INTENSITY = 0.4;
const DEFAULT_SYSTEM_RADAR_EXTENT = 5000;

// Solar-system rendering.
const SYSTEM_FAR = 5e7;
const SYSTEM_NEAR_MIN = 2;
const SYSTEM_NEAR_MAX = 20000;
const SYSTEM_SKY_RADIUS = 1e6;
const ENABLE_SPACE_DUST = true;
const DUST_COUNT = 900;
const DUST_BOX_MIN = 700;
const DUST_BOX_PER_DISTANCE = 6;
const DUST_COLOR = [.75, .83, 1];
const DUST_MAX_OPACITY = .6;

// Classic lens: 45 degrees normally, a longer lens for the orbit shot.
const CLASSIC_FOV = 45;
const ORBIT_SHOT_FOV = 32;
const ORBIT_SHOT_DISTANCE_SCALE = 2.2;
const ORBIT_SHOT_ELEVATION = .2;
const ORBIT_SHOT_BLEND_RATE = 1.5;
const FREE_BLEND_RATE = 12;
const FOV_BLEND_RATE = 2.5;
const LETTERBOX_ASPECT = 2.35;

const APPROVED_SCENE_CONTROLS = Object.freeze({
  shipScale: 0.25,
  destinationBrightness: 1,
  destinationTwinkle: 0.8,
  destinationTwinkleSpeed: 3,
  destinationSize: 1,
  coreLight: 8,
  ambientFill: 2
});

function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function createScene() {
  const TAU = Math.PI * 2;
  const canvas = document.querySelector('#game');

  if (!canvas) throw new Error('Missing #game canvas.');

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance'
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(GALAXY_CLEAR_COLOR);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = false;

  const isSoftwareGl = (() => {
    try {
      const gl = renderer.getContext?.();
      if (!gl) return false;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = ext
        ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name);
    } catch {
      return false;
    }
  })();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    CLASSIC_FOV,
    Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
    .02,
    GALAXY_RADIUS * 12
  );
  camera.name = 'Ship orbit camera';
  // Layer 0 is the world, layer 1 is the ship. The galaxy sees both.
  camera.layers.enable(1);

  const controls = ENABLE_SCENE_EDITOR
    ? { ...APPROVED_SCENE_CONTROLS }
    : APPROVED_SCENE_CONTROLS;

  let disposed = false;
  let width = Math.max(1, window.innerWidth);
  let height = Math.max(1, window.innerHeight);
  let lastPresentationTime = performance.now();

  let environment = 'galaxy';
  let systemRadarProvider = null;
  let cameraShot = null;
  let letterbox = false;
  let shipNear = .02;
  let shipFar = 2000;

  const target = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const viewOffset = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const boundingSphere = new THREE.Sphere();
  const rootWorld = new THREE.Vector3();

  let modelRadius = 12;
  let measuredScale = controls.shipScale;
  let orbitDistance = 55;
  let currentDistance = 55;
  let orbitAzimuth = 0;
  let orbitElevation = .38;
  let currentAzimuth = 0;
  let currentElevation = .38;
  let snapView = true;
  let drag = null;

  let loaded = null;
  let mixer = null;
  let loadId = 0;

  const minimumElevation = -Math.PI / 2 + .035;
  const maximumElevation = Math.PI / 2 - .035;

  function managementOpen() {
    return document.querySelector('#hud')?.dataset.managementOpen === 'true'
      || document.querySelector('#ship-management')?.hidden === false;
  }

  function clearFlightKeys() {
    for (const key in keys) delete keys[key];
  }

  function minimumDistance() {
    return Math.max(.5, modelRadius * 1.15);
  }

  function maximumDistance() {
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);

    return Math.max(
      minimumDistance() * 2,
      height / .015 / (2 * Math.tan(halfFov)),
      environment === 'galaxy' ? GALAXY_RADIUS * 2.6 : 0
    );
  }

  function clampDistance(value) {
    return THREE.MathUtils.clamp(
      value,
      minimumDistance(),
      maximumDistance()
    );
  }

  function defaultDistance() {
    const halfVertical = THREE.MathUtils.degToRad(camera.fov / 2);
    const halfHorizontal = Math.atan(
      Math.tan(halfVertical) * width / height
    );
    const limitingHalfAngle = Math.min(halfVertical, halfHorizontal);

    return clampDistance(
      modelRadius / Math.sin(limitingHalfAngle) * 1.25
    );
  }

  function behindAzimuth() {
    const heading = -Math.atan2(
      Math.sin(ship.angle) / TILT_Y,
      Math.cos(ship.angle)
    );

    const forwardX = Math.cos(heading);
    const forwardZ = -Math.sin(heading);

    return Math.atan2(-forwardX, -forwardZ);
  }

  function wrapAngle(value) {
    return Math.atan2(Math.sin(value), Math.cos(value));
  }

  // Pixel size for stars and dust so they look the same at 1080p and 4K.
  function pixelScale() {
    return Math.max(1, height * renderer.getPixelRatio() / 1080);
  }

  // The dust sphere grows with the camera's distance from the ship.
  function dustBoxSize() {
    return Math.max(DUST_BOX_MIN, currentDistance * DUST_BOX_PER_DISTANCE);
  }

  function updateLetterbox() {
    const barHeight = letterbox
      ? Math.max(0, (height - width / LETTERBOX_ASPECT) / 2)
      : 0;

    for (const bar of [letterboxTop, letterboxBottom]) {
      bar.style.height = `${Math.round(barHeight)}px`;
      bar.style.display = barHeight > 0 ? 'block' : 'none';
    }
  }

  let systemComposer = null;

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    orbitDistance = clampDistance(orbitDistance);
    currentDistance = clampDistance(currentDistance);

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 1.75)
    );
    renderer.setSize(width, height);

    if (systemComposer) {
      systemComposer.setPixelRatio(renderer.getPixelRatio());
      systemComposer.setSize(width, height);
    }

    updateStarSizes();
    updateLetterbox();
  }

  // The orbit shot's focus point (planet), or null for the free camera.
  function readShotFocus() {
    if (!cameraShot || environment !== 'solar-system') return null;

    try {
      const focus = cameraShot.focus();

      if (
        focus
        && Number.isFinite(focus.x)
        && Number.isFinite(focus.y)
        && Number.isFinite(focus.radius)
      ) {
        return focus;
      }
    } catch (error) {
      console.warn('Camera shot focus failed; returning to free camera.', error);
      cameraShot = null;
    }

    return null;
  }

  function applyShotDefaults() {
    orbitAzimuth = 0;
    orbitElevation = ORBIT_SHOT_ELEVATION;
    orbitDistance = clampDistance(
      defaultDistance() * ORBIT_SHOT_DISTANCE_SCALE
    );
  }

  function placeCamera(presentationDt) {
    target.set(ship.x, 0, ship.y);

    const focus = readShotFocus();
    let awayX = 0;
    let awayZ = 0;
    let awayAzimuth = 0;

    if (focus) {
      awayX = ship.x - focus.x;
      awayZ = ship.y - focus.y;

      const awayLength = Math.hypot(awayX, awayZ);

      if (awayLength > 1e-6) {
        awayX /= awayLength;
        awayZ /= awayLength;
        awayAzimuth = Math.atan2(awayX, awayZ);
      } else {
        awayX = 0;
        awayZ = 0;
      }
    }

    const rate = focus ? ORBIT_SHOT_BLEND_RATE : FREE_BLEND_RATE;
    const blend = 1 - Math.exp(-rate * presentationDt);
    const desiredDistance = clampDistance(orbitDistance);
    const desiredAzimuth = focus
      ? wrapAngle(awayAzimuth + orbitAzimuth)
      : orbitAzimuth;
    const desiredFov = focus ? ORBIT_SHOT_FOV : CLASSIC_FOV;

    if (snapView) {
      currentDistance = desiredDistance;
      currentAzimuth = desiredAzimuth;
      currentElevation = orbitElevation;
      camera.fov = desiredFov;
    } else {
      currentDistance = Math.exp(THREE.MathUtils.lerp(
        Math.log(Math.max(.001, currentDistance)),
        Math.log(desiredDistance),
        blend
      ));

      currentAzimuth += wrapAngle(
        desiredAzimuth - currentAzimuth
      ) * blend;

      currentElevation = THREE.MathUtils.lerp(
        currentElevation,
        orbitElevation,
        blend
      );

      camera.fov += (desiredFov - camera.fov)
        * (1 - Math.exp(-FOV_BLEND_RATE * presentationDt));
    }

    currentAzimuth = wrapAngle(currentAzimuth);
    currentDistance = clampDistance(currentDistance);

    const horizontal = Math.cos(currentElevation) * currentDistance;

    viewOffset.set(
      Math.sin(currentAzimuth) * horizontal,
      Math.sin(currentElevation) * currentDistance,
      Math.cos(currentAzimuth) * horizontal
    );

    camera.position.copy(target).add(viewOffset);
    camera.up.set(0, 1, 0);

    // The orbit shot looks slightly toward the planet, which puts the ship
    // off-center and the planet's limb behind it.
    aim.copy(target);

    if (focus) {
      aim.x -= awayX * currentDistance * .25;
      aim.z -= awayZ * currentDistance * .25;
      aim.y += currentDistance * .03;
    }

    camera.lookAt(aim);

    shipNear = Math.max(
      .02,
      Math.min(currentDistance * .001, modelRadius * .02)
    );
    shipFar = Math.max(
      1500,
      currentDistance + modelRadius * 60 + dustBoxSize()
    );

    if (environment === 'galaxy') {
      camera.near = shipNear;
      camera.far = Math.max(
        GALAXY_RADIUS * 12,
        currentDistance + GALAXY_RADIUS * 5
      );
    }

    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    snapView = false;
  }

  function stopDrag() {
    if (!drag) return;

    const id = drag.id;
    drag = null;

    try {
      if (canvas.hasPointerCapture?.(id)) {
        canvas.releasePointerCapture(id);
      }
    } catch {
      // Capture may already have been released by the browser.
    }
  }

  function resetCameraView() {
    if (disposed) return;

    stopDrag();

    if (cameraShot && environment === 'solar-system') {
      applyShotDefaults();
      return;
    }

    orbitDistance = defaultDistance();
    orbitAzimuth = behindAzimuth();
    orbitElevation = .38;
  }

  function wheel(event) {
    if (disposed || managementOpen()) return;
    event.preventDefault();

    let delta = event.deltaY;

    if (event.deltaMode === 1) delta *= 16;
    else if (event.deltaMode === 2) delta *= height;

    delta = THREE.MathUtils.clamp(delta, -500, 500);

    orbitDistance = clampDistance(
      orbitDistance * Math.exp(delta * .0015)
    );
  }

  function pointerDown(event) {
    if (
      disposed
      || managementOpen()
      || event.button !== 2
    ) {
      return;
    }

    event.preventDefault();
    stopDrag();

    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY
    };

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Window pointerup/blur also terminate the gesture.
    }
  }

  function pointerMove(event) {
    if (!drag || drag.id !== event.pointerId) return;

    if (managementOpen()) {
      stopDrag();
      return;
    }

    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;

    drag.x = event.clientX;
    drag.y = event.clientY;

    orbitAzimuth = wrapAngle(orbitAzimuth - dx * .006);
    orbitElevation = THREE.MathUtils.clamp(
      orbitElevation + dy * .006,
      minimumElevation,
      maximumElevation
    );

    event.preventDefault();
  }

  function pointerEnd(event) {
    if (drag?.id === event.pointerId) stopDrag();
  }

  function contextMenu(event) {
    event.preventDefault();
  }

  function managementChanged() {
    stopDrag();
  }

  // Letterbox bars (off by default). They never intercept the mouse.
  document.getElementById('andromeda-letterbox-top')?.remove();
  document.getElementById('andromeda-letterbox-bottom')?.remove();

  function makeBar(id, edge) {
    const bar = document.createElement('div');
    bar.id = id;
    bar.style.cssText =
      `position:fixed;left:0;right:0;${edge}:0;height:0;display:none;`
      + 'background:#000;pointer-events:none;z-index:2;';
    document.body.appendChild(bar);
    return bar;
  }

  const letterboxTop = makeBar('andromeda-letterbox-top', 'top');
  const letterboxBottom = makeBar('andromeda-letterbox-bottom', 'bottom');

  // Star and dust sprites share one soft round dot.
  const dotCanvas = document.createElement('canvas');
  dotCanvas.width = 32;
  dotCanvas.height = 32;

  {
    const context = dotCanvas.getContext('2d');
    const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(.35, 'rgba(255,255,255,.85)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 32, 32);
  }

  const dotTexture = new THREE.CanvasTexture(dotCanvas);

  window.addEventListener('resize', resize);
  window.addEventListener('blur', stopDrag);
  window.addEventListener('pointerup', pointerEnd);
  window.addEventListener('pointercancel', pointerEnd);
  window.addEventListener(
    'andromeda:management-changed',
    managementChanged
  );

  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('lostpointercapture', stopDrag);
  canvas.addEventListener('contextmenu', contextMenu);

  const coreLight = new THREE.PointLight(
    0xffd5a0,
    GALAXY_RADIUS * .45 * controls.coreLight,
    0,
    1
  );
  coreLight.position.set(0, 0, 0);
  coreLight.castShadow = false;
  scene.add(coreLight);

  const ambient = new THREE.AmbientLight(
    0xc4b8cc,
    controls.ambientFill
  );
  scene.add(ambient);

  // Dim fill used only inside a solar system.
  const systemAmbient = new THREE.AmbientLight(
    SYSTEM_AMBIENT_COLOR,
    SYSTEM_AMBIENT_INTENSITY
  );
  systemAmbient.visible = false;
  scene.add(systemAmbient);

  // Fixed sky for solar systems: three layers of stars that differ in size
  // and brightness. Real stars do not shift with a ship's movement, so the
  // sky follows the camera. Drawn first, never writes depth.
  const skyGroup = new THREE.Group();
  skyGroup.visible = false;
  skyGroup.frustumCulled = false;
  const skyMaterials = [];
  const skySharpMaterials = [];
  const skyLayers = [];
  const skyGeometries = [];

  {
    const random = seededRandom(20260312);
    const tints = [
      [1, 1, 1],
      [.75, .86, 1],
      [1, .93, .76],
      [1, .78, .62],
      [.84, .92, 1]
    ];

    const initialVisuals = getProceduralVisualSettings();

    for (const layer of [
      { count: 2800, size: 1.2, sharpSize: 1.35, intensity: .58 },
      { count: 950, size: 1.8, sharpSize: 2.05, intensity: .84 },
      { count: 180, size: 2.6, sharpSize: 2.95, intensity: 1.05 }
    ]) {
      const positions = new Float32Array(layer.count * 3);
      const colors = new Float32Array(layer.count * 3);
      const sizeMul = new Float32Array(layer.count);

      for (let i = 0; i < layer.count; i++) {
        const z = random() * 2 - 1;
        const angle = random() * TAU;
        const ring = Math.sqrt(1 - z * z);
        const tint = tints[Math.floor(random() * tints.length)];
        const level = layer.intensity * (.42 + .58 * random());

        positions[i * 3] = Math.cos(angle) * ring * SYSTEM_SKY_RADIUS;
        positions[i * 3 + 1] = z * SYSTEM_SKY_RADIUS;
        positions[i * 3 + 2] = Math.sin(angle) * ring * SYSTEM_SKY_RADIUS;

        colors[i * 3] = tint[0] * level;
        colors[i * 3 + 1] = tint[1] * level;
        colors[i * 3 + 2] = tint[2] * level;
        sizeMul[i] = 0.72 + 0.68 * random();
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(positions, 3)
      );
      geometry.setAttribute(
        'color',
        new THREE.BufferAttribute(colors, 3)
      );
      geometry.setAttribute(
        'aSizeMul',
        new THREE.BufferAttribute(sizeMul, 1)
      );

      const classicMaterial = new THREE.PointsMaterial({
        size: layer.size,
        vertexColors: true,
        map: dotTexture,
        alphaTest: .3,
        transparent: false,
        depthTest: false,
        depthWrite: false,
        sizeAttenuation: false
      });
      classicMaterial.userData.baseSize = layer.size;

      const sharpMaterial = new THREE.ShaderMaterial({
        uniforms: {
          uPointSize: { value: layer.sharpSize },
          uPixelRatio: { value: 1 }
        },
        vertexShader: `
          attribute vec3 color;
          attribute float aSizeMul;
          varying vec3 vColor;
          uniform float uPointSize;
          uniform float uPixelRatio;
          void main() {
            vColor = color;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = max(1.0, uPointSize * uPixelRatio * aSizeMul);
          }
        `,
        fragmentShader: `
          varying vec3 vColor;
          void main() {
            vec2 uv = gl_PointCoord - vec2(0.5);
            float d2 = dot(uv, uv) * 4.0;
            if (d2 > 1.0) discard;
            float core = exp(-d2 * 16.0);
            float halo = exp(-d2 * 4.2) * 0.22;
            float alpha = clamp(core + halo, 0.0, 1.0);
            vec3 sc = vColor * (core * 1.45 + halo);
            vec3 ov = max(sc - 0.62, 0.0);
            sc = min(sc, vec3(0.62)) + 0.26 * (1.0 - exp(-ov / 0.26));
            gl_FragColor = vec4(sc, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        transparent: false,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false
      });
      sharpMaterial.userData.baseSize = layer.sharpSize;

      const points = new THREE.Points(
        geometry,
        initialVisuals.enabled ? sharpMaterial : classicMaterial
      );
      points.frustumCulled = false;
      points.renderOrder = -1000;
      skyGroup.add(points);
      skyMaterials.push(classicMaterial);
      skySharpMaterials.push(sharpMaterial);
      skyLayers.push({ points, classicMaterial, sharpMaterial });
      skyGeometries.push(geometry);
    }
  }

  scene.add(skyGroup);

  // Speed dust. Each speck has a fixed spot in a unit cube that repeats
  // through space; only the specks inside a sphere around the camera are
  // lit, fading smoothly to black at the sphere's edge (additive blending
  // makes black invisible), so there is never a visible boundary.
  const dustUnit = new Float64Array(DUST_COUNT * 3);
  const dustGeometry = new THREE.BufferGeometry();
  const dustPositions = new Float32Array(DUST_COUNT * 3);
  const dustColors = new Float32Array(DUST_COUNT * 3);

  {
    const random = seededRandom(7741);

    for (let i = 0; i < DUST_COUNT * 3; i++) {
      dustUnit[i] = random();
    }
  }

  dustGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(dustPositions, 3)
  );
  dustGeometry.setAttribute(
    'color',
    new THREE.BufferAttribute(dustColors, 3)
  );

  const dustMaterial = new THREE.PointsMaterial({
    size: 2,
    vertexColors: true,
    map: dotTexture,
    alphaTest: .01,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: false
  });
  dustMaterial.userData.baseSize = 2;

  const dust = new THREE.Points(dustGeometry, dustMaterial);
  dust.frustumCulled = false;
  dust.visible = false;
  dust.layers.set(1);
  scene.add(dust);

  function updateStarSizes() {
    const scale = pixelScale();

    for (const material of [...skyMaterials, dustMaterial]) {
      material.size = material.userData.baseSize * scale;
    }

    for (const material of skySharpMaterials) {
      material.uniforms.uPixelRatio.value = scale;
    }
  }

  function wrapDust(value, box) {
    return ((value + box / 2) % box + box) % box - box / 2;
  }

  function updateDust() {
    if (!ENABLE_SPACE_DUST || environment !== 'solar-system') {
      dust.visible = false;
      return;
    }

    const speed = Math.hypot(ship.vx, ship.vy);
    const opacity = THREE.MathUtils.clamp(
      (speed - 30) / 400,
      0,
      DUST_MAX_OPACITY
    );

    dustMaterial.opacity = opacity;
    dust.visible = opacity > .01;

    if (!dust.visible) return;

    const box = dustBoxSize();
    const radius = box / 2;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;

    dust.position.copy(camera.position);

    for (let i = 0; i < DUST_COUNT; i++) {
      const x = wrapDust(dustUnit[i * 3] * box - cx, box);
      const y = wrapDust(dustUnit[i * 3 + 1] * box - cy, box);
      const z = wrapDust(dustUnit[i * 3 + 2] * box - cz, box);

      dustPositions[i * 3] = x;
      dustPositions[i * 3 + 1] = y;
      dustPositions[i * 3 + 2] = z;

      // Smooth falloff to zero at the sphere's edge.
      const fraction = Math.hypot(x, y, z) / radius;
      const fade = fraction >= 1 ? 0 : (1 - fraction * fraction) ** 2;

      dustColors[i * 3] = DUST_COLOR[0] * fade;
      dustColors[i * 3 + 1] = DUST_COLOR[1] * fade;
      dustColors[i * 3 + 2] = DUST_COLOR[2] * fade;
    }

    dustGeometry.attributes.position.needsUpdate = true;
    dustGeometry.attributes.color.needsUpdate = true;
  }

  resize();

  // Everything createGalaxy adds to the scene, so it can be hidden as a unit.
  const objectsBeforeGalaxy = new Set(scene.children);
  const galaxy = createGalaxy(scene, GALAXY_RADIUS);
  const galaxyObjects = scene.children.filter(
    object => !objectsBeforeGalaxy.has(object)
      && object !== skyGroup
      && object !== dust
  );

  const sphere = new THREE.SphereGeometry(1, 40, 24);
  const shipRoot = new THREE.Group();
  const modelSlot = new THREE.Group();
  const placeholder = new THREE.Group();

  shipRoot.add(modelSlot, placeholder);
  shipRoot.scale.setScalar(controls.shipScale);
  scene.add(shipRoot);

  // Soft studio fill for the ship only, so its shaded side is not near-black.
  const shipEnv = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

  function prepare(root) {
    root.traverse(object => {
      // The ship renders on its own layer so a solar system can draw it in
      // a separate depth pass.
      object.layers.set(1);

      if (!object.isMesh) return;

      object.renderOrder = -10;
      object.castShadow = false;
      object.receiveShadow = false;

      for (const material of (
        Array.isArray(object.material)
          ? object.material
          : [object.material]
      )) {
        if (material) {
          material.depthTest = true;
          // Blender-authored values are too hot for this scene's lights and exposure.
          if (material.isMeshStandardMaterial && !material.userData.shipTuned) {
            material.userData.shipTuned = true;
            material.color.multiplyScalar(0.4);
            material.emissiveIntensity = Math.min(material.emissiveIntensity, 1);
            material.envMap = shipEnv;
            material.envMapIntensity = 0.6;
          }
        }
      }
    });
  }

  const hull = new THREE.MeshStandardMaterial({
    color: 0xbacbd7,
    metalness: .55,
    roughness: .42
  });

  const engine = new THREE.MeshStandardMaterial({
    color: 0x37afff,
    emissive: 0x078bff,
    emissiveIntensity: 3
  });

  const collector = new THREE.MeshBasicMaterial({
    color: 0xff695c
  });

  function part(
    geometry, material,
    x, y, z,
    sx = 1, sy = 1, sz = 1
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    placeholder.add(mesh);
  }

  part(sphere, hull, 12, 0, 0, 28, 4, 16);
  part(sphere, hull, -12, -2, 0, 25, 5, 9);

  for (const z of [-17, 17]) {
    part(
      new THREE.BoxGeometry(22, 2, 2),
      hull, -20, 1, z * .6
    );
    part(
      new THREE.BoxGeometry(32, 4, 5),
      hull, -26, 3, z
    );
    part(
      new THREE.BoxGeometry(22, 1, 5.2),
      engine, -26, 5.1, z
    );
    part(sphere, collector, -10, 3, z, 2.5, 2, 2);
  }

  prepare(placeholder);

  function measureShip(resetDistance = false) {
    const visibleModel = loaded || placeholder;

    shipRoot.scale.setScalar(controls.shipScale);
    shipRoot.updateWorldMatrix(true, true);

    bounds.setFromObject(visibleModel);
    bounds.getBoundingSphere(boundingSphere);
    shipRoot.getWorldPosition(rootWorld);

    const radius = boundingSphere.radius
      + boundingSphere.center.distanceTo(rootWorld);

    if (Number.isFinite(radius) && radius > 0) {
      modelRadius = radius;
    }

    measuredScale = controls.shipScale;

    if (resetDistance) {
      orbitDistance = defaultDistance();
      currentDistance = orbitDistance;
    } else {
      orbitDistance = clampDistance(orbitDistance);
      currentDistance = clampDistance(currentDistance);
    }
  }

  const pulse = new THREE.Mesh(
    new THREE.RingGeometry(.985, 1, 120),
    new THREE.MeshBasicMaterial({
      color: 0x65dcff,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );

  pulse.rotation.x = -Math.PI / 2;
  pulse.position.y = 3;
  pulse.visible = false;
  scene.add(pulse);

  const yawSlider = document.querySelector('#model-yaw');
  const yawReadout = document.querySelector('#model-yaw-value');
  let yaw = DEFAULT_MODEL_YAW;

  function updateYaw() {
    if (yawSlider && Number.isFinite(Number(yawSlider.value))) {
      yaw = Number(yawSlider.value);
    }

    modelSlot.rotation.y = THREE.MathUtils.degToRad(-yaw);

    if (yawReadout) {
      yawReadout.textContent = `${yaw} deg`;
    }
  }

  function resetYaw() {
    yaw = DEFAULT_MODEL_YAW;
    if (yawSlider) yawSlider.value = String(yaw);
    updateYaw();
  }

  yawSlider?.addEventListener('input', updateYaw);
  resetYaw();

  const draco = new DRACOLoader();
  draco.setDecoderPath(
    'https://www.gstatic.com/draco/versioned/decoders/1.5.7/'
  );

  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  const status = document.querySelector('#model-status');

  function message(text) {
    if (status) status.textContent = text;
  }

  function disposeModel(root) {
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();

    root.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (!object.material) return;

      for (const material of (
        Array.isArray(object.material)
          ? object.material
          : [object.material]
      )) {
        if (!material) continue;
        materials.add(material);

        for (const value of Object.values(material)) {
          if (value?.isTexture) textures.add(value);
        }
      }
    });

    for (const texture of textures) texture.dispose();
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
  }

  function stopMixer() {
    if (!mixer) return;
    mixer.stopAllAction();
    mixer.uncacheRoot(mixer.getRoot());
    mixer = null;
  }

  async function loadShip(url) {
    if (disposed) return;

    const id = ++loadId;
    message('Loading ship...');

    let pending = null;
    let nextMixer = null;

    try {
      const gltf = await loader.loadAsync(url);
      pending = gltf.scene;

      if (disposed || id !== loadId) {
        disposeModel(pending);
        return;
      }

      pending.updateMatrixWorld(true);

      {
        // Drop leftover objects far from the hull so they cannot shrink the ship.
        const infos = [];
        pending.traverse(o => {
          if (o.isMesh && o.geometry?.attributes?.position) {
            infos.push({ mesh: o, box: new THREE.Box3().setFromObject(o) });
          }
        });
        for (const i of infos) {
          i.verts = i.mesh.geometry.attributes.position.count;
          i.diag = i.box.getSize(new THREE.Vector3()).length();
        }
        if (infos.length) {
          const anchor = infos.reduce((a, b) => (b.verts > a.verts ? b : a));
          const anchorCenter = anchor.box.getCenter(new THREE.Vector3());
          const reach = Math.max(anchor.diag * 3, 1e-6);
          for (const i of infos) {
            if (i === anchor) continue;
            const dist = i.box.getCenter(new THREE.Vector3()).distanceTo(anchorCenter);
            if (dist > reach) {
              console.warn('Ship loader: dropped distant stray mesh "' + i.mesh.name + '" at distance ' + dist.toFixed(1));
              i.mesh.removeFromParent();
            }
          }
        }
      }
      const modelBounds = new THREE.Box3().setFromObject(pending);
      const size = modelBounds.getSize(new THREE.Vector3());
      const center = modelBounds.getCenter(new THREE.Vector3());
      const length = Math.max(size.x, size.y, size.z);

      if (!Number.isFinite(length) || length <= 0) {
        throw new Error('The model has empty or invalid bounds.');
      }

      const centered = new THREE.Group();
      centered.position.copy(center).negate();
      centered.add(pending);

      const wrapper = new THREE.Group();
      wrapper.add(centered);
      wrapper.scale.setScalar(80 / length);
      prepare(wrapper);

      nextMixer = gltf.animations.length
        ? new THREE.AnimationMixer(pending)
        : null;

      if (nextMixer) {
        for (const clip of gltf.animations) {
          nextMixer.clipAction(clip).play();
        }
      }

      stopMixer();

      if (loaded) {
        modelSlot.remove(loaded);
        disposeModel(loaded);
      }

      loaded = wrapper;
      mixer = nextMixer;
      nextMixer = null;

      modelSlot.add(wrapper);
      placeholder.visible = false;

      resetYaw();
      measureShip(true);
      snapView = true;

      pending = null;
      message(`Ship loaded - model yaw ${DEFAULT_MODEL_YAW} deg`);
    } catch (error) {
      if (nextMixer) {
        nextMixer.stopAllAction();
        nextMixer.uncacheRoot(nextMixer.getRoot());
      }

      if (pending) disposeModel(pending);
      console.error(error);

      if (!disposed && id === loadId) {
        message(
          'Load failed; current ship retained. '
          + 'Check the console or use a self-contained GLB.'
        );
      }
    }
  }

  const picker = document.querySelector('#ship-file');

  async function pick(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);

    try {
      await loadShip(url);
    } finally {
      URL.revokeObjectURL(url);
      event.target.value = '';
    }
  }

  picker?.addEventListener('change', pick);

  // Single-camera controls in the existing Settings page.
  document.getElementById('andromeda-camera-settings')?.remove();

  const cameraSettings = document.createElement('section');
  cameraSettings.id = 'andromeda-camera-settings';
  cameraSettings.innerHTML = `
    <h3>Ship camera</h3>
    <p class="sm-muted">
      The orbital camera follows your ship.
      Hold the right mouse button and drag to rotate the view.
      Use the mouse wheel over the galaxy to zoom in or out.
      Left-click still selects destinations.
    </p>
    <div class="sm-actions">
      <button type="button" data-camera-reset>Reset camera</button>
    </div>
    <p class="sm-muted">
      Reset returns to a comfortable view behind and above the ship.
      The view does not automatically rotate with the ship afterward.
      Camera controls work while paused and do not change your course.
    </p>
    <p class="sm-muted">
      Close zoom can crop parts of the ship for inspection.
      Camera angle and zoom are session-only, not expedition-save data.
    </p>
    <label class="sm-muted">
      <input type="checkbox" data-letterbox>
      Cinematic letterbox (2.35:1)
    </label>
  `;

  document.getElementById('sm-page-settings')
    ?.appendChild(cameraSettings);

  function cameraSettingsClick(event) {
    const button = event.target.closest?.('[data-camera-reset]');
    if (!button || !cameraSettings.contains(button)) return;

    resetCameraView();

    if (event.detail > 0) {
      button.blur();
    }
  }

  function setLetterbox(enabled) {
    letterbox = Boolean(enabled);

    const box = cameraSettings.querySelector('[data-letterbox]');
    if (box) box.checked = letterbox;

    updateLetterbox();
  }

  function cameraSettingsChange(event) {
    if (event.target?.matches?.('[data-letterbox]')) {
      setLetterbox(event.target.checked);
    }
  }

  cameraSettings.addEventListener('click', cameraSettingsClick);
  cameraSettings.addEventListener('change', cameraSettingsChange);

  measureShip(true);
  orbitAzimuth = behindAzimuth();

  // Retained scene editor, hidden and disabled during normal gameplay.
  const editor = document.createElement('section');
  editor.id = 'ship-light-destination-controls';
  editor.hidden = !ENABLE_SCENE_EDITOR;
  editor.inert = !ENABLE_SCENE_EDITOR;
  editor.setAttribute('aria-hidden', String(!ENABLE_SCENE_EDITOR));
  editor.style.cssText =
    'position:fixed;left:12px;top:12px;width:340px;max-height:88vh;'
    + 'overflow:auto;z-index:10000;background:#050918;color:#d9efff;'
    + 'border:1px solid #476379;padding:12px;font:12px/1.45 system-ui;';

  if (!ENABLE_SCENE_EDITOR) editor.style.display = 'none';

  const heading = document.createElement('div');
  heading.textContent = 'SHIP / LIGHT / 25 DESTINATIONS';
  editor.appendChild(heading);

  const readout = document.createElement('textarea');
  readout.readOnly = true;
  readout.style.cssText =
    'width:100%;height:170px;box-sizing:border-box;';

  function refreshReadout() {
    readout.value = JSON.stringify({ sceneControls: controls }, null, 2);
  }

  const inputs = new Map();

  for (const [key, label, min, max, step] of [
    ['shipScale', 'Ship scale', .05, 5, .01],
    ['destinationBrightness', 'Destination brightness', 0, 4, .01],
    ['destinationTwinkle', 'Twinkle depth', 0, .8, .01],
    ['destinationTwinkleSpeed', 'Twinkle speed', 0, 3, .05],
    ['destinationSize', 'Destination glow size', .5, 3, .05],
    ['coreLight', 'Core illumination', 0, 8, .05],
    ['ambientFill', 'Ambient fill', 0, 2, .01]
  ]) {
    const row = document.createElement('label');
    row.style.cssText =
      'display:grid;grid-template-columns:1fr 60px;'
      + 'gap:3px;margin-top:8px;';

    const text = document.createElement('span');
    text.textContent = label;

    const value = document.createElement('output');
    value.textContent = String(controls[key]);

    const input = document.createElement('input');
    Object.assign(input, {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(controls[key]),
      disabled: !ENABLE_SCENE_EDITOR
    });

    input.style.cssText = 'grid-column:1/3;width:100%;';

    input.oninput = () => {
      if (!ENABLE_SCENE_EDITOR) return;
      controls[key] = Number(input.value);
      value.textContent = input.value;
      refreshReadout();
    };

    row.append(text, value, input);
    editor.appendChild(row);
    inputs.set(key, { input, value });
  }

  editor.appendChild(readout);
  refreshReadout();

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy combined galaxy + scene settings';

  const copyStatus = document.createElement('div');

  copy.onclick = async () => {
    if (!ENABLE_SCENE_EDITOR) return;

    let result = { sceneControls: { ...controls } };

    const galaxyReadout = document.querySelector(
      '#galaxy-tuning-panel textarea[data-galaxy-settings]'
    ) || document.querySelector('#galaxy-tuning-panel textarea');

    if (galaxyReadout) {
      try {
        result = {
          ...JSON.parse(galaxyReadout.value),
          sceneControls: { ...controls }
        };
      } catch {
        copyStatus.textContent = 'Could not read galaxy JSON.';
        return;
      }
    }

    const text = JSON.stringify(result, null, 2);

    try {
      await navigator.clipboard.writeText(text);
      copyStatus.textContent = 'Copied.';
    } catch {
      readout.value = text;
      readout.focus();
      readout.select();
      copyStatus.textContent =
        'Selected. Press Ctrl+C or Command+C.';
    }
  };

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Reset approved scene values';

  reset.onclick = () => {
    if (!ENABLE_SCENE_EDITOR) return;

    Object.assign(controls, APPROVED_SCENE_CONTROLS);

    for (const [key, field] of inputs) {
      field.input.value = String(controls[key]);
      field.value.textContent = String(controls[key]);
    }

    refreshReadout();
  };

  editor.append(copy, reset, copyStatus);
  editor.addEventListener('keydown', event => event.stopPropagation());
  editor.addEventListener(
    'wheel',
    event => event.stopPropagation(),
    { passive: true }
  );
  editor.addEventListener('pointerdown', clearFlightKeys);

  if (!ENABLE_SCENE_EDITOR) {
    for (const element of editor.querySelectorAll(
      'input,select,textarea,button'
    )) {
      element.disabled = true;
    }
  }

  document.body.appendChild(editor);

  const destinationColors = galaxy.destinations.map(
    d => d.star.material.color.clone()
  );

  const radarCanvas = document.querySelector('#radar');
  const radar = radarCanvas?.getContext('2d');

  function drawRadar() {
    if (!radar) return;

    const w = radarCanvas.width;
    const h = radarCanvas.height;
    if (!w || !h) return;

    const cx = w / 2;
    const cy = h / 2;
    const scale = Math.min(w, h) * .46 / GALAXY_RADIUS;

    radar.clearRect(0, 0, w, h);
    radar.fillStyle = '#050719';
    radar.fillRect(0, 0, w, h);

    radar.save();
    radar.translate(cx, cy);
    radar.scale(1, .65);

    const glow = radar.createRadialGradient(
      0, 0, 0, 0, 0, GALAXY_RADIUS * scale
    );

    glow.addColorStop(0, 'rgba(255,209,146,.65)');
    glow.addColorStop(.25, 'rgba(233,150,141,.3)');
    glow.addColorStop(1, 'rgba(94,90,150,0)');

    radar.fillStyle = glow;
    radar.beginPath();
    radar.arc(0, 0, GALAXY_RADIUS * scale, 0, TAU);
    radar.fill();
    radar.restore();

    radar.strokeStyle = 'rgba(40,114,146,.55)';
    radar.beginPath();
    radar.moveTo(cx, 0);
    radar.lineTo(cx, h);
    radar.moveTo(0, cy);
    radar.lineTo(w, cy);
    radar.stroke();

    radar.fillStyle = '#c5c6dc';

    for (const d of galaxy.destinations) {
      radar.beginPath();
      radar.arc(
        cx + d.x * scale,
        cy + d.y * scale,
        1.3, 0, TAU
      );
      radar.fill();
    }

    radar.fillStyle = '#fff';
    radar.beginPath();
    radar.arc(
      cx + ship.x * scale,
      cy + ship.y * scale,
      3, 0, TAU
    );
    radar.fill();
  }

  function readSystemInfo() {
    try {
      return systemRadarProvider ? systemRadarProvider() : null;
    } catch (error) {
      console.warn('System radar provider failed:', error);
      return null;
    }
  }

  // Radar for inside a solar system. Body positions come from the provider.
  function drawSystemRadar(info) {
    if (!radar) return;

    const w = radarCanvas.width;
    const h = radarCanvas.height;
    if (!w || !h) return;

    const extent = Number.isFinite(info?.extent) && info.extent > 0
      ? info.extent
      : DEFAULT_SYSTEM_RADAR_EXTENT;

    const cx = w / 2;
    const cy = h / 2;
    const scale = Math.min(w, h) * .46 / extent;

    radar.clearRect(0, 0, w, h);
    radar.fillStyle = '#03040c';
    radar.fillRect(0, 0, w, h);

    radar.strokeStyle = 'rgba(40,114,146,.55)';
    radar.beginPath();
    radar.moveTo(cx, 0);
    radar.lineTo(cx, h);
    radar.moveTo(0, cy);
    radar.lineTo(w, cy);
    radar.stroke();

    for (const body of Array.isArray(info?.bodies) ? info.bodies : []) {
      if (!Number.isFinite(body?.x) || !Number.isFinite(body?.y)) continue;

      const radius = Number.isFinite(body.radius)
        ? Math.max(1.3, body.radius * scale)
        : 1.3;

      radar.fillStyle = typeof body.color === 'string' ? body.color : '#c5c6dc';
      radar.beginPath();
      radar.arc(
        cx + body.x * scale,
        cy + body.y * scale,
        Math.min(radius, 12), 0, TAU
      );
      radar.fill();
    }

    radar.fillStyle = '#fff';
    radar.beginPath();
    radar.arc(
      cx + ship.x * scale,
      cy + ship.y * scale,
      3, 0, TAU
    );
    radar.fill();
  }

  // Distance from the ship to the nearest body's reach (surface plus moons
  // and rings). Nothing in the world can be closer than this, so half of it
  // is a safe near plane for the world pass.
  function nearestClearance(info) {
    let best = Infinity;

    for (const body of Array.isArray(info?.bodies) ? info.bodies : []) {
      if (!Number.isFinite(body?.x) || !Number.isFinite(body?.y)) continue;

      const reach = Number.isFinite(body.reach) && body.reach > 0
        ? body.reach
        : (Number.isFinite(body.radius) ? body.radius : 0);

      best = Math.min(
        best,
        Math.hypot(ship.x - body.x, ship.y - body.y) - reach
      );
    }

    return Math.max(0, best);
  }

  function setClip(near, far) {
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }

  // Lights must be visible to both layers so the ship pass is lit.
  function shareLightsWithShipLayer() {
    scene.traverse(object => {
      if (object.isLight && !object.layers.isEnabled(1)) {
        object.layers.enable(1);
      }
    });
  }

  class SolarSystemDepthSplitPass extends Pass {
    constructor() {
      super();
      this.needsSwap = false;
      this.worldNear = SYSTEM_NEAR_MIN;
    }

    render(glRenderer, writeBuffer, readBuffer) {
      const previousAutoClear = glRenderer.autoClear;
      const previousClearColor = new THREE.Color();
      glRenderer.getClearColor(previousClearColor);
      const previousClearAlpha = glRenderer.getClearAlpha();

      try {
        glRenderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
        glRenderer.setClearColor(SYSTEM_CLEAR_COLOR, 1);
        glRenderer.autoClear = false;
        glRenderer.clear(true, true, true);

        // Pass 1: the world.
        camera.layers.set(0);
        setClip(this.worldNear, SYSTEM_FAR);
        glRenderer.render(scene, camera);

        // Pass 2: the ship and dust, in a fresh depth buffer.
        glRenderer.clearDepth();
        camera.layers.set(1);
        setClip(shipNear, shipFar);
        glRenderer.render(scene, camera);
      } finally {
        camera.layers.enable(0);
        camera.layers.enable(1);
        setClip(this.worldNear, SYSTEM_FAR);
        glRenderer.setClearColor(previousClearColor, previousClearAlpha);
        glRenderer.autoClear = previousAutoClear;
      }
    }
  }

  let depthSplitPass = null;
  let bloomPass = null;
  let outputPass = null;

  function ensureSystemComposer() {
    if (systemComposer) return systemComposer;

    const pixelRatio = renderer.getPixelRatio();
    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.round(width * pixelRatio)),
      Math.max(1, Math.round(height * pixelRatio)),
      {
        type: THREE.HalfFloatType,
        depthBuffer: true,
        stencilBuffer: false
      }
    );
    renderTarget.texture.name = 'SolarSystemHDR';

    systemComposer = new EffectComposer(renderer, renderTarget);
    systemComposer.setPixelRatio(pixelRatio);
    systemComposer.setSize(width, height);

    depthSplitPass = new SolarSystemDepthSplitPass();
    const preset = getQualityPresetConfig(getProceduralVisualSettings().quality);
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.36 * preset.bloomScale,
      0.42,
      0.92
    );
    outputPass = new OutputPass();

    systemComposer.addPass(depthSplitPass);
    systemComposer.addPass(bloomPass);
    systemComposer.addPass(outputPass);

    return systemComposer;
  }

  function syncVisualSettings() {
    if (disposed) return;
    const vs = getProceduralVisualSettings();
    const preset = getQualityPresetConfig(vs.quality);

    for (const layer of skyLayers) {
      layer.points.material = vs.enabled
        ? layer.sharpMaterial
        : layer.classicMaterial;
    }

    if (bloomPass) {
      bloomPass.strength = 0.36 * preset.bloomScale;
    }

    updateStarSizes();
  }

  const unsubscribeVisualSettings = onProceduralVisualSettingsChanged(syncVisualSettings);
  syncVisualSettings();

  function renderSystem(info) {
    const worldNear = THREE.MathUtils.clamp(
      nearestClearance(info) * .5,
      SYSTEM_NEAR_MIN,
      SYSTEM_NEAR_MAX
    );

    const vs = getProceduralVisualSettings();
    const useBloom = vs.enabled && vs.bloom && !isSoftwareGl;

    if (useBloom) {
      try {
        shareLightsWithShipLayer();
        skyGroup.position.copy(camera.position);
        const composer = ensureSystemComposer();
        depthSplitPass.worldNear = worldNear;
        composer.render();
        return;
      } catch (err) {
        console.warn('Bloom composer failed; falling back to direct system render.', err);
      }
    }

    const previousAutoClear = renderer.autoClear;

    try {
      shareLightsWithShipLayer();
      skyGroup.position.copy(camera.position);

      renderer.setRenderTarget(null);
      renderer.autoClear = false;
      renderer.clear();

      // Pass 1: the world.
      camera.layers.set(0);
      setClip(worldNear, SYSTEM_FAR);
      renderer.render(scene, camera);

      // Pass 2: the ship and dust, in a fresh depth buffer.
      renderer.clearDepth();
      camera.layers.set(1);
      setClip(shipNear, shipFar);
      renderer.render(scene, camera);
    } finally {
      camera.layers.enable(0);
      camera.layers.enable(1);

      // Leave the world projection in place for picking.
      setClip(worldNear, SYSTEM_FAR);
      renderer.autoClear = previousAutoClear;
    }
  }

  function setEnvironment(next) {
    if (disposed) return environment;

    if (next !== 'galaxy' && next !== 'solar-system') {
      throw new Error(`Unknown scene environment: ${next}`);
    }

    if (next === environment) return environment;

    environment = next;
    const inSystem = next === 'solar-system';

    for (const object of galaxyObjects) object.visible = !inSystem;

    coreLight.visible = !inSystem;
    ambient.visible = !inSystem;
    systemAmbient.visible = inSystem;
    skyGroup.visible = inSystem;
    dust.visible = false;

    renderer.setClearColor(
      inSystem ? SYSTEM_CLEAR_COLOR : GALAXY_CLEAR_COLOR
    );

    // A shot belongs to one system; the lens returns to normal.
    cameraShot = null;
    camera.fov = CLASSIC_FOV;
    camera.layers.enable(0);
    camera.layers.enable(1);
    renderer.autoClear = true;

    if (!inSystem) {
      camera.near = shipNear;
      camera.far = GALAXY_RADIUS * 12;
      camera.updateProjectionMatrix();
    }

    // The ship's coordinates jump between environments.
    snapView = true;
    pulse.visible = false;

    return environment;
  }

  function setCameraShot(shot) {
    if (disposed) return;

    if (shot === null || shot === undefined) {
      const hadShot = cameraShot !== null;
      cameraShot = null;
      if (hadShot) resetCameraView();
      return;
    }

    if (shot.type !== 'orbit' || typeof shot.focus !== 'function') {
      throw new Error(
        "Camera shot must be null or { type: 'orbit', focus: function }."
      );
    }

    cameraShot = { type: 'orbit', focus: shot.focus };
    stopDrag();
    applyShotDefaults();
  }

  function frame(time, dt) {
    if (disposed) return;

    const now = performance.now();
    const presentationDt = Math.min(
      .05,
      Math.max(0, (now - lastPresentationTime) / 1000)
    );
    lastPresentationTime = now;

    target.set(ship.x, 0, ship.y);
    shipRoot.position.copy(target);
    shipRoot.scale.setScalar(controls.shipScale);

    const heading = -Math.atan2(
      Math.sin(ship.angle) / TILT_Y,
      Math.cos(ship.angle)
    );
    shipRoot.rotation.set(0, heading, ship.bank * .5);

    if (measuredScale !== controls.shipScale) {
      measureShip(false);
    }

    placeCamera(presentationDt);

    engine.emissiveIntensity =
      keys.ShiftLeft || keys.ShiftRight ? 5 : 2;

    let systemInfo = null;

    if (environment === 'galaxy') {
      coreLight.intensity =
        GALAXY_RADIUS * .45 * controls.coreLight;
      ambient.intensity = controls.ambientFill;

      galaxy.update(time, camera, ship);

      galaxy.destinations.forEach((d, index) => {
        const phase = time * controls.destinationTwinkleSpeed + d.phase;
        const modulation = 1 - controls.destinationTwinkle * .5
          + controls.destinationTwinkle * .5 * Math.sin(phase);

        d.star.material.opacity = 1;
        d.star.material.color.copy(destinationColors[index])
          .multiplyScalar(
            controls.destinationBrightness * modulation
          );

        d.star.scale.multiplyScalar(controls.destinationSize);
      });
    } else {
      systemAmbient.intensity = SYSTEM_AMBIENT_INTENSITY;
      systemInfo = readSystemInfo();
      updateDust();
    }

    pulse.visible = ship.scanTimer > 0;

    if (pulse.visible) {
      pulse.position.x = ship.x;
      pulse.position.z = ship.y;

      pulse.scale.setScalar(
        Math.max(1, (2.2 - ship.scanTimer) * 1100)
      );

      pulse.material.opacity = THREE.MathUtils.clamp(
        ship.scanTimer / 2.2, 0, 1
      );
    }

    if (mixer) {
      mixer.update(Number.isFinite(dt) ? Math.max(0, dt) : 0);
    }

    if (environment === 'solar-system') {
      renderSystem(systemInfo);
      drawSystemRadar(systemInfo);
    } else {
      renderer.render(scene, camera);
      drawRadar();
    }
  }

  let galaxyMapRT = null;
  let galaxyMapWorkCanvas = null;
  let galaxyMapOrtho = null;
  let galaxyMapPixels = null;

  function captureGalaxyMap({ width: outW = 693, height: outH = 232, discoveredIDs = null } = {}) {
    if (disposed || outW <= 0 || outH <= 0) return null;

    const w = Math.max(1, Math.round(outW));
    const h = Math.max(1, Math.round(outH));
    const rtW = w * 2;
    const rtH = h * 2;

    if (!galaxyMapRT || galaxyMapRT.width !== rtW || galaxyMapRT.height !== rtH) {
      galaxyMapRT?.dispose();
      galaxyMapRT = new THREE.WebGLRenderTarget(rtW, rtH, {
        colorSpace: THREE.SRGBColorSpace,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false
      });
      galaxyMapPixels = new Uint8Array(rtW * rtH * 4);
    }

    if (!galaxyMapWorkCanvas || galaxyMapWorkCanvas.width !== rtW || galaxyMapWorkCanvas.height !== rtH) {
      galaxyMapWorkCanvas = document.createElement('canvas');
      galaxyMapWorkCanvas.width = rtW;
      galaxyMapWorkCanvas.height = rtH;
    }

    const cx = w / 2;
    const cy = h / 2;
    const mapR = Math.max(40, Math.min(cx - 22, cy - 15));
    const halfW = GALAXY_RADIUS * (cx / mapR);
    const halfH = GALAXY_RADIUS * (cy / mapR);

    if (!galaxyMapOrtho) {
      galaxyMapOrtho = new THREE.OrthographicCamera(
        -halfW,
        halfW,
        halfH,
        -halfH,
        1,
        GALAXY_RADIUS * 6
      );
      galaxyMapOrtho.layers.set(0);
    } else {
      galaxyMapOrtho.left = -halfW;
      galaxyMapOrtho.right = halfW;
      galaxyMapOrtho.top = halfH;
      galaxyMapOrtho.bottom = -halfH;
      galaxyMapOrtho.near = 1;
      galaxyMapOrtho.far = GALAXY_RADIUS * 6;
      galaxyMapOrtho.updateProjectionMatrix();
    }

    galaxyMapOrtho.position.set(0, GALAXY_RADIUS * 2, 0);
    galaxyMapOrtho.up.set(0, 0, -1);
    galaxyMapOrtho.lookAt(0, 0, 0);
    galaxyMapOrtho.updateMatrixWorld(true);

    const galaxySet = new Set(galaxyObjects);
    const savedVis = scene.children.map(obj => [obj, obj.visible]);
    const savedStars = galaxy.destinations.map(d => ({
      star: d.star,
      visible: d.star.visible,
      scale: d.star.scale.clone(),
      color: d.star.material.color.clone(),
      opacity: d.star.material.opacity
    }));
    const noopBeforeRender = () => {};
    const savedOnBeforeRender = scene.onBeforeRender;
    const savedCoreIntensity = coreLight.intensity;
    const savedAmbientIntensity = ambient.intensity;
    const savedRT = renderer.getRenderTarget();
    const savedClearColor = new THREE.Color();
    renderer.getClearColor(savedClearColor);
    const savedClearAlpha = renderer.getClearAlpha();
    const savedAutoClear = renderer.autoClear;

    const discSet = discoveredIDs
      ? new Set(discoveredIDs)
      : null;

    try {
      scene.onBeforeRender = noopBeforeRender;
      for (const obj of scene.children) {
        obj.visible = galaxySet.has(obj) || obj === coreLight || obj === ambient;
      }
      coreLight.intensity = GALAXY_RADIUS * 0.45 * controls.coreLight;
      ambient.intensity = controls.ambientFill;

      galaxy.destinations.forEach((d, idx) => {
        const showStar = discSet ? discSet.has(d.id) : true;
        d.star.visible = showStar;
        if (showStar) {
          d.star.material.opacity = 0.9;
          d.star.material.color.copy(destinationColors[idx]).multiplyScalar(controls.destinationBrightness);
          d.star.scale.setScalar(GALAXY_RADIUS * 0.015);
        }
      });

      renderer.autoClear = true;
      renderer.setRenderTarget(galaxyMapRT);
      renderer.setClearColor(GALAXY_CLEAR_COLOR, 1);
      renderer.clear();
      renderer.render(scene, galaxyMapOrtho);
      renderer.readRenderTargetPixels(galaxyMapRT, 0, 0, rtW, rtH, galaxyMapPixels);
    } finally {
      renderer.setRenderTarget(savedRT);
      renderer.setClearColor(savedClearColor, savedClearAlpha);
      renderer.autoClear = savedAutoClear;
      scene.onBeforeRender = typeof savedOnBeforeRender === 'function' ? savedOnBeforeRender : noopBeforeRender;
      coreLight.intensity = savedCoreIntensity;
      ambient.intensity = savedAmbientIntensity;
      for (const [obj, vis] of savedVis) {
        obj.visible = vis;
      }
      for (const s of savedStars) {
        s.star.visible = s.visible;
        s.star.scale.copy(s.scale);
        s.star.material.color.copy(s.color);
        s.star.material.opacity = s.opacity;
      }
    }

    const workCtx = galaxyMapWorkCanvas.getContext('2d');
    const imgData = workCtx.createImageData(rtW, rtH);
    const dst = imgData.data;
    const rowBytes = rtW * 4;
    for (let y = 0; y < rtH; y += 1) {
      const srcOff = (rtH - 1 - y) * rowBytes;
      const dstOff = y * rowBytes;
      dst.set(galaxyMapPixels.subarray(srcOff, srcOff + rowBytes), dstOff);
    }
    workCtx.putImageData(imgData, 0, 0);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(galaxyMapWorkCanvas, 0, 0, w, h);
    return outCanvas;
  }

  function dispose() {
    if (disposed) return;

    disposed = true;
    ++loadId;
    stopDrag();

    window.removeEventListener('resize', resize);
    window.removeEventListener('blur', stopDrag);
    window.removeEventListener('pointerup', pointerEnd);
    window.removeEventListener('pointercancel', pointerEnd);
    window.removeEventListener(
      'andromeda:management-changed',
      managementChanged
    );

    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('pointerdown', pointerDown);
    canvas.removeEventListener('pointermove', pointerMove);
    canvas.removeEventListener('lostpointercapture', stopDrag);
    canvas.removeEventListener('contextmenu', contextMenu);

    cameraSettings.removeEventListener('click', cameraSettingsClick);
    cameraSettings.removeEventListener('change', cameraSettingsChange);
    cameraSettings.remove();

    yawSlider?.removeEventListener('input', updateYaw);
    picker?.removeEventListener('change', pick);
    editor.remove();
    letterboxTop.remove();
    letterboxBottom.remove();

    stopMixer();
    galaxy.dispose();
    disposeModel(shipRoot);

    for (const geometry of skyGeometries) geometry.dispose();
    for (const material of skyMaterials) material.dispose();
    for (const material of skySharpMaterials) material.dispose();
    unsubscribeVisualSettings?.();
    bloomPass?.dispose();
    outputPass?.dispose();
    systemComposer?.dispose();
    systemComposer = null;
    depthSplitPass = null;
    bloomPass = null;
    outputPass = null;

    dustGeometry.dispose();
    dustMaterial.dispose();
    dotTexture.dispose();

    pulse.geometry.dispose();
    pulse.material.dispose();
    galaxyMapRT?.dispose();
    galaxyMapRT = null;
    draco.dispose();
    renderer.dispose();
    scene.clear();
  }

  return {
    renderer,
    frame,
    loadShip,
    dispose,
    camera,
    scene,
    destinations: galaxy.destinations,
    setEnvironment,
    getEnvironment() {
      return environment;
    },
    setSystemRadar(provider) {
      if (provider !== null && typeof provider !== 'function') {
        throw new Error('System radar provider must be a function or null.');
      }
      systemRadarProvider = provider;
    },
    setCameraShot,
    setLetterbox,
    getCameraState() {
      return {
        mode: cameraShot ? cameraShot.type : 'orbit',
        fov: camera.fov,
        orbitDistance,
        orbitAzimuth,
        orbitElevation,
        minimumDistance: minimumDistance(),
        maximumDistance: maximumDistance()
      };
    },
    resetCameraView,
    captureGalaxyMap
  };
}
