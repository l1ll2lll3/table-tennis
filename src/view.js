// Perspective camera behind the near player. tools/make_art.py draws the court with the same numbers.

const CAMERA = { focal: 735, distance: 620, horizon: -74, z: 193 };

export const VIEW = { width: 480, height: 270 };

/** World position -> pixel position, plus the size of one world unit in pixels there. */
export function project(x, y, z) {
  const scale = CAMERA.focal / (CAMERA.distance + y);
  return {
    x: VIEW.width / 2 + x * scale,
    y: CAMERA.horizon + (CAMERA.z - z) * scale,
    scale,
  };
}
