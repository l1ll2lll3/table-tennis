// Perspective camera behind the near player. tools/make_art.py draws the court with the same numbers.

const CAMERA = { focal: 391, distance: 620, horizon: -72.5, z: 370 };
// The rules keep the table low (24) to make the numbers small. On screen it stands as high as a real one next to
// the players, and heights above it are drawn a little larger, which gives the net its real height too.
const TABLE = { rules: 24, shown: 68, above: 1.37 };

export const VIEW = { width: 480, height: 270 };

const shownHeight = (z) => (z < TABLE.rules ? (z * TABLE.shown) / TABLE.rules : TABLE.shown + (z - TABLE.rules) * TABLE.above);

/** World position -> pixel position, plus the size of one world unit in pixels there. */
export function project(x, y, z) {
  const scale = CAMERA.focal / (CAMERA.distance + y);
  return {
    x: VIEW.width / 2 + x * scale,
    y: CAMERA.horizon + (CAMERA.z - shownHeight(z)) * scale,
    scale,
  };
}

/** The depth at which the floor is this far down the screen. */
export const floorDepth = (screenY) => (CAMERA.focal * CAMERA.z) / (screenY - CAMERA.horizon) - CAMERA.distance;
