// Computer opponent. It only produces the same inputs a person would, so it plays by the same rules.

import { TABLE, TUNING, dirOf, timeToTable } from './match.js';

export const LEVELS = {
  // reaction: seconds before it starts to move. speed: share of full running speed.
  // miss / missSmash: chance to mistime a normal ball / a smash. smash, lob: how often it picks them.
  // cut: how often it slices, more often when the ball is low.
  // corner: how often it aims away from the opponent instead of down the middle.
  easy: { name: '쉬움', reaction: 0.32, speed: 0.72, miss: 0.2, missSmash: 0.7, smash: 0.1, lob: 0.35, cut: 0.1, corner: 0.15 },
  normal: { name: '보통', reaction: 0.25, speed: 0.86, miss: 0.1, missSmash: 0.45, smash: 0.35, lob: 0.18, cut: 0.22, corner: 0.45 },
  hard: { name: '어려움', reaction: 0.16, speed: 1, miss: 0.03, missSmash: 0.2, smash: 0.75, lob: 0.1, cut: 0.25, corner: 0.8 },
};

// For watching two computers play: few mistakes, and every kind of shot gets its turn.
export const SHOWCASE = { reaction: 0.16, speed: 1, miss: 0.04, missSmash: 0.3, corner: 0.5, variety: true };

export class Cpu {
  constructor(side, level, random = Math.random) {
    this.side = side;
    this.dir = dirOf(side);
    this.level = level;
    this.random = random;
    this.plan = null; // for the incoming shot
    this.serveWait = null;
    this.used = { drive: 0, cut: 0, lob: 0, smash: 0 }; // for variety
  }

  /** Same shape as a person's input: { x, y, shot }. */
  think(match, dt) {
    const idle = { x: 0, y: 0, shot: null };
    const me = match.players[this.side];

    if (match.phase === 'serve' && match.server === this.side) {
      if (this.serveWait === null) this.serveWait = 0.7 + this.random() * 0.6;
      this.serveWait -= dt;
      if (this.serveWait > 0) return idle;
      this.serveWait = null;
      return { x: this.pickSide(match), y: 0, shot: this.pickAny(['lob', 'drive', 'smash', 'cut']) };
    }
    if (match.phase !== 'rally' || match.lastHitter === this.side) {
      this.plan = null;
      return match.phase === 'rally' ? this.walk(me, 0, match.homeY(this.side)) : idle;
    }

    this.plan ??= { age: 0, meet: null, steer: null };
    const { plan } = this;
    plan.age += dt;
    // A serve can only be read once it has bounced on the server's side.
    if (plan.age < this.level.reaction || (match.isServe && !match.serveBounced)) return idle;
    plan.meet ??= this.meetingPoint(match);
    // After the swing starts, only hold the direction to aim.
    if (plan.steer !== null) return { x: plan.steer, y: 0, shot: null };

    const input = this.walk(me, plan.meet.x, plan.meet.y - this.dir * TUNING.reach.forward);
    if (match.canReturn !== this.side) return input;
    // Press slightly early: the racket needs a moment before it can hit.
    const b = match.ball;
    const past = (b.y + b.vy * (0.03 - plan.meet.late) - plan.meet.y) * -this.dir;
    if (past < 0) return input;
    plan.steer = this.pickSide(match);
    return { x: plan.steer, y: 0, shot: this.pickShot(b) };
  }

  meetingPoint(match) {
    const b = match.ball;
    const fall = match.canReturn === this.side ? 0 : timeToTable(b);
    const landing = Math.abs(b.y + b.vy * fall);
    // A cut ball slows down when it bounces.
    const after = b.cut && match.canReturn !== this.side ? TUNING.cut.slow : 1;
    const speed = Math.max(1, Math.abs(b.vy) * after);
    // Take the ball near the top of its bounce, as far as the court allows.
    const depth = Math.min(TUNING.area.far + 10, Math.max(TABLE.y - (b.cut ? 20 : 4), landing + speed * 0.24));
    const chance = speed > 430 ? this.level.missSmash : this.level.miss;
    return {
      x: b.x + b.vx * (fall + (after * (depth - landing)) / speed),
      y: -this.dir * depth,
      late: this.random() < chance ? 0.3 : 0,
    };
  }

  pickSide(match) {
    if (this.random() > this.level.corner) return 0;
    const opponent = match.players[1 - this.side].x;
    if (Math.abs(opponent) < 12) return this.random() < 0.5 ? -1 : 1;
    return opponent > 0 ? -1 : 1;
  }

  pickShot(b) {
    // Height when the racket connects, not now.
    const t = 0.03;
    const height = b.z + b.vz * t - 0.5 * TUNING.gravity * t * t - TABLE.z;
    const canSmash = height > TUNING.smashHeight + 1;
    if (this.level.variety) {
      const shots = canSmash ? ['drive', 'cut', 'lob', 'smash'] : ['drive', 'cut', 'lob'];
      // Mostly the shot used least so far, with some chance mixed in so it is not a fixed pattern.
      const least = Math.min(...shots.map((s) => this.used[s]));
      const shot = this.pickAny(this.random() < 0.3 ? shots : shots.filter((s) => this.used[s] === least));
      this.used[shot] += 1;
      return shot;
    }
    if (canSmash && this.random() < this.level.smash) return 'smash';
    if (this.random() < this.level.cut * (height < 8 ? 1.6 : 0.7)) return 'cut';
    return this.random() < this.level.lob ? 'lob' : 'drive';
  }

  pickAny(shots) {
    return shots[Math.floor(this.random() * shots.length)];
  }

  walk(me, x, y) {
    const dx = x - me.x;
    const dy = y - me.y;
    const gap = Math.hypot(dx, dy);
    if (gap < 4) return { x: 0, y: 0, shot: null };
    return { x: (dx / gap) * this.level.speed, y: (dy / gap) * this.level.speed, shot: null };
  }
}
