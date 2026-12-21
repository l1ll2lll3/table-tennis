// Computer opponent. It only produces the same inputs a person would, so it plays by the same rules.

import { COURT, TUNING } from './match.js';

export const LEVELS = {
  // reaction: seconds before it starts to move. speed: share of full running speed.
  // miss / missSmash: chance to mistime a normal ball / a smash. smash, lob: how often it picks them.
  easy: { name: '쉬움', reaction: 0.32, speed: 0.72, miss: 0.2, missSmash: 0.7, smash: 0.1, lob: 0.4 },
  normal: { name: '보통', reaction: 0.27, speed: 0.8, miss: 0.12, missSmash: 0.45, smash: 0.35, lob: 0.2 },
  hard: { name: '어려움', reaction: 0.18, speed: 1, miss: 0.04, missSmash: 0.2, smash: 0.75, lob: 0.12 },
};

export class Cpu {
  constructor(side, level, random = Math.random) {
    this.side = side;
    this.dir = side === 0 ? 1 : -1;
    this.level = level;
    this.random = random;
    this.shot = null; // identifies the incoming shot the current plan is for
    this.serveWait = null;
  }

  /** Same shape as a person's input: { move, aim, swing }. */
  think(match, dt) {
    const idle = { move: 0, aim: 'drive', swing: false };
    const me = match.players[this.side];

    if (match.phase === 'serve' && match.server === this.side) {
      if (this.serveWait === null) this.serveWait = 0.7 + this.random() * 0.6;
      this.serveWait -= dt;
      if (this.serveWait > 0) return idle;
      this.serveWait = null;
      const aims = ['lob', 'drive', 'smash'];
      return { ...idle, aim: aims[Math.floor(this.random() * 3)], swing: true };
    }
    if (match.phase !== 'rally' || match.lastHitter === this.side) {
      this.shot = null;
      return { ...idle, move: match.phase === 'point' ? 0 : this.walk(me, match.homeX(this.side)) };
    }

    if (this.shot === null) this.plan();
    this.shot.age += dt;
    // A serve can only be read once it has bounced on the server's side.
    if (this.shot.age < this.level.reaction || (match.isServe && !match.serveBounced)) return idle;

    const meet = this.meetingPoint(match);
    const input = {
      move: this.walk(me, meet - this.dir * TUNING.reach.x), aim: this.shot.aim, swing: false,
    };
    if (match.canReturn !== this.side || this.shot.swung) return input;

    // Press slightly early: the racket needs a moment before it can hit.
    const b = match.ball;
    const past = (b.x + b.vx * (0.03 - this.shot.late) - meet) * -this.dir;
    if (past < 0) return input;
    this.shot.swung = true;
    this.shot.aim = this.pickAim(match); // kept until the racket connects
    return { ...input, aim: this.shot.aim, swing: true };
  }

  plan() {
    this.shot = { age: 0, swung: false, aim: 'drive', late: 0, meet: null };
  }

  meetingPoint(match) {
    const { shot } = this;
    if (shot.meet !== null) return shot.meet;
    const b = match.ball;
    const g = TUNING.gravity;
    const top = COURT.table - TUNING.ballRadius;
    let landing = b.x;
    if (match.canReturn !== this.side) {
      const fall = (-b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 2 * g * (top - b.y)))) / g;
      landing = b.x + b.vx * fall;
    }
    const fast = Math.abs(b.vx) > 430;
    if (this.random() < (fast ? this.level.missSmash : this.level.miss)) shot.late = 0.3;
    // Take the ball near the top of its bounce, as far as the court allows.
    const near = COURT.left - 4;
    const far = 45;
    const wait = landing + b.vx * 0.24;
    const depth = this.side === 0 ? wait : COURT.width - wait;
    const clamped = Math.min(near, Math.max(far, depth));
    shot.meet = this.side === 0 ? clamped : COURT.width - clamped;
    return shot.meet;
  }

  pickAim(match) {
    const { smash, lob } = this.level;
    const b = match.ball;
    // Height when the racket connects, not now.
    const t = 0.03;
    const height = COURT.table - (b.y + b.vy * t + 0.5 * TUNING.gravity * t * t);
    if (height > TUNING.smashHeight + 2 && this.random() < smash) return 'smash';
    return this.random() < lob ? 'lob' : 'drive';
  }

  walk(me, x) {
    const gap = x - me.x;
    return Math.abs(gap) < 4 ? 0 : Math.sign(gap) * this.level.speed;
  }
}
