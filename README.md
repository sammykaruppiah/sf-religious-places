# Religious Places of San Francisco

A public map of churches, temples, synagogues, mosques and other religious places in San Francisco, by YWAM San Francisco.

- `data.js` holds the listings, one place per line. The field key is at the top of `app.js`.
- `app.js`, `style.css` and `index.html` are the page. There is no build step.
- The address that receives corrections is `REPORT_EMAIL` at the top of `app.js`.

Street map © OpenStreetMap contributors. Boundary lines and address points: DataSF. Map library: Leaflet (BSD-2-Clause).

## Founding dates

Dates come from the spreadsheet. Where it had none, some were found online; those listings carry `ys`, the page that states the date. `yw: "building"` marks a date for the building only. A date typed in the spreadsheet replaces a researched one.

## 3D version

`3D/` is a 3D model of the city that reads the same `data.js`. It draws with WebGPU and falls back to WebGL2.

- `scene.js` is the city, light, fog and quality levels. `main.js` is the page. `audio.js` is the bells and city sound.
- `landmarks.json` lists the landmark models, described by `landmarks.schema.json`. `landmarks.js` loads them. To replace a model with a better one, put the `.glb` files in `landmarks/`, then update its entry and attribution. The four there now are simplified models, not scans.
- `city.bin.gz` holds every building footprint, height and year built. Buildings with no recorded year use the typical year of their block. The city has no data here on demolished buildings, so History shows only those still standing.
- `engine/` is three.js 0.188, bundled.
- Add `?stats` to the address for frame numbers, `?webgl` to force WebGL2, or `?quality=low`, `medium` or `ultra`.

Terrain: Mapzen terrain tiles (USGS). Buildings, streets and parks: DataSF. Years built: San Francisco Assessor. 3D engine: three.js (MIT, see `3D/three-LICENSE.txt`). Typeface: Overpass (SIL OFL).

## Spreadsheet

`sheet.js` checks the spreadsheet for changes when `SHEET_URL` is set, and falls back to `data.js`.
