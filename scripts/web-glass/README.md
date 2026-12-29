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
| `backdrop-filter: url(#lens)` | Bends the live backdrop. | Parses, draws nothing. | Draws nothing, and drops the rest of the filter list with it. An SVG filter that only blurs does draw as a backdrop filter, so it is the `feImage` and `feDisplacementMap` that Firefox leaves out. |
| `filter: url(#lens)` on a copy of the backdrop | Works. | Works, with the limits below. This is the mirror route. | Works. This is the mirror route. |
| `background: -moz-element(#id)` + `filter` | No. | No. | Works: a live picture of another element, bent. The element cannot be an ancestor. |

Safari's limits on the lens filter:

- An `feImage` with `x`, `y`, `width` or `height` makes the whole filter draw nothing. Leave them off and set the filter region to the element (`x="0" y="0" width="100%" height="100%"`), so the map fills it.
- A `filterUnits="userSpaceOnUse"` region in px draws nothing either.
- The map must be a raster image. An SVG document as the map draws wrongly.
- `CSS.supports('backdrop-filter', 'url(#a)')` is true in all three engines, so it does not tell them apart.

The Chrome route is not new: `node probe/chrome-floor.mjs <probe url> <chrome executable>...` shows the same lens in Chrome 113, 130, 140 and 159, and in Chrome 159 on an Android 17 emulator.

Chrome also accepts an SVG document as the map and `objectBoundingBox` units, but one filter did not adapt when reused on an element of another size. The library draws one raster map per size.

## The mirror route (Safari and Firefox)

Where the lens cannot filter the backdrop, the glass keeps a live copy of what is painted behind it and runs the lens over the copy (`src/glassMirror.web.ts`, `src/glassMirrorTree.web.ts`). `node lab/serve.mjs 8813` serves the mirror lab, which sets up scenes from URL parameters and shows what the mirrors hold and how long frames take. The parameters are listed at the top of `lab/mirror-lab.tsx`.

Measured on 29 December 2026 in Safari 27.3 on an iPhone 17e simulator and in headless Firefox 162:

- Safari draws an element in a compositing layer of its own when it scrolls, has a 3D transform (react-native-web's ScrollView has `translateZ(0)`), or runs a CSS animation or transition. An SVG filter on an ancestor does not reach such a layer, and one such element in the copy leaves the whole copy unbent. `probe/mirror-chain.html?only=layerSelf,layerParent,layerChild` shows it. So in Safari a copy never scrolls by itself (`overflow: hidden`, scrolled from script), every transform is written out as its 2D matrix, and no copy animates: the mirror samples running animations from the originals.
- A CSS filter such as `hue-rotate()` does reach those layers, so it cannot tell whether a copy escapes the lens. The lab's `fx=invert` swaps in an SVG filter that can.
- Safari draws SVG filters on the CPU at the size of the filtered element, not at the size it has after a `transform`. The mirror is drawn smaller under a blur and scaled back up: two pixels per px of blur radius. Six pieces of clear glass over a scrolling scene took 50 ms a frame at full size and 17 ms at a third of it.
- In a filter chain, an SVG filter that follows a leading `blur()` is drawn a few px off in Safari. Keep a `url()` first.
- During a momentum scroll the copy trailed the page by about two frames, since the scroll event reaches the page after the compositor has moved. The copy is scrolled ahead by as far as the last two events moved, which brought the median offset from 13 to 3 device px at 3 to 10 device px a frame. Measured from a recording: `xcrun simctl io <udid> recordVideo --codec=h264 out.mov`, then the offset between the grid lines inside the glass and outside it in every frame.
- Firefox needs none of this. It draws a copy that scrolls and animates through the filter.
- Safari draws no copy at all while its `filter` names an SVG filter that is not in the page, where other engines draw the copy unfiltered. A lens that changes takes a new filter id, so the old filter stays in the page until the mirror has rendered with the new one. Without that, merged glass was empty on every frame its views moved.

Glass merged by a `LiquidGlassContainer` is one mirror for the whole shape, masked to its outline: the merged layer is drawn before the first view of the shape, so the mirror finds what is behind that view, and the shape's shadow and rim light come after it and are not copied. Measured on 29 December 2026 in Safari 27.3 on an iPhone 17e simulator, with other work running on the Mac, six 600 ms slides of three views together and apart:

| Views | Frames over 20 ms | Median frame |
| --- | --- | --- |
| Three 52 pt circles that never merge (`spacing` 0) | 1 of 219 | 17 ms |
| Three 52 pt circles, clear | 6 of 219 | 17 ms |
| Three 52 pt circles, regular | 7 of 220 | 17 ms |
| Three chips of 110 by 44 pt | 8 of 216 | 17 ms |
| Two cards of 160 by 200 pt | 15 of 213 | 17 ms |

The shape's shadow is cut out along the glass in pixels, on the canvas that holds the rim light, and the coarser shadow canvas around it is clipped to outside the box of the glass with a `clip-path`. A mask with the outline taken out of it (`mask-composite: exclude` over a full layer) would be simpler, but Safari drew the full layer at the size of the outline's box on a canvas added after the page had loaded, which left the shadow as a dark rectangle.

When a shape forms or falls apart its mirror is new, and for about two frames the glass is blurred but not bent. In headless Firefox 162 the same slides ran at a median of 8.3 ms a frame.

## Running the browsers on this Mac

- Chrome: `chromium.launch({ channel: 'chrome' })`.
- Firefox: it cannot write to `~/Library/Application Support` from the sandbox. Launch it with `env: { HOME: dir, CFFIXED_USER_HOME: dir }`, where `dir` holds an empty `Library` folder.
- Playwright's Firefox screenshot paints the page again without the compositor and leaves every `backdrop-filter` out, in a window too. `progressive/firefox.mjs` reads the compositor back over Marionette and shows them.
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

## Frame time

`perf/` times the frames while a page scrolls under three glass views: a title pill, a card and a tab bar over 8,700 px of mixed content. It draws them as the lens (`draw=lens` with `glassType=clear` or `regular`), as the blur 7.0.0 drew (`draw=before`) and not at all (`draw=none`), which gives the cost of the scene alone.

### On a phone

A mid-range phone settles the check, and this Mac cannot stand in for one. To run it there:

1. On this Mac, run `node scripts/web-glass/perf/run.mjs --serve` and open the address it prints in Chrome on the phone, on the same Wi-Fi.
2. Turn battery saver off, set the screen timeout to 2 minutes, tap **Run all** and leave the phone alone for 80 seconds.
3. Tap **Copy results** and send the text, or a screenshot of the table.

The page is one file, `dist/perf/index.html`, that loads nothing else, so any static host can serve it. Over https it keeps the screen on by itself and the copy button works. Over plain http the results appear as text to select. **Run all while I scroll by hand** records the same modes while a finger scrolls.

### What the page reports

The time between `requestAnimationFrame` callbacks: frames, mean, median, p95 and p99 in ms, and the share of frames over 16.7 ms and over 33.3 ms. A frame counts as over a budget when it is more than 10% over it (above 18.4 and 36.6 ms), because browsers round frame times and a steady 60 Hz reads 16, 17, 17 in Safari. **Run all** also gives the frames that missed a refresh of the screen, whatever its rate. The results are on the page, in `window.__perf` (with every frame) and in `document.title`, with the user agent.

| `scroll` | Who moves the content |
| --- | --- |
| `js` (default) | The page sets `scrollTop` on every frame from the clock, at `speed` px per second (1200). The distance is the same in every browser, and every frame passes through the main thread, so its cost is in the frame times too. |
| `smooth` | The browser, with `scrollTo({ behavior: 'smooth' })`, one screen at a time. |
| `hand` | A finger, or a script. The page only records, and counts the frames in which the content moved. |

Other parameters: `seconds` (5), `warmup` (0.5), `rounds` (3, for **Run all**), `copies` (the three views drawn that many times, one set over the other), `autostart=1`, `suite=1`, and `bare=1` for a script that calls `window.__perfRun()`.

### On this Mac

```sh
node perf/run.mjs                                   # headless Chrome and a Firefox window
node perf/run.mjs --src ../../.claude/worktrees/x   # the library sources of another checkout
node perf/run.mjs --browsers chrome-headed --window-position 60,40
node perf/run.mjs --copies 1,2,4,8,16 --scroll js --throttle 1 --modes before,lens-clear
node perf/run.mjs --report dist/perf-results/<file>.json
```

Each mode runs 5 times for 5 s, the modes in turn, at 390×844 and a scale factor of 3. Chrome runs with the CPU at full speed and slowed 4 times, with the `js` scroll and with a touch drag sent through the DevTools protocol, which Chrome scrolls on its compositor thread as it does a finger. The table gives the median run with the lowest and highest. Beside the frame times it gives, for Chrome, the CPU time per frame of the GPU process and of the renderer, from traces the CPU time per frame of each thread of the pipeline and the frames Chrome counts as shown and dropped, and in a window how busy the Mac's GPU was (the whole machine, from `ioreg`).

### Measured on 29 December 2026

An Apple M6 Mac, Chrome 159 and Firefox 162, the library at `f7c0c80`, `js` scroll, CPU at full speed. Other work ran on the Mac at the same time.

| Browser | Mode | p95 frame, ms | Frames that missed a refresh | CPU per frame, ms | GPU busy |
| --- | --- | --- | --- | --- | --- |
| Chrome, headless, 60 Hz | none | 16.67 | 0% | 0.46 GPU process, 0.64 renderer | |
| | before | 16.67 | 0% | 1.36, 0.57 | |
| | lens clear | 16.67 | 0% (0 to 0.3) | 2.09, 1.33 | |
| | lens regular | 16.67 | 0% (0 to 0.7) | 2.21, 1.26 | |
| Chrome, window, 120 Hz, 390×782 | none | 9.23 | 0% | 0.41, 0.56 | 9% |
| | before | 9.27 | 0% (0 to 0.5) | 1.76, 0.58 | 34% |
| | lens clear | 9.26 | 0% (0 to 0.3) | 2.43, 1.28 | 55% |
| | lens regular | 9.26 | 0% (0 to 0.2) | 2.52, 1.32 | 54% |
| Firefox, window, 120 Hz, 390×786 | none | 9.30 | 0% (0 to 0.2) | 1.84 all processes | 29% |
| | before | 9.32 | 0.2% (0 to 0.3) | 2.82 | 41% |
| | lens (draws the blur) | 9.32 | 0% (0 to 0.2) | 2.22 | 39% |

Every mode holds the screen's rate in every browser, at 60 Hz and at 120 Hz. In Chrome that is also so with the touch drag, with the main thread slowed 4 times, and in a 60 Hz window at the full 390×844 (p95 17.2 to 17.4 ms in every mode, GPU busy 10%, 21%, 36% and 38%). The frame times do not tell the modes apart here. The cost does: the lens takes about 1.5 times the CPU of the 7.0.0 blur in the GPU process and twice in the renderer. The traces place it on the renderer's compositor thread (0.8 ms per frame against 0.15) and on the display compositor's thread (0.75 against 0.4).

Drawing the three views several times finds the limit. In headless Chrome at 60 Hz the lens holds with 4 sets and misses frames from 8 (24 views), and the blur holds with 16 sets and misses from 32. In a 120 Hz window the lens holds with 4 sets and falls to 60 frames a second at 8, where the blur still holds. Each added set costs the lens about 2 ms of CPU per frame, most of it on those two threads, and the blur about 0.7 ms. Once frames are missed the frame times show it, so they do not hide a pipeline that cannot keep up.

### What these numbers do not show

- A phone. One M6 core does several times the work of a mid-range phone core, and its GPU is far stronger. Three lens views cost about 3.5 ms of CPU per frame here, the blur 2.1 and no glass 1.0, so the lens may not fit a 16.7 ms frame on a phone. Only the phone can tell.
- The GPU's own time per frame. Nothing here reads it. GPU busy is for the whole machine, and CPU time is what the browser spent asking for the work.
- Slowing the CPU 4 times slows the renderer's main thread only: in a trace its tasks took 2 to 3 times the CPU, and the compositor thread and the GPU process, where the lens runs, took no more.
- The scale factor in a window. Both browsers put the 390 px viewport on 780 px of this Mac's screen, so only headless Chrome is known to draw the glass at 3 times.
- The lens in Safari and Firefox, which draw the blur today. Safari was not measured.
- A picture Playwright takes of Firefox never shows a `backdrop-filter`, in a window either, although the window draws it. So Firefox has no pixel check here, and a window too short for the viewport is fitted (390×786 above), or the tab bar would be off the screen.

## How glass merges in a container

`src/glassUnion.ts` joins the glass views of a `LiquidGlassContainer` by closing the gaps between them with a disc: every gap and notch too narrow for the disc is filled, which leaves round fillets. The disc's radius is `MERGE_RADIUS` × `spacing`.

`node probe/merge-fit.mjs <captures folder>` scores a rule against iOS captures of two circles side by side (scenes `merge2-spacing<N>-grid`, with `bare-grid.png` next to them). It reads the outline of each group off the capture, and reports how far a rule's outline is from it and whether the rule joins the same groups with a bridge. On the iOS 27.3 simulator captures of 29 December 2026 (56 pt circles, gaps of 0, 8, 16 and 32 pt, spacings of 12, 24 and 40):

| Rule | Distance from the iOS outline, rms | Bridges |
| --- | --- | --- |
| No merging | 2.9 pt | Misses three. |
| Smooth minimum of the distances, radius 1.0 × spacing | 2.2 pt | As iOS. |
| Smooth minimum, radius 0.8 × spacing (its best) | 1.5 pt | As iOS. |
| Disc of 0.35 × spacing (in use) | 1.2 pt | As iOS. |
| Disc of 0.38 × spacing (the lowest distance) | 1.2 pt | Joins spacing 12 at gap 8, which iOS leaves apart. |

The outline can be read off a capture to about 1.1 pt: that is what groups too far apart to merge score against plain circles. So the distance does not tell 0.34 from 0.38, and the bridges do: 0.35 is the largest value that joins the same groups as iOS. The radius that fits each group best is about 0.35 of `spacing` at 12 and nearer 0.4 at 24 and 40, so the fillets iOS draws may grow a little faster than `spacing`. The groups scatter too much to fit a second number.

What iOS does and the rule reproduces:

- With `spacing` 0 nothing merges, not even views that touch.
- Two views closer than about 0.7 of `spacing` are pulled to a point toward each other before they join.
- The bridge between them has the height a round fillet leaves, not the wider one of a smooth minimum.

Only circles of one size were measured. Other shapes, and more than two views meeting at one place, follow the same rule unchecked.

## A blur after the lens filter thins out at the edge

In Chromium, `backdrop-filter: url(#lens) blur(10px)` blurs the lens filter's result with nothing around it, so the blur fades to the sharp backdrop over about 2.5 standard deviations from the edge of the element. `blur(10px)` alone, and `blur(10px) url(#lens)`, blur evenly up to the edge. A 52 px view of `regular` glass (10 px) shows the lines behind it almost sharp for that reason. The merged layer of a container is wider than its outline by that distance and masked, so merged glass is blurred evenly, and looks more frosted than the same views do apart.

