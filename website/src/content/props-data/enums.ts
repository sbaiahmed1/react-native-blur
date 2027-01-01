export const blurTypeValues: { value: string; description: string }[] = [
  { value: 'light', description: 'Draws a light blur.' },
  { value: 'dark', description: 'Draws a dark blur.' },
  { value: 'xlight', description: 'Draws an extra light blur. `BlurView` and `VibrancyView` use it by default.' },
  { value: 'extraDark', description: 'Draws the same material as `systemThickMaterialDark`.' },
  { value: 'regular', description: 'Draws `light` in light mode and `dark` in Dark Mode.' },
  { value: 'prominent', description: 'Draws `xlight` in light mode and `dark` in Dark Mode.' },
  { value: 'systemUltraThinMaterial', description: 'Draws an ultra thin material that follows Dark Mode.' },
  { value: 'systemThinMaterial', description: 'Draws a thin material that follows Dark Mode.' },
  { value: 'systemMaterial', description: 'Draws a material that follows Dark Mode.' },
  { value: 'systemThickMaterial', description: 'Draws a thick material that follows Dark Mode.' },
  { value: 'systemChromeMaterial', description: 'Draws a chrome material that follows Dark Mode.' },
  { value: 'systemUltraThinMaterialLight', description: 'Draws an ultra thin light material.' },
  { value: 'systemThinMaterialLight', description: 'Draws a thin light material.' },
  { value: 'systemMaterialLight', description: 'Draws a light material.' },
  { value: 'systemThickMaterialLight', description: 'Draws a thick light material.' },
  { value: 'systemChromeMaterialLight', description: 'Draws a chrome light material.' },
  { value: 'systemUltraThinMaterialDark', description: 'Draws an ultra thin dark material.' },
  { value: 'systemThinMaterialDark', description: 'Draws a thin dark material.' },
  { value: 'systemMaterialDark', description: 'Draws a dark material.' },
  { value: 'systemThickMaterialDark', description: 'Draws a thick dark material.' },
  { value: 'systemChromeMaterialDark', description: 'Draws a chrome dark material.' },
];

export const vibrancyEffectStyleValues: { value: string; description: string }[] = [
  { value: 'none', description: 'Draws the default vibrancy of the blur type. This is the default.' },
  { value: 'label', description: 'For labels with primary content. Keeps the color of the content.' },
  { value: 'secondaryLabel', description: 'For labels with secondary content.' },
  { value: 'tertiaryLabel', description: 'For labels with tertiary content.' },
  { value: 'quaternaryLabel', description: 'For labels with quaternary content.' },
  { value: 'fill', description: 'For large filled areas with primary content.' },
  { value: 'secondaryFill', description: 'For large filled areas with secondary content.' },
  { value: 'tertiaryFill', description: 'For large filled areas with tertiary content.' },
  { value: 'separator', description: 'For separator lines.' },
];

export const glassTypeValues: { value: string; description: string }[] = [
  { value: 'clear', description: 'Draws clear glass. This is the default.' },
  { value: 'regular', description: 'Draws glass that stands out more than `clear`.' },
];

export const progressiveBlurDirectionValues: { value: string; description: string }[] = [
  { value: 'blurredTopClearBottom', description: 'Blurs the top and fades to clear at the bottom. This is the default.' },
  { value: 'blurredBottomClearTop', description: 'Blurs the bottom and fades to clear at the top.' },
  {
    value: 'blurredCenterClearTopAndBottom',
    description: 'Blurs most in the middle and fades to clear at both edges.',
  },
  { value: 'blurredLeftToClearRight', description: 'Blurs the left and fades to clear at the right.' },
  { value: 'blurredRightToClearLeft', description: 'Blurs the right and fades to clear at the left.' },
  {
    value: 'blurredTopAndBottomClearCenter',
    description: 'Blurs the top and bottom edges and fades to clear in the middle.',
  },
];

export const progressiveBlurFadeCurveValues: { value: string; description: string }[] = [
  {
    value: 'easeIn',
    description: 'Stays light for most of the fade and gets strong close to the fully blurred part. This is the default.',
  },
  {
    value: 'smooth',
    description: 'Starts and ends gently and is at half strength in the middle.',
  },
];
