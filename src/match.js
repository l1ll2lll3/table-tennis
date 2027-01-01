// Table tennis rules and strokes. The flight of the ball is in physics.js. No Phaser in here, so it can be run and tested on its own.
// x: left/right as seen on screen, y: depth (minus = near the camera), z: height above the floor.
// Side 0 is the near player, side 1 the far one. The net is at y = 0. Time is in seconds.

import {
  CONTACT, PHYSICS, STEP, TABLE, aim, aimAtNet, aimServe, heightAtNet, bounce, fly, overTable, setSpinVector,
} from './physics.js';

export { TABLE };

// Tension is the yardstick (1). Sources are in the README.
// speed, spin: what the rubber gives the ball. grab: how much the incoming spin acts on it.
// keep: share of the incoming spin that stays on the ball. Seen from the other side it is reversed,
// so topspin comes back as backspin. hardness: sponge, on Butterfly's scale; see firmness.
export const RUBBERS = {
  tension: { name: '텐션', hardness: 36, speed: 1, spin: 1, grab: 1, keep: 0 },
  tacky: { name: '점착', hardness: 44, speed: 0.98, spin: 1.2, grab: 1.15, keep: 0 },
  anti: { name: '안티스핀', hardness: 25, speed: 0.8, spin: 0.28, grab: 0.2, keep: 0.45 },
};

export const TUNING = {
  ballRadius: 2.5,
  playerSpeed: 185,
  winScore: 11,
  // Where players may stand. y is the distance from the net.
  area: { x: 150, near: 138, far: 200 },
  serveArea: { x: 58, near: 146, far: 165 },
  home: 160,
  // Swing timing: the racket can hit only between activeFrom and activeTo.
  swing: { length: 0.3, activeFrom: 0.02, activeTo: 0.17 },
  // A serve starts on the open palm, is thrown up (at least 16 cm by the rules) and struck on its way down.
  // Heights are above the floor, 1 is about 1 cm.
  toss: { time: 0.62, from: 27, strike: 40 },
  // Automatic feet: the players run by themselves and the timing of the stroke decides how good it is.
  // speed: running speed. stand: how far beside the ball they stand. reach: how far they can stretch.
  feet: { speed: 150, stand: 22, reach: 47, stretch: 32 },
  // Seconds between the press and the ideal moment. Up to perfect and good; later than late misses the ball.
  // lead: from the press to the contact. hold: an early swing waits until this long before the ideal moment.
  // flick: a chiquita has this share of the time, as the ball is taken early and close to the net.
  timing: { perfect: 0.05, good: 0.115, late: 0.19, lead: 0.03, hold: 0.12, flick: 0.8 },
  // Hit zone around the player. forward is toward the net.
  reach: { forward: 16, z: 36, rx: 34, ry: 32, rz: 30 },
  // Leaning in over the table for a short ball. A ball is short when the top of its bounce is at most far from the net.
  // It is taken at rise of the way up, but not closer to the net than near. across: how far to the forehand side a
  // player still steps round for it. forward, ry: the hit zone with feet moved by hand.
  lean: { near: 50, far: 108, rise: 0.7, across: 40, forward: 52, ry: 46 },
  // time: flight time to the landing point. depth: 0 = at the net, 1 = table end.
  shots: {
    lob: { time: 1.02, depth: 0.76 },
    drive: { time: 0.62, depth: 0.72 },
    smash: { time: 0.32, depth: 0.8 }, // by far the fastest; a low one takes longer, see strike()
    cut: { time: 0.8, depth: 0.64 },
    stop: { time: 0.72, depth: 0.38 }, // a cut that stays just behind the net, see strike()
    side: { time: 0.76, depth: 0.7 },
    flick: { time: 0.44, depth: 0.76 }, // the chiquita; takes longer over a low ball, see strike()
  },
  // How hard the stroke is: base, plus or minus range while holding toward / away from the net.
  power: { base: 0.6, range: 0.35 },
  // Spin put on the ball, 0 to 1, as [least, added at full power]. Plus = topspin, minus = backspin.
  spin: { drive: [0.25, 0.45], lob: [0.05, 0], smash: [0.2, 0], cut: [0, -1], side: [0.1, 0.1], flick: [0.25, 0.4] },
  // Sidespin at full power: of the sidespin stroke, mixed into a drive or cut, and mixed into a serve.
  // slow: a mixed drive or cut flies this much longer, as part of the swing goes sideways.
  // flick: a chiquita always bends, away from the racket arm.
  curve: { alone: 0.5, mixed: 0.3, serve: 0.6, slow: 1.12, flick: 0.6 },
  // On a serve the lob key gives sidespin and the smash key no spin. servePower: a serve's usual spin.
  serveSpin: { drive: [0.35, 0.6], lob: [0, 0], smash: [0, 0], cut: [0, -1] },
  servePower: 0.85,
  maxSpin: { top: 1.1, back: 1, side: 0.95 },
  // A hard sponge gives more to a hard stroke and less to a soft one. A soft sponge is the opposite.
  firmness: 0.4,
  // What the incoming spin does to a return that does not match it. See contact().
  misread: { free: 0.15, long: 0.9, float: 0.45, floatTime: 0.5, dip: 170, dipMost: 38, shift: 120, odd: 1.6, weak: 0.2 },
  // Cutting a topspin ball: how much it climbs, and how much a firm stroke holds it down.
  chop: { climb: 1.6, hold: 0.4 },
  liftTime: 1.15, // driving a cut ball back takes a slower, higher shot
  // A smash needs the ball at least this far above the table. Lower ones are driven into the net.
  smashHeight: 14,
  // Where a serve lands. A short one has to be fetched over the table, a long one lands near the end.
  // A short cut lands a little further on, as it hardly moves forward after its bounce.
  serveDepth: { short: { lob: 0.36, drive: 0.31, smash: 0.36, cut: 0.42 }, long: { lob: 0.84, drive: 0.84, smash: 0.84, cut: 0.86 } },
  steer: 50, // how far to the side the ball goes when left or right is held
};

export const dirOf = (side) => (side === 0 ? 1 : -1);

// What the timing does to a stroke. time: flight time. steer: how far to the side it can be aimed.
// scatter: how far off the length can be. forgive: how much more of the incoming spin it copes with.
export const QUALITY = {
  perfect: { time: 0.88, steer: 62, scatter: 0.05, spin: 1.1, forgive: 0.1, pull: 0, short: 0 },
  good: { time: 1, steer: 48, scatter: 0.1, spin: 1, forgive: 0, pull: 0, short: 0 },
  off: { time: 1.25, steer: 34, scatter: 0.56, spin: 0.6, forgive: 0, pull: 30, short: 0.06 },
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Speed and spin of a rubber for a stroke of this power. */
export function response(rubber, power) {
  const { hardness, speed, spin } = RUBBERS[rubber];
  const hard = (hardness - RUBBERS.tension.hardness) / 8;
  const gain = 1 + TUNING.firmness * hard * (power - TUNING.power.base);
  return { speed: speed * (1 + (gain - 1) / 2), spin: spin * gain };
}

/**
 * What the incoming spin does to a stroke. All 0 when the stroke suits the spin.
 * pop: goes too long or floats up. dip: falls toward the net. shift: pushed sideways.
 */
export function contact(shot, power, { top, side }, rubber = 'tension', forgive = 0) {
  const { grab } = RUBBERS[rubber];
  const back = Math.max(0, -top);
  const over = Math.max(0, top);
  let up = 0;
  if (shot === 'drive') {
    // Brushing up has to match the backspin: too much flies long, too little drops into the net.
    // Against topspin a timid stroke just lets the ball climb off the racket.
    if (back > 0) up = power - back;
    else up = Math.max(0, over - power);
  } else if (shot === 'side') {
    // Brushing round the side minds the other spins less, but still has to match them.
    up = (back > 0 ? power - back : Math.max(0, over - power)) * 0.6;
  } else if (shot === 'flick') {
    // The wrist brings so much spin of its own that the incoming one matters little.
    up = (back > 0 ? power - back : Math.max(0, over - power)) * 0.35;
  } else if (shot === 'cut') {
    // Slicing under topspin sends it up. A firm chop holds it better.
    if (back > 0) up = Math.min(0, power - back) * 0.5;
    else up = Math.max(0, over * TUNING.chop.climb - power * TUNING.chop.hold);
  } else if (shot === 'lob') {
    up = over * 0.5 - back * 0.4;
  } else {
    up = -back * 0.7;
  }
  const passive = shot === 'cut' || shot === 'lob';
  if (passive) up += Math.abs(side) * 0.4;
  up *= grab;
  const { shift } = TUNING.misread;
  const free = TUNING.misread.free + forgive;
  return {
    pop: Math.max(0, up - free),
    dip: Math.max(0, -up - free),
    shift: -side * grab * shift * (passive ? 1 : shot === 'flick' ? 0.35 : 1 - power * 0.4),
  };
}

/**
 * Where and when (in seconds) this side should meet the ball: near the top of its bounce,
 * as far as the court allows. bounced: the ball has already bounced on this side.
 */
export function intercept(b, side, { bounced = false, isServe = false } = {}) {
  const at = { ...b };
  let landed = bounced;
  const least = TABLE.y - (b.cut || isServe ? 20 : 4);
  const wanted = () => Math.min(TUNING.area.far + 10, Math.max(least, Math.abs(at.y) + Math.abs(at.vy) * 0.24));
  let depth = landed ? wanted() : Infinity;
  let n = 0;
  for (; n < 3 / STEP && Math.abs(at.y) < depth; n += 1) {
    const above = at.z >= CONTACT;
    fly(at);
    if (above && at.z < CONTACT && overTable(at)) {
      if (landed) break; // too short to wait for: take it just before it bounces again
      landed = true;
      bounce(at);
      depth = wanted();
    } else if (at.z < 8) break;
  }
  return {
    x: at.x,
    y: -dirOf(side) * Math.max(95, Math.abs(at.y) - (Math.abs(at.y) < depth ? 8 : 0)),
    z: at.z,
    time: n * STEP,
  };
}

/**
 * Where and when a short ball can be taken with a chiquita: over the table, just before the top of its bounce.
 * null when the ball is not short.
 */
export function shortSpot(b, side, bounced = false) {
  const { near, far, rise } = TUNING.lean;
  const at = { ...b };
  let up = bounced ? at.vz : 0; // speed off the bounce, once it has landed
  let spot = null;
  for (let n = 0; n < 3 / STEP; n += 1) {
    if (up && !spot && at.vz <= up * (1 - rise) && Math.abs(at.y) >= near) spot = { x: at.x, y: at.y, z: at.z, time: n * STEP };
    if (up && at.vz <= 0) return spot && overTable(at) && Math.abs(at.y) <= far ? spot : null;
    const above = at.z >= CONTACT;
    fly(at);
    if (above && at.z < CONTACT) {
      if (!overTable(at) || at.y * dirOf(side) > 0) return null;
      bounce(at);
      up = at.vz;
    }
  }
  return null;
}

export class Match {
  /**
   * auto: null, or { speed: [near, far], reaction: [near, far] } for automatic feet.
   * bestOf: 1, 3 or 5 games; more than half of them win the match.
   * every: all of them are played, even when it is already decided, as in the groups of a tournament.
   */
  constructor(random = Math.random, rubbers = ['tension', 'tension'], auto = null, bestOf = 1, every = false) {
    this.bestOf = bestOf;
    this.every = every;
    this.random = random;
    this.auto = auto;
    this.clock = 0;
    this.rubbers = rubbers;
    this.reset();
  }

  reset() {
    this.scores = [0, 0]; // points in this game
    this.games = [0, 0]; // games won
    this.history = []; // final scores of the games so far
    this.gameWinner = null; // set from the last point of a game until the next game starts
    this.firstServer = this.random() < 0.5 ? 0 : 1;
    this.winner = null;
    this.carry = 0;
    this.players = [0, 1].map((side) => ({
      side, x: 0, y: this.homeY(side), moving: false, swingTime: null, shot: 'drive', hasHit: false,
      meet: null, pressedAt: null, // only with automatic feet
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
    this.phase = 'serve'; // serve -> toss -> rally -> point -> serve ... -> over
    this.pause = 0;
    this.toss = null; // while the ball is thrown up: { time, input }
    this.rally = 0;
    this.lastHitter = null;
    this.isServe = false; // true until the serve has bounced on both sides
    this.serveBounced = false;
    this.canReturn = null; // the side that may hit the ball now
    this.short = false; // ... and the ball is short enough for a chiquita
    this.ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, cut: false, top: 0, side: 0, pace: 0, odd: false };
    this.lastContact = null; // what the spin did to the last return
    for (const p of this.players) p.meet = p.pressedAt = null;
    this.holdBall();
  }

  holdBall() {
    const p = this.players[this.server];
    const dir = dirOf(this.server);
    const { time, from, strike } = TUNING.toss;
    const t = this.toss ? this.toss.time : 0;
    const up = (strike - from) / time + 0.5 * PHYSICS.gravity * time;
    this.ball.x = p.x + dir * (9 + (3 * t) / time);
    this.ball.y = p.y + dir * 14;
    this.ball.z = from + up * t - 0.5 * PHYSICS.gravity * t * t;
  }

  /**
   * inputs: [{ x, y, shot }, ...]. x and y are the direction held, -1 to 1, y plus = up the screen.
   * power (optional) sets the spin of a serve and, with automatic feet, the strength of a stroke.
   * curve (optional, only with automatic feet): -1 or 1 bends a stroke or serve to the left or right.
   * short (optional): a cut that stays just behind the net.
   * shot is 'drive', 'lob', 'smash', 'cut', 'side' (a rally stroke only) or 'flick' (see canFlick) on the frame its key is pressed, otherwise null.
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
    if (p.swingTime !== null || this.phase === 'point' || this.phase === 'toss') return;
    if (this.phase === 'serve' && p.side !== this.server) return;
    if (this.auto && this.phase === 'rally') {
      if (this.canReturn !== p.side || p.pressedAt !== null) return; // nothing to hit yet
      p.pressedAt = this.clock;
      p.order = { ...input }; // the keys may be let go before the racket arrives
    }
    p.shot = input.shot;
    if (this.phase === 'serve') {
      // The keys held now decide the serve, so it does not matter when they are let go.
      this.phase = 'toss';
      this.toss = { time: 0, input: { ...input } };
      return;
    }
    p.swingTime = 0;
    p.hasHit = false;
    events.push({ type: 'swing', side: p.side });
  }

  step(inputs, events) {
    this.clock += STEP;
    for (const p of this.players) this.movePlayer(p, inputs[p.side]);
    if (this.phase === 'serve') {
      this.holdBall();
      return;
    }
    if (this.phase === 'toss') {
      this.toss.time = Math.min(TUNING.toss.time, this.toss.time + STEP);
      this.holdBall();
      if (this.toss.time >= TUNING.toss.time) this.serve(this.players[this.server], this.toss.input, events);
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
          if (this.gameWinner !== null) {
            // Whoever received first in one game serves first in the next.
            this.gameWinner = null;
            this.scores = [0, 0];
            this.firstServer = 1 - this.firstServer;
          }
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
    let { x, y } = this.auto ? this.feet(p) : input;
    if (this.phase === 'point') {
      // Walk back into position for the next serve.
      const go = this.winner === null && this.pause < 1.2;
      x = go ? clamp(-p.x / 4, -1, 1) : 0;
      y = go ? clamp((this.homeY(p.side) - p.y) / 4, -1, 1) : 0;
    }
    if (this.phase === 'toss' && p.side === this.server) x = y = 0; // feet planted
    const length = Math.max(1, Math.hypot(x, y)); // diagonals are not faster
    p.moving = Math.hypot(x, y) > 0.1;
    const area = (this.phase === 'serve' || this.phase === 'toss') && p.side === this.server ? TUNING.serveArea : TUNING.area;
    const back = -dirOf(p.side);
    const speed = this.auto ? TUNING.feet.speed * this.auto.speed[p.side] : TUNING.playerSpeed;
    const travel = (speed * STEP) / length;
    p.x = clamp(p.x + x * travel, -area.x, area.x);
    p.y = back * clamp((p.y + y * travel) * back, area.near, area.far);
  }

  /** Works out where this side will meet the ball and from which side it is struck. */
  prepare(side) {
    const p = this.players[side];
    const dir = dirOf(side);
    const bounced = this.canReturn === side;
    const spot = intercept(this.ball, side, { bounced, isServe: this.isServe });
    const { stand } = TUNING.feet;
    // Forehand unless the backhand is clearly nearer. The choice stays once it is made.
    const across = (spot.x - p.x) * dir;
    // A high ball is worth running around the backhand for: it can be smashed.
    const high = this.isHigh(spot);
    // A short low ball is met in front of the body with the backhand, ready for a chiquita.
    const short = high ? null : this.flickSpot(side, bounced);
    const hand = p.meet?.hand ?? (across > (high ? -35 : short ? TUNING.lean.across : -8) ? 1 : -1);
    p.meet = {
      ...spot,
      hand,
      flick: short && hand < 0 ? { ...short, at: this.clock + short.time } : null,
      at: this.clock + spot.time,
      from: p.meet?.from ?? this.clock + this.auto.reaction[side],
      standX: spot.x - hand * dir * stand,
      standY: spot.y - dir * TUNING.reach.forward,
    };
  }

  /** Where automatic feet want to go, as a direction. */
  feet(p) {
    let x = 0;
    let y = this.homeY(p.side);
    if (this.phase === 'rally' && this.lastHitter !== p.side) {
      if (!p.meet || this.clock < p.meet.from) return { x: 0, y: 0 };
      x = p.meet.standX;
      y = p.meet.standY;
    }
    return { x: clamp((x - p.x) / 6, -1, 1), y: clamp((y - p.y) / 6, -1, 1) };
  }

  /** Where this side could take the ball with a chiquita, or null. It is a stroke against short serves and short cuts. */
  flickSpot(side, bounced) {
    return this.rally === 0 || this.ball.cut ? shortSpot(this.ball, side, bounced) : null;
  }

  /** Is a ball met here high enough for a smash? */
  isHigh(meet) {
    return meet.z - TABLE.z > TUNING.smashHeight + 2;
  }

  /** How much more time than usual this player has to hit the ball well; 1 = usual. Practice changes it. */
  easeOf() {
    return 1;
  }

  /** Automatic feet: is there still time for a chiquita? */
  canFlick(side) {
    const { flick, late } = TUNING.timing;
    const spot = this.canReturn === side ? this.players[side].meet?.flick : null;
    return Boolean(spot) && this.clock <= spot.at + late * flick * this.easeOf(this.players[side], 'flick');
  }

  /** Automatic feet: once the swing meets the ball, how well was it timed? null = no contact now. */
  timing(p) {
    if (this.canReturn !== p.side || p.pressedAt === null || p.hasHit) return null;
    const { perfect, good, late, lead, hold } = TUNING.timing;
    const flick = p.shot === 'flick';
    const ease = this.easeOf(p, p.shot) * (flick ? TUNING.timing.flick : 1);
    const { at } = flick ? p.meet.flick : p.meet;
    if (this.clock < Math.max(p.pressedAt + lead, at - hold)) return null;
    const error = p.pressedAt - at;
    const gap = Math.abs(this.ball.x - p.x);
    if (error > late * ease || gap > TUNING.feet.reach) return null;
    const size = Math.abs(error) / ease;
    let grade = size <= perfect ? 'perfect' : size <= good ? 'good' : 'off';
    const stretched = gap > TUNING.feet.stretch;
    if (stretched) grade = grade === 'perfect' ? 'good' : 'off';
    return { grade, error, label: grade !== 'off' ? grade : stretched && size <= good ? 'stretch' : error < 0 ? 'early' : 'late' };
  }

  /** 0.25 to 0.95: holding toward the net hits harder, holding away hits softer. */
  powerOf(p, input) {
    const { base, range } = TUNING.power;
    return base + range * clamp(input.y * dirOf(p.side), -1, 1);
  }

  setSpin(shot, [least, added], power, rubber) {
    const { maxSpin } = TUNING;
    const b = this.ball;
    const own = (least + added * power) * response(rubber, power).spin;
    b.top = clamp(own - b.top * RUBBERS[rubber].keep, -maxSpin.back, maxSpin.top);
    b.cut = shot === 'cut' && b.top < 0;
    b.odd = RUBBERS[rubber].keep > 0; // the spin does not match the stroke, so it is hard to read
    b.side = 0;
  }

  serve(p, input, events) {
    const { serveDepth, steer } = TUNING;
    const b = this.ball;
    const long = input.y * dirOf(p.side) > 0; // toward the net is held
    const depth = serveDepth[long ? 'long' : 'short'][p.shot] + (this.random() - 0.5) * 0.06;
    const power = input.power ?? TUNING.servePower;
    const rubber = this.rubbers[p.side];
    this.setSpin(p.shot, TUNING.serveSpin[p.shot], power, rubber);
    if (p.shot === 'lob') {
      // Curves toward the side held, or to the server's right.
      b.side = (Math.sign(input.x) || dirOf(p.side))
        * Math.min(TUNING.maxSpin.side, power * response(rubber, power).spin);
    } else if (this.auto && input.curve && (p.shot === 'drive' || p.shot === 'cut')) {
      b.side = input.curve * TUNING.curve.serve * power * response(rubber, power).spin;
    }
    const dir = dirOf(p.side);
    setSpinVector(b, dir);
    const x = input.x * steer * (b.side ? 0 : 1) + (this.random() - 0.5) * 12;
    b.pace = 0;
    // From a corner a full sidespin may leave the table: then use a little less.
    for (let n = 0; n < 8 && !aimServe(b, x, dir * depth * TABLE.y); n += 1) {
      b.side *= 0.85;
      setSpinVector(b, dir);
    }
    p.swingTime = 0;
    p.hasHit = true;
    this.phase = 'rally';
    this.isServe = true;
    this.lastHitter = p.side;
    events.push({ type: 'hit', side: p.side, shot: 'serve', kind: p.shot, power, long, curve: Math.sign(b.side), cut: b.cut, x: b.x, y: b.y, z: b.z });
  }

  tryHit(p, input, events) {
    const { swing, reach } = TUNING;
    if (this.auto) {
      const timed = this.timing(p);
      if (timed) this.strike(p, p.order, 0, timed, events);
      return;
    }
    if (this.canReturn !== p.side || p.hasHit || p.swingTime === null) return;
    if (p.swingTime < swing.activeFrom || p.swingTime > swing.activeTo) return;
    const b = this.ball;
    const dir = dirOf(p.side);
    // The smash key takes a short low ball with a chiquita, leaning in for it.
    const flick = p.shot === 'smash' && this.short && b.z - TABLE.z < TUNING.smashHeight;
    const { forward, ry } = flick ? TUNING.lean : reach;
    const offX = (b.x - p.x) / reach.rx;
    const offY = ((b.y - p.y) * dir - forward) / ry;
    const offZ = (b.z - reach.z) / reach.rz;
    if (offX * offX + offY * offY + offZ * offZ > 1) return;
    if (flick) p.shot = 'flick';
    this.strike(p, input, offY, null, events);
  }

  /** timed: how well it was timed with automatic feet, otherwise null. */
  strike(p, input, offY, timed, events) {
    const { shots } = TUNING;
    const b = this.ball;
    const dir = dirOf(p.side);
    const q = timed && QUALITY[timed.grade];
    const steer = q ? q.steer : TUNING.steer;
    const hand = p.shot === 'flick' || (b.x - p.x) * dir < 0 ? -1 : 1;
    const shot = shots[p.shot === 'cut' && input.short ? 'stop' : p.shot];
    const tooLow = p.shot === 'smash' && b.z - TABLE.z < TUNING.smashHeight;
    // Rallies slowly speed up. Hitting far in front sends the ball long, hitting late leaves it short.
    const { misread } = TUNING;
    const power = input.power ?? this.powerOf(p, input);
    const rubber = this.rubbers[p.side];
    const was = contact(p.shot, power, b, rubber, q ? q.forgive : 0);
    this.lastContact = { ...was, shot: p.shot, top: b.top, side: b.side };
    const passive = p.shot === 'cut' || p.shot === 'lob';
    const flick = p.shot === 'flick';
    const lift = b.cut && (p.shot === 'drive' || p.shot === 'side') ? TUNING.liftTime : 1;
    const bent = q && input.curve && p.shot !== 'side' && !flick ? TUNING.curve.slow : 1;
    const time = shot.time * bent * lift * Math.max(0.85, 1 - this.rally * 0.01)
      * (p.shot === 'drive' ? 1.12 - 0.2 * power : 1) * (1 + was.pop * (passive ? misread.floatTime : 0))
      / response(rubber, power).speed * (q ? q.time : 1);
    this.setSpin(p.shot, TUNING.spin[p.shot], power, rubber);
    if (q) b.top *= q.spin;
    if (flick) {
      // The racket goes from the belly out to the racket side and takes the ball round with it.
      b.side = -dir * TUNING.curve.flick * power * response(rubber, power).spin * (q ? q.spin : 1);
    } else if (q && input.curve) {
      const { alone, mixed } = TUNING.curve;
      b.side = input.curve * (p.shot === 'side' ? alone : mixed) * power * response(rubber, power).spin * q.spin;
    }
    setSpinVector(b, dir);
    const depth = shot.depth + offY * 0.14 + (this.random() - 0.5) * (q ? q.scatter : 0.08) - (q ? q.short : 0)
      + was.pop * (passive ? misread.float : misread.long);
    const targetX = input.x * steer + (1 - Math.abs(input.x)) * b.x * 0.25
      + (this.random() - 0.5) * 12 + was.shift
      // Too early pulls the ball across the body, too late pushes it out to the racket side.
      + (q ? Math.sign(timed.error) * q.pull * hand * dir : 0);
    const targetY = dir * depth * TABLE.y;
    aim(b, targetX, targetY, time);
    let flight = time;
    // As flat and fast as the net allows.
    while ((flick || (p.shot === 'smash' && !tooLow)) && flight < (flick ? 0.8 : 0.6) && heightAtNet(b) < TABLE.netTop + 4) {
      flight *= 1.06;
      aim(b, targetX, targetY, flight);
    }
    b.pace = Math.abs(targetY - b.y) / flight;
    if (was.dip > 0) b.vz -= (Math.min(misread.dipMost, was.dip * misread.dip) * b.vy) / -b.y;
    if (tooLow) aimAtNet(b, TABLE.z + 5);
    p.hasHit = true;
    this.lastHitter = p.side;
    this.canReturn = null;
    this.rally += 1;
    if (this.auto) {
      p.meet = p.pressedAt = null;
      this.players[1 - p.side].pressedAt = null;
      this.prepare(1 - p.side);
    }
    events.push({ type: 'hit', side: p.side, shot: p.shot, power, hand, curve: Math.sign(b.side), timing: timed && timed.label, cut: b.cut, x: b.x, y: b.y, z: b.z });
  }

  moveBall(events) {
    const { ballRadius: r } = TUNING;
    const b = this.ball;
    const y0 = b.y;
    const z0 = b.z;
    fly(b);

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
      b.wx *= 0.3; // the net takes most of the spin off
      b.wy *= 0.3;
      b.wz *= 0.3;
      events.push({ type: 'net', x: b.x, y: b.y, z: b.z });
    }

    if (z0 >= CONTACT && b.z < CONTACT && overTable(b)) {
      bounce(b);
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
      if (side === hitter) {
        this.serveBounced = true;
        if (this.auto) this.prepare(other);
      } else this.score(other, 'serve', events);
    } else if (side === hitter) {
      this.score(other, this.isServe ? 'serve' : 'net', events);
    } else if (this.canReturn === other) {
      this.score(hitter, 'double', events);
    } else {
      this.canReturn = other;
      this.short = this.flickSpot(other, true) !== null;
      if (this.auto) this.prepare(other); // a net cord may have changed the path
      this.isServe = false;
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
    events.push({ type: 'point', side, reason, rally: this.rally });
    this.judgeGame(side, events);
  }

  judgeGame(side, events) {
    const [mine, theirs] = [this.scores[side], this.scores[1 - side]];
    if (mine < TUNING.winScore || mine - theirs < 2) return;
    this.gameWinner = side;
    this.games[side] += 1;
    this.history.push([...this.scores]);
    if (this.every ? this.history.length === this.bestOf : this.games[side] > this.bestOf / 2) this.winner = this.games[0] > this.games[1] ? 0 : 1;
    else this.pause = 3; // time to look at the score
    events.push({ type: 'game', side });
  }
}
