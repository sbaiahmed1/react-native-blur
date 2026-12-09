export interface Point {
  x: number;
  y: number;
}

/** Where the lens goes on its own, as fractions of the stage: a slow path across the digits. */
export function drift(now: number): Point {
  return { x: 0.5 + 0.28 * Math.sin(now / 1900), y: 0.5 + 0.12 * Math.sin(now / 1100) };
}

/** Moves the lens toward `target` by the same amount per second at any frame rate. */
export function follow(lens: Point, target: Point, elapsed: number): Point {
  const step = 1 - Math.exp(-elapsed / 110);
  return { x: lens.x + (target.x - lens.x) * step, y: lens.y + (target.y - lens.y) * step };
}
