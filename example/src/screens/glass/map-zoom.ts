/** The map's zoom range and the step of each zoom button. */
export const ZOOM = { min: 1, max: 1.75, step: 0.25 };

/** How far the map pans on its clock, in points, once it is zoomed in. */
export const PAN = 48;

/** How far the map pans at `zoom`. At the lowest zoom the 160% layer has too little overscan for the pan, so the map holds still there and pans fully one step in. */
export function panReach(zoom: number): number {
  return PAN * Math.min(1, Math.max(0, (zoom - ZOOM.min) / ZOOM.step));
}
