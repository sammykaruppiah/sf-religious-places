// Keeps the site in step with the spreadsheet. data.js holds the last published copy, so the page opens at once.
// When SHEET_URL is set, the page then asks the sheet's script for the current Open rows and tidies them the same way.
(function (root) {
  const SHEET_URL = '';

  const E = 'Evangelical – ', M = 'Mainline – ', O = 'Orthodox – ', X = 'Other – ';
  const SAME = /^(buddhist|bahai|baha'i|hindu|interfaith|jewish|muslim|shinto)/;
  const RULES = [[/^anglican/, 'Anglican'], [SAME, null], [/bookstore/, X + 'Christian Bookstore'], [/training inst/, X + 'Training Institute'], [/campus min/, X + 'Campus Ministry'],
    [/catholic/, 'Roman Catholic'], [/salvation/, 'Salvation Army'], [/non.?denom/, 'Non-denominational'], [/^christian$|^chinese \(/, 'Christian (general)'], [/^reformed/, 'Reformed'],
    [/holiness/, E + 'Holiness'], [/^methodist/, M + 'Methodist'], [/^presby/, M + 'Presbyterian'], [/^lutheran/, M + 'Lutheran'], [/^evangelical$/, 'Evangelical'], [/^mainline$/, 'Mainline'], [/^orthodox$/, 'Orthodox'],
    [/^evan.*four ?square/, E + 'Foursquare'], [/^evan.*\bame\b/, E + 'AME'], [/^evan.*armenian/, E + 'Armenian Evangelical'], [/^evan.*assembl/, E + 'Assemblies of God'],
    [/^evan.*baptist.*sbc/, E + 'Baptist (Southern Baptist)'], [/^evan.*baptist/, E + 'Baptist'], [/^evan.*cogic/, E + 'Church of God in Christ (COGIC)'], [/christian methodist episc/, E + 'Christian Methodist Episcopal'],
    [/christian reformed/, E + 'Christian Reformed'], [/missionary alliance/, E + 'Christian & Missionary Alliance'], [/^evan.*church of christ/, E + 'Church of Christ'], [/covenant/, E + 'Evangelical Covenant'],
    [/evangelical free/, E + 'Evangelical Free'], [/^evan.*lutheran/, E + 'Lutheran (Missouri Synod)'], [/mennonite/, E + 'Mennonite'], [/^evan.*methodist/, E + 'Free Methodist'], [/nazarene/, E + 'Nazarene'],
    [/spanish pentecostal/, E + 'Spanish Pentecostal'], [/spanish evang/, E + 'Spanish Evangelical'], [/^evan.*pentecostal/, E + 'Pentecostal'], [/^evan.*pres[by]/, E + 'Presbyterian'],
    [/reformed church in am/, E + 'Reformed Church in America'], [/seventh/, E + 'Seventh-day Adventist'], [/^mainline.*baptist/, M + 'Baptist (American Baptist)'], [/congregational/, M + 'Congregational'],
    [/disciples/, M + 'Disciples of Christ'], [/episcopal/, M + 'Episcopal'], [/friends/, M + 'Friends (Quakers)'], [/^mainline.*lutheran/, M + 'Lutheran'], [/^mainline.*methodist/, M + 'Methodist'], [/molokan/, M + 'Molokan'],
    [/national council/, M + 'Swedenborgian'], [/^mainline.*presb/, M + 'Presbyterian'], [/united church of christ/, M + 'United Church of Christ'], [/african orth/, O + 'African Orthodox'], [/antioch/, O + 'Antiochian'],
    [/armenian ap/, O + 'Armenian Apostolic'], [/assyrian/, O + 'Assyrian Church of the East'], [/eritrean/, O + 'Eritrean'], [/ethiopian/, O + 'Ethiopian'], [/greek/, O + 'Greek'], [/church in america/, O + 'Orthodox Church in America'],
    [/russian/, O + 'Russian'], [/serbian/, O + 'Serbian'], [/ukrain/, O + 'Ukrainian'], [/christian scien/, X + 'Christian Science'], [/iglesia ni/, X + 'Iglesia ni Cristo'], [/jehovah/, X + "Jehovah's Witnesses"],
    [/masonic/, X + 'Masonic'], [/mormon|latter/, X + 'Latter-day Saints (Mormon)'], [/oneness/, X + 'Oneness Pentecostal'], [/scientology/, X + 'Scientology'], [/unitarian/, X + 'Unitarian'], [/^other$/, X + 'General'],
    [/^evan/, 'Evangelical'], [/^mainline/, 'Mainline'], [/^orthodox/, 'Orthodox']];
  function category(c) {
    c = c.replace(/^[ `]+|[ `]+$/g, ''); const l = c.toLowerCase();
    for (const [re, v] of RULES) if (re.test(l)) {
      if (v !== null) return v;
      const w = SAME.exec(l)[0], f = w.startsWith('baha') ? "Baha'i" : w[0].toUpperCase() + w.slice(1);
      return f + (l.includes('taoist') ? ' – Taoist' : l.includes('perfect') ? ' – Perfect Liberty' : '');
    }
    return X + (c || 'General');
  }
  const HOOD = {'mission':'Mission', 'mission dolores':'Mission Dolores', 'bay view':'Bayview Hunters Point', 'bay view hunters point':'Bayview Hunters Point', 'bayview':'Bayview Hunters Point', 'bayview / silver terrace':'Bayview Hunters Point', 'nopa':'NoPa', 'soma':'SoMa',
    'sunset':'Sunset (Outer)', 'outer sunset':'Sunset (Outer)', 'inner sunset':'Sunset (Inner)', 'outer richmond':'Richmond (Outer)', 'richmond':'Richmond (Outer)', 'richmond (outer) little russia':'Richmond (Outer)', 'west portal':'West Portal', 'forest hills':'Forest Hill',
    'nob hill (lower)':'Nob Hill', 'lower pacific heights':'Pacific Heights (Lower)', 'lakeshore (sfsu)':'Lakeshore', 'excelsior / crocker-amazon':'Excelsior', 'outer mission / balboa park':'Mission (Outer)', 'civic center / tenderloin':'Tenderloin',
    'french quarter (belden place)':'Financial District', 'haight (lower)':'Haight (Lower)'};
  const TYPOS = [['Missiouri', 'Missouri'], ['Presybeterian', 'Presbyterian'], ['Antiochan', 'Antiochian'], ['ECLA', 'ELCA'], ['Isalmic', 'Islamic'], ['pentacost', 'Pentecost'], ['Pentacost', 'Pentecost']];
  const spell = s => TYPOS.reduce((t, [a, b]) => t.split(a).join(b), s);
  const tidy = v => String(v ?? '').replace(/[\s\u200e\u202c]+/g, ' ').trim();
  const phones = p => p.split(/[;,]/).map(x => x.replace(/\D/g, '').slice(-10)).filter(d => d.length === 10).map(d => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`);
  const sites = w => { const m = /\(([\w.-]+\.\w+)\)$/.exec(w); return (m ? m[1] : w).split(/[;\s]+/).filter(x => x.includes('.')).map(x => /^https?:\/\//i.test(x) ? x : 'http://' + x); };
  const mails = m => m.split(/[;,\s]+/).map(x => x.replace(/^mailto:|[\u200b-\u200f\u202a-\u202e\ufeff]/g, '').replace(/^\.+|\.+$/g, '')).filter(x => /^[^@\s]+@[^@\s]+\.\w+$/.test(x));
  function drive(u) { const m = /drive\.google/.test(u) && /(?:id=|\/d\/)([\w-]+)/.exec(u); if (!m) return ''; const k = /resourcekey=([\w-]+)/.exec(u); return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800${k ? '&resourcekey=' + k[1] : ''}`; }

  // One sheet row (the script's column order) to one listing, before the lookups
  function row(r) {
    const [d, y, n, k, a, z, p, h, w, e, photo] = r.map(tidy);
    return {n:spell(n.replace(/\s*https?:\/\/\S+/g, '')), c:category(k), k:spell(k.replace(/^[ `]+|[ `]+$/g, '')),
      a:a.replace(/^(\d+) (street|st),/i, '$1 California Street,').replace(/\bCA (\d{5})(-\d{4})?$/, 'CA $1') || 'No address listed', z:z.slice(0, 5), d:d.split('.')[0], h:HOOD[h.toLowerCase()] || h.split(' / ')[0],
      y:spell(y.replace(/\.0$/, '')), p:phones(p), w:!w && e.startsWith('http') ? [e] : sites(w), e:mails(e), f:drive(photo), l:/^https:\/\/www\.flickr\.com\//.test(photo) ? photo : '', g:null};
  }
  const sortKey = o => o.n.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase() || 'zz';
  const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
  // known: {g:{address:[lat,lng]}, f:{photo page:image}, fix:{'name|address':{field:[sheet value, checked value]}}}
  // A checked value is used only while the sheet still says what it said when it was checked. Edit the cell and your edit wins.
  function build(rows, known) {
    const list = rows.map(r => {
      const o = row(r), fix = known.fix[o.n + '|' + o.a] || {}; if (!o.f && o.l) o.f = known.f[o.l] || ''; if (o.a in known.g) o.g = known.g[o.a]; o.d ||= known.d?.[o.a] || '';
      for (const k in fix) if (same(o[k], fix[k][0])) o[k] = fix[k][1];
      if (fix.ys && o.y !== fix.y[1]) { delete o.ys; delete o.yw; } // the source belongs to the researched year only
      return o;
    }).filter(o => o.n);
    return list.map((o, i) => [sortKey(o), i, o]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]).map(x => x[2]);
  }
  const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v && v.length !== 0));

  // New addresses are placed with the city's own address file
  const TYPE = {STREET:'ST', AVENUE:'AVE', AV:'AVE', BOULEVARD:'BLVD', DRIVE:'DR', ROAD:'RD', COURT:'CT', PLACE:'PL', LANE:'LN', TERRACE:'TER', CIRCLE:'CIR', ALLEY:'ALY', HIGHWAY:'HWY', PLAZA:'PLZ', SQUARE:'SQ'};
  const NTH = {FIRST:'01ST', SECOND:'02ND', THIRD:'03RD', FOURTH:'04TH', FIFTH:'05TH', SIXTH:'06TH', SEVENTH:'07TH', EIGHTH:'08TH', NINTH:'09TH', TENTH:'10TH', ELEVENTH:'11TH', TWELFTH:'12TH', THIRTEENTH:'13TH', FOURTEENTH:'14TH', FIFTEENTH:'15TH', SIXTEENTH:'16TH', SEVENTEENTH:'17TH', EIGHTEENTH:'18TH', NINETEENTH:'19TH', TWENTIETH:'20TH'};
  function street(a) {
    const m = /^(\d+)\S*\s+(.+)$/.exec(a.split(',')[0].toUpperCase().replace(/[.'’]/g, '').replace(/\s*(#|\b(APT|SUITE|STE|UNIT|FL|FLOOR)\b).*$/, '').trim()); if (!m) return null;
    const t = m[2].split(/\s+/).map(x => NTH[x] || x.replace(/^(\d)(ST|ND|RD|TH)$/, '0$1$2')); const end = t.at(-1), type = t.length > 1 ? TYPE[end] || (Object.values(TYPE).includes(end) || end === 'WAY' ? end : '') : '';
    return {no:+m[1], name:(type ? t.slice(0, -1) : t).join(' '), type};
  }
  async function getJSON(u, opt, ms = 12000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, {...opt, signal:c.signal}); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); } }
  async function locate(a) {
    const s = street(a); if (!s) return null; const q = v => v.replace(/'/g, "''");
    const where = `street_name='${q(s.name)}'${s.type ? ` AND street_type='${q(s.type)}'` : ''} AND address_number::number between ${s.no - 20} and ${s.no + 20}`;
    const r = await getJSON('https://data.sf.gov/resource/3mea-di5p.json?' + new URLSearchParams({$select:'address_number,latitude,longitude,supervisor', $where:where, $limit:200}));
    const b = r.map(x => [Math.abs(x.address_number - s.no) + ((x.address_number - s.no) % 2 ? 8 : 0), x]).sort((m, n) => m[0] - n[0])[0]?.[1];
    return b ? {g:[+(+b.latitude).toFixed(6), +(+b.longitude).toFixed(6)], d:b.supervisor} : null;
  }

  const store = {get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }};
  let known, published, before, wait;
  function start() {
    published = JSON.stringify(root.PLACES); known = {g:{}, d:{}, f:{}, fix:root.FIXES || {}};
    for (const p of root.PLACES) { known.g[p.a] = p.g || null; if (p.d) known.d[p.a] = p.d; if (p.l) known.f[p.l] = p.f || ''; }
    const c = store.get('places'); if (SHEET_URL && c && c.from === published.length && c.list?.length) root.PLACES = c.list; // last copy this browser saw
    before = JSON.stringify(root.PLACES);
  }
  async function fetchLive() {
    const res = await getJSON(SHEET_URL);
    if (!Array.isArray(res.rows) || res.rows.length < 50) throw new Error('Unexpected sheet reply');
    const list = build(res.rows, known), found = store.get('found') || {};
    const jobs = []; for (const o of list) {
      if (!(o.a in known.g) && o.a !== 'No address listed') jobs.push(async () => { const r = found[o.a] ||= await locate(o.a).catch(() => null); if (r) { o.g = r.g; o.d ||= r.d; } });
      if (o.l && !(o.l in known.f)) jobs.push(async () => { o.f = found[o.l] ||= (await getJSON(SHEET_URL + '?photo=' + encodeURIComponent(o.l)).catch(() => ({}))).photo || ''; }); }
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(j => j()));
    store.set('found', Object.fromEntries(Object.entries(found).filter(([, v]) => v)));
    const out = list.map(compact), now = JSON.stringify(out); store.set('places', {from:published.length, list:out});
    return now === before ? null : JSON.parse(now);
  }
  root.Sheet = {on:!!SHEET_URL, build, compact, street, locate,
    // Resolves to the new list, or null when nothing changed or the sheet can't be reached
    live:() => wait ||= SHEET_URL ? fetchLive().catch(e => { console.warn('Showing the last published list.', e); return null; }) : Promise.resolve(null),
    report:d => getJSON(SHEET_URL, {method:'POST', headers:{'Content-Type':'text/plain'}, body:JSON.stringify(d)}, 20000).then(r => { if (!r.ok) throw new Error(r.error); })};
  if (root.PLACES) start();
})(globalThis);
