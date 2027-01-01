// A practice with a team mate, after footage of players practising between matches (see the README):
// first the same stroke to and fro for as long as it lasts, then serve and attack over and over.
// The person plays: hold the key to sink into the knees and gather strength, let go to swing.
// How well the player is trained decides how forgiving the timing is and how fast the feet are.

import { Match, TUNING } from './match.js';
import { STEP, TABLE, aim, heightAtNet, setSpinVector } from './physics.js';

export const RALLY_TIME = 45; // seconds of hitting to and fro
export const SETS = 8; // times serve and attack

// The strokes to keep going. x: where on my side the ball comes, hand: 1 = forehand, -1 = backhand.
export const STROKES = {
  fore: { name: '포핸드', shot: 'drive', hand: 1, x: 36, time: 0.62, depth: 0.74, top: 0.15 },
  back: { name: '백핸드', shot: 'drive', hand: -1, x: -36, time: 0.62, depth: 0.74, top: 0.15 },
  cut: { name: '커트', shot: 'cut', hand: -1, x: -30, time: 0.8, depth: 0.64, top: -0.4 },
};

// quick: how fast they return the ball. spread: how far beside the usual spot. drops: how often they miss a weak ball.
// gain: how much is learned from them. right: how often the return of each serve comes to my right, 0 to 1.
export const PARTNERS = [
  {
    key: 'steady', name: '김받침', about: '늘 같은 자리로 편하게 보내 줍니다. 오래 이어지지만 조금 덜 늡니다.',
    quick: 0.92, spread: 5, drops: 0.25, gain: 0.85, right: { drive: 0.85, cut: 0.15, left: 0.85, side: 0.15 },
  },
  {
    key: 'even', name: '이보통', about: '실력이 비슷한 동료입니다. 가끔 공이 옆으로 빠집니다.',
    quick: 1, spread: 13, drops: 0.4, gain: 1, right: { drive: 0.3, cut: 0.7, left: 0.25, side: 0.7 },
  },
  {
    key: 'tough', name: '박까칠', about: '빠르고 자리도 들쭉날쭉합니다. 잇기 어렵지만 많이 늡니다.',
    quick: 1.14, spread: 22, drops: 0.55, gain: 1.25, right: { drive: 0.6, cut: 0.35, left: 0.35, side: 0.65 },
  },
];

// The serves, by the key that plays them. shot, curve: as the match wants them.
export const SERVES = {
  drive: { key: '↑', name: '탑스핀', shot: 'drive', x: 0 },
  cut: { key: '↓', name: '커트', shot: 'cut', x: 0 },
  left: { key: '←', name: '횡회전 ←', shot: 'lob', x: -1 },
  side: { key: '→', name: '횡회전 →', shot: 'lob', x: 1 },
};
// How those come back. share: how often; the first that fits is taken.
const RETURNS = {
  drive: [{ share: 1, shot: 'drive', depth: 0.8, time: 0.54, top: 0.35 }],
  cut: [
    { share: 0.35, shot: 'cut', depth: 0.38, time: 0.72, top: -0.3, short: true }, // stopped short: chiquita
    { share: 1, shot: 'cut', depth: 0.8, time: 0.62, top: -0.45 },
  ],
  side: [
    { share: 0.35, shot: 'lob', depth: 0.62, time: 0.95, top: 0 }, // floats up: smash, with more time to get there
    { share: 1, shot: 'drive', depth: 0.8, time: 0.56, top: 0.1 },
  ],
};
// Getting ready for a stroke. time: seconds in place with bent knees until all strength is gathered.
// ease: what that does to the time there is to hit the ball well, from [not ready at all, fully ready].
// power: the same for the strength of the stroke.
export const READY = { time: 0.4, ease: [0.55, 1.12], power: [0.6, 1] };
const WIDE = 56; // how far to the side the returns of a serve come
const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const UP = ['ArrowUp', 'KeyW'];
const DOWN = ['ArrowDown', 'KeyS'];
const HIT = ['Space', 'Enter', 'NumpadEnter'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = ([lo, hi], share) => lo + (hi - lo) * share;

export class Practice extends Match {
  /**
   * stroke: a key of STROKES. partner: one of PARTNERS. ease: for each skill, how forgiving its timing is, 1 = normal.
   * speed: of the feet, 1 = normal. seen: for each serve, how often it came back to the [left, right] so far.
   */
  constructor({ stroke, partner, ease, speed, seen = {} }, random = Math.random) {
    super(random, ['tension', 'tension'], { speed: [speed, 1.3], reaction: [0.03, 0.1] });
    this.strokeKey = stroke;
    this.stroke = STROKES[stroke];
    this.partner = partner;
    this.ease = ease;
    this.seen = seen;
    this.stage = 'rally'; // then 'serve', then 'done'
    this.left = RALLY_TIME;
    this.streak = 0; // strokes in a row that landed
    this.best = 0;
    this.hits = 0;
    this.results = []; // of the second part: { good, shot, planned, reason }
    this.pending = []; // events of balls sent by the partner and of letting go too soon
    this.ready = false; // the key is held
    this.startPoint();
  }

  get server() {
    return this.stage === 'serve' ? 0 : 1;
  }

  /** The longer it lasts, the faster it gets. */
  get tempo() {
    return this.stage === 'rally' ? 1 + Math.min(0.6, this.streak * 0.02) : 1.1;
  }

  startPoint() {
    super.startPoint();
    this.wait = 0.9;
    this.last = null; // my last stroke
    this.serveKey = null;
    this.expect = 0; // the side I have moved to: -1 left, 1 right, 0 still waiting
    this.guess = 0; // where I was when the ball was returned
    this.comes = 0; // the side the ball comes to, once it is on its way
    this.gathered = 0; // strength, 0 to 1
  }

  // ---- what the keys do ----

  /** Key codes pressed since the last frame, and those held. Returns the inputs for update(); the partner needs none. */
  read(pressed, held) {
    return [this.near(pressed, held), { x: 0, y: 0, shot: null }];
  }

  near(pressed, held) {
    const on = (codes) => codes.some((c) => pressed.has(c));
    const idle = { x: 0, y: 0, shot: null };
    const swing = this.letGo(this.hitKeys.some((c) => held.has(c) || pressed.has(c)));
    if (this.stage === 'rally') {
      return swing ? { x: -this.stroke.hand * 0.7, y: 0, shot: this.stroke.shot, power: this.fit(this.stroke.shot) } : idle;
    }
    if (this.phase === 'serve') {
      const key = on(UP) ? 'drive' : on(DOWN) ? 'cut' : on(LEFT) ? 'left' : on(RIGHT) ? 'side' : null;
      if (!key) return idle;
      this.serveKey = key;
      const { shot, x } = SERVES[key];
      return { x, y: -1, shot, power: 0.6 };
    }
    if (on(LEFT) || on(RIGHT)) {
      const way = on(LEFT) ? -1 : 1;
      if (way !== this.expect) this.gathered = 0; // up again, and over to the other side
      this.expect = way;
    }
    if (!swing) return idle;
    const { meet } = this.players[0];
    const shot = this.canFlick(0) ? 'flick' : this.isHigh(meet) ? 'smash' : 'drive';
    return { x: -this.comes * 0.6, y: 0, shot, power: this.fit(shot) };
  }

  /** In a rally the arrow of the stroke does it too, as in a match. */
  get hitKeys() {
    return this.stage !== 'rally' ? HIT : [...HIT, ...(this.stroke.shot === 'cut' ? DOWN : UP)];
  }

  /** down: the key is held now. True when it was just let go and there is a ball to hit. */
  letGo(down) {
    if (down) {
      if (!this.ready && this.players[0].pressedAt === null) {
        this.ready = true;
        this.gathered = 0;
      }
      return false;
    }
    if (!this.ready) return false;
    this.ready = false;
    if (this.canReturn === 0) return true;
    // Not here yet: the strength is gone, but there may be time to get ready again.
    if (this.phase === 'rally' && this.lastHitter === 1) this.pending.push({ type: 'early' });
    return false;
  }

  /** How much strength the next stroke has, 0 to 1. */
  get strength() {
    return this.ready || this.players[0].pressedAt !== null ? this.gathered : 0;
  }

  /** The feet have arrived. */
  get inPlace() {
    const { x, y } = this.feet(this.players[0]);
    return Math.hypot(x, y) < 1;
  }

  /** The hand a player already stands ready for: 1 forehand, -1 backhand, 0 not known. */
  stance(side) {
    return this.stage === 'rally' ? this.stroke.hand : side === 0 ? this.expect : 0;
  }

  /** A smash into strong backspin ends in the net: such a ball is driven, however high it is. */
  isHigh(meet) {
    return this.stage !== 'rally' && super.isHigh(meet) && this.ball.top > -0.2;
  }

  /** Training makes the timing more forgiving, and so does being ready in time. */
  easeOf(p, shot) {
    if (p.side === 1) return 1;
    const skill = this.stage === 'rally' ? this.strokeKey : shot === 'drive' ? (p.meet?.hand > 0 ? 'fore' : 'back') : shot;
    return this.ease[skill] * between(READY.ease, this.strength);
  }

  /** While hitting to and fro both stay with their one stroke. */
  flickSpot(side, bounced) {
    return this.stage === 'rally' ? null : super.flickSpot(side, bounced);
  }

  /** With all strength gathered the stroke suits the spin of the ball. With less, a cut ball is not lifted enough. */
  fit(shot) {
    const { top } = this.ball;
    const full = shot === 'smash' ? 0.95 : top < 0 ? clamp(-top + 0.05, 0.3, 0.95) : 0.78;
    return full * between(READY.power, this.gathered);
  }

  // ---- the course of a practice ----

  update(dt, inputs) {
    const events = this.pending.splice(0).concat(super.update(dt, inputs));
    for (const e of events) if (e.type === 'hit' && e.side === 0) this.last = e;
    return events;
  }

  step(inputs, events) {
    if (this.ready && this.phase !== 'point' && this.inPlace) this.gathered = Math.min(1, this.gathered + STEP / READY.time);
    if (this.stage === 'rally') {
      if (this.phase !== 'point') this.left -= STEP / this.tempo; // on the clock on the wall
      if (this.phase === 'serve') {
        this.wait -= STEP;
        if (this.left <= 0) this.nextStage(events);
        else if (this.wait <= 0) this.send({ ...this.stroke, x: this.stroke.x });
      }
    } else if (this.phase === 'point' && this.pause <= STEP && this.results.length >= SETS) {
      this.stage = 'done';
      this.phase = 'over';
      return;
    }
    super.step(inputs, events);
  }

  nextStage(events) {
    events.push({ type: 'stage' });
    this.best = Math.max(this.best, this.streak);
    this.streak = 0;
    this.stage = 'serve';
    this.scores = [0, 0];
    this.startPoint();
  }

  /** The partner plays the ball to a spot on my side, from the hand or on the bounce. */
  send({ shot, x, depth, time, top }) {
    const b = this.ball;
    const p = this.players[1];
    if (this.phase === 'serve') Object.assign(b, { x: p.x - 12, y: 146, z: 40 });
    Object.assign(b, { top, side: 0, cut: shot === 'cut', odd: false, pace: 0 });
    setSpinVector(b, -1);
    const y = -depth * TABLE.y;
    for (let flight = time / this.partner.quick, n = 0; n < 12; n += 1, flight *= 1.06) {
      aim(b, x + (this.random() + this.random() - 1) * this.partner.spread * (n ? 0 : 1), y, flight);
      if (heightAtNet(b) > TABLE.netTop + 4) break;
    }
    p.shot = shot;
    p.meet = null;
    this.phase = 'rally';
    this.isServe = false;
    this.lastHitter = 1;
    this.canReturn = null;
    this.rally += 1;
    this.prepare(0);
    this.pending.push({ type: 'hit', side: 1, shot, power: 0.6, hand: 1, curve: 0, timing: null, cut: b.cut, x: b.x, y: b.y, z: b.z });
  }

  tryHit(p, input, events) {
    if (p.side === 0) {
      super.tryHit(p, input, events);
      return;
    }
    if (this.canReturn !== 1 || this.clock < p.meet.at || p.meet.gone) return;
    const serve = this.last.shot === 'serve';
    const clean = serve || this.last.timing === 'perfect' || this.last.timing === 'good';
    if (Math.abs(this.ball.x - p.x) > 60 || (!clean && this.random() < this.partner.drops)) {
      p.meet.gone = true; // lets it go by
    } else if (!serve) {
      if (this.left <= 0) this.nextStage(events); // time is up: the partner catches the ball
      else this.send(this.stroke);
    } else this.returnServe();
  }

  returnServe() {
    const key = this.serveKey;
    this.comes = this.random() < this.partner.right[key] ? 1 : -1;
    this.guess = this.expect;
    const seen = (this.seen[key] ??= [0, 0]);
    seen[this.comes > 0 ? 1 : 0] += 1;
    const ways = RETURNS[key === 'left' ? 'side' : key];
    const chance = this.random();
    const way = ways.find((w) => chance < w.share && !(w.short && this.comes > 0));
    this.send({ ...way, x: this.comes * (way.short ? 30 : WIDE) });
  }

  prepare(side) {
    const p = this.players[side];
    // The hand is given: by the stroke practised, or by the side the ball comes to.
    if (side === 0 && !p.meet) p.meet = { hand: this.stage === 'rally' ? this.stroke.hand : this.comes };
    super.prepare(side);
  }

  feet(p) {
    const go = (x, y) => ({ x: clamp((x - p.x) / 6, -1, 1), y: clamp((y - p.y) / 6, -1, 1) });
    const home = this.homeY(p.side);
    const { stand } = TUNING.feet;
    const coming = this.phase === 'rally' && this.lastHitter !== p.side && p.meet;
    if (this.stage === 'rally') {
      // Both stay where the ball comes, and only follow what strays.
      return coming ? super.feet(p) : go(p.side ? -this.stroke.x + this.stroke.hand * stand : this.stroke.x - this.stroke.hand * stand, home);
    }
    if (p.side === 1) return super.feet(p);
    // After the serve the feet go where the person sends them, not where the ball is.
    if (coming && this.expect === this.comes) return super.feet(p);
    return go(this.expect * (WIDE - stand), home);
  }

  judgeBounce(side, events) {
    const mine = this.lastHitter === 0 && side === 1 && this.last?.shot !== 'serve';
    if (mine && this.stage === 'serve') {
      const { shot, timing } = this.last;
      const good = timing === 'perfect' || timing === 'good';
      this.score(good ? 0 : 1, good ? 'good' : 'weak', events, shot);
      return;
    }
    if (mine) {
      this.hits += 1;
      this.streak += 1;
      this.best = Math.max(this.best, this.streak);
    }
    super.judgeBounce(side, events);
  }

  score(side, reason, events, shot = null) {
    const passed = side === 1 && this.ready && (reason === 'missed' || reason === 'double');
    const why = side === 0 && reason !== 'good' ? 'partner' : passed ? 'held' : reason;
    super.score(side, why, events);
    if (this.stage === 'rally') {
      this.pause = 1.3;
      this.broke = this.streak;
      this.streak = 0;
      return;
    }
    this.pause = 1.1;
    this.results.push({ good: side === 0, shot, hand: this.last?.hand, reason: why, planned: this.guess !== 0 && this.guess === this.comes });
  }

  // Practice has no games to win.
  judgeGame() {}

  // ---- what to show beside the table ----

  guide(side) {
    if (side === 1) return this.stage === 'rally' ? this.rallyBoard() : this.serveBoard();
    if (this.stage === 'rally') {
      return { title: '이어 치기', rows: [[this.hitKeys, 'Space', this.stroke.name]], note: '누르고 있으면\n무릎을 굽히고\n힘을 모아요\n고리가 공만큼\n작아질 때\n떼세요!' };
    }
    if (this.phase === 'serve') {
      return { title: '① 서브 고르기', rows: [UP, DOWN, LEFT, RIGHT].map((codes, n) => { const s = Object.values(SERVES)[n]; return [codes, s.key, s.name]; }), note: '동료가 어디로\n받을지 생각하고\n고르세요' };
    }
    const mark = (way) => (this.expect === way ? ' ◀' : '');
    return {
      title: this.comes ? '③ 공격!' : '② 어디로 올까?',
      rows: [[LEFT, '←', `왼쪽${mark(-1)}`], [RIGHT, '→', `오른쪽${mark(1)}`], [HIT, 'Space', '공격']],
      note: '미리 옮긴 뒤\nSpace를 누르고\n기다렸다가\n떼세요\n틀리면 바로\n반대쪽!',
    };
  }

  rallyBoard() {
    const rows = [[`${Math.max(0, Math.ceil(this.left))}초`, '남은 시간'], [`${this.streak}`, '잇는 중'], [`${this.best}`, '오늘 최고'], [`${this.hits}`, '모두']];
    return { title: this.partner.name, rows: rows.map((r) => [[], ...r]), note: '' };
  }

  serveBoard() {
    const rows = Object.entries(SERVES).map(([key, { key: arrow }]) => {
      const [l, r] = this.seen[key] ?? [0, 0];
      return [[], arrow, l + r ? `왼${l} 오${r}` : '모름'];
    });
    return { title: `${this.partner.name}의 버릇`, rows, note: '서브마다 공이\n돌아온 쪽' };
  }
}
