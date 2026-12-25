// One practice session: a coach feeds balls to the near player, who plays them as well as the trained skill allows.
// See career.js for what a session is worth.

import { Cpu, RITUAL } from './cpu.js';
import { Match, dirOf } from './match.js';
import { STEP, TABLE, aim, aimServe, setSpinVector } from './physics.js';

export const BALLS = 10;
const RUN_TIME = 7; // seconds of running
export const TARGET = 18; // how close to its middle a serve has to land

// What the coach feeds. x: to the side, depth: 0 = at the net, 1 = table end, time: flight, top: spin.
const FEEDS = {
  drive: [{ shot: 'drive', depth: 0.74, time: 0.72, top: 0.2 }, { shot: 'cut', depth: 0.7, time: 0.85, top: -0.45 }],
  cut: [{ shot: 'cut', depth: 0.7, time: 0.85, top: -0.5 }, { shot: 'cut', depth: 0.6, time: 0.85, top: -0.3 }],
  smash: [{ shot: 'lob', depth: 0.62, time: 1.1, top: 0 }],
  feet: [{ shot: 'drive', depth: 0.74, time: 0.5, top: 0.15 }],
};
// Short serves to take with a chiquita.
const SHORT = [{ shot: 'cut', x: 0 }, { shot: 'smash', x: 0 }, { shot: 'lob', x: -1 }];
// Serves to practise: y is held toward the net for a long one.
const SERVES = [
  { shot: 'drive', y: 1 }, { shot: 'cut', y: -1 }, { shot: 'lob', x: 1, y: 1 }, { shot: 'cut', y: 1 }, { shot: 'lob', x: -1, y: -1 },
];

export class Practice extends Match {
  constructor(kind, level, random = Math.random, rubbers = ['tension', 'tension']) {
    super(random, rubbers, { speed: [level.speed, 1], reaction: [level.reaction, 0.12] });
    this.level = level;
    this.kind = kind;
    this.results = []; // 'good', or why it went wrong
    this.pending = []; // events from feeding a ball
    this.startPoint();
  }

  get server() {
    return this.kind === 'serve' ? 0 : 1;
  }

  /** Running needs no ball. */
  get noBall() {
    return this.kind === 'stamina';
  }

  startPoint() {
    super.startPoint();
    this.last = null; // the near player's stroke
    this.target = null;
    if (this.kind !== 'serve') return;
    const serve = SERVES[this.results.length % SERVES.length];
    this.lesson = { x: 0, ...serve };
    this.target = { x: this.random() < 0.5 ? -32 : 32, y: (serve.y > 0 ? 0.78 : 0.42) * TABLE.y };
  }

  update(dt, inputs) {
    const events = this.pending.splice(0).concat(super.update(dt, inputs));
    for (const e of events) if (e.type === 'hit' && e.side === 0) this.last = e;
    return events;
  }

  step(inputs, events) {
    if (!this.noBall) {
      super.step(inputs, events);
      return;
    }
    // Laps along the near end of the hall.
    this.clock += STEP;
    const [p] = this.players;
    const lap = this.clock * 1.5;
    p.x = 125 * Math.sin(lap);
    p.y = -172 + 22 * Math.cos(lap);
    if (this.clock >= RUN_TIME) this.phase = 'over';
  }

  /** The coach plays a ball by hand, without a serve. */
  feed() {
    const n = this.results.length;
    const { shot, depth, time, top } = FEEDS[this.kind][n % FEEDS[this.kind].length];
    const coach = this.players[1];
    const b = this.ball;
    Object.assign(b, { x: coach.x - 12, y: 146, z: 40, top, side: 0, cut: shot === 'cut', odd: false, pace: 0 });
    setSpinVector(b, -1);
    // For footwork from corner to corner, otherwise anywhere in the middle.
    const x = this.kind === 'feet' ? (n % 2 ? 1 : -1) * (58 + this.random() * 10) : (this.random() - 0.5) * 60;
    aim(b, x, -depth * TABLE.y, time);
    coach.shot = shot;
    this.phase = 'rally';
    this.lastHitter = 1;
    this.prepare(0);
    this.pending.push({ type: 'hit', side: 1, shot, power: 0.6, hand: 1, curve: 0, timing: null, cut: b.cut, x: b.x, y: b.y, z: b.z });
  }

  /** A trained server hits the target, a beginner sprays the ball about. */
  serve(p, input, events) {
    super.serve(p, input, events);
    if (this.kind !== 'serve') return;
    const b = this.ball;
    // As good as the timing of the strokes: 0.27 for a beginner, 0.045 for a master.
    const spread = 260 * this.level.timing;
    const off = () => (this.random() + this.random() - 1) * spread;
    const y = Math.max(12, this.target.y + off());
    aimServe(b, this.target.x + off(), dirOf(p.side) * y);
    if (this.random() < this.level.slip) b.vz -= 60; // into the net
  }

  judgeBounce(side, events) {
    if (this.kind === 'serve') {
      if (!this.serveBounced || side === 0) super.judgeBounce(side, events);
      else {
        const { x, y } = this.ball;
        const good = Math.hypot(x - this.target.x, y - this.target.y) <= TARGET;
        this.score(good ? 0 : 1, good ? 'good' : 'off', events);
      }
    } else if (this.lastHitter === 0 && side === 1) {
      const { shot, timing } = this.last;
      const clean = timing === 'perfect' || timing === 'good';
      // Footwork is about getting there in time, not about the stroke.
      const good = this.kind === 'feet' ? timing !== 'stretch' : shot === this.kind && clean && this.lastContact.pop <= 0.3;
      this.score(good ? 0 : 1, good ? 'good' : this.kind === 'feet' ? 'stretch' : 'weak', events);
    } else super.judgeBounce(side, events);
  }

  score(side, reason, events) {
    this.results.push(side === 0 ? 'good' : reason);
    super.score(side, reason, events);
    this.pause = this.kind === 'feet' ? 0.45 : 0.9;
  }

  judgeGame() {
    if (this.results.length >= BALLS) this.winner = 0;
  }

  get goods() {
    return this.results.filter((r) => r === 'good').length;
  }
}

/** The player in training: the usual computer player, but it only plays the stroke being practised. */
export class Trainee extends Cpu {
  constructor(kind, level, random = Math.random) {
    super(0, { ...level, flick: kind === 'flick' ? 1 : 0 }, random);
    this.kind = kind;
  }

  pickShot(b, top) {
    if (this.kind === 'smash') return this.canSmash(b, top) ? 'smash' : 'drive';
    return this.kind === 'cut' ? 'cut' : 'drive';
  }

  prepareServe(match) {
    const { shot, x, y } = match.lesson;
    this.idea = null;
    return { time: 0, bounces: 1, thinking: RITUAL.beat, end: RITUAL.beat + 0.7, input: { shot, x, y, curve: 0, power: 0.4 + 0.5 * this.level.spin } };
  }
}

/** Feeds the next ball after a short wait. */
export class Coach {
  constructor(random = Math.random) {
    this.random = random;
    this.wait = 0.9;
  }

  think(match, dt) {
    const idle = { x: 0, y: 0, shot: null };
    if (match.phase !== 'serve' || match.server !== 1 || match.noBall) return idle;
    this.wait -= dt;
    if (this.wait > 0) return idle;
    this.wait = match.kind === 'feet' ? 0.25 : 0.7;
    if (match.kind !== 'flick') {
      match.feed();
      return idle;
    }
    const { shot, x } = SHORT[Math.floor(this.random() * SHORT.length)];
    return { x, y: 1, shot, power: 0.55 }; // away from the net: a short serve
  }
}

/** Plays a session to its end at once, for those who do not want to watch. */
export function finishNow(match, players) {
  for (let n = 0; n < 60 * 240 && match.phase !== 'over'; n += 1) {
    match.update(1 / 60, players.map((p) => p.think(match, 1 / 60)));
  }
}
