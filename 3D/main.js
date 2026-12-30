// 3D companion to the 2D map. Listings come from ../data.js and ../sheet.js, so both sites share one set of data.
import * as T from 'three';
import {OrbitControls} from './OrbitControls.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, m => `&#${m.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const phone = matchMedia('(max-width:760px)').matches;

// One unit is 100 metres. Heights are doubled so the hills read at city scale.
const W = -122.535, E = -122.345, S = 37.695, N = 37.845, KX = 879.9577, KZ = 1109.9, V = 2.1;
const SX = (E - W) * KX, SZ = (N - S) * KZ;
const toX = lng => (lng - (W + E) / 2) * KX, toZ = lat => ((S + N) / 2 - lat) * KZ;

// Faiths: churches A to Z, then other religions A to Z. Baptist churches get their own group, as on the 2D map.
const OTHERS = ["Baha'i", 'Buddhist', 'Hindu', 'Interfaith', 'Jewish', 'Muslim', 'Shinto', 'Other'];
const COLOR = {Anglican:'#6a1b4d', 'Christian (general)':'#607d8b', Evangelical:'#1f5fbf', 'Evangelical Baptist':'#e8590c', Mainline:'#2e7d32', 'Non-denominational':'#0097a7',
  Orthodox:'#795548', Reformed:'#455a64', 'Roman Catholic':'#7b1fa2', 'Salvation Army':'#b71c1c', "Baha'i":'#9e6b00', Buddhist:'#a87000', Hindu:'#d84315',
  Interfaith:'#00796b', Jewish:'#1a237e', Muslim:'#00695c', Shinto:'#ad1457', Other:'#616161'};
const st = w => `fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const GLYPH = {cross:`<path ${st(2.6)} d="M12 5.5v13M8 9.8h8"/>`, Orthodox:`<path ${st(2)} d="M12 5v14M9.8 7.3h4.4M7.6 10.4h8.8M9.4 14.4l5.2 2"/>`,
  Buddhist:`<circle cx="12" cy="12" r="5.8" ${st(1.7)}/><path ${st(1.5)} d="M12 6v12M6 12h12M7.8 7.8l8.4 8.4M16.2 7.8l-8.4 8.4"/>`,
  Hindu:'<text x="12" y="16.8" font-size="13" text-anchor="middle" fill="#fff">ॐ</text>', Jewish:`<path ${st(1.7)} d="M12 5.4l5.6 9.8H6.4zM12 18.6L6.4 8.8h11.2z"/>`,
  Muslim:'<path fill="#fff" d="M14.6 6.2a6.3 6.3 0 1 0 0 11.6 5.2 5.2 0 1 1 0-11.6zM16.4 9.4l.8 1.8 2 .2-1.5 1.3.4 1.9-1.7-1-1.7 1 .4-1.9-1.5-1.3 2-.2z"/>',
  Shinto:`<path ${st(2)} d="M6 7.5h12M7.5 11h9M8.8 7.5V18M15.2 7.5V18"/>`, Interfaith:`<circle cx="9.6" cy="12" r="4" ${st(1.8)}/><circle cx="14.4" cy="12" r="4" ${st(1.8)}/>`,
  "Baha'i":`<path ${st(1.7)} d="M12 5.5v13M6.4 8.8l11.2 6.4M17.6 8.8L6.4 15.2"/>`, Other:'<circle cx="12" cy="12" r="3.4" fill="#fff"/>'};
const groupOf = c => c.startsWith('Evangelical – Baptist') ? 'Evangelical Baptist' : c.split(' – ')[0];
const iconURL = g => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.8" fill="${COLOR[g]}" stroke="#fff" stroke-width="1.5"/>${GLYPH[g] || GLYPH.cross}</svg>`);

// Use the spreadsheet's current list if it answers quickly. Otherwise it is kept for the next visit.
const fresh = await Promise.race([Sheet.live(), new Promise(r => setTimeout(r, 2500))]); if (fresh) window.PLACES = fresh;
const PL = PLACES.map((p, i) => ({...p, i, grp:groupOf(p.c), year:+(/\d{4}/.exec(p.y || '') || [0])[0]}));
const GROUPS = [...new Set(PL.map(p => p.grp))].sort((a, b) => (OTHERS.indexOf(a) - OTHERS.indexOf(b)) || a.localeCompare(b));
const count = Object.fromEntries(GROUPS.map(g => [g, PL.filter(p => p.grp === g).length]));
const on = new Set(GROUPS);

let renderer;
try { renderer = new T.WebGLRenderer({canvas:$('stage'), antialias:true, powerPreference:'high-performance'}); }
catch { $('load').innerHTML = '<p>This browser can’t show 3D. <a href="../">Open the 2D map</a></p>'; throw new Error('No WebGL'); }
renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.5 : 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(38, 1, 0.5, 900);
const ctl = new OrbitControls(cam, renderer.domElement);
Object.assign(ctl, {enableDamping:true, dampingFactor:.07, maxPolarAngle:1.46, minDistance:5, maxDistance:260, zoomToCursor:true}); ctl.listenToKeyEvents($('stage'));

const image = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });
const tex = (img, srgb = true) => { const t = new T.Texture(img); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t; };

let G, H; // elevation grid
const ground = (x, z) => { const u = (x / SX + .5) * (G - 1), v = (z / SZ + .5) * (G - 1); if (u < 0 || v < 0 || u >= G - 1 || v >= G - 1) return 0;
  const a = u | 0, b = v | 0, f = u - a, g = v - b; return Math.max(0, ((H[b * G + a] * (1 - f) + H[b * G + a + 1] * f) * (1 - g) + (H[b * G + G + a] * (1 - f) + H[b * G + G + a + 1] * f) * g)); };
const U = {time:{value:0}, night:{value:0}, top:{value:new T.Color()}, hor:{value:new T.Color()}, sun:{value:new T.Vector3()}, sunC:{value:new T.Color()}, fog:{value:.35}, dpr:{value:renderer.getPixelRatio()}, zoom:{value:1}};
// One small tiling cloud texture drives fog and water: R is cloud, G and B are its slope.
function clouds(n = 256) {
  const f = new Float32Array(n * n), rnd = (x, y, o) => { const s = Math.sin(x * 127.1 + y * 311.7 + o * 74.7) * 43758.5453; return s - Math.floor(s); };
  for (let o = 0, per = 6, amp = .5; o < 5; o++, per *= 2, amp *= .5) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n * per, v = y / n * per, a = u | 0, b = v | 0, p = u - a, q = v - b, s = p * p * (3 - 2 * p), r = q * q * (3 - 2 * q), A = (a + 1) % per, B = (b + 1) % per;
    f[y * n + x] += amp * ((rnd(a, b, o) * (1 - s) + rnd(A, b, o) * s) * (1 - r) + (rnd(a, B, o) * (1 - s) + rnd(A, B, o) * s) * r); }
  const d = new Uint8Array(n * n * 4), at = (x, y) => f[(y + n) % n * n + (x + n) % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([at(x, y) * 255, 128 + (at(x - 1, y) - at(x + 1, y)) * 900, 128 + (at(x, y - 1) - at(x, y + 1)) * 900, 255], (y * n + x) * 4);
  const c = new T.DataTexture(d, n, n); c.wrapS = c.wrapT = T.RepeatWrapping; c.magFilter = T.LinearFilter; c.minFilter = T.LinearMipmapLinearFilter; c.generateMipmaps = true; c.needsUpdate = true; return c;
}
U.cloud = {value:clouds()};
const HASH = 'float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}';

const sun = new T.DirectionalLight(0xffffff, 3), hemi = new T.HemisphereLight(0xffffff, 0x8a8f80, 1);
sun.castShadow = true; sun.shadow.mapSize.setScalar(phone ? 1024 : 2048); sun.shadow.bias = -.0012; sun.shadow.normalBias = .12;
Object.assign(sun.shadow.camera, {left:-95, right:95, top:95, bottom:-95, near:20, far:420}); scene.add(sun, sun.target, hemi);

let landMat, glassMat;
function buildCity(hImg, land, glow, B) {
  G = hImg.width; const c = document.createElement('canvas'); c.width = c.height = G; const x = c.getContext('2d', {willReadFrequently:true}); x.drawImage(hImg, 0, 0);
  const d = x.getImageData(0, 0, G, G).data; H = new Float32Array(G * G); for (let i = 0; i < G * G; i++) H[i] = ((d[i * 4] * 256 + d[i * 4 + 1]) / 100 - 20) / 100 * V;
  const geo = new T.PlaneGeometry(SX, SZ, G - 1, G - 1); geo.rotateX(-Math.PI / 2); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, H[i]); geo.computeVertexNormals();
  landMat = new T.MeshStandardMaterial({map:tex(land), emissiveMap:tex(glow), emissive:0xffb066, emissiveIntensity:0, roughness:1});
  const m = new T.Mesh(geo, landMat); m.receiveShadow = m.castShadow = true; scene.add(m);
  // Skyline: each building over 19 m, plus two towers that are newer or shaped unlike a box.
  const n = B.length / 6, box = new T.BoxGeometry(1, 1, 1); box.translate(0, .5, 0);
  glassMat = new T.MeshStandardMaterial({color:0xe9ecea, roughness:.75, emissive:0xffc98a, emissiveIntensity:0});
  const inst = new T.InstancedMesh(box, glassMat, n), o = new T.Object3D();
  for (let i = 0; i < n; i++) { const [bx, bz, w, l, a, h] = B.slice(i * 6, i * 6 + 6); o.position.set(bx, ground(bx, bz) - .05, bz); o.rotation.y = -a; o.scale.set(w, h / 100 * V + .05, l); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); }
  inst.castShadow = inst.receiveShadow = true; scene.add(inst);
  const add = (g, mat, lng, lat, y = 0) => { const q = new T.Mesh(g, mat), X = toX(lng), Z = toZ(lat); q.position.set(X, ground(X, Z) + y, Z); q.castShadow = true; scene.add(q); return q; };
  const sf = new T.CylinderGeometry(.16, .27, 3.26 * V, 20); sf.translate(0, 1.63 * V, 0); add(sf, glassMat, -122.3969, 37.7898);
  const ta = new T.ConeGeometry(.33, 2.6 * V, 4); ta.rotateY(.6); ta.translate(0, 1.3 * V, 0); add(ta, glassMat, -122.4028, 37.7952);
  const steel = new T.MeshStandardMaterial({color:0xb8402a, roughness:.6, emissive:0xb8402a, emissiveIntensity:.12}), grey = new T.MeshStandardMaterial({color:0xaab4b8, roughness:.6});
  for (let i = 0; i < 3; i++) { const a = i * 2.094, g = new T.CylinderGeometry(.03, .06, 2.98 * V, 6); g.translate(0, 1.49 * V, 0); const q = add(g, steel, -122.4528, 37.7552); q.position.x += Math.cos(a) * .17; q.position.z += Math.sin(a) * .17; }
  const v3 = (lng, lat, y) => new T.Vector3(toX(lng), y * V / 100, toZ(lat));
  function bridge(a, b, towers, deck, high, mat) {
    const at = t => a.clone().lerp(b, t), dir = b.clone().sub(a), len = Math.hypot(dir.x, dir.z), ang = Math.atan2(dir.x, dir.z);
    const slab = new T.Mesh(new T.BoxGeometry(.3, .1, len), mat); slab.position.copy(at(.5)).setY(deck * V / 100); slab.rotation.y = ang; slab.castShadow = true; scene.add(slab);
    const side = new T.Vector3(Math.cos(ang), 0, -Math.sin(ang)).multiplyScalar(.15), top = high * V / 100, lo = deck * V / 100;
    for (const t of towers) for (const s of [-1, 1]) { const leg = new T.Mesh(new T.BoxGeometry(.09, top, .13), mat); leg.position.copy(at(t)).addScaledVector(side, s).setY(top / 2); leg.rotation.y = ang; leg.castShadow = true; scene.add(leg);
      for (const y of [.62, .8, .97]) { const br = new T.Mesh(new T.BoxGeometry(.3, .08, .08), mat); br.position.copy(at(t)).setY(top * y); br.rotation.y = ang; scene.add(br); } }
    const stops = [0, ...towers, 1], hang = [];
    for (const s of [-1, 1]) for (let i = 0; i < stops.length - 1; i++) { const pts = [], y0 = i ? top : lo, y1 = i < stops.length - 2 ? top : lo;
      for (let k = 0; k <= 24; k++) { const f = k / 24, sag = 4 * f * (1 - f) * (i && i < stops.length - 2 ? (top - lo) * .93 : (top - lo) * .22), q = at(stops[i] + (stops[i + 1] - stops[i]) * f).addScaledVector(side, s).setY(y0 + (y1 - y0) * f - sag); pts.push(q); if (k % 2) hang.push(q.clone(), q.clone().setY(lo)); }
      const cab = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 40, .028, 5), mat); scene.add(cab); }
    scene.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(hang), new T.LineBasicMaterial({color:mat.color, transparent:true, opacity:.6})));
  }
  bridge(v3(-122.4761, 37.8088, 0), v3(-122.4798, 37.8297, 0), [.24, .8], 70, 227, steel);
  bridge(v3(-122.3893, 37.7868, 0), v3(-122.3664, 37.8078, 0), [.17, .4, .6, .83], 62, 158, grey);
  // Water, sky and fog
  const sky = new T.Mesh(new T.SphereGeometry(600, 32, 16), new T.ShaderMaterial({side:T.BackSide, depthWrite:false, uniforms:U, vertexShader:'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 d;uniform vec3 top,hor,sun,sunC;uniform float night;${HASH} void main(){vec3 q=normalize(d);float h=max(q.y,0.);vec3 c=mix(hor,top,pow(smoothstep(0.,.55,h),.7));float s=max(dot(q,normalize(sun)),0.);c+=sunC*(pow(s,900.)*1.2+pow(s,12.)*.22)*(1.-night*.8);
    vec2 g=floor(q.xz/(q.y+.25)*150.);float st=step(.9965,h2(g))*smoothstep(.55,1.,night)*smoothstep(.05,.3,h);c+=st*.7;gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`})); scene.add(sky);
  const water = new T.Mesh(new T.CircleGeometry(620, 64).rotateX(-Math.PI / 2), new T.ShaderMaterial({uniforms:U, vertexShader:'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`varying vec3 w;uniform float time,night;uniform vec3 top,hor,sun,sunC;uniform sampler2D cloud;void main(){vec3 v=normalize(cameraPosition-w);float far=length(cameraPosition-w);float k=1./(1.+far*.012);
    vec2 s2=texture2D(cloud,w.xz*.052+vec2(time*.006,time*.004)).gb+texture2D(cloud,w.xz*.021-vec2(time*.003,0.)).gb-1.;vec3 n=normalize(vec3(s2.x*.55*k,1.,s2.y*.55*k));
    float f=.06+.8*pow(1.-max(dot(v,n),0.),4.);vec3 deep=mix(vec3(.018,.115,.15),vec3(.004,.016,.03),night);vec3 c=mix(deep,mix(hor,top,.35),f);float s=pow(max(dot(reflect(-normalize(sun),n),v),0.),90.);c+=sunC*s*.7*(1.-night);
    c=mix(c,hor,smoothstep(150.,560.,far));gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`})); water.position.y = .03; scene.add(water);
  for (let i = 0; i < 5; i++) { const f = new T.Mesh(new T.PlaneGeometry(330, 300).rotateX(-Math.PI / 2), new T.ShaderMaterial({transparent:true, depthWrite:false, uniforms:{...U, lv:{value:i / 4}}, vertexShader:'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`varying vec3 w;uniform float time,fog,lv,night;uniform vec3 hor;uniform sampler2D cloud;void main(){if(fog<.01)discard;vec2 p=w.xz*.0046-vec2(time*.0036,time*.0007);float n=texture2D(cloud,p+texture2D(cloud,p*1.7+lv*.13).r*.15).r;float edge=smoothstep(60.,-95.,w.x-(fog-.5)*190.);float a=smoothstep(.62-fog*.30+lv*.13,.92-fog*.2,n+edge*.22)*edge;
    a*=smoothstep(165.,105.,abs(w.x))*smoothstep(150.,95.,abs(w.z))*(.68-lv*.2)*(.4+fog*.6);a*=smoothstep(4.,22.,length(cameraPosition-w));vec3 c=mix(mix(vec3(.86),hor,.45),hor*1.5+.03,night);gl_FragColor=vec4(c,a);
    #include <colorspace_fragment>
    }`})); f.position.y = .7 + i * 1.05; f.renderOrder = 5 + i; scene.add(f); }
}

// Lanterns
const NP = PL.length, cur = new Float32Array(NP * 4), goal = new Float32Array(NP * 4), wait = new Float32Array(NP), base = [];
let pts, halo, stems, atlasAt = {}, mode = 'city', picked = -1, yearNow = 1776, moving = true;
async function buildLanterns() {
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 512; const x = cv.getContext('2d');
  await Promise.all(GROUPS.map(async (g, i) => { const im = await image(iconURL(g)); atlasAt[g] = i; x.drawImage(im, i % 5 * 128, (i / 5 | 0) * 128, 128, 128); }));
  const same = {}; PL.forEach(p => { if (p.g) (same[p.g] ||= []).push(p); });
  PL.forEach(p => { if (!p.g) { base.push(null); return; } let X = toX(p.g[1]), Z = toZ(p.g[0]); const s = same[p.g], k = s.indexOf(p); if (s.length > 1) { X += Math.cos(k * 6.283 / s.length) * .2; Z += Math.sin(k * 6.283 / s.length) * .2; } base.push([X, ground(X, Z), Z]); });
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(NP * 3), 3)); geo.setAttribute('s', new T.BufferAttribute(new Float32Array(NP), 1));
  geo.setAttribute('cell', new T.BufferAttribute(new Float32Array(PL.flatMap(p => [atlasAt[p.grp] % 5, atlasAt[p.grp] / 5 | 0])), 2)); geo.setAttribute('tint', new T.BufferAttribute(new Float32Array(PL.flatMap(p => { const c = new T.Color(COLOR[p.grp]); c.offsetHSL(0, .1, .16); return [c.r, c.g, c.b]; })), 3));
  const vs = big => `attribute float s;attribute vec2 cell;attribute vec3 tint;varying vec2 c;varying vec3 t;varying float a;uniform float dpr,zoom;void main(){c=cell;t=tint;a=s;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_Position.z-=.0004*gl_Position.w;gl_PointSize=clamp(1050./-m.z,9.,46.)*dpr*s*zoom*${big};if(s<.02)gl_Position=vec4(2.,2.,2.,1.);}`;
  const map = tex(cv, false); map.flipY = false; map.minFilter = T.LinearFilter; map.generateMipmaps = false; const u = {...U, map:{value:map}};
  pts = new T.Points(geo, new T.ShaderMaterial({uniforms:u, transparent:true, vertexShader:vs('1.'), fragmentShader:'uniform sampler2D map;varying vec2 c;void main(){vec4 q=texture2D(map,(c+mix(vec2(.02),vec2(.98),gl_PointCoord))/vec2(5.,4.));if(q.a<.4)discard;gl_FragColor=vec4(q.rgb/max(q.a,.01),q.a);}'}));
  halo = new T.Points(geo, new T.ShaderMaterial({uniforms:u, transparent:true, depthWrite:false, blending:T.AdditiveBlending, vertexShader:vs('4.2'), fragmentShader:'uniform float night;varying vec3 t;varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;float g=pow(max(1.-d,0.),2.4);gl_FragColor=vec4(mix(t,vec3(1.,.8,.55),.35)*g*(night*.85+.04),1.);}'}));
  pts.frustumCulled = halo.frustumCulled = false; pts.renderOrder = 20; halo.renderOrder = 19;
  const rod = new T.CylinderGeometry(.022, .035, 1, 5); rod.translate(0, .5, 0); stems = new T.InstancedMesh(rod, new T.MeshStandardMaterial({color:0x3b4a52, roughness:.8}), NP); stems.frustumCulled = false; scene.add(stems, halo, pts);
  for (let i = 0; i < NP; i++) { const b = base[i]; if (b) cur.set([b[0], b[1], b[2], 0], i * 4); wait[i] = calm ? 0 : .6 + Math.random() * 1.8; }
  retarget(false);
}
const LIFT = 1.15;
let towers = [];
function layoutTowers() {
  const gs = GROUPS.filter(g => on.has(g)), tall = innerWidth / innerHeight < 1, cols = tall ? Math.min(4, gs.length) : Math.min(9, gs.length), rows = Math.ceil(gs.length / cols) || 1, dx = tall ? 17 : 21, dz = 30;
  towers = gs.map((g, i) => { const r = i / cols | 0, inRow = r === rows - 1 ? gs.length - r * cols : cols; return {g, x:(i % cols - (inRow - 1) / 2) * dx, z:(r - (rows - 1) / 2) * dz, y:9}; });
  return {cols, rows, dx, dz};
}
function retarget(spread = true) {
  const seen = {}; if (mode === 'faith') layoutTowers(); const tw = Object.fromEntries(towers.map(t => [t.g, t]));
  PL.forEach((p, i) => { const b = base[i], k = i * 4; let show = on.has(p.grp);
    if (mode === 'faith') { const t = tw[p.grp]; if (t) { const n = seen[p.grp] = (seen[p.grp] ?? -1) + 1, a = n * 2.399, r = 1.9; goal.set([t.x + Math.cos(a) * r, t.y + 2 + n * .3, t.z + Math.sin(a) * r, 1], k); if (!b && cur[k + 3] === 0) cur.set([t.x, 0, t.z, 0], k); } else goal[k + 3] = 0; }
    else { if (mode === 'history') show = show && p.year && p.year <= yearNow; if (b) goal.set([b[0], b[1] + LIFT, b[2], show ? 1 : 0], k); else goal[k + 3] = 0; }
    if (spread) wait[i] = calm || mode === 'history' ? 0 : Math.random() * .7; });
  if (picked >= 0 && goal[picked * 4 + 3] < .1) closeCard(); moving = true;
}
const o3 = new T.Object3D();
function step(dt) {
  if (!moving) return; let busy = false; const e = calm ? 1 : 1 - Math.exp(-dt * 3.6), P = pts.geometry.attributes.position, Z = pts.geometry.attributes.s;
  for (let i = 0; i < NP; i++) { const k = i * 4; if (wait[i] > 0) { wait[i] -= dt; busy = true; } else for (let j = 0; j < 4; j++) { const d = goal[k + j] - cur[k + j]; if (Math.abs(d) > .002) { cur[k + j] += d * e; busy = true; } else cur[k + j] = goal[k + j]; }
    P.setXYZ(i, cur[k], cur[k + 1], cur[k + 2]); Z.setX(i, cur[k + 3] * (i === picked ? 1.45 : 1));
    const b = base[i], up = b && Math.hypot(cur[k] - b[0], cur[k + 2] - b[2]) < .4; o3.position.set(cur[k], b ? b[1] : 0, cur[k + 2]); o3.scale.set(1, up && cur[k + 3] > .05 ? Math.max(.001, cur[k + 1] - b[1]) : .0001, 1); o3.updateMatrix(); stems.setMatrixAt(i, o3.matrix); }
  P.needsUpdate = Z.needsUpdate = true; stems.instanceMatrix.needsUpdate = true; moving = busy;
}

// Sky through the day: hour, zenith, horizon, sunlight, strength, ambient, night
const DAY = [[0, '#050b16', '#142235', '#9db4d8', .35, .30, 1], [5, '#0a1526', '#2b3a4c', '#9db4d8', .35, .32, 1], [6.6, '#4a6d8c', '#eab58d', '#ffc08a', 1.6, .75, .35], [8.5, '#3f7fae', '#cfe0e4', '#fff0d8', 2.9, 1.15, 0], [15.5, '#3879ab', '#cbdfe6', '#fff4e2', 3.1, 1.2, 0],
  [18, '#456b8f', '#f0c9a0', '#ffbe80', 2.5, .95, .12], [19.2, '#2b3f63', '#e08e66', '#ff9458', 1.35, .68, .5], [20.4, '#0e1a30', '#3c4560', '#9db4d8', .45, .4, .95], [24, '#050b16', '#142235', '#9db4d8', .35, .30, 1]];
const ca = new T.Color(), cb = new T.Color(), mixc = (a, b, f, out) => out.copy(ca.set(a)).lerp(cb.set(b), f);
function setHour(h) {
  let i = 0; while (i < DAY.length - 2 && h > DAY[i + 1][0]) i++; const a = DAY[i], b = DAY[i + 1], f = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0]))), n = k => a[k] + (b[k] - a[k]) * f;
  mixc(a[1], b[1], f, U.top.value); mixc(a[2], b[2], f, U.hor.value); mixc(a[3], b[3], f, U.sunC.value); U.night.value = n(6);
  const dayT = (h - 6.2) / 13.4, up = dayT > 0 && dayT < 1, t = up ? dayT : .35, an = Math.PI * t; U.sun.value.set(Math.cos(an) * 180, Math.max(12, Math.sin(an) * 150), 70 * Math.sin(an) + 30);
  sun.position.copy(U.sun.value); sun.color.copy(U.sunC.value); sun.intensity = n(4); hemi.intensity = n(5) * 1.25; hemi.color.copy(U.top.value).lerp(cb.set('#ffffff'), .55); landMat.emissiveIntensity = U.night.value * .85; glassMat.emissiveIntensity = U.night.value * .2;
  scene.fog = new T.Fog(U.hor.value.clone(), 170, 620); renderer.shadowMap.needsUpdate = true;
  const m = Math.round(h * 60) % 1440, hh = m / 60 | 0; $('hour').setAttribute('aria-valuetext', `${hh % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`);
}

// Camera
let fly = null;
function flyTo(pos, look, secs = 1.8) { if (calm) { cam.position.copy(pos); ctl.target.copy(look); fly = null; return; } fly = {a:cam.position.clone(), b:pos, c:ctl.target.clone(), d:look, t:0, s:secs}; }
const wide = () => innerWidth / innerHeight < 1 ? 1.75 : 1;
const HOME = () => [new T.Vector3(-52, 62, 128).multiplyScalar(wide()), new T.Vector3(innerWidth > 1000 ? -6 : 0, 0, 2)];
function goHome(s) { const [p, l] = HOME(); flyTo(p, l, s); }
function goTowers() { const {cols, rows, dx, dz} = layoutTowers(), w = cols * dx, d = Math.max(w / 2 / Math.tan(cam.fov * Math.PI / 360) / cam.aspect * 1.18, 85) + rows * dz / 3; flyTo(new T.Vector3(0, 24 + d * (rows > 2 ? .75 : .42), d), new T.Vector3(innerWidth > 1000 ? -20 : 0, 12, 0), 2); }
renderer.domElement.addEventListener('pointerdown', () => { fly = null; }); renderer.domElement.addEventListener('wheel', () => { fly = null; }, {passive:true});

// Picking
const pv = new T.Vector3();
function nearest(x, y, r) { let best = -1, bd = r; for (let i = 0; i < NP; i++) { if (cur[i * 4 + 3] < .5) continue; pv.set(cur[i * 4], cur[i * 4 + 1], cur[i * 4 + 2]).project(cam); if (pv.z > 1) continue; const d = Math.hypot((pv.x * .5 + .5) * innerWidth - x, (.5 - pv.y * .5) * innerHeight - y) + pv.z * 2; if (d < bd) { bd = d; best = i; } } return best; }
let down = null;
const cvs = renderer.domElement;
cvs.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; $('tip').hidden = true; });
cvs.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) { const i = nearest(e.clientX, e.clientY, e.pointerType === 'touch' ? 30 : 20); i >= 0 ? open(i) : closeCard(); } down = null; });
cvs.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') return; const i = nearest(e.clientX, e.clientY, 18), t = $('tip'); cvs.classList.toggle('hit', i >= 0); t.hidden = i < 0; if (i >= 0) { t.textContent = PL[i].n; t.style.transform = `translate(${Math.min(e.clientX + 14, innerWidth - 290)}px,${e.clientY + 16}px)`; } });
cvs.addEventListener('pointerleave', () => $('tip').hidden = true);

// Bells: each faith has its own note
let ac = null, bells = false;
function bell(g) { if (!bells) return; ac ||= new AudioContext(); const f = 262 * 2 ** ([0, 2, 4, 7, 9][GROUPS.indexOf(g) % 5] / 12 + (GROUPS.indexOf(g) / 5 | 0) * .5), t = ac.currentTime;
  [[1, .16, 3], [2.01, .07, 2], [2.76, .05, 1.3], [5.4, .02, .6]].forEach(([m, v, l]) => { const o = ac.createOscillator(), n = ac.createGain(); o.frequency.value = f * m; n.gain.setValueAtTime(v, t); n.gain.exponentialRampToValueAtTime(.0001, t + l); o.connect(n).connect(ac.destination); o.start(t); o.stop(t + l); }); }
$('sound').onclick = () => { bells = !bells; $('sound').setAttribute('aria-pressed', bells); $('sound').textContent = bells ? 'Bells on' : 'Bells off'; bell(GROUPS[0]); };

// Place card
const link = (h, t) => `<a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a>`;
const short = u => { let s = u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); try { s = decodeURIComponent(s); } catch {} return s.length > 40 ? s.slice(0, 38) + '…' : s; };
function open(i, travel = true, focus = true) {
  const p = PL[i]; picked = i; moving = true; bell(p.grp); const el = $('card');
  const rows = [['Address', esc(p.a)], ['Phone', (p.p || []).map(x => `<a href="tel:+1${x.replace(/\D/g, '')}">${esc(x)}</a>`).join('<br>')], ['Website', (p.w || []).map(u => link(u, short(u))).join('<br>')], ['Email', (p.e || []).map(x => `<a href="mailto:${esc(x)}">${esc(x)}</a>`).join('<br>')], ['Established', esc(p.y || '')], ['Neighborhood', esc(p.h || '')], ['District', esc(p.d || '')]];
  el.innerHTML = (p.f ? `<img src="${esc(p.f)}" alt="Photo of ${esc(p.n)}">` : '') + `<div class="in"><h2 tabindex="-1">${esc(p.n)}</h2><p>${esc(p.k)}</p><dl>${rows.filter(r => r[1]).map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl><div class="row">${p.g ? '<button class="go">Go to nearest place</button>' : ''}<button class="shut">Close</button></div><p style="margin:12px 0 0"><a href="../?report=${encodeURIComponent(p.n)}">Report a correction</a></p></div>`;
  const im = el.querySelector('img'); if (im) im.onerror = () => im.remove(); el.hidden = false; el.scrollTop = 0; el.querySelector('.shut').onclick = closeCard; if (p.g) el.querySelector('.go').onclick = () => { trail.add(i); const n = nextTo(i); if (n >= 0) open(n); };
  if (travel) { const k = i * 4, at = new T.Vector3(goal[k], goal[k + 1], goal[k + 2]); if (mode === 'faith' || !p.g) { if (goal[k + 3]) flyTo(at.clone().add(new T.Vector3(0, 6, 34)), at); }
    else { const dir = cam.position.clone().sub(ctl.target).setY(0).normalize(); flyTo(at.clone().addScaledVector(dir, 15).add(new T.Vector3(0, 9, 0)), at.clone().add(phone ? new T.Vector3(0, -3.4, 0) : new T.Vector3())); } }
  if (focus && !cvs.matches(':focus')) el.querySelector('h2').focus({preventScroll:true});
}
const trail = new Set();
function nextTo(i) { const b = base[i]; const go = () => { let best = -1, bd = 1e9; PL.forEach((p, j) => { if (j === i || !base[j] || trail.has(j) || goal[j * 4 + 3] < .5) return; const d = Math.hypot(base[j][0] - b[0], base[j][2] - b[2]); if (d < bd) { bd = d; best = j; } }); return best; }; let n = go(); if (n < 0) { trail.clear(); n = go(); } return n; }
function closeCard() { $('card').hidden = true; picked = -1; moving = true; }
addEventListener('keydown', e => { if (e.key === 'Escape') { closeCard(); $('hits').hidden = true; } });

// Search and faith list
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f’'.]/g, '').toLowerCase();
let typing;
$('q').oninput = () => { clearTimeout(typing); const w = fold($('q').value).split(/\s+/).filter(Boolean), r = w.length ? PL.filter(p => w.every(x => fold(p.n + ' ' + p.a + ' ' + p.c).includes(x))).slice(0, 7) : []; $('hits').hidden = !w.length; $('hits').innerHTML = r.map(p => `<li><button data-i="${p.i}">${esc(p.n)}</button></li>`).join('') || '<li>No places match.</li>'; if (r.length === 1 && w.join('').length > 2) typing = setTimeout(() => pick(r[0], false), 600); };
const pick = (p, focus = true) => { clearTimeout(typing); $('hits').hidden = true; on.add(p.grp); if (mode !== 'city') setMode('city', false); retarget(); keys(); open(p.i, true, focus); };
$('hits').onclick = e => { const b = e.target.closest('button'); if (b) { $('q').value = ''; pick(PL[b.dataset.i]); } };
$('q').onkeydown = e => { const b = $('hits').querySelector('button'); if (e.key === 'Enter' && $('q').value.trim() && b) pick(PL[b.dataset.i]); };
$('any').onclick = () => { const v = PL.filter((p, i) => goal[i * 4 + 3] > .5 && p.f), p = v[Math.random() * v.length | 0]; if (p) open(p.i); };
function keys() { $('keys').innerHTML = GROUPS.map(g => `<button data-g="${esc(g)}" aria-pressed="${on.has(g)}"><img src="${iconURL(g)}" alt="">${esc(g)}<span>${count[g]}</span></button>`).join(''); }
const refaith = () => { keys(); retarget(); if (mode === 'faith') drawLabels(); };
$('keys').onclick = e => { const b = e.target.closest('button'); if (!b) return; const g = b.dataset.g; on.has(g) ? on.delete(g) : on.add(g); refaith(); $('keys').querySelector(`[data-g="${CSS.escape(g)}"]`).focus(); };
$('showall').onclick = () => { GROUPS.forEach(g => on.add(g)); refaith(); }; $('hideall').onclick = () => { on.clear(); refaith(); };
$('faiths').onclick = () => { const h = $('legend').hidden; $('legend').hidden = !h; $('faiths').setAttribute('aria-expanded', h); };

// Views
let lab = [];
const MARKS = [['Golden Gate Bridge', -122.4785, 37.8199, 5.6], ['Twin Peaks', -122.4477, 37.7529, 7], ['Downtown', -122.400, 37.7915, 7.6], ['Ocean Beach', -122.5105, 37.7560, 1], ['Mission', -122.4185, 37.7600, 2.2], ['Bayview', -122.3900, 37.7330, 2.2], ['Treasure Island', -122.3705, 37.8235, 1.6]];
function drawLabels() { const L = $('labels'); L.textContent = ''; lab = (mode === 'faith' ? towers.map(t => ({v:new T.Vector3(t.x, t.y + 1, t.z), h:`<b>${count[t.g]}</b>${esc(t.g)}`, c:'tower'})) : MARKS.map(m => ({v:new T.Vector3(toX(m[1]), m[3], toZ(m[2])), h:esc(m[0]), c:''}))).map(l => { const d = document.createElement('div'); d.className = l.c; d.innerHTML = l.h; L.append(d); return {v:l.v, d}; }); }
function placeLabels() { const used = []; for (const l of lab) { pv.copy(l.v).project(cam); l.w ||= [l.d.offsetWidth / 2 + 3, l.d.offsetHeight / 2 + 2]; const X = (pv.x * .5 + .5) * innerWidth, Y = (.5 - pv.y * .5) * innerHeight, clash = used.some(u => Math.abs(u[0] - X) < u[2] + l.w[0] && Math.abs(u[1] - Y) < u[3] + l.w[1]); const ok = pv.z < 1 && Math.abs(pv.x) < 1.1 && Math.abs(pv.y) < 1.1 && !clash; if (ok) used.push([X, Y, ...l.w]); l.d.style.visibility = ok ? 'visible' : 'hidden'; if (ok) l.d.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) translate(-50%,${l.d.className ? '4px' : '-50%'})`; } }
function setMode(m, move = true) { mode = m; playing = false; $('play').textContent = 'Play'; closeCard(); document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m)); $('years').hidden = m !== 'history'; $('sky').hidden = m === 'history'; trail.clear();
  if (m === 'history') setYear(yearNow = 1776); retarget(); drawLabels(); if (move) m === 'faith' ? goTowers() : goHome(1.8); if (m === 'history' && !calm) { playing = true; $('play').textContent = 'Pause'; } }
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));

const dated = PL.filter(p => p.year && p.g).sort((a, b) => a.year - b.year);
let playing = false, yf = 1776;
function setYear(y) { yearNow = y; yf = y; $('yr').value = y; $('year').textContent = y; const d = dated.filter(p => p.year <= y && on.has(p.grp)), l = d.filter(p => p.year === d.at(-1)?.year); $('born').textContent = d.length ? `${d.length} of the ${dated.length} with a known year. Latest: ${l.at(-1).n}` : 'None yet'; retarget(false); }
$('yr').oninput = () => { playing = false; $('play').textContent = 'Play'; setYear(+$('yr').value); };
$('play').onclick = () => { playing = !playing; if (playing && yearNow >= 2026) setYear(1776); $('play').textContent = playing ? 'Pause' : 'Play'; };
$('hour').oninput = () => setHour(+$('hour').value); $('fog').oninput = () => U.fog.value = +$('fog').value;

function size() { renderer.setSize(innerWidth, innerHeight, false); cvs.style.width = '100%'; cvs.style.height = '100%'; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize', () => { size(); if (mode === 'faith') { retarget(); drawLabels(); goTowers(); } });
// Lower the resolution on slow graphics, so the city keeps moving smoothly
let slow = 0, ratio = renderer.getPixelRatio();
function tune(ms) {
  if (ms > 200) return; slow = ms > 36 ? slow + 1 : Math.max(0, slow - 1);
  if (slow > 24 && ratio > .7) { ratio = Math.max(.7, ratio * .8); renderer.setPixelRatio(ratio); U.dpr.value = ratio; size(); slow = 0; }
}
let last = performance.now();
function frame(now) {
  const raw = now - last, dt = Math.min(.4, raw / 1000); last = now; tune(raw); if (!calm) U.time.value += dt;
  if (fly) { fly.t = Math.min(1, fly.t + dt / fly.s); const k = fly.t < .5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2; cam.position.lerpVectors(fly.a, fly.b, k); ctl.target.lerpVectors(fly.c, fly.d, k); if (fly.t === 1) fly = null; }
  if (playing) { yf += dt * (yf < 1845 ? 34 : 8.5); if (yf >= 2026) { yf = 2026; playing = false; $('play').textContent = 'Play'; } if ((yf | 0) !== yearNow) { const k = yf; setYear(yf | 0); yf = k; } }
  ctl.target.set(T.MathUtils.clamp(ctl.target.x, -85, 85), T.MathUtils.clamp(ctl.target.y, -4, 40), T.MathUtils.clamp(ctl.target.z, -85, 85)); ctl.update();
  const g = ground(cam.position.x, cam.position.z) + .8; if (cam.position.y < g) cam.position.y = g;
  step(dt); placeLabels(); renderer.render(scene, cam);
}
try {
  size();
  const [h, land, glow, B] = await Promise.all([image('height.png'), image('land.webp'), image('glow.webp'), fetch('buildings.json').then(r => { if (!r.ok) throw new Error('buildings'); return r.json(); })]);
  buildCity(h, land, glow, B); await buildLanterns(); keys(); setHour(+$('hour').value); drawLabels();
  // Arrive over the ocean, past the Golden Gate
  if (calm) goHome(); else { cam.position.set(-120, 9, -30); ctl.target.set(-20, 6, -25); goHome(4.5); }
  renderer.setAnimationLoop(frame); $('load').classList.add('done'); window.sf = {ready:performance.now(), cam, ctl, open, setMode, setYear, setHour, U, PL, cur, state:() => ({mode, picked, yearNow, moving, fly:!!fly}), on, renderer};
} catch (e) { console.error(e); $('load').innerHTML = '<p>The 3D city didn’t load. Reload the page, or <a href="../">open the 2D map</a>.</p>'; }
