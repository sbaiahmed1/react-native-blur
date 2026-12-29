import { useState } from 'react';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import {
  LiquidGlassContainer,
  LiquidGlassView,
  ProgressiveBlurView,
} from '@sbaiahmed1/react-native-blur';
import type { BlurType } from '@sbaiahmed1/react-native-blur';

import {
  CODE_BITS,
  CODE_CELL_WIDTH,
  CODE_COLORS,
  CODE_HEIGHT,
  CODE_INSET,
  FRAME_BAR,
  FRAME_COLOR,
  FRAME_GAP,
  FRAME_HEIGHT,
  FRAME_SIDE,
  FRAME_WIDTH,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  SURROUND_COLORS,
  codeBits,
} from './scene-spec';
import type {
  BackdropId,
  GlassSpec,
  ProgressiveSpec,
  SceneSpec,
} from './scene-spec';

/** The image of each bundled backdrop, as the platform's bundler gives it. */
export type BackdropSources = Record<BackdropId, ImageSourcePropType>;

/** Where a glass view goes in the scene, and its corners. */
export interface GlassStyle {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius?: number;
  borderTopLeftRadius?: number;
  borderTopRightRadius?: number;
  borderBottomRightRadius?: number;
  borderBottomLeftRadius?: number;
}

/** Draws one glass view of a scene in place of the library's LiquidGlassView. */
export type RenderGlass = (
  glass: GlassSpec,
  style: GlassStyle,
  key: string
) => ReactNode;

export interface CalibrateSceneProps {
  spec: SceneSpec;
  backdrops: BackdropSources;
  /** How glass views are drawn. Left out, each is a LiquidGlassView. */
  renderGlass?: RenderGlass;
  onBackdropLoad?: () => void;
  onBackdropError?: () => void;
}

function glassStyle(glass: GlassSpec): GlassStyle {
  const place = {
    position: 'absolute',
    left: glass.x,
    top: glass.y,
    width: glass.width,
    height: glass.height,
  } as const;
  if (glass.radii) {
    const [topLeft, topRight, bottomRight, bottomLeft] = glass.radii;
    return {
      ...place,
      borderTopLeftRadius: topLeft,
      borderTopRightRadius: topRight,
      borderBottomRightRadius: bottomRight,
      borderBottomLeftRadius: bottomLeft,
    };
  }
  return { ...place, borderRadius: glass.radius };
}

const renderLiquidGlass: RenderGlass = (glass, style, key) => (
  <LiquidGlassView
    key={key}
    glassType={glass.glassType}
    glassTintColor={glass.tint}
    glassOpacity={glass.opacity}
    style={style}
  />
);

function Progressive({ view }: { view: ProgressiveSpec }) {
  return (
    <ProgressiveBlurView
      blurType={view.blurType as BlurType | undefined}
      blurAmount={view.blurAmount}
      direction={view.direction}
      fadeCurve={view.fadeCurve}
      startOffset={view.startOffset}
      style={[
        styles.placed,
        {
          left: view.x,
          top: view.y,
          width: view.width,
          height: view.height,
          borderRadius: view.radius,
        },
      ]}
    />
  );
}

/**
 * One calibration scene, 390 by 600 pt, drawn with the library's public
 * components only: the backdrop image, then the progressive blur views, the
 * loose glass views and the glass containers. It draws no text, so nothing in
 * it depends on a platform's fonts.
 */
export function CalibrateScene({
  spec,
  backdrops,
  renderGlass = renderLiquidGlass,
  onBackdropLoad,
  onBackdropError,
}: CalibrateSceneProps) {
  const source =
    typeof spec.backdrop === 'string'
      ? backdrops[spec.backdrop]
      : { uri: spec.backdrop.uri };
  return (
    <View style={styles.scene}>
      <Image
        source={source}
        resizeMode="stretch"
        fadeDuration={0}
        onLoad={onBackdropLoad}
        onError={onBackdropError}
        style={styles.backdrop}
      />
      {spec.progressive?.map((view, index) => (
        <Progressive key={`progressive-${index}`} view={view} />
      ))}
      {spec.views?.map((glass, index) =>
        renderGlass(glass, glassStyle(glass), `view-${index}`)
      )}
      {spec.groups?.map((group, groupIndex) => (
        <LiquidGlassContainer
          key={`group-${groupIndex}`}
          spacing={group.spacing}
          style={StyleSheet.absoluteFill}
        >
          {group.views.map((glass, index) =>
            renderGlass(glass, glassStyle(glass), `glass-${index}`)
          )}
        </LiquidGlassContainer>
      ))}
    </View>
  );
}

export interface CalibrateFrameProps extends Omit<
  CalibrateSceneProps,
  'onBackdropLoad' | 'onBackdropError'
> {
  /** The number the strip under the frame draws once the backdrop has loaded. */
  code: number;
  /** Called once the backdrop has loaded and the strip shows `code`. */
  onReady?: () => void;
  /** Called when the backdrop did not load. The strip then says so too. */
  onFailed?: () => void;
  /**
   * False hides the bars and the strip, so nothing but the surround lies
   * around the scene. The scene itself stays as it is.
   */
  markers?: boolean;
}

type LoadState = 'loading' | 'loaded' | 'failed';

/**
 * A scene between the two magenta bars a cropper looks for, on the plain
 * surround of its colour scheme, with the code strip under the lower bar.
 * Mount it with a new `key` for each scene, so the strip starts from
 * "loading" again.
 */
export function CalibrateFrame({
  code,
  onReady,
  onFailed,
  markers = true,
  ...scene
}: CalibrateFrameProps) {
  const [state, setState] = useState<LoadState>('loading');
  const bits = codeBits(code);
  return (
    <View
      style={[
        styles.frame,
        { backgroundColor: SURROUND_COLORS[scene.spec.scheme] },
      ]}
    >
      {markers ? <View style={[styles.bar, styles.upperBar]} /> : null}
      {markers ? <View style={[styles.bar, styles.lowerBar]} /> : null}
      <CalibrateScene
        {...scene}
        onBackdropLoad={() => {
          setState('loaded');
          onReady?.();
        }}
        onBackdropError={() => {
          setState('failed');
          onFailed?.();
        }}
      />
      {(markers ? bits : []).map((bit, index) => (
        <View
          key={index}
          style={[
            styles.cell,
            {
              left: FRAME_SIDE + CODE_INSET + index * CODE_CELL_WIDTH,
              backgroundColor:
                state === 'loaded'
                  ? bit
                    ? CODE_COLORS.one
                    : CODE_COLORS.zero
                  : CODE_COLORS[state],
            },
          ]}
        />
      ))}
    </View>
  );
}

/** The width in pt the code strip takes, for layouts that check it fits. */
export const CODE_STRIP_WIDTH = CODE_BITS * CODE_CELL_WIDTH;

const styles = StyleSheet.create({
  frame: {
    width: FRAME_WIDTH,
    height: FRAME_HEIGHT,
  },
  bar: {
    position: 'absolute',
    left: FRAME_SIDE,
    width: SCENE_WIDTH,
    height: FRAME_BAR,
    backgroundColor: FRAME_COLOR,
  },
  upperBar: {
    top: 0,
  },
  lowerBar: {
    top: FRAME_BAR + FRAME_GAP + SCENE_HEIGHT + FRAME_GAP,
  },
  scene: {
    position: 'absolute',
    left: FRAME_SIDE,
    top: FRAME_BAR + FRAME_GAP,
    width: SCENE_WIDTH,
    height: SCENE_HEIGHT,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  backdrop: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: SCENE_WIDTH,
    height: SCENE_HEIGHT,
  },
  placed: {
    position: 'absolute',
  },
  cell: {
    position: 'absolute',
    top: 2 * FRAME_BAR + 2 * FRAME_GAP + SCENE_HEIGHT,
    width: CODE_CELL_WIDTH,
    height: CODE_HEIGHT,
  },
});
