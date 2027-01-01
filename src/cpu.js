// Computer opponent. It only produces the same inputs a person would, so it plays by the same rules.

import { TABLE, TUNING, contact, dirOf, intercept } from './match.js';
import { PHYSICS } from './physics.js';

export const LEVELS = {
  // reaction: seconds before it starts to move. speed: share of full running speed.
  // miss / missSmash: chance to mistime a normal ball / a smash. smash, lob: how often it picks them.
  // cut: how often it slices, more often when the ball is low.
  // read: how far off its reading of the spin can be. spin: how much spin it puts on serves, 0 to 1.
  // timing, slip: with automatic feet, how far off its timing is (seconds) and how often it misses outright.
  // tempo: how fast the match runs.
  // bend: how often it plays a sidespin stroke, or mixes sidespin into a drive, cut or serve.
  // corner: how often it aims away from the opponent instead of down the middle.
  // plan: how often it serves with the next attack already in mind.
  // flick: how often it leans in and takes a short ball with a chiquita.
  // latest (optional): it swings at least this late instead of not at all.
  easy: { name: '쉬움', reaction: 0.32, speed: 0.72, miss: 0.16, missSmash: 0.7, smash: 0.1, lob: 0.35, cut: 0.1, corner: 0.15, read: 1.1, spin: 0.2, timing: 0.1, bend: 0.05, slip: 0.05, tempo: 1.1, plan: 0.2, flick: 0.05 },
  normal: { name: '보통', reaction: 0.25, speed: 0.86, miss: 0.07, missSmash: 0.45, smash: 0.35, lob: 0.18, cut: 0.22, corner: 0.45, read: 0.75, spin: 0.55, timing: 0.072, bend: 0.1, slip: 0.02, tempo: 1.3, plan: 0.55, flick: 0.3 },
  hard: { name: '어려움', reaction: 0.16, speed: 1, miss: 0.03, missSmash: 0.2, smash: 0.75, lob: 0.1, cut: 0.25, corner: 0.8, read: 0.45, spin: 0.9, timing: 0.045, bend: 0.14, slip: 0.01, tempo: 1.45, plan: 0.9, flick: 0.6 },
};

// For watching two computers play: few mistakes, and every kind of shot gets its turn.
export const SHOWCASE = { reaction: 0.16, speed: 1, miss: 0.04, missSmash: 0.3, corner: 0.5, read: 0.5, spin: 0.7, timing: 0.06, bend: 0.25, slip: 0.01, tempo: 1.3, plan: 1, flick: 0.6, variety: true };

// Before a serve: bounce the ball a few times while thinking, then crouch and hold still. In seconds.
// beat: one bounce. bounces, still: least and most. weigh: extra stillness when the next point may end the game.
export const RITUAL = { beat: 0.46, bounces: [2, 4], still: [0.9, 1.4], weigh: 0.5 };

// The attack a serve is meant to set up. A cut comes back low and spinning: lift it with a drive. Sidespin and
// no spin tend to come back high: smash those.
const FOLLOWS = { cut: ['drive', 'drive', 'smash'], drive: ['drive', 'smash'], lob: ['smash', 'drive', 'side'], smash: ['smash', 'drive'] };

export class Cpu {
  constructor(side, level, random = Math.random, used = {}) {
    this.side = side;
    this.dir = dirOf(side);
    this.level = level;
    this.random = random;
    this.plan = null; // for the incoming shot
    this.serving = null; // while getting ready to serve: { time, bounces, end, input }
    this.lean = null; // made up its mind to take the coming short ball with a chiquita?
    this.idea = null; // the serve and the attack it should set up: { serve, shot, aim, state }
    this.used = used; // for variety; two players can share it
  }

  /** Same shape as a person's input: { x, y, shot }. */
  think(match, dt) {
    const idle = { x: 0, y: 0, shot: null };
    const me = match.players[this.side];

    if (match.phase === 'serve' && match.server === this.side) {
      this.serving ??= this.prepareServe(match);
      this.serving.time += dt;
      if (this.serving.time < this.serving.end) return idle;
      const { input } = this.serving;
      this.serving = null;
      return input;
    }
    if (match.phase === 'serve') this.idea = null; // the other side's turn
    if (match.auto) return this.thinkTiming(match);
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
    return this.play(match);
  }

  /** With automatic feet there is only one thing to do: press at the right moment. */
  thinkTiming(match) {
    this.bends = true; // sidespin strokes belong to this way of playing
    const idle = { x: 0, y: 0, shot: null };
    // A chiquita has to be decided on at once: the ball is met early, over the table.
    if (match.phase !== 'rally' || !match.players[this.side].meet?.flick) this.lean = null;
    else this.lean ??= this.random() < this.level.flick;
    if (match.phase !== 'rally' || match.canReturn !== this.side) {
      this.plan = null;
      return idle;
    }
    if (this.plan === null) {
      const { slip } = this.level;
      // Hard hits are harder to time.
      const spread = this.timingOf(match) * (match.ball.pace > 430 ? 1.5 : 1);
      const bell = (this.random() + this.random() + this.random() + this.random() - 2) * 1.73; // about -3 to 3
      this.plan = { error: this.random() < slip ? 0.3 : Math.min(bell * spread, this.level.latest ?? 1), steer: null };
    }
    const { plan } = this;
    if (plan.steer !== null) return { ...plan.steer, shot: null };
    const { meet } = match.players[this.side];
    if (match.clock < (this.lean ? meet.flick : meet).at + plan.error) return idle;
    return this.play(match);
  }

  /** How far off the timing of the next stroke can be, in seconds. */
  timingOf() {
    return this.level.timing;
  }

  /** Decides on the serve and what should follow it before the ball leaves the hand. */
  prepareServe(match) {
    const between = ([least, most]) => least + this.random() * (most - least);
    const input = this.pickServe(match);
    this.idea = null;
    if (match.auto && this.random() < this.level.plan) {
      const shot = this.pickAny(FOLLOWS[input.shot]);
      // Serve to one side, attack to the other.
      const drawn = input.shot === 'lob' || input.curve ? Math.sign(input.curve || input.x) : Math.sign(input.x);
      const aim = -drawn || this.pickAny([-1, 1]);
      this.idea = { serve: { kind: input.shot, curve: Math.sign(input.shot === 'lob' ? input.x : input.curve), long: input.y * this.dir > 0 }, shot, aim, state: 'planned' };
    }
    const bounces = Math.round(between(RITUAL.bounces));
    const heavy = match.scores.some((n) => n >= TUNING.winScore - 1);
    const thinking = bounces * RITUAL.beat;
    return { time: 0, bounces, thinking, end: thinking + between(RITUAL.still) + (heavy ? RITUAL.weigh : 0), input };
  }

  /** The return of the own serve: does it allow the attack that was planned? */
  followIdea(match, top) {
    const { idea } = this;
    if (!idea || idea.state !== 'planned' || match.rally !== 1) return null;
    const fits = idea.shot !== 'smash' || this.canSmash(match.ball, top);
    idea.state = fits ? 'kept' : 'changed';
    return fits ? idea : null;
  }

  pickServe(match) {
    const either = () => (this.random() < 0.5 ? -1 : 1);
    const power = 0.25 + 0.7 * Math.min(1, this.level.spin + this.random() * 0.4);
    if (this.level.variety) {
      // Every kind of serve in turn: the ones used least so far come first.
      const mixed = match.auto ? [`drive ${either()}`, `cut ${either()}`] : [];
      const kinds = ['drive', 'cut', 'smash', 'lob -1', 'lob 1'].flatMap((k) => [`${k}/long`, `${k}/short`])
        .concat(mixed.map((k) => `${k}/${this.pickAny(['long', 'short'])}`));
      const [kind, length] = this.leastUsed(kinds, (k) => (mixed.some((m) => k.startsWith(`${m}/`)) ? `mixed ${k[0]}` : k)).split('/');
      const [shot, x] = kind.split(' ');
      return { x: x ? Number(x) : this.pickSide(match), curve: Number(x ?? 0), y: length === 'long' ? this.dir : -this.dir, shot, power };
    }
    const shot = this.pickAny(['lob', 'drive', 'smash', 'cut']);
    // Short or long, and sidespin to either side.
    const curve = match.auto && this.random() < this.level.bend * 2 ? either() : 0;
    return { x: shot === 'lob' ? either() : this.pickSide(match), curve, y: either(), shot, power };
  }

  /** Judges the spin, not always correctly, and fits the stroke to it. */
  play(match) {
    const b = match.ball;
    const seen = { top: this.misjudge(b.top, b.odd), side: this.misjudge(b.side, b.odd) };
    const rubber = match.rubbers[this.side];
    const flick = this.lean && match.canFlick(this.side);
    const idea = flick ? null : this.followIdea(match, seen.top);
    if (idea && this.level.variety) this.used[idea.shot] = (this.used[idea.shot] ?? 0) + 1;
    const shot = flick ? 'flick' : idea ? idea.shot : this.pickShot(b, seen.top);
    let power = this.pickPower(shot, seen.top);
    if (this.level.variety && !idea && !flick && this.random() < 0.35) {
      // Now and then a soft touch, where the spin allows it.
      const { pop, dip } = contact(shot, 0.3, seen, rubber);
      if (pop === 0 && dip === 0) power = 0.3;
    }
    const { shift } = contact(shot, power, seen, rubber);
    const aim = Math.abs(shift) > 25 ? 0 : idea ? idea.aim : this.pickSide(match);
    const x = Math.min(1, Math.max(-1, aim - shift / TUNING.steer));
    this.plan.steer = {
      x,
      curve: shot === 'side' || (this.bends && (shot === 'drive' || shot === 'cut') && this.random() < this.level.bend)
        ? Math.sign(x) || this.pickAny([-1, 1]) : 0,
      y: (this.dir * (power - TUNING.power.base)) / TUNING.power.range,
    };
    return { ...this.plan.steer, shot };
  }

  /** The option used least so far. Options of one group share a count. */
  leastUsed(options, group = (o) => o) {
    const count = (o) => this.used[group(o)] ?? 0;
    const least = Math.min(...options.map(count));
    const pick = this.pickAny(options.filter((o) => count(o) === least));
    this.used[group(pick)] = count(pick) + 1;
    return pick;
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
    const wanted = (shot === 'drive' || shot === 'side') && top < 0 ? -top : base + this.random() * range;
    return Math.min(base + range, Math.max(base - range, wanted));
  }

  meetingPoint(match) {
    const b = match.ball;
    const spot = intercept(b, this.side, { bounced: match.canReturn === this.side, isServe: match.isServe });
    // Judged by the speed of the shot itself, so a drive's kick does not make it count as a smash.
    const chance = b.pace > 430 ? this.level.missSmash : this.level.miss;
    return {
      x: spot.x,
      y: spot.y,
      late: this.random() < chance ? 0.3 : 0,
    };
  }

  pickSide(match) {
    if (this.random() > this.level.corner) return 0;
    const opponent = match.players[1 - this.side].x;
    if (Math.abs(opponent) < 12) return this.random() < 0.5 ? -1 : 1;
    return opponent > 0 ? -1 : 1;
  }

  /** How far above the table the ball is when the racket connects, not now. */
  heightOf(b) {
    const t = 0.03;
    return b.z + b.vz * t - 0.5 * PHYSICS.gravity * t * t - TABLE.z;
  }

  canSmash(b, top) {
    return this.heightOf(b) > TUNING.smashHeight + 1 && top > -0.4;
  }

  pickShot(b, top) {
    const height = this.heightOf(b);
    const canSmash = this.canSmash(b, top);
    const canCut = top < 0.65; // slicing under heavy topspin sends it up
    if (this.level.variety) {
      const shots = ['drive', 'lob', ...(this.bends ? ['side'] : []), ...(canCut ? ['cut'] : []), ...(canSmash ? ['smash'] : [])];
      // Mostly the shot used least so far, with some chance mixed in so it is not a fixed pattern.
      if (this.random() < 0.3) return this.pickAny(shots);
      return this.leastUsed(shots);
    }
    if (canSmash && this.random() < this.level.smash) return 'smash';
    if (canCut && this.random() < this.level.cut * (height < 8 ? 1.6 : 0.7)) return 'cut';
    if (this.bends && this.random() < this.level.bend) return 'side';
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
