// Data is in data.js, kept current by sheet.js: one line per place. n name, c category, k class as recorded, a address, z zip,
// d district, h neighborhood, y year, p phones, w websites, e emails, f photo, l photo page, g [lat, lng].
const REPORT_EMAIL = 'tim@ywamsfbayarea.org';
const NON_CHURCH = ["Baha'i", 'Buddhist', 'Hindu', 'Interfaith', 'Jewish', 'Muslim', 'Shinto', 'Other'];
const FAMILY_COLOR = {Anglican:'#6a1b4d', 'Christian (general)':'#607d8b', Evangelical:'#1f5fbf', Mainline:'#2e7d32', 'Non-denominational':'#0097a7',
  Orthodox:'#795548', Reformed:'#455a64', 'Roman Catholic':'#7b1fa2', 'Salvation Army':'#b71c1c',
  "Baha'i":'#9e6b00', Buddhist:'#a87000', Hindu:'#d84315', Interfaith:'#00796b', Jewish:'#1a237e', Muslim:'#00695c', Shinto:'#ad1457', Other:'#616161'};
const CAT_COLOR = {'Evangelical – Baptist':'#e8590c', 'Evangelical – Baptist (Southern Baptist)':'#a63c00', 'Evangelical – Assemblies of God':'#c2185b',
  'Evangelical – Pentecostal':'#d32f2f', 'Evangelical – Spanish Pentecostal':'#8e244d', 'Evangelical – Church of God in Christ (COGIC)':'#3e2723',
  'Evangelical – Seventh-day Adventist':'#005f73', 'Evangelical – Lutheran (Missouri Synod)':'#4e6b8a',
  'Mainline – Episcopal':'#00897b', 'Mainline – Lutheran':'#6b8e00', 'Mainline – Methodist':'#3d7a68', 'Mainline – Presbyterian':'#163d16', "Other – Jehovah's Witnesses":'#37474f'};
const S = 'fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"';
const cross = `<path ${S} stroke-width="2.6" d="M12 5.5v13M8 9.8h8"/>`;
const GLYPH = {
  Orthodox:`<path ${S} stroke-width="2" d="M12 5v14M9.8 7.3h4.4M7.6 10.4h8.8M9.4 14.4l5.2 2"/>`,
  Buddhist:`<circle cx="12" cy="12" r="5.8" ${S} stroke-width="1.7"/><path ${S} stroke-width="1.5" d="M12 6v12M6 12h12M7.8 7.8l8.4 8.4M16.2 7.8l-8.4 8.4"/>`,
  Hindu:'<text x="12" y="16.8" font-size="13" text-anchor="middle" fill="#fff">ॐ</text>',
  Jewish:`<path ${S} stroke-width="1.7" d="M12 5.4l5.6 9.8H6.4zM12 18.6L6.4 8.8h11.2z"/>`,
  Muslim:'<path fill="#fff" d="M14.6 6.2a6.3 6.3 0 1 0 0 11.6 5.2 5.2 0 1 1 0-11.6zM16.4 9.4l.8 1.8 2 .2-1.5 1.3.4 1.9-1.7-1-1.7 1 .4-1.9-1.5-1.3 2-.2z"/>',
  Shinto:`<path ${S} stroke-width="2" d="M6 7.5h12M7.5 11h9M8.8 7.5V18M15.2 7.5V18"/>`,
  Interfaith:`<circle cx="9.6" cy="12" r="4" ${S} stroke-width="1.8"/><circle cx="14.4" cy="12" r="4" ${S} stroke-width="1.8"/>`,
  "Baha'i":`<path ${S} stroke-width="1.7" d="M12 5.5v13M6.4 8.8l11.2 6.4M17.6 8.8L6.4 15.2"/>`,
  Other:'<circle cx="12" cy="12" r="3.4" fill="#fff"/>'};
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, m => `&#${m.charCodeAt(0)};`);
const family = c => c.split(' – ')[0];
const color = c => CAT_COLOR[c] || FAMILY_COLOR[family(c)];
const icon = c => `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${color(c)}" stroke="#fff" stroke-width="1.4"/>${GLYPH[family(c)] || cross}</svg>`;
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f’'.]/g, '').toLowerCase();

const map = L.map('map', {zoomControl:false}).setView([37.76, -122.443], 12);
L.control.zoom({position:'bottomright'}).addTo(map);
L.control.scale().addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, className:'tiles',
  attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);

// Places that share an address sit in a small ring so each pin can be clicked.
const size = () => map.getZoom() < 13 ? 17 : map.getZoom() < 15 ? 23 : 30;
const makeIcon = p => L.divIcon({className:'pin', html:icon(p.c), iconSize:[size(), size()]});
let groups = {};
const addPins = () => { groups = {}; PLACES.forEach((p, i) => { p.i = i; p.s = fold([p.n, p.a, p.c, p.k, p.h || ''].join(' ')); if (p.g) (groups[p.g] ||= []).push(p); });
for (const g of Object.values(groups)) g.forEach((p, j) => {
  let [lat, lng] = p.g;
  if (g.length > 1) { const a = 2 * Math.PI * j / g.length; lat += Math.sin(a) * 9e-5; lng += Math.cos(a) * 1.14e-4; }
  p.m = L.marker([lat, lng], {icon:makeIcon(p), title:p.n, alt:p.n, keyboard:false, riseOnHover:true}).bindPopup(m => { m.getPopup().options.maxHeight = popHeight(); return card(p); }, {maxWidth:310, minWidth:Math.min(290, innerWidth - 80), autoPanPadding:[16, 16]});
}); };
const popHeight = () => Math.max(180, map.getSize().y - 80);
map.on('popupopen popupclose', e => $('map').parentNode.classList.toggle('reading', e.type === 'popupopen'));
let last = size();
map.on('zoomend', () => { if (size() !== last) { last = size(); PLACES.forEach(p => p.m && p.m.setIcon(makeIcon(p))); } });

function short(u) {
  let s = u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  try { s = decodeURIComponent(s); } catch {}
  return s.length > 48 ? s.slice(0, 46) + '…' : s;
}
function card(p) {
  const el = document.createElement('div');
  const url = u => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(short(u))}</a>`;
  const rows = [['Address', esc(p.a)], ['Phone', (p.p || []).map(x => `<a href="tel:+1${x.replace(/\D/g, '')}">${esc(x)}</a>`).join('<br>')],
    ['Website', (p.w || []).map(url).join('<br>')], ['Email', (p.e || []).map(x => `<a href="mailto:${esc(x)}">${esc(x)}</a>`).join('<br>')],
    [p.yw === 'building' ? 'Building' : 'Founded', p.y ? esc(p.y) + (p.ys ? ` (<a href="${esc(p.ys)}" target="_blank" rel="noopener">source</a>)` : '') : ''], ['Neighborhood', esc(p.h || '')], ['District', esc(p.d || '')], ['Zip code', esc(p.z || '')]];
  const near = p.g ? groups[p.g].filter(x => x !== p) : [];
  el.innerHTML = `<h3 tabindex="-1">${esc(p.n)}</h3><div class="kind">${esc(p.k)}</div>` +
    (p.f ? `<a href="${esc(p.l || p.f)}" target="_blank" rel="noopener"><img class="photo" src="${esc(p.f)}" alt="Photo of ${esc(p.n)}"></a>` : '') +
    `<dl>${rows.filter(r => r[1]).map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>` +
    (near.length ? `<div class="also">Also at this address:${near.map(x => `<button class="link" data-i="${x.i}">${esc(x.n)}</button>`).join('')}</div>` : '') +
    `<p>${p.g ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.a)}" target="_blank" rel="noopener">Directions</a>` : ''}</p><button class="fix">Report a correction</button>`;
  const img = el.querySelector('.photo'); if (img) img.onerror = () => img.parentNode.remove();
  el.querySelector('.fix').onclick = () => openReport(p);
  el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => show(PLACES[b.dataset.i]));
  return el;
}
let opener = null;
function show(p) {
  clearTimeout(typing);
  if ($('panel').contains(document.activeElement)) opener = document.activeElement;
  if (matchMedia('(max-width:760px)').matches) shut(true);
  if (!p.g) { L.popup({maxWidth:310, maxHeight:popHeight(), className:'notip'}).setLatLng(map.getCenter()).setContent(card(p)).openOn(map); focusCard(); return; }
  if (!map.hasLayer(p.m)) p.m.addTo(map);
  map.setView(p.m.getLatLng(), Math.max(map.getZoom(), 16), {animate:false}); p.m.openPopup(); focusCard();
}
const focusCard = () => document.querySelector('.leaflet-popup-content h3')?.focus({preventScroll:true});
map.on('popupclose', e => {
  const p = e.popup._source && PLACES.find(x => x.m === e.popup._source);
  if (p && !shown.includes(p)) setTimeout(() => { if (!p.m.isPopupOpen()) p.m.remove(); });
  if (e.popup.getElement()?.contains(document.activeElement)) setTimeout(() => { if (!document.querySelector('.leaflet-popup-content h3:focus') && opener?.isConnected) opener.focus(); });
});

// Categories: churches A to Z, then other religions A to Z, with Other last.
let cats = [], fams = [], counts = {}; const on = new Set();
function countCats() { const had = new Set(cats); counts = {}; PLACES.forEach(p => counts[p.c] = (counts[p.c] || 0) + 1);
  cats = Object.keys(counts).sort((a, b) => a.localeCompare(b)); fams = [...new Set(cats.map(family))]; cats.forEach(c => { if (!had.has(c)) on.add(c); }); }
const open = new Set(['Evangelical']);
function drawCats() {
  const line = (c, label) => `<div class="cat"><label><input type="checkbox" data-c="${esc(c)}" ${on.has(c) ? 'checked' : ''}>${icon(c)}<span>${esc(label)}</span><span class="num">${counts[c]}</span></label><button class="link only" data-only="${esc(c)}" aria-label="Show only ${esc(c)}">Only</button></div>`;
  const fam = f => {
    const ks = cats.filter(c => family(c) === f);
    if (ks.length === 1) return line(ks[0], ks[0]);
    const n = ks.reduce((t, c) => t + counts[c], 0);
    return `<div class="cat fam"><label><input type="checkbox" data-f="${esc(f)}" ${ks.every(c => on.has(c)) ? 'checked' : ''}><span>All ${esc(f)}</span><span class="num">${n}</span></label><button class="link only" data-onlyf="${esc(f)}" aria-label="Show only ${esc(f)}">Only</button></div>
      <div class="kids"><button class="exp" data-x="${esc(f)}" aria-expanded="${open.has(f)}">${open.has(f) ? 'Hide' : 'Show'} ${ks.length} ${esc(f)} types</button>${open.has(f) ? ks.map(c => line(c, c === f ? f + ' (general)' : c.split(' – ')[1])).join('') : ''}</div>`;
  };
  $('cats').innerHTML = `<div class="sec">Churches</div>${fams.filter(f => !NON_CHURCH.includes(f)).map(fam).join('')}<div class="sec">Other religions and groups</div>${NON_CHURCH.filter(f => fams.includes(f)).map(fam).join('')}`;
  $('cats').querySelectorAll('[data-f]').forEach(b => { const ks = cats.filter(c => family(c) === b.dataset.f); b.indeterminate = !b.checked && ks.some(c => on.has(c)); });
}
const setOnly = f => { on.clear(); cats.filter(f).forEach(c => on.add(c)); };
$('cats').addEventListener('change', e => { const d = e.target.dataset, t = e.target.checked;
  cats.filter(c => d.c ? c === d.c : family(c) === d.f).forEach(c => t ? on.add(c) : on.delete(c)); refresh(d.c ? `[data-c="${CSS.escape(d.c)}"]` : `[data-f="${CSS.escape(d.f)}"]`); });
$('cats').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.x) { open.has(d.x) ? open.delete(d.x) : open.add(d.x); drawCats(); $('cats').querySelector(`[data-x="${CSS.escape(d.x)}"]`).focus(); return; }
  if (d.only) { setOnly(c => c === d.only); refresh(`[data-only="${CSS.escape(d.only)}"]`); } else if (d.onlyf) { setOnly(c => family(c) === d.onlyf); refresh(`[data-onlyf="${CSS.escape(d.onlyf)}"]`); } });
$('all').onclick = () => { setOnly(() => true); refresh(); };
$('none').onclick = () => { on.clear(); refresh(); };

// Areas
const fill = (id, key, all, name = x => x) => { const was = $(id).value, v = [...new Set(PLACES.map(p => p[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', {numeric:true}));
  $(id).innerHTML = `<option value="">${all}</option>` + v.map(x => `<option value="${esc(x)}">${esc(name(x))}</option>`).join(''); if (v.includes(was)) $(id).value = was; };
const fillAreas = () => { fill('fd', 'd', 'All districts', x => 'District ' + x); fill('fh', 'h', 'All neighborhoods'); fill('fz', 'z', 'All zip codes'); };
let lines, hi;
function drawLines() {
  if (lines) lines.remove(); lines = null; const k = $('lines').value; if (!k) return;
  lines = L.layerGroup(BOUNDS[k].map(([n, g]) => L.geoJSON(g, {interactive:false, style:{color:'#5e35b1', weight:2, fillOpacity:.03}})
    .bindTooltip(k === 'd' ? 'District ' + n : n, {permanent:true, direction:'center', className:'area-label' + (k === 'h' ? ' small' : '')}))).addTo(map);
}
$('lines').onchange = drawLines;
const far = () => $('map').classList.toggle('far', map.getZoom() < 13);
map.on('zoomend', far); far();
function drawArea(zoom) {
  if (hi) hi.remove(); hi = null; const shapes = [];
  for (const [id, k] of [['fd', 'd'], ['fz', 'z']]) { const b = $(id).value && BOUNDS[k].find(x => x[0] === $(id).value); if (b) shapes.push(L.geoJSON(b[1], {interactive:false, style:{color:'#c2185b', weight:3, fillOpacity:.06}})); }
  if (shapes.length) hi = L.featureGroup(shapes).addTo(map);
  if (!zoom) return;
  const pts = PLACES.filter(p => p.g && inArea(p)).map(p => p.g);
  if (pts.length) map.fitBounds(L.latLngBounds(pts), {padding:[40, 40], maxZoom:16});
}
const inArea = p => (!$('fd').value || p.d === $('fd').value) && (!$('fh').value || p.h === $('fh').value) && (!$('fz').value || p.z === $('fz').value);
for (const id of ['fd', 'fh', 'fz']) $(id).onchange = () => { drawArea(true); refresh(); };

let shown = [], limit = 40;
function refresh(focus) {
  map.closePopup();
  const words = fold($('q').value).split(/\s+/).filter(Boolean);
  shown = PLACES.filter(p => { const ok = on.has(p.c) && inArea(p) && words.every(w => p.s.includes(w));
    if (p.m) { if (ok) { if (!map.hasLayer(p.m)) p.m.addTo(map); } else if (map.hasLayer(p.m)) p.m.remove(); } return ok; });
  $('count').textContent = shown.length === 1 ? '1 place' : `${shown.length} places`;
  limit = 40; drawList(); drawCats(); if (focus) $('cats').querySelector(focus)?.focus();
}
function drawList() {
  $('listhead').textContent = `Places shown (${shown.length})`;
  $('list').innerHTML = shown.slice(0, limit).map(p => `<li><button data-i="${p.i}">${esc(p.n)}<small>${esc(p.a.replace(/, San Francisco, CA/, ''))}${p.g ? '' : '. Not on the map'}</small></button></li>`).join('') || '<li>No places match. Try another category or area.</li>';
  $('more').hidden = shown.length <= limit;
}
$('more').onclick = () => { limit += 100; drawList(); };
$('list').onclick = e => { const b = e.target.closest('button'); if (b) show(PLACES[b.dataset.i]); };
// Searching zooms to the matching pins. One match also opens. Enter opens the first match.
let typing, zoomed = false;
$('q').oninput = () => { refresh(); clearTimeout(typing); typing = setTimeout(zoomToSearch, 350); };
function zoomToSearch() {
  if ($('q').value.trim().length < 3) { if (zoomed) { zoomed = false; map.setView([37.76, -122.443], 12); } return; }
  const hits = shown.filter(p => p.g); if (!hits.length) return; zoomed = true;
  if (hits.length === 1) { map.setView(hits[0].m.getLatLng(), 17); if (!matchMedia('(max-width:760px)').matches) hits[0].m.openPopup(); }
  else map.fitBounds(L.latLngBounds(hits.map(p => p.g)), {padding:[40, 40], maxZoom:17});
}
$('q').onkeydown = e => { if (e.key !== 'Enter' || !$('q').value.trim() || !shown.length) return; clearTimeout(typing); zoomed = true;
  const w = fold($('q').value.trim()), p = shown.find(x => fold(x.n).startsWith(w)) || shown.find(x => fold(x.n).includes(w)) || shown[0]; if (p.g) map.setView(p.g, 17, {animate:false}); show(p); };
function shut(v) { $('panel').classList.toggle('shut', v); $('toggle').textContent = v ? 'Search and filters' : 'Hide filters'; $('toggle').setAttribute('aria-expanded', !v); map.invalidateSize(); }
$('toggle').onclick = () => shut(!$('panel').classList.contains('shut'));

// Reports
$('addr').textContent = REPORT_EMAIL;
$('about').onclick = () => $('aboutbox').showModal();
$('rmsg').oninput = () => $('rmsg').setCustomValidity($('rmsg').value.trim() ? '' : 'Please add some details.');
function openReport(p) { $('rtype').selectedIndex = 0; $('rplace').value = p ? `${p.n}, ${p.a}` : ''; $('rstat').textContent = ''; $('rmsg').value = ''; $('rmsg').setCustomValidity(''); $('reportbox').showModal(); $('rmsg').focus(); }
$('report').onclick = () => openReport();
$('rclose').onclick = () => $('reportbox').close();
const subject = () => `Religious places map: ${$('rtype').value}`;
const body = () => `${$('rtype').value}\nPlace: ${$('rplace').value}\n\n${$('rmsg').value}`;
const email = () => { location.href = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(subject())}&body=${encodeURIComponent(body())}`;
  $('rstat').textContent = 'Your email app should open. If it doesn’t, use Gmail or copy the message.'; };
$('rform').onsubmit = async e => { e.preventDefault(); if (!Sheet.on) return email(); const b = $('rsend'); b.disabled = true; $('rstat').textContent = 'Sending';
  try { await Sheet.report({type:$('rtype').value, place:$('rplace').value, details:$('rmsg').value, website:$('rweb').value}); $('rmsg').value = ''; $('rstat').textContent = 'Thank you. Your correction was sent.'; }
  catch { $('rstat').textContent = `That didn’t send. Please email ${REPORT_EMAIL} instead.`; } b.disabled = false; };
if (Sheet.on) { $('rsend').textContent = 'Send correction'; $('rhint').textContent = `This goes to YWAM San Francisco. You can also email ${REPORT_EMAIL}.`; $('copy').hidden = true; }
$('gmail').onclick = () => { if ($('rform').reportValidity()) window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${REPORT_EMAIL}&su=${encodeURIComponent(subject())}&body=${encodeURIComponent(body())}`, '_blank', 'noopener'); };
$('copy').onclick = async () => { if (!$('rform').reportValidity()) return;
  try { await navigator.clipboard.writeText(`To: ${REPORT_EMAIL}\nSubject: ${subject()}\n\n${body()}`); $('rstat').textContent = 'Copied. Paste it into an email.'; } catch { $('rstat').textContent = `Couldn’t copy. Please email ${REPORT_EMAIL}.`; } };

if (matchMedia('(max-width:760px)').matches) shut(true);
const draw = () => { addPins(); countCats(); fillAreas(); refresh(); };
draw();
const asked = new URLSearchParams(location.search).get('report'); if (asked) openReport(PLACES.find(p => p.n === asked) || {n:asked, a:'San Francisco'});

// Bring in any changes made in the spreadsheet, once no place card is being read
Sheet.live().then(list => { if (!list) return;
  const apply = () => { PLACES.forEach(p => p.m && p.m.remove()); window.PLACES = list; draw(); };
  document.querySelector('.leaflet-popup') ? map.once('popupclose', () => setTimeout(apply, 50)) : apply(); });
