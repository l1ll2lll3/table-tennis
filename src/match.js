// Table tennis rules and physics. No Phaser in here, so it can be run and tested on its own.
// x: left/right as seen on screen, y: depth (minus = near the camera), z: height above the floor.
// Side 0 is the near player, side 1 the far one. The net is at y = 0. Time is in seconds.

export const TABLE = { x: 76, y: 130, z: 24, netX: 82, netTop: 34 };

export const TUNING = {
  gravity: 340,
  bounce: 0.88,
  serveSkid: 0.57, // a serve stays low after the receiver's bounce, so it can't be smashed
  ballRadius: 2.5,
  playerSpeed: 185,
  winScore: 11,
  // Where players may stand. y is the distance from the net.
  area: { x: 150, near: 138, far: 200 },
  serveArea: { x: 58, near: 146, far: 165 },
  home: 160,
  // Swing timing: the racket can hit only between activeFrom and activeTo.
  swing: { length: 0.3, activeFrom: 0.02, activeTo: 0.17 },
  // Hit zone around the player. forward is toward the net.
  reach: { forward: 16, z: 36, rx: 34, ry: 32, rz: 30 },
  // time: flight time to the landing point. depth: 0 = at the net, 1 = table end.
  shots: {
    lob: { time: 1.02, depth: 0.76 },
    drive: { time: 0.62, depth: 0.72 },
    smash: { time: 0.44, depth: 0.78 },
    cut: { time: 0.8, depth: 0.64 },
  },
  // Backspin: a cut ball floats low (less gravity), then slows down and stays low after its bounce.
  cut: { gravity: 0.62, slow: 0.62, bounce: 0.72, serveBounce: 0.95 },
  liftTime: 1.15, // driving a cut ball back takes a slower, higher shot
  // A smash needs the ball at least this far above the table. Lower ones are driven into the net.
  smashHeight: 14,
  serveDepth: { lob: 0.85, drive: 0.62, smash: 0.4, cut: 0.5 },
  steer: 50, // how far to the side the ball goes when left or right is held
};

const STEP = 1 / 240;
export const dirOf = (side) => (side === 0 ? 1 : -1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Seconds until a falling ball reaches the table surface. */
export function timeToTable(b) {
  const drop = Math.max(0, b.z - TABLE.z - TUNING.ballRadius);
  return (b.vz + Math.sqrt(b.vz * b.vz + 2 * b.g * drop)) / b.g;
}

export class Match {
  constructor(random = Math.random) {
    this.random = random;
    this.reset();
  }

  reset() {
    this.scores = [0, 0];
    this.firstServer = this.random() < 0.5 ? 0 : 1;
    this.winner = null;
    this.carry = 0;
    this.players = [0, 1].map((side) => ({
      side, x: 0, y: this.homeY(side), moving: false, swingTime: null, shot: 'drive', hasHit: false,
    }));
    this.startPoint();
  }

  homeY(side) {
    return -dirOf(side) * TUNING.home;
  }

  // Two serves each, then one each from 10-10 on.
  get server() {
    const total = this.scores[0] + this.scores[1];
    const deuce = TUNING.winScore - 1;
    const turn = total >= deuce * 2 ? total : Math.floor(total / 2);
    return (this.firstServer + turn) % 2;
  }

  startPoint() {
    this.phase = 'serve'; // serve -> rally -> point -> serve ... -> over
    this.pause = 0;
    this.rally = 0;
    this.lastHitter = null;
    this.isServe = false; // true until the serve has bounced on both sides
    this.serveBounced = false;
    this.canReturn = null; // the side that may hit the ball now
    this.ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: TUNING.gravity, cut: false };
    this.holdBall();
  }

  // True from a cut's bounce on the receiver's side on: the spin has been spent.
  get spinSpent() {
    return this.canReturn !== null || this.phase !== 'rally';
  }

  holdBall() {
    const p = this.players[this.server];
    const dir = dirOf(this.server);
    this.ball.x = p.x + dir * 12;
    this.ball.y = p.y + dir * 14;
    this.ball.z = 40;
  }

  /**
   * inputs: [{ x, y, shot }, ...]. x and y are the direction held, -1 to 1, y plus = up the screen.
   * shot is 'drive', 'lob', 'smash' or 'cut' on the frame its key is pressed, otherwise null.
   */
  update(dt, inputs) {
    const events = [];
    if (this.phase === 'over') return events;
    for (const p of this.players) {
      const input = inputs[p.side];
      if (input.shot) this.pressSwing(p, input, events);
    }
    this.carry += Math.min(dt, 0.1);
    while (this.carry >= STEP) {
      this.carry -= STEP;
      this.step(inputs, events);
    }
    return events;
  }

  pressSwing(p, input, events) {
    if (p.swingTime !== null || this.phase === 'point') return;
    if (this.phase === 'serve' && p.side !== this.server) return;
    p.swingTime = 0;
    p.shot = input.shot;
    p.hasHit = false;
    events.push({ type: 'swing', side: p.side });
    if (this.phase === 'serve') this.serve(p, input, events);
  }

  step(inputs, events) {
    for (const p of this.players) this.movePlayer(p, inputs[p.side]);
    if (this.phase === 'serve') {
      this.holdBall();
      return;
    }
    if (this.phase === 'rally') {
      for (const p of this.players) this.tryHit(p, inputs[p.side], events);
    }
    this.moveBall(events);
    if (this.phase === 'point') {
      this.pause -= STEP;
      if (this.pause <= 0) {
        if (this.winner !== null) {
          this.phase = 'over';
          events.push({ type: 'over', side: this.winner });
        } else {
          this.startPoint();
        }
      }
    }
  }

  movePlayer(p, input) {
    if (p.swingTime !== null) {
      p.swingTime += STEP;
      if (p.swingTime >= TUNING.swing.length) p.swingTime = null;
    }
    let { x, y } = input;
    if (this.phase === 'point') {
      // Walk back into position for the next serve.
      const go = this.winner === null && this.pause < 1.2;
      x = go ? clamp(-p.x / 4, -1, 1) : 0;
      y = go ? clamp((this.homeY(p.side) - p.y) / 4, -1, 1) : 0;
    }
    const length = Math.max(1, Math.hypot(x, y)); // diagonals are not faster
    p.moving = Math.hypot(x, y) > 0.1;
    const area = this.phase === 'serve' && p.side === this.server ? TUNING.serveArea : TUNING.area;
    const back = -dirOf(p.side);
    const travel = (TUNING.playerSpeed * STEP) / length;
    p.x = clamp(p.x + x * travel, -area.x, area.x);
    p.y = back * clamp((p.y + y * travel) * back, area.near, area.far);
  }

  serve(p, input, events) {
    const { gravity: g, bounce, ballRadius, serveDepth, steer } = TUNING;
    const b = this.ball;
    const down = 98;
    const impact = Math.sqrt(down * down + 2 * g * (b.z - TABLE.z - ballRadius));
    const time = (impact - down) / g + (2 * bounce * impact) / g;
    const depth = serveDepth[p.shot] + (this.random() - 0.5) * 0.06;
    b.vx = (input.x * steer + (this.random() - 0.5) * 12 - b.x) / time;
    b.vy = (dirOf(p.side) * depth * TABLE.y - b.y) / time;
    b.vz = -down;
    b.cut = p.shot === 'cut';
    p.hasHit = true;
    this.phase = 'rally';
    this.isServe = true;
    this.lastHitter = p.side;
    events.push({ type: 'hit', side: p.side, shot: 'serve', cut: b.cut, x: b.x, y: b.y, z: b.z });
  }

  tryHit(p, input, events) {
    const { swing, reach, shots, ballRadius, steer } = TUNING;
    if (this.canReturn !== p.side || p.hasHit || p.swingTime === null) return;
    if (p.swingTime < swing.activeFrom || p.swingTime > swing.activeTo) return;
    const b = this.ball;
    const dir = dirOf(p.side);
    const offX = (b.x - p.x) / reach.rx;
    const offY = ((b.y - p.y) * dir - reach.forward) / reach.ry;
    const offZ = (b.z - reach.z) / reach.rz;
    if (offX * offX + offY * offY + offZ * offZ > 1) return;

    const shot = shots[p.shot];
    const tooLow = p.shot === 'smash' && b.z - TABLE.z < TUNING.smashHeight;
    // Rallies slowly speed up. Hitting far in front sends the ball long, hitting late leaves it short.
    const lift = b.cut && p.shot === 'drive' ? TUNING.liftTime : 1;
    const time = shot.time * lift * Math.max(0.85, 1 - this.rally * 0.01);
    b.cut = p.shot === 'cut';
    b.g = TUNING.gravity * (b.cut ? TUNING.cut.gravity : 1);
    const { g } = b;
    const depth = shot.depth + offY * 0.14 + (this.random() - 0.5) * 0.08;
    const targetX = input.x * steer + (1 - Math.abs(input.x)) * b.x * 0.25
      + (this.random() - 0.5) * 12;
    b.vx = (targetX - b.x) / time;
    b.vy = (dir * depth * TABLE.y - b.y) / time;
    b.vz = (TABLE.z + ballRadius - b.z) / time + 0.5 * g * time;
    if (tooLow) {
      const toNet = -b.y / b.vy;
      b.vz = (TABLE.z + 5 - b.z) / toNet + 0.5 * g * toNet;
    }
    p.hasHit = true;
    this.lastHitter = p.side;
    this.canReturn = null;
    this.rally += 1;
    events.push({ type: 'hit', side: p.side, shot: p.shot, cut: b.cut, x: b.x, y: b.y, z: b.z });
  }

  moveBall(events) {
    const { bounce, cut, ballRadius: r } = TUNING;
    const b = this.ball;
    const y0 = b.y;
    const z0 = b.z;
    const { g } = b;
    b.x += b.vx * STEP;
    b.y += b.vy * STEP;
    b.z += b.vz * STEP - 0.5 * g * STEP * STEP;
    b.vz -= g * STEP;

    if (y0 * b.y <= 0 && y0 !== b.y && Math.abs(b.x) < TABLE.netX
        && b.z - r < TABLE.netTop && b.z > TABLE.z) {
      const from = Math.sign(y0) || -Math.sign(b.vy);
      if (b.z > TABLE.netTop) {
        b.vy = -from * Math.min(70, Math.abs(b.vy) * 0.6); // clipped the tape and drops over
        b.vz = 35;
        b.y = -from;
      } else {
        b.vy = from * Math.abs(b.vy) * 0.12;
        b.vx *= 0.3;
        b.y = from * (r + 1);
      }
      b.g = TUNING.gravity;
      events.push({ type: 'net', x: b.x, y: b.y, z: b.z });
    }

    const top = TABLE.z + r;
    if (z0 >= top && b.z < top && Math.abs(b.x) <= TABLE.x && Math.abs(b.y) <= TABLE.y) {
      b.z = top;
      const skids = this.isServe && this.serveBounced && this.phase === 'rally';
      b.vz = -b.vz * (skids ? TUNING.serveSkid : bounce);
      // The spin bites on the receiver's side (a serve bounces on the server's side first).
      if (b.cut && !this.spinSpent && (skids || !this.isServe)) {
        b.vz *= skids ? cut.serveBounce : cut.bounce;
        b.vx *= cut.slow;
        b.vy *= cut.slow;
        b.g = TUNING.gravity;
      }
      events.push({ type: 'bounce', x: b.x, y: b.y, z: TABLE.z });
      if (this.phase === 'rally') this.judgeBounce(b.y < 0 ? 0 : 1, events);
    } else if (b.z < r && b.vz < 0) {
      b.z = r;
      b.vz = -b.vz * 0.6;
      b.vx *= 0.7;
      b.vy *= 0.7;
      if (this.phase === 'rally') this.judgeMiss(events);
    }
    if (this.phase === 'rally' && (Math.abs(b.y) > 270 || Math.abs(b.x) > 260)) this.judgeMiss(events);
    if (Math.abs(b.y) > 300) b.vy = 0; // never fly into the camera
  }

  judgeBounce(side, events) {
    const hitter = this.lastHitter;
    const other = 1 - hitter;
    if (this.isServe && !this.serveBounced) {
      if (side === hitter) this.serveBounced = true;
      else this.score(other, 'serve', events);
    } else if (side === hitter) {
      this.score(other, this.isServe ? 'serve' : 'net', events);
    } else if (this.canReturn === other) {
      this.score(hitter, 'double', events);
    } else {
      this.isServe = false;
      this.canReturn = other;
    }
  }

  // The ball left the table area without another bounce.
  judgeMiss(events) {
    if (this.canReturn !== null) this.score(this.lastHitter, 'missed', events);
    else this.score(1 - this.lastHitter, this.isServe ? 'serve' : 'out', events);
  }

  score(side, reason, events) {
    this.scores[side] += 1;
    this.canReturn = null;
    this.phase = 'point';
    this.pause = 1.5;
    const [mine, theirs] = [this.scores[side], this.scores[1 - side]];
    if (mine >= TUNING.winScore && mine - theirs >= 2) this.winner = side;
    events.push({ type: 'point', side, reason, rally: this.rally });
  }
}
