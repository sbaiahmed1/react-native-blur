<a href="https://sbaiahmed1.github.io/react-native-blur/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/sbaiahmed1/react-native-blur/main/.github/assets/banner-dark.png" />
    <img alt="react-native-blur: blur that looks native on iOS and Android" src="https://raw.githubusercontent.com/sbaiahmed1/react-native-blur/main/.github/assets/banner-light.png" width="100%" />
  </picture>
</a>

<div align="center">
  <p>
    <a href="https://www.npmjs.com/package/@sbaiahmed1/react-native-blur"><img src="https://img.shields.io/npm/v/@sbaiahmed1/react-native-blur?style=for-the-badge&color=blue" alt="npm version" /></a>
    <a href="https://www.npmjs.com/package/@sbaiahmed1/react-native-blur"><img src="https://img.shields.io/npm/dm/%40sbaiahmed1%2Freact-native-blur?style=for-the-badge" alt="downloads per month" /></a>
    <a href="https://github.com/sbaiahmed1/react-native-blur/blob/main/LICENSE"><img src="https://img.shields.io/github/license/sbaiahmed1/react-native-blur?style=for-the-badge&color=orange" alt="license" /></a>
    <a href="https://github.com/sbaiahmed1/react-native-blur/stargazers"><img src="https://img.shields.io/github/stars/sbaiahmed1/react-native-blur?style=for-the-badge&color=yellow" alt="stars" /></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/New%20Architecture-Required-purple?style=for-the-badge" alt="New Architecture" />
    <img src="https://img.shields.io/badge/iOS%2026+-Liquid%20Glass-blue?style=for-the-badge" alt="Liquid Glass" />
    <a href="https://context7.com/sbaiahmed1/react-native-blur"><img src="https://img.shields.io/badge/Context7-Docs-green?style=for-the-badge" alt="Context7 docs" /></a>
  </p>
</div>

Blur, progressive blur, vibrancy and Liquid Glass for React Native. It draws with UIKit on iOS, its own GPU blur on Android 12 and later, and CSS on the web.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/sbaiahmed1/react-native-blur/main/.github/assets/hero-dark.webp" />
    <img alt="BlurView, ProgressiveBlurView and LiquidGlassView in the example app, on iOS and Android side by side" src="https://raw.githubusercontent.com/sbaiahmed1/react-native-blur/main/.github/assets/hero-light.webp" width="600" />
  </picture>
</p>

## Features

- Blur in the iOS materials with `UIVisualEffectView`, matched on Android and the web
- Progressive blur that fades toward the top, the bottom, a side or the center, with a real ramp on the web too
- Liquid Glass with `UIGlassEffect` on iOS 26+, a GPU shader on Android 13+ and an SVG filter on the web, with a blur in its place elsewhere
- `isLiquidGlassAvailable()` and the `useLiquidGlassAvailable()` hook to check whether glass renders
- Vibrancy on iOS, in every `UIVibrancyEffectStyle` with `effectStyle`, and glass that merges with nearby glass on iOS 26+ and the web
- Blur props that [animate with Reanimated](https://sbaiahmed1.github.io/react-native-blur/docs/reanimated/) on the UI thread
- New Architecture (Fabric) components with full TypeScript types

## Installation

```sh
yarn add @sbaiahmed1/react-native-blur
# then, for iOS:
cd ios && pod install
```

Requirements:

- React Native 0.80+ with the New Architecture, the only one that v5 and later support
- iOS 15.1+, and iOS 26+ built with Xcode 26+ for Liquid Glass
- Android 7.0+ (API 24), and Android 13+ (API 33) for Liquid Glass
- Expo: a development build (Expo Go isn't supported)
- Web: react-native-web, in a browser with [`backdrop-filter`](https://caniuse.com/css-backdrop-filter), and a Chromium browser, Safari or Firefox for Liquid Glass

## Quick start

```tsx
import { BlurView } from '@sbaiahmed1/react-native-blur';

<BlurView blurType="light" blurAmount={20} style={{ flex: 1 }}>
  <Text>Content on top of blur</Text>
</BlurView>;
```

## Documentation

Every component, prop and platform difference is on the [docs site](https://sbaiahmed1.github.io/react-native-blur/docs/):

- [Installation](https://sbaiahmed1.github.io/react-native-blur/docs/installation/)
- [BlurView](https://sbaiahmed1.github.io/react-native-blur/docs/blur-view/), [ProgressiveBlurView](https://sbaiahmed1.github.io/react-native-blur/docs/progressive-blur-view/), [VibrancyView](https://sbaiahmed1.github.io/react-native-blur/docs/vibrancy-view/), [LiquidGlassView](https://sbaiahmed1.github.io/react-native-blur/docs/liquid-glass-view/) and [LiquidGlassContainer](https://sbaiahmed1.github.io/react-native-blur/docs/liquid-glass-container/)
- [Props reference](https://sbaiahmed1.github.io/react-native-blur/docs/props-reference/)
- [Troubleshooting](https://sbaiahmed1.github.io/react-native-blur/docs/troubleshooting/)
- [Migration and breaking changes](https://sbaiahmed1.github.io/react-native-blur/docs/migration/)

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Questions and ideas go to [Discussions](https://github.com/sbaiahmed1/react-native-blur/discussions).

## License

MIT

## Credits

Built with [create-react-native-library](https://github.com/callstack/react-native-builder-bob). On Android 11 and earlier, and in `BlurSwitch`, the blur comes from [QmBlurView](https://github.com/QmDeve/QmBlurView). Android Liquid Glass uses the [AndroidLiquidGlassView](https://github.com/QmDeve/AndroidLiquidGlassView) shader. Both are by QmDeve, under the MIT license.

## Powered by

[![JetBrains logo.](https://resources.jetbrains.com/storage/products/company/brand/logos/jetbrains.svg)](https://jb.gg/OpenSource)

Tooling provided by JetBrains.

This project is tested with [BrowserStack](https://www.browserstack.com).
