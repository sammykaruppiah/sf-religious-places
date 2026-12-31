// 3D companion to the 2D map. Listings come from ../data.js and ../sheet.js, so both sites share one set of data.
import * as T from './engine/vendor.js';
import {createCity, ground, toX, toZ, U, V, TIERS} from './scene.js';
import {createLandmarks} from './landmarks.js';
import {createAudio} from './audio.js';
const {OrbitControls, TSL} = T;

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, m => `&#${m.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const phone = matchMedia('(max-width:760px)').matches;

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
const on = new Set(GROUPS);

// Filters: each menu lists only the choices that still have places under the other menus
const FILTERS = [['fd', 'd', 'All districts', x => 'District ' + x], ['fh', 'h', 'All neighborhoods'], ['fz', 'z', 'All zip codes'], ['fc', 'c', 'All types']];
const chosen = {d:'', h:'', z:'', c:''};
const fits = (p, skip) => FILTERS.every(([, k]) => k === skip || !chosen[k] || p[k] === chosen[k]);
const visible = p => on.has(p.grp) && fits(p);
const tally = g => PL.reduce((n, p) => n + (p.grp === g && fits(p)), 0);

// Quality: automatic unless the visitor picks one. It steps down when frames run slow, and up once when there is room.
const params = new URLSearchParams(location.search), saved = (() => { try { return localStorage.getItem('quality'); } catch { return null; } })();
let auto = !TIERS[params.get('quality') || saved], quality = auto ? (phone || (navigator.deviceMemory || 8) <= 4 ? 'low' : 'medium') : params.get('quality') || saved;
const canvas = $('stage'); let city, land;
const image = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });
const fail = html => { $('load').classList.remove('done'); $('load').innerHTML = `<p>${html}</p>`; };
try { city = await createCity(canvas, quality, phone); }
catch (e) { console.error(e); fail(document.createElement('canvas').getContext('webgl2') || navigator.gpu ? 'The 3D city didn’t load. Reload the page, or <a href="../">open the 2D map</a>.' : 'This browser can’t show 3D. <a href="../">Open the 2D map</a>'); throw e; }
const {renderer, scene, cam} = city;
const ctl = new OrbitControls(cam, canvas);
Object.assign(ctl, {enableDamping:true, dampingFactor:.07, maxPolarAngle:1.5, minDistance:1.4, maxDistance:260, zoomToCursor:true}); ctl.listenToKeyEvents(canvas);
const audio = createAudio();

// Lanterns: one draw call each for discs, glows and stems, all reading the same position buffer
const NP = PL.length, cur = new Float32Array(NP * 4), goal = new Float32Array(NP * 4), wait = new Float32Array(NP), base = [], site = [];
let lamp, mode = 'city', picked = -1, yearNow = 1776, moving = true;
async function buildLanterns() {
  const cv = document.createElement('canvas'), at = {}; cv.width = 640; cv.height = 512; const x = cv.getContext('2d');
  await Promise.all(GROUPS.map(async (g, i) => { const im = await image(iconURL(g)); at[g] = i; x.drawImage(im, i % 5 * 128, (i / 5 | 0) * 128, 128, 128); }));
  const same = {}; PL.forEach(p => { if (p.g) (same[p.g] ||= []).push(p); });
  PL.forEach((p, i) => { if (!p.g) { base.push(null); site.push(null); return; } let X = toX(p.g[1]), Z = toZ(p.g[0]); const s = same[p.g], k = s.indexOf(p), b = city.buildingAt(X, Z); if (s.length > 1) { X += Math.cos(k * 6.283 / s.length) * .16; Z += Math.sin(k * 6.283 / s.length) * .16; }
    const y = ground(X, Z); site.push(b); base.push([X, y, Z, Math.max(LIFT, (b ? b.top - y : 0) + .45)]); });
  const {attribute, vec2, vec3, vec4, float, texture, uv, mix, clamp, length, max, step, pow, Discard, Fn, cameraViewMatrix, cameraProjectionMatrix, cameraPosition, smoothstep, positionGeometry} = TSL;
  const P = new T.InstancedBufferAttribute(new Float32Array(NP * 4), 4).setUsage(T.DynamicDrawUsage), quad = new T.PlaneGeometry(1, 1), I = (a, n) => new T.InstancedBufferAttribute(new Float32Array(a), n);
  const cells = I(PL.flatMap(p => [at[p.grp] % 5, at[p.grp] / 5 | 0]), 2), tints = I(PL.flatMap(p => { const c = new T.Color(COLOR[p.grp]); c.offsetHSL(0, .1, .16); return [c.r, c.g, c.b]; }), 3), feet = I(base.map(b => b ? b[1] : 0), 1);
  const geo = src => { const g = new T.InstancedBufferGeometry(); for (const k in src.attributes) g.setAttribute(k, src.attributes[k]); g.setIndex(src.index); g.setAttribute('iP', P); g.setAttribute('iCell', cells); g.setAttribute('iTint', tints); g.setAttribute('iFoot', feet); g.instanceCount = NP; return g; };
  const A = attribute('iP', 'vec4'), face = (big, bias) => { const mv = cameraViewMatrix.mul(vec4(A.xyz, 1)), px = clamp(float(1050).div(mv.z.negate()), 10, 46).mul(A.w).mul(big), size = px.mul(mv.z.negate()).mul(U.tan).mul(2).div(U.view.y), c = cameraProjectionMatrix.mul(vec4(mv.xy.add(positionGeometry.xy.mul(size)), mv.zw)); return vec4(c.xy, c.z.sub(c.w.mul(bias)), c.w); };
  const map = new T.CanvasTexture(cv); map.colorSpace = T.SRGBColorSpace; map.flipY = false; map.minFilter = T.LinearFilter; map.generateMipmaps = false;
  const disc = new T.MeshBasicNodeMaterial({transparent:true}), q = uv(), t = texture(map, attribute('iCell', 'vec2').add(mix(vec2(.02), vec2(.98), vec2(q.x, q.y.oneMinus()))).div(vec2(5, 4)));
  disc.vertexNode = face(1, .00012); disc.colorNode = Fn(() => { Discard(t.a.lessThan(.4)); return t.rgb.div(max(t.a, .01)).mul(mix(1.15, 1.5, U.night)); })(); disc.opacityNode = t.a;
  const glow = new T.MeshBasicNodeMaterial({transparent:true, depthWrite:false, blending:T.AdditiveBlending}), d = length(q.sub(.5)).mul(2);
  // At dusk the glow swells, then hands most of its light to the building's own uplights
  const near = smoothstep(130, 22, length(cameraPosition.sub(A.xyz))).mul(.93).add(.07).toVarying(); // distant glows stay small, so clusters don't wash out
  glow.vertexNode = face(4.4, .0001); glow.colorNode = mix(attribute('iTint', 'vec3').toVarying(), vec3(1, .57, .235), .4).mul(pow(max(d.oneMinus(), 0), 2.6)).mul(U.night.mul(1.5).mul(U.dusk.mul(.55).oneMinus()).add(.03).mul(near));
  const rod = new T.CylinderGeometry(.008, .014, 1, 5); rod.translate(0, .5, 0); rod.deleteAttribute('uv'); const stem = new T.MeshStandardNodeMaterial({color:0x2c363c, roughness:.8}), foot = attribute('iFoot', 'float'), up = step(.05, A.w), thin = up.mul(clamp(length(cameraPosition.sub(A.xyz)).div(18), .12, 2));
  stem.positionNode = vec3(A.x.add(positionGeometry.x.mul(thin)), foot.add(positionGeometry.y.mul(A.y.sub(foot)).mul(up)), A.z.add(positionGeometry.z.mul(thin))); const show = TSL.uniform(1); stem.colorNode = Fn(() => { Discard(show.lessThan(.5)); return vec3(.03, .045, .05); })();
  const mesh = (g, m, o) => { const x = new T.Mesh(g, m); x.frustumCulled = false; x.renderOrder = o; scene.add(x); return x; };
  lamp = {P, show, stems:mesh(geo(rod), stem, 1), halo:mesh(geo(quad), glow, 19), pts:mesh(geo(quad), disc, 20)};
  for (let i = 0; i < NP; i++) { const b = base[i]; if (b) cur.set([b[0], b[1], b[2], 0], i * 4); wait[i] = calm ? 0 : .6 + Math.random() * 1.8; }
  retarget(false);
}
const LIFT = 1.15;
let towers = [];
function layoutTowers() {
  const gs = GROUPS.filter(g => on.has(g) && tally(g)), tall = innerWidth / innerHeight < 1, cols = tall ? Math.min(4, gs.length) : Math.min(9, gs.length), rows = Math.ceil(gs.length / cols) || 1, dx = tall ? 17 : 21, dz = 30;
  towers = gs.map((g, i) => { const r = i / cols | 0, inRow = r === rows - 1 ? gs.length - r * cols : cols; return {g, x:(i % cols - (inRow - 1) / 2) * dx, z:(r - (rows - 1) / 2) * dz, y:9}; });
  return {cols, rows, dx, dz};
}
function retarget(spread = true) {
  const seen = {}; if (mode === 'faith') layoutTowers(); const tw = Object.fromEntries(towers.map(t => [t.g, t]));
  PL.forEach((p, i) => { const b = base[i], k = i * 4; let show = visible(p);
    if (mode === 'faith') { const t = tw[p.grp]; if (t && show) { const n = seen[p.grp] = (seen[p.grp] ?? -1) + 1, a = n * 2.399, r = 1.9; goal.set([t.x + Math.cos(a) * r, t.y + 2 + n * .3, t.z + Math.sin(a) * r, 1], k); if (!b && cur[k + 3] === 0) cur.set([t.x, 0, t.z, 0], k); } else goal[k + 3] = 0; }
    else { if (mode === 'history') show = show && p.year && p.year <= yearNow; if (b) goal.set([b[0], b[1] + b[3], b[2], show ? 1 : 0], k); else goal[k + 3] = 0; }
    if (spread) wait[i] = calm || mode === 'history' ? 0 : Math.random() * .7; });
  const lit = new Map(); PL.forEach((p, i) => { if (site[i]) lit.set(site[i].t.fa.id + '/' + site[i].k, [site[i], (lit.get(site[i].t.fa.id + '/' + site[i].k)?.[1] || 0) || (mode === 'faith' ? visible(p) : goal[i * 4 + 3]) ? 1 : 0]); }); for (const [b, v] of lit.values()) city.flag(b, v);
  if (picked >= 0 && goal[picked * 4 + 3] < .1) closeCard(); moving = true;
}
function step(dt) {
  if (!moving) return; let busy = false; const e = calm ? 1 : 1 - Math.exp(-dt * 3.6), a = lamp.P.array;
  for (let i = 0; i < NP; i++) { const k = i * 4; if (wait[i] > 0) { wait[i] -= dt; busy = true; } else for (let j = 0; j < 4; j++) { const d = goal[k + j] - cur[k + j]; if (Math.abs(d) > .002) { cur[k + j] += d * e; busy = true; } else cur[k + j] = goal[k + j]; }
    a[k] = cur[k]; a[k + 1] = cur[k + 1]; a[k + 2] = cur[k + 2]; a[k + 3] = cur[k + 3] * (i === picked ? 1.45 : 1); }
  lamp.P.needsUpdate = true; lamp.show.value = mode === 'faith' ? 0 : 1; moving = busy;
}
function setHour(h) { const [hh, m] = city.setHour(h); $('hour').setAttribute('aria-valuetext', `${hh % 12 || 12}:${String(m).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`); }

// Camera
let fly = null;
function flyTo(pos, look, secs = 1.8) { if (calm) { cam.position.copy(pos); ctl.target.copy(look); fly = null; return; } fly = {a:cam.position.clone(), b:pos, c:ctl.target.clone(), d:look, t:0, s:secs}; }
const wide = () => innerWidth / innerHeight < 1 ? 1.75 : 1;
const HOME = () => [new T.Vector3(-52, 62, 128).multiplyScalar(wide()), new T.Vector3(innerWidth > 1000 ? -6 : 0, 0, 2)];
// Frame the filtered places from the side the visitor is already looking from
function goFit() {
  if (mode === 'faith') return goTowers(); const b = PL.flatMap((p, i) => base[i] && visible(p) ? [base[i]] : []); if (!b.length) return; if (!FILTERS.some(f => chosen[f[1]])) return goHome();
  const lo = [0, 1, 2].map(j => Math.min(...b.map(v => v[j]))), hi = [0, 1, 2].map(j => Math.max(...b.map(v => v[j]))), mid = new T.Vector3((lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2);
  const r = Math.max(3.5, Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2), d = Math.min(r / U.tan.value / Math.min(1, cam.aspect * .75) * 1.1 + 3, HOME()[0].length() * 1.25), dir = cam.position.clone().sub(ctl.target).setY(0).normalize();
  if (innerWidth > 1000) mid.addScaledVector(new T.Vector3(dir.z, 0, -dir.x), -d * U.tan.value * cam.aspect * Math.min(.3, 376 / innerWidth)); // clear of the panel
  flyTo(mid.clone().addScaledVector(dir, d * .78).add(new T.Vector3(0, d * .63, 0)), mid);
}
function goHome(s) { const [p, l] = HOME(); flyTo(p, l, s); }
function goTowers() { const {cols, rows, dx, dz} = layoutTowers(), w = cols * dx, tan = Math.tan(cam.fov * Math.PI / 360), side = innerWidth > 1000 ? 392 / innerWidth : 0, tilt = rows > 2 ? .75 : .42, d = Math.min(Math.max(w / 2 / tan / cam.aspect / (1 - side) * 1.1, 85) + rows * dz / 3 + (rows - 1) * dz / 2, 250 / Math.hypot(1, tilt)), x = -d * tan * cam.aspect * side; // centered in the space beside the panel
  flyTo(new T.Vector3(x, 24 + d * tilt, d), new T.Vector3(x, 12, 0), 2); }
canvas.addEventListener('pointerdown', () => { fly = null; }); canvas.addEventListener('wheel', () => { fly = null; }, {passive:true});

// Picking
const pv = new T.Vector3();
function nearest(x, y, r) { let best = -1, bd = r; for (let i = 0; i < NP; i++) { if (cur[i * 4 + 3] < .5) continue; pv.set(cur[i * 4], cur[i * 4 + 1], cur[i * 4 + 2]).project(cam); if (pv.z > 1) continue; const d = Math.hypot((pv.x * .5 + .5) * innerWidth - x, (.5 - pv.y * .5) * innerHeight - y) + pv.z * 2; if (d < bd) { bd = d; best = i; } } return best; }
let down = null;
const cvs = canvas;
cvs.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; $('tip').hidden = true; });
cvs.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 7) { const i = nearest(e.clientX, e.clientY, e.pointerType === 'touch' ? 30 : 20); i >= 0 ? open(i) : closeCard(); } down = null; });
cvs.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') return; const i = nearest(e.clientX, e.clientY, 18), t = $('tip'); cvs.classList.toggle('hit', i >= 0); t.hidden = i < 0; if (i >= 0) { t.textContent = PL[i].year ? `${PL[i].n}, ${founded(PL[i]).toLowerCase()}` : PL[i].n; t.style.transform = `translate(${Math.min(e.clientX + 14, innerWidth - 290)}px,${e.clientY + 16}px)`; } });
cvs.addEventListener('pointerleave', () => $('tip').hidden = true);

// Bells ring from the place itself. The same button brings up wind, surf and far-off traffic.
const ring = i => audio.bell(GROUPS.indexOf(PL[i].grp), base[i] && [base[i][0], base[i][1] + .3, base[i][2]]);
$('sound').onclick = () => { const v = audio.toggle(); $('sound').setAttribute('aria-pressed', v); $('sound').textContent = v ? 'Bells on' : 'Bells off'; if (v) ring(picked >= 0 ? picked : Math.max(0, PL.findIndex(p => p.n === 'Grace Cathedral'))); };

// Place card
const founded = p => `${p.yw === 'building' ? 'Building dates from' : 'Founded'} ${p.y}`;
const link = (h, t) => `<a href="${esc(h)}" target="_blank" rel="noopener">${esc(t)}</a>`;
const short = u => { let s = u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); try { s = decodeURIComponent(s); } catch {} return s.length > 40 ? s.slice(0, 38) + '…' : s; };
function open(i, travel = true, focus = true) {
  const p = PL[i]; picked = i; moving = true; ring(i); const el = $('card');
  const rows = [['Address', esc(p.a)], ['Phone', (p.p || []).map(x => `<a href="tel:+1${x.replace(/\D/g, '')}">${esc(x)}</a>`).join('<br>')], ['Website', (p.w || []).map(u => link(u, short(u))).join('<br>')], ['Email', (p.e || []).map(x => `<a href="mailto:${esc(x)}">${esc(x)}</a>`).join('<br>')], [p.yw === 'building' ? 'Building' : 'Founded', p.y ? esc(p.y) + (p.ys ? ` (${link(p.ys, 'source')})` : '') : 'Date not known'], ['Neighborhood', esc(p.h || '')], ['District', esc(p.d || '')]];
  el.innerHTML = (p.f ? `<img src="${esc(p.f)}" alt="Photo of ${esc(p.n)}">` : '') + `<div class="in"><h2 tabindex="-1">${esc(p.n)}</h2><p>${esc(p.k)}</p><dl>${rows.filter(r => r[1]).map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl><div class="row">${p.g ? '<button class="go">Go to nearest place</button>' : ''}<button class="shut">Close</button></div><p style="margin:12px 0 0"><a href="../?report=${encodeURIComponent(p.n)}">Report a correction</a></p></div>`;
  const im = el.querySelector('img'); if (im) im.onerror = () => im.remove(); el.hidden = false; el.scrollTop = 0; el.querySelector('.shut').onclick = closeCard; if (p.g) el.querySelector('.go').onclick = () => { trail.add(i); const n = nextTo(i); if (n >= 0) open(n); };
  if (travel) { const k = i * 4, at = new T.Vector3(goal[k], goal[k + 1], goal[k + 2]); if (mode === 'faith' || !p.g) { if (goal[k + 3]) flyTo(at.clone().add(new T.Vector3(0, 6, 34)), at); }
    else { const dir = cam.position.clone().sub(ctl.target).setY(0).normalize(); const lm = land?.items.find(x => x.d.placeId === p.n)?.d.anchor; if (lm?.front) dir.set(lm.front[0], 0, lm.front[1]).applyAxisAngle(new T.Vector3(0, 1, 0), -lm.yawDeg * Math.PI / 180).normalize(); const look = at.clone().setY(base[i][1] + Math.min(base[i][3], 1.6) * .5); const back = phone ? 8 : 5.4;
      // On a phone the card covers the lower half, so aim lower to keep the lantern in the gap above it
      if (phone) look.y = base[i][1] + base[i][3] - .44 * back * 1.12 * U.tan.value; flyTo(look.clone().addScaledVector(dir, back).add(new T.Vector3(0, 3 + Math.max(0, base[i][3] - 1.6) * .8, 0)), look); } }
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
const pick = (p, focus = true) => { clearTimeout(typing); $('hits').hidden = true; on.add(p.grp); if (!fits(p)) clearAreas(); if (mode !== 'city') setMode('city', false); retarget(); keys(); open(p.i, true, focus); };
$('hits').onclick = e => { const b = e.target.closest('button'); if (b) { $('q').value = ''; pick(PL[b.dataset.i]); } };
$('q').onkeydown = e => { const b = $('hits').querySelector('button'); if (e.key === 'Enter' && $('q').value.trim() && b) pick(PL[b.dataset.i]); };
$('any').onclick = () => { const v = PL.filter((p, i) => goal[i * 4 + 3] > .5 && p.f), p = v[Math.random() * v.length | 0]; if (p) open(p.i); };
function keys() { $('keys').innerHTML = GROUPS.map(g => `<button data-g="${esc(g)}" aria-pressed="${on.has(g)}"><img src="${iconURL(g)}" alt="">${esc(g)}<span>${tally(g)}</span></button>`).join(''); menus(); }
function menus() {
  for (const [id, k, all, name = x => x] of FILTERS) { const v = [...new Set(PL.filter(p => p[k] && fits(p, k)).map(p => p[k]))].sort((a, b) => k === 'c' ? GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b)) || a.localeCompare(b) : a.localeCompare(b, 'en', {numeric:true}));
    $(id).innerHTML = `<option value="">${all}</option>` + v.map(x => `<option value="${esc(x)}">${esc(name(x))}</option>`).join(''); $(id).value = chosen[k]; }
  const n = PL.filter(visible).length; $('tally').hidden = n === NP; $('tally').querySelector('span').textContent = `${n} ${n === 1 ? 'place' : 'places'}`;
}
const refaith = () => { keys(); mode === 'history' ? setYear(yearNow) : retarget(); if (mode === 'faith') drawLabels(); };
function clearAreas() { for (const k in chosen) chosen[k] = ''; drawEdge(); }
for (const [id, k] of FILTERS) $(id).onchange = () => { chosen[k] = $(id).value; if (k === 'c' && chosen.c) on.add(groupOf(chosen.c)); drawEdge(); refaith(); goFit(); };
$('clear').onclick = () => { clearAreas(); GROUPS.forEach(g => on.add(g)); refaith(); goFit(); $('faiths').focus(); };

// A low band of light marks the edge of the chosen district and zip code. Neighborhood names in the listings have no matching city boundary.
let edge = null;
function drawEdge() {
  if (edge) { scene.remove(edge); edge.geometry.dispose(); edge.material.dispose(); edge = null; }
  const pos = [], up = [], idx = [];
  for (const k of ['d', 'z']) { const g = chosen[k] && BOUNDS[k].find(b => b[0] === chosen[k])?.[1]; if (!g) continue;
    for (const ring of (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat()) for (let i = 1; i < ring.length; i++) {
      const [ax, az, bx, bz] = [toX(ring[i - 1][0]), toZ(ring[i - 1][1]), toX(ring[i][0]), toZ(ring[i][1])], n = Math.ceil(Math.hypot(bx - ax, bz - az) / .5) || 1;
      for (let s = 0; s <= n; s++) { const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n, y = ground(x, z), v = pos.length / 3; pos.push(x, y - .1, z, x, y + .9, z); up.push(0, 1); if (s) idx.push(v - 2, v - 1, v, v, v - 1, v + 1); } } }
  if (!pos.length) return;
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('rise', new T.Float32BufferAttribute(up, 1)); g.setIndex(idx);
  const m = new T.MeshBasicNodeMaterial({transparent:true, depthWrite:false, side:T.DoubleSide}); m.colorNode = TSL.vec3(1, .3, .1).mul(1.3); m.opacityNode = TSL.attribute('rise', 'float').oneMinus().mul(.75).add(.15);
  edge = new T.Mesh(g, m); edge.renderOrder = 5; scene.add(edge);
}
$('keys').onclick = e => { const b = e.target.closest('button'); if (!b) return; const g = b.dataset.g; on.has(g) ? on.delete(g) : on.add(g); refaith(); $('keys').querySelector(`[data-g="${CSS.escape(g)}"]`).focus(); };
$('showall').onclick = () => { GROUPS.forEach(g => on.add(g)); refaith(); }; $('hideall').onclick = () => { on.clear(); refaith(); };
$('faiths').onclick = () => { const h = $('legend').hidden; $('legend').hidden = !h; $('faiths').setAttribute('aria-expanded', h); };

// Views
let lab = [];
const MARKS = [['Golden Gate Bridge', -122.4785, 37.8199, 3.6, 1937], ['Twin Peaks', -122.4477, 37.7529, 4.6], ['Downtown', -122.400, 37.7915, 5.2, 1850], ['Ocean Beach', -122.5105, 37.7560, .8], ['Mission', -122.4185, 37.7600, 1.6], ['Bayview', -122.3900, 37.7330, 1.6, 1870], ['Treasure Island', -122.3705, 37.8235, 1, 1937]];
function drawLabels() { const L = $('labels'); L.textContent = ''; lab = (mode === 'faith' ? towers.map(t => ({v:new T.Vector3(t.x, t.y + 1, t.z), h:`<b>${tally(t.g)}</b>${esc(t.g)}`, c:'tower'})) : MARKS.map(m => ({v:new T.Vector3(toX(m[1]), m[3], toZ(m[2])), h:esc(m[0]), c:'', from:m[4]}))).map(l => { const d = document.createElement('div'); d.className = l.c; d.innerHTML = l.h; L.append(d); return {v:l.v, d, from:l.from || 0}; }); }
function placeLabels() { const used = []; for (const l of lab) { pv.copy(l.v).project(cam); l.w ||= [l.d.offsetWidth / 2 + 3, l.d.offsetHeight / 2 + 2]; const X = (pv.x * .5 + .5) * innerWidth, Y = (.5 - pv.y * .5) * innerHeight, clash = used.some(u => Math.abs(u[0] - X) < u[2] + l.w[0] && Math.abs(u[1] - Y) < u[3] + l.w[1]); const ok = pv.z < 1 && Math.abs(pv.x) < 1.1 && Math.abs(pv.y) < 1.1 && !clash && U.year.value >= l.from; if (ok) used.push([X, Y, ...l.w]); l.d.style.visibility = ok ? 'visible' : 'hidden'; if (ok) l.d.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) translate(-50%,${l.d.className ? '4px' : '-50%'})`; } }
function setMode(m, move = true) { mode = m; playing = false; $('play').textContent = 'Play'; closeCard(); document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m)); $('years').hidden = m !== 'history'; $('sky').hidden = m === 'history'; trail.clear();
  if (m === 'history') setYear(yearNow = 1776); else eraTo = 2026; retarget(); drawLabels(); if (move) m === 'faith' ? goTowers() : goHome(1.8); if (m === 'history' && !calm) { playing = true; $('play').textContent = 'Pause'; } }
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));

// History: places appear in the year they were founded, buildings in the year the city records for them
const dated = PL.filter(p => p.year && p.g).sort((a, b) => a.year - b.year);
let playing = false, yf = 1776, eraTo = 2026;
function setYear(y) { yearNow = y; yf = y; eraTo = y; $('yr').value = y; $('year').textContent = y; const v = dated.filter(visible), d = v.filter(p => p.year <= y);
  $('born').textContent = `${d.length} of ${v.length} dated places founded by ${y}`; $('latest').innerHTML = d.slice(-3).reverse().map(p => `<li><button data-i="${p.i}"><b>${esc(p.y)}</b> ${esc(p.n)}</button></li>`).join(''); retarget(false); }
$('latest').onclick = e => { const b = e.target.closest('button'); if (b) { stopPlay(); open(+b.dataset.i); } };
const stopPlay = () => { playing = false; $('play').textContent = 'Play'; };
$('yr').oninput = () => { playing = false; $('play').textContent = 'Play'; setYear(+$('yr').value); };
$('play').onclick = () => { playing = !playing; if (playing && yearNow >= 2026) setYear(1776); $('play').textContent = playing ? 'Pause' : 'Play'; };
$('hour').oninput = () => setHour(+$('hour').value); $('fog').oninput = () => U.fog.value = +$('fog').value;
$('quality').value = auto ? 'auto' : quality;
$('quality').onchange = async () => { const v = $('quality').value; auto = v === 'auto'; try { auto ? localStorage.removeItem('quality') : localStorage.setItem('quality', v); } catch {} slow = quick = 0; raised = false; await setQuality(auto ? (phone ? 'low' : 'medium') : v); };
let switching = false; const setQuality = async q => { if (switching || q === quality) return; switching = true; try { await city.setTier(q); quality = q; } finally { switching = false; } };

const size = () => city.resize();
addEventListener('resize', () => { size(); if (mode === 'faith') { retarget(); drawLabels(); goTowers(); } });
// Guardrails: slow frames first lower the resolution, then the quality level. Fast frames may raise quality once.
let slow = 0, quick = 0, raised = false, checked = 0;
function tune(ms) {
  if (ms > 200 || document.hidden || switching) return; slow = ms > 30 ? slow + 1 : Math.max(0, slow - .5); quick = ms < 18.5 ? quick + 1 : 0;
  if (slow > 40) { slow = 0; if (city.scaleNow > .72) city.scale(city.scaleNow * .85); else if (auto && quality !== 'low') { raised = true; setQuality(quality === 'ultra' ? 'medium' : 'low'); } }
  if (auto && !raised && !phone && quick > 420 && city.scaleNow === 1 && quality === 'medium' && (navigator.hardwareConcurrency || 4) >= 8) { raised = true; setQuality('ultra'); }
  if (++checked % 240 === 0) { const s = city.stats(); if (s.vramMB > s.limitMB || s.calls > 260) { if (city.scaleNow > .72) city.scale(city.scaleNow * .9); else if (auto && quality !== 'low') setQuality(quality === 'ultra' ? 'medium' : 'low'); } }
}
const meter = params.has('stats') && document.body.appendChild(Object.assign(document.createElement('pre'), {id:'stats'}));
let last = performance.now();
let eraAt = 0;
function frame(now) {
  const raw = now - last, dt = Math.min(.4, raw / 1000); last = now; tune(raw); if (!calm) U.time.value += dt;
  if (fly) { fly.t = Math.min(1, fly.t + dt / fly.s); const k = fly.t < .5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2; cam.position.lerpVectors(fly.a, fly.b, k); ctl.target.lerpVectors(fly.c, fly.d, k); if (fly.t === 1) fly = null; }
  if (playing) { yf += dt * (yf < 1845 ? 34 : 7); if (yf >= 2026) { yf = 2026; playing = false; $('play').textContent = 'Play'; } if ((yf | 0) !== yearNow) { const k = yf; setYear(yf | 0); yf = k; } }
  if (U.year.value !== eraTo) { const d = eraTo - U.year.value; U.year.value = calm || Math.abs(d) < .05 ? eraTo : U.year.value + d * (1 - Math.exp(-dt * 3)); if (now - eraAt > 450 || U.year.value === eraTo) { eraAt = now; city.shadowDirty(); } }
  ctl.target.set(T.MathUtils.clamp(ctl.target.x, -85, 85), T.MathUtils.clamp(ctl.target.y, -4, 40), T.MathUtils.clamp(ctl.target.z, -85, 85)); ctl.update();
  const g = ground(cam.position.x, cam.position.z) + .3; if (cam.position.y < g) cam.position.y = g;
  step(dt); placeLabels(); cam.updateMatrixWorld(); land?.update(cam, innerHeight, U.tan.value, quality); audio.listen(cam, U.fog.value, U.night.value, U.year.value); city.render(dt, ctl.target, !!fly);
  if (meter && (meter.n = (meter.n || 0) + 1) % 30 === 0) meter.textContent = JSON.stringify({ms:+raw.toFixed(1), ...city.stats(), landmarks:land?.state()}, null, 1);
}
try {
  size();
  await buildLanterns(); keys(); setHour(+$('hour').value); drawLabels();
  land = await fetch('landmarks.json').then(r => r.json()).then(m => createLandmarks(city, m.landmarks)).catch(e => { console.warn('Landmarks are off.', e); return null; });
  // Arrive over the ocean, past the Golden Gate
  if (calm) goHome(); else { cam.position.set(-112, 5.5, -46); ctl.target.set(-20, 3, -28); goHome(4.5); }
  renderer.setAnimationLoop(frame); $('load').classList.add('done'); window.sf = {ready:performance.now(), ctl, open, setMode, setYear, setHour, U, PL, cur, state:() => ({mode, picked, yearNow, moving, fly:!!fly}), on, renderer, city, land, audio, T, quality:() => quality, setQuality, cam, chosen};
} catch (e) { console.error(e); fail('The 3D city didn’t load. Reload the page, or <a href="../">open the 2D map</a>.'); }
addEventListener('pagehide', e => { if (e.persisted) return; land?.dispose(); audio.dispose(); city.dispose(); });
