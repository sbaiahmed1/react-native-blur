import { useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  ProgressiveBlurView,
  type BlurType,
  type ProgressiveBlurDirection,
  type ProgressiveBlurFadeCurve,
} from '@sbaiahmed1/react-native-blur';

import { BLUR_TYPES } from '@/constants/blur';
import { Chips } from '@/ui/chips';
import { Playground } from '@/ui/playground';
import { Segmented } from '@/ui/segmented';
import { Slider } from '@/ui/slider';
import { toSnippet } from '@/ui/snippet';
import { useReduceTransparency } from '@/ui/use-reduce-transparency';

const DIRECTIONS = [
  'blurredTopClearBottom',
  'blurredBottomClearTop',
  'blurredCenterClearTopAndBottom',
  'blurredLeftToClearRight',
  'blurredRightToClearLeft',
  'blurredTopAndBottomClearCenter',
] as const satisfies readonly ProgressiveBlurDirection[];

const FADE_CURVES = [
  'easeIn',
  'smooth',
] as const satisfies readonly ProgressiveBlurFadeCurve[];

const FADE_CURVE_LABELS = { easeIn: 'Ease in', smooth: 'Smooth' };

const DIRECTION_LABELS = {
  blurredTopClearBottom: 'Top',
  blurredBottomClearTop: 'Bottom',
  blurredCenterClearTopAndBottom: 'Center',
  blurredLeftToClearRight: 'Left',
  blurredRightToClearLeft: 'Right',
  blurredTopAndBottomClearCenter: 'Edges',
};

// The center and edges directions clamp startOffset to 0.3, so the slider stops there.
const CENTER_MAX_OFFSET = 0.3;
const clampsOffset = (direction: ProgressiveBlurDirection) =>
  direction === 'blurredCenterClearTopAndBottom' ||
  direction === 'blurredTopAndBottomClearCenter';

const DEFAULTS = {
  direction: 'blurredTopClearBottom',
  startOffset: 0,
  fadeCurve: 'easeIn',
  blurType: 'regular',
  blurAmount: 20,
};

export default function ProgressivePlayground() {
  const reduced = useReduceTransparency();
  const [direction, setDirection] = useState<ProgressiveBlurDirection>(
    'blurredTopClearBottom'
  );
  const [startOffset, setStartOffset] = useState(0.2);
  const [fadeCurve, setFadeCurve] =
    useState<ProgressiveBlurFadeCurve>('easeIn');
  const [blurAmount, setBlurAmount] = useState(40);
  const [blurType, setBlurType] = useState<BlurType>('regular');
  const offsetMax = clampsOffset(direction) ? CENTER_MAX_OFFSET : 1;
  const changeDirection = (next: ProgressiveBlurDirection) => {
    setDirection(next);
    if (clampsOffset(next)) {
      setStartOffset((offset) => Math.min(offset, CENTER_MAX_OFFSET));
    }
  };

  return (
    <Playground
      notice={
        reduced
          ? 'Reduce Transparency is on, so the preview shows the fallback color.'
          : undefined
      }
      preview={
        <ProgressiveBlurView
          direction={direction}
          startOffset={startOffset}
          fadeCurve={fadeCurve}
          blurAmount={blurAmount}
          blurType={blurType}
          style={styles.fill}
        />
      }
      controls={[
        <Segmented
          key="direction"
          label="direction"
          value={direction}
          options={DIRECTIONS}
          labels={DIRECTION_LABELS}
          onChange={changeDirection}
        />,
        <Slider
          key="offset"
          label="startOffset"
          value={startOffset}
          min={0}
          max={offsetMax}
          step={0.05}
          onChange={setStartOffset}
        />,
        <Segmented
          key="curve"
          label="fadeCurve"
          value={fadeCurve}
          options={FADE_CURVES}
          labels={FADE_CURVE_LABELS}
          onChange={setFadeCurve}
        />,
        <Slider
          key="amount"
          label="blurAmount"
          value={blurAmount}
          min={0}
          max={100}
          onChange={setBlurAmount}
        />,
        <Chips
          key="type"
          label="blurType"
          value={blurType}
          options={BLUR_TYPES}
          onChange={setBlurType}
        />,
      ]}
      code={toSnippet(
        'ProgressiveBlurView',
        { direction, startOffset, fadeCurve, blurAmount, blurType },
        DEFAULTS
      )}
    />
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
});
