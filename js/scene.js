// scene.js — three.js renderer v2: bloom, env-mapped metal, hit feedback,
// camera trauma shake, shards, shockwaves, parallax machinery, steam, launcher.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PEG_STYLE, BOARD_W, BOARD_H } from './gen.js';

const THEMES = [
  { bg: 0x07070a, dust: 0xe8b64c, rim: 0x8a6a30, molten: 0xe85d26 }, // ember brass
  { bg: 0x060809, dust: 0xd9a05c, rim: 0x7a5a34, molten: 0xd96a2a }, // old copper
  { bg: 0x070906, dust: 0xc8b45c, rim: 0x6a6a2e, molten: 0xe88a26 }, // oxidized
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

function gearShape(teeth, rOut, rIn){
  const s = new THREE.Shape();
  const n = teeth * 2;
  for (let i = 0; i <= n; i++){
    const a = (i / n) * Math.PI * 2;
    const r = i % 2 === 0 ? rOut : rIn;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, rIn * 0.34, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return s;
}

export function createScene(canvas){
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const camera = new THREE.OrthographicCamera(0, BOARD_W, 0, BOARD_H, -800, 800);
  camera.position.set(BOARD_W / 2, BOARD_H / 2, 300);
  camera.lookAt(BOARD_W / 2, BOARD_H / 2, 0);
  const scene = new THREE.Scene();

  // env reflections for metal
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  let theme = THEMES[0];
  scene.background = new THREE.Color(theme.bg);

  const ambient = new THREE.AmbientLight(0xffffff, 0.35);
  const key = new THREE.DirectionalLight(0xfff2d8, 1.6);
  key.position.set(180, 300, 500);
  const under = new THREE.PointLight(0xe85d26, 320, 900, 1.8); // molten bed light
  under.position.set(BOARD_W / 2, BOARD_H + 60, 120);
  const ballLight = new THREE.PointLight(0xffd88a, 0, 320, 1.6);
  scene.add(ambient, key, under, ballLight);

  // composer with bloom
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(BOARD_W, BOARD_H), 0.85, 0.55, 0.62);
  composer.addPass(renderPass);
  composer.addPass(bloom);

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
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xa87c3a, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.2 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a140e, metalness: 0.7, roughness: 0.5 });

  // frame
  const frameGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(3, 3, 0), new THREE.Vector3(BOARD_W - 3, 3, 0),
    new THREE.Vector3(BOARD_W - 3, 3, 0), new THREE.Vector3(BOARD_W - 3, BOARD_H - 3, 0),
    new THREE.Vector3(BOARD_W - 3, BOARD_H - 3, 0), new THREE.Vector3(3, BOARD_H - 3, 0),
    new THREE.Vector3(3, BOARD_H - 3, 0), new THREE.Vector3(3, 3, 0),
  ]);
  const frame = new THREE.LineSegments(frameGeo, new THREE.LineBasicMaterial({ color: 0x8a6a30, transparent: true, opacity: 0.9 }));
  frame.position.z = -5;
  scene.add(frame);

  // molten floor glow
  const molten = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W + 200, 150),
    new THREE.MeshBasicMaterial({ map: moltenTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  molten.position.set(BOARD_W / 2, BOARD_H - 70, -40);
  scene.add(molten);

  // parallax machinery: far + mid cog layers
  const bgLayers = [];
  function addCog(x, y, r, z, op, spin){
    const geo = new THREE.ExtrudeGeometry(gearShape(10, r, r * 0.82), { depth: 8, bevelEnabled: false });
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: theme.rim, transparent: true, opacity: op, depthWrite: false }));
    m.position.set(x, y, z);
    m.userData.spin = spin;
    scene.add(m);
    bgLayers.push(m);
    return m;
  }
  addCog(80, 160, 150, -420, 0.05, 0.04);
  addCog(480, 320, 190, -420, 0.05, -0.03);
  addCog(120, 720, 220, -420, 0.05, 0.025);
  addCog(460, 820, 160, -260, 0.1, -0.05);
  addCog(70, 420, 110, -260, 0.1, 0.06);
  addCog(480, 620, 90, -260, 0.1, 0.07);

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

  // steam puffs rising from the bottom
  const STEAM_N = 14;
  const steam = [];
  for (let i = 0; i < STEAM_N; i++){
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xc8b49a, transparent: true, opacity: 0, depthWrite: false }));
    sp.userData = { life: Math.random() * 3, x: 40 + Math.random() * (BOARD_W - 80) };
    scene.add(sp);
    steam.push(sp);
  }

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

  function makeBumper(b){
    let mesh;
    if (b.type === 'cog'){
      const geo = new THREE.ExtrudeGeometry(gearShape(9, 30, 23), { depth: 10, bevelEnabled: true, bevelSize: 1.5, bevelThickness: 1.5 });
      mesh = new THREE.Mesh(geo, brassMat);
    } else {
      const grp = new THREE.Group();
      for (let i = 0; i < 4; i++){
        const blade = new THREE.Mesh(new THREE.CapsuleGeometry(7, 24, 4, 8), brassMat);
        blade.position.set(Math.cos(i * Math.PI / 2) * 16, Math.sin(i * Math.PI / 2) * 16, 0);
        blade.rotation.z = i * Math.PI / 2;
        grp.add(blade);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 10, 16), darkMat);
      hub.rotation.x = Math.PI / 2;
      grp.add(hub);
      mesh = grp;
    }
    mesh.position.set(b.x, b.y, 0);
    mesh.rotation.z = b.phase || 0;
    stageGroup.add(mesh);
    bumperMeshes.push({ mesh, spin: b.type === 'cog' ? 0.6 : -1.2, boost: 0 });
  }

  function makeFunnel(f){
    const grp = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(f.r, 30, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xa87c3a, metalness: 0.95, roughness: 0.3, side: THREE.DoubleSide, envMapIntensity: 1.1 }));
    cone.rotation.z = Math.PI;
    cone.position.y = 12;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(f.r, 2.8, 10, 32), brassMat);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xe8b64c, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(110, 110, 1);
    glow.position.z = -2;
    grp.add(cone, ring, glow);
    grp.position.set(f.x, f.y, 0);
    stageGroup.add(grp);
    funnelMesh = grp;
    funnelGlow = glow;
  }

  function setStage(data){
    clearStage();
    data.pegs.forEach(makePeg);
    data.bumpers.forEach(makeBumper);
    if (data.funnel) makeFunnel(data.funnel);
    setTheme(data.theme);
  }

  function clearStage(){
    while (stageGroup.children.length) stageGroup.remove(stageGroup.children[0]);
    pegMeshes = new Map();
    bumperMeshes = [];
    funnelMesh = null; funnelGlow = null;
  }

  function setTheme(i){
    theme = THEMES[i % THEMES.length];
    scene.background = new THREE.Color(theme.bg);
    dustMat.color.setHex(theme.dust);
    under.color.setHex(theme.molten);
    bgLayers.forEach(c => c.material.color.setHex(theme.rim));
  }

  function lightPeg(id){
    const rec = pegMeshes.get(id);
    if (!rec || rec.state !== 'idle') return;
    rec.state = 'lit';
    rec.fade = 0;
    rec.gem.material.emissiveIntensity = 3.2;
    if (FX.flash) rec.glow.material.opacity = 1;
    rec.glow.scale.set(64, 64, 1);
  }

  // ---- camera trauma shake + kick ----
  let trauma = 0;
  function addTrauma(a){ trauma = Math.min(1, trauma + a); }
  function applyShake(t){
    const mag = FX.shake ? trauma * trauma * 9 : 0;
    const sx = mag > 0.05 ? Math.sin(t * 71) * mag : 0;
    const sy = mag > 0.05 ? Math.cos(t * 89) * mag : 0;
    camera.position.x = BOARD_W / 2 + sx;
    camera.position.y = BOARD_H / 2 + sy;
  }

  // ---- launcher ----
  const launcher = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(7, 9, 46, 16), brassMat);
  tube.position.y = -16;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(11, 3, 10, 20), brassMat);
  collar.position.y = 6;
  const muzzle = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd88a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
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
  const ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd88a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  ballGlow.scale.set(34, 34, 1);
  ballGlow.visible = false;
  scene.add(ballGlow);
  const TRAIL_N = 18;
  const trailPos = new Float32Array(TRAIL_N * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffc86b, transparent: true, opacity: 0.5 }));
  trail.visible = false;
  trail.frustumCulled = false;
  scene.add(trail);
  let trailPts = [];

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
      trailPos[i * 3] = p[0]; trailPos[i * 3 + 1] = p[1]; trailPos[i * 3 + 2] = 2;
    }
    trailGeo.attributes.position.needsUpdate = true;
  }
  function hideBallLight(){ ballLight.intensity = 0; }

  // ---- aim ----
  const aimGeo = new THREE.BufferGeometry();
  const AIM_PTS = 24;
  aimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIM_PTS * 3), 3));
  const aimLine = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0xe8b64c, dashSize: 7, gapSize: 6, transparent: true, opacity: 0.9 }));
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
    if (best && bd < 60 * 60) best.boost = 14;
  }

  let heat = 0; // combo heat pulse 0..1
  function setHeat(h){ heat = h; }

  function update(dt, t){
    trauma = Math.max(0, trauma - dt * 1.6);
    applyShake(t);

    for (const rec of pegMeshes.values()){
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
        const k = rec.fade / 0.9;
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
      b.mesh.rotation.z += (b.spin + b.boost) * dt * (b.spin > 0 ? 1 : -1);
    }
    if (funnelMesh){
      funnelMesh.rotation.z = Math.sin(t * 0.8) * 0.04;
      if (funnelGlow) funnelGlow.material.opacity = 0.25 + Math.sin(t * 3) * 0.12;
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
    for (const c of bgLayers) c.rotation.z += c.userData.spin * dt;
    // steam
    if (FX.steam){
      for (const sp of steam){
        sp.userData.life += dt;
        const L = sp.userData.life % 3;
        const k = L / 3;
        sp.position.set(sp.userData.x + Math.sin(t + sp.userData.x) * 12, BOARD_H - 20 - k * 260, -30);
        sp.material.opacity = Math.sin(k * Math.PI) * 0.05;
        const s = 40 + k * 90;
        sp.scale.set(s, s, 1);
      }
    }
    // heat pulse on molten glow + under light
    const hp = FX.heatPulse ? heat : 0;
    molten.material.opacity = 0.8 + hp * 0.4 + Math.sin(t * 2) * 0.05;
    under.intensity = 320 + hp * 300 + Math.sin(t * 2.3) * 25;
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

  return {
    setStage, clearStage, setTheme, lightPeg, setBall, hideBallLight, setAim, setAimTarget,
    burst, shardBurst, shockwave, bumperPulseAt, addTrauma, muzzleFlash, setHeat, update, resize, FX,
  };
}
