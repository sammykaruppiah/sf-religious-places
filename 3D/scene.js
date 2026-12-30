// The city: renderer, light, fog, ground, water, buildings, bridges, trees and traffic.
// Everything is written in three's node materials, so one set of shaders runs on WebGPU and on WebGL2.
import * as T from './engine/vendor.js';
const {Fn, uniform, texture, attribute, float, vec2, vec3, vec4, mix, smoothstep, step, clamp, max, min, pow, exp, dot, normalize, length, fract, floor, abs, sin, cos, reflect, hash, select,
  positionLocal, positionWorld, normalLocal, normalWorld, cameraPosition, transformNormalToView, uv, screenUV, screenCoordinate, interleavedGradientNoise, Discard, Loop, pass, convertToTexture,
  getViewPosition, uniformArray, fwidth, cameraViewMatrix, cameraProjectionMatrix, positionGeometry, triplanarTexture} = T.TSL;

// One unit is 100 metres. Heights are raised by a quarter so the hills read from the air.
const W = -122.535, E = -122.345, S = 37.695, N = 37.845, KX = 879.9577, KZ = 1109.9;
export const V = 1.25, SX = (E - W) * KX, SZ = (N - S) * KZ;
export const toX = lng => (lng - (W + E) / 2) * KX, toZ = lat => ((S + N) / 2 - lat) * KZ;
const M = V / 100; // metres of height to units

export const TIERS = {
  low:    {ratio:1,    shadow:1024, samples:0, fog:5,  bloom:false, ground:'ground2k.webp', grid:256, density:.35, trees:2200, cars:220,  env:32, vramMB:180},
  medium: {ratio:1.25, shadow:2048, samples:4, fog:9,  bloom:true,  ground:'ground2k.webp', grid:384, density:.75, trees:6370, cars:600,  env:64, vramMB:360},
  ultra:  {ratio:1.75, shadow:4096, samples:4, fog:18, bloom:true,  ground:'ground4k.webp', grid:512, density:1,   trees:6370, cars:1200, env:128, vramMB:720}};

const srgb = h => new T.Color(h);
const c3 = h => { const c = srgb(h); return vec3(c.r, c.g, c.b); };
export const U = {time:uniform(0), night:uniform(0), late:uniform(0), dusk:uniform(0), top:uniform(srgb('#3879ab')), hor:uniform(srgb('#cbdfe6')), sun:uniform(new T.Vector3(0, 1, 0)), sunC:uniform(srgb('#fff4e2')), sunI:uniform(1),
  fog:uniform(.35), year:uniform(2026), zoom:uniform(290), view:uniform(new T.Vector2(1, 1)), tan:uniform(.344)};
const WARM = [vec3(1, .49, .16), vec3(1, .57, .235)]; // 2400 K and 2700 K lamps in linear light, as a camera balanced for the evening sees them

const image = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Missing ' + src)); i.src = src; });
const need = async src => { const r = await fetch(src); if (!r.ok) throw new Error('Missing ' + src); return r; };

// One small tiling cloud texture drives fog, water and surface grain: R is cloud, G and B are its slope.
function clouds(n = 256) {
  const f = new Float32Array(n * n), rnd = (x, y, o) => { const s = Math.sin(x * 127.1 + y * 311.7 + o * 74.7) * 43758.5453; return s - Math.floor(s); };
  for (let o = 0, per = 6, amp = .5; o < 5; o++, per *= 2, amp *= .5) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n * per, v = y / n * per, a = u | 0, b = v | 0, p = u - a, q = v - b, s = p * p * (3 - 2 * p), r = q * q * (3 - 2 * q), A = (a + 1) % per, B = (b + 1) % per;
    f[y * n + x] += amp * ((rnd(a, b, o) * (1 - s) + rnd(A, b, o) * s) * (1 - r) + (rnd(a, B, o) * (1 - s) + rnd(A, B, o) * s) * r); }
  const d = new Uint8Array(n * n * 4), at = (x, y) => f[(y + n) % n * n + (x + n) % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([at(x, y) * 255, 128 + (at(x - 1, y) - at(x + 1, y)) * 900, 128 + (at(x, y - 1) - at(x, y + 1)) * 900, 255], (y * n + x) * 4);
  const t = new T.DataTexture(d, n, n); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const cloud = clouds(), noise = p => texture(cloud, p);

// The same sky is used for the dome, for reflections and for distant haze, so the horizon has no seam
const skyColor = Fn(([d]) => {
  const q = normalize(d), h = max(q.y, 0), s = max(dot(q, normalize(U.sun)), 0);
  const c = mix(U.hor, U.top, pow(smoothstep(0, .42, h), .6));
  return c.add(U.sunC.mul(pow(s, 12).mul(.2).add(pow(s, 3).mul(.08).mul(h.oneMinus()))).mul(U.night.mul(.85).oneMinus()));
});

// A thing exists from its founding year until its demolition year. It fades and grows in over a few years, never popping.
export const era = (built, gone = float(9999)) => smoothstep(built.sub(1), built.add(4), U.year).mul(smoothstep(gone, gone.add(4), U.year).oneMinus());
export const dissolve = f => Discard(interleavedGradientNoise(screenCoordinate.xy).greaterThan(f.mul(1.02).sub(.01)));

// ---------- Ground ----------
let H, G = 768;
const raw = (x, z, n, a) => { const u = (x / SX + .5) * (n - 1), v = (z / SZ + .5) * (n - 1); if (u < 0 || v < 0 || u >= n - 1 || v >= n - 1) return 0;
  const i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * n + i; return f + g < 1 ? a[k] + (a[k + 1] - a[k]) * f + (a[k + n] - a[k]) * g : a[k + n + 1] + (a[k + n] - a[k + n + 1]) * (1 - f) + (a[k + 1] - a[k + n + 1]) * (1 - g); };
export const ground = (x, z) => Math.max(0, raw(x, z, G, H));

export async function createCity(canvas, tierName, phone) {
  const force = new URLSearchParams(location.search).has('webgl');
  const renderer = new T.WebGPURenderer({canvas, antialias:false, forceWebGL:force, powerPreference:'high-performance'});
  await renderer.init();
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = .9; renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.info.autoReset = false;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(38, 1, .15, 900);
  let tier = TIERS[tierName], disposed = [];
  const free = o => { if (!o) return; o.geometry?.dispose(); for (const m of [].concat(o.material || [])) m.dispose?.(); o.removeFromParent?.(); };

  const [hImg, gImg, cityBuf, treeBuf, roadBuf] = await Promise.all([image('height.png'), image(tier.ground),
    need('city.bin.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), need('trees.bin').then(r => r.arrayBuffer()), need('roads.bin').then(r => r.arrayBuffer())]);

  { const c = document.createElement('canvas'); G = c.width = c.height = hImg.width; const x = c.getContext('2d', {willReadFrequently:true}); x.drawImage(hImg, 0, 0);
    const d = x.getImageData(0, 0, G, G).data; H = new Float32Array(G * G); for (let i = 0; i < G * G; i++) H[i] = ((d[i * 4] * 256 + d[i * 4 + 1]) / 100 - 20) * M; c.width = 0; }

  // Fine normals come from the full height grid, whatever the mesh detail
  const nd = new Uint8Array(G * G * 4), cell = SX / (G - 1);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const g = (i, j) => Math.max(0, H[Math.min(G - 1, Math.max(0, j)) * G + Math.min(G - 1, Math.max(0, i))]);
    const a = (g(x - 1, y) - g(x + 1, y)) / (2 * cell), b = (g(x, y - 1) - g(x, y + 1)) / (2 * cell), l = Math.hypot(a, 1, b); nd.set([a / l * 127 + 128, 127 / l + 128, b / l * 127 + 128, 255], (y * G + x) * 4); }
  const normalMap = new T.DataTexture(nd, G, G); normalMap.magFilter = normalMap.minFilter = T.LinearFilter; normalMap.needsUpdate = true;

  const maskTex = img => { const t = new T.Texture(img); t.colorSpace = T.NoColorSpace; t.flipY = false; t.anisotropy = 8; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  let mask = maskTex(gImg); const maskNode = texture(mask);

  const landMat = new T.MeshStandardNodeMaterial({roughness:1});
  { const g = vec2(positionWorld.x.div(SX).add(.5), positionWorld.z.div(SZ).add(.5)), m = maskNode.sample(g), n = texture(normalMap, g).xyz.mul(2).sub(1).normalize();
    // Triplanar grain, so steep faces are not smeared
    const w = pow(abs(n), vec3(4)), wn = w.div(w.x.add(w.y).add(w.z)), P = positionWorld;
    const tri = s => noise(P.zy.mul(s)).mul(wn.x).add(noise(P.xz.mul(s)).mul(wn.y)).add(noise(P.xy.mul(s)).mul(wn.z));
    const fine = tri(.83).mul(.6).add(tri(2.17).mul(.4)), coarse = tri(.11), slope = n.y.oneMinus(), town = smoothstep(1846, 1915, U.year);
    const near = smoothstep(60, 8, length(cameraPosition.sub(P)));
    const scrub = mix(c3('#5d6b3c'), c3('#8c8557'), smoothstep(.35, .62, coarse.r)), wood = mix(c3('#3a5230'), c3('#64793f'), smoothstep(.3, .65, fine.r.mul(.4).add(coarse.r.mul(.6))));
    const veg = mix(scrub, wood, m.g), sand = c3('#cdbd97'), rock = mix(c3('#6b5e4e'), c3('#8d7d67'), fine.r);
    const paved = mix(mix(c3('#6d6b65'), c3('#7f7c74'), fine.r), c3('#6f7a58'), smoothstep(.5, .62, coarse.g.add(fine.r.sub(.5).mul(.3))).mul(.45)), tar = mix(c3('#3b3d40'), c3('#54565a'), fine.r);
    const coast = smoothstep(.12, .03, P.y).mul(smoothstep(-66, -73, P.x));
    let col = mix(paved, veg, smoothstep(.15, .5, m.g)); const road = m.r.mul(town);
    col = mix(mix(sand, scrub, smoothstep(.3, .6, coarse.r.add(P.y.mul(.2)))), col, town);
    col = mix(col, sand, coast); col = mix(col, tar, smoothstep(.12, .42, road)); col = mix(col, rock, smoothstep(.16, .34, slope).mul(road.oneMinus()));
    landMat.colorNode = col.mul(mix(1, fine.r.mul(.4).add(.8), near));
    landMat.roughnessNode = mix(float(.97), .78, smoothstep(.3, .8, road));
    landMat.aoNode = mix(1, .42, m.b.mul(town)); // shade gathered between buildings and at the curb
    landMat.normalNode = transformNormalToView(normalize(n.add(vec3(fine.g.sub(.5), 0, fine.b.sub(.5)).mul(near.mul(.8)))));
    // Pools of light along the streets
    const cellP = P.xz.mul(2.6), id = floor(cellP), lamp = smoothstep(.34, 0, length(fract(cellP).sub(.5).sub(vec2(hash(id.x.add(id.y.mul(57))), hash(id.y.add(id.x.mul(131)))).sub(.5).mul(.5))));
    const nearLamp = smoothstep(70, 22, length(cameraPosition.sub(P)));
    landMat.emissiveNode = WARM[1].mul(road).mul(mix(.22, lamp.mul(lamp).mul(1.1).add(.05), nearLamp)).mul(U.night).mul(smoothstep(1880, 1915, U.year)).mul(U.late.mul(.4).oneMinus()); }
  let land;
  function buildLand() {
    const old = land?.geometry, n = tier.grid, geo = new T.PlaneGeometry(SX, SZ, n - 1, n - 1); geo.rotateX(-Math.PI / 2); const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = (p.getX(i) / SX + .5) * (G - 1), v = (p.getZ(i) / SZ + .5) * (G - 1); p.setY(i, H[Math.round(v) * G + Math.round(u)]); }
    geo.deleteAttribute('normal'); geo.deleteAttribute('uv'); geo.computeVertexNormals();
    if (land) { land.geometry = geo; old.dispose(); } else { land = new T.Mesh(geo, landMat); land.receiveShadow = land.castShadow = true; scene.add(land); } }
  buildLand();

  // ---------- Buildings: every footprint the city records, with the year it was built ----------
  const TILES = 64, head = new Uint32Array(cityBuf, 0, TILES), total = head.reduce((a, b) => a + b, 0), q = new Uint16Array(cityBuf, TILES * 4, total * 6), by = new Uint8Array(cityBuf, TILES * 4 + total * 12, total), bk = new Uint8Array(cityBuf, TILES * 4 + total * 13, total);
  const PALETTE = ['#f3ecdc', '#e6decb', '#ecd9a6', '#c2d0d8', '#e3b99d', '#b7c7ac', '#d8cdbf', '#c08a6c', '#f7f2e6', '#9fb1bf', '#e6c6ba', '#d3b67f'].map(srgb);
  const cityMat = new T.MeshStandardNodeMaterial();
  { const A = attribute('iA', 'vec4'), B = attribute('iB', 'vec4'), C = attribute('iC', 'vec4'), F = attribute('iF', 'float');
    const live = era(C.x, C.w).mul(step(-.5, F)), rise = live.mul(.35).add(.65).mul(step(.001, live));
    const lx = positionGeometry.x.mul(B.x), lz = positionGeometry.z.mul(B.y), ly = positionGeometry.y;
    cityMat.positionNode = vec3(A.x.add(lx.mul(B.z)).sub(lz.mul(B.w)), A.z.sub(.05).add(ly.mul(A.w.mul(rise).add(.05))), A.y.add(lx.mul(B.w)).add(lz.mul(B.z)));
    const nl = attribute('normal', 'vec3'), nw = vec3(nl.x.mul(B.z).sub(nl.z.mul(B.w)), nl.y, nl.x.mul(B.w).add(nl.z.mul(B.z)));
    cityMat.normalNode = transformNormalToView(nw.toVarying());
    const kind = C.y.toVarying(), seed = C.z.toVarying(), flag = F.toVarying(), alive = live.toVarying(), roof = step(.5, nl.y).toVarying();
    const u = select(abs(nl.x).greaterThan(.5), lz, lx).mul(100).toVarying(), v = ly.mul(A.w).div(M).toVarying(), tall = A.w.div(M).toVarying();
    const is = k => step(k - .5, kind).mul(step(kind, k + .5)), brick = is(1), concrete = is(2), glass = is(3);
    const bay = mix(vec2(2.7, 3.3), vec2(1.7, 3.9), glass), at = vec2(u, v.sub(.4)).div(bay), id = floor(at), f = fract(at), px = max(fwidth(at.x), fwidth(at.y)), aa = px.mul(.5).add(.02);
    const edge = mix(vec2(.24, .24), vec2(.05, .13), glass), box = (x, e) => smoothstep(e.sub(aa), e.add(aa), x).mul(smoothstep(e.oneMinus().add(aa), e.oneMinus().sub(aa), x));
    const blur = smoothstep(.3, .9, px), full = edge.x.mul(-2).add(1).mul(edge.y.mul(-2).add(1)), win = mix(box(f.x, edge.x).mul(box(f.y, edge.y)), full, blur).mul(roof.oneMinus()).mul(step(v, tall.sub(.6)));
    const r1 = hash(id.x.add(id.y.mul(37)).add(seed.mul(4096)).add(9000)), sacred = step(.5, flag);
    const wall0 = uniformArray(PALETTE).element(floor(seed.mul(11.99)).toInt()), course = fract(v.mul(3.2)), grain = noise(vec2(u, v).mul(.09).add(seed.mul(7))).r;
    let wall = mix(wall0, mix(c3('#7d4a39'), c3('#b88d6e'), fract(seed.mul(5.7))), brick); wall = mix(wall, mix(c3('#8f8d86'), c3('#b9b5aa'), seed), concrete); wall = mix(wall, mix(c3('#5d6a72'), c3('#8b959a'), seed), glass);
    wall = wall.mul(grain.mul(.3).add(.86)).mul(mix(1, smoothstep(0, .12, course).mul(.12).add(.88), brick.mul(blur.oneMinus())));
    const roofC = mix(mix(c3('#77756f'), c3('#d2cdc1'), fract(seed.mul(17.3))), c3('#7a5a4a'), step(.9, fract(seed.mul(91.7)))).mul(noise(vec2(lx, lz).mul(5).toVarying().add(seed)).r.mul(.4).add(.8));
    const pane = mix(c3('#1b242b'), c3('#8ba3b2'), glass);
    cityMat.colorNode = Fn(() => { dissolve(alive); return mix(mix(wall, pane, win), roofC, roof).mul(mix(.62, 1, smoothstep(0, 5, v).max(roof))); })();
    cityMat.roughnessNode = mix(mix(.92, .8, brick), mix(.35, .1, glass), win).max(roof.mul(.95)); cityMat.metalnessNode = glass.mul(win).mul(.85);
    cityMat.aoNode = smoothstep(0, 9, v).mul(.55).add(.45).max(roof);
    // Windows light one by one at dusk and mostly go dark after midnight. Colour runs from 2400 K to 2700 K.
    const share = U.night.mul(mix(.42, .3, glass.max(concrete))).mul(U.late.mul(.8).oneMinus()), farCell = hash(floor(at.x.div(3)).add(floor(at.y.div(3)).mul(29)).add(seed.mul(4096)).add(700)), lit = mix(step(r1, share), share.mul(pow(farCell, 3).mul(2.2).add(.12)), blur).max(sacred.mul(U.night).mul(.85));
    const tone = mix(WARM[0], WARM[1], mix(r1, .5, blur)), up = exp(v.div(-9)).mul(roof.oneMinus()).mul(sacred).mul(U.dusk);
    cityMat.emissiveNode = tone.mul(win).mul(lit).mul(mix(fract(r1.mul(91)).mul(1.1).add(.55), .8, blur)).add(WARM[1].mul(up).mul(1.7)).mul(alive); }
  const box = new T.BoxGeometry(1, 1, 1).toNonIndexed(); box.translate(0, .5, 0); { const p = box.attributes.position.array, n = box.attributes.normal.array, P = [], Q = []; for (let i = 0; i < p.length; i += 9) if (n[i + 1] > -.5) { P.push(...p.slice(i, i + 9)); Q.push(...n.slice(i, i + 9)); } box.setAttribute('position', new T.Float32BufferAttribute(P, 3)); box.setAttribute('normal', new T.Float32BufferAttribute(Q, 3)); box.deleteAttribute('uv'); }
  const tiles = [], near = new Map(), key = (x, z) => (x + 500 | 0) * 1000 + (z + 500 | 0);
  for (let t = 0, o = 0; t < TILES; o += head[t++]) { const n = head[t]; if (!n) continue;
    const a = new Float32Array(n * 4), b = new Float32Array(n * 4), c = new Float32Array(n * 4), f = new Float32Array(n), bb = new T.Box3();
    for (let i = 0; i < n; i++) { const k = o + i, x = (q[k] / 65535 - .5) * SX, z = (q[total + k] / 65535 - .5) * SZ, w = q[total * 2 + k] / 1000, l = q[total * 3 + k] / 1000, an = q[total * 4 + k] / 65535 * Math.PI, h = q[total * 5 + k] / 10 * M, cs = Math.cos(an), sn = Math.sin(an);
      let g0 = 1e9, g1 = 0; for (const [u, v] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) { const g = ground(x + cs * u * w - sn * v * l, z + sn * u * w + cs * v * l); g0 = Math.min(g0, g); g1 = Math.max(g1, g); }
      // On a slope the walls start at the low corner, and the roof still clears the high one
      const hh = Math.max(h, g1 - g0 + .025) + (g1 - g0) * .35; a.set([x, z, g0, hh], i * 4); b.set([w, l, cs, sn], i * 4); c.set([1776 + by[k], bk[k] & 7, (k * .61803398875) % 1, 9999], i * 4);
      bb.expandByPoint(new T.Vector3(x, g0, z)).expandByPoint(new T.Vector3(x, g0 + hh, z)); const kk = key(x, z); (near.get(kk) || near.set(kk, []).get(kk)).push([tiles.length, i]); }
    const geo = new T.InstancedBufferGeometry(); geo.setAttribute('position', box.attributes.position); geo.setAttribute('normal', box.attributes.normal);
    geo.setAttribute('iA', new T.InstancedBufferAttribute(a, 4)); geo.setAttribute('iB', new T.InstancedBufferAttribute(b, 4)); geo.setAttribute('iC', new T.InstancedBufferAttribute(c, 4)); const fa = new T.InstancedBufferAttribute(f, 1); fa.setUsage(T.DynamicDrawUsage); geo.setAttribute('iF', fa);
    geo.boundingSphere = bb.getBoundingSphere(new T.Sphere()); geo.boundingSphere.radius += 1; geo.boundingBox = bb; geo.instanceCount = n;
    const m = new T.Mesh(geo, cityMat); m.castShadow = m.receiveShadow = true; scene.add(m); tiles.push({m, geo, n, a, b, fa, sphere:geo.boundingSphere, use:1}); }
  const around = (x, z, r, fn) => { for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) for (const [t, k] of near.get(key(i, j)) || []) fn(tiles[t], k); };
  // The building a point stands in, or the closest one within 30 m
  function buildingAt(x, z) { let best = null, bd = .3; around(x, z, 1.2, (t, k) => { const dx = x - t.a[k * 4], dz = z - t.a[k * 4 + 1], w = t.b[k * 4], l = t.b[k * 4 + 1], c = t.b[k * 4 + 2], s = t.b[k * 4 + 3];
    const d = Math.hypot(Math.max(0, Math.abs(dx * c + dz * s) - w / 2), Math.max(0, Math.abs(-dx * s + dz * c) - l / 2)); if (d < bd) { bd = d; best = {t, k, top:t.a[k * 4 + 2] + t.a[k * 4 + 3]}; } }); return best; }
  const flag = (b, v) => { if (b && b.t.fa.array[b.k] !== v && b.t.fa.array[b.k] > -1) { b.t.fa.array[b.k] = v; b.t.fa.needsUpdate = true; } };
  // Hide the plain boxes under a detailed landmark, and bring them back when it is unloaded
  const hide = (x, z, r, off) => around(x, z, r, (t, k) => { if (Math.hypot(t.a[k * 4] - x, t.a[k * 4 + 1] - z) < r) { const now = t.fa.array[k], v = off ? -1 : 0; if (off !== (now === -1)) { t.fa.array[k] = v; t.fa.needsUpdate = true; } } });

  // ---------- Bridges and the three towers a box can't describe ----------
  const eraMat = (hex, built, extra = {}) => { const m = new T.MeshStandardNodeMaterial({roughness:.6, ...extra}), a = era(float(built)); m.colorNode = Fn(() => { dissolve(a); return c3(hex); })(); m.emissiveNode = c3(hex).mul(U.dusk).mul(.22).mul(a); return m; };
  const solid = (geos, mat, cast = true) => { const g = T.mergeGeometries(geos.map(x => { const y = x.index ? x.toNonIndexed() : x; y.deleteAttribute('uv'); return y; })); geos.forEach(x => x.dispose()); const m = new T.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
  const v3 = (lng, lat) => new T.Vector3(toX(lng), 0, toZ(lat)), place = (g, p, ang = 0) => g.applyMatrix4(new T.Matrix4().makeRotationY(ang).setPosition(p));
  function bridge(a, b, towers, deck, high, mat) {
    const at = (t, y = 0) => a.clone().lerp(b, t).setY(y), dir = b.clone().sub(a), len = Math.hypot(dir.x, dir.z), ang = Math.atan2(dir.x, dir.z), top = high * M, lo = deck * M, parts = [], side = new T.Vector3(Math.cos(ang), 0, -Math.sin(ang)).multiplyScalar(.135);
    parts.push(place(new T.BoxGeometry(.27, .03, len), at(.5, lo), ang)); parts.push(place(new T.BoxGeometry(.25, .07, len), at(.5, lo - .055), ang));
    for (const t of towers) { for (const s of [-1, 1]) for (const [y0, y1, w] of [[0, .45, .12], [.45, .72, .1], [.72, 1, .08]]) parts.push(place(new T.BoxGeometry(w * .8, top * (y1 - y0), w * 1.4), at(t, top * (y0 + y1) / 2).addScaledVector(side, s), ang));
      for (const y of [.2, .52, .68, .83, .97]) parts.push(place(new T.BoxGeometry(.27, .07, .07), at(t, top * y), ang)); }
    const stops = [0, ...towers, 1];
    for (const s of [-1, 1]) for (let i = 0; i < stops.length - 1; i++) { const pts = [], y0 = i ? top : lo, y1 = i < stops.length - 2 ? top : lo, mid = i && i < stops.length - 2;
      for (let k = 0; k <= 48; k++) { const f = k / 48, p = at(stops[i] + (stops[i + 1] - stops[i]) * f).addScaledVector(side, s).setY(y0 + (y1 - y0) * f - 4 * f * (1 - f) * (top - lo) * (mid ? .95 : .2)); pts.push(p); if (k % 48 && p.y > lo + .02) parts.push(place(new T.CylinderGeometry(.0035, .0035, p.y - lo, 3, 1, true), p.clone().setY((p.y + lo) / 2))); }
      parts.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 48, .012, 5)); }
    return solid(parts, mat);
  }
  bridge(v3(-122.4761, 37.8088), v3(-122.4798, 37.8297), [.24, .8], 70, 227, eraMat('#b23a22', 1937));
  bridge(v3(-122.3893, 37.7868), v3(-122.3664, 37.8078), [.17, .4, .6, .83], 62, 158, eraMat('#9aa3a6', 1936));
  const spot = (lng, lat) => { const p = v3(lng, lat); p.y = ground(p.x, p.z); return p; };
  { const sutro = [], p = spot(-122.4528, 37.7552), h = 298 * M; for (let i = 0; i < 3; i++) { const a = i * 2.094; for (const [y0, y1, r0, r1] of [[0, .55, .23, .1], [.55, .78, .1, .13], [.78, 1, .13, .13]]) { const A = new T.Vector3(Math.cos(a) * r0, h * y0, Math.sin(a) * r0), B = new T.Vector3(Math.cos(a) * r1, h * y1, Math.sin(a) * r1), g = new T.CylinderGeometry(.014, .02, A.distanceTo(B), 6); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize())); g.translate(...A.add(B).multiplyScalar(.5).add(p).toArray()); sutro.push(g); } }
    for (const y of [.2, .55, .66, .78]) sutro.push(place(new T.TorusGeometry(y > .5 ? .12 : .19, .012, 4, 3), p.clone().setY(p.y + h * y))); sutro.slice(-4).forEach(g => { g.translate(-p.x, 0, -p.z); const c = g.boundingBox || (g.computeBoundingBox(), g.boundingBox), y = (c.min.y + c.max.y) / 2; g.translate(0, -y, 0); g.rotateX(Math.PI / 2); g.translate(p.x, y, p.z); }); solid(sutro, eraMat('#b9543c', 1973)); }
  const towerMat = (hex, built, rough) => { const m = eraMat(hex, built, {roughness:rough, metalness:rough < .4 ? .5 : 0}), v = positionWorld.y.div(M), u = positionWorld.x.add(positionWorld.z).mul(100), id = floor(vec2(u.div(2.2), v.div(4))), r = hash(id.x.add(id.y.mul(61)).add(5000)), px = fwidth(v).div(4), fl = fract(v.div(4)); const band = mix(smoothstep(.2, .3, fl).mul(smoothstep(.85, .75, fl)), .5, smoothstep(.3, .9, px));
    m.emissiveNode = WARM[1].mul(band).mul(mix(step(r, U.night.mul(.35)), U.night.mul(.35), smoothstep(.3, .9, px))).mul(era(float(built))).mul(1.1); m.roughnessNode = mix(float(rough), .15, band); return m; };
  { const p = spot(-122.3969, 37.7898), pts = []; for (let i = 0; i <= 16; i++) { const f = i / 16; pts.push(new T.Vector2(.275 * Math.sqrt(1 - Math.pow(f, 3.4) * .62), 326 * M * f)); } pts.push(new T.Vector2(0, 326 * M)); const g = new T.LatheGeometry(pts, 28); g.translate(p.x, p.y, p.z); solid([g], towerMat('#c9d2d6', 2018, .25)); hide(p.x, p.z, .35, true);
    const t = spot(-122.4028, 37.7952), py = new T.ConeGeometry(.33, 260 * M, 4); py.rotateY(.6); py.translate(t.x, t.y + 130 * M, t.z); const wing = new T.BoxGeometry(.06, 90 * M, .2); wing.translate(t.x + .06, t.y + 170 * M, t.z); solid([py, wing], towerMat('#dcd8cd', 1972, .8)); hide(t.x, t.z, .3, true); }

  // ---------- Trees ----------
  { const tq = new Uint16Array(treeBuf), n = tq.length / 2, blob = new T.IcosahedronGeometry(1, 1), p = blob.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + Math.sin(p.getX(i) * 7 + p.getY(i) * 5) * .13 + Math.sin(p.getZ(i) * 9) * .1; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } { const n = blob.attributes.normal, v = new T.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); } } // rounded shading
    const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const x = (tq[i] / 65535 - .5) * SX, z = (tq[n + i] / 65535 - .5) * SZ; a.set([x, ground(x, z), z, (i * .754877) % 1], i * 4); }
    const geo = new T.InstancedBufferGeometry(); geo.setAttribute('position', blob.attributes.position); geo.setAttribute('normal', blob.attributes.normal); geo.setAttribute('iT', new T.InstancedBufferAttribute(a, 4)); geo.instanceCount = Math.min(n, tier.trees);
    const mat = new T.MeshStandardNodeMaterial({roughness:1}), A = attribute('iT', 'vec4'), grow = smoothstep(A.w.mul(35).add(1868), A.w.mul(35).add(1900), U.year), size = A.w.mul(.06).add(.055).mul(grow), sway = sin(U.time.mul(1.3).add(A.x)).mul(.004).mul(positionGeometry.y);
    mat.positionNode = vec3(A.x.add(sway), A.y.add(size.mul(1.05)), A.z).add(positionGeometry.mul(vec3(size.mul(.85), size.mul(1.25), size.mul(.85)))); mat.colorNode = mix(c3('#2c4227'), c3('#5b6d3a'), A.w.toVarying()).mul(positionGeometry.y.mul(.25).add(.85).toVarying()); mat.aoNode = positionGeometry.y.mul(.35).add(.65).toVarying();
    const m = new T.Mesh(geo, mat); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.name = 'trees'; scene.add(m); }

  // ---------- Traffic and ferries ----------
  const cars = (() => { const r = new Uint16Array(roadBuf), nr = r[0], roads = []; let o = 1 + nr; for (let i = 0; i < nr; i++) { const k = r[1 + i], p = []; let len = 0; for (let j = 0; j < k; j++, o += 2) { const x = (r[o] / 65535 - .5) * SX, z = (r[o + 1] / 65535 - .5) * SZ; if (j) len += Math.hypot(x - p.at(-1)[0], z - p.at(-1)[1]); p.push([x, z, len]); } if (len > .4) roads.push({p, len}); }
    const most = 1200, a = new Float32Array(most * 4), d = new Float32Array(most * 3), geo = new T.InstancedBufferGeometry(), pl = new T.PlaneGeometry(1, 1); geo.setAttribute('position', pl.attributes.position); geo.setIndex(pl.index);
    const ia = new T.InstancedBufferAttribute(a, 4).setUsage(T.DynamicDrawUsage), id = new T.InstancedBufferAttribute(d, 3).setUsage(T.DynamicDrawUsage); geo.setAttribute('iC', ia); geo.setAttribute('iD', id); geo.instanceCount = tier.cars;
    const mat = new T.MeshBasicNodeMaterial({transparent:true, depthWrite:false, blending:T.AdditiveBlending}), A = attribute('iC', 'vec4'), D = attribute('iD', 'vec3');
    const mv = cameraViewMatrix.mul(vec4(A.xyz, 1)), size = max(float(.035), mv.z.negate().mul(U.tan).mul(2).div(U.view.y).mul(1.6)); mat.vertexNode = cameraProjectionMatrix.mul(vec4(mv.xy.add(positionGeometry.xy.mul(size)), mv.zw));
    const toward = dot(normalize(cameraPosition.sub(A.xyz)), D).toVarying(), g = smoothstep(.5, .1, length(uv().sub(.5)));
    geo.setAttribute('uv', pl.attributes.uv); mat.colorNode = mix(vec3(1.5, .08, .03), vec3(2.1, 1.75, 1.3), smoothstep(-.15, .15, toward)).mul(g).mul(U.night).mul(smoothstep(1910, 1925, U.year)).mul(smoothstep(95, 30, mv.z.negate().toVarying())); mat.fog = false;
    const m = new T.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 3; scene.add(m);
    const list = Array.from({length:most}, (_, i) => ({r:roads[(i * 7919) % roads.length], t:(i * .618) % 1, v:(i % 2 ? 1 : -1) * (.09 + (i % 5) * .02)}));
    return {m, geo, move(dt) { if (U.night.value < .05) { m.visible = false; return; } m.visible = true; const n = geo.instanceCount; for (let i = 0; i < n; i++) { const c = list[i], {p, len} = c.r; c.t += c.v * dt / len; if (c.t > 1 || c.t < 0) { c.r = roads[(Math.random() * roads.length) | 0]; c.t = c.v > 0 ? 0 : 1; continue; }
      const s = c.t * len; let k = 1; while (k < p.length - 1 && p[k][2] < s) k++; const A = p[k - 1], B = p[k], l = B[2] - A[2] || 1, f = (s - A[2]) / l, x = A[0] + (B[0] - A[0]) * f, z = A[1] + (B[1] - A[1]) * f, dx = (B[0] - A[0]) / l * Math.sign(c.v), dz = (B[1] - A[1]) / l * Math.sign(c.v);
      const g = ground(x, z); a[i * 4] = x - dz * .05; a[i * 4 + 1] = (g < .01 ? 64 * M : g) + .022; a[i * 4 + 2] = z + dx * .05; d[i * 3] = dx; d[i * 3 + 1] = 0; d[i * 3 + 2] = dz; } ia.needsUpdate = id.needsUpdate = true; }}; })();
  const boats = (() => { const hull = [new T.BoxGeometry(.4, .05, .11), new T.BoxGeometry(.3, .05, .09), new T.BoxGeometry(.08, .04, .07)]; hull[0].translate(0, .03, 0); hull[1].translate(-.02, .075, 0); hull[2].translate(.08, .115, 0); const g = T.mergeGeometries(hull.map(h => h.toNonIndexed()));
    const mat = new T.MeshStandardNodeMaterial({roughness:.6}), a = era(float(1850)); mat.colorNode = Fn(() => { dissolve(a); return c3('#e6e8e6'); })(); mat.emissiveNode = WARM[1].mul(U.night).mul(smoothstep(.055, .06, positionLocal.y)).mul(.9);
    const wg = new T.PlaneGeometry(2.4, .5); wg.rotateX(-Math.PI / 2); wg.translate(-1.3, .036, 0); const wm = new T.MeshBasicNodeMaterial({transparent:true, depthWrite:false}); const w = uv(); wm.colorNode = U.hor.mul(.6).add(.2); wm.opacityNode = smoothstep(.02, 0, abs(abs(w.y.sub(.5)).sub(w.x.oneMinus().mul(.45))).sub(.02)).mul(w.x.mul(w.x)).mul(noise(vec2(w.x.mul(2).sub(U.time.mul(.1)), w.y)).r).mul(.55).mul(a);
    const routes = [[[-122.3925, 37.7965], [-122.4005, 37.8165], [-122.4400, 37.8330], [-122.4720, 37.8440]], [[-122.3915, 37.7960], [-122.3800, 37.7990], [-122.3600, 37.7960], [-122.3460, 37.7930]], [[-122.4150, 37.8105], [-122.4225, 37.8240], [-122.4160, 37.8290], [-122.4080, 37.8200], [-122.4120, 37.8110]], [[-122.5320, 37.8060], [-122.5000, 37.8140], [-122.4778, 37.8195], [-122.4450, 37.8185], [-122.4000, 37.8250], [-122.3700, 37.8440]]]
      .map(r => new T.CatmullRomCurve3(r.map(([x, y]) => new T.Vector3(toX(x), 0, toZ(y)))));
    const list = routes.map((c, i) => { const o = new T.Group(), h = new T.Mesh(g, mat); h.castShadow = true; if (i === 3) h.scale.set(3.6, 2.4, 2.6); const k = new T.Mesh(wg, wm); k.renderOrder = 2; if (i === 3) k.scale.set(3, 1, 3); o.add(h, k); scene.add(o); return {o, c, t:i * .27, v:(i === 3 ? .07 : .1) / c.getLength(), d:1}; }), p = new T.Vector3(), d = new T.Vector3();
    return dt => { for (const b of list) { b.t += b.v * b.d * dt; if (b.t > 1 || b.t < 0) { b.d *= -1; b.t = T.MathUtils.clamp(b.t, 0, 1); } b.c.getPointAt(b.t, p); b.c.getTangentAt(b.t, d).multiplyScalar(b.d); b.o.position.copy(p); b.o.rotation.y = Math.atan2(-d.z, d.x); } }; })();

  // ---------- Water and sky ----------
  { const mat = new T.MeshBasicNodeMaterial(), P = positionWorld, v = normalize(cameraPosition.sub(P)), far = length(cameraPosition.sub(P)), k = float(1).div(far.mul(.014).add(1));
    const s = noise(P.xz.mul(.052).add(vec2(U.time.mul(.006), U.time.mul(.004)))).gb.add(noise(P.xz.mul(.021).sub(vec2(U.time.mul(.003), 0))).gb).add(noise(P.xz.mul(.37).add(vec2(U.time.mul(.011), U.time.mul(-.009)))).gb.sub(.5).mul(k.mul(.8)).add(.5)).sub(1.5);
    const n = normalize(vec3(s.x.mul(.6).mul(k), 1, s.y.mul(.6).mul(k))), f = pow(max(dot(v, n), 0).oneMinus(), 5).mul(.94).add(.03), r = reflect(v.negate(), n), deep = mix(vec3(.012, .075, .095), vec3(.003, .01, .018), U.night);
    const glint = pow(max(dot(normalize(vec3(r.x, abs(r.y), r.z)), normalize(U.sun)), 0), mix(float(420), 90, smoothstep(20, 200, far))), cityGlow = exp(length(P.xz.sub(vec2(34, -28))).mul(-.035)).mul(U.night).mul(smoothstep(1880, 1930, U.year));
    // The far edge melts into the sky, so no line shows where the water ends
    mat.colorNode = mix(mix(deep.add(U.hor.mul(.05)), skyColor(vec3(r.x, abs(r.y), r.z)), f).add(U.sunC.mul(glint).mul(U.night.mul(.9).oneMinus()).mul(1.6)).add(WARM[1].mul(cityGlow).mul(s.x.mul(2).add(.5).max(0)).mul(.12)), skyColor(vec3(v.x.negate(), 0, v.z.negate())), smoothstep(380, 560, far));
    const g = new T.CircleGeometry(620, 64); g.rotateX(-Math.PI / 2); const m = new T.Mesh(g, mat); m.position.y = .012; scene.add(m); }
  const dome = new T.SphereGeometry(700, 32, 16), skyMat = new T.MeshBasicNodeMaterial({side:T.BackSide, depthWrite:false});
  { const d = normalize(positionLocal), s = max(dot(d, normalize(U.sun)), 0), g = d.xz.div(d.y.add(.25)).mul(150), star = step(.9965, hash(floor(g.x).add(500).add(floor(g.y).add(500).mul(1013)))).mul(smoothstep(.45, .1, length(fract(g).sub(.5)))).mul(smoothstep(.55, 1, U.night)).mul(smoothstep(.05, .3, d.y));
    const wisps = noise(d.xz.div(d.y.add(.18)).mul(.05).add(U.time.mul(.0004))).r, high = smoothstep(.5, .85, wisps).mul(smoothstep(.02, .25, d.y)).mul(.35);
    skyMat.colorNode = mix(skyColor(d), U.hor.mul(1.05).add(U.sunC.mul(pow(s, 6)).mul(.25)), high.mul(U.night.mul(.8).oneMinus())).add(U.sunC.mul(smoothstep(.99985, .99995, s)).mul(mix(9, 1.2, U.night))).add(star.mul(.6)); }
  const sky = new T.Mesh(dome, skyMat); sky.frustumCulled = false; sky.renderOrder = -10; sky.onBeforeRender = () => {}; scene.add(sky);

  // ---------- Light: the sun or moon, plus soft light and reflections taken from the sky itself ----------
  const sun = new T.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; sun.shadow.autoUpdate = false; scene.add(sun, sun.target);
  const envScene = new T.Scene(), envMat = new T.MeshBasicNodeMaterial({side:T.BackSide}); { const d = normalize(positionLocal); envMat.colorNode = mix(mix(c3('#6f6a60'), U.hor, .35).mul(U.night.mul(.92).oneMinus()).mul(.55), skyColor(d), smoothstep(-.06, .04, d.y)); } envScene.add(new T.Mesh(new T.SphereGeometry(10, 24, 12), envMat));
  const pmrem = new T.PMREMGenerator(renderer); let envRT = null, envDue = 0, envDone = true;
  const bakeEnv = () => { const old = envRT; envRT = pmrem.fromScene(envScene, 0, .1, 100, {size:tier.env}); scene.environment = envRT.texture; old?.dispose(); envDone = true; };

  // Hour, zenith, horizon, sunlight, sun strength, ambient, night
  const DAY = [[0, '#050b16', '#142235', '#9db4d8', .5, .55, 1], [5, '#0a1526', '#2b3a4c', '#9db4d8', .5, .6, 1], [6.6, '#4a6d8c', '#eab58d', '#ffb877', 2.2, .8, .35], [8.5, '#3f7fae', '#cfe0e4', '#fff0d8', 4.2, .85, 0], [15.5, '#3879ab', '#cbdfe6', '#fff4e2', 4.6, .85, 0],
    [18, '#456b8f', '#f0c9a0', '#ffb56e', 3.8, .85, .1], [19.2, '#2b3f63', '#e08e66', '#ff8444', 2, .8, .5], [19.8, '#1a2846', '#8a6470', '#c98a78', 1, .75, .8], [20.5, '#0e1a30', '#39435e', '#9db4d8', .6, .7, .95], [24, '#050b16', '#142235', '#9db4d8', .5, .55, 1]], ca = new T.Color(), cb = new T.Color(), mixc = (a, b, f, out) => out.copy(ca.set(a)).lerp(cb.set(b), f);
  function setHour(h) {
    let i = 0; while (i < DAY.length - 2 && h > DAY[i + 1][0]) i++; const a = DAY[i], b = DAY[i + 1], f = Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0]))), n = k => a[k] + (b[k] - a[k]) * f;
    mixc(a[1], b[1], f, U.top.value); mixc(a[2], b[2], f, U.hor.value); mixc(a[3], b[3], f, U.sunC.value); const night = U.night.value = n(6);
    U.late.value = T.MathUtils.smoothstep(h < 12 ? h + 24 : h, 22, 26) * (h > 5.5 && h < 12 ? 0 : 1); U.dusk.value = T.MathUtils.smoothstep(night, .3, .9); // lantern glow hands over to building uplights here
    const t0 = (h - 6.2) / 13.4, up = t0 > 0 && t0 < 1, t = up ? t0 : .35, an = Math.PI * t; U.sun.value.set(Math.cos(an) * 180, Math.max(12, Math.sin(an) * 150), 70 * Math.sin(an) + 30);
    sun.color.copy(U.sunC.value); sun.intensity = n(4); scene.environmentIntensity = n(5); renderer.toneMappingExposure = .82 + night * .33; envDone = false; envDue = performance.now() + 120; shadowDue = true;
    const m = Math.round(h * 60) % 1440; return [m / 60 | 0, m % 60];
  }
  // Shadows cover what the camera is looking at, tightly when close. They are redrawn only when that changes.
  let shadowDue = true, sAt = new T.Vector3(1e9, 0, 0), sR = 0; const s1 = new T.Vector3();
  function aimShadow(target, dist, moving) {
    const r = T.MathUtils.clamp(dist * .85, 5, 100); if (!shadowDue && (moving && dist > 60 || (sAt.distanceTo(target) < sR * .22 && r / sR < 1.3 && r / sR > .7))) return;
    sR = r; sAt.copy(target); const c = sun.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.near = 20; c.far = 420; c.updateProjectionMatrix();
    s1.copy(U.sun.value).normalize(); sun.target.position.copy(target); sun.position.copy(target).addScaledVector(s1, 210); sun.shadow.normalBias = r * .0007; sun.shadow.needsUpdate = true; shadowDue = false; }
  const sizeShadow = () => { sun.shadow.mapSize.setScalar(tier.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; shadowDue = true; }; sizeShadow();

  // ---------- Picture: scene, then coastal fog, then bloom on light brighter than 1, then ACES ----------
  const invP = uniform(cam.projectionMatrixInverse), camW = uniform(cam.matrixWorld), camP = uniform(new T.Vector3()); let pipeline, scenePass, bloomPass;
  function buildPipeline() {
    const old = [pipeline, scenePass, bloomPass]; scenePass = pass(scene, cam, {samples:tier.samples}); const col = scenePass.getTextureNode(), dep = scenePass.getTextureNode('depth'), STEPS = tier.fog;
    const fogged = Fn(() => {
      const c = col.sample(screenUV).rgb.toVar(), z = dep.sample(screenUV).r, isSky = step(.999999, z), wp = camW.mul(vec4(getViewPosition(screenUV, z, invP), 1)).xyz, ray = wp.sub(camP), dist = length(ray), rd = ray.div(dist).toVar();
      // Clear-air haze takes on the sky colour behind it, so sea and sky meet without a line
      const haze = exp(pow(min(dist, 640).div(U.zoom), 3.6).negate()).oneMinus().mul(isSky.oneMinus()); c.assign(mix(c, skyColor(vec3(rd.x, max(rd.y, .0), rd.z)), haze));
      // March only through the layer of air that can hold fog
      const TOP = float(4.6), dy = select(abs(rd.y).lessThan(1e-4), 1e-4, rd.y), ta = camP.y.negate().div(dy), tb = TOP.sub(camP.y).div(dy), t0 = max(min(ta, tb), 0), t1 = min(min(max(ta, tb), dist), 330), span = max(t1.sub(t0), 0), dt = span.div(STEPS);
      const mu = dot(rd, normalize(U.sun)), hg = g => float((1 - g * g) / 12.566).div(pow(float(1 + g * g).sub(mu.mul(2 * g)), 1.5)), phase = hg(.72).mul(.7).add(hg(-.2).mul(.3)); // forward glow toward the sun, softer light away from it
      const air = mix(U.hor, U.top, .3).mul(mix(1, .75, U.night)), slate = vec3(.045, .062, .09), amb = mix(air.mul(.95).add(.06), slate, pow(U.night, 5)), T1 = float(1).toVar(), L = vec3(0).toVar(), t = t0.add(dt.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
      Loop(STEPS, () => {
        const p = camP.add(rd.mul(t)), w = p.xz.mul(.0046).sub(vec2(U.time.mul(.0036), U.time.mul(.0007))), n = texture(cloud, w).level(0).r.mul(.68).add(texture(cloud, w.mul(3.1).add(p.y.mul(.03))).level(0).r.mul(.32));
        // Fog forms over the cold ocean, pours through the Golden Gate and thins as it crosses the warm city
        const gate = exp(p.z.add(56).div(15).pow(2).negate()).mul(46), edge = smoothstep(58, -95, p.x.sub(gate).sub(U.fog.sub(.5).mul(190)));
        const roof = U.fog.mul(2.1).add(.75).add(n.sub(.5).mul(1.6)), high = smoothstep(roof, roof.mul(.35), p.y), inside = smoothstep(165, 110, abs(p.x)).mul(smoothstep(165, 105, abs(p.z)));
        const d = smoothstep(float(.60).sub(U.fog.mul(.32)), float(.80).sub(U.fog.mul(.2)), n.mul(.75).add(edge.mul(.28))).mul(edge).mul(high).mul(inside).mul(step(.01, U.fog)).mul(U.fog.mul(.75).add(.14)).mul(.34).mul(smoothstep(.6, 7, t).mul(.85).add(.15));
        const a = exp(d.mul(dt).negate()), depthLight = exp(roof.sub(p.y).max(0).mul(-.55)).mul(.75).add(.25), town = exp(p.y.mul(-1.6)).mul(U.night).mul(smoothstep(-70, 20, p.x)).mul(smoothstep(1880, 1930, U.year));
        L.addAssign(mix(amb, U.hor, smoothstep(50, 190, t).mul(.85)).mul(depthLight.mul(.5).add(.5)).add(U.sunC.mul(phase).mul(U.night.mul(.93).oneMinus()).mul(2.1).mul(depthLight)).add(WARM[1].mul(town).mul(.05)).mul(T1).mul(a.oneMinus())); T1.mulAssign(a); t.addAssign(dt);
      });
      return vec4(c.mul(T1).add(L), 1);
    })();
    let out = fogged; if (tier.bloom) { const tex = convertToTexture(fogged); bloomPass = T.bloom(tex, .42, .55, 1.0); out = tex.add(bloomPass); } else bloomPass = null;
    pipeline = new T.RenderPipeline(renderer); pipeline.outputNode = vec4(out.rgb.add(interleavedGradientNoise(screenCoordinate.xy).sub(.5).mul(.004)), 1); old.forEach(o => o?.dispose?.()); }
  buildPipeline();

  // ---------- Detail by distance, and guardrails ----------
  const frustumD = new T.Vector3();
  function detail(target, dist) { for (const t of tiles) { const d = Math.max(0, frustumD.copy(t.sphere.center).distanceTo(cam.position) - t.sphere.radius), far = tier.density * .62, k = d < 14 ? 1 : d < 110 ? 1 + (far - 1) * (d - 14) / 96 : far; if (Math.abs(k - t.use) > .06 || t.fresh) { t.use = k; t.fresh = false; t.geo.instanceCount = Math.max(1, Math.round(t.n * k)); } } }
  let ratio = 1;
  function resize() { const w = innerWidth, h = innerHeight; ratio = Math.min(devicePixelRatio, tier.ratio, phone ? 1.5 : 9) * scaleNow; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); canvas.style.width = canvas.style.height = '100%'; cam.aspect = w / h; cam.updateProjectionMatrix(); U.view.value.set(w, h); U.tan.value = Math.tan(cam.fov * Math.PI / 360); }
  let scaleNow = 1; const scale = s => { scaleNow = s; resize(); };
  async function setTier(name) {
    if (TIERS[name] === tier) return; const was = tier; tier = TIERS[name]; tierName = name; scaleNow = 1;
    if (was.ground !== tier.ground) { const t = maskTex(await image(tier.ground)); maskNode.value = t; mask.dispose(); mask = t; }
    if (was.grid !== tier.grid) buildLand(); scene.getObjectByName('trees').geometry.instanceCount = Math.min(tier.trees, treeBuf.byteLength / 4); cars.geo.instanceCount = tier.cars; tiles.forEach(t => t.fresh = true); if (was.shadow !== tier.shadow) sizeShadow(); envDone = false; envDue = 0; buildPipeline(); resize(); }
  function vramMB() { // buffers, textures and screen targets we allocate, in megabytes
    let b = mask.image.width ** 2 * 4 * 1.33 + G * G * 4 + tier.shadow ** 2 * 4 + (tier.env * 4) ** 2 * 8; const seen = new Set(), px = innerWidth * innerHeight * ratio * ratio; b += px * (12 * Math.max(1, tier.samples) + 8 + (tier.bloom ? 14 : 0));
    scene.traverse(o => { if (o.geometry) for (const a of [...Object.values(o.geometry.attributes), o.geometry.index]) if (a && !seen.has(a)) { seen.add(a); b += a.array.byteLength; } }); return Math.round(b / 1048576); }

  let frames = 0;
  function render(dt, target, moving) {
    const dist = cam.position.distanceTo(target); if (!envDone && performance.now() > envDue) bakeEnv(); if (frames++ % 6 === 0) detail(target, dist); aimShadow(target, dist, moving); cars.move(dt); boats(dt); camP.value.copy(cam.position); U.zoom.value = Math.max(290, dist * 1.8); sky.position.set(cam.position.x, 0, cam.position.z);
    renderer.info.reset(); pipeline.render(); }
  const stats = () => ({backend:renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2', tier:tierName, calls:renderer.info.render.drawCalls ?? renderer.info.render.calls, triangles:renderer.info.render.triangles, vramMB:vramMB(), limitMB:tier.vramMB, scale:+scaleNow.toFixed(2), geometries:renderer.info.memory.geometries, textures:renderer.info.memory.textures});
  function dispose() { renderer.setAnimationLoop(null); scene.traverse(free); envRT?.dispose(); pmrem.dispose(); mask.dispose(); normalMap.dispose(); cloud.dispose(); [scenePass, bloomPass, pipeline].forEach(o => o?.dispose?.()); renderer.dispose(); }
  return {T, renderer, scene, cam, setHour, setTier, scale, resize, render, stats, dispose, buildingAt, flag, hide, shadowDirty:() => shadowDue = true, get tier() { return tierName; }, get scaleNow() { return scaleNow; }, tiles, total};
}
