import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLB,COLORMAP} from './assets.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
// ---------- 규칙 (2D 평면) ----------
const W = 600, H = 900, PEG_R = 14, BALL_R = 9, G = 1100;
const KIND = {
  bronze:{c:0xb87333,e:0x7a3d10,name:'청동'}, crit:{c:0xffd24a,e:0xff9d00,name:'치명'}, mult:{c:0xe0452d,e:0xff2200,name:'배율'},
  bomb:{c:0x8a2be2,e:0xaa44ff,name:'폭렬'}, wind:{c:0x5fd6c8,e:0x00ffd5,name:'증기'}, prism:{c:0xe8f6ff,e:0x88ccff,name:'프리즘'}, shield:{c:0x4a90d9,e:0x2266ff,name:'방호'}
};
const HPK=2.4, DMK=1.6;
const ENEMIES = [
  {name:'태엽 파수병', hp:90, acts:[['attack',8],['defend',8],['heavy',14]]},
  {name:'증기 사제', hp:120, acts:[['attack',10],['heal',14],['heavy',16]]},
  {name:'시계탑 거신 (보스)', hp:180, acts:[['attack',12],['defend',16],['heavy',22],['attack',12]]},
  {name:'증기 기수', hp:150, acts:[['heavy',16],['attack',10],['defend',12]]},
  {name:'태엽 기사단장', hp:190, acts:[['attack',14],['heal',20],['heavy',20]]},
  {name:'시계탑 군주 (최종 보스)', hp:320, acts:[['attack',14],['defend',20],['heavy',26],['attack',16],['heal',16]]},
];
const REGIONS=[{n:'1막 태엽 공방',c:0xff9a3a,b:0x66ccff},{n:'2막 증기 도시',c:0x5fb8ff,b:0xffc070},{n:'3막 시계탑',c:0xb070ff,b:0x66ffd5}];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const RELICS=[{id:'spring',name:'강철 태엽',desc:'기본 피해 +3'},{id:'lens',name:'황동 렌즈',desc:'치명 피해 x3'},{id:'valve',name:'증기 밸브',desc:'증기 분사 +1회'},{id:'plate',name:'방호판',desc:'방호 못 효과 2배'},{id:'boiler',name:'소형 보일러',desc:'압력계 최대 +20, 20 회복'}];
const ORBS=[{id:'twin',name:'쌍둥이 구슬',desc:'발사 때 구슬 2개'},{id:'heavy',name:'중량 구슬',desc:'일제 사격 피해 +25%'}];
const S = { relics:[], orb:null, pHp:75, pMax:75, shield:0, stage:0, enemy:null, pegs:[], balls:[], phase:'aim', aim:Math.PI/2, steam:2, combo:0, mult:1, crit:false, base:4, dmgAcc:0, hits:0, over:false, t:0, shake:0, zoom:0, actIdx:0 };

function buildPegs(){
  S.pegs.length = 0; seed = 11 + S.stage * 13;
  const rows = 9;
  for(let r=0;r<rows;r++){
    const y = 190 + r*62, n = r%2 ? 7 : 8, off = r%2 ? 38 : 0;
    for(let i=0;i<n;i++){
      const x = 55 + off + i*(W-110-off*2)/(n-1||1) ;
      let k='bronze', p=rnd();
      if(p<.07)k='crit'; else if(p<.16)k='mult'; else if(p<.22)k='bomb'; else if(p<.29)k='wind'; else if(p<.35)k='prism'; else if(p<.41)k='shield';
      if(k==='bronze' && y>=250 && y<=430 && Math.abs(x-W/2)<75) continue;
      S.pegs.push({x:x+(rnd()-.5)*8,y,k,lit:false,gone:false});
    }
  }
}
function spawnEnemy(){
  const e = ENEMIES[S.stage % ENEMIES.length]; const rg=REGIONS[Math.min(2,S.stage>>1)]; if(typeof warm!=='undefined'){ warm.color.set(rg.c); back.color.set(rg.b); }
  const hpv=Math.round(e.hp*HPK + S.stage*25); S.enemy = {...e, max:hpv, hp:hpv, shield:0, idx:0, frozen:0};
  S.actIdx = 0; hud();
}
// ---------- 렌더 (3D 연출) ----------
const canvas = document.getElementById('c');
const R = new THREE.WebGLRenderer({canvas, antialias:true});
R.setPixelRatio(Math.min(devicePixelRatio,2)); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0705);
scene.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .9;
scene.fog = new THREE.Fog(0x0b0705, 30, 70);
const cam = new THREE.PerspectiveCamera(42, 1, .1, 100);
const U = 1/45; // 2D px -> world
const wx = x => (x-W/2)*U, wy = y => -(y-H/2)*U;
scene.add(new THREE.HemisphereLight(0xffe9c8, 0x3a2410, 1.0));
const key = new THREE.DirectionalLight(0xffe0b0, 4.5); key.position.set(-6,10,14); key.castShadow = true; key.shadow.mapSize.set(2048,2048); key.shadow.camera.left=-16; key.shadow.camera.right=16; key.shadow.camera.top=22; key.shadow.camera.bottom=-22; key.shadow.camera.far=60; key.shadow.bias=-.0004; key.intensity=3.2; scene.add(key);
const warm = new THREE.PointLight(0xff9a3a, 160, 40); warm.position.set(0,-9,5); scene.add(warm);
const back = new THREE.PointLight(0x66ccff, 260, 30); back.position.set(0,2,-1.2); scene.add(back);
const brass = new THREE.MeshStandardMaterial({color:0xb08a3c, metalness:.95, roughness:.3});
const copper = new THREE.MeshStandardMaterial({color:0x9c5a2e, metalness:.85, roughness:.45});
const iron = new THREE.MeshStandardMaterial({color:0x3a3a40, metalness:.8, roughness:.5});
// 보드 판
const board = new THREE.Mesh(new THREE.BoxGeometry(W*U, H*U, .4), new THREE.MeshPhysicalMaterial({color:0x1a0f08, metalness:.1, roughness:.25, transparent:true, opacity:.74, clearcoat:1}));
board.position.z = -.3; board.receiveShadow = true; scene.add(board);
for(const s of [-1,1]){ const w = new THREE.Mesh(new THREE.BoxGeometry(.5, H*U, 1.2), copper); w.position.set(s*(W*U/2+.25),0,.2); w.material=iron; w.castShadow=true; scene.add(w); }
// 배경 톱니
function gear(r, teeth, thick, mat){
  const sh = new THREE.Shape(), step = Math.PI*2/teeth;
  for(let i=0;i<teeth;i++){ const a=i*step; const pts=[[r,a-step*.25],[r*1.18,a-step*.15],[r*1.18,a+step*.15],[r,a+step*.25]];
    pts.forEach(([rr,aa],j)=>{ const x=Math.cos(aa)*rr,y=Math.sin(aa)*rr; (i===0&&j===0)?sh.moveTo(x,y):sh.lineTo(x,y); }); }
  const hole = new THREE.Path(); hole.absarc(0,0,r*.35,0,Math.PI*2,true); sh.holes.push(hole);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh,{depth:thick,bevelEnabled:true,bevelSize:.03,bevelThickness:.03,bevelSegments:2}), mat); m.castShadow=true; return m;
}
const gears = [];
const mgr = new THREE.LoadingManager(); mgr.setURLModifier(u=>u.includes('colormap')||u.includes('variation')?COLORMAP:u);
const gl = new GLTFLoader(mgr);
const b64 = s=>{ const bin=atob(s), u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i); return u.buffer; };
const _cache={}, _ready={}; const loadGLB = async name => (_cache[name]=_cache[name]||loadRaw(name)).then(o=>o.clone(true));
const loadRaw = name => new Promise((res,rej)=>gl.parse(b64(GLB[name]),'./',g=>{ g.scene.traverse(o=>{ if(o.isMesh){ o.castShadow=true; o.receiveShadow=true; const m=o.material=o.material.clone(); m.metalness=.85; m.roughness=.4; m.envMapIntensity=1.2; if(m.color){ m.color.set(name.startsWith('cog')?0xe0a84a:name.startsWith('pipe')?0xd08a5a:0xb48a70); m.metalness=name==='machine'?.6:.9; } } }); _ready[name]=g.scene; res(g.scene); },rej));
async function loadKenney(){
  const place=[['cog-a',-9.5,6,7,1],['cog-b',9.8,1.5,8,-1],['cog-c',-9.8,-6,7.5,1],['cog-d',9.5,-9,6,-1],['cog-e',0,15,7,-1],['cog-a',-10.5,-15,9,-1]];
  for(const [n,x,y,sc,d] of place){ console.warn('load '+n); const o=await loadGLB(n); console.warn('ok '+n); const holder=new THREE.Group(); o.rotation.x=Math.PI/2; holder.add(o); holder.scale.setScalar(sc); holder.position.set(x,y,-1.6); holder.userData.d=d*.35/sc*3; scene.add(holder); gears.push({rotation:holder.rotation,userData:holder.userData,isHolder:true}); }
  for(const s of [-1,1]){ const proto=await loadGLB('pipe-large-long'); proto.rotation.z=Math.PI/2; proto.scale.setScalar(2.0); const bb=new THREE.Box3().setFromObject(proto), len=bb.max.y-bb.min.y;
    for(let k=0;k*len<H*U+len;k++){ const p=proto.clone(true); p.position.set(s*(W*U/2+1.7), -H*U/2+k*len, -.2); scene.add(p); } }
  await loadGLB('machine'); await loadGLB('cog-b'); await loadGLB('pipe-large-valve'); window.__kenneyReady=true; buildEnemyMesh();
}
loadKenney().then(()=>{ window.__kenney=true; }).catch(e=>console.error('kenney',e));
// 못
const pegGroup = new THREE.Group(); scene.add(pegGroup); const pegMeshes = [];
const VS=1.3; // 못 시각 크기 배율(충돌 반경은 그대로)
const gBase=new THREE.CylinderGeometry(PEG_R*U*VS*1.15, PEG_R*U*VS*1.3, .3, 28), gDome=new THREE.SphereGeometry(PEG_R*U*VS*.95,28,14,0,Math.PI*2,0,Math.PI/2), gRim=new THREE.TorusGeometry(PEG_R*U*VS*1.12,.05,8,32), gRiv=new THREE.SphereGeometry(.05,8,6);
function buildPegMeshes(){
  pegGroup.clear(); pegMeshes.length = 0;
  for(const p of S.pegs){
    const K = KIND[p.k], x=wx(p.x), y=wy(p.y);
    const base=new THREE.Mesh(gBase, brass); base.rotation.x=Math.PI/2; base.position.set(x,y,.0); base.castShadow=true; base.receiveShadow=true; pegGroup.add(base);
    const rim=new THREE.Mesh(gRim, copper); rim.position.set(x,y,.16); pegGroup.add(rim);
    const m = new THREE.Mesh(gDome, new THREE.MeshStandardMaterial({color:K.c, metalness:.7, roughness:.22, emissive:K.e, emissiveIntensity:p.k==='bronze'?0:.35}));
    m.rotation.x = Math.PI/2; m.position.set(x, y, .15); m.castShadow = true; pegGroup.add(m); p.mesh = m; p.base=p.k==='bronze'?0:.35; pegMeshes.push(m);
    for(let i=0;i<4;i++){ const a=i*Math.PI/2+Math.PI/4; const r=new THREE.Mesh(gRiv, brass); r.position.set(x+Math.cos(a)*PEG_R*U*VS*1.2, y+Math.sin(a)*PEG_R*U*VS*1.2, .17); pegGroup.add(r); }
    if(p.k!=='bronze'){ const ring = new THREE.Mesh(new THREE.TorusGeometry(PEG_R*U*VS*.6,.035,8,24), new THREE.MeshStandardMaterial({color:K.e,emissive:K.e,emissiveIntensity:1.6})); ring.position.set(x,y,.5); pegGroup.add(ring); p.ring = ring; }
  }
}
// 적 (태엽 인형)
const enemyG = new THREE.Group(); scene.add(enemyG);
let enemyFlash=0;
const eyeMat=new THREE.MeshStandardMaterial({color:0x66ccff,emissive:0x33aaff,emissiveIntensity:3});
async function buildEnemyMesh(){
  enemyG.clear(); const s = 1 + Math.min(S.stage,4)*.08;
  const tn=['machine','cog-b','pipe-large-valve'][S.stage%3]; const torso = _ready[tn] ? _ready[tn].clone(true) : null;
  if(S.enemy&&S.enemy.hp<=0&&false)return;
  if(torso){ torso.scale.setScalar(1.05); torso.position.set(0,-1.0,-.9); enemyG.add(torso); }
  else { const body = new THREE.Mesh(new THREE.BoxGeometry(1.6,1.8,1.1), copper); body.position.y=-.2; enemyG.add(body); }
  const head = new THREE.Mesh(new THREE.SphereGeometry(.7,28,18), brass); head.position.y=1.7; head.castShadow=true; enemyG.add(head);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(.5,.62,.35,20), copper); cap.position.y=2.3; enemyG.add(cap);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(.9,.22,.3), iron); visor.position.set(0,1.75,.6); enemyG.add(visor);
  for(const sx of [-.2,.2]){ const eye = new THREE.Mesh(new THREE.SphereGeometry(.14,12,8), eyeMat); eye.position.set(sx,1.75,.75); enemyG.add(eye); }
  const g1 = gear(.38,10,.14,brass); g1.position.set(0,-.5,.7); g1.name='g'; enemyG.add(g1);
  const key = gear(.35,8,.12,copper); key.position.set(0,.6,-1.0); key.name='g'; enemyG.add(key);
  for(const sx of [-1,1]){ const arm = new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,2.0,12), iron); arm.position.set(sx*1.5,.3,0); arm.rotation.z = sx*.35; arm.castShadow=true; enemyG.add(arm); const fist=new THREE.Mesh(new THREE.SphereGeometry(.4,16,12), brass); fist.position.set(sx*1.9,-.6,0); enemyG.add(fist); }
  { // 적마다 다른 외형: 눈 색, 머리 장식, 후광, 가슴 코어
    const vi=S.stage%6, VAR=[{eye:0x66ccff,deco:'antenna'},{eye:0x66ffd5,deco:'hood'},{eye:0xff5533,deco:'crown'},{eye:0xffcc33,deco:'plume'},{eye:0xff8844,deco:'horns'},{eye:0xff3366,deco:'crown2'}][vi];
    const em=new THREE.MeshStandardMaterial({color:VAR.eye,emissive:VAR.eye,emissiveIntensity:3});
    enemyG.children.forEach(c=>{ if(c.material===eyeMat) c.material=em; });
    const glow=new THREE.MeshStandardMaterial({color:VAR.eye,emissive:VAR.eye,emissiveIntensity:.9,metalness:.3,roughness:.3});
    const core=new THREE.Mesh(new THREE.SphereGeometry(.3,20,14),glow); core.position.set(0,.2,.95); enemyG.add(core);
    const coreRing=new THREE.Mesh(new THREE.TorusGeometry(.62,.07,10,28),brass); coreRing.position.set(0,.2,.95); enemyG.add(coreRing);
    const halo=new THREE.Mesh(new THREE.TorusGeometry(1.25,.06,10,48),glow); halo.position.set(0,1.75,-.7); halo.name='g'; enemyG.add(halo);
    const spk=(n,r,h,y,zz,mat,tilt)=>{ for(let i=0;i<n;i++){ const a=(i/(n-1)-.5)*Math.PI*tilt; const c=new THREE.Mesh(new THREE.ConeGeometry(.1,h,8),mat); c.position.set(Math.sin(a)*r,y+Math.cos(a)*.1,zz); c.rotation.z=-a; enemyG.add(c); } };
    if(VAR.deco==='antenna'){ const a=new THREE.Mesh(new THREE.CylinderGeometry(.04,.04,.9,8),iron); a.position.set(0,2.9,0); enemyG.add(a); const b=new THREE.Mesh(new THREE.SphereGeometry(.14,12,10),glow); b.position.set(0,3.4,0); enemyG.add(b); }
    if(VAR.deco==='hood'){ const h=new THREE.Mesh(new THREE.ConeGeometry(.85,1.2,24),copper); h.position.set(0,2.65,0); enemyG.add(h); }
    if(VAR.deco==='crown'||VAR.deco==='crown2'){ spk(VAR.deco==='crown'?5:7,.62,.7,2.7,0,brass,1.7); if(VAR.deco==='crown2'){ const h2=new THREE.Mesh(new THREE.TorusGeometry(1.7,.05,10,48),glow); h2.position.set(0,1.75,-.9); h2.name='g'; enemyG.add(h2); } }
    if(VAR.deco==='plume'){ const p=new THREE.Mesh(new THREE.ConeGeometry(.22,1.2,10),glow); p.position.set(0,3.0,-.2); p.rotation.x=-.5; enemyG.add(p); }
    if(VAR.deco==='horns'){ for(const sx of [-1,1]){ const h=new THREE.Mesh(new THREE.ConeGeometry(.17,1.1,10),brass); h.position.set(sx*.62,2.6,0); h.rotation.z=-sx*.7; enemyG.add(h); const pd=new THREE.Mesh(new THREE.SphereGeometry(.55,16,12),copper); pd.position.set(sx*1.15,1.2,0); pd.scale.set(1,.7,1); enemyG.add(pd); } }
  }
  { const eg=new THREE.PointLight(0x55bbff,14,9); eg.position.set(0,1.75,1.4); enemyG.add(eg); const bk=new THREE.PointLight(0xffaa55,10,12); bk.position.set(0,.5,-1.6); enemyG.add(bk); }
  enemyG.scale.setScalar(s*2.9); enemyG.position.set(0, wy(380), -3.4);
}
// 구슬
const ballMat = new THREE.MeshStandardMaterial({color:0xfff2c0, emissive:0xffaa33, emissiveIntensity:1.6, metalness:.6, roughness:.2});
const ballGeo = new THREE.SphereGeometry(BALL_R*U,20,14);
const aimLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({color:0xffd27a, dashSize:.25, gapSize:.2})); scene.add(aimLine);
const launcher = new THREE.Mesh(new THREE.CylinderGeometry(.3,.45,.9,16), brass); launcher.position.set(0, wy(60)+0.0, .4); scene.add(launcher);
const waves=[]; const waveGeo=new THREE.RingGeometry(.8,1,40);
function wave(x,y,c,sz){ const m=new THREE.Mesh(waveGeo,new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:.9,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide})); m.position.set(x,y,.6); scene.add(m); waves.push({m,t:0,sz}); }
// 증기 입자
const MAXP = 400, pPos = new Float32Array(MAXP*3), pVel = [], pLife = new Float32Array(MAXP);
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos,3));
const pts = new THREE.Points(pGeo, new THREE.PointsMaterial({color:0xffe9c8,size:.28,transparent:true,opacity:.6,depthWrite:false,blending:THREE.AdditiveBlending}));
pts.frustumCulled = false; scene.add(pts); let pHead = 0;
for(let i=0;i<MAXP;i++){ pVel.push(new THREE.Vector3()); pPos[i*3+2]=-100; }
function puff(x,y,n,col){ for(let i=0;i<n;i++){ const k=pHead++%MAXP; pPos[k*3]=wx(x);pPos[k*3+1]=wy(y);pPos[k*3+2]=.5; pVel[k].set((Math.random()-.5)*3,(Math.random()-.2)*3,Math.random()*1.5); pLife[k]=.5+Math.random()*.6; } }
const composer = new EffectComposer(R); composer.addPass(new RenderPass(scene,cam));
const bloom = new UnrealBloomPass(new THREE.Vector2(512,512), .32, .5, .9); composer.addPass(bloom); composer.addPass(new OutputPass());
// ---------- 입력 ----------
function resize(){ const w=innerWidth,h=innerHeight; R.setSize(w,h,false); composer.setSize(w,h); bloom.resolution.set(w,h); cam.aspect=w/h; cam.updateProjectionMatrix(); const t=Math.tan(THREE.MathUtils.degToRad(cam.fov/2)); camBase.set(0,.6, Math.max(27, 7.3/(cam.aspect*t))); }
const camBase = new THREE.Vector3(0,-.5,26);
addEventListener('resize', resize); resize();
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0,0,1), 0);
function pointerToBoard(ev){ const r=canvas.getBoundingClientRect(); const nd=new THREE.Vector2((ev.clientX-r.left)/r.width*2-1, -((ev.clientY-r.top)/r.height)*2+1); ray.setFromCamera(nd,cam); const out=new THREE.Vector3(); ray.ray.intersectPlane(plane,out); return {x:out.x/U+W/2, y:-out.y/U+H/2}; }
const setAim = e=>{ const p=pointerToBoard(e); if(!isFinite(p.x)||!isFinite(p.y))return; S.aim = Math.max(.25, Math.min(Math.PI-.25, Math.atan2(p.y-60, p.x-W/2))); };
let touching=false;
canvas.addEventListener('pointermove', e=>{ if(S.phase!=='aim')return; if(e.pointerType==='mouse' || touching) setAim(e); });
canvas.addEventListener('pointerdown', e=>{ if(S.over||S.phase!=='aim')return; setAim(e); if(e.pointerType==='mouse'){ if(e.button===0) fire(); } else { touching=true; canvas.setPointerCapture(e.pointerId); } });
const endTouch = e=>{ if(!touching)return; touching=false; if(S.phase==='aim'&&!S.over&&e.type==='pointerup') fire(); };
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', endTouch);
canvas.addEventListener('contextmenu', e=>{ e.preventDefault(); steam(); });
addEventListener('keydown', e=>{ if(e.code==='Space'){ e.preventDefault(); steam(); } });
document.getElementById('steam').onclick = steam;
const relicEl=document.getElementById('rel');
// ---------- 게임 로직 ----------
const has=id=>S.relics.includes(id);
function fire(){
  S.phase='fly'; S.combo=0; S.mult=1; S.crit=false; S.base=4; S.hits=0; S.steam=2+(has('valve')?1:0); S.maxSteam=S.steam; S.hitPrism=0; S.base+=has('spring')?3:0;
  if(S.orb==='twin') S.balls.push({x:W/2+14,y:60,vx:Math.cos(S.aim+.08)*620,vy:Math.sin(S.aim+.08)*620,mesh:newBallMesh(),life:0});
  S.balls.push({x:W/2,y:60,vx:Math.cos(S.aim)*620,vy:Math.sin(S.aim)*620,mesh:newBallMesh(),life:0}); hud();
}
function newBallMesh(){ const m=new THREE.Mesh(ballGeo,ballMat); m.castShadow=true; scene.add(m); return m; }
function steam(){
  if(S.phase!=='fly'||S.steam<=0)return; S.steam--; 
  for(const b of S.balls){ if(b.vy>-200){} b.vy = -Math.abs(b.vy)*0; b.vy = -520; b.vx*=.6; puff(b.x,b.y,24); }
  S.shake=.3; hud(); beep(300,.12,'sawtooth',.1); noise(.35,.18,2600);
}
function pegHit(b,p){
  S.combo++; S.hits++; p.lit = true; const K=KIND[p.k]; S.base += (p.k==='bronze'?.5:0); 
  switch(p.k){
    case 'crit': S.crit=true; beep(880,.3,'sine',.15); break;
    case 'mult': S.mult += .5; beep(180,.2,'triangle',.2); break;
    case 'bomb': S.base += 8; for(const q of S.pegs) if(!q.lit&&Math.hypot(q.x-p.x,q.y-p.y)<92){ q.lit=true; S.base+=.5; } puff(p.x,p.y,40); S.shake=.8; beep(90,.35,'sawtooth',.25); noise(.4,.3,700); break;
    case 'wind': S.steam=Math.min(S.steam+1,3); b.vy=-Math.max(300,Math.abs(b.vy)); beep(520,.15,'square',.08); break;
    case 'prism': if(S.balls.length<5) S.balls.push({x:b.x,y:b.y,vx:-b.vx*.9+(Math.random()-.5)*80,vy:b.vy,mesh:newBallMesh(),life:0}); beep(1200,.12,'sine',.1); break;
    case 'shield': S.shield += has('plate')?10:5; beep(260,.12,'triangle',.12); break;
    default: beep(420+S.combo*18,.08,'sine',.08);
  }
  puff(p.x,p.y,6); wave(wx(p.x),wy(p.y),K.e,.7); S.zoom=Math.min(1,S.combo/14); showCombo(); hud();
}
let comboT; function showCombo(){ const c=document.getElementById('combo'); c.textContent = S.combo>=3?`${S.combo} 연타  x${S.mult.toFixed(1)}`:''; c.style.opacity=S.combo>=3?1:0; clearTimeout(comboT); comboT=setTimeout(()=>c.style.opacity=0,900); }
function volley(){ S.stats.turns++;
  const dmg = Math.round(S.base * S.mult * (S.crit?(has('lens')?3:2):1) * (S.orb==='heavy'?1.25:1));
  S.phase='resolve'; S.lastDmg = dmg;
  const e=S.enemy; let d=dmg; if(e.shield>0){ const a=Math.min(e.shield,d); e.shield-=a; d-=a; } e.hp=Math.max(0,e.hp-d);
  puff(W/2,-40,60); S.shake=1.2; enemyFlash=1; wave(0,wy(400),0xffb040,3.2); beep(140,.5,'sawtooth',.3); beep(70,.8,'sine',.35); noise(.6,.35,900);
  flash(`일제 사격 ${dmg}${S.crit?' (치명)':''}`);
  hud();
  later(()=>{ if(e.hp<=0){ win(); } else enemyTurn(); }, .9);
}
function enemyTurn(){
  const e=S.enemy; const [k,v] = e.acts[S.actIdx % e.acts.length]; S.actIdx++;
  if(e.frozen>0){ e.frozen--; } else if(k==='attack'||k==='heavy'){ let d=Math.round(v*DMK); const a=Math.min(S.shield,d); S.shield-=a; d-=a; S.pHp=Math.max(0,S.pHp-d); S.shake=.6; flash(`${e.name}의 공격 ${Math.round(v*DMK)}`); }
  else if(k==='defend'){ e.shield+=v; flash(`${e.name} 방어 ${v}`); }
  else if(k==='heal'){ e.hp=Math.min(e.max,e.hp+v); flash(`${e.name} 수리 ${v}`); }
  hud();
  later(()=>{ if(S.pHp<=0){ lose(); } else nextAim(); }, .8);
}
function nextAim(){ for(const p of S.pegs){ if(p.lit){ p.lit=false; } } S.phase='aim'; hud(); }
function win(){ flash('적 격파'); S.stage++; puff(W/2,380,90); wave(0,wy(380),0xffe080,4.5); setTimeout(()=>wave(0,wy(380),0x66ccff,3.2),160); S.shake=1.6; enemyFlash=1; beep(520,.25,'triangle',.2); noise(.5,.3,1800);
  if(S.stage>=ENEMIES.length){ S.stats.clears++; showMsg('시계탑 정복! (프로토타입 끝)', '다시 시작', ()=>{ S.stage=0; S.pHp=S.pMax=75; S.relics=[]; S.orb=null; reset(); }); return; }
  const pool=[...RELICS.filter(r=>!has(r.id)).map(r=>({...r,kind:'유물'})),...ORBS.filter(o=>o.id!==S.orb).map(o=>({...o,kind:'오브'}))].sort(()=>Math.random()-.5).slice(0,2); pool.push({id:'rest',name:'정비소',desc:'압력계 +30 회복',kind:'정비'});
  showChoice(`${REGIONS[Math.min(2,S.stage>>1)].n} - 다음: ${ENEMIES[S.stage%ENEMIES.length].name}. 보상을 고르세요`, pool, c=>{
    if(c.kind==='정비'){ S.pHp=Math.min(S.pMax,S.pHp+30); }
    else if(c.kind==='유물'){ S.relics.push(c.id); if(c.id==='boiler'){ S.pMax+=20; S.pHp=Math.min(S.pMax,S.pHp+20); } } else S.orb=c.id;
    S.pHp=Math.min(S.pMax,S.pHp+15); reset(); }); }
function showChoice(t,items,cb){ S.over=true; document.getElementById('msgT').textContent=t; const mb=document.getElementById('msgB'); mb.style.display='none'; const box=document.getElementById('choices'); box.innerHTML='';
  items.forEach(c=>{ const b=document.createElement('button'); b.className='card'; b.innerHTML=`<small>${c.kind}</small><b>${c.name}</b><span>${c.desc}</span>`; b.onclick=()=>{ box.innerHTML=''; mb.style.display=''; document.getElementById('msg').style.display='none'; cb(c); }; box.appendChild(b); });
  document.getElementById('msg').style.display='flex'; }
S.stats={clears:0,losses:0,byStage:[0,0,0,0,0,0],turns:0};
function lose(){ S.stats.losses++; S.stats.byStage[Math.min(5,S.stage)]++; showMsg('압력계 파열', '다시 도전', ()=>{ S.stage=0; S.pMax=75; S.pHp=S.pMax; S.shield=0; S.relics=[]; S.orb=null; reset(); }); }
function reset(){ buildPegs(); buildPegMeshes(); spawnEnemy(); buildEnemyMesh(); S.phase='aim'; S.over=false; S.shield=0; hud(); }
function showMsg(t,b,cb){ S.over=true; document.getElementById('msgB').style.display=''; document.getElementById('choices').innerHTML=''; document.getElementById('msgT').textContent=t; const mb=document.getElementById('msgB'); mb.textContent=b; document.getElementById('msg').style.display='flex'; mb.onclick=()=>{ document.getElementById('msg').style.display='none'; cb(); }; }
let flashT; function flash(t){ const el=document.getElementById('stat'); el.textContent=t; clearTimeout(flashT); }
function hud(){
  const e=S.enemy; if(!e)return;
  eName.textContent = `${e.name}  ${e.hp}/${e.max}`+(e.shield?`  방어 ${e.shield}`:'');
  eHp.style.width = (e.hp/e.max*100)+'%'; pHp.style.width=(S.pHp/S.pMax*100)+'%';
  const [k,v]=e.acts[S.actIdx % e.acts.length]; const nm={attack:'공격',heavy:'중공격',defend:'방어',heal:'수리'}[k];
  intent.textContent = `다음: ${nm} ${(k==='attack'||k==='heavy')?Math.round(v*DMK):v}`; shield.textContent = S.shield?`방호막 ${S.shield}`:''; relicEl.textContent = (S.orb?'오브: '+ORBS.find(o=>o.id===S.orb).name+'  ':'')+S.relics.map(id=>RELICS.find(r=>r.id===id).name).join(' / ');
  document.getElementById('steam').disabled = !(S.phase==='fly'&&S.steam>0); document.getElementById('steam').textContent = `증기 분사 x${S.steam||0} (Space)`;
  if(S.phase==='fly') document.getElementById('stat').textContent = `콤보 ${S.combo}  피해 ${Math.round(S.base*S.mult*(S.crit?2:1))}`;
}
// ---------- 물리 ----------
function step(dt){
  const sub=4, h=dt/sub;
  for(let s=0;s<sub;s++) for(const b of S.balls){
    b.vy += G*h; b.x += b.vx*h; b.y += b.vy*h; b.life += h;
    if(b.x<BALL_R+8){ b.x=BALL_R+8; b.vx=Math.abs(b.vx)*.8; } if(b.x>W-BALL_R-8){ b.x=W-BALL_R-8; b.vx=-Math.abs(b.vx)*.8; }
    if(b.y<BALL_R+20){ b.y=BALL_R+20; b.vy=Math.abs(b.vy)*.6; }
    for(const p of S.pegs){ const dx=b.x-p.x, dy=b.y-p.y, d=Math.hypot(dx,dy), md=PEG_R+BALL_R; if(d<md&&d>0){ const nx=dx/d, ny=dy/d; b.x=p.x+nx*md; b.y=p.y+ny*md; const vn=b.vx*nx+b.vy*ny; if(vn<0){ b.vx-=1.82*vn*nx; b.vy-=1.82*vn*ny; } if(!p.lit) pegHit(b,p); else if(Math.random()<.1) S.base+=0; } }
  }
  for(let i=S.balls.length-1;i>=0;i--){ const b=S.balls[i]; if(b.y>H+30||b.life>25){ (S.stats.life=S.stats.life||[]).push(+b.life.toFixed(1)); scene.remove(b.mesh); S.balls.splice(i,1); } }
  if(S.phase==='fly' && S.balls.length===0) volley();
}
// ---------- 음향 (WebAudio 합성) ----------
let AC; function ensureAC(){ try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)(); if(AC.state==='suspended') AC.resume(); }catch(e){} }
addEventListener('pointerdown',ensureAC); addEventListener('keydown',ensureAC); addEventListener('touchend',ensureAC);
function noise(d,v,f){ try{ ensureAC(); const n=Math.floor(AC.sampleRate*d), buf=AC.createBuffer(1,n,AC.sampleRate), ch=buf.getChannelData(0); for(let i=0;i<n;i++) ch[i]=(Math.random()*2-1)*(1-i/n); const src=AC.createBufferSource(); src.buffer=buf; const fl=AC.createBiquadFilter(); fl.type='lowpass'; fl.frequency.value=f||1200; const g=AC.createGain(); g.gain.value=v||.2; src.connect(fl).connect(g).connect(AC.destination); src.start(); }catch(e){} }
function beep(f,d,type,v){ try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)(); const o=AC.createOscillator(), g=AC.createGain(); o.type=type; o.frequency.value=f; g.gain.setValueAtTime(v||.1,AC.currentTime); g.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+d); o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime+d); }catch(e){} }
// ---------- 루프 ----------
const Q=[]; function later(fn,sec){ Q.push({at:S.t+sec,fn}); }
function tick(dt){ S.t+=dt; for(let i=Q.length-1;i>=0;i--){ if(S.t>=Q[i].at){ const f=Q[i].fn; Q.splice(i,1); f(); } } if(S.phase==='fly') step(dt);
  if(auto && S.phase==='aim' && !S.over){ S.aim = .5 + Math.random()*2.1; fire(); } if(auto && S.phase==='fly' && Math.random()<.02) steam(); if(auto && S.over){ const c=document.querySelector('#choices .card'); (c||document.getElementById('msgB')).click(); } }

let last=performance.now(), auto = new URLSearchParams(location.search).get('autoplay')==='1';
function frame(now){
  const dt=Math.min(.033,(now-last)/1000); last=now; tick(dt);
  gears.forEach(g=>{ if(g.isHolder) g.rotation.y += g.userData.d*dt; else g.rotation.z += g.userData.d*dt; });
  enemyG.children.forEach(c=>{ if(c.name==='g') c.rotation.z += dt*1.5; }); enemyG.position.y = wy(380)+Math.sin(S.t*1.6)*.2;
  for(const p of S.pegs){ if(!p.mesh)continue; const t = p.lit?1:0; const m=p.mesh.material; m.emissiveIntensity += (Math.max(t*2.2,p.base||0) - m.emissiveIntensity)*Math.min(1,dt*10); p.mesh.scale.setScalar(1+(p.lit?.08:0)); if(p.ring) p.ring.rotation.z += dt; }
  S.balls.forEach(b=>b.mesh.position.set(wx(b.x),wy(b.y),.3));
  if(S.phase==='aim'){ const a=S.aim, pts2=[]; let x=W/2,y=60,vx=Math.cos(a)*620,vy=Math.sin(a)*620; for(let i=0;i<70;i++){ pts2.push(new THREE.Vector3(wx(x),wy(y),.35)); for(let k=0;k<2;k++){ vy+=G*.008; x+=vx*.008; y+=vy*.008; } if(y>H)break; let hit=false; for(const p of S.pegs){ if(Math.hypot(x-p.x,y-p.y)<PEG_R+BALL_R){ hit=true; break; } } if(hit||x<10||x>W-10)break; } if(pts2.length>1){ try{ aimLine.geometry.setFromPoints(pts2); aimLine.computeLineDistances(); aimLine.visible=true; }catch(e){ aimLine.visible=false; } } launcher.rotation.z = a-Math.PI/2+Math.PI; launcher.position.set(wx(W/2),wy(60),.4); } else aimLine.visible=false;
  for(let i=waves.length-1;i>=0;i--){ const w=waves[i]; w.t+=dt; const k=w.t/.7; if(k>=1){ scene.remove(w.m); w.m.material.dispose(); waves.splice(i,1); continue; } const s=.3+w.sz*(1-Math.pow(1-k,2)); w.m.scale.set(s,s,1); w.m.material.opacity=.9*(1-k); }
// 증기 입자
  for(let i=0;i<MAXP;i++){ if(pLife[i]>0){ pLife[i]-=dt; pPos[i*3]+=pVel[i].x*dt; pPos[i*3+1]+=pVel[i].y*dt; pPos[i*3+2]+=pVel[i].z*dt; if(pLife[i]<=0)pPos[i*3+2]=-100; } } pGeo.attributes.position.needsUpdate=true;
  // 카메라 연출: 콤보 줌, 흔들림
  S.shake=Math.max(0,S.shake-dt*2.2); S.zoom=Math.max(0,S.zoom-dt*.15);
  const fx = (Math.random()-.5)*S.shake*.25, fy=(Math.random()-.5)*S.shake*.25;
  let bx=0; if(S.balls[0]) bx=(S.balls[0].x-W/2)*U*.05;
  cam.position.set(camBase.x+bx*(.5+S.zoom)+fx, camBase.y+1.2-S.zoom*1.0+fy, camBase.z-S.zoom*3.0); cam.lookAt(bx*.5,.4,0);
  composer.render(); requestAnimationFrame(frame);
}
reset(); const simN=+new URLSearchParams(location.search).get('sim')||0; for(let i=0;i<simN;i++) tick(1/60); requestAnimationFrame(frame);
window.__S = S; setInterval(()=>{ document.title = JSON.stringify({stage:S.stage,ehp:S.enemy.hp,php:S.pHp,phase:S.phase,combo:S.combo,dmg:S.lastDmg}); },500);
window.__win=win;
window.__reset=reset;
window.__eg=enemyG;
