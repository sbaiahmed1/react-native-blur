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

The shape's shadow is cut out along the glass in pixels, on the canvas that holds the rim light. The rest of it is a coarser canvas under that one, empty where the first one draws. A mask with the outline taken out of it (`mask-composite: exclude` over a full layer) would be simpler, but Safari drew the full layer at the size of the outline's box on a canvas added after the page had loaded, which left the shadow as a dark rectangle.

A container with a `spacing` draws every view through its group, so a shape that forms keeps the mirror of its first view. When a shape falls apart, each view that leaves it gets layers of its own with a new mirror, and for one frame its glass is not bent. Four slides in Safari 27.3 and in Firefox 162 showed that frame twice, once at each parting, in 317 and 632 painted frames. To remove it, the mirror would have to tell the group when it is live, and the group would keep the old shape drawn until then. In headless Firefox 162 the same slides ran at a median of 8.3 ms a frame. A new mirror now copies the backdrop before its first paint: a glass showed its stand-in for its first one or two frames in Playwright's Firefox and WebKit, and for none after. A parting takes the same path, and was not counted again.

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

`--look` lays values over `GLASS_LOOKS` before the first render, without touching a source file. `GLASS_LOOKS` holds one look per glass type and colour scheme, and a patch has the same shape: the page refuses one that names a key the looks do not have, such as the `{"clear":{"blur":3}}` of before the looks were split by scheme.

```sh
node calibrate/capture-web.mjs --engine chromium --out /tmp/try \
  --look '{"clear":{"light":{"blur":{"thin":2,"thick":2},"optics":{"depth":40}}}}'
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

### Fitting a look

```sh
node calibrate/fit.mjs --ref $DATA/ios-27.3-sim/dev --out fit.json
node calibrate/fit.mjs --ref $DATA/ios-27.3-sim/dev --group regular-light --rounds 3
```

`fit.mjs` draws the dev scenes in Chrome with one value changed at a time and keeps a change that brings the mean `glass%` closer to iOS, one glass type and colour scheme after the other. It prints the values, which go into `src/glassLook.ts` by hand, and a `--start` argument to go on from them.

It fits how strong the rim light, the hairline and the shadow are, and the blur within the bounds a probe gave. It does not fit the lens, the tone, the frost's sharp share or the tint rule: those are measured (see [What iOS glass does](#what-ios-glass-does)), and a mean difference per pixel would trade them for blur.

Nine dev scenes are held out (`HELD_OUT` in the script): small shapes, tints, the dark scheme, unequal corners and two container scenes. The fit never draws them to decide anything, and reports their score before and after next to the fitted scenes'. They are blind to the fit only. Whoever changes the model sees their rows too, and one of them (unequal corners under regular glass) is what showed that a wrapper cannot clip the larger frost layer.

On 29 December 2026, Chrome 159 against the iOS 27.3 simulator, mean `glass%`:

| Scenes | The 7.0.0 blur | The lens before the fit | The fitted glass |
| --- | --- | --- | --- |
| Glass, all 33 | 9.21 | 7.22 | 1.32 |
| Container, all 8 | 5.30 | 4.88 | 1.00 |
| Glass, the 26 fitted | | 7.32 | 1.32 |
| Glass, the 7 held out | | 6.84 | 1.33 |
| Container, the 2 held out | | 4.91 | 1.05 |

The container rows are from after the group came to draw each view's own shadow: before that they read 0.96 and 1.00, and the difference is outside the glass.

The mirror route draws the same look without the frost, with one blur in its place. The same scenes in Playwright's Firefox 162 and WebKit 27.2, the lens before the fit and after:

| Scenes | Firefox before | Firefox fitted | WebKit before | WebKit fitted |
| --- | --- | --- | --- | --- |
| Glass, all 33 | 7.17 | 2.01 | 7.43 | 2.21 |
| Container, all 8 | 4.88 | 1.82 | 5.01 | 1.93 |
| Regular glass, 14 | 8.37 | 2.67 | 8.52 | 2.63 |

The mirror route has since been given the frost: it runs the backdrop route's own filter, with its frost and its room past the outline, over the copy, and WebKit draws frosted glass at one pixel per CSS px at most. On the same scenes regular glass then reads 1.64 in Firefox and 1.63 in WebKit against 1.58 in Chrome, clear glass 1.52 and 1.91 against 1.13, and the container scenes 1.40 and 1.59 against 1.00. Three regular views over a scrolling scene cost Safari on the iPhone 17e simulator a mean of 16.7 ms a frame before and after, and headless Firefox 8.3 to 8.6 ms.

Chrome was also checked against the probes themselves, not only against the dev scenes. Over the ramps, the offsets it draws on the left and right ends of ten clear shapes are within 0.50 pt of those of iOS, root mean square over 700 readings. Over 30 flat patches its colours are those of iOS exactly for clear glass, within 1.0 level for light regular glass and 1.4 for dark. Over a step from dark to bright, the edge under regular glass is as wide as on iOS to about 1 pt at each of 19 sizes, and the levels either side of it are within 4.

The fit itself moved little: with every measured value in place the fitted scenes of clear glass stood at 1.107 and ended at 1.092, those of regular glass in the light scheme at 1.617 and 1.614, and in the dark scheme at 1.460 and 1.440. The values it moved inside what the probes measured were taken: a wider rim glow and a softer hairline for clear glass, and a softer hairline and a darker shadow for dark regular glass. The rest stayed as measured: every blur the fit was allowed to move ended at its upper bound, and the two rim lines it thinned (for 0.003 and 0.002 of score) are as bright as the flat probes show them. So the light scheme of regular glass ships at its start values. The lens of regular glass and the dim of thin dark glass were changed after those runs, and the fit was not run again: On the finished branch `--score-only` reads 1.098 for the fitted scenes of clear glass (1.060 held out), 1.504 for light regular glass (1.601 held out) and 1.304 for dark (1.305 held out).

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

### After the glass was fitted to iOS

The fitted glass draws the lens in one displacement pass with one colour matrix behind it, where the glass before drew three passes, three matrices and two blends. Regular glass adds a blur and a mix inside the filter for its frost, on a layer that reaches 34 px past the glass, and in the dark scheme two more colour steps.

Measured on 29 December 2026 with `node perf/run.mjs --browsers chrome-headless --throttle 1 --runs 3 --seconds 4 --trace-runs 1`, once for the library at `2ce7ff2` and once with the fitted glass, while other work ran on the Mac. CPU per shown frame from one trace of the touch drag, in ms:

| Mode | All five threads, before | Now | Renderer compositor thread, before | Now |
| --- | --- | --- | --- | --- |
| The 7.0.0 blur | 3.08 | 2.99 | 0.31 | 0.32 |
| Lens, clear | 4.77 | 2.79 | 1.68 | 0.54 |
| Lens, regular (light scheme) | 4.74 | 4.36 | 1.65 | 0.98 |

Every mode held 60 Hz in both runs (p95 16.67 ms). The runs were single and the Mac was busy: between the two, the mode with no glass read 1.45 and 1.6 ms. A later run, two traces a mode, before the branch was moved onto the group that draws every view of a spaced container, read 2.43 ms for the 7.0.0 blur, 3.34 for clear glass and 4.30 (3.65 and 4.95) for regular glass, again at 60 Hz. So clear glass costs between 1 and 1.4 times the 7.0.0 blur and regular glass between 1.5 and 1.8 times: the table's 2.79 for clear glass is the low end of what this Mac reads. The dark scheme, a phone and Safari were not measured.

The web entry of the package, minified and gzipped without React, grew from 28.8 KB to 31.5 KB with the fitted glass. On top of the group that draws every view of a spaced container (31.9 KB without the fitted glass) it is 35.1 KB.

### What these numbers do not show

- A phone. One M6 core does several times the work of a mid-range phone core, and its GPU is far stronger. Three lens views cost about 3.5 ms of CPU per frame here, the blur 2.1 and no glass 1.0, so the lens may not fit a 16.7 ms frame on a phone. Only the phone can tell.
- The GPU's own time per frame. Nothing here reads it. GPU busy is for the whole machine, and CPU time is what the browser spent asking for the work.
- Slowing the CPU 4 times slows the renderer's main thread only: in a trace its tasks took 2 to 3 times the CPU, and the compositor thread and the GPU process, where the lens runs, took no more.
- The scale factor in a window. Both browsers put the 390 px viewport on 780 px of this Mac's screen, so only headless Chrome is known to draw the glass at 3 times.
- The lens in Safari and Firefox. The table above was taken while both still drew the 7.0.0 blur, and Safari was not in it. Their lens is timed under "The mirror route".
- A picture Playwright takes of Firefox never shows a `backdrop-filter`, in a window either, although the window draws it. So Firefox has no pixel check here, and a window too short for the viewport is fitted (390×786 above), or the tab bar would be off the screen.

## What iOS glass does

Measured on 29 December 2026 on UIGlassEffect in the example app, on the iOS 27.3 simulator, with probe scenes: flat colours, patches of colour, a step edge and ramps behind glass of many sizes. The web glass draws what is in the middle column, and `src/glassLook.ts` holds the numbers.

| | iOS | The web glass |
| --- | --- | --- |
| Rim | 19 pt wide. Every rim pixel shows what is further inside the shape: 52 pt in at a sixth of a pt from the outline, 40 pt at 1 pt, 20 pt at 5 pt, 8 pt at 10 pt, nothing from 19 pt. So the picture in the outer 13.5 pt runs backwards and is squeezed, and the 16.7 pt along the outline are never shown. The same on all four sides, in both schemes. | The same curve, `depth * (1 - t)^1.72 / (1 + 1.49 * sqrt(t))`, within 0.3 pt of the trace. |
| Size | A shape under 92 pt on its smaller side bends less in proportion (24.6 pt at the outline of a 44 pt pill), and its rim is a third of that side when that is under 19 pt. The larger side and the corner radius do not matter. | The same rule (`fitOptics`). |
| Direction | Normal to an outline with rounder corners: over 22 shapes the offsets fit an outline whose corner radii are 1.45 to 1.7 times the shape's own, 1.53 to 1.6 best. A square corner has a mitre along its diagonal. | 1.55 times. The whole lens is within 0.75 pt of the measured offsets, root mean square, where the trace itself is good to about 0.5 pt. |
| Colour fringe | None: red, green and blue coincide in the rim. | One displacement pass. |
| Clear glass | Lifts the backdrop and does not veil it: `0.956 * saturated(1.11) + 0.125`, so black reads 32 of 255, mid grey 154 and anything over 234 white. The same in both schemes. A step edge behind it is a mix of a sharp picture (sigma 0.3 pt) and a soft one (1.5 pt), with more of the sharp one toward the top and bottom of the glass. | The same colour, to 0.2 levels. One blur of 1.2 pt: the mix would cost two more passes, and scores worse, since the sharp picture is squeezed by a lens that samples without filtering. |
| Regular glass, light scheme | `0.477 * saturated(1.94) + 0.534`: black reads 134, mid grey 198. | The same, to 1 level. |
| Regular glass, dark scheme | Lets less through the brighter the backdrop is: `(0.958 - dim * luma) * saturated(1.40) + 0.125`, so behind glass 100 pt high mid grey reads 119, white 128, pure green 0, 191, 0. The dim follows the smaller side of the glass: 0.35 up to 64 pt, 0.45 at 80, 0.58 at 100, 0.61 from 120 on. A bright page of 215 reads 174 through a button and 127 through a sheet. | The same, to 1.4 levels over the patches: two colour matrices and their product, with the dim running from 0.352 at 64 pt to 0.605 at 105 pt. One matrix alone is off by 12 levels. Light regular glass moves by 3 levels with its size, which is not drawn. |
| Frost of regular glass | Two pictures at once: 0.70 (light) or 0.65 (dark) of a blur of 16 to 17 pt that takes in what lies around the glass, and the rest a sharper picture that the lens bends. The sharper picture's own blur grows with the glass: 0.6 pt up to 64 pt on the smaller side, 1.5 pt at 80, 2.9 pt at 100, about 6 pt from 150 on. The share is the same from the top of the glass to the bottom. So text behind a regular button or tab bar stays readable, faintly, and is gone behind a regular sheet. | The same. The large blur is a blur of the backdrop as it is: bending it as well scored 2.15 against 1.89 over the regular scenes. |
| Lens of regular glass | Weaker than that of clear glass on a small shape. Grid lines behind a 64 pt pill show 12.5 pt inside its edge, where clear glass shows nothing nearer than 15.5 pt, and their offsets are those of clear glass 44 pt high. A slow ramp behind the glass does not settle the rest. Read the same way on iOS and in Chrome, the picture at the left and right ends of a shape over 100 pt sits up to 8 pt further in on iOS in the light scheme, and up to 11 pt less far in on iOS in the dark scheme. | The lens of clear glass with the size rule moved: the rim is 0.22 of the smaller side and the full depth comes at 134 pt. That took the regular scenes from 1.67 to 1.60 and three merged circles from 1.33 to 1.13. On large regular glass the lens is open. A dark lens weak enough to match the ramp (depth 18 pt, 0.66 pt off the ramp where the shipped one is 2.13 pt off) drew the dark card over the photo worse, 2.39 from 2.01, where iOS shows the stripes bent along the edge as the shipped lens does, so it was not taken. Bending the frost along with the sharper picture also drew the regular scenes worse, 1.72 from 1.58. |
| Rim light | Along the top and the bottom edge alike, none on the sides: a bright line 1 pt wide, then a glow that is gone by 6 pt. It brightens what is under it more the brighter that is, and vanishes on white. | White inset shadows, moved along y only. They cannot brighten more over a brighter backdrop. |
| Hairline | Just outside the left and right edges, 0.67 pt wide and dark, weaker along the top and bottom of regular glass. It darkens a mid grey by 60% and white by 30%, and dark regular glass darkens any backdrop by 85%. | Black box shadows half a px to each side, at one strength per look. |
| Shadow | None for clear glass. Regular glass casts a soft one that falls downward and grows with the glass, as its blur does: under the bottom edge a 56 pt circle darkens white by 3 of 255 over 9 pt, a 100 pt card by 11, and a card of 180 pt or more by 20 over 40 pt (14 at its sides, 9 above). Half as dark again in the dark scheme. | A box shadow between `0 3px 8px` at 1.8% and `0 8.5px 34px` at 11%, by the smaller side of the glass. |
| Tint | A blend of the glass with the tint by `glassOpacity` times the tint's alpha, up to opaque colour at 1. The tint is darker over darker glass: over black glass it keeps its hue and saturation and loses 47% of its lightness (HSL), over white glass it is itself, and in between in proportion to the brightness of the glass. White, black and greys do not change. On dark regular glass no tint changes. | The same rule, as a colour matrix in the lens filter: 4.9 levels from 288 readings of 16 tints, root mean square, where a plain blend is 24 off. |

Not on the web:

- The outline of iOS glass has continuous corners. It is within 1 pt of the circular corners CSS draws.
- Dark regular glass dims by the brightness of a wider area than its blur: over a white screen it reads 121, behind a white patch 128. The web dims by what is behind each pixel.
- A tint on dark regular glass is a little lighter over a light backdrop (up to 17 levels).
- In merged glass, pieces with different tints get flat colours that do not follow the backdrop, and the hairline is drawn on a grid of 2 px.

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

Only circles of one size were measured against iOS. For other shapes, and for three views or more that close in a gap, the tests check the outline against a search for discs that fit (`wrongCells` in `src/__tests__/glassUnion.test.ts`), which says the rule is applied right and not that iOS applies the same rule.

### What draws a view in a container

While a container has a `spacing`, its group draws the glass of every view in it, alone or merged (`src/glassGroup.web.ts`). The views draw only their content. A view that drew itself until it came within reach of another, and was drawn by the group from then on, changed its look at that moment: the two ways of drawing differ by more than the eye forgives on text, mostly because of the blur described below. With `spacing` 0 nothing can merge, the views draw themselves and the group does nothing.

Measured in Chrome 159 at 2 device px per px on 29 December 2026, three 52 px views over text, as the mean absolute change of red, green and blue summed, in a box of 260 by 80 px around them:

| | Before | Now |
| --- | --- | --- |
| The same views at the same place, as three shapes and as one (`clear`) | 3.7 | 0.8 |
| The same (`regular`) | 8.2 | 0.7 |
| The same on a plain backdrop (`clear`) | 2.2 | 0.3 |
| A frame of a slide against the picture at rest at the same place, with the group's frame loop ahead of the page's | 5 to 14 | 0 |
| Frames painted in 3 s at rest | 0 | 0 |
| Frame callbacks and boxes measured in 3 s at rest | 12 and 48 | 0 and 0 |

For scale, one step of a 600 ms slide changes the same box by 5 to 9. What is left at the switch is the lens map of a view that sits half a px off the 1 px grid of the shape it joins.

Before the glass was fitted to iOS, the glass of a view inside a container with a `spacing` was not the picture the same view draws outside one: 3.9 (`clear`), 8.8 (`regular`) and 2.6 (plain backdrop) on the same measure. With the fitted glass the view alone blurs before the lens, and frosts on a larger layer of its own, as the group's layer does. Six views drawn alone and each in a container with `spacing` 24 now differ by 0.11 to 0.13 (`clear`) and 0.17 to 0.37 (`regular`) in Chrome, over the detail and photo backdrops in both schemes, and by 0.12 to 0.30 in Firefox. On the trial page the step of the spacing slider from 0 to 1, where the three buttons go from drawing themselves to being drawn by the group, now changes their box by 0.39 (`clear`) and 0.55 (`regular`) over the Text scene, and by 0.39 and 0.40 over the Colour scene. The numbers that follow are from before that, when the difference showed as `spacing` went from 0 to more: on the trial page, the step of the spacing slider from 0 to 1 changes the box by 4.7 (`clear`) and 10.0 (`regular`). Every other step of that slider changes it by 1.2 at most, and the steps of the gap slider from 40 to 0 by 4.6 to 6.5 (`clear`) and 2.5 to 3.7 (`regular`), with none that stands out where the views join.

A view is put on whole device pixels of the space its layers are laid out in, as the browser puts a box. So is a view that draws itself: stepped by a tenth of a px, both stay put and then jump by one device pixel.

### What wakes a group

A group measures its views on every frame while something moves, and stops after 30 frames without a change. It is woken by a write to the page under the container (which it follows in the same frame), a change of size of the container, a view or what a view is in, a CSS transition or animation, an image that loads and a resize of the window. While an animation runs on a view or on what holds one, it stays awake. Nothing runs on a timer.

Some things move a view without any of these: an animation started from script with `element.animate()`, or a style rule that starts to match above the container. So a group that goes to sleep sets a watch on each view, an intersection observer whose root is the container, cut down to the view's own box. It reports when the view leaves that box, about two frames after it starts to. A page that scrolls does not set it off, since the view stays where it is in the container. It misses a move of less than 1 px, and a view drawn through a portal has none. With the watch, glass merged from three views followed an `element.animate()` on what holds them to within 0.6 px on every frame. Without it the glass stayed where it was.

A scroll wakes only a group with a fixed, sticky or portalled view. Ten views in a container measured nothing and asked for no frame while the page scrolled 1,600 px by wheel.

In Chromium, a write that comes before the group's turn of its frame is left to that turn. One that comes after is followed at once, and the group then takes its turns after the page's own frame callbacks. Three views each moved from a frame callback of its own are measured and drawn once a frame that way, where they were once for each callback: 3.2 ms of script a frame against 4.7. On the mirror route every write is followed at once: a mirror starts in a frame callback of its own, and layers that came after it in the frame started a frame late, which doubled the frames a parting shows unbent.

Views that are `position: fixed` get fixed layers, so the page scrolls under glass and views alike. A scroll of 720 px by wheel moved the glass 420 px away from two fixed views before, and 0 px now.

### A shape that keeps changing

A shape that only moves is not drawn again: its images and its filter are kept and put somewhere else. A shape whose views move against each other is drawn anew on every frame, within limits: 80,000 cells for the lens and 128,000 image pixels for the outline and the light, whatever its size. Up to those it is drawn as at rest. Past them the lens is coarser and the edge softer until the views rest for three frames, and then it is drawn once in full. If three drawings in a row take more than 12 ms each, the group waits as long as the last one took before the next, and the glass follows its views that much late.

The maths of one drawing, in Node 26 on an Apple M6, without the PNG of the mask and without the page:

| Layout | Before | Now |
| --- | --- | --- |
| Three 52 px buttons | 3.7 ms | 3.4 to 4.5 ms |
| Two panels of 714 by 900 px | 51 ms | 4.4 ms, on cells of 5 px with one image pixel for 4 px |
| 30 chips in 5 rows | 56 ms | 15 to 18 ms |
| 50 list rows | 107 ms | 8 ms |
| 100 chips in 10 rows | 162 ms | 37 ms |

The second column is one run, the third the range of four. So two screen-sized panels that slide against each other have an edge about 4 px soft while they do, and a grid of dozens of chips that keeps changing is drawn on every second or third frame.

## A blur after the lens filter thins out at the edge

In Chromium, `backdrop-filter: url(#lens) blur(10px)` blurs the lens filter's result with nothing around it, so the blur fades to the sharp backdrop over about 2.5 standard deviations from the edge of the element. `blur(10px)` alone, and `blur(10px) url(#lens)`, blur evenly up to the edge.

The library therefore writes `blur() url(#lens)` in Chromium, which is also the order iOS shows: a 1 pt line of the backdrop that the rim squeezes ninefold is still 2 px wide there, so the blur comes before the lens. On the mirror route the lens stays first, because Safari draws an SVG filter that follows a leading `blur()` a few px off.

A blur inside the lens filter (`feGaussianBlur`, as the frost of regular glass uses) has the same limit: it reads nothing past the element. So in Chromium the backdrop layer of frosted glass is larger than the glass by two sigmas of the frost on every side, and the lens map is drawn for the larger layer. Chromium reads the backdrop under the whole layer, so the frost takes in what lies around the glass as it does on iOS. Across the scenes of regular glass that brought the score from 2.48 to 2.15.

## Rounded clips around a backdrop-filter

The larger layer has to be cut back to the outline of the glass, and in Chromium only one way holds. `probe/rounded-clips.html` shows ten cases; in Chrome 159:

| The layer with the `backdrop-filter` | Alone | Under an ancestor that clips to rounded corners |
| --- | --- | --- |
| Has the corners of the glass itself (clear glass) | Draws. | Draws. Draws nothing when the glass view and the ancestor both have unequal corners. |
| Larger, cut by the `overflow: hidden` of the glass view | Draws. | Draws with square corners: the glass view's rounded clip is lost. |
| Larger, inside a wrapper that clips to the corners | Draws nothing when the corners are unequal. | |
| Larger, with a mask of the outline (in use) | Draws. | Draws. Draws nothing when the glass view and the ancestor both have unequal corners, as the first row. |

So the layer of frosted glass carries an SVG mask of its outline (`outlinePath`), which holds wherever the plain layer of clear glass does. What remains is Chromium's own limit, on both: a glass view with four different corner radii inside an ancestor that clips to four different corner radii shows no glass at all.

## A blend mode on a layer of the glass takes the backdrop away

`mix-blend-mode` on a layer inside the glass view would let a tint multiply what is under it. It cannot be used: react-native-web makes every View a stacking context (`z-index: 0`), a blended child makes Chromium draw that context into a surface of its own, and a `backdrop-filter` inside the surface then reads the empty surface and not the page. The glass comes out as the flat blend colour. `probe/blend-mode.html` shows the four cases. The tint is drawn by the lens filter for that reason.

