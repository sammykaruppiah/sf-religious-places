// Streams the landmark models listed in landmarks.json. The nearest and largest load first; anything missing stays a lantern.
import * as T from './engine/vendor.js';
import {U, V, era, dissolve, ground, toX, toZ} from './scene.js';
const {Fn, float, vec3, exp, positionWorld, mix} = T.TSL;
const ORDER = ['hero', 'mid', 'far'], HOLD = .15, FETCHES = 2, BUDGET = {low:6, medium:16, ultra:40}; // megabytes of model data kept on the GPU
// Colour of a 2400 to 2700 K lamp, matching the windows in scene.js
const kelvin = k => { const f = Math.min(1, Math.max(0, (k - 2400) / 300)); return [1, .49 + .08 * f, .16 + .075 * f]; };

export function createLandmarks(city, list, {base = './', fetcher = (u, o) => fetch(u, o), makeLoader, onChange = () => {}} = {}) {
  const items = list.map(d => { const x = toX(d.anchor.lng), z = toZ(d.anchor.lat), g = d.anchor.heightM === null ? ground(x, z) : d.anchor.heightM / 100 * V;
    return {d, r:d.boundsRadiusM / 100, at:new T.Vector3(x, g + d.anchor.elevationOffsetM / 100 * V, z), show:null, want:null, lods:{}, fails:{}, px:0}; });
  let clock = 0, bytes = 0, active = 0, loader, closed = false; const flying = new Map(), log = {started:0, done:0, cancelled:0, failed:0, evicted:0};
  const getLoader = () => loader ||= (makeLoader || (async () => { const L = await import('./engine/loaders.js'), g = new L.GLTFLoader(), d = new L.DRACOLoader().setDecoderPath('./engine/draco/').setWorkerLimit(2), k = new L.KTX2Loader().setTranscoderPath('./engine/basis/').setWorkerLimit(1);
    try { k.detectSupport(city.renderer); g.setKTX2Loader(k); } catch (e) { console.warn('KTX2 textures are not supported here.', e); } g.setDRACOLoader(d).setMeshoptDecoder(L.MeshoptDecoder); return g; }))();

  function dress(root, d, y0) { // glass lights up at dusk, walls take the uplight the lantern hands over
    const L = d.lighting || {}, win = vec3(...kelvin(L.windowKelvin ?? 2700)).mul(L.windowLuminance ?? 1.5), up = vec3(...kelvin(L.uplightKelvin ?? 2500)).mul(L.uplightLuminance ?? .9), made = new Map(); let size = 0;
    root.traverse(o => { if (!o.isMesh) return; const src = o.material, part = o.name + ' ' + src.name, yr = +(/@(\d{4})/.exec(part) || [0, d.foundedYear])[1]; o.castShadow = o.receiveShadow = true; for (const a of Object.values(o.geometry.attributes)) size += a.array.byteLength; if (o.geometry.index) size += o.geometry.index.array.byteLength;
      if (!made.has(src)) { const m = new T.MeshStandardNodeMaterial(); for (const k of ['color', 'roughness', 'metalness', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'side']) if (src[k] !== undefined && src[k] !== null) m[k]?.copy && k === 'color' ? m[k].copy(src[k]) : m[k] = src[k];
        for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (src[k]) size += (src[k].mipmaps?.reduce((s, x) => s + x.data.byteLength, 0)) || src[k].image.width * src[k].image.height * 5.3;
        const live = era(float(yr), float(d.demolishedYear ?? 9999)), h = positionWorld.y.sub(y0).div(V / 100), tint = T.TSL.materialColor; m.colorNode = Fn(() => { dissolve(live); return tint; })();
        m.emissiveNode = (/glass/i.test(part) ? win.mul(U.night).mul(U.late.mul(.55).oneMinus()) : up.mul(exp(h.max(0).div(-(L.uplightHeightM ?? 16)))).mul(tint.mul(.8).add(.1)).mul(U.dusk)).mul(live); made.set(src, m); src.dispose(); }
      o.material = made.get(src); }); return size; }
  const wipe = root => root.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) o.material[k]?.dispose(); o.material.dispose(); });

  async function load(it, k) {
    const id = it.d.id + '/' + k, stop = new AbortController(), job = {it, k, stop}; flying.set(id, job); active++; log.started++;
    try { const r = await fetcher(base + it.d.lods[k].url, {signal:stop.signal}); if (!r.ok) throw new Error('HTTP ' + r.status); const buf = await r.arrayBuffer(); const g = await (await getLoader()).parseAsync(buf, base); const root = g.scene;
      if (stop.signal.aborted || closed) { wipe(root); throw new DOMException('Cancelled', 'AbortError'); }
      root.scale.set(.01, V / 100, .01); root.position.copy(it.at); root.rotation.y = -it.d.anchor.yawDeg * Math.PI / 180; const size = dress(root, it.d, it.at.y); root.visible = false; city.scene.add(root); it.lods[k] = {root, size, used:clock}; bytes += size; log.done++;
    } catch (e) { if (e.name === 'AbortError') log.cancelled++; else { log.failed++; const f = it.fails[k] = it.fails[k] || {n:0}; f.n++; f.until = performance.now() + 4000 * 2 ** f.n; console.warn('Landmark ' + id + ' stays a lantern:', e.message); } }
    finally { flying.delete(id); active--; } }

  // Which level suits its size on screen. A level is kept until it is 15% past its limit, so it never flickers.
  function choose(it, px) { const has = ORDER.filter(k => it.d.lods[k]); for (const k of has) { const lim = it.d.lods[k].minScreenPx, now = it.want && ORDER.indexOf(it.want) <= ORDER.indexOf(k) ? 1 - HOLD : 1 + HOLD; if (px >= lim * (it.want ? now : 1)) return k; } return null; }
  const c = new T.Vector3(), frustum = new T.Frustum(), pm = new T.Matrix4(), ball = new T.Sphere();
  function update(cam, viewH, tan, tierName) {
    clock++; frustum.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem); const year = U.year.value, queue = [];
    for (const it of items) { const live = year >= it.d.foundedYear - 1 && !(it.d.demolishedYear && year > it.d.demolishedYear + 4); c.copy(it.at).setY(it.at.y + it.r * .4); const dist = Math.max(.01, c.distanceTo(cam.position)); it.px = it.r * 2 / (dist * 2 * tan) * viewH; ball.set(c, it.r * 1.3); it.seen = frustum.intersectsSphere(ball);
      it.want = live ? choose(it, it.px) : null; if (tierName === 'low' && it.want === 'hero' && it.d.lods.mid) it.want = 'mid';
      if (it.want && it.seen && !it.lods[it.want]) { const f = it.fails[it.want]; if (!f || (f.n < 4 && performance.now() > f.until)) queue.push(it); }
      // Show the wanted level, or the closest one already loaded, until the wanted one arrives
      let k = null; if (it.want) { const i = ORDER.indexOf(it.want); k = [...ORDER.keys()].sort((a, b) => Math.abs(a - i) - Math.abs(b - i)).map(j => ORDER[j]).find(j => it.lods[j]) || null; }
      if (k) it.lods[k].used = clock; if (k !== it.show) { if (it.show && it.lods[it.show]) it.lods[it.show].root.visible = false; if (k) it.lods[k].root.visible = true; if (!!k !== !!it.show) city.hide(it.at.x, it.at.z, (it.d.replaceRadiusM ?? it.d.boundsRadiusM * .6) / 100, !!k); it.show = k; city.shadowDirty(); onChange(it.d.placeId, !!k); } }
    for (const j of flying.values()) if (!j.it.seen || j.it.want !== j.k) j.stop.abort(); // the camera jumped away
    queue.sort((a, b) => b.px - a.px); for (const it of queue) { if (active >= FETCHES) break; if (!flying.has(it.d.id + '/' + it.want)) load(it, it.want); }
    const cap = BUDGET[tierName] * 1048576; if (bytes > cap) { const idle = items.flatMap(it => ORDER.filter(k => it.lods[k] && it.show !== k).map(k => ({it, k, u:it.lods[k].used}))).sort((a, b) => a.u - b.u); for (const {it, k} of idle) { if (bytes <= cap) break; const l = it.lods[k]; l.root.removeFromParent(); wipe(l.root); bytes -= l.size; delete it.lods[k]; log.evicted++; } } }
  return {update, items, log, budget:BUDGET, state:() => ({shown:Object.fromEntries(items.map(i => [i.d.id, i.show])), megabytes:+(bytes / 1048576).toFixed(2), active, ...log}), has:n => items.find(i => i.d.placeId === n && i.show),
    dispose() { closed = true; for (const j of flying.values()) j.stop.abort(); for (const it of items) for (const k in it.lods) { it.lods[k].root.removeFromParent(); wipe(it.lods[k].root); } Promise.resolve(loader).then(l => { l?.dracoLoader?.dispose?.(); l?.ktx2Loader?.dispose?.(); }); }};
}
