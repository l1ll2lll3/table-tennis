// How the ball flies and bounces. Lengths are in cm, spin in radians per second.
// The game runs in slow motion, at SLOW times real speed.
// Drag and the Magnus force depend on distance travelled, so only gravity and spin need scaling.
// Values: Gossard et al., TT3D, https://arxiv.org/abs/2504.10035

export const TABLE = { x: 76, y: 130, z: 24, netX: 82, netTop: 34 };

const SLOW = 0.59; // game speed / real speed
export const PHYSICS = {
  gravity: 981 * SLOW * SLOW,
  drag: 3.8e-4 / 2.7e-3 / 100, // per cm: drag constant / mass of the ball
  magnus: 4.86e-6 / 2.7e-3,
  restitution: 0.85,
  friction: 0.3,
  radius: 2,
  fullSpin: 70 * 2 * Math.PI * SLOW, // spin amount 1 = 70 real turns a second
  // Not real: sidespin bends the ball this many times more, so that the curve is easy to see.
  sideBoost: 3.7,
  // Part of the sidespin that is corkscrew spin, which makes the ball jump sideways at the bounce.
  sideTilt: 0.5,
};

export const STEP = 1 / 240;
export const CONTACT = TABLE.z + 2.5; // height of the ball's centre when it touches the table

/** Turns spin amounts (top: plus = topspin, side: plus = curves right on screen) into a spin vector. */
export function setSpinVector(b, dir) {
  const { fullSpin, sideTilt } = PHYSICS;
  b.wx = -b.top * dir * fullSpin;
  b.wy = b.side * sideTilt * fullSpin;
  b.wz = -b.side * dir * fullSpin;
}

/** Moves the ball by one STEP through the air. */
export function fly(b) {
  const { gravity, drag, magnus, sideBoost } = PHYSICS;
  const slow = drag * Math.hypot(b.vx, b.vy, b.vz);
  const ax = -slow * b.vx + magnus * (b.wy * b.vz - b.wz * b.vy * sideBoost);
  const ay = -slow * b.vy + magnus * (b.wz * b.vx - b.wx * b.vz);
  const az = -slow * b.vz + magnus * (b.wx * b.vy - b.wy * b.vx) - gravity;
  b.vx += ax * STEP;
  b.vy += ay * STEP;
  b.vz += az * STEP;
  b.x += b.vx * STEP;
  b.y += b.vy * STEP;
  b.z += b.vz * STEP;
}

/** Bounce on the table: friction turns spin into speed and speed into spin until the ball rolls. */
export function bounce(b) {
  const { restitution: e, friction, radius: r } = PHYSICS;
  // Speed of the ball's lowest point over the table.
  const sx = b.vx - r * b.wy;
  const sy = b.vy + r * b.wx;
  const slip = Math.hypot(sx, sy);
  const grip = slip > 0 ? Math.min(0.4, (friction * (1 + e) * Math.abs(b.vz)) / slip) : 0;
  b.vx -= grip * sx;
  b.vy -= grip * sy;
  b.wx -= (1.5 * grip * sy) / r;
  b.wy += (1.5 * grip * sx) / r;
  b.vz = -b.vz * e;
  b.z = CONTACT;
}

export const overTable = (b) => Math.abs(b.x) <= TABLE.x && Math.abs(b.y) <= TABLE.y;

/** Where the ball next comes down to table height, or null. */
export function landing(ball) {
  const b = { ...ball };
  for (let n = 0; n < 720; n += 1) {
    const above = b.z >= CONTACT;
    fly(b);
    if (above && b.z < CONTACT) return b;
  }
  return null;
}

/** Sets the ball's velocity so that it is at (x, y) at table height after this many seconds. */
export function aim(ball, x, y, time) {
  const steps = Math.max(1, Math.round(time / STEP));
  ball.vx = (x - ball.x) / time;
  ball.vy = (y - ball.y) / time;
  ball.vz = (CONTACT - ball.z) / time + 0.5 * PHYSICS.gravity * time;
  for (let n = 0; n < 12; n += 1) {
    const b = { ...ball };
    for (let i = 0; i < steps; i += 1) fly(b);
    const miss = [x - b.x, y - b.y, CONTACT - b.z];
    ball.vx += miss[0] / time;
    ball.vy += miss[1] / time;
    ball.vz += miss[2] / time;
    if (Math.hypot(...miss) < 0.3) break;
  }
}

/** How high the ball will be when it reaches the net. */
export function heightAtNet(ball) {
  const b = { ...ball };
  for (let n = 0; n < 720 && b.y * ball.y > 0; n += 1) fly(b);
  return b.z;
}

/** Changes the upward speed so that the ball reaches the net at this height. */
export function aimAtNet(ball, height) {
  for (let n = 0; n < 6; n += 1) {
    const b = { ...ball };
    let time = 0;
    while (b.y * ball.y > 0 && time < 2) {
      fly(b);
      time += STEP;
    }
    ball.vz += (height - b.z) / time;
  }
}

/**
 * Sets the velocity of a serve: down onto the server's side, over the net, landing at (x, y).
 * Of the serves that work it takes the one that passes lowest over the net.
 */
export function aimServe(ball, x, y) {
  let best = null;
  for (let down = -20; down <= 260; down += 20) {
    const start = { ...ball, vx: (x - ball.x) / 0.8, vy: (y - ball.y) / 0.8, vz: -down };
    let end = null;
    for (let n = 0; n < 14; n += 1) {
      end = tryServe(start);
      if (!end) break;
      const miss = [x - end.x, y - end.y];
      if (Math.hypot(...miss) < 0.5) break;
      start.vx += (miss[0] / end.time) * 0.9;
      start.vy += (miss[1] / end.time) * 0.9;
      end = null;
    }
    if (end && end.own && end.net > TABLE.netTop + 4 && (!best || end.net < best.net)) {
      best = { vx: start.vx, vy: start.vy, vz: start.vz, net: end.net };
    }
  }
  if (!best) return false;
  ball.vx = best.vx;
  ball.vy = best.vy;
  ball.vz = best.vz;
  return true;
}

function tryServe(start) {
  const b = { ...start };
  let own = null;
  let net = -Infinity;
  for (let n = 0; n < 600; n += 1) {
    const above = b.z >= CONTACT;
    const side = b.y;
    fly(b);
    if (side * b.y <= 0) net = b.z;
    if (above && b.z < CONTACT) {
      if (own !== null) return { x: b.x, y: b.y, time: n * STEP, own, net };
      // Keep clear of the edge and of the net.
      own = overTable(b) && Math.abs(b.y) < TABLE.y - 3 && b.y * start.y > 0;
      bounce(b);
    }
  }
  return null;
}
