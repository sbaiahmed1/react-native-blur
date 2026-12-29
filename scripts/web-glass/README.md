# Web glass lab

Tools for building and measuring the web Liquid Glass (`src/LiquidGlassView.web.tsx` and the `src/glass*` modules). Nothing here ships in the package.

## Run the trial page

```sh
cd scripts/web-glass
npm install
node serve.mjs 8790   # rebuilds on change, serves http://localhost:8790
```

`node build.mjs` writes the page to `dist/`: `demo/main.tsx` bundled with the library's own web sources through react-native-web, plus the files in `page/`. `page/status.json` holds the results table, the open questions and the notes the page shows.

## What each browser engine can do

Measured on 29 December 2026 with `probe/routes.html` and `probe/safari-filter-attributes.html`. Run `node probe/run.mjs <url>` to repeat it in Playwright.

| Route | Chrome 159 | Safari 27.3 (iPhone simulator) | Firefox 162 |
| --- | --- | --- | --- |
| `backdrop-filter: url(#lens)` | Bends the live backdrop. | Parses, draws nothing. | Not measured in a window. Headless Firefox draws no `backdrop-filter` at all. |
| `filter: url(#lens)` on a copy of the backdrop | Works. | Works, with the limits below. | Works. |
| `background: -moz-element(#id)` + `filter` | No. | No. | Works: a live picture of another element, bent. The element cannot be an ancestor. |

Safari's limits on the lens filter:

- An `feImage` with `x`, `y`, `width` or `height` makes the whole filter draw nothing. Leave them off and set the filter region to the element (`x="0" y="0" width="100%" height="100%"`), so the map fills it.
- A `filterUnits="userSpaceOnUse"` region in px draws nothing either.
- The map must be a raster image. An SVG document as the map draws wrongly.
- `CSS.supports('backdrop-filter', 'url(#a)')` is true in all three engines, so it does not tell them apart.

Chrome also accepts an SVG document as the map and `objectBoundingBox` units, but one filter did not adapt when reused on an element of another size. The library draws one raster map per size.

## Running the browsers on this Mac

- Chrome: `chromium.launch({ channel: 'chrome' })`.
- Firefox: it cannot write to `~/Library/Application Support` from the sandbox. Launch it with `env: { HOME: dir, CFFIXED_USER_HOME: dir }`, where `dir` holds an empty `Library` folder.
- Playwright WebKit does not draw `backdrop-filter` in headless mode, and it is not Safari. Check Safari on an iOS simulator.
