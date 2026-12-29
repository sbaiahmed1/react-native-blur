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

The Chrome route is not new: `node probe/chrome-floor.mjs <probe url> <chrome executable>...` shows the same lens in Chrome 113, 130, 140 and 159, and in Chrome 159 on an Android 17 emulator.

Chrome also accepts an SVG document as the map and `objectBoundingBox` units, but one filter did not adapt when reused on an element of another size. The library draws one raster map per size.

## Running the browsers on this Mac

- Chrome: `chromium.launch({ channel: 'chrome' })`.
- Firefox: it cannot write to `~/Library/Application Support` from the sandbox. Launch it with `env: { HOME: dir, CFFIXED_USER_HOME: dir }`, where `dir` holds an empty `Library` folder.
- Playwright WebKit does not draw `backdrop-filter` in headless mode, and it is not Safari. Check Safari on an iOS simulator.

## Calibration

`calibrate/` measures how close the web glass is to native iOS glass: it captures the same scenes on an iOS simulator and in a browser and gives the difference as a number. The reference is the example app on a simulator. On this Mac that is iOS 27.3, not iOS 26.

```sh
cd scripts/web-glass
npm install
UDID=D172156A-549C-4F20-8ABC-9CA0C18FB006   # a booted simulator: xcrun simctl list devices booted
DATA=../../../react-native-blur-glass-data   # captures stay outside the repository

# 1. Native iOS. Builds the example app in Release (about 25 s once DerivedData is warm,
#    several minutes cold), installs it and opens each scene. About 5 minutes for the dev scenes.
node calibrate/capture-ios.mjs --udid $UDID --out $DATA/ios-27.3-sim/dev

# 2. The web glass in Chrome, and the 7.0.0 blur as the baseline. About a minute each.
node calibrate/capture-web.mjs --engine chromium --out $DATA/web/chromium-lens/dev
node calibrate/capture-web.mjs --engine chromium --draw before --out $DATA/web/chromium-before/dev

# 3. The numbers.
node calibrate/score.mjs --ref $DATA/ios-27.3-sim/dev --test $DATA/web/chromium-lens/dev --out lens.json
node calibrate/score.mjs --ref $DATA/ios-27.3-sim/dev --test $DATA/web/chromium-before/dev --out before.json

# Safari, on the same simulator. About 4 minutes.
node calibrate/capture-web-ios-safari.mjs --udid $UDID --out $DATA/web/safari-lens/dev
```

`node --test calibrate/test/` runs the harness's own tests. Jest does not: the root config leaves `scripts/web-glass` out.

### What the score is

`score.mjs` prints one line per scene and the means.

- `glass%`: the mean CIEDE2000 difference over the regions of the effects (every glass view and progressive blur, grown by 24 pt), as a percentage. A difference of 100 is 100%. `inside`, `rim` and `outside` split it: more than 12 pt inside an outline, the 12 pt along it, and the 24 pt around it.
- `scene%`: the same over the whole scene.
- `sigma`: for a progressive blur over the `edges` backdrop, the blur's Gaussian sigma in pt at 19 points along the fade, in both captures. It comes from an error function fitted to the profile of the edge. The JSON holds every reading with the tint's levels; the table shows the peak and `err`, the mean of |ln(test / reference)|. A reading marked `truncated` saw less than 2.75 sigma of the edge on each side and reads low.
- `noise floor`: the scenes named `bare-*` draw no effect. Their score is what the two capture paths differ by on their own. It is 0 here for iOS, Chrome, Firefox, WebKit and Safari.

`--heatmaps <dir>` writes the reference, the test and their difference side by side for each scene. `calibrate/inspect.mjs` enlarges a part of a capture or prints the colours along a line.

A mean difference per pixel favours a blur over a lens that puts sharp detail in the wrong place. On the grid backdrop the 7.0.0 blur scores about as well as a lens that is slightly off. Read the heat maps next to the number.

### Scenes

A scene is plain JSON, described in `example/src/calibrate/scene-spec.ts`: a backdrop, a colour scheme, glass views, glass containers and progressive blur views in an area of 390x600 pt. `CalibrateScene` draws it with the library's public components, between two magenta bars a cropper finds in a screenshot. Under the lower bar a strip shows a number as bits, so a capture script knows that the scene it asked for is on screen and that its backdrop has loaded. The script then has the bars and the strip hidden (`&markers=0`) and takes the picture where it found the scene, with nothing but the plain background of the scene's colour scheme around it.

- `example/src/calibrate/scenes.dev.json` is the dev list. `node calibrate/make-scenes.mjs` writes it, `node calibrate/make-backdrops.mjs` draws the six bundled backdrops.
- `--scenes <file.json>` captures another list, and `--only 'pill-*,card-clear-grid'` a part of one. Every scene goes to the app and to the page as `?spec=<base64url JSON>`, so a new scene needs no new build of the app: add `--skip-build --skip-install`.
- A scene can take its backdrop from a URL: `"backdrop": { "uri": "http://127.0.0.1:8805/name.png" }`, a PNG of 1170x1800 px. `node calibrate/serve-backdrops.mjs <dir> 8805` serves a folder without caching. The simulator reaches the Mac's `127.0.0.1`.
- Each capture folder holds `<id>.png` (1170x1800 px), `<id>.json` (the scene) and `manifest.json` (what drew it). `score.mjs` reads the scenes from the reference folder.

Every capture is compared with its backdrop file away from the effects. A scene that is blank, shows another image or shows a scaled or colour-shifted one fails.

### Trying a look

`--src <checkout>` draws with the library sources of another checkout or worktree. The scene components always come from this one.

`--look` lays values over `GLASS_LOOKS` before the first render, without touching a source file:

```sh
node calibrate/capture-web.mjs --engine chromium --out /tmp/try \
  --look '{"clear":{"blur":3,"optics":{"bezel":19,"depth":52}}}'
```

A script that fits a look can keep one browser open:

```js
import { openWebCapture } from './calibrate/capture-web.mjs';
import { scoreScene } from './calibrate/score.mjs';

const web = await openWebCapture({ engine: 'chromium', src: '/path/to/worktree' });
const { image, route } = await web.capture(scene, { look });   // scene: one entry of a scene list
const { glass, scene: whole, parts } = scoreScene(reference, image, scene); // reference: readPng() of the iOS capture
await web.close();
```

The page itself is `calibrate/web/`: `?scene=<id>` or `?spec=`, `&look=<base64url JSON>`, `&draw=before`.

### Limits

- Playwright's screenshots of Firefox and WebKit hold no `backdrop-filter`, with or without `--headed`. The capture says so (`backdrop-filter DOES NOT DRAW`) and the manifest records it. A glass route that does not use `backdrop-filter` is captured as drawn; blur views are not.
- Safari is captured on the simulator only. The page is opened once and takes its scenes from the script's server, since nothing can script Safari there.
- iOS glass repeats to the pixel from one run to the next in 60 of the 62 dev scenes. The other two differed in under 0.6% of their pixels, by at most 7 of 255.
- Glass and blur take on the colour of what lies around them: iOS regular glass changed with content 44 pt from its outline. That is why the markers are hidden before the picture is taken and why the scene lies on a plain background (`SURROUND_COLORS`). Regular glass flush with the scene's border then matches the same glass mid-scene to 1 of 255. A progressive blur of amount 80 (a sigma of 160 pt) differs by up to 6 of 255 there, since it reaches the edge of the screen itself.
- `yarn lint` and `yarn test` at the root also pick up every worktree under `.claude/worktrees`. With those left out, this checkout passes both.
