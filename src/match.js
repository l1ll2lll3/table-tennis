// Table tennis rules and physics. No Phaser in here, so it can be run and tested on its own.
// Units are game pixels (480x270 court, y grows downward) and seconds. Side 0 is left, 1 is right.

export const COURT = {
  width: 480, floor: 240, table: 196, left: 110, right: 370, net: 240, netTop: 180,
};

export const TUNING = {
  gravity: 520,
  bounce: 0.88,
  serveSkid: 0.57, // a serve stays low after the receiver's bounce, so it can't be smashed
  ballRadius: 3,
  playerSpeed: 190,
  winScore: 11,
  // Swing timing: the racket can hit only between activeFrom and activeTo.
  swing: { length: 0.3, activeFrom: 0.02, activeTo: 0.17 },
  // Hit zone, measured from the player's feet toward the net.
  reach: { x: 20, y: -60, rx: 27, ry: 34 },
  // time: flight time to the landing point. depth: 0 = at the net, 1 = table end.
  shots: {
    lob: { time: 1.02, depth: 0.76 },
    drive: { time: 0.62, depth: 0.72 },
    smash: { time: 0.44, depth: 0.78 },
  },
  // A smash needs the ball at least this far above the table. Lower ones are driven into the net.
  smashHeight: 22,
  serveDepth: { lob: 0.85, drive: 0.62, smash: 0.4 },
};

const STEP = 1 / 240;
const dirOf = (side) => (side === 0 ? 1 : -1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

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
      side, x: this.homeX(side), moving: 0, swingTime: null, hasHit: false,
    }));
    this.startPoint();
  }

  homeX(side) {
    return side === 0 ? 76 : COURT.width - 76;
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
    this.ball = { x: 0, y: 0, vx: 0, vy: 0 };
    this.holdBall();
  }

  holdBall() {
    const p = this.players[this.server];
    this.ball.x = p.x + dirOf(this.server) * 22;
    this.ball.y = 156;
  }

  /** inputs: [{ move: -1 to 1, aim: 'lob'|'drive'|'smash', swing: boolean }, ...]. swing = just pressed. */
  update(dt, inputs) {
    const events = [];
    if (this.phase === 'over') return events;
    for (const p of this.players) {
      if (inputs[p.side].swing) this.pressSwing(p, inputs[p.side].aim, events);
    }
    this.carry += Math.min(dt, 0.1);
    while (this.carry >= STEP) {
      this.carry -= STEP;
      this.step(inputs, events);
    }
    return events;
  }

  pressSwing(p, aim, events) {
    if (p.swingTime !== null || this.phase === 'point') return;
    if (this.phase === 'serve' && p.side !== this.server) return;
    p.swingTime = 0;
    p.hasHit = false;
    events.push({ type: 'swing', side: p.side });
    if (this.phase === 'serve') this.serve(p, aim, events);
  }

  step(inputs, events) {
    for (const p of this.players) this.movePlayer(p, inputs[p.side].move);
    if (this.phase === 'serve') {
      this.holdBall();
      return;
    }
    if (this.phase === 'rally') {
      for (const p of this.players) this.tryHit(p, inputs[p.side].aim, events);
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

  movePlayer(p, move) {
    if (p.swingTime !== null) {
      p.swingTime += STEP;
      if (p.swingTime >= TUNING.swing.length) p.swingTime = null;
    }
    p.moving = move;
    if (this.phase === 'point') {
      // Walk back into position for the next serve.
      const gap = this.homeX(p.side) - p.x;
      p.moving = this.winner === null && this.pause < 1.2 && Math.abs(gap) > 1 ? Math.sign(gap) : 0;
    }
    const serving = this.phase === 'serve' && p.side === this.server;
    const near = serving ? 84 : 118; // the server has to stay behind the table
    const [lo, hi] = p.side === 0 ? [20, near] : [COURT.width - near, COURT.width - 20];
    p.x = clamp(p.x + p.moving * TUNING.playerSpeed * STEP, lo, hi);
  }

  depthToX(side, depth) {
    // Where a ball hit by `side` lands on the other half.
    return COURT.net + dirOf(side) * depth * (COURT.right - COURT.net);
  }

  serve(p, aim, events) {
    const { gravity: g, bounce, ballRadius } = TUNING;
    const b = this.ball;
    const down = 150;
    const impact = Math.sqrt(down * down + 2 * g * (COURT.table - ballRadius - b.y));
    const time = (impact - down) / g + (2 * bounce * impact) / g;
    const target = this.depthToX(p.side, TUNING.serveDepth[aim] + (this.random() - 0.5) * 0.06);
    b.vx = (target - b.x) / time;
    b.vy = down;
    p.hasHit = true;
    this.phase = 'rally';
    this.isServe = true;
    this.lastHitter = p.side;
    events.push({ type: 'hit', side: p.side, shot: 'serve', x: b.x, y: b.y });
  }

  tryHit(p, aim, events) {
    const { swing, reach, shots, gravity: g, ballRadius } = TUNING;
    if (this.canReturn !== p.side || p.hasHit || p.swingTime === null) return;
    if (p.swingTime < swing.activeFrom || p.swingTime > swing.activeTo) return;
    const b = this.ball;
    const dir = dirOf(p.side);
    const offX = ((b.x - (p.x + dir * reach.x)) * dir) / reach.rx;
    const offY = (b.y - (COURT.floor + reach.y)) / reach.ry;
    if (offX * offX + offY * offY > 1) return;

    const shot = shots[aim];
    // Rallies slowly speed up. Hitting far in front sends the ball long, hitting late leaves it short.
    const tooLow = aim === 'smash' && COURT.table - b.y < TUNING.smashHeight;
    const time = shot.time * Math.max(0.8, 1 - this.rally * 0.012);
    const depth = shot.depth + offX * 0.2 + (this.random() - 0.5) * 0.08;
    b.vx = (this.depthToX(p.side, depth) - b.x) / time;
    b.vy = (COURT.table - ballRadius - b.y) / time - 0.5 * g * time;
    if (tooLow) {
      const toNet = (COURT.net - b.x) / b.vx;
      b.vy = (COURT.table - 8 - b.y) / toNet - 0.5 * g * toNet;
    }
    p.hasHit = true;
    this.lastHitter = p.side;
    this.canReturn = null;
    this.rally += 1;
    events.push({ type: 'hit', side: p.side, shot: aim, x: b.x, y: b.y });
  }

  moveBall(events) {
    const { gravity: g, bounce, ballRadius: r } = TUNING;
    const b = this.ball;
    const x0 = b.x;
    const y0 = b.y;
    b.x += b.vx * STEP;
    b.y += b.vy * STEP + 0.5 * g * STEP * STEP;
    b.vy += g * STEP;

    if ((x0 - COURT.net) * (b.x - COURT.net) <= 0 && x0 !== b.x
        && b.y + r > COURT.netTop && b.y < COURT.table) {
      const from = Math.sign(x0 - COURT.net) || -Math.sign(b.vx);
      if (b.y < COURT.netTop) {
        b.vx = -from * Math.min(80, Math.abs(b.vx) * 0.6); // clipped the tape and drops over
        b.vy = -50;
        b.x = COURT.net - from;
      } else {
        b.vx = from * Math.abs(b.vx) * 0.12;
        b.x = COURT.net + from * (r + 1);
      }
      events.push({ type: 'net', x: b.x, y: b.y });
    }

    const top = COURT.table - r;
    if (y0 <= top && b.y > top && b.x >= COURT.left && b.x <= COURT.right) {
      b.y = top;
      const skids = this.isServe && this.serveBounced && this.phase === 'rally';
      b.vy = -b.vy * (skids ? TUNING.serveSkid : bounce);
      events.push({ type: 'bounce', x: b.x, y: COURT.table });
      if (this.phase === 'rally') this.judgeBounce(b.x < COURT.net ? 0 : 1, events);
    } else if (b.y > COURT.floor - r && b.vy > 0) {
      b.y = COURT.floor - r;
      b.vy = -b.vy * 0.6;
      b.vx *= 0.7;
      if (this.phase === 'rally') this.judgeMiss(events);
    }
    if (this.phase === 'rally' && (b.x < -40 || b.x > COURT.width + 40)) this.judgeMiss(events);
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
