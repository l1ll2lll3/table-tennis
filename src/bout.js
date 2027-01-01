// A match of the trained player. It plays by itself, as well as it was trained; the person picks where to aim.
// The winner is not rolled in advance: skill, experience, strength and tactics change how well each ball is timed
// and read and how often it goes wrong, and the points follow from that. No Phaser and no storage in here.

import { Cpu } from './cpu.js';
import { Match, TABLE, dirOf } from './match.js';
import { aimAtNet } from './physics.js';

const FRAME = 1 / 60;

// Where to aim. key: the arrow that points at that part of the opponent's half on screen.
// hand: 1 = the opponent's forehand, -1 = the backhand, 0 = short, just behind the net.
export const TARGETS = {
  fore: { key: '←', name: '포핸드 쪽', mine: '포핸드', hand: 1 },
  back: { key: '→', name: '백핸드 쪽', mine: '백핸드', hand: -1 },
  short: { key: '↓', name: '네트 앞', mine: '짧은 공', hand: 0 },
};
const KEYS = Object.keys(TARGETS);

export const FLOW = {
  aimed: 0.85, // share of the balls that go where they should
  wide: [0.42, 0.75], // how far to the side they are aimed, from no skill to full: 1 is close to the edge
  // Chance to put a ball that was reached into the net or past the table, from no skill to full, and for one badly timed.
  error: [0.2, 0.005], poor: 0.06, stop: 0.09, // stop: more for playing it short, which takes a soft hand
  weakness: 1.7, // how much more than in practice a weak side falls behind the average, as it is played on
  // Getting used to being aimed at in one place, 0 to 1: per point, and lost again per point aimed elsewhere.
  learn: 0.13, forget: 0.09, between: 0.6, // between: what is left of it in the next game
  // In points of skill, which go from 0 to 100: a new target, one fully expected, a run of points, no strength left.
  surprise: -10, used: 34, run: 2.5, runMost: 8, worn: -26,
  // Strength, 0 to 100: spent per point and per stroke by someone without stamina, got back between games and in a timeout.
  point: 0.7, stroke: 0.22, rest: 12, timeout: 18, timeoutOther: 8,
  enough: 4, // after this many points in a row against it, the opponent takes its timeout
};

// weeks: since they started. count: practices so far. From the weakest to the strongest.
export const RIVALS = [
  { name: '한걸음', weeks: 6, count: 14, rubber: 'tension', skills: { fore: 16, back: 6, cut: 9, smash: 5, flick: 0, serve: 8, feet: 10, stamina: 16 } },
  { name: '송커트', weeks: 20, count: 45, rubber: 'tension', skills: { fore: 13, back: 24, cut: 36, smash: 5, flick: 4, serve: 16, feet: 16, stamina: 24 } },
  { name: '문포핸', weeks: 44, count: 90, rubber: 'tension', skills: { fore: 48, back: 26, cut: 20, smash: 28, flick: 6, serve: 24, feet: 30, stamina: 32 } },
  { name: '차백핸', weeks: 80, count: 170, rubber: 'tension', skills: { fore: 34, back: 57, cut: 44, smash: 26, flick: 32, serve: 38, feet: 40, stamina: 36 } },
  { name: '노체력', weeks: 420, count: 420, rubber: 'tacky', skills: { fore: 60, back: 52, cut: 64, smash: 40, flick: 45, serve: 66, feet: 34, stamina: 14 } },
  { name: '구드라', weeks: 260, count: 640, rubber: 'tacky', skills: { fore: 78, back: 62, cut: 48, smash: 62, flick: 44, serve: 60, feet: 66, stamina: 66 } },
  { name: '진고수', weeks: 620, count: 1700, rubber: 'tension', skills: { fore: 84, back: 88, cut: 72, smash: 78, flick: 80, serve: 80, feet: 80, stamina: 74 } },
];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = ([from, to], share) => from + (to - from) * share;

/** 0 for a beginner, towards 1 after many years: how well the spin of a ball is read. */
export const experience = (weeks) => weeks / (weeks + 70);

/** How well a player copes with each target. A short ball can be pushed back or flicked, whichever is better. */
export const defence = ({ fore, back, cut, flick }) => ({ fore, back, short: Math.max(cut, flick) });

/** One player in a bout: a computer player whose level comes from its training. */
class Athlete extends Cpu {
  constructor(side, { skills, weeks }, bout) {
    const of = (key, least, most) => least + ((most - least) * skills[key]) / 100;
    super(side, {
      reaction: 0.3 - 0.14 * experience(weeks), speed: of('feet', 0.68, 1.05), read: 1.15 - 0.75 * experience(weeks),
      spin: of('serve', 0.1, 1), smash: of('smash', 0.05, 0.85), cut: of('cut', 0.08, 0.3), lob: 0.12 - 0.1 * (skills.fore / 100),
      bend: of('serve', 0, 0.14), slip: 0.03 - 0.02 * experience(weeks), plan: 0, corner: 1, latest: 0.13,
      flick: skills.flick > skills.cut ? 0.7 : skills.flick / 200,
    }, bout.random);
    this.bout = bout;
    this.skills = skills;
    this.defence = defence(skills);
    const average = KEYS.reduce((sum, k) => sum + this.defence[k], 0) / KEYS.length;
    for (const k of KEYS) this.defence[k] = Math.min(this.defence[k], average + FLOW.weakness * (this.defence[k] - average));
    this.target = 'fore';
    this.energy = 100;
    this.usedTo = { fore: 0, back: 0, short: 0 }; // how used to being aimed at there
    this.timeout = true; // still has one
  }

  /** What the ball coming now asks for: a key of TARGETS. */
  facing(match) {
    const { meet } = match.players[this.side];
    return match.short || meet?.flick ? 'short' : meet?.hand < 0 ? 'back' : 'fore';
  }

  /** Skill against such a ball as things stand, 0 to 100. */
  ready(target) {
    const { surprise, used, worn } = FLOW;
    return clamp(this.defence[target] + surprise + used * this.usedTo[target] + this.bout.lift(this.side) + worn * (1 - this.energy / 100), 0, 100);
  }

  timingOf(match) {
    const facing = this.facing(match);
    // A short ball leaves no time to be late.
    return (0.105 - (0.06 * this.ready(facing)) / 100) * (facing === 'short' ? 0.6 : 1);
  }

  /** The side to play to, as seen on screen. */
  pickSide() {
    const { hand } = TARGETS[this.target];
    const way = hand * dirOf(1 - this.side) || this.pickAny([-1, 1]);
    return this.random() < FLOW.aimed ? way : -way;
  }

  pickServe(match) {
    const serve = super.pickServe(match);
    const way = this.pickSide();
    const short = this.target === 'short' ? this.random() < FLOW.aimed + 0.1 : this.random() < 0.35;
    return { ...serve, x: way, curve: serve.curve && way, y: short ? -this.dir : this.dir };
  }

  /** Playing short means stopping the ball just behind the net, which only works on a ball without much topspin. */
  pickShot(b, top) {
    if (this.target === 'short' && top < 0.3 && this.random() < FLOW.aimed) return 'cut';
    return super.pickShot(b, top);
  }

  play(match) {
    const order = super.play(match);
    order.x *= between(FLOW.wide, this.skills[match.players[this.side].meet?.hand < 0 ? 'back' : 'fore'] / 100);
    return this.target === 'short' && order.shot === 'cut' ? { ...order, short: true } : order;
  }
}

export class Bout extends Match {
  /** me, rival: { name, weeks, skills, rubber, energy }. energy: what they start with, 0 to 100, full if not given. */
  constructor(me, rival, { bestOf = 3, every = false } = {}, random = Math.random) {
    const feet = [me, rival].map(({ skills, weeks }) => ({ speed: 0.68 + 0.37 * (skills.feet / 100), reaction: 0.3 - 0.14 * experience(weeks) }));
    super(random, [me.rubber ?? 'tension', rival.rubber], { speed: feet.map((f) => f.speed), reaction: feet.map((f) => f.reaction) }, bestOf, every);
    this.rival = rival;
    this.athletes = [me, rival].map((p, side) => new Athlete(side, p, this));
    [me, rival].forEach(({ energy = 100 }, side) => { this.athletes[side].energy = energy; });
    this.run = { side: 0, count: 0 }; // points in a row
    this.notes = Object.fromEntries(KEYS.map((k) => [k, [0, 0]])); // my points won and lost with each target
    this.choosing = true; // waiting for the person to pick a target
    this.notice = '상대의 약한 곳을 찾아보세요';
    this.plot();
  }

  /** A run of points gives confidence. */
  lift(side) {
    const { run } = this;
    return run.side === side && run.count > 1 ? Math.min(FLOW.runMost, (run.count - 1) * FLOW.run) : 0;
  }

  startPoint() {
    super.startPoint();
    if (!this.athletes) return; // called by the constructor of Match
    const fresh = this.scores[0] + this.scores[1] === 0;
    if (fresh) this.nextGame();
    if (!fresh && this.server === this.asked) return;
    this.choosing = true;
    this.notice = this.report(fresh);
    this.plot();
  }

  /** What the last points showed, for the person. */
  report(fresh) {
    const [me, rival] = this.athletes;
    const { run } = this;
    if (run.side === 0 && run.count >= FLOW.enough && rival.timeout) {
      this.pauseFor(1);
      return `${this.rival.name}의 작전 시간! 내 연속 득점 기세가 끊겼습니다`;
    }
    if (fresh) return '새 게임입니다. 서로 조금 쉬었고, 익숙해진 것도 조금 잊었습니다';
    if (rival.usedTo[me.target] > 0.6) return `상대가 ${TARGETS[me.target].name} 공에 익숙해졌습니다. 바꿔 볼까요?`;
    if (run.side === 1 && run.count >= 3 && me.timeout) return `${run.count}점을 내리 잃었습니다. T로 작전 시간을 쓸 수 있습니다`;
    return `상대는 내 ${TARGETS[rival.target].mine}${rival.target === 'short' ? ' 처리' : ''}를 노렸습니다`;
  }

  nextGame() {
    this.run = { side: 0, count: 0 };
    for (const a of this.athletes) {
      a.energy = Math.min(100, a.energy + FLOW.rest);
      for (const k of KEYS) a.usedTo[k] *= FLOW.between;
    }
  }

  /** The opponent aims where I look weakest. With little experience it often misjudges that. */
  plot() {
    const [me, rival] = this.athletes;
    const doubt = 45 * (1 - experience(this.rival.weeks)) + 8;
    const seen = KEYS.map((k) => [me.ready(k) + (this.random() - 0.5) * 2 * doubt, k]);
    [[, rival.target]] = seen.sort((a, b) => a[0] - b[0]);
  }

  /** The person has picked. */
  choose(target) {
    this.athletes[0].target = target;
    this.asked = this.server;
    this.choosing = false;
  }

  get canPause() {
    return this.choosing && this.athletes[0].timeout;
  }

  /** side takes its timeout. */
  pauseFor(side) {
    const taker = this.athletes[side];
    const other = this.athletes[1 - side];
    taker.timeout = false;
    taker.energy = Math.min(100, taker.energy + FLOW.timeout);
    other.energy = Math.min(100, other.energy + FLOW.timeoutOther);
    if (this.run.side !== side) this.run = { side, count: 0 };
  }

  /** Both players play on for dt seconds. */
  play(dt) {
    return this.choosing ? [] : this.update(dt, this.athletes.map((a) => a.think(this, dt)));
  }

  /** Where someone would aim who knows only what the screen shows: points won and lost there, and how used to it they are. */
  suggest() {
    const worth = (k) => {
      const [won, lost] = this.notes[k];
      return (won + 1.5) / (won + lost + 3) - 0.35 * this.athletes[1].usedTo[k] + this.random() * 0.05;
    };
    return KEYS.map((k) => [worth(k), k]).sort((a, b) => b[0] - a[0])[0][1];
  }

  /** Plays on to the end with nobody at the keys. watch(events): called every frame, for checks. */
  playOut(aim = () => this.suggest(), watch = null) {
    for (let t = 0; this.phase !== 'over'; t += FRAME) {
      if (t > 6000) throw new Error('시합이 끝나지 않습니다');
      if (this.choosing) {
        if (this.canPause && this.run.side === 1 && this.run.count >= 4) this.pauseFor(0);
        this.choose(aim());
      }
      const events = this.play(FRAME);
      watch?.(events);
    }
    return this;
  }

  /** Points of all games together: [mine, theirs]. */
  get points() {
    return [0, 1].map((side) => this.history.reduce((sum, s) => sum + s[side], 0));
  }

  /** Even a ball that was reached can go wrong, the more so the less skill there is for it. */
  strike(p, input, offY, timed, events) {
    const a = this.athletes[p.side];
    const chance = between(FLOW.error, a.ready(a.facing(this)) / 100) + (timed.grade === 'off' ? FLOW.poor : 0) + (input.short ? FLOW.stop : 0);
    super.strike(p, input, offY, timed, events);
    if (this.random() >= chance) return;
    const b = this.ball;
    if (this.random() < 0.55) aimAtNet(b, TABLE.z + 6);
    else b.vy *= 1.35;
  }

  score(side, reason, events) {
    const strokes = this.rally;
    this.run = this.run.side === side ? { side, count: this.run.count + 1 } : { side, count: 1 };
    this.athletes.forEach((a, n) => {
      const cost = (FLOW.point + FLOW.stroke * strokes) * (1.25 - a.skills.stamina / 100);
      a.energy = Math.max(0, a.energy - cost);
      const aimed = this.athletes[1 - n].target;
      for (const k of KEYS) a.usedTo[k] = clamp(a.usedTo[k] + (k === aimed ? FLOW.learn : -FLOW.forget), 0, 1);
    });
    this.notes[this.athletes[0].target][side] += 1;
    super.score(side, reason, events);
  }
}
