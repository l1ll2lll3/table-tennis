// Computer opponent. It only produces the same inputs a person would, so it plays by the same rules.

import { TABLE, TUNING, contact, dirOf } from './match.js';
import { CONTACT, PHYSICS, STEP, bounce, fly, overTable } from './physics.js';

export const LEVELS = {
  // reaction: seconds before it starts to move. speed: share of full running speed.
  // miss / missSmash: chance to mistime a normal ball / a smash. smash, lob: how often it picks them.
  // cut: how often it slices, more often when the ball is low.
  // read: how far off its reading of the spin can be. spin: how much spin it puts on serves, 0 to 1.
  // corner: how often it aims away from the opponent instead of down the middle.
  easy: { name: '쉬움', reaction: 0.32, speed: 0.72, miss: 0.16, missSmash: 0.7, smash: 0.1, lob: 0.35, cut: 0.1, corner: 0.15, read: 1.1, spin: 0.2 },
  normal: { name: '보통', reaction: 0.25, speed: 0.86, miss: 0.07, missSmash: 0.45, smash: 0.35, lob: 0.18, cut: 0.22, corner: 0.45, read: 0.75, spin: 0.55 },
  hard: { name: '어려움', reaction: 0.16, speed: 1, miss: 0.03, missSmash: 0.2, smash: 0.75, lob: 0.1, cut: 0.25, corner: 0.8, read: 0.45, spin: 0.9 },
};

// For watching two computers play: few mistakes, and every kind of shot gets its turn.
export const SHOWCASE = { reaction: 0.16, speed: 1, miss: 0.04, missSmash: 0.3, corner: 0.5, read: 0.5, spin: 0.7, variety: true };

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
      const shot = this.pickAny(['lob', 'drive', 'smash', 'cut']);
      const either = () => (this.random() < 0.5 ? -1 : 1);
      // Short or long, and sidespin to either side.
      return {
        x: shot === 'lob' ? either() : this.pickSide(match), y: either(), shot,
        power: 0.25 + 0.7 * Math.min(1, this.level.spin + this.random() * 0.4),
      };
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
    if (plan.steer !== null) return { ...plan.steer, shot: null };

    const input = this.walk(me, plan.meet.x, plan.meet.y - this.dir * TUNING.reach.forward);
    if (match.canReturn !== this.side) return input;
    // Press slightly early: the racket needs a moment before it can hit.
    const b = match.ball;
    const past = (b.y + b.vy * (0.03 - plan.meet.late) - plan.meet.y) * -this.dir;
    if (past < 0) return input;
    // Judge the spin, not always correctly, and fit the stroke to it.
    const seen = { top: this.misjudge(b.top, b.odd), side: this.misjudge(b.side, b.odd) };
    const shot = this.pickShot(b, seen.top);
    const power = this.pickPower(shot, seen.top);
    const { shift } = contact(shot, power, seen, match.rubbers[this.side]);
    const aim = Math.abs(shift) > 25 ? 0 : this.pickSide(match);
    plan.steer = {
      x: Math.min(1, Math.max(-1, aim - shift / TUNING.steer)),
      y: (this.dir * (power - TUNING.power.base)) / TUNING.power.range,
    };
    return { ...plan.steer, shot };
  }

  misjudge(spin, odd) {
    if (spin === 0) return 0;
    // A ball with little spin is easier to judge.
    const { weak, odd: harder } = TUNING.misread;
    const error = this.level.read * Math.min(1, weak + Math.abs(spin)) * (odd ? harder : 1);
    return spin + (this.random() + this.random() - 1) * error;
  }

  pickPower(shot, top) {
    const { base, range } = TUNING.power;
    const wanted = shot === 'drive' && top < 0 ? -top : base + this.random() * range;
    return Math.min(base + range, Math.max(base - range, wanted));
  }

  meetingPoint(match) {
    const b = match.ball;
    const at = { ...b };
    let bounced = match.canReturn === this.side;
    // Take the ball near the top of its bounce, as far as the court allows.
    const least = TABLE.y - (b.cut || match.isServe ? 20 : 4);
    const wanted = () => Math.min(TUNING.area.far + 10, Math.max(least, Math.abs(at.y) + Math.abs(at.vy) * 0.24));
    let depth = bounced ? wanted() : Infinity;
    for (let n = 0; n < 3 / STEP && Math.abs(at.y) < depth; n += 1) {
      const above = at.z >= CONTACT;
      fly(at);
      if (above && at.z < CONTACT && overTable(at)) {
        if (bounced) break; // too short to wait for: take it just before it bounces again
        bounced = true;
        bounce(at);
        depth = wanted();
      } else if (at.z < 8) break;
    }
    // Judged by the speed of the shot itself, so a drive's kick does not make it count as a smash.
    const chance = b.pace > 430 ? this.level.missSmash : this.level.miss;
    return {
      x: at.x,
      y: -this.dir * Math.max(95, Math.abs(at.y) - (Math.abs(at.y) < depth ? 8 : 0)),
      late: this.random() < chance ? 0.3 : 0,
    };
  }

  pickSide(match) {
    if (this.random() > this.level.corner) return 0;
    const opponent = match.players[1 - this.side].x;
    if (Math.abs(opponent) < 12) return this.random() < 0.5 ? -1 : 1;
    return opponent > 0 ? -1 : 1;
  }

  pickShot(b, top) {
    // Height when the racket connects, not now.
    const t = 0.03;
    const height = b.z + b.vz * t - 0.5 * PHYSICS.gravity * t * t - TABLE.z;
    const canSmash = height > TUNING.smashHeight + 1 && top > -0.4;
    const canCut = top < 0.65; // slicing under heavy topspin sends it up
    if (this.level.variety) {
      const shots = ['drive', 'lob', ...(canCut ? ['cut'] : []), ...(canSmash ? ['smash'] : [])];
      // Mostly the shot used least so far, with some chance mixed in so it is not a fixed pattern.
      const least = Math.min(...shots.map((s) => this.used[s]));
      const shot = this.pickAny(this.random() < 0.3 ? shots : shots.filter((s) => this.used[s] === least));
      this.used[shot] += 1;
      return shot;
    }
    if (canSmash && this.random() < this.level.smash) return 'smash';
    if (canCut && this.random() < this.level.cut * (height < 8 ? 1.6 : 0.7)) return 'cut';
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
