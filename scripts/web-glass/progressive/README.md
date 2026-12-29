# Progressive blur lab

Tools for measuring the web `ProgressiveBlurView` against iOS. Nothing here ships in the package. The stack itself is `src/progressiveStack.ts`.

## What iOS draws

`ios/Views/VariableBlurView.swift` gives the private `variableBlur` filter two things:

- `inputRadius`, set to `blurAmount` with no cap (`setupVariableBlur`).
- `inputMaskImage`, a gradient whose alpha scales that radius. The alpha is `t^3` for `fadeCurve` `easeIn` and `t^2 (3 - 2t)` for `smooth`, with `t` 0 at the clear edge. The gradient joins its stops with straight lines: 13 stops across the fade of an edge direction (`makeEdgeGradientImage`), and 9 across each 20% fade of the two center directions (`makeCenterGradientImage`). `startOffset` is a plateau from the blurred edge. The center direction keeps its fade at least 1% in from the edges.

So the sigma at a point is `K x blurAmount x mask alpha`. The source does not give `K`, because the filter is private. `ios-curve.mjs` is this curve, and `ios-capture.mjs` reads `K` from native screenshots:

```sh
node ios-capture.mjs <folder of captures> --detail
```

The captures of iOS 27.3 (iPhone 17 simulator, 29 December 2026) read `K` = 1.91 pt per unit: a least-squares fit over the 543 rows of 13 captures whose edge fits inside the view, at amounts 10 to 80. The Android backend was fitted to "about 2". Two things the captures show:

- The filter's kernel is not a Gaussian. Its tails are heavier, so a fit over a wider window reads a larger sigma: about 1.98 per unit over the full width of a 360 pt view.
- iOS itself is 1.5 pt off the smooth curve at single rows at amount 20, and 2.5 pt at 48 and 80. It mixes levels of blur, as the web does. The mean gap is 0.1 to 0.5 pt.

### Past 110 pt of sigma

An edge wider than about 51 pt of sigma does not fit inside the 360 pt views of the captures, and the fit above cannot read it. The rows that do fit follow 1.91 at every amount.

`fitWideEdge` in `sigma.mjs` reads the wider rows. It holds the two levels at what they are known to be (white, and the tint over black times the mask), and fits the profile of a blur that leaves what is past the border out, which is what iOS does with `inputNormalizeEdges` and what Safari does. `probe.mjs safari` checks it on blurs of a known sigma in a view 360 px across: it reads 60.3, 90.1, 106.7, 128.7 and 161.8 for 60, 90, 107, 130 and 153 px.

On the captures of amount 80 it reads 1.01 to 1.08 times the curve under 110 pt, as the wider window reads the heavier tails, and then less: 0.94 to 1.02 times from 110 to 130 pt, and 0.91 to 0.95 times past 130 pt. The strongest row reads 139.5 pt where the curve has 152. Both curves agree, row by row. The captures of amount 48 stay under 92 pt, and their strongest rows have a misfit of 4%, so they say nothing here.

So above 110 pt, a `blurAmount` of 58, the curve is not confirmed: either iOS draws up to 8% less than `1.91 x blurAmount x mask`, or that fit, which sees 1.2 sigma each side of the edge there, reads the iOS kernel low. A capture with a plateau (`startOffset`) in a view six sigma across would settle it. Until then the web follows the curve.

## How the blur is measured

`lab.tsx` draws one blur over a dark and a light half that meet along the fade. A Gaussian blur turns that edge into an error function across it, so every line across the fade gives one sigma. `sigma.mjs` fits `a + b x erf` by least squares over 3.5 sigma each side, three times, and reports the misfit as a share of the step. Coloured markers around the view map the screenshot back to CSS px, carry the scene number, and name the engine the library found.

A fit reads a mix of two blurs lower than its root mean square, because it follows the sharper core. Every number here is that reading, on the web and on iOS alike.

What the method itself gets wrong, from one `backdrop-filter: blur(N px)` (`validate` set):

| N | Chrome 159 | Safari 27.3 | Firefox 162 |
| --- | --- | --- | --- |
| 2 | 1.99 | 1.90 | 1.99 |
| 10 | 10.05 | 10.09 | 10.05 |
| 20 | 20.07 | 19.51 | 20.07 |
| 40 | 40.12 | 39.61 | 40.12 |
| 96 | 96.96 | 95.42 | 49.95 |
| 160 | 160.61 | 158.25 | 99.88 |

On a synthetic edge the fit is within 0.25% of the sigma drawn.

## What each engine does with stacked backdrop-filters

The stack cannot be the same CSS in every engine. `node probe.mjs <engine>` measures each of these:

| | Chrome 159 | Safari 27.3 (iOS simulator) | Firefox 162 (GPU) |
| --- | --- | --- | --- |
| A blur b over a backdrop already blurred by a | 2 to 3% over the root of the sum of squares, and more over many blurs: `sigma^2 = 1.018 a^2 + b^2 + 0.09 a b`. | The root of the sum of squares. | As Chrome, to the pixel. |
| A layer under a mask of alpha m | Shows the share m. | Shows the share m. | Shows the share m^2.07: the mask is applied twice. |
| Largest blur of one `blur()` function | No limit found up to 320 device px. | No limit found up to 200 px. | 100 device px of sigma. |
| Two `blur()` functions in one `backdrop-filter` | Compound, 1.2% over the root of the sum of squares. | Draw no blur at all. | Compound as two stacked layers do, past the limit of one. |
| Past the border of the element | Mirrors the backdrop. | Reads nothing, and spreads the weight over what is inside. | Mirrors the backdrop. |
| One blur against what was asked | 0 to 1.3% over. From a power of two of device px up to 1.125 times it (16 to 18, 32 to 36, up to 256 to 288) it draws 5 to 11% less. | 0 to 3% under, 1.3% on average. | 0.7% under to 1.6% over. |

Headless Firefox renders in software, and differs from Firefox in a window: it compounds as the root of the sum of squares and repeats the border row past the border. `model.mjs` keeps both.

## Running the browsers

- Chrome: `node measure.mjs chrome view`. Headless Chrome uses the GPU and draws `backdrop-filter`.
- Firefox: `node measure.mjs firefox view --headed`. Playwright's Firefox screenshot paints the page a second time without WebRender, which leaves every `backdrop-filter` out, headless or not. `firefox.mjs` reads the frame back from the compositor instead: it starts Firefox with Marionette and calls `drawWindow` with `USE_WIDGET_LAYERS` from the browser's own context. That works headless too, on the software renderer.
- Safari: `node safari.mjs <simulator udid> view`. The page opens in Safari on a booted iOS simulator and follows the scene the script names. A stage wider than the screen gets a wider layout viewport, which Safari scales down.

`--src <folder>` builds the page from another copy of the library's `src`, to measure an earlier commit: `git archive <commit> src | tar -x -C <folder>`.

## Scripts

| Script | What it does |
| --- | --- |
| `check.mjs` | Runs the library's stack through the model of each engine, with no browser. |
| `probe.mjs <engine>` | Measures what the stack has to know about an engine. |
| `measure.mjs <engine> <set>` | Screenshots a set of scenes in Chrome or Firefox and prints the gap from the iOS curve. |
| `safari.mjs <udid> <set>` | Does the same in Safari on a simulator. |
| `ios-capture.mjs <folder>` | Reads the sigma along the views of native captures. |
| `compare-native.mjs <engine> <folder>` | Draws the captured views on the web and compares them row by row. |
| `perf.mjs` | Times the frames of a list scrolling under the view in Chrome. |
| `report.mjs <run.json> --detail` | Prints a saved run again, row by row. |

The sets are in `sets.mjs`: `validate`, `compound`, `view` (both curves at amounts 10 to 100, six directions, a start offset), `lengths` (the same view at 120 to 800 px) and `strong` (amounts 56 to 100 at 2 image px per CSS px).

## Results

Worst gap from the iOS curve along the whole fade, in px, with the view 400 px long (`view` set). "Before" is the stack of five halving layers at commit f7c0c80.

| Scene | Chrome 159 before | after | Safari 27.3 before | after | Firefox 162 before | after | Layers after |
| --- | --- | --- | --- | --- | --- | --- | --- |
| amount 10, easeIn | 1.3 | 0.3 | 1.1 | 0.2 | 2.1 | 0.5 | 4 |
| amount 10, smooth | 1.1 | 0.3 | 0.9 | 0.4 | 1.9 | 0.8 | 4 |
| amount 20, easeIn | 2.4 | 0.4 | 2.2 | 0.2 | 4.0 | 1.0 | 5 |
| amount 20, smooth | 2.1 | 0.6 | 1.4 | 0.3 | 3.8 | 1.5 | 5 |
| amount 48, easeIn | 6.0 | 0.9 | 5.6 | 1.1 | 20.1 | 1.0 | 6 |
| amount 48, smooth | 8.8 | 1.4 | 3.6 | 0.8 | 22.1 | 2.4 | 6 |
| amount 80, easeIn | 56.0 | 1.1 | 59.4 | 0.7 | 61.1 | 6.5 | 7 |
| amount 80, smooth | 56.7 | 3.2 | 59.9 | 2.6 | 62.5 | 4.1 | 7 |
| amount 100, easeIn | 92.4 | 0.9 | 97.3 | 2.0 | 95.6 | 7.7 | 7 |
| amount 20, easeIn, left | 2.4 | 0.4 | 2.3 | 0.3 | 4.0 | 1.0 | 5 |
| amount 20, easeIn, bottom, offset 0.3 | 2.2 | 0.5 | 2.3 | 0.5 | 4.1 | 1.1 | 5 |
| amount 20, easeIn, center | 2.9 | 1.0 | 4.4 | 0.3 | 5.6 | 1.0 | 5 |
| amount 20, easeIn, top and bottom, offset 0.1 | 2.7 | 0.5 | 2.2 | 0.6 | 4.9 | 0.8 | 5 |
| amount 20, smooth, center | 2.0 | 0.9 | 3.1 | 0.5 | 3.9 | 0.9 | 5 |
| amount 80, easeIn, right, offset 0.3 | 55.7 | 2.6 | 59.2 | 2.7 | 61.4 | 8.3 | 7 |

Chrome ran headless on the GPU, Safari on the iPhone Air simulator, and Firefox in a window, at 2 image px per CSS px up to amount 48 and at 1 above. In Firefox the strongest layers are chains of `blur()` functions from amount 31 up at 2 image px per CSS px, and from 62 up at 1. At 1 a chain of two blurs of 98 px compounds as the root of the sum of squares and not 2% over it, so the stack reads 2 to 4% low there, which is where its gaps at 80 and 100 come from.

Past amount 48 at 2 image px per CSS px (`strong` set), where a Firefox chain is up to 8 functions long:

| Scene | Chrome 159 | Firefox 162 |
| --- | --- | --- |
| amount 56, easeIn and smooth | 0.7 and 1.6 | 0.9 and 2.2 |
| amount 64 | 1.9 and 2.2 | 1.6 and 3.7 |
| amount 80 | 2.1 and 1.8 | 1.6 and 5.0 |
| amount 100 | 1.2 and 1.9 | 4.0 and 7.4 |

A long Firefox chain reads up to 3% high.

These are gaps from the curve, which amounts past 58 have not confirmed on iOS (see above).

The same view at other lengths (`lengths` set), after: 0.2 to 0.6 px at amounts 10 and 20 from 120 to 800 px long in Chrome and Safari, and 0.5 to 1.5 px at amount 48. Firefox reads 0.3 to 1.6 px and 1.7 to 3.0 px. The old stack read 5.6 to 7.2 px off at amount 48 at every length.

Against the native captures, row by row, in views of the same size and over the rows that fit in them (`compare-native.mjs`):

| Captures | Chrome worst row | mean | Safari worst row | mean | Firefox worst row | mean | iOS from its own curve, worst row |
| --- | --- | --- | --- | --- | --- | --- | --- |
| amount 10, two captures | 0.6 | 0.1 to 0.2 | 0.5 | 0.1 | 0.8 | 0.1 to 0.2 | 0.5 |
| amount 20, six captures | 1.4 | 0.2 to 0.4 | 1.7 | 0.2 to 0.4 | 1.8 | 0.2 to 0.4 | 1.6 |
| amount 48, three captures | 3.2 | 0.3 to 1.0 | 3.5 | 0.3 to 1.0 | 3.2 | 0.4 to 0.9 | 3.2 |
| amount 80, two captures | 3.3 | 0.3 to 0.5 | 2.6 | 0.2 to 0.5 | 2.1 | 0.3 to 0.6 | 2.5 |

The worst rows are where iOS itself is furthest from its curve: it mixes levels of blur, and reads up to that far off at single rows. The old stack was up to 4.1 px off at its worst row at amounts 10 and 20, and 18 to 22 px at 80. No capture has one of the two center directions, so those are checked against the curve only.

## Frame time

`perf.mjs` scrolls lists under phone-wide headers (390 x 260 px at 2 device px per px) in Chrome and times the frames. One header never came near a frame: 8 of them, 56 blur layers, held 16.7 ms at every amount. So the page draws 64, until the frames are late and their time follows the number of layers. On an Apple M-series GPU on 29 December 2026:

| blurAmount | Layers of one view, before | after | Frame time of 64 views, before | after |
| --- | --- | --- | --- | --- |
| 4 | 5 | 3 | 33.9 ms | 24.3 ms |
| 10 | 5 | 4 | 41.8 ms | 33.6 ms |
| 20 | 5 | 5 | 45.4 ms | 51.4 ms |
| 48 | 5 | 6 | 57.7 ms | 61.0 ms |
| 80 | 5 | 7 | 55.8 ms | 70.2 ms |

That is about 0.15 ms of GPU time a layer for one header. Only Chrome was timed: Safari runs on a simulator here, whose GPU is the Mac's, and Firefox was not timed. A stronger blur costs more a layer than a weak one. Working the stack out takes 0.2 to 3 ms on the main thread, once when the view is laid out and again when its size changes by 8 px or more.

Fewer layers were tried in the model. A level ratio of 4 in place of 2 halves the count and reads right at each level. Between two levels the edge is then a mix of a sharp and a soft one: its misfit goes from 0.6% to 1.9%, and a fit over 3.5 sigma and one over a wide window, which are 5% apart at a ratio of 2, are 30% apart. With levels that halve down to 2.4 px and no weakest level of 1.4 px, the last 15% of the fade reads up to 1.3 px off at amount 80.
