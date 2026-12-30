# Religious Places of San Francisco

A public map of churches, temples, synagogues, mosques and other religious places in San Francisco, by YWAM San Francisco.

- `data.js` holds the listings, one place per line. The field key is at the top of `app.js`.
- `app.js`, `style.css` and `index.html` are the page. There is no build step.
- The address that receives corrections is `REPORT_EMAIL` at the top of `app.js`.

Street map © OpenStreetMap contributors. Boundary lines and address points: DataSF. Map library: Leaflet (BSD-2-Clause).

## 3D version

`3D/` is a 3D model of the city that reads the same `data.js`. Terrain: Mapzen terrain tiles (USGS). Streets, parks and buildings: DataSF. 3D engine: three.js (MIT, see `3D/three-LICENSE.txt`). Typeface: Overpass (SIL OFL).

## Spreadsheet

`sheet.js` checks the spreadsheet for changes when `SHEET_URL` is set, and falls back to `data.js`.
