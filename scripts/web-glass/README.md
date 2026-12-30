# Web glass frame time

`perf/` times the frames of a page that scrolls under three glass views, in a browser on a phone or on this Mac. Nothing here ships in the package, and the root lint, typecheck and Jest leave this folder out.

The other tools the web Liquid Glass was built and measured with (the calibration against iOS, the browser probes, the progressive blur measurements and the trial page) are in the history of pull request #279, before the commit that removes them.

## Setup

```sh
cd scripts/web-glass
npm install
```

## Running the browsers on this Mac

- Chrome: `chromium.launch({ channel: 'chrome' })`.
- Firefox: it cannot write to `~/Library/Application Support` from the sandbox. Launch it with `env: { HOME: dir, CFFIXED_USER_HOME: dir }`, where `dir` holds an empty `Library` folder.
- Playwright's Firefox screenshot paints the page again without the compositor and leaves every `backdrop-filter` out, in a window too.
- Playwright WebKit does not draw `backdrop-filter` in headless mode, and it is not Safari. Check Safari on an iOS simulator.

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
node perf/run.mjs --src ../../../other-checkout   # the library sources of another checkout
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
- The lens in Safari and Firefox. The first table above was taken while both still drew the 7.0.0 blur, and Safari was not in it.
- A picture Playwright takes of Firefox never shows a `backdrop-filter`, in a window either, although the window draws it. So Firefox has no pixel check here, and a window too short for the viewport is fitted (390×786 above), or the tab bar would be off the screen.
