// scene.js — three.js renderer v2: bloom, env-mapped metal, hit feedback,
// camera trauma shake, shards, shockwaves, parallax machinery, steam, launcher.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PEG_STYLE, BOARD_W, BOARD_H } from './gen.js?v=43';

const THEMES = [
  { bg: 0x04070c, dust: 0x59f2d8, rim: 0x1c3a44, molten: 0x1a8ab0 }, // midnight zone
  { bg: 0x030710, dust: 0x6bb8ff, rim: 0x16283e, molten: 0x2a5ad0 }, // hadal blue
  { bg: 0x080706, dust: 0x59f2d8, rim: 0x2e2a1c, molten: 0xe86a26 }, // hydrothermal vent
  { bg: 0x4a8fa0, dust: 0xcffaff, rim: 0x2c7a86, molten: 0x44d0d8 }, // shallows
  { bg: 0x0d0f12, dust: 0xd8c8a0, rim: 0x4a4230, molten: 0x9a8648 }, // shipwreck field
];

export const FX = { shake: 1, flash: 1, particles: 1, shockwave: 1, bloom: 1, steam: 1, heatPulse: 1 };

function glowTexture(){
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,240,200,1)');
  grad.addColorStop(0.3, 'rgba(255,190,90,0.6)');
  grad.addColorStop(1, 'rgba(255,150,50,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function moltenTexture(){
  const c = document.createElement('canvas');
  c.width = 4; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(232,93,38,0)');
  grad.addColorStop(1, 'rgba(232,93,38,0.5)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(c);
}

function rayTexture(){
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(120,200,220,0.55)');
  grad.addColorStop(1, 'rgba(120,200,220,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 256);
  return new THREE.CanvasTexture(c);
}

export function createScene(canvas){
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const camera = new THREE.OrthographicCamera(0, BOARD_W, 0, BOARD_H, -800, 800);
  camera.position.set(0, 0, 300);
  camera.lookAt(0, 0, 0);
  const scene = new THREE.Scene();
  window.__dbgScene = scene;

  // env reflections for metal
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  // real HDRI environment (ambientCG NightEnvironmentHDRI011, CC0 - our asset library)
  new EXRLoader().load('assets/env/night011.exr', (tex) => {
    scene.environment = pmrem.fromEquirectangular(tex).texture;
    tex.dispose();
  });

  let theme = THEMES[0];
  scene.background = new THREE.Color(theme.bg);

  const ambient = new THREE.AmbientLight(0xffffff, 0.35);
  const key = new THREE.DirectionalLight(0xcfe8ff, 1.4);
  key.position.set(180, 300, 500);
  const under = new THREE.PointLight(0x1a8ab0, 320, 900, 1.8); // abyss floor light
  under.position.set(BOARD_W / 2, BOARD_H + 60, 120);
  const ballLight = new THREE.PointLight(0x9af2e0, 0, 340, 1.6);
  scene.add(ambient, key, under, ballLight);
  // dynamic light pool: every lit peg becomes a real light source briefly
  const pegLightPool = [];
  for (let i = 0; i < 6; i++){
    const pl = new THREE.PointLight(0xffffff, 0, 300, 1.6);
    scene.add(pl);
    pegLightPool.push({ light: pl, life: 0 });
  }
  let pegLightIdx = 0;

  // composer with bloom
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(BOARD_W, BOARD_H), 0.85, 0.55, 0.62);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  // final grade: gentle contrast S-curve, teal shadows / warm highlights, vignette
  const gradePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        vec3 x = c.rgb;
        x = mix(x, smoothstep(0.0, 1.0, x), 0.35);
        float lum = dot(x, vec3(0.299, 0.587, 0.114));
        x += vec3(-0.012, 0.018, 0.030) * (1.0 - lum);
        x += vec3(0.030, 0.012, -0.010) * lum * lum;
        float d = distance(vUv, vec2(0.5, 0.5));
        x *= 1.0 - smoothstep(0.44, 0.9, d) * 0.28;
        gl_FragColor = vec4(x, c.a);
      }`,
  });
  composer.addPass(gradePass);

  function resize(){
    const w = canvas.clientWidth || BOARD_W, h = canvas.clientHeight || BOARD_H;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    const scale = h / BOARD_H;
    const viewW = w / scale;
    const margin = (viewW - BOARD_W) / 2;
    camera.left = -margin; camera.right = BOARD_W + margin;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('load', resize);
  resize();
  let refit = 0;
  const refitTimer = setInterval(() => { resize(); if (++refit >= 8) clearInterval(refitTimer); }, 250);

  const glowTex = glowTexture();
  const brassMat = new THREE.MeshStandardMaterial({ color: 0x5a707a, metalness: 0.95, roughness: 0.3, envMapIntensity: 1.1 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a140e, metalness: 0.7, roughness: 0.5 });

  // frame
  const frameGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(3, 3, 0), new THREE.Vector3(BOARD_W - 3, 3, 0),
    new THREE.Vector3(BOARD_W - 3, 3, 0), new THREE.Vector3(BOARD_W - 3, BOARD_H - 3, 0),
    new THREE.Vector3(BOARD_W - 3, BOARD_H - 3, 0), new THREE.Vector3(3, BOARD_H - 3, 0),
    new THREE.Vector3(3, BOARD_H - 3, 0), new THREE.Vector3(3, 3, 0),
  ]);
  const frame = new THREE.LineSegments(frameGeo, new THREE.LineBasicMaterial({ color: 0x2a5a64, transparent: true, opacity: 0.9 }));
  frame.position.z = -5;
  scene.add(frame);

  // molten floor glow
  const molten = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W + 200, 150),
    new THREE.MeshBasicMaterial({ map: moltenTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  molten.position.set(BOARD_W / 2, BOARD_H - 70, -40);
  scene.add(molten);

  // parallax deep-sea: godrays + rock spire silhouettes
  const bgLayers = [];
  const rayTex = rayTexture();
  function addRay(x, w, z, op, sway){
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, BOARD_H * 1.3),
      new THREE.MeshBasicMaterial({ map: rayTex, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(x, BOARD_H / 2 - 80, z);
    m.rotation.z = 0.28;
    m.userData.spin = 0;
    m.userData.sway = sway;
    scene.add(m);
    bgLayers.push(m);
    return m;
  }
  const spireMeshes = [];
  function addSpire(x, r, h, z, op){
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7),
      new THREE.MeshStandardMaterial({ color: theme.rim, roughness: 0.95, metalness: 0.08, transparent: true, opacity: op, depthWrite: false, envMapIntensity: 0.5 }));
    spireMeshes.push(m);
    m.position.set(x, BOARD_H - h / 2 + 40, z);
    m.userData.spin = 0;
    scene.add(m);
    bgLayers.push(m);
    return m;
  }
  addRay(120, 130, -420, 0.24, 1);
  addRay(330, 200, -430, 0.17, -1);
  addRay(480, 90, -410, 0.21, 1);

  // seabed reef: MIT-licensed Petalwake coral / sea fan / boulder GLBs (our asset library), replaces the old cone spires
  const reefItems = [];
  const reefLoader = new GLTFLoader();
  const reefGltf = {};
  function tintReef(){
    const c = new THREE.Color(theme.rim).lerp(new THREE.Color(0xffffff), 0.4).multiplyScalar(1 - 0.55 * depthK);
    for (const it of reefItems) it.obj.traverse((m) => { if (m.isMesh && m.material && m.material.color){ m.material.color.copy(c).multiplyScalar(it.shade); } });
  }
  function addReef(name, x, baseY, z, height, shade, flip, sway){
    const place = () => {
      const src = reefGltf[name];
      if (!src) return;
      const obj = src.clone(true);
      obj.traverse((m) => { if (m.isMesh){ m.material = m.material.clone(); m.material.side = THREE.DoubleSide; m.material.envMapIntensity = 0.6; } });
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const k = height / (size.y || 1);
      obj.scale.setScalar(k);
      const b2 = new THREE.Box3().setFromObject(obj);
      const ctr = b2.getCenter(new THREE.Vector3());
      obj.position.set(-ctr.x, -b2.min.y, -ctr.z);
      const inner = new THREE.Group(); inner.add(obj);
      inner.scale.set(flip, 1, 1);
      const pivot = new THREE.Group(); pivot.add(inner);
      pivot.rotation.x = Math.PI; // y-down world: grow upward on screen
      pivot.position.set(x, baseY, z);
      pivot.userData = { sway, ph: Math.random() * 6.28 };
      scene.add(pivot);
      reefItems.push({ obj: pivot, shade: shade });
      tintReef();
    };
    if (reefGltf[name]) return place();
    reefLoader.load('assets/models/reef/' + name + '.glb', (g) => { reefGltf[name] = g.scene; place(); });
  }
  const SEABED = BOARD_H + 20;
  // far layer: big, dark
  addReef('boulders', 90, SEABED, -380, 300, 1.15, 1, 0);
  addReef('boulders', 470, SEABED, -380, 260, 1.1, -1, 0);
  addReef('east_coral', 250, SEABED, -400, 230, 0.6, 1, 0.01);
  // near flanks
  addReef('east_coral', -60, SEABED, -120, 300, 0.9, 1, 0.01);
  addReef('east_coralbush', -10, SEABED, -110, 160, 1.0, 1, 0.03);
  addReef('east_seafan', 40, SEABED, -100, 210, 1.0, 1, 0.04);
  addReef('east_coral', 600, SEABED, -120, 280, 0.9, -1, 0.01);
  addReef('east_seafan', 560, SEABED, -100, 230, 1.0, -1, 0.04);
  addReef('east_coralbush', 520, SEABED, -110, 150, 1.0, -1, 0.03);
  addReef('east_anemone', -30, SEABED, -90, 90, 1.0, 1, 0.06);
  addReef('east_seaholly', 580, SEABED, -90, 110, 1.0, 1, 0.06);
  addReef('seapoppy', 150, SEABED, -150, 80, 1.0, 1, 0.05);
  addReef('east_seaholly', 400, SEABED, -150, 90, 1.0, -1, 0.05);

  // our asset library: Kenney light-mask godrays + ambientCG rock PBR on spires
  const texLoader = new THREE.TextureLoader();
  texLoader.load('assets/tex/godray_cone.png', (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    for (const m of bgLayers) if (m.material && m.material.map === rayTex){ m.material.map = t; m.material.needsUpdate = true; }
  });
  for (const [slot, file] of [['map', 'rock_color'], ['normalMap', 'rock_normal'], ['roughnessMap', 'rock_rough'], ['aoMap', 'rock_ao']]){
    texLoader.load('assets/tex/' + file + '.jpg', (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1.5, 3);
      for (const sp of spireMeshes){ sp.material[slot] = t; sp.material.needsUpdate = true; }
    });
  }

  // our asset library: Quaternius animated fish as drifting silhouettes
  const fishSchool = [];
  window.__fish = fishSchool;
  const objLoader = new OBJLoader();
  function addFish(url, targetLen, y, z, speed, tint, op){
    objLoader.load(url, (obj) => {
      const mat = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: op, depthWrite: false });
      obj.traverse((c) => { if (c.isMesh) c.material = mat; });
      const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).length() || 1;
      obj.scale.setScalar(targetLen / size);
      obj.rotation.y = Math.PI / 2;
      obj.position.set(-200 - Math.random() * 300, y, z);
      obj.userData = { speed, bob: Math.random() * 6.28, baseY: y };
      scene.add(obj);
      fishSchool.push(obj);
    });
  }
  addFish('assets/models/whale.obj', 190, 430, -170, 13, 0x1d4a58, 0.95);
  addFish('assets/models/fish1.obj', 60, 520, -130, 30, 0x205664, 0.92);
  addFish('assets/models/fish2.obj', 55, 340, -150, 34, 0x205664, 0.92);
  addFish('assets/models/fish3.obj', 65, 250, -110, 26, 0x1c4c5a, 0.9);
  addFish('assets/models/shark.obj', 220, 640, -290, 11, 0x14323d, 0.95);

  // drifting dust
  const DUST_N = 90;
  const dustPos = new Float32Array(DUST_N * 3);
  for (let i = 0; i < DUST_N; i++){
    dustPos[i * 3] = Math.random() * (BOARD_W + 480) - 240;
    dustPos[i * 3 + 1] = Math.random() * BOARD_H;
    dustPos[i * 3 + 2] = -60 - Math.random() * 160;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: theme.dust, size: 2.4, transparent: true, opacity: 0.4, depthWrite: false });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  // bubbles rising from the depths
  const STEAM_N = 18;
  const steam = [];
  for (let i = 0; i < STEAM_N; i++){
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9adfe8, transparent: true, opacity: 0, depthWrite: false }));
    sp.userData = { life: Math.random() * 3, x: 40 + Math.random() * (BOARD_W - 80), sc: 3 + Math.random() * 5 };
    scene.add(sp);
    steam.push(sp);
  }

  // ---- eco events: whale pass (score x2) + fish school occlusion ----
  let whaleDur = 7;
  function setWhaleDur(d){ whaleDur = d; }
  const whaleEvt = { next: 18 + Math.random() * 18, active: 0, obj: null, halo: null, dir: 1 };
  objLoader.load('assets/models/whale.obj', (obj) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0x2e7286, transparent: true, opacity: 0, depthWrite: false });
    obj.traverse((c) => { if (c.isMesh) c.material = mat; });
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).length() || 1;
    obj.scale.setScalar(360 / size);
    obj.visible = false;
    scene.add(obj);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x3fd9c0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.set(430, 300, 1);
    scene.add(halo);
    whaleEvt.obj = obj;
    whaleEvt.mat = mat;
    whaleEvt.halo = halo;
  });
  const schoolEvt = { next: 30 + Math.random() * 22, active: 0, dir: 1, yBase: 420, fishes: [] };
  const schoolGrp = new THREE.Group();
  schoolGrp.visible = false;
  scene.add(schoolGrp);
  for (let i = 0; i < 26; i++){
    const m = new THREE.Mesh(new THREE.ConeGeometry(8, 30, 4),
      new THREE.MeshBasicMaterial({ color: 0x17424f, transparent: true, opacity: 0.92, depthWrite: false }));
    schoolGrp.add(m);
    schoolEvt.fishes.push({ m, ox: (Math.random() - 0.5) * 400, oy: (Math.random() - 0.5) * 250, s: 0.6 + Math.random() * 0.9, ph: Math.random() * 6.28 });
  }
  function whaleActive(){ return !!(whaleEvt.obj && whaleEvt.active > 0); }
  function schoolActive(){ return schoolEvt.active > 0; }

  // ---- depth: darker as you descend; only living light remains ----
  let depthK = 0;
  const DEPTH_BLACK = new THREE.Color(0x010409);
  function applyDepthBg(){ scene.background = new THREE.Color(theme.bg).lerp(DEPTH_BLACK, depthK * 0.85); }
  function setDepth(k){
    depthK = Math.max(0, Math.min(1, k));
    ambient.intensity = 0.35 * (1 - depthK * 0.8);
    key.intensity = 1.4 * (1 - depthK * 0.65);
    dustMat.opacity = 0.4 * (1 - depthK * 0.4);
    bgLayers.forEach((c) => {
      if (c.userData.baseOp === undefined) c.userData.baseOp = c.material.opacity;
      c.material.opacity = c.userData.baseOp * (1 - depthK * 0.7);
    });
    moteGeo.setDrawRange(0, Math.floor(26 + depthK * (MOTES_N - 26)));
    applyDepthBg();
    tintReef();
  }

  // ---- bioluminescent motes (count grows with depth) ----
  const MOTES_N = 120;
  const motePos = new Float32Array(MOTES_N * 3);
  for (let i = 0; i < MOTES_N; i++){
    motePos[i * 3] = Math.random() * (BOARD_W + 300) - 150;
    motePos[i * 3 + 1] = Math.random() * BOARD_H;
    motePos[i * 3 + 2] = -30 + Math.random() * 60;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setDrawRange(0, 26);
  const motes = new THREE.Points(moteGeo,
    new THREE.PointsMaterial({ color: 0x7ff2dc, size: 3.2, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  motes.frustumCulled = false;
  scene.add(motes);

  // ---- bubble burst pool (기포) ----
  const BUB_N = 160;
  const bubPos = new Float32Array(BUB_N * 3);
  const bubVel = new Float32Array(BUB_N * 3);
  const bubLife = new Float32Array(BUB_N);
  for (let i = 0; i < BUB_N; i++){ bubPos[i * 3 + 2] = -999; }
  const bubGeo = new THREE.BufferGeometry();
  bubGeo.setAttribute('position', new THREE.BufferAttribute(bubPos, 3));
  const bubbles = new THREE.Points(bubGeo,
    new THREE.PointsMaterial({ color: 0x9adfe8, size: 4, transparent: true, opacity: 0.7, depthWrite: false }));
  bubbles.frustumCulled = false;
  scene.add(bubbles);
  let bubHead = 0;
  function bubbleBurst(x, y, n = 8, up = 1){
    for (let k = 0; k < n; k++){
      const i = bubHead = (bubHead + 1) % BUB_N;
      bubPos[i * 3] = x + (Math.random() - 0.5) * 26;
      bubPos[i * 3 + 1] = y + (Math.random() - 0.5) * 14;
      bubPos[i * 3 + 2] = 6;
      bubVel[i * 3] = (Math.random() - 0.5) * 60;
      bubVel[i * 3 + 1] = -(70 + Math.random() * 120) * up; // rise (y-down)
      bubVel[i * 3 + 2] = 0;
      bubLife[i] = 0.9 + Math.random() * 0.8;
    }
  }

  // verification hooks
  window.__eco = { whale(){ whaleEvt.next = 0; }, school(){ schoolEvt.next = 0; } };

  // ---- stage objects ----
  const stageGroup = new THREE.Group();
  scene.add(stageGroup);
  let pegMeshes = new Map();
  let bumperMeshes = [];
  let funnelMesh = null, funnelGlow = null;

  function makePeg(p){
    const g = new THREE.Group();
    const col = PEG_STYLE[p.kind].color;
    // brass setting: small plate + rim
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(p.r - 2, p.r - 2, 3, 20), darkMat);
    plate.rotation.x = Math.PI / 2;
    plate.position.z = -1.5;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(p.r, 2.2, 10, 28), brassMat);
    const gem = new THREE.Mesh(new THREE.IcosahedronGeometry(p.r - 4.5, 1),
      new THREE.MeshStandardMaterial({ color: col, metalness: 0.15, roughness: 0.3, emissive: col, emissiveIntensity: 0.35, envMapIntensity: 0.8 }));
    gem.position.z = 2;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1, 1, 1);
    glow.position.z = 3;
    g.add(plate, rim, gem, glow);
    g.position.set(p.x, p.y, 0);
    stageGroup.add(g);
    pegMeshes.set(p.id, { group: g, gem, glow, state: 'idle', fade: 0, color: col, pulse: Math.random() * Math.PI * 2 });
  }

  // jellyfish: custom shader bell (fresnel rim + emissive veins + ruffle) + ribbon tentacles
  const BELL_VERT = `
    uniform float uTime; uniform float uPulse;
    varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vAng;
    void main(){
      vUv = uv;
      vec3 p = position;
      float ang = atan(p.z, p.x);
      vAng = ang;
      float rim = smoothstep(0.45, 0.95, uv.y);
      float ruffle = sin(ang * 9.0 + uTime * 2.3) * 0.6 + sin(ang * 4.0 - uTime * 1.6) * 0.4;
      p += normal * ruffle * rim * 2.6;
      float breathe = 1.0 + 0.06 * sin(uTime * 1.5);
      p.y *= (1.0 - 0.20 * uPulse) * breathe;
      p.x *= 1.0 + 0.16 * uPulse;
      p.z *= 1.0 + 0.16 * uPulse;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vN = normalMatrix * normal;
      vV = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`;
  const BELL_FRAG = `
    uniform vec3 uColor; uniform float uTime; uniform float uBoost;
    varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vAng;
    void main(){
      vec3 N = normalize(vN);
      vec3 V = normalize(vV);
      float fres = pow(1.0 - abs(dot(N, V)), 2.4);
      float veins = smoothstep(0.78, 0.98, sin(vAng * 8.0 + sin(vUv.y * 7.0 + uTime * 0.8)) * 0.5 + 0.5);
      veins *= smoothstep(0.05, 0.5, vUv.y) * max(0.0, 1.2 - vUv.y);
      float glow = 0.16 + fres * 1.15 + veins * 0.55 + uBoost * 1.1;
      float a = clamp(0.08 + fres * 0.6 + veins * 0.28 + uBoost * 0.35, 0.0, 0.95);
      gl_FragColor = vec4(uColor * glow, a);
    }`;
  const TENT_VERT = `
    uniform float uTime; uniform float uPhase; uniform float uLen;
    varying float vK; varying vec2 vUv;
    void main(){
      vUv = uv;
      vec3 p = position;
      float k = clamp(p.y / uLen, 0.0, 1.0);
      p.x += sin(uTime * 1.9 + uPhase + k * 4.5) * (2.0 + k * k * 10.0);
      p.z += cos(uTime * 1.4 + uPhase * 1.3 + k * 3.5) * (1.0 + k * k * 7.0);
      p.y -= k * k * 2.0;
      vK = k;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`;
  const TENT_FRAG = `
    uniform vec3 uColor; uniform float uBoost;
    varying float vK; varying vec2 vUv;
    void main(){
      float edge = 1.0 - abs(vUv.x - 0.5) * 2.0;
      float a = edge * (1.0 - vK) * (0.55 + uBoost * 0.4);
      vec3 c = uColor * (0.7 + (1.0 - vK) * 0.6 + uBoost * 0.8);
      gl_FragColor = vec4(c, a * 0.75);
    }`;

  function makeBumper(b){
    const col = b.type === 'cog' ? 0x59f2d8 : 0xb48aff;
    const grp = new THREE.Group();
    const R = 26;
    const bellMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPulse: { value: 0 }, uBoost: { value: 0 }, uColor: { value: new THREE.Color(col) } },
      vertexShader: BELL_VERT, fragmentShader: BELL_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const bell = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 28, 0, Math.PI * 2, 0, Math.PI * 0.62), bellMat);
    bell.rotation.x = Math.PI; // dome arches up; the rim plane no longer reads as a flat cut
    bell.frustumCulled = false;
    grp.add(bell);
    const core = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 12),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8 }));
    core.position.y = 6;
    const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    coreGlow.scale.set(64, 64, 1);
    grp.add(core, coreGlow);
    const tentMats = [];
    const N = 14;
    for (let i = 0; i < N; i++){
      const a = (i / N) * Math.PI * 2;
      const arm = i % 2 === 1; // shorter wider oral arms between long tentacles
      const len = arm ? 30 : 52;
      const g = new THREE.PlaneGeometry(arm ? 3.6 : 2.2, len, 1, 18);
      g.translate(0, len / 2, 0);
      const m = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uPhase: { value: a * 3.0 + (arm ? 1.7 : 0) }, uLen: { value: len }, uBoost: { value: 0 }, uColor: { value: new THREE.Color(col) } },
        vertexShader: TENT_VERT, fragmentShader: TENT_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(Math.cos(a) * R * 0.8, R * 0.3, Math.sin(a) * R * 0.8);
      mesh.frustumCulled = false;
      grp.add(mesh);
      tentMats.push(m);
    }
    grp.position.set(b.x, b.y, 0);
    stageGroup.add(grp);
    (window.__jellies = window.__jellies || []).push({ grp, bell, core, coreGlow, tent: grp.children.slice(3) });
    bumperMeshes.push({ mesh: grp, bell, bellMat, core, coreGlow, tentMats, spin: 0, boost: 0, phase: b.phase || 0 });
  }

  function makeFunnel(f){
    // giant clam: two ridged shells, glowing mantle inside
    const grp = new THREE.Group();
    const shellMat = new THREE.MeshStandardMaterial({ color: 0x3a4a55, metalness: 0.3, roughness: 0.6, envMapIntensity: 0.6 });
    const lower = new THREE.Mesh(new THREE.SphereGeometry(f.r, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), shellMat);
    lower.scale.y = 0.55;
    const upper = new THREE.Mesh(new THREE.SphereGeometry(f.r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), shellMat.clone());
    upper.scale.y = 0.55;
    upper.position.y = -2;
    const mantle = new THREE.Mesh(new THREE.CircleGeometry(f.r - 4, 20),
      new THREE.MeshStandardMaterial({ color: 0x59f2d8, emissive: 0x59f2d8, emissiveIntensity: 1.2 }));
    mantle.position.y = 4;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x59f2d8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(120, 120, 1);
    glow.position.z = -2;
    grp.add(lower, upper, mantle, glow);
    grp.position.set(f.x, f.y, 0);
    grp.userData.upper = upper;
    stageGroup.add(grp);
    funnelMesh = grp;
    funnelGlow = glow;
  }

  // ---- boss: giant anglerfish (procedural; no anglerfish model exists in our asset catalog) ----
  let bossMesh = null; // { grp, bodyMat, bulb, bulbGlow, lureLight, tail, eye, dying }
  function makeBoss(b){
    const grp = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x27505f, roughness: 0.42, metalness: 0.25, envMapIntensity: 1.1, emissive: 0x0d3038, emissiveIntensity: 0.5 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(80, 28, 20), bodyMat);
    body.scale.set(1.22, 0.85, 0.5);
    // silhouette halo so the body separates from the black background
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x2e6a78, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.scale.set(300, 240, 1);
    halo.position.z = -14;
    grp.add(halo, body);
    // gaping mouth: dark disc + ring of needle teeth
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(44, 24),
      new THREE.MeshBasicMaterial({ color: 0x02080c }));
    mouth.position.set(-58, 20, 26);
    grp.add(mouth);
    const toothMat = new THREE.MeshBasicMaterial({ color: 0xd8f2ff });
    for (let i = 0; i < 11; i++){
      const a = (i / 11) * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(2.6, 15, 6), toothMat);
      tooth.position.set(-58 + Math.cos(a) * 42, 20 + Math.sin(a) * 42, 28);
      tooth.rotation.z = a + Math.PI / 2; // point inward
      grp.add(tooth);
    }
    // glowing eye
    const eye = new THREE.Mesh(new THREE.SphereGeometry(6.5, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xffd66b, emissive: 0xffd66b, emissiveIntensity: 2.2 }));
    eye.position.set(-28, -22, 30);
    grp.add(eye);
    // lure: curved stalk + glowing bulb + real light
    const stalkCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-6, -64, 6), new THREE.Vector3(-46, -108, 6), new THREE.Vector3(-78, -72, 10));
    const stalk = new THREE.Mesh(new THREE.TubeGeometry(stalkCurve, 12, 2.4, 6), bodyMat);
    grp.add(stalk);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(9, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xaef7ff }));
    bulb.position.set(-78, -72, 10);
    const bulbGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9df2ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    bulbGlow.scale.set(90, 90, 1);
    bulbGlow.position.copy(bulb.position);
    const lureLight = new THREE.PointLight(0x6ff2e2, 420, 460, 1.6);
    lureLight.position.set(-60, -50, 70);
    grp.add(bulb, bulbGlow, lureLight);
    // fins + tail
    const finMat = bodyMat;
    const finTop = new THREE.Mesh(new THREE.ConeGeometry(16, 42, 4), finMat);
    finTop.position.set(8, -66, 0); finTop.rotation.z = -0.4; finTop.scale.z = 0.35;
    const finBot = new THREE.Mesh(new THREE.ConeGeometry(13, 34, 4), finMat);
    finBot.position.set(16, 62, 0); finBot.rotation.z = Math.PI + 0.4; finBot.scale.z = 0.35;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(26, 56, 4), finMat);
    tail.position.set(104, 0, 0); tail.rotation.z = -Math.PI / 2; tail.scale.z = 0.3;
    grp.add(finTop, finBot, tail);
    grp.position.set(b.x, b.y, 0);
    stageGroup.add(grp);
    bossMesh = { grp, bodyMat, bulb, bulbGlow, lureLight, tail, eye, dying: 0, flash: 0, baseY: b.y };
  }
  function setBoss(b){
    if (!bossMesh || !b.alive) return;
    bossMesh.grp.position.x = b.x;
    if (!bossMesh.dying) bossMesh.grp.position.y = b.y;
    bossMesh.baseY = b.y;
  }
  function bossPulse(x, y){
    if (!bossMesh) return;
    bossMesh.flash = 1;
  }
  function bossDie(){
    if (!bossMesh) return;
    bossMesh.dying = 0.0001;
  }

  let ventFx = [];
  let ventAcc = 0;
  function makeVent(v){
    const g = new THREE.Group();
    const col = new THREE.Mesh(new THREE.PlaneGeometry(v.w * 2, BOARD_H - v.y0),
      new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    col.position.set(v.x, v.y0 + (BOARD_H - v.y0) / 2, -5);
    const vent = new THREE.Mesh(new THREE.ConeGeometry(26, 34, 8), new THREE.MeshStandardMaterial({ color: 0x2a1a14, roughness: 0.8, emissive: 0xff7a2a, emissiveIntensity: 1.6 }));
    vent.position.set(v.x, BOARD_H - 24, 2);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff7a30, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(110, 110, 1);
    glow.position.set(v.x, BOARD_H - 40, 4);
    const puffs = [];
    for (let i = 0; i < 9; i++){
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc888, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.userData.ph = i / 9;
      g.add(sp);
      puffs.push(sp);
    }
    g.add(col, vent, glow);
    stageGroup.add(g);
    ventFx.push({ col, glow, puffs, x: v.x, y0: v.y0 });
  }
  function makeRock(rk){
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rk.r, 1),
      new THREE.MeshStandardMaterial({ color: 0x9a8a62, roughness: 0.8, metalness: 0.1, emissive: 0x6a5a34, emissiveIntensity: 1.4, flatShading: true }));
    m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    const rim = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xe0c880, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
    rim.scale.set(rk.r * 3.6, rk.r * 3.6, 1);
    rim.position.z = -2;
    g.add(rim, m);
    g.position.set(rk.x, rk.y, 0);
    stageGroup.add(g);
  }

  function makeWreck(){
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x6a5e44, roughness: 0.8, emissive: 0x4a4026, emissiveIntensity: 1.6, flatShading: true });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(250, 60, 30), mat);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(30, 70, 4), mat);
    bow.rotation.z = -Math.PI / 2; bow.position.set(160, 0, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 150, 6), mat);
    mast.position.set(-30, -100, 0); mast.rotation.z = 0.15;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(80, 4, 4), mat);
    beam.position.set(-20, -140, 0); beam.rotation.z = 0.15;
    g.add(hull, bow, mast, beam);
    for (let i = 0; i < 5; i++){
      const w = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd088, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      w.scale.set(18, 18, 1); w.position.set(-90 + i * 45, -4, 18); g.add(w);
    }
    g.position.set(120, 840, -50);
    g.rotation.z = -0.28;
    stageGroup.add(g);
  }

  function setStage(data){
    clearStage();
    data.pegs.forEach(makePeg);
    data.bumpers.forEach(makeBumper);
    if (data.funnel) makeFunnel(data.funnel);
    if (data.boss) makeBoss(data.boss);
    (data.vents || []).forEach(makeVent);
    (data.rocks || []).forEach(makeRock);
    if (data.biome === 'wreck') makeWreck();
    setTheme(data.theme);
  }

  function clearStage(){
    while (stageGroup.children.length) stageGroup.remove(stageGroup.children[0]);
    pegMeshes = new Map();
    bumperMeshes = [];
    funnelMesh = null; funnelGlow = null;
    bossMesh = null;
    ventFx = [];
  }

  function setTheme(i){
    theme = THEMES[i % THEMES.length];
    applyDepthBg();
    dustMat.color.setHex(theme.dust);
    under.color.setHex(theme.molten);
    bgLayers.forEach(c => c.material.color.setHex(theme.rim));
    tintReef();
  }

  function crackPeg(id){
    const rec = pegMeshes.get(id);
    if (!rec || rec.state === 'lit' || rec.state === 'gone') return;
    rec.state = 'cracked';
    rec.gem.rotation.z = 0.5 + Math.random() * 0.5; // knocked askew
    rec.gem.material.color.setHex(rec.color).multiplyScalar(0.4);
    rec.gem.material.emissiveIntensity = 0.55;
    if (FX.flash){ rec.glow.material.opacity = 0.4; rec.glow.scale.set(44, 44, 1); }
  }

  // chain-lightning bolt: jagged additive polyline that fades fast
  const bolts = [];
  function lightning(x1, y1, x2, y2){
    const segs = 7;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const pts = [];
    for (let i = 0; i <= segs; i++){
      const k = i / segs;
      const off = (i === 0 || i === segs) ? 0 : (Math.random() - 0.5) * len * 0.16;
      pts.push(new THREE.Vector3(x1 + dx * k + nx * off, y1 + dy * k + ny * off, 4));
    }
    const m = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.frustumCulled = false;
    scene.add(m);
    bolts.push({ m, t: 0 });
  }

  function lightPeg(id){
    const rec = pegMeshes.get(id);
    if (!rec || rec.state === 'lit' || rec.state === 'gone') return;
    rec.state = 'lit';
    rec.fade = 0;
    rec.gem.material.emissiveIntensity = 3.2;
    if (FX.flash) rec.glow.material.opacity = 1;
    rec.glow.scale.set(64, 64, 1);
    const slot = pegLightPool[pegLightIdx++ % pegLightPool.length];
    slot.light.color.set(rec.color);
    slot.light.position.set(rec.group.position.x, rec.group.position.y, 60);
    slot.light.intensity = 340;
    slot.life = 1;
  }

  // ---- camera trauma shake + kick ----
  let trauma = 0;
  function addTrauma(a){ trauma = Math.min(1, trauma + a); }
  function applyShake(t){
    const mag = FX.shake ? trauma * trauma * 9 : 0;
    const sx = mag > 0.05 ? Math.sin(t * 71) * mag : 0;
    const sy = mag > 0.05 ? Math.cos(t * 89) * mag : 0;
    camera.position.x = sx;
    camera.position.y = sy;
  }

  // ---- launcher ----
  const launcher = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(7, 9, 46, 16), brassMat);
  tube.position.y = -16;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(11, 3, 10, 20), brassMat);
  collar.position.y = 6;
  const muzzle = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9af2e0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  muzzle.scale.set(70, 70, 1);
  launcher.add(tube, collar, muzzle);
  launcher.position.set(BOARD_W / 2, 40, 2);
  scene.add(launcher);
  let muzzleT = 0;
  function setLauncher(angle){
    launcher.rotation.z = angle - Math.PI / 2; // tube points along aim (y-down coords)
  }
  function muzzleFlash(){ muzzleT = 0.09; }

  // ---- ball ----
  const ball = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 18),
    new THREE.MeshPhysicalMaterial({ color: 0xf8ecd8, metalness: 0.1, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 1.5 }));
  ball.visible = false;
  scene.add(ball);
  const ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x9af2e0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  ballGlow.scale.set(34, 34, 1);
  ballGlow.visible = false;
  scene.add(ballGlow);
  const TRAIL_N = 24;
  const trailPos = new Float32Array(TRAIL_N * 2 * 3);
  const trailCol = new Float32Array(TRAIL_N * 2 * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  {
    const idx = [];
    for (let i = 0; i < TRAIL_N - 1; i++){ const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    trailGeo.setIndex(idx);
  }
  const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ color: 0x8af2e0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true, side: THREE.DoubleSide }));
  trail.visible = false;
  trail.frustumCulled = false;
  scene.add(trail);
  let trailPts = [];
  function clearTrail(){ trailPts = []; trail.visible = false; }

  // extra balls for the split upgrade (no trail, no light — those stay on ball #1)
  const extraBalls = [];
  for (let i = 0; i < 2; i++){
    const m = ball.clone();
    const gl = ballGlow.clone();
    m.visible = gl.visible = false;
    scene.add(m, gl);
    extraBalls.push({ m, gl });
  }
  function setExtraBalls(list){
    for (let i = 0; i < extraBalls.length; i++){
      const e = extraBalls[i];
      if (i < list.length){
        e.m.visible = e.gl.visible = true;
        e.m.position.set(list[i].x, list[i].y, 4);
        e.gl.position.set(list[i].x, list[i].y, 3);
      } else {
        e.m.visible = e.gl.visible = false;
      }
    }
  }

  // bonus zone strip on the floor (golden current)
  const zoneMat = (op) => new THREE.MeshBasicMaterial({ color: 0xffd66b, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false });
  const zoneBar = new THREE.Mesh(new THREE.PlaneGeometry(1, 8), zoneMat(0.9));
  const zoneGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 54), zoneMat(0.18));
  zoneBar.position.set(0, BOARD_H - 5, 30); zoneGlow.position.set(0, BOARD_H - 24, 29);
  zoneBar.visible = zoneGlow.visible = false;
  scene.add(zoneBar); scene.add(zoneGlow);
  function setZone(x, w, show){
    zoneBar.visible = zoneGlow.visible = !!show;
    if (show){ zoneBar.position.x = zoneGlow.position.x = x; zoneBar.scale.x = zoneGlow.scale.x = w; }
  }

  function setBall(x, y, visible){
    ball.visible = visible;
    ballGlow.visible = visible;
    trail.visible = visible;
    if (!visible){ trailPts = []; return; }
    ball.position.set(x, y, 4);
    ballGlow.position.set(x, y, 3);
    ballLight.position.set(x, y, 60);
    ballLight.intensity = 40;
    trailPts.unshift([x, y]);
    if (trailPts.length > TRAIL_N) trailPts.pop();
    for (let i = 0; i < TRAIL_N; i++){
      const p = trailPts[Math.min(i, trailPts.length - 1)] || [x, y];
      const pPrev = trailPts[Math.max(0, i - 1)] || p;
      const pNext = trailPts[Math.min(i + 1, trailPts.length - 1)] || p;
      let dx = pPrev[0] - pNext[0], dy = pPrev[1] - pNext[1];
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const segLen = Math.hypot(p[0] - pNext[0], p[1] - pNext[1]);
      const w = Math.min((1 - i / TRAIL_N) * 4.2 + 0.4, segLen * 1.1 + 0.5);
      const b = Math.max(0, 1 - i / TRAIL_N);
      const o = i * 6;
      trailPos[o] = p[0] - dy * w; trailPos[o + 1] = p[1] + dx * w; trailPos[o + 2] = 2;
      trailPos[o + 3] = p[0] + dy * w; trailPos[o + 4] = p[1] - dx * w; trailPos[o + 5] = 2;
      trailCol[o] = b; trailCol[o + 1] = b; trailCol[o + 2] = b;
      trailCol[o + 3] = b; trailCol[o + 4] = b; trailCol[o + 5] = b;
    }
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.attributes.color.needsUpdate = true;
  }
  function hideBallLight(){ ballLight.intensity = 0; }

  // ---- aim ----
  const aimGeo = new THREE.BufferGeometry();
  const AIM_PTS = 24;
  aimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIM_PTS * 3), 3));
  const aimLine = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0x59f2d8, dashSize: 7, gapSize: 6, transparent: true, opacity: 0.9 }));
  aimLine.visible = false;
  aimLine.frustumCulled = false;
  scene.add(aimLine);
  let aimTargetId = null;

  function setAim(ox, oy, angle, len){
    if (angle === null){
      aimLine.visible = false;
      setAimTarget(null);
      return;
    }
    aimLine.visible = true;
    setLauncher(angle);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const pos = aimGeo.attributes.position.array;
    for (let i = 0; i < AIM_PTS; i++){
      const d = 30 + (i / (AIM_PTS - 1)) * len;
      pos[i * 3] = ox + dx * d;
      pos[i * 3 + 1] = oy + dy * d;
      pos[i * 3 + 2] = 1;
    }
    aimGeo.attributes.position.needsUpdate = true;
    aimLine.computeLineDistances();
  }

  function setAimTarget(id){
    if (aimTargetId && pegMeshes.has(aimTargetId)){
      const rec = pegMeshes.get(aimTargetId);
      if (rec.state === 'idle') rec.gem.material.emissiveIntensity = 0.35;
    }
    aimTargetId = id;
  }

  // ---- spark points ----
  const PMAX = 420;
  const pPos = new Float32Array(PMAX * 3);
  const pCol = new Float32Array(PMAX * 3);
  const pVel = new Float32Array(PMAX * 3);
  const pLife = new Float32Array(PMAX);
  let pHead = 0;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({ size: 4.5, vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  scene.add(particles);

  function burst(x, y, colorHex, n = 14, speed = 260){
    if (!FX.particles) return;
    const c = new THREE.Color(colorHex);
    for (let k = 0; k < n; k++){
      const i = pHead = (pHead + 1) % PMAX;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = 3;
      pVel[i * 3] = Math.cos(a) * v; pVel[i * 3 + 1] = Math.sin(a) * v; pVel[i * 3 + 2] = 0;
      pCol[i * 3] = c.r; pCol[i * 3 + 1] = c.g; pCol[i * 3 + 2] = c.b;
      pLife[i] = 0.5 + Math.random() * 0.4;
    }
  }

  // ---- 3D shards (instanced tetra debris) ----
  const SHARD_N = 120;
  const shardMesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(3.2), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.4, roughness: 0.4, emissiveIntensity: 0.4 }), SHARD_N);
  shardMesh.frustumCulled = false;
  const shardData = Array.from({ length: SHARD_N }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, s: 1 }));
  let shardHead = 0;
  const dummy = new THREE.Object3D();
  scene.add(shardMesh);

  function shardBurst(x, y, colorHex, n = 10){
    if (!FX.particles) return;
    const c = new THREE.Color(colorHex);
    for (let k = 0; k < n; k++){
      const i = shardHead = (shardHead + 1) % SHARD_N;
      const d = shardData[i];
      const a = Math.random() * Math.PI * 2;
      const v = 140 + Math.random() * 260;
      d.life = 0.7 + Math.random() * 0.5;
      d.x = x; d.y = y; d.z = 6;
      d.vx = Math.cos(a) * v; d.vy = Math.sin(a) * v - 60; d.vz = 40 + Math.random() * 120;
      d.rx = Math.random() * 6; d.ry = Math.random() * 6;
      d.s = 0.7 + Math.random() * 0.9;
      shardMesh.setColorAt(i, c);
    }
    if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;
  }

  // ---- shockwave rings ----
  const waves = [];
  function shockwave(x, y, colorHex, maxR = 130){
    if (!FX.shockwave) return;
    const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(x, y, 3);
    scene.add(m);
    waves.push({ m, t: 0, maxR });
  }

  function bumperPulseAt(x, y){
    let best = null, bd = 1e9;
    for (const b of bumperMeshes){
      const d = (b.mesh.position.x - x) ** 2 + (b.mesh.position.y - y) ** 2;
      if (d < bd){ bd = d; best = b; }
    }
    if (best && bd < 60 * 60){
      best.boost = 14;
      const slot = pegLightPool[pegLightIdx++ % pegLightPool.length];
      slot.light.color.copy(best.bellMat.uniforms.uColor.value);
      slot.light.position.set(best.mesh.position.x, best.mesh.position.y, 60);
      slot.light.intensity = 340;
      slot.life = 1;
    }
  }

  let heat = 0; // combo heat pulse 0..1
  function setHeat(h){ heat = h; }

  function update(dt, t){
    trauma = Math.max(0, trauma - dt * 1.6);
    applyShake(t);

    for (const s of pegLightPool){
      if (s.life > 0){ s.life = Math.max(0, s.life - dt * 0.9); s.light.intensity = 340 * s.life * s.life; }
    }
    for (const f of fishSchool){
      f.position.x += f.userData.speed * dt;
      f.userData.bob += dt;
      f.position.y = f.userData.baseY + Math.sin(f.userData.bob * 1.2) * 14;
      if (f.position.x > BOARD_W + 260) f.position.x = -260;
    }

    for (const rec of pegMeshes.values()){
      if (rec.state === 'cracked'){
        rec.gem.material.emissiveIntensity = 0.55 + Math.sin(t * 3 + rec.pulse) * 0.1;
        rec.glow.material.opacity = Math.max(0, rec.glow.material.opacity - dt * 1.5);
        continue;
      }
      if (rec.state === 'idle'){
        // breathing gem pulse on aim target
        if (rec.group && rec.gem){
          const target = rec === pegMeshes.get(aimTargetId);
          rec.gem.material.emissiveIntensity = target ? 1.1 + Math.sin(t * 8) * 0.5 : 0.35 + Math.sin(t * 2 + rec.pulse) * 0.08;
        }
        continue;
      }
      if (rec.state === 'lit'){
        rec.fade += dt;
        const k = rec.fade / 0.6;
        rec.group.scale.setScalar(1 + Math.sin(Math.min(k, 1) * Math.PI) * 0.3);
        rec.gem.rotation.y += dt * 9;
        rec.glow.material.opacity = Math.max(0, 1 - k);
        if (k >= 1){
          rec.state = 'gone';
          rec.group.visible = false;
        }
      }
    }
    for (const b of bumperMeshes){
      b.boost = Math.max(0, b.boost - dt * 20);
      const swim = Math.max(0, Math.sin(t * 1.6 + b.phase));
      const kick = Math.min(1, b.boost * 0.12);
      const u = b.bellMat.uniforms;
      u.uTime.value = t;
      u.uPulse.value = swim * 0.8 + kick;
      u.uBoost.value = Math.min(1, b.boost * 0.14);
      b.core.material.opacity = 0.55 + swim * 0.3 + kick * 0.3;
      b.core.scale.setScalar(1 + swim * 0.15 + kick * 0.25);
      b.coreGlow.material.opacity = 0.3 + swim * 0.2 + kick * 0.45;
      for (const tm of b.tentMats){ tm.uniforms.uTime.value = t; tm.uniforms.uBoost.value = Math.min(1, b.boost * 0.14); }
    }
    if (funnelMesh){
      const up = funnelMesh.userData.upper;
      if (up) up.rotation.z = Math.sin(t * 1.4) * 0.12 - 0.1; // breathing shell
      if (funnelGlow) funnelGlow.material.opacity = 0.3 + Math.sin(t * 2.4) * 0.12;
    }
    ventAcc += dt;
    if (ventAcc > 0.06){ ventAcc = 0; for (const v of ventFx) bubbleBurst(v.x, BOARD_H - 18, 1, 2.6); }
    for (const v of ventFx){
      for (const sp of v.puffs){
        const k = (t * 0.55 + sp.userData.ph) % 1;
        sp.position.set(v.x + Math.sin(t * 2 + sp.userData.ph * 9) * 8, BOARD_H - 30 - k * (BOARD_H - v.y0 + 60), 3);
        const s = 90 + k * 90;
        sp.scale.set(s, s, 1);
        sp.material.opacity = Math.sin(k * Math.PI) * 1.0;
      }
    }
    for (const v of ventFx){ v.col.material.opacity = 0.55 + Math.sin(t * 3 + v.col.position.x) * 0.12; v.glow.material.opacity = 0.7 + Math.sin(t * 5) * 0.2; }
    // boss animation
    if (bossMesh){
      const bm = bossMesh;
      bm.flash = Math.max(0, bm.flash - dt * 5);
      if (bm.flash > 0){ bm.bodyMat.emissive.setHex(0xaef7ff); bm.bodyMat.emissiveIntensity = 0.5 + bm.flash * 1.2; }
      else { bm.bodyMat.emissive.setHex(0x0d3038); bm.bodyMat.emissiveIntensity = 0.5; }
      bm.tail.rotation.y = Math.sin(t * 2.6) * 0.5;
      const pulse = 0.75 + Math.sin(t * 3.1) * 0.25;
      bm.bulb.scale.setScalar(1 + Math.sin(t * 3.1) * 0.15);
      bm.bulbGlow.material.opacity = 0.55 + pulse * 0.35;
      bm.lureLight.intensity = 240 + pulse * 160;
      bm.eye.material.emissiveIntensity = 1.8 + Math.sin(t * 1.7) * 0.5;
      if (bm.dying){
        bm.dying += dt;
        const k = Math.min(1, bm.dying / 1.4);
        bm.grp.position.y = bm.baseY + k * k * 200;
        bm.grp.rotation.z = k * 0.7;
        bm.bodyMat.transparent = true;
        bm.bodyMat.opacity = 1 - k;
        bm.bodyMat.emissiveIntensity = (1 - k) * 2.0;
        bm.lureLight.intensity = (1 - k) * 500;
        bm.bulbGlow.material.opacity = (1 - k) * 0.9;
        if (k >= 1){
          stageGroup.remove(bm.grp);
          bossMesh = null;
        }
      }
    }
    // muzzle flash decay (1-2 frames)
    if (muzzleT > 0){
      muzzleT -= dt;
      muzzle.material.opacity = Math.max(0, muzzleT / 0.09);
    }
    // dust
    const dp = dustGeo.attributes.position.array;
    for (let i = 0; i < DUST_N; i++){
      dp[i * 3 + 1] -= dt * 7;
      if (dp[i * 3 + 1] < 0) dp[i * 3 + 1] = BOARD_H;
    }
    dustGeo.attributes.position.needsUpdate = true;
    for (const it of reefItems){ const u = it.obj.userData; if (u.sway) it.obj.rotation.z = Math.sin(t * 0.6 + u.ph) * u.sway * 2; }
    for (const c of bgLayers){
      if (c.userData.sway) c.rotation.z = 0.28 + Math.sin(t * 0.3 * c.userData.sway) * 0.06;
      else if (c.userData.spin) c.rotation.z += c.userData.spin * dt;
    }
    // bubbles
    if (FX.steam){
      for (const sp of steam){
        sp.userData.life += dt;
        const L = sp.userData.life % 3.2;
        const k = L / 3.2;
        sp.position.set(sp.userData.x + Math.sin(t * 1.2 + sp.userData.x) * 10, BOARD_H - 10 - k * (BOARD_H - 40), -20);
        sp.material.opacity = Math.sin(k * Math.PI) * 0.35;
        sp.scale.set(sp.userData.sc, sp.userData.sc, 1);
      }
    }
    // eco: whale crossing
    if (whaleEvt.obj){
      const w = whaleEvt;
      if (w.active > 0){
        w.active -= dt;
        const k = 1 - Math.max(0, w.active) / whaleDur;
        const x = w.dir > 0 ? (-320 + k * (BOARD_W + 640)) : (BOARD_W + 320 - k * (BOARD_W + 640));
        const fade = Math.min(1, Math.min(k, 1 - k) * 5);
        w.obj.position.set(x, 330 + Math.sin(k * Math.PI) * 46, -70);
        w.obj.rotation.y = w.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        w.mat.opacity = 0.92 * fade;
        w.halo.position.set(x, 330, -85);
        w.halo.material.opacity = 0.4 * fade;
        if (w.active <= 0){ w.obj.visible = false; w.halo.material.opacity = 0; w.next = t + 40 + Math.random() * 30; }
      } else if (t >= w.next){
        w.active = whaleDur;
        w.dir = Math.random() < 0.5 ? 1 : -1;
        w.obj.visible = true;
      }
    }
    // eco: fish school crossing in front of the board (occludes pegs)
    if (schoolEvt.active > 0){
      schoolEvt.active -= dt;
      const k = 1 - Math.max(0, schoolEvt.active) / 6;
      const baseX = schoolEvt.dir > 0 ? (-260 + k * (BOARD_W + 720)) : (BOARD_W + 260 - k * (BOARD_W + 720));
      for (const f of schoolEvt.fishes){
        f.m.position.set(baseX + f.ox * schoolEvt.dir, schoolEvt.yBase + f.oy + Math.sin(t * 6 + f.ph) * 7, 45);
        f.m.scale.setScalar(f.s);
        f.m.rotation.z = schoolEvt.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      }
      if (schoolEvt.active <= 0){ schoolGrp.visible = false; schoolEvt.next = t + 35 + Math.random() * 28; }
    } else if (t >= schoolEvt.next){
      schoolEvt.active = 6;
      schoolEvt.dir = Math.random() < 0.5 ? 1 : -1;
      schoolEvt.yBase = 240 + Math.random() * 380;
      schoolGrp.visible = true;
    }
    // motes drift + twinkle
    {
      const mp = moteGeo.attributes.position.array;
      for (let i = 0; i < MOTES_N; i++){
        mp[i * 3] += Math.sin(t * 0.7 + i) * dt * 6;
        mp[i * 3 + 1] -= dt * (5 + (i % 5));
        if (mp[i * 3 + 1] < 0) mp[i * 3 + 1] = BOARD_H;
      }
      moteGeo.attributes.position.needsUpdate = true;
      motes.material.opacity = 0.55 + Math.sin(t * 2.1) * 0.25;
    }
    // bubbles
    for (let i = 0; i < BUB_N; i++){
      if (bubLife[i] <= 0) continue;
      bubLife[i] -= dt;
      bubPos[i * 3] += bubVel[i * 3] * dt + Math.sin(t * 5 + i) * 0.4;
      bubPos[i * 3 + 1] += bubVel[i * 3 + 1] * dt;
      if (bubLife[i] <= 0) bubPos[i * 3 + 2] = -999;
    }
    bubGeo.attributes.position.needsUpdate = true;
    // heat pulse on molten glow + under light
    const hp = FX.heatPulse ? heat : 0;
    molten.material.opacity = 0.8 + hp * 0.4 + Math.sin(t * 2) * 0.05;
    under.intensity = (320 + hp * 300 + Math.sin(t * 2.3) * 25) * (1 - depthK * 0.55);
    // sparks
    for (let i = 0; i < PMAX; i++){
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      pPos[i * 3] += pVel[i * 3] * dt;
      pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
      pVel[i * 3 + 1] += 500 * dt;
      if (pLife[i] <= 0) pPos[i * 3 + 2] = -999;
    }
    pGeo.attributes.position.needsUpdate = true;
    // shards
    for (let i = 0; i < SHARD_N; i++){
      const d = shardData[i];
      if (d.life <= 0){
        dummy.position.set(0, 0, -999);
        dummy.scale.setScalar(0.001);
      } else {
        d.life -= dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.vy += 900 * dt;
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(d.rx * d.life * 6, d.ry * d.life * 6, 0);
        dummy.scale.setScalar(d.s * Math.min(1, d.life * 2.5));
      }
      dummy.updateMatrix();
      shardMesh.setMatrixAt(i, dummy.matrix);
    }
    shardMesh.instanceMatrix.needsUpdate = true;
    // lightning bolts
    for (let i = bolts.length - 1; i >= 0; i--){
      const b = bolts[i];
      b.t += dt * 3.2;
      b.m.material.opacity = Math.max(0, 0.95 * (1 - b.t));
      if (b.t >= 1){ scene.remove(b.m); b.m.geometry.dispose(); bolts.splice(i, 1); }
    }
    // shockwaves
    for (let i = waves.length - 1; i >= 0; i--){
      const w = waves[i];
      w.t += dt * 2.4;
      const r = w.t * w.maxR;
      w.m.scale.set(r, r, 1);
      w.m.material.opacity = Math.max(0, 0.9 * (1 - w.t));
      if (w.t >= 1){
        scene.remove(w.m);
        waves.splice(i, 1);
      }
    }
    if (FX.bloom) composer.render();
    else renderer.render(scene, camera);
  }

  function debug(){
    return {
      cam: { left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom, px: camera.position.x, py: camera.position.y },
      proj: Array.from(camera.projectionMatrix.elements).map(v => Math.round(v * 1000) / 1000),
      viewport: (() => { const v = new THREE.Vector2(); renderer.getSize(v); return { w: v.x, h: v.y }; })(),
      canvas: { cw: canvas.clientWidth, ch: canvas.clientHeight, bw: canvas.width, bh: canvas.height },
      dpr: window.devicePixelRatio, pr: renderer.getPixelRatio(),
      fish: fishSchool.map(f => ({ x: Math.round(f.position.x), y: Math.round(f.position.y), z: f.position.z,
        mats: (() => { const out = []; f.traverse(c => { if (c.isMesh) out.push(Array.isArray(c.material) ? 'arr' : (c.material.type + ':' + (c.material.color ? c.material.color.getHexString() : '?'))); }); return out; })() })),
    };
  }
  return {
    setStage, clearStage, setTheme, lightPeg, setBall, setExtraBalls, hideBallLight, setAim, setAimTarget,
    burst, shardBurst, shockwave, bumperPulseAt, addTrauma, muzzleFlash, setHeat, update, resize, FX, debug, clearTrail, crackPeg, lightning,
    setBoss, bossPulse, bossDie, setZone,
    whaleActive, schoolActive, setDepth, bubbleBurst, setWhaleDur,
  };
}
