// Run with: node --test calibrate/test/
import assert from 'node:assert/strict';
import test from 'node:test';
import { deltaE00, deltaEMap, heatImage, rgbToLab } from '../util/color.mjs';

// The 34 pairs of Sharma, Wu and Dalal's supplementary test data, as
// L1 a1 b1 L2 a2 b2 and the CIEDE2000 difference they must give. From
// https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/dataNprograms/ciede2000testdata.txt
const SHARMA = [
  [50.0000, 2.6772, -79.7751, 50.0000, 0.0000, -82.7485, 2.0425],
  [50.0000, 3.1571, -77.2803, 50.0000, 0.0000, -82.7485, 2.8615],
  [50.0000, 2.8361, -74.0200, 50.0000, 0.0000, -82.7485, 3.4412],
  [50.0000, -1.3802, -84.2814, 50.0000, 0.0000, -82.7485, 1.0000],
  [50.0000, -1.1848, -84.8006, 50.0000, 0.0000, -82.7485, 1.0000],
  [50.0000, -0.9009, -85.5211, 50.0000, 0.0000, -82.7485, 1.0000],
  [50.0000, 0.0000, 0.0000, 50.0000, -1.0000, 2.0000, 2.3669],
  [50.0000, -1.0000, 2.0000, 50.0000, 0.0000, 0.0000, 2.3669],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0009, 7.1792],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0010, 7.1792],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0011, 7.2195],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0012, 7.2195],
  [50.0000, -0.0010, 2.4900, 50.0000, 0.0009, -2.4900, 4.8045],
  [50.0000, -0.0010, 2.4900, 50.0000, 0.0010, -2.4900, 4.8045],
  [50.0000, -0.0010, 2.4900, 50.0000, 0.0011, -2.4900, 4.7461],
  [50.0000, 2.5000, 0.0000, 50.0000, 0.0000, -2.5000, 4.3065],
  [50.0000, 2.5000, 0.0000, 73.0000, 25.0000, -18.0000, 27.1492],
  [50.0000, 2.5000, 0.0000, 61.0000, -5.0000, 29.0000, 22.8977],
  [50.0000, 2.5000, 0.0000, 56.0000, -27.0000, -3.0000, 31.9030],
  [50.0000, 2.5000, 0.0000, 58.0000, 24.0000, 15.0000, 19.4535],
  [50.0000, 2.5000, 0.0000, 50.0000, 3.1736, 0.5854, 1.0000],
  [50.0000, 2.5000, 0.0000, 50.0000, 3.2972, 0.0000, 1.0000],
  [50.0000, 2.5000, 0.0000, 50.0000, 1.8634, 0.5757, 1.0000],
  [50.0000, 2.5000, 0.0000, 50.0000, 3.2592, 0.3350, 1.0000],
  [60.2574, -34.0099, 36.2677, 60.4626, -34.1751, 39.4387, 1.2644],
  [63.0109, -31.0961, -5.8663, 62.8187, -29.7946, -4.0864, 1.2630],
  [61.2901, 3.7196, -5.3901, 61.4292, 2.2480, -4.9620, 1.8731],
  [35.0831, -44.1164, 3.7933, 35.0232, -40.0716, 1.5901, 1.8645],
  [22.7233, 20.0904, -46.6940, 23.0331, 14.9730, -42.5619, 2.0373],
  [36.4612, 47.8580, 18.3852, 36.2715, 50.5065, 21.2231, 1.4146],
  [90.8027, -2.0831, 1.4410, 91.1528, -1.6435, 0.0447, 1.4441],
  [90.9257, -0.5406, -0.9208, 88.6381, -0.8985, -0.7239, 1.5381],
  [6.7747, -0.2908, -2.4247, 5.8714, -0.0985, -2.2286, 0.6377],
  [2.0776, 0.0795, -1.1350, 0.9033, -0.0636, -0.5514, 0.9082],
];

test('CIEDE2000 gives the published difference for every pair of the Sharma test data', () => {
  assert.equal(SHARMA.length, 34);
  for (const [L1, a1, b1, L2, a2, b2, expected] of SHARMA) {
    assert.ok(Math.abs(deltaE00(L1, a1, b1, L2, a2, b2) - expected) < 1e-4, `${L1} ${a1} ${b1} / ${L2} ${a2} ${b2}`);
    // The difference does not depend on which colour comes first.
    assert.ok(Math.abs(deltaE00(L2, a2, b2, L1, a1, b1) - expected) < 1e-4);
  }
});

test('sRGB goes to CIELAB under D65', () => {
  const close = (actual, expected) => actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 0.02, `${[...actual]} is not ${expected}`));
  close(rgbToLab(255, 255, 255), [100, 0, 0]);
  close(rgbToLab(0, 0, 0), [0, 0, 0]);
  close(rgbToLab(255, 0, 0), [53.2408, 80.0925, 67.2032]);
  close(rgbToLab(0, 255, 0), [87.7347, -86.1827, 83.1793]);
  close(rgbToLab(0, 0, 255), [32.297, 79.1875, -107.8602]);
  close(rgbToLab(119, 119, 119), [50.0344, 0, 0]);
});

test('a difference map is 0 where the pixels are equal and 100 between black and white', () => {
  const image = (pixels) => ({ width: pixels.length, height: 1, data: Uint8Array.from(pixels.flatMap((pixel) => [...pixel, 255])) });
  const map = deltaEMap(image([[10, 20, 30], [0, 0, 0], [255, 0, 0]]), image([[10, 20, 30], [255, 255, 255], [250, 0, 0]]));
  assert.equal(map[0], 0);
  assert.ok(Math.abs(map[1] - 100) < 1e-3);
  assert.ok(map[2] > 0.5 && map[2] < 2);
  assert.throws(() => deltaEMap(image([[0, 0, 0]]), image([[0, 0, 0], [0, 0, 0]])));
});

test('a heat image is black at 0 and white at the cap', () => {
  const heat = heatImage(Float32Array.from([0, 40, 400]), 3, 1);
  assert.deepEqual([...heat.data.subarray(0, 4)], [0, 0, 0, 255]);
  assert.deepEqual([...heat.data.subarray(4, 8)], [255, 255, 255, 255]);
  assert.deepEqual([...heat.data.subarray(8, 12)], [255, 255, 255, 255]);
});
