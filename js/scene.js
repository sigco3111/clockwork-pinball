// scene.js — three.js rendering for Clockwork Pinball.
// World = board coords: x 0..540 right, y 0..960 DOWN (ortho top=960, bottom=0 flipped).
import * as THREE from 'three';
import { PEG_STYLE, BOARD_W, BOARD_H } from './gen.js';

const THEMES = [
  { bg: 0x07070a, dust: 0xe8b64c, rim: 0x8a6a30, fog: 0x0a0806 }, // ember brass
  { bg: 0x060809, dust: 0xd9a05c, rim: 0x7a5a34, fog: 0x080a0a }, // old copper
  { bg: 0x070906, dust: 0xc8b45c, rim: 0x6a6a2e, fog: 0x090a06 }, // oxidized
];

function glowTexture(){
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,235,190,1)');
  grad.addColorStop(0.35, 'rgba(232,182,76,0.55)');
  grad.addColorStop(1, 'rgba(232,182,76,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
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
  // y-down board coords: top edge of screen = y 0
  const camera = new THREE.OrthographicCamera(0, BOARD_W, 0, BOARD_H, -600, 600);
  camera.position.set(BOARD_W / 2, BOARD_H / 2, 300);
  camera.lookAt(BOARD_W / 2, BOARD_H / 2, 0);
  const scene = new THREE.Scene();

  let theme = THEMES[0];
  scene.background = new THREE.Color(theme.bg);

  const ambient = new THREE.AmbientLight(0xffffff, 0.75);
  const dir = new THREE.DirectionalLight(0xfff2d8, 1.1);
  dir.position.set(180, 300, 500);
  const ballLight = new THREE.PointLight(0xffd88a, 0, 260, 1.6);
  scene.add(ambient, dir, ballLight);

  // resize: fit board height to canvas, letterbox horizontally
  function resize(){
    const w = canvas.clientWidth || BOARD_W, h = canvas.clientHeight || BOARD_H;
    renderer.setSize(w, h, false);
    const scale = h / BOARD_H;
    const viewW = w / scale;
    const margin = (viewW - BOARD_W) / 2;
    camera.left = -margin; camera.right = BOARD_W + margin;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('load', resize);
  resize();
  // first frames: layout may settle after fonts/CSS; re-fit a few times
  let refit = 0;
  const refitTimer = setInterval(() => { resize(); if (++refit >= 8) clearInterval(refitTimer); }, 250);

  const glowTex = glowTexture();
  const brassMat = new THREE.MeshStandardMaterial({ color: 0x9a7434, metalness: 0.85, roughness: 0.35, emissive: 0x241a08, emissiveIntensity: 0.6 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14100c, metalness: 0.6, roughness: 0.6 });

  // frame: thin brass lines around the board
  const frameGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(3, 3, 0), new THREE.Vector3(BOARD_W - 3, 3, 0),
    new THREE.Vector3(BOARD_W - 3, 3, 0), new THREE.Vector3(BOARD_W - 3, BOARD_H - 3, 0),
    new THREE.Vector3(BOARD_W - 3, BOARD_H - 3, 0), new THREE.Vector3(3, BOARD_H - 3, 0),
    new THREE.Vector3(3, BOARD_H - 3, 0), new THREE.Vector3(3, 3, 0),
  ]);
  const frame = new THREE.LineSegments(frameGeo, new THREE.LineBasicMaterial({ color: 0x8a6a30, transparent: true, opacity: 0.9 }));
  frame.position.z = -5;
  scene.add(frame);

  // drifting brass dust
  const DUST_N = 90;
  const dustPos = new Float32Array(DUST_N * 3);
  for (let i = 0; i < DUST_N; i++){
    dustPos[i * 3] = Math.random() * (BOARD_W + 480) - 240;
    dustPos[i * 3 + 1] = Math.random() * BOARD_H;
    dustPos[i * 3 + 2] = -60 - Math.random() * 160;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: theme.dust, size: 2.2, transparent: true, opacity: 0.35, depthWrite: false });
  const dust = new THREE.Points(dustGeo, dustMat);
  scene.add(dust);

  // faint background cogs
  const bgCogs = [];
  for (const [x, y, r, sp] of [[80, 160, 130, 0.05], [470, 300, 170, -0.04], [120, 700, 200, 0.03], [460, 820, 140, -0.05]]){
    const geo = new THREE.ExtrudeGeometry(gearShape(10, r, r * 0.82), { depth: 8, bevelEnabled: false });
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: theme.rim, transparent: true, opacity: 0.08, depthWrite: false }));
    m.position.set(x, y, -220);
    m.userData.spin = sp;
    scene.add(m); bgCogs.push(m);
  }

  // ---- stage objects ----
  const stageGroup = new THREE.Group();
  scene.add(stageGroup);
  let pegMeshes = new Map(); // id -> {group, disc, glow, state, fade}
  let bumperMeshes = [];     // {mesh, angVel, baseSpin}
  let funnelMesh = null, funnelSwirl = null;

  function makePeg(p){
    const g = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(p.r, 2.4, 10, 28), brassMat);
    const col = PEG_STYLE[p.kind].color;
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(p.r - 3.4, 24),
      new THREE.MeshStandardMaterial({ color: col, metalness: 0.3, roughness: 0.45, emissive: col, emissiveIntensity: 0.25 })
    );
    disc.position.z = 0.5;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1, 1, 1);
    glow.position.z = 1;
    g.add(rim, disc, glow);
    g.position.set(p.x, p.y, 0);
    stageGroup.add(g);
    pegMeshes.set(p.id, { group: g, disc, glow, state: 'idle', fade: 0, color: col });
  }

  function makeBumper(b){
    let mesh;
    if (b.type === 'cog'){
      const geo = new THREE.ExtrudeGeometry(gearShape(9, 30, 23), { depth: 10, bevelEnabled: false });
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
    const cone = new THREE.Mesh(new THREE.ConeGeometry(f.r, 26, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x8a6a30, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    cone.rotation.z = Math.PI; // open side up (y-down world: apex points down)
    cone.position.y = 10;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(f.r, 2.6, 10, 32), brassMat);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xe8b64c, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(90, 90, 1); glow.position.z = -1;
    grp.add(cone, ring, glow);
    grp.position.set(f.x, f.y, 0);
    stageGroup.add(grp);
    funnelMesh = grp;
    funnelSwirl = glow;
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
    funnelMesh = null; funnelSwirl = null;
  }

  function setTheme(i){
    theme = THEMES[i % THEMES.length];
    scene.background = new THREE.Color(theme.bg);
    dustMat.color.setHex(theme.dust);
    bgCogs.forEach(c => c.material.color.setHex(theme.rim));
  }

  function lightPeg(id){
    const rec = pegMeshes.get(id);
    if (!rec || rec.state !== 'idle') return;
    rec.state = 'lit';
    rec.fade = 0;
    rec.disc.material.emissiveIntensity = 1.6;
    rec.glow.material.opacity = 0.9;
    rec.glow.scale.set(46, 46, 1);
  }

  // ---- ball ----
  const ball = new THREE.Mesh(new THREE.SphereGeometry(8, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0xf8ecd8, metalness: 0.9, roughness: 0.15 }));
  ball.material.emissive = new THREE.Color(0x33240c);
  ball.material.emissiveIntensity = 0.7;
  ball.visible = false;
  scene.add(ball);
  const TRAIL_N = 16;
  const trailPos = new Float32Array(TRAIL_N * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xe8b64c, transparent: true, opacity: 0.45 }));
  trail.visible = false;
  trail.frustumCulled = false;
  scene.add(trail);
  let trailPts = [];

  function setBall(x, y, visible){
    ball.visible = visible;
    trail.visible = visible;
    if (!visible){ trailPts = []; return; }
    ball.position.set(x, y, 4);
    ballLight.position.set(x, y, 60);
    ballLight.intensity = 26;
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
  const aimLine = new THREE.Line(aimGeo, new THREE.LineDashedMaterial({ color: 0xe8b64c, dashSize: 7, gapSize: 6, transparent: true, opacity: 0.85 }));
  aimLine.visible = false;
  aimLine.frustumCulled = false;
  scene.add(aimLine);

  function setAim(ox, oy, angle, len){
    if (angle === null){ aimLine.visible = false; return; }
    aimLine.visible = true;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const pos = aimGeo.attributes.position.array;
    for (let i = 0; i < AIM_PTS; i++){
      const d = 16 + (i / (AIM_PTS - 1)) * len;
      pos[i * 3] = ox + dx * d;
      pos[i * 3 + 1] = oy + dy * d;
      pos[i * 3 + 2] = 1;
    }
    aimGeo.attributes.position.needsUpdate = true;
    aimLine.computeLineDistances();
  }

  // ---- particles ----
  const PMAX = 420;
  const pPos = new Float32Array(PMAX * 3);
  const pCol = new Float32Array(PMAX * 3);
  const pVel = new Float32Array(PMAX * 3);
  const pLife = new Float32Array(PMAX);
  let pHead = 0;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({ size: 4, vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  scene.add(particles);

  function burst(x, y, colorHex, n = 14, speed = 260){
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

  function bumperPulse(index){
    const b = bumperMeshes[index];
    if (b) b.boost = 14;
  }
  function bumperPulseAt(x, y){
    let best = null, bd = 1e9;
    for (const b of bumperMeshes){
      const d = (b.mesh.position.x - x) ** 2 + (b.mesh.position.y - y) ** 2;
      if (d < bd){ bd = d; best = b; }
    }
    if (best && bd < 60 * 60) best.boost = 14;
  }

  function update(dt, t){
    // pegs lit fade
    for (const rec of pegMeshes.values()){
      if (rec.state === 'lit'){
        rec.fade += dt;
        const k = rec.fade / 0.9;
        rec.group.scale.setScalar(1 + Math.sin(Math.min(k, 1) * Math.PI) * 0.25);
        rec.glow.material.opacity = Math.max(0, 0.9 - k);
        rec.disc.material.opacity = 1;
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
      if (funnelSwirl) funnelSwirl.material.opacity = 0.25 + Math.sin(t * 3) * 0.1;
    }
    // dust drift
    const dp = dustGeo.attributes.position.array;
    for (let i = 0; i < DUST_N; i++){
      dp[i * 3 + 1] -= dt * 7;
      if (dp[i * 3 + 1] < 0) dp[i * 3 + 1] = BOARD_H;
    }
    dustGeo.attributes.position.needsUpdate = true;
    for (const c of bgCogs) c.rotation.z += c.userData.spin * dt;
    // particles
    for (let i = 0; i < PMAX; i++){
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      pPos[i * 3] += pVel[i * 3] * dt;
      pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
      pVel[i * 3 + 1] += 500 * dt; // gravity on sparks (y-down)
      if (pLife[i] <= 0){ pPos[i * 3 + 2] = -999; }
    }
    pGeo.attributes.position.needsUpdate = true;
    renderer.render(scene, camera);
  }

  return { setStage, clearStage, setTheme, lightPeg, setBall, hideBallLight, setAim, burst, bumperPulse, bumperPulseAt, update, resize };
}
