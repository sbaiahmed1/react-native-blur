export type IrisGeometry = {
  cx: number;
  cy: number;
  radius: number;
  opening: number;
};

/** The opening's center, as a fraction of the screen height, so a card in the middle sits on the blades. */
const CENTER_Y = 0.25;

/** The opening's radius as a fraction of the screen width. */
const OPENING = 0.34;

const MARGIN = 8;

/** The film iris on a screen: a disc that reaches past every corner, so it covers the screen at any turn. */
export function filmIris(width: number, height: number): IrisGeometry {
  const cx = width / 2;
  const cy = height * CENTER_Y;
  const reach = Math.max(Math.hypot(cx, cy), Math.hypot(cx, height - cy));
  return {
    cx,
    cy,
    radius: Math.ceil(reach) + MARGIN,
    opening: width * OPENING,
  };
}
