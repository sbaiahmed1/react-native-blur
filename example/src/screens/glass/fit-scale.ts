type Scale = { size: number; apart: number; spacing: number };

const MARGIN = 16;

/** The three buttons' scale shrunk to fit `width` when they are apart, with a margin on each side. A screen wide enough keeps the scale as it is. */
export function fitScale(scale: Scale, width: number): Scale {
  const apartWidth = 3 * scale.size + 2 * scale.apart;
  const k = Math.min(1, (width - 2 * MARGIN) / apartWidth);
  if (k >= 1) return scale;
  return {
    size: scale.size * k,
    apart: scale.apart * k,
    spacing: scale.spacing * k,
  };
}
