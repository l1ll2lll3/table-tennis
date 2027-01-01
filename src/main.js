import { Bout, TARGETS } from './bout.js';
import { BoutScreen } from './bout-screen.js';
import { ClubScreen } from './club-screen.js';
import { Cpu, LEVELS, RITUAL, SHOWCASE } from './cpu.js';
import { Drill, Feeder, LESSONS } from './drill.js';
import { Gym } from './gym.js';
import { Match, RUBBERS, TABLE, TUNING, dirOf } from './match.js';
import { landing, overTable } from './physics.js';
import { Practice, SETS } from './practice.js';
import { Tournament, groupName, roundName } from './tournament.js';
import { VIEW, floorDepth, project } from './view.js';

const Phaser = window.Phaser;
const ZOOM = 3; // the court is 480x270; drawing it larger keeps the art and the text sharp
const ART_SCALE = 2; // art pixels per court pixel, S in tools/make_art.py
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

// Physical key codes, so the controls also work while the Korean input mode is on.
const KEYS = [
  {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    drive: ['Space'], cut: ['KeyF'], lob: ['KeyG'], smash: ['KeyH'],
  },
  {
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    drive: ['Enter', 'NumpadEnter'], cut: ['Comma'], lob: ['Period'], smash: ['Slash'],
  },
];
// Alone, either set works, and Z X C V go with the arrow keys.
const SOLO_KEYS = Object.fromEntries(Object.keys(KEYS[0]).map((k) => [k, [...KEYS[0][k], ...KEYS[1][k]]]));
SOLO_KEYS.drive.push('KeyZ');
SOLO_KEYS.cut.push('KeyX');
SOLO_KEYS.lob.push('KeyC');
SOLO_KEYS.smash.push('KeyV');
const GAME_KEYS = new Set(Object.values(SOLO_KEYS).flat());
const NAMES = ['빨강', '파랑'];
const MODES = [
  ...Object.values(LEVELS).map((level) => ({ label: `1인 · ${level.name}`, cpus: [null, level] })),
  { label: '1인 · 대회', cpus: [null, LEVELS.normal], cup: true },
  { label: '육성 · 평소 연습', cpus: [null, null], gym: true },
  { label: '2인', cpus: [null, null] },
  { label: '자동 (관전)', cpus: [SHOWCASE, SHOWCASE] },
  { label: '스핀 연습', cpus: [null, null], drill: true },
];
// Games per match, chosen in the menu with these number keys.
const FORMATS = { 1: '단판', 3: '3판 2선승', 5: '5판 3선승' };
const formatName = ({ bestOf, every }) => (every ? `${bestOf}판 모두` : FORMATS[bestOf]);
const LEVEL_NAMES = Object.fromEntries(Object.entries(LEVELS).map(([key, { name }]) => [key, name]));
const CUP_SAVE = 'table-tennis-cup';
const COLORS = ['#ff8a80', '#8ec5ff'];
// Seconds of match time: a tap up to start gives the least spin, holding for full more gives the most.
const CHARGE = { start: 0.08, full: 0.6 };
const CHARGE_KEYS = { smash: ['Space', 'Enter', 'NumpadEnter'], lob: 'KeyC' };
const SHOTS = { side: '횡회전', drive: '드라이브', cut: '커트', lob: '로브', smash: '스매시!', flick: '치키타' };
const RUBBER_KEYS = Object.keys(RUBBERS);
const RUBBER_NOTES = {
  tension: '빠르고 잘 튀며 다루기 고른 러버',
  tacky: '회전이 강함 · 세게 쳐야 살고 상대 회전도 많이 탐',
  anti: '느리고 회전이 약함 · 상대 회전을 안 타고 뒤집어 보냄',
};
const STROKES = ['swing', 'backhand', 'drive', 'drive-backhand', 'strike', 'smash', 'cut', 'cut-backhand', 'strike-cut', 'strike-pendulum', 'strike-reverse', 'flick'];
// Pictures within a stroke: pushing off after the wind-up, meeting the ball, and back in balance.
const PUSH = 2;
const CONTACT = 4;
const RECOVERED = 9;
// How far beside the middle of the body the racket meets the ball in the pictures, and how far the rules put it.
// SERVING: how far the server is drawn from where the rules have it, so that the ball lies on the palm.
const REACH = { forehand: 71, backhand: 51, rules: 22 };
const SERVING = 10;
// How far above the feet that is, in court pixels: [near, far]. high: for a smash.
const HEIGHT = { level: [81, 44], high: [87, 48] };
// The same for a chiquita, [near, far], in court pixels: how far right of the feet the ball is met, and how far above.
// LEAN: seconds before that at which the player bends in over the table.
const FLICK = { right: [-48, 13], up: [92, 32] };
const LEAN = 0.32;
const TIMINGS = { perfect: '정타! ', early: '빠름 · ', late: '늦음 · ', stretch: '뻗어서 · ' };
const RUBBER_SWAP = 5; // in automatic mode both players change rubber after this many points
// What the automatic match shows, ticked off as it happens: [name, test on a hit event].
const FEATURES = [
  [
    ['드라이브', (e) => e.shot === 'drive'], ['커트', (e) => e.shot === 'cut'],
    ['횡회전', (e) => e.shot === 'side'],
    ['휘는 드라이브', (e) => e.shot === 'drive' && e.curve !== 0], ['휘는 커트', (e) => e.shot === 'cut' && e.curve !== 0], ['로브', (e) => e.shot === 'lob'], ['스매시', (e) => e.shot === 'smash'], ['치키타', (e) => e.shot === 'flick'],
    ['포핸드', (e) => e.hand > 0], ['백핸드', (e) => e.hand < 0],
    ['강하게', (e) => e.shot !== 'serve' && e.power > 0.75], ['약하게', (e) => e.shot !== 'serve' && e.power < 0.45],
    ['정타', (e) => e.timing === 'perfect'],
  ],
  [
    ...[['탑스핀', 'drive', 0], ['커트', 'cut', 0], ['횡회전 ←', 'lob', -1], ['횡회전 →', 'lob', 1], ['무회전', 'smash', 0]]
      .flatMap(([name, kind, curve]) => ['짧은', '긴'].map((length) => [`${length} ${name}`, (e) => (
        e.shot === 'serve' && e.kind === kind && e.curve === curve && e.long === (length === '긴'))])),
    ['횡상회전', (e) => e.shot === 'serve' && e.kind === 'drive' && e.curve !== 0],
    ['횡하회전', (e) => e.shot === 'serve' && e.kind === 'cut' && e.curve !== 0],
    ...Object.entries(RUBBERS).map(([key, { name }]) => [`${name} 러버`, (e) => e.rubber === key]),
  ],
];
const BOUT_TEMPO = { normal: 1.35, fast: 3.4 }; // fast: while Space is held
const AUTO_RESTART = 4; // seconds until the next automatic match
const REASONS = {
  net: '네트!', out: '아웃!', double: '투 바운드!', missed: '받지 못했어요!', serve: '서브 실수!',
  held: '떼지 않았어요!', good: '성공!', high: '공이 떴어요!', weak: '넘어갔지만 약해요', partner: '동료가 놓쳤어요',
};
const SERVES = { drive: '탑스핀', cut: '커트', lob: '횡회전', smash: '무회전' };
const MIXED_SERVES = { drive: '횡상회전', cut: '횡하회전' }; // topspin or cut with sidespin
const TRAILS = { top: 0xffa04d, back: 0x7df0ff, side: 0xd79bff, none: 0xfff7e0 };

const serveName = (e) => `${e.long ? '긴' : '짧은'} ${(e.curve && MIXED_SERVES[e.kind]) || SERVES[e.kind]} 서브${[' ←', '', ' →'][e.curve + 1]}`;
/** Which way of serving to draw. The pendulum swings in towards the body and bends the ball to the server's right. */
const serveStroke = ({ kind, curve }, side) => (curve ? (curve === dirOf(side) ? '-pendulum' : '-reverse') : kind === 'cut' ? '-cut' : '');
const shotName = (e) => {
  const arrow = [' ←', '', ' →'][(e.curve ?? 0) + 1];
  return (e.shot !== 'side' && e.shot !== 'flick' && e.curve ? '휘는 ' : '') + SHOTS[e.shot] + arrow;
};
const strength = (power) => (power > 0.75 ? '강한 ' : power < 0.45 ? '약한 ' : '');

/** Why the last return went wrong, when spin was the cause. */
function spinReason(reason, was) {
  if (!was || !['net', 'out', 'high'].includes(reason)) return '';
  if (reason === 'net') return was.dip > 0 ? '커트 회전에 눌려 네트에 걸렸어요 · 더 강하게' : '';
  if (reason === 'out' && Math.abs(was.shift) > 45) return '횡회전에 옆으로 밀렸어요 · 휜 쪽을 누르고 치기';
  if (was.pop === 0) return '';
  if (was.top < 0) return '약한 커트를 너무 세게 걸었어요 · 더 약하게';
  return was.top > 0.1 ? '탑회전에 공이 떴어요 · 드라이브로 눌러 치기' : '횡회전에 공이 떴어요 · 드라이브로 치기';
}

// Struck sounds, after a recording of a real match: the racket is a bright "tak", the table a rounder "tok".
// Both are a few clear tones that are gone within hundredths of a second, with almost no hiss.
// tones: [frequency, loudness, seconds until it has faded to a third]. tick: a tiny bit of noise at the start.
const KNOCKS = {
  racket: { tones: [[2650, 1, 0.0055], [1320, 0.55, 0.008], [3900, 0.25, 0.003]], tick: 0.25 },
  // A smash, after a recording of a smashing rally: a crack around 6 to 7 kHz, as if the ball would break,
  // with some weight below it. crack: raw noise, its fade, and smaller cracks right after as [delay, level].
  smash: {
    tones: [[7300, 1, 0.0034], [5600, 1, 0.004], [2450, 0.3, 0.005], [1250, 0.18, 0.008], [380, 0.26, 0.016]],
    tick: 0, crack: { level: 2, fade: 0.0024, after: [[0.0045, 0.6], [0.01, 0.35]] },
  },
  table: { tones: [[1180, 1, 0.007], [2360, 0.3, 0.004], [790, 0.3, 0.009]], tick: 0.12 },
  net: { tones: [[310, 1, 0.014], [520, 0.5, 0.009]], tick: 0.1 },
};
const KNOCK_LENGTH = 0.09;
// The rubber dragging over the ball. from, to: the pitch it slides between. rise, fall: seconds to swell and to fade.
const BRUSHES = {
  up: { from: 2300, to: 4300, rise: 0.004, fall: 0.019 }, // a drive: short and quick, upwards
  down: { from: 2100, to: 1100, rise: 0.009, fall: 0.036 }, // a cut: longer and softer, downwards
};
// How a stroke sounds: hit is the knock, brush the rubbing. Spin strokes mostly rub, a smash only hits.
const TOUCHES = {
  drive: { hit: 0.32, brush: 1.2, way: 'up' },
  side: { hit: 0.28, brush: 1.2, way: 'up' },
  cut: { hit: 0.14, brush: 1.1, way: 'down' },
  lob: { hit: 0.45, brush: 0.12, way: 'up' },
  flick: { hit: 0.24, brush: 1.3, way: 'up' }, // all wrist: it hardly knocks
  smash: { hit: 3.4, brush: 0, kind: 'smash' }, // well above everything else
};
const SERVE_TOUCHES = { // struck more gently than in a rally
  drive: { hit: 0.26, brush: 0.75, way: 'up' },
  lob: { hit: 0.22, brush: 0.8, way: 'up' },
  cut: { hit: 0.14, brush: 0.8, way: 'down' },
  smash: { hit: 0.5, brush: 0 },
};

/** One knock as samples, peaking at 1. */
function knockWave(rate, { tones, tick, crack }) {
  const wave = new Float32Array(Math.ceil(rate * KNOCK_LENGTH));
  let noise = 0;
  for (let i = 0; i < wave.length; i += 1) {
    const t = i / rate;
    noise += (Math.random() * 2 - 1 - noise) * 0.5; // takes the sharpest hiss off
    let v = noise * tick * Math.exp(-t / 0.0012);
    for (const [freq, level, fade] of tones) v += level * Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / fade);
    if (crack) {
      const burst = (from) => (t < from ? 0 : Math.exp(-(t - from) / crack.fade));
      v += (Math.random() * 2 - 1) * crack.level
        * crack.after.reduce((sum, [from, level]) => sum + level * burst(from), burst(0));
    }
    // Starts and ends at silence, so there is no click of its own.
    wave[i] = v * Math.min(1, t / 0.0004) * Math.min(1, (wave.length - i) / (rate * 0.01));
  }
  const peak = wave.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return wave.map((v) => v / peak);
}

/** One brush as samples, peaking at 1: noise squeezed into a narrow, sliding band, so it rubs without hissing. */
function brushWave(rate, { from, to, rise, fall }) {
  const wave = new Float32Array(Math.ceil(rate * (rise + fall * 5)));
  let low = 0;
  let band = 0;
  let grain = 0; // the rubber catches and slips, which makes it rough
  for (let i = 0; i < wave.length; i += 1) {
    const t = i / rate;
    const pitch = from + (to - from) * Math.min(1, t / (rise + fall * 1.5));
    const f = 2 * Math.sin((Math.PI * pitch) / rate);
    low += f * band;
    band += f * (Math.random() * 2 - 1 - low - 0.55 * band);
    const swell = t < rise ? Math.sin((Math.PI / 2) * (t / rise)) : Math.exp(-(t - rise) / fall);
    grain += ((Math.random() * 2 - 1) * 6 - grain) * 0.05;
    wave[i] = band * swell * Math.max(0.25, 1 + 0.7 * grain) * Math.min(1, (wave.length - i) / (rate * 0.005));
  }
  const peak = wave.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return wave.map((v) => v / peak);
}

/** Everything the game plays goes through here: a small hall behind the sound, and no clipping when hits overlap. */
class Speaker {
  constructor(ctx) {
    this.ctx = ctx;
    // Leaves everything below 0.6 alone and bends louder peaks, so a knock keeps its shape.
    const limit = ctx.createWaveShaper();
    limit.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const v = i / 1024 - 1;
      const over = Math.abs(v) - 0.6;
      return over <= 0 ? v : Math.sign(v) * (0.6 + 0.3 * Math.tanh(over / 0.3));
    });
    limit.connect(ctx.destination);
    this.out = ctx.createGain();
    this.out.connect(limit);
    const hall = ctx.createConvolver();
    const length = Math.ceil(ctx.sampleRate * 0.16);
    hall.normalize = false;
    hall.buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (const side of [0, 1]) {
      const data = hall.buffer.getChannelData(side);
      let soft = 0;
      for (let i = Math.ceil(ctx.sampleRate * 0.008); i < length; i += 1) {
        soft += (Math.random() * 2 - 1 - soft) * 0.25;
        data[i] = soft * 0.035 * Math.exp(-i / (ctx.sampleRate * 0.035));
      }
    }
    this.out.connect(hall).connect(limit);
    this.waves = {};
  }

  /** pan: -1 left to 1 right. bright: 0 to 1, a soft touch sounds duller. */
  knock(kind, volume, { pan = 0, bright = 1, at = this.ctx.currentTime } = {}) {
    const { ctx } = this;
    // Three takes of each, so the same noise is not heard over and over.
    this.waves[kind] ??= [0, 1, 2].map(() => {
      const wave = KNOCKS[kind] ? knockWave(ctx.sampleRate, KNOCKS[kind]) : brushWave(ctx.sampleRate, BRUSHES[kind]);
      const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
      buffer.copyToChannel(wave, 0);
      return buffer;
    });
    const source = ctx.createBufferSource();
    source.buffer = this.waves[kind][Math.floor(Math.random() * 3)];
    source.playbackRate.value = 0.97 + Math.random() * 0.06; // no two hits sound quite the same
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 1400 + 9500 * bright;
    const gain = ctx.createGain();
    gain.gain.value = 0.5 * volume;
    const place = ctx.createStereoPanner();
    place.pan.value = pan;
    source.connect(dull).connect(gain).connect(place).connect(this.out);
    source.start(at);
  }

  /** A soft bell for points and wins. */
  bell(freq, length, delay = 0) {
    const { ctx } = this;
    const at = ctx.currentTime + delay;
    [[1, 0.09], [2, 0.025]].forEach(([times, level]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq * times;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(level, at + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0005, at + length);
      osc.connect(gain).connect(this.out);
      osc.start(at);
      osc.stop(at + length);
    });
  }
}

class Controls {
  constructor() {
    this.held = new Set();
    this.pressed = new Set();
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.held.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
  }

  read(keys) {
    const down = (name) => Number(keys[name].some((c) => this.held.has(c)));
    const hit = (name) => keys[name].some((c) => this.pressed.has(c));
    return {
      x: down('right') - down('left'),
      y: down('up') - down('down'),
      shot: ['drive', 'cut', 'lob', 'smash'].find(hit) ?? null,
    };
  }
}

/**
 * Controls with automatic feet: hold a direction to load up spin, let go to hit.
 * Up = drive, down = cut, left / right = sidespin (also together with up or down).
 * Space = smash, or a chiquita while a short ball allows it, and C = lob, on the press. On a serve, holding C makes it long.
 */
class Charge {
  constructor(controls) {
    this.controls = controls;
    this.reset();
  }

  reset() {
    this.since = null; // match time when the hold began
    this.count = 0;
    this.way = { x: 0, y: 0 };
    this.spent = false; // already used: wait until the keys are let go
    this.ended = false; // the point is over
  }

  /** How much is loaded, 0 to 1. */
  level(match) {
    if (this.since === null) return 0;
    return Math.min(1, Math.max(0, (match.clock - this.since - CHARGE.start) / CHARGE.full));
  }

  read(match) {
    const { held, pressed } = this.controls;
    // A quick tap may start and end between two frames, so a press counts as held for one frame.
    const on = (name) => Number(SOLO_KEYS[name].some((c) => held.has(c) || pressed.has(c)));
    const [left, right, up, down] = ['left', 'right', 'up', 'down'].map(on);
    const count = left + right + up + down;
    const serving = match.phase === 'serve';
    const lob = CHARGE_KEYS.lob;
    const long = serving && (held.has(lob) || pressed.has(lob)) ? 1 : 0;
    const tap = CHARGE_KEYS.smash.some((c) => pressed.has(c)) ? 'smash' : !serving && pressed.has(lob) ? 'lob' : null;
    let order = { x: 0, y: 0, shot: null };
    // What was still held when the point ended must not turn into the next serve.
    const ended = match.phase === 'point';
    if (ended && !this.ended) {
      this.since = null;
      this.spent = count > 0;
    }
    this.ended = ended;
    if (tap) {
      // The held direction only aims these two.
      const flick = tap === 'smash' && match.canFlick(0);
      order = { x: right - left, y: long, shot: flick ? 'flick' : tap, power: TUNING.power.base + TUNING.power.range * (flick ? 0.6 : tap === 'smash') };
      this.since = null;
      this.spent = count > 0;
    } else if (this.since !== null && count < this.count) {
      order = this.release(match, long);
      this.since = null;
      this.spent = count > 0;
    } else if (count > 0 && !this.spent) {
      this.since ??= match.clock;
      this.way = { x: right - left, y: up - down };
    }
    if (count === 0) this.spent = false;
    this.count = count;
    return order;
  }

  release(match, long) {
    const { x, y } = this.way;
    if (x === 0 && y === 0) return { x: 0, y: 0, shot: null };
    const { base, range } = TUNING.power;
    const power = base - range + 2 * range * this.level(match);
    // On a serve the match calls sidespin 'lob'.
    const side = match.phase === 'serve' ? 'lob' : 'side';
    return { x, y: long, curve: x, shot: y > 0 ? 'drive' : y < 0 ? 'cut' : side, power };
  }
}

// Key guide shown during play. A row: [codes that light it up, key, in a rally, on a serve, codes also needed].
const LEFT_RIGHT = ['ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD'];
const GUIDE_CHARGE = [
  [['ArrowUp', 'KeyW'], '↑', '드라이브', '탑스핀'],
  [['ArrowDown', 'KeyS'], '↓', '커트', '커트'],
  [LEFT_RIGHT, '← →', '횡회전', '횡회전'],
  [['ArrowUp', 'KeyW'], '↑ + ↔', '휘는 드라이브', '횡상회전', LEFT_RIGHT],
  [['ArrowDown', 'KeyS'], '↓ + ↔', '휘는 커트', '횡하회전', LEFT_RIGHT],
  [CHARGE_KEYS.smash, 'Space', '스매시', '무회전'],
  [CHARGE_KEYS.smash, 'Space', '치키타(초록)', '무회전'],
  [[CHARGE_KEYS.lob], 'C', '로브', '+ 긴 서브'],
];
const guideManual = (keys, names) => [
  [[...keys.left, ...keys.right, ...keys.up, ...keys.down], names[0], '이동', '이동'],
  [keys.drive, names[1], '드라이브', '탑스핀'],
  [keys.cut, names[2], '커트', '커트'],
  [keys.lob, names[3], '로브', '횡회전'],
  [keys.smash, names[4], '스매시', '무회전'],
  [side0(keys) ? keys.up : keys.down, side0(keys) ? '+ W' : '+ ↓', '강하게', '긴 서브'],
];
const side0 = (keys) => keys === KEYS[0];
const GUIDE_MANUAL = [
  guideManual(KEYS[0], ['WASD', 'Space', 'F', 'G', 'H']),
  guideManual(KEYS[1], ['방향키', 'Enter', ',', '.', '/']),
];
const digits = (...n) => n.map((d) => `Digit${d}`);
const GUIDE_DRILL = [
  [digits(1, 5), '1 5', '커트'], [digits(2, 6), '2 6', '탑스핀'], [digits(3, 7), '3 7', '횡회전 ←'],
  [digits(4, 8), '4 8', '횡회전 →'], [digits(9), '9', '약한 커트'], [digits(0), '0', '섞어서'],
];
const GUIDE_SYSTEM = [[[], 'P', '일시정지'], [[], 'Esc', '메뉴'], [[], 'K', '안내 끄기']];
const GUIDE_TOP = 100;
const GUIDE_STEP = 11;

class GameScene extends Phaser.Scene {
  constructor() {
    super('game');
  }

  preload() {
    for (const name of ['background', 'table', 'net', 'ball', 'spark', 'player1', 'player2']) {
      this.load.aseprite(name, `assets/${name}.png`, `assets/${name}.json`);
    }
  }

  create() {
    this.controls = new Controls();
    this.charge = new Charge(this.controls);
    this.match = new Match();
    this.started = false;
    this.paused = false;
    this.mode = 1;
    this.bestOf = 3;
    this.cup = null; // the tournament under way, also while the menu is open
    this.cupOpen = false; // its table is on screen
    this.names = NAMES;
    this.training = null; // a practice is under way
    this.bout = false; // a match of the trained player is under way
    this.event = null; // ... which counts for the league or a tournament: { where, rival, format, stage }
    this.fast = false;
    // What is drawn of each player: see follow() and pose().
    this.views = [0, 1].map(() => ({ x: null, y: null, speed: 0, running: false, load: null, shift: 0, depth: 0, hold: 0 }));
    this.rubbers = ['tension', 'tension'];
    this.cpus = [null, null];
    this.autoFeet = true; // alone and in practice: the player runs by itself
    this.tempo = 1;
    this.freeze = 0;

    this.cameras.main.setZoom(ZOOM).centerOn(VIEW.width / 2, VIEW.height / 2);
    // Back to front: far player, table, net, near player. The ball moves between these layers.
    this.add.image(0, 0, 'background').setOrigin(0).setScale(1 / ART_SCALE).setDepth(0);
    this.floorShadows = this.add.graphics().setDepth(1);
    this.add.image(0, 0, 'table').setOrigin(0).setScale(1 / ART_SCALE).setDepth(3);
    this.tableMarks = this.add.graphics().setDepth(3.5);
    this.add.image(0, 0, 'net').setOrigin(0).setScale(1 / ART_SCALE).setDepth(4);

    this.sprites = [0, 1].map((side) => {
      const key = `player${side + 1}`;
      const s = this.add.sprite(0, 0, key).setScale(1 / ART_SCALE).setOrigin(0.5, 1).setFlipX(side === 1).setDepth(side ? 2 : 5);
      this.anims.createFromAseprite(key, undefined, s);
      s.play({ key: 'idle', repeat: -1 });
      return s;
    });
    // The far player's arm once more, for when it reaches over the table.
    this.overArm = this.add.sprite(0, 0, 'player2').setScale(1 / ART_SCALE).setOrigin(0.5, 1).setFlipX(true).setDepth(3.7).setVisible(false);
    this.trail = this.add.graphics();
    this.trailPoints = [];
    this.ball = this.add.sprite(0, 0, 'ball', '1').setScale(1 / ART_SCALE);
    this.cue = this.add.graphics().setDepth(7);
    this.anims.createFromAseprite('spark');

    this.scoreTexts = [0, 1].map((side) => this.label(side ? 274 : 206, 13, 22, COLORS[side]));
    this.colon = this.label(240, 12, 17, '#ffffff').setText(':');
    this.serveTexts = [0, 1].map((side) => this.label(side ? 322 : 158, 13, 10, '#ffe478').setText('● 서브'));
    this.rubberTexts = [0, 1].map((side) => this.label(side ? 400 : 80, 13, 9, COLORS[side]));
    // Games won stand between the points, as on a real flip scoreboard.
    this.gameTexts = [0, 1].map((side) => this.label(side ? 253 : 227, 13, 10, '#ffe478'));
    this.stageText = this.label(80, 25, 7, '#c0cbdc');
    this.message = this.label(240, 30, 12, '#ffffff');
    this.hint = this.label(240, 41, 7.5, '#ffe478');
    this.shotTexts = COLORS.map((color) => this.label(0, 0, 10, color).setAlpha(0).setDepth(8));
    this.featureTexts = FEATURES.map((list, side) => list.map(([name], n) => (
      this.label(side ? 446 : 32, 92 + n * 9, 6.5, '#ffffff').setText(name))));
    this.guideOn = !document.documentElement.classList.contains('touch'); // the buttons are there
    this.guideBack = this.add.graphics().setDepth(1.4);
    // Behind the players and the table, so it never hides the ball.
    this.guides = [4, 412].map((x) => ({
      x,
      title: this.label(x + 32, GUIDE_TOP - 11, 7, '#ffe478').setDepth(1.5),
      note: this.label(x + 32, 0, 6.5, '#ffe478').setDepth(1.5),
      rows: Array.from({ length: 9 }, (_, n) => [
        this.label(x + 13, GUIDE_TOP + n * GUIDE_STEP, 7, '#ffffff').setDepth(1.5),
        this.label(x + 27, GUIDE_TOP + n * GUIDE_STEP, 7, '#ffffff').setOrigin(0, 0.5).setDepth(1.5),
      ]),
    }));
    this.createTitle();
    this.createCup();
    this.gym = new Gym(this);
    this.boutScreen = new BoutScreen(this);
    this.club = new ClubScreen(this, this.gym);
  }

  /** What to show on one side during play: { title, rows, note }, or null. */
  guideFor(side) {
    const { match } = this;
    if (!this.started || !this.guideOn || this.auto) return null;
    if (this.training) return match.guide(side);
    if (this.bout) return this.boutGuide(side);
    const timing = Boolean(match.auto);
    if (side === 0) {
      const serving = match.server === 0 && (match.phase === 'serve' || match.phase === 'toss');
      const name = serving ? 3 : 2;
      const rows = (timing ? GUIDE_CHARGE : GUIDE_MANUAL[0]).map((r) => [r[0], r[1], r[name], r[4]]);
      return { title: serving ? '서브' : '타법', rows, note: timing ? '화살표를\n누르고 있다가\n떼면 칩니다\n길게 = 강한 회전' : '' };
    }
    if (this.drill) return { title: '받을 공', rows: [...GUIDE_DRILL, ...GUIDE_SYSTEM], note: '1~4 짧은 서브\n5~8 긴 서브' };
    if (this.cpus[1]) {
      return { title: '도움말', rows: GUIDE_SYSTEM, note: timing ? '노란 고리가\n공 크기가\n될 때 떼세요\n빨간 고리는\nSpace!\n초록 고리는\nSpace로\n치키타' : '공이 튄 뒤에\n치세요' };
    }
    const serving = match.server === 1 && (match.phase === 'serve' || match.phase === 'toss');
    return { title: serving ? '서브' : '타법', rows: GUIDE_MANUAL[1].map((r) => [r[0], r[1], r[serving ? 3 : 2]]), note: '' };
  }

  boutGuide(side) {
    if (side) return { title: '도움말', rows: [[CHARGE_KEYS.smash, 'Space', '빨리 보기'], [[], 'P', '일시정지'], [[], 'Esc', '그만두기']], note: '' };
    const { key, name } = TARGETS[this.match.athletes[0].target];
    return this.match.choosing ? null : { title: '노리는 곳', rows: [[[], key, name]], note: '' };
  }

  drawGuide() {
    const plans = [0, 1].map((side) => this.guideFor(side));
    const { held } = this.controls;
    const isLit = (r) => r[0].some((c) => held.has(c)) && (!r[3] || r[3].some((c) => held.has(c)));
    // Texts are slow to redraw, so only touch them when something changed.
    const state = JSON.stringify(plans.map((p) => p && [p.title, p.note, p.rows.map((r) => [r[1], r[2], isLit(r)])]));
    if (state === this.guideState) return;
    this.guideState = state;
    this.guideBack.clear();
    this.guides.forEach(({ x, title, note, rows }, side) => {
      const plan = plans[side];
      const count = plan ? plan.rows.length : 0;
      const lines = plan?.note ? plan.note.split('\n').length : 0;
      const bottom = GUIDE_TOP + count * GUIDE_STEP;
      title.setText(plan ? plan.title : '');
      note.setText(plan ? plan.note : '').setY(bottom + lines * 5.2);
      if (plan) {
        this.guideBack.fillStyle(0x1a1c2c, 0.6).fillRect(x - 2, GUIDE_TOP - 18, side ? 68 : 76, bottom - GUIDE_TOP + 14 + lines * 10.4 + 3);
      }
      rows.forEach(([key, name], n) => {
        const row = plan?.rows[n];
        const lit = Boolean(row) && isLit(row);
        key.setText(row ? row[1] : '').setColor(lit ? '#1a1c2c' : '#ffffff').setStroke('#1a1c2c', lit ? 0 : 2.5 * ZOOM);
        name.setText(row ? row[2] : '').setColor(lit ? '#ffe478' : '#ffffff');
        if (row) this.guideBack.fillStyle(lit ? 0xffe478 : 0x3a4466, 1).fillRect(x, GUIDE_TOP + n * GUIDE_STEP - 4.5, 26, 9);
      });
    });
  }

  label(x, y, size, color) {
    return this.add.text(x, y, '', {
      fontFamily: FONT, fontSize: `${size * ZOOM}px`, fontStyle: 'bold', color,
      stroke: '#1a1c2c', strokeThickness: (size > 12 ? 4 : 2.5) * ZOOM, align: 'center',
    }).setOrigin(0.5).setScale(1 / ZOOM).setDepth(10);
  }

  createTitle() {
    const shade = this.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.82).setDepth(9);
    this.modeText = this.label(240, 54, 15, '#ffe478');
    this.feetText = this.label(240, 68, 8, '#ffe478');
    this.helpText = this.label(240, 195, 8, '#c0cbdc');
    this.serveText = this.label(240, 213, 8, '#c0cbdc');
    this.menuKeys = this.label(240, 240, 11, '#ffe478');
    this.leftKeys = this.label(130, 150, 9, '#ffffff');
    this.rightName = this.label(350, 85, 12, COLORS[1]);
    this.rightKeys = this.label(350, 150, 9, '#ffffff');
    this.leftName = this.label(130, 85, 12, COLORS[0]);
    this.rubberMenu = [130, 350].map((x) => this.label(x, 105, 8, '#ffe478'));
    this.title = [
      shade, ...this.rubberMenu, this.modeText, this.feetText, this.helpText, this.leftName, this.leftKeys, this.rightName, this.rightKeys,
      this.label(240, 30, 25, '#ffffff').setText('도트 탁구'),
      this.serveText,
      this.label(240, 224.5, 8, '#c0cbdc').setText('한 게임은 11점, 10:10부터는 2점 차 · P 일시정지 · M 소리 · K 키 안내 · Esc 메뉴'),
      this.menuKeys,
    ];
    this.showMode();
  }

  /** Two players still run by hand. Watching always uses automatic feet. */
  get timingMode() {
    const { cpus, drill } = MODES[this.mode];
    return cpus[0] !== null || ((cpus[1] !== null || Boolean(drill)) && this.autoFeet);
  }

  showMode() {
    const { label, cpus, drill, cup } = MODES[this.mode];
    const level = cpus[1];
    this.modeText.setText(`◀  ${label}  ▶`);
    const { gym } = MODES[this.mode];
    this.menuKeys.setText(`← → 모드${gym ? '' : ' · W S 빨강 러버 · ↑ ↓ 파랑 러버'} · Space 또는 Enter로 시작`);
    if (gym) {
      this.showGymMode();
      return;
    }
    const timing = this.timingMode;
    this.feetText.setText([
      drill ? '' : cup ? '예선 조별 리그 3판 모두 · 본선 5판 3선승' : `1 3 5  경기: ${FORMATS[this.bestOf]}`,
      cpus[0] || (!level && !drill) ? '' : `T  발: ${timing ? '자동 (타이밍에 집중)' : '직접 움직이기'}`,
    ].filter(Boolean).join('   ·   '));
    this.helpText.setText(timing
      ? '선수는 알아서 움직입니다. 화살표를 누르고 있다가, 노란 고리가 공 크기로 줄어드는 순간에 떼세요.\n딱 맞으면 정타: 빠르고 날카롭습니다. 이르거나 늦으면 약하게 뜹니다. 고리가 빨가면 Space로 스매시, 초록이면 치키타!'
      : '공이 내 쪽에 튄 뒤에 치세요. 치는 순간 좌우 키는 방향, 네트 쪽 키는 강하게, 뒤쪽 키는 약하게.\n회전에 맞지 않게 치면 네트에 걸리거나 뜨거나 아웃됩니다. 스매시는 높은 공에만 쓰세요.');
    this.leftName.setText(cpus[0] ? '빨강 (컴퓨터)' : '빨강 (아래쪽)');
    this.rubberMenu.forEach((text, side) => {
      const key = this.rubbers[side];
      const { name, hardness } = RUBBERS[key];
      text.setText(cup && side ? '상대마다 러버와\n치는 방식이 다릅니다' : drill && side ? '' : `${side ? '↑ ↓' : 'W S'}  ${name} 러버 (경도 ${hardness})\n${RUBBER_NOTES[key]}`);
    });
    this.serveText.setText(timing
      ? '서브: ↑ 탑스핀 · ↓ 커트 · ← → 횡회전 · 함께 누르면 섞임 · Space 무회전 · C를 누른 채 넣으면 긴 서브'
      : '서브: 드라이브 키 탑스핀, 커트 키 커트, 로브 키 횡회전(← →로 휘는 쪽), 스매시 키 무회전 · 네트 쪽 키를 누르면 긴 서브');
    if (cpus[0]) {
      this.leftKeys.setText('컴퓨터끼리 경기합니다\n모든 타법과 서브를\n빠짐없이 보여 주고\n5점마다 러버를 바꿉니다');
      this.rightName.setText('파랑 (컴퓨터)');
      this.rightKeys.setText('나온 기술은 양옆 목록에\n노랗게 표시됩니다\n경기가 끝나면\n자동으로 다시 시작해요');
      return;
    }
    this.leftKeys.setText(timing
      ? '↑  드라이브\n↓  커트\n← →  횡회전 (휘는 쪽)\nSpace  스매시 · 치키타 · C  로브\n길게 누를수록 회전이 강해요'
      : 'W A S D  이동\nSpace  서브 · 드라이브\nF  커트 (낮고 짧음)\nG  로브 (높고 느림)\nH  스매시 (빠름)');
    if (drill) {
      this.rightName.setText('파랑 (공 주는 기계)');
      this.rightKeys.setText('짧은 서브: 1 커트 · 2 탑스핀\n3 횡회전 ← · 4 횡회전 →\n긴 서브: 5 커트 · 6 탑스핀\n7 횡회전 ← · 8 횡회전 →\n9 회전 약한 커트 · 0 섞어서');
      return;
    }
    this.rightName.setText(level ? '파랑 (컴퓨터)' : '파랑 (위쪽)');
    this.rightKeys.setText(level ? (timing ? '누르고 있다가 떼는 순간 칩니다\n↑나 ↓와 ← →를 함께 누르면\n휘는 드라이브 · 커트\nW A S D도 화살표와 같아요'
      : '빨강은 이 키로도 조작해요\n방향키  이동\nZ  드라이브 · X  커트\nC  로브 · V  스매시')
      : '방향키  이동\nEnter  서브 · 드라이브\n,  커트 (낮고 짧음)\n.  로브 (높고 느림)\n/  스매시 (빠름)');
  }

  showGymMode() {
    this.feetText.setText('초보 선수를 키웁니다');
    this.rubberMenu.forEach((text) => text.setText(''));
    this.leftName.setText('연습');
    this.leftKeys.setText('일주일에 세 번\n동료와 같은 공을 이어 치고\n서브를 넣고 바로 공격합니다\n한 번에 1~2분 걸립니다');
    this.rightName.setText('실력');
    this.rightKeys.setText('잘 칠수록 더 늡니다\n늘면 타이밍이 넉넉해지고\n발이 빨라집니다\n지치면 반대가 됩니다');
    this.helpText.setText('Space를 누르고 있으면 무릎을 굽히고 힘을 모읍니다. 고리가 공만큼 작아질 때 떼면 칩니다.\n실력은 이 브라우저에 저장됩니다.');
    this.serveText.setText('');
  }

  createCup() {
    this.cupTexts = {
      stage: this.label(240, 50, 11, '#ffe478'),
      groups: [66, 182, 298, 414].map((x) => this.label(x, 92, 7.5, '#ffffff')),
      rounds: [100, 250, 385].map((x) => this.label(x, 160, 7.5, '#ffffff')),
      next: this.label(240, 212, 10, '#ffffff'),
      keys: this.label(240, 240, 10, '#ffe478'),
    };
    this.cupScreen = [
      this.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.88).setDepth(9),
      this.label(240, 27, 20, '#ffffff').setText('도트 탁구 대회'),
      ...Object.values(this.cupTexts).flat(),
    ];
    this.cupScreen.forEach((o) => o.setVisible(false));
    try {
      const saved = localStorage.getItem(CUP_SAVE);
      if (saved) this.cup = new Tournament(Math.random, JSON.parse(saved));
    } catch {
      this.cup = null; // no storage here, or nothing usable in it
    }
  }

  saveCup() {
    try {
      if (this.cup.out) localStorage.removeItem(CUP_SAVE);
      else localStorage.setItem(CUP_SAVE, JSON.stringify(this.cup.data));
    } catch {
      // Without storage the tournament just does not survive a reload.
    }
  }

  /** Shows the tournament's tables; fresh starts a new one. */
  openCup(fresh = false) {
    if (fresh || !this.cup) {
      this.cup = new Tournament();
      this.saveCup();
    }
    this.openMenu();
    this.dropAsked = false;
    this.cupOpen = true;
    this.title.forEach((o) => o.setVisible(false));
    this.cupScreen.forEach((o) => o.setVisible(true));
    const { cup, cupTexts } = this;
    const { data, next } = cup;
    const name = (id) => (id === 0 ? '★나' : data.players[id].name);
    cupTexts.stage.setText(cup.out ? `결과: ${cup.out}` : next.stage);
    cupTexts.groups.forEach((text, n) => text.setText([
      `${groupName(n)} (3판 모두)`,
      ...cup.standings(n).map((r, k) => `${k + 1}. ${name(r.id)}  ${r.won}승 ${r.lost}패 (${r.games.join('-')})`),
    ].join('\n')));
    cupTexts.rounds.forEach((text, n) => {
      const round = data.rounds[n];
      const lines = round ? round.map((m) => `${name(m.a)}  ${m.games ? m.games.join(' : ') : '대'}  ${name(m.b)}`)
        : [n === 0 ? '각 조 1, 2위가 올라갑니다' : '-'];
      text.setText([`${roundName(4 >> n)} (5판 3선승)`, ...lines].join('\n'));
    });
    cupTexts.next.setText(next
      ? `다음 상대: ${next.opponent.name} (${LEVEL_NAMES[next.opponent.level]} · ${RUBBERS[next.opponent.rubber].name} 러버) · ${formatName(next)}`
      : cup.out === '우승!' ? '축하합니다! 대회에서 우승했습니다.' : '대회가 끝났습니다.');
    cupTexts.keys.setText(next ? 'Space 또는 Enter로 경기 시작 · N 새 대회 · Esc 메뉴' : 'Space 또는 Enter로 새 대회 · Esc 메뉴');
  }

  /** The choice of practices. result: what the last one brought. */
  openGym(result = null) {
    this.openMenu();
    this.title.forEach((o) => o.setVisible(false));
    this.gym.show(result);
    this.event = null;
  }

  /** The league or the tournament of the trained player. */
  openClub(where, result = null) {
    this.openMenu();
    this.title.forEach((o) => o.setVisible(false));
    this.club.show(where, result);
  }

  /** A match of the trained player is over. */
  finishBout() {
    if (!this.event) this.openGym(this.gym.finish('bout', this.match));
    else this.openClub(this.event.where, this.club.finishMatch(this.event.where, this.match));
  }

  leaveBout() {
    if (this.event) this.openClub(this.event.where);
    else this.openGym();
  }

  /** choice: what the gym screen returned, { stroke, partner, ... } for Practice. */
  startPractice(choice) {
    this.gym.close();
    this.training = true;
    this.match = new Practice(choice);
    this.cpus = [null, null];
    this.names = ['나', choice.partner.name];
    this.stage = '';
    this.freeze = 0;
    this.charge.reset();
    this.message.setText('');
    this.started = true;
  }

  /** Both players side by side, before a match of the trained player. */
  openBout(event = null) {
    const { career } = this.gym;
    this.event = event;
    this.gym.close();
    this.club.close();
    this.boutScreen.show(career.entrant, career.data.bouts.beaten, event && { ...event, format: formatName(event.format) });
  }

  startBout(rival) {
    const me = this.boutScreen.me;
    this.boutScreen.close();
    this.boutScreen.target = 'fore';
    this.bout = true;
    this.fast = false;
    this.match = new Bout(me, rival, this.event?.format);
    this.cpus = this.match.athletes;
    this.names = ['나', rival.name];
    this.stage = '';
    this.freeze = 0;
    this.charge.reset();
    this.message.setText('');
    this.paused = false;
    this.started = true;
  }

  /** One frame of it: waits for a choice, then plays on. */
  runBout(dt, pressed, go) {
    const { match } = this;
    if (match.choosing) {
      this.fast = false;
      if (this.boutScreen.choose(match, pressed, go)) this.message.setText('');
      if (match.phase === 'over') this.handle({ type: 'over', side: match.winner }); // left to the player
      return;
    }
    // The press that picked the target does not count: it has to be let go first.
    if (go) this.fast = true;
    if (!CHARGE_KEYS.smash.some((c) => this.controls.held.has(c))) this.fast = false;
    this.tempo = this.fast ? BOUT_TEMPO.fast : BOUT_TEMPO.normal;
    for (const s of this.sprites) s.anims.timeScale = this.tempo;
    for (const e of match.play(dt * this.tempo)) this.handle(e);
  }

  /** What is going on in a practice. */
  practiceLine() {
    const { match } = this;
    const now = match.stage === 'rally' ? `${match.stroke.name} 이어 치기` : `서브 후 공격 ${Math.min(SETS, match.results.length + 1)}/${SETS} · 성공 : 실패`;
    return `${now} · Esc 그만두기`;
  }

  startMatch() {
    this.bout = false;
    const { drill, cup } = MODES[this.mode];
    const next = cup ? this.cup.next : null;
    const cpus = next ? [null, { ...LEVELS[next.opponent.level], ...next.opponent.style }] : MODES[this.mode].cpus;
    this.names = next ? ['나', next.opponent.name] : NAMES;
    this.stage = next ? next.stage : '';
    const bestOf = next ? next.bestOf : this.bestOf;
    const used = {}; // the two automatic players take turns through the same list
    this.cpus = drill ? [null, new Feeder()] : cpus.map((level, side) => level && new Cpu(side, level, Math.random, used));
    this.drill = Boolean(drill);
    this.overTime = 0;
    const rubbers = drill ? [this.rubbers[0], 'tension'] : [this.rubbers[0], next ? next.opponent.rubber : this.rubbers[1]];
    // The automatic match has to show all three rubbers, so the two never start with the same one.
    if (cpus[0] && rubbers[0] === rubbers[1]) rubbers[1] = this.nextRubber(rubbers[1]);
    const auto = this.timingMode
      ? { speed: cpus.map((c) => c?.speed ?? 1), reaction: cpus.map((c) => c?.reaction ?? 0.12) } : null;
    this.tempo = auto ? cpus[1]?.tempo ?? 1.1 : 1;
    this.freeze = 0;
    this.charge.reset();
    this.seen = new Set();
    for (const text of this.featureTexts.flat()) text.setAlpha(0.45).setColor('#ffffff');
    for (const s of this.sprites) s.anims.timeScale = this.tempo;
    this.match = drill ? new Drill(Math.random, rubbers, auto) : new Match(Math.random, rubbers, auto, bestOf, Boolean(next?.every));
    this.lastPoint = null;
    this.paused = false;
    this.started = true;
    this.message.setText('');
    this.cupOpen = false;
    [...this.title, ...this.cupScreen].forEach((o) => o.setVisible(false));
  }

  begin() {
    if (MODES[this.mode].gym) this.openGym();
    else if (MODES[this.mode].cup) this.openCup();
    else this.startMatch();
  }

  nextRubber(key) {
    return RUBBER_KEYS[(RUBBER_KEYS.indexOf(key) + 1) % RUBBER_KEYS.length];
  }

  get auto() {
    return this.started && this.cpus[0] !== null && !this.training && !this.bout;
  }

  openMenu() {
    this.started = false;
    this.paused = false;
    this.drill = false;
    this.training = null;
    this.bout = false;
    this.gym.close();
    this.boutScreen.close();
    this.club.close();
    this.match = new Match();
    this.message.setText('');
    this.cupOpen = false;
    this.cupScreen.forEach((o) => o.setVisible(false));
    this.title.forEach((o) => o.setVisible(true));
  }

  update(time, delta) {
    const pressed = this.controls.pressed;
    const go = this.controls.read(SOLO_KEYS).shot !== null;
    if (pressed.has('KeyK')) this.guideOn = !this.guideOn;
    if (pressed.has('KeyM')) this.sound.mute = !this.sound.mute;
    if (this.gym.open || this.club.where) this.club.work();
    if (this.gym.open) {
      const next = this.gym.update(pressed, go);
      if (next === 'menu') this.openMenu();
      else if (next === 'bout') this.openBout();
      else if (next === 'league' || next === 'open') this.openClub(next);
      else if (next) this.startPractice(next);
    } else if (this.boutScreen.open) {
      const next = this.boutScreen.update(pressed, go);
      if (next === 'back') this.leaveBout();
      else if (next) this.startBout(next);
    } else if (this.club.where) {
      const { where, result } = this.club;
      const next = this.club.update(pressed, go);
      if (next === 'back') this.openGym(result?.day);
      else if (next) this.openBout({ where, ...next });
    } else if (this.cupOpen) {
      if (pressed.has('Escape')) this.openMenu();
      else if (go && this.cup.out) this.openCup(true);
      else if (pressed.has('KeyN') && !this.cup.out) {
        // Throwing a running tournament away takes a second press.
        if (this.dropAsked) this.openCup(true);
        else this.cupTexts.keys.setText('N을 한 번 더 누르면 지금 대회를 버리고 새로 시작합니다');
        this.dropAsked = !this.dropAsked;
      }
      else if (go) this.startMatch();
    } else if (!this.started) {
      const format = Object.keys(FORMATS).find((n) => pressed.has(`Digit${n}`));
      if (format) {
        this.bestOf = Number(format);
        this.showMode();
      }
      const turn = Number(pressed.has('ArrowRight') || pressed.has('KeyD'))
        - Number(pressed.has('ArrowLeft') || pressed.has('KeyA'));
      if (turn) {
        this.mode = (this.mode + turn + MODES.length) % MODES.length;
        this.showMode();
      }
      [['KeyS', 'KeyW'], ['ArrowDown', 'ArrowUp']].forEach(([next, back], side) => {
        const step = Number(pressed.has(next)) - Number(pressed.has(back));
        if (!step) return;
        const at = RUBBER_KEYS.indexOf(this.rubbers[side]) + step + RUBBER_KEYS.length;
        this.rubbers[side] = RUBBER_KEYS[at % RUBBER_KEYS.length];
        this.showMode();
      });
      if (pressed.has('KeyT')) {
        this.autoFeet = !this.autoFeet;
        this.showMode();
      }
      if (go) this.begin();
    } else if (pressed.has('Escape')) {
      // Given up, it does not count. A finished match does.
      if (this.bout && this.match.phase === 'over') this.finishBout();
      else if (this.bout) this.leaveBout();
      else if (this.training) this.openGym();
      else if (this.stage) this.openCup();
      else this.openMenu();
    } else if (this.match.phase === 'over') {
      this.overTime += delta / 1000;
      if (go && this.bout) this.finishBout();
      else if (go || (this.auto && this.overTime > AUTO_RESTART)) this.begin();
    } else {
      if (pressed.has('KeyP')) {
        this.paused = !this.paused;
        this.message.setText(this.paused ? '일시정지' : '');
      }
      if (this.drill) {
        for (let i = 0; i <= LESSONS.length; i += 1) {
          if (pressed.has(`Digit${i}`)) this.match.choose(i ? i - 1 : null);
        }
      }
      if (this.freeze > 0) {
        this.freeze -= delta / 1000;
      } else if (this.bout) {
        if (!this.paused) this.runBout(Math.min(delta / 1000, 0.1), pressed, go);
      } else if (!this.paused) {
        if (this.training) {
          this.tempo = this.match.tempo;
          // The knees bend as slowly as the strength gathers.
          this.sprites.forEach((s, side) => { s.anims.timeScale = this.tempo * (side === 0 && s.anims.getName().startsWith('load') ? 0.35 : 1); });
        }
        const dt = Math.min(delta / 1000, 0.1) * this.tempo;
        const solo = this.cpus[1] !== null;
        const inputs = this.training ? this.match.read(pressed, this.controls.held) : this.cpus.map((cpu, side) => (
          cpu ? cpu.think(this.match, dt)
            : this.match.auto ? this.charge.read(this.match) : this.controls.read(solo ? SOLO_KEYS : KEYS[side])));
        for (const e of this.match.update(dt, inputs)) this.handle(e);
      }
      if (this.training) {
        if (this.match.phase === 'over') this.openGym(this.gym.finish('play', this.match));
      }
    }
    pressed.clear();
    this.draw(delta);
  }

  handle(e) {
    if (e.type === 'swing') {
      // Drives and smashes are already wound up while the ball arrives: go straight to the push.
      const ready = this.sprites[e.side].anims.getName().startsWith('load');
      const { shot } = this.match.players[e.side];
      this.playStroke(e.side, ready && ['drive', 'side', 'smash', 'flick'].includes(shot) ? PUSH : 0);
    } else if (e.type === 'hit') {
      const smash = e.shot === 'smash';
      if (e.shot === 'serve') this.sprites[e.side].play(`strike${serveStroke(e, e.side)}`);
      else this.playStroke(e.side, CONTACT);
      const clean = e.timing === 'perfect';
      const poor = e.timing === 'early' || e.timing === 'late' || e.timing === 'stretch';
      this.touch(e, clean, poor);
      if (clean) this.freeze = smash ? 0.09 : 0.035; // the picture holds for a moment on a clean hit
      this.tick({ ...e, rubber: this.match.rubbers[e.side] });
      const at = project(e.x, e.y, e.z);
      const spark = this.add.sprite(at.x, at.y, 'spark').setDepth(!e.side ? 6 : e.shot === 'flick' ? 3.9 : 2.5).setScale((clean ? 1.5 : 1) / ART_SCALE).play('burst');
      spark.once('animationcomplete', () => spark.destroy());
      if (smash) this.cameras.main.shake(clean ? 170 : 110, clean ? 0.008 : 0.005);
      this.smashing = smash; // the ball burns its way across until the next stroke
      this.message.setText('');
      this.showShot(e, at);
    } else if (e.type === 'bounce') {
      this.knock('table', 0.75);
    } else if (e.type === 'net') {
      this.knock('net', 0.8);
    } else if (e.type === 'point') {
      this.lastPoint = spinReason(e.reason, this.match.lastContact);
      const kept = this.training && this.match.stage === 'rally' ? ` ${this.match.broke}번 이었어요` : '';
      this.message.setText(this.drill || this.training ? REASONS[e.reason] + kept : `${REASONS[e.reason]} ${this.names[e.side]} 득점`).setColor(COLORS[e.side]);
      if (this.auto && (this.match.scores[0] + this.match.scores[1]) % RUBBER_SWAP === 0 && this.match.winner === null) {
        this.match.rubbers = this.match.rubbers.map((key) => this.nextRubber(key));
        this.lastPoint = '두 선수가 러버를 바꿉니다';
      }
      this.bell(659, 0.25, 0.15);
      this.bell(988, 0.4, 0.27);
    } else if (e.type === 'early') {
      this.floatText(0, '너무 일찍 뗐어요', this.sprites[0].x, this.sprites[0].y - 105);
    } else if (e.type === 'stage') {
      this.message.setText('좋아요, 이제 서브 후 공격!').setColor('#ffe478');
    } else if (e.type === 'game') {
      const { history, winner } = this.match;
      this.message.setText(`${history.length}게임 ${this.names[e.side]} 승 ${history.at(-1).join(' : ')}`).setColor(COLORS[e.side]);
      if (winner === null) this.lastPoint = this.bestOfLine();
    } else if (e.type === 'over') {
      const { games, history } = this.match;
      if (this.stage) {
        this.cup.report([...games], [0, 1].map((side) => history.reduce((sum, s) => sum + s[side], 0)));
        this.saveCup();
      }
      this.message.setText(`${this.names[e.side]} 승리!${this.match.bestOf > 1 ? ` ${games.join(' : ')}` : ''}`).setColor(COLORS[e.side]);
      [523, 659, 784, 1047].forEach((f, i) => this.bell(f, 0.45, i * 0.13));
    }
  }

  /** Every game so far, as in "11:7 · 9:11 (3판 2선승)". */
  bestOfLine() {
    const { history } = this.match;
    return `${history.map((s) => s.join(':')).join(' · ')} (${formatName(this.match)})`;
  }

  /** Ticks off what the automatic match has shown. */
  tick(e) {
    if (!this.auto) return;
    FEATURES.forEach((list, side) => list.forEach(([, test], n) => {
      if (!test(e) || this.seen.has(`${side}${n}`)) return;
      this.seen.add(`${side}${n}`);
      this.featureTexts[side][n].setAlpha(1).setColor('#ffe478');
    }));
  }

  showShot(e, at) {
    const name = e.shot === 'serve' ? serveName(e) : shotName(e);
    const force = e.shot === 'smash' || e.shot === 'serve' ? '' : strength(e.power);
    this.floatText(e.side, (TIMINGS[e.timing] ?? '') + force + name, e.side ? this.sprites[1].x + 62 : at.x, at.y - (e.side ? 0 : 14));
  }

  /** Words beside a player that rise and fade. */
  floatText(side, words, x, y) {
    const text = this.shotTexts[side];
    this.tweens.killTweensOf(text);
    text.setText(words).setPosition(x, y).setAlpha(1);
    this.tweens.add({ targets: text, y: text.y - 12, alpha: 0, delay: 350, duration: 350 });
  }

  // Both players are right-handed. The far one faces us, so that hand is on the left of the screen.
  stroke(side) {
    const offset = (this.match.ball.x - this.match.players[side].x) * dirOf(side);
    return offset < 0 ? 'backhand' : 'swing';
  }

  playStroke(side, startFrame) {
    const { anims } = this.sprites[side];
    const { shot } = this.match.players[side];
    const stroke = this.stroke(side);
    const back = stroke === 'backhand' ? '-backhand' : '';
    // A drive goes down on one knee, then up through the ball. A cut chops from high to low.
    const key = shot === 'drive' || shot === 'side' ? `drive${back}` : shot === 'cut' ? `cut${back}`
      : shot === 'flick' ? 'flick' : shot === 'smash' && !back ? 'smash' : stroke;
    // The stroke already under way carries on; it only skips ahead to the ball.
    anims.play({ key, startFrame });
  }

  /** While a computer player bounces the ball before its serve: where the ball is, otherwise null. */
  dribble(side) {
    const serving = this.match.phase === 'serve' && side === this.match.server ? this.cpus[side]?.serving : null;
    if (!serving || serving.time >= serving.thinking) return null;
    const dir = dirOf(side);
    const beat = serving.time / RITUAL.beat;
    const fall = 1 - Math.abs(2 * (beat % 1) - 1); // 0 in the hand, 1 on the table
    return {
      x: (this.views[side].x ?? 0) - dir * (side ? 40 : 45), y: -dir * 118, z: TABLE.z + TUNING.ballRadius + 11 * (1 - fall * fall), taps: Math.floor(beat + 0.5),
    };
  }

  /** The ball as it is drawn: the rules know nothing of the bouncing before a serve. */
  shownBall() {
    const { match } = this;
    const bouncing = this.dribble(match.server);
    if (bouncing) {
      if (bouncing.taps > (this.taps ?? 0) && !this.paused) this.knock('table', 0.3);
      this.taps = bouncing.taps;
      this.caught = { ...bouncing, at: 0 };
      return { ...match.ball, ...bouncing };
    }
    this.taps = 0;
    const serving = match.phase === 'serve' ? this.cpus[match.server]?.serving : null;
    // Caught, and on its way to the open palm.
    const back = serving ? 1 - (serving.time - serving.thinking) / 0.25 : 0;
    if (back <= 0 || !this.caught) return match.ball;
    const to = (key) => match.ball[key] + (this.caught[key] - match.ball[key]) * back * back;
    return { ...match.ball, x: to('x'), y: to('y'), z: to('z') };
  }

  /** What the server has in mind, for those watching. */
  ideaLine() {
    const { match } = this;
    const idea = this.auto ? this.cpus[match.server]?.idea : null;
    if (!idea) return '';
    const attack = `${idea.aim < 0 ? '왼쪽' : '오른쪽'}으로 ${SHOTS[idea.shot].replace('!', '')}`;
    const name = this.names[match.server];
    if (idea.state === 'kept') return `${name}: 구상대로 ${attack}!`;
    if (idea.state === 'changed') return `${name}: 공이 낮아 스매시 대신 다른 공격`;
    return `${name}의 구상: ${serveName(idea.serve)}, 이어서 ${attack}`;
  }

  /** Is this player leaning in for a chiquita? A person may still change their mind by holding an arrow. */
  flicking(p, side) {
    const { match } = this;
    const flick = p.meet?.flick;
    if (!flick || match.clock < Math.max(p.meet.from, flick.at - LEAN)) return false;
    if (p.pressedAt !== null) return p.shot === 'flick';
    if (this.cpus[side]) return this.cpus[side].lean === true;
    if (this.training) return side === 0 && match.ready && match.clock <= flick.at + TUNING.timing.good;
    return this.charge.since === null && match.clock <= flick.at + TUNING.timing.good;
  }

  /** What a player does between strokes. */
  pose(p, side) {
    const { match } = this;
    const { ball } = match;
    if (match.phase === 'serve' && side === match.server) return this.dribble(side) ? 'dribble' : 'serve';
    if (match.phase === 'toss' && side === match.server) {
      const { shot, x, curve = 0 } = match.toss.input;
      const bend = shot === 'lob' ? Math.sign(x) || dirOf(side) : match.auto && (shot === 'drive' || shot === 'cut') ? curve : 0;
      return `toss${serveStroke({ kind: shot, curve: bend }, side)}`;
    }
    if (this.flicking(p, side)) return 'load-flick';
    if (this.training && side === 0) return this.readyPose(p);
    // The ball is about to arrive: sink onto the knee on that side, ready to push off.
    const ahead = (ball.y - p.y) * dirOf(side);
    const view = this.views[side];
    const near = ahead > 0 && ahead < 75 && Math.abs(ball.x - p.x) < 55;
    if (match.canReturn !== side) view.load = null;
    // Once sunk for a ball, stay down for it instead of switching to and fro.
    if (match.canReturn === side && (near || (match.auto && view.load))) {
      // The arrows held show which stroke is coming.
      const { since, way } = this.charge;
      const held = side === 0 && !this.cpus[0] && match.auto && since !== null;
      const high = p.meet && match.isHigh(p.meet);
      if (!view.load || !match.auto) view.load = { back: this.stroke(side) === 'backhand', high };
      const { back } = view.load;
      if (held && way.y < 0) return back ? 'load-cut-backhand' : 'load-cut';
      if (back) return 'load-backhand';
      return view.load.high && !held ? 'load-smash' : 'load';
    }
    return view.running && !this.paused ? 'run' : 'idle';
  }

  /** In a practice the knees bend while the key is held, once the feet have arrived. */
  readyPose(p) {
    const { match } = this;
    if (this.views[0].running && !this.paused) return 'run';
    if (!match.ready || !match.inPlace) return 'idle';
    const back = (p.meet?.hand ?? match.stance(0)) < 0;
    if (match.stage === 'rally' && match.stroke.shot === 'cut') return back ? 'load-cut-backhand' : 'load-cut';
    if (back) return 'load-backhand';
    return p.meet && match.isHigh(p.meet) ? 'load-smash' : 'load';
  }

  /** How far from its place in the rules a player is drawn, [sideways, in depth], so that the racket reaches the ball. */
  reachFor(p, side) {
    const { match } = this;
    const dir = dirOf(side);
    if ((match.phase === 'serve' || match.phase === 'toss') && match.server === side) {
      return this.dribble(side) ? null : [-dir * SERVING, 0];
    }
    const more = (hand) => -hand * dir * ((hand > 0 ? REACH.forehand : REACH.backhand) - REACH.rules);
    if (match.phase !== 'rally' || match.lastHitter === side) {
      // In a practice they already know the hand, and wait where the racket will reach the ball.
      const hand = this.training && match.phase !== 'point' ? match.stance(side) : 0;
      return hand ? [more(hand), this.views[side].depth] : null;
    }
    if (p.meet) {
      if (match.clock < p.meet.from) return null;
      if (this.flicking(p, side)) {
        const { flick } = p.meet;
        const ball = project(flick.x, flick.y, flick.z);
        // Up to the edge of the table, but not into it.
        const y = -dir * Math.max(TABLE.y, Math.min(165, -dir * floorDepth(ball.y + FLICK.up[side])));
        const x = (ball.x - FLICK.right[side] - VIEW.width / 2) / project(0, y, 0).scale;
        return [x - p.meet.standX, y + dir * TUNING.area.near];
      }
      const high = p.meet.hand > 0 && match.isHigh(p.meet);
      const feet = project(p.meet.x, p.meet.y, p.meet.z).y + HEIGHT[high ? 'high' : 'level'][side];
      return [more(p.meet.hand), Math.max(-28, Math.min(28, floorDepth(feet) - p.meet.standY))];
    }
    if (match.auto || match.canReturn !== side) return null;
    const hand = this.stroke(side) === 'backhand' ? -1 : 1;
    const gap = match.ball.x - p.x - hand * dir * (hand > 0 ? REACH.forehand : REACH.backhand);
    return [Math.max(-55, Math.min(55, gap)), 0];
  }

  /**
   * Where to draw a player. In the rules feet start and stop at once; here they speed up and slow down,
   * and tiny corrections do not count as running.
   */
  follow(p, side, delta) {
    const view = this.views[side];
    if (this.paused) return view;
    const dt = Math.min(delta, 100) / 1000;
    if (view.x === null || Math.hypot(p.x + view.shift - view.x, p.y + view.depth - view.y) > 90) Object.assign(view, { x: p.x + view.shift, y: p.y + view.depth, speed: 0 });
    // After a stroke the player first finishes the swing, then steps back.
    const wanted = this.reachFor(p, side);
    view.hold = wanted ? 0.22 : view.hold - dt;
    if (wanted || view.hold <= 0) {
      const ease = 1 - Math.exp(-dt / (wanted ? 0.09 : 0.2));
      view.shift += ((wanted?.[0] ?? 0) - view.shift) * ease;
      view.depth += ((wanted?.[1] ?? 0) - view.depth) * ease;
    }
    const share = 1 - Math.exp(-dt / 0.045);
    const [dx, dy] = [(p.x + view.shift - view.x) * share, (p.y + view.depth - view.y) * share];
    view.x += dx;
    view.y += dy;
    if (dt > 0) view.speed += (Math.hypot(dx, dy) / dt - view.speed) * (1 - Math.exp(-dt / 0.05));
    view.running = view.speed > (view.running ? 18 : 45);
    return view;
  }

  draw(delta = 0) {
    const { match } = this;
    const ball = this.shownBall();
    const finished = match.phase === 'point' || match.phase === 'over';

    // While hitting to and fro the scoreboard counts the strokes in a row.
    const counting = this.training && match.stage === 'rally';
    this.colon.setText(counting ? String(match.streak) : ':').setScale((counting ? 1.4 : 1) / ZOOM).setVisible(this.started);
    this.floorShadows.clear().fillStyle(0x1a1c2c, 0.35);
    this.tableMarks.clear();
    match.players.forEach((p, side) => {
      const s = this.sprites[side];
      const view = this.follow(p, side, delta);
      const feet = project(view.x, view.y, 0);
      s.setPosition(feet.x, feet.y);
      this.floorShadows.fillEllipse(s.x, s.y - 2 * feet.scale, 78 * feet.scale, 13 * feet.scale);
      const swinging = s.anims.isPlaying && STROKES.includes(s.anims.getName())
        && !((view.running || (side === 0 && match.ready)) && !s.anims.getName().startsWith('strike') && s.anims.currentFrame.index > RECOVERED);
      if (match.phase === 'over') this.loop(s, side === match.winner ? 'win' : 'lose');
      else if (!swinging) this.loop(s, this.pose(p, side));
      this.scoreTexts[side].setText(String(match.scores[side])).setVisible(this.started && !counting);
      this.rubberTexts[side].setText(`${this.started && (this.stage || this.bout) ? `${this.names[side]} · ` : ''}${RUBBERS[match.rubbers[side]].name} 러버`).setVisible(this.started && !this.training);
      this.gameTexts[side].setText(String(match.games[side])).setVisible(this.started && match.bestOf > 1);
      this.serveTexts[side].setVisible(this.started && !finished && !this.training && match.server === side);
    });

    const far = this.sprites[1];
    const { currentFrame, currentAnim } = far.anims;
    const over = currentAnim && far.anims.get(`over-${currentAnim.key}`);
    this.overArm.setVisible(Boolean(over));
    if (over) this.overArm.setPosition(far.x, far.y).setFrame(over.frames[currentFrame.index - 1].textureFrame);

    const game = Math.min(match.bestOf, match.history.length + (match.gameWinner === null ? 1 : 0));
    const stage = this.bout ? this.event?.stage : this.stage;
    this.stageText.setText(this.started && match.bestOf > 1 ? `${stage ? `${stage} · ` : ''}${formatName(match)} · ${game}게임` : '');

    this.drawBall(ball);
    this.drawCue();
    this.drawCharge();
    this.drawGuide();
    this.boutScreen.drawBout(this.bout && this.started ? match : null);
    for (const text of this.featureTexts.flat()) text.setVisible(this.auto);

    if (match.phase === 'over') {
      const then = this.bout ? 'Space 또는 Enter로 계속' : this.auto ? '곧 다음 경기를 시작합니다' : this.stage ? 'Space 또는 Enter로 대진표 보기' : 'Space 또는 Enter로 다시 하기';
      this.hint.setText(`${match.bestOf > 1 ? `${this.bestOfLine()} · ` : ''}${then}${this.stage || this.bout ? '' : ' · Esc 메뉴'}`);
    } else if (this.training) this.hint.setText(this.practiceLine());
    else if (this.bout) this.hint.setText(match.phase === 'point' ? this.lastPoint ?? '' : '');
    else if (this.started && match.phase === 'point') this.hint.setText(this.lastPoint ?? '');
    else if (this.drill) this.hint.setText(`${match.lesson.name}: ${match.auto ? match.lesson.tip.replace(/^(앞으로 나가|뒤에서) /, '') + (match.lesson.y > 0 && match.lesson.x <= 0 ? ' · 초록 고리에 Space: 치키타' : '') : match.lesson.tip} · 1~9 공 선택, 0 섞어서`);
    else if (this.started && this.ideaLine() && match.rally <= 2) this.hint.setText(this.ideaLine());
    else if (this.started && match.phase === 'serve') {
      const keys = this.cpus[match.server] ? '컴퓨터'
        : match.auto ? '↑ 탑스핀 · ↓ 커트 · ← → 횡회전 · Space 무회전 · C 누른 채 길게' : match.server
        ? 'Enter 탑스핀 · , 커트 · . 횡회전(← →) · / 무회전 · ↓ 누르면 길게'
        : 'Space 탑스핀 · F 커트 · G 횡회전(A D) · H 무회전 · W 누르면 길게';
      this.hint.setText(`${this.names[match.server]} 서브: ${keys}`);
    } else if (match.rally >= 5) this.hint.setText(`랠리 ${match.rally}`);
    else this.hint.setText('');
  }

  /** For the person playing: a ring that closes on the ball at the moment to hit it. */
  drawCue() {
    this.cue.clear();
    const { match } = this;
    const { meet, pressedAt } = match.players[0];
    if (!this.started || !match.auto || this.cpus[0] || !meet || pressedAt !== null || match.phase !== 'rally') return;
    const { perfect, good, flick: early } = TUNING.timing;
    const ease = (shot) => match.easeOf(match.players[0], shot);
    // A short ball gives two chances: green for a chiquita, then the usual one.
    const { flick } = meet;
    const soon = flick ? flick.at - match.clock : 0;
    const open = flick && soon < 0.55 && soon > -good * early * ease('flick');
    if (open) {
      const spot = project(flick.x, flick.y, flick.z);
      const now = Math.abs(soon) <= perfect * early * ease('flick');
      this.cue.lineStyle(now ? 2.5 : 1.5, now ? 0xffffff : 0x6dff8b, match.canReturn === 0 ? 1 : 0.55)
        .strokeCircle(spot.x, spot.y, 7 + Math.max(0, soon) * 60);
    }
    const left = meet.at - match.clock;
    const high = match.isHigh(meet);
    const usual = ease(high ? 'smash' : 'drive');
    if (left > 0.55 || left < -good * usual) return;
    const at = project(meet.x, meet.y, meet.z);
    const now = Math.abs(left) <= perfect * usual;
    this.cue.lineStyle(now ? 2.5 : 1.5, high ? 0xff5a4d : now ? 0xffffff : 0xffe478, open ? 0.3 : match.canReturn === 0 ? 1 : 0.55)
      .strokeCircle(at.x, at.y, 7 + Math.max(0, left) * 60);
  }

  /** A bar beside the player: how much spin is loaded, in the colour of that spin. */
  drawCharge() {
    const { match, charge, training } = this;
    if (!this.started || !match.auto || this.cpus[0] || (training ? !match.ready : charge.since === null)) return;
    const s = this.sprites[0];
    const { x, y } = training ? { x: 0, y: match.stroke.shot === 'cut' && match.stage === 'rally' ? -1 : 1 } : charge.way;
    const level = training ? match.gathered : charge.level(match);
    const color = y > 0 ? TRAILS.top : y < 0 ? TRAILS.back : TRAILS.side;
    const height = 46;
    const left = s.x - 66;
    const top = s.y - 92;
    this.cue.fillStyle(0x1a1c2c, 0.8).fillRect(left - 1, top - 1, 8, height + 2);
    const fill = Math.max(2, height * level);
    this.cue.fillStyle(training && level >= 1 ? 0xffffff : color, 1).fillRect(left, top + height - fill, 6, fill);
    if (y !== 0 && x !== 0) this.cue.fillStyle(TRAILS.side, 1).fillRect(left + 4, top + height - fill, 2, fill);
  }

  drawBall(ball) {
    const { match } = this;
    const at = project(ball.x, ball.y, ball.z);
    const behindTable = ball.y > TABLE.y;
    const depth = behindTable ? 2.6 : ball.y > 0 ? 3.8 : 6;
    this.ball.setPosition(at.x, at.y).setDepth(depth)
      .setFrame(String(ball.y > 40 ? 0 : ball.y > -80 ? 1 : 2)).setVisible(match.phase !== 'over');

    // The shadow shows where the ball is over the table or floor.
    const onTable = Math.abs(ball.x) <= TABLE.x && Math.abs(ball.y) <= TABLE.y && ball.z >= TABLE.z;
    if (match.phase !== 'over') {
      const under = project(ball.x, ball.y, onTable ? TABLE.z : 0);
      const layer = onTable ? this.tableMarks : this.floorShadows;
      layer.fillStyle(0x1a1c2c, 0.5).fillEllipse(under.x, under.y, 8 * under.scale, 4 * under.scale);
    }

    this.trail.clear().setDepth(depth - 0.1);
    if (match.phase !== 'rally') {
      this.trailPoints.length = 0;
      return;
    }
    if (!this.paused) this.trailPoints.push({ x: at.x, y: at.y, n: (this.trailPoints.at(-1)?.n ?? 0) + 1 });
    // Sidespin leaves a long trail, so the curve can be seen.
    while (this.trailPoints.length > (ball.side ? 45 : this.smashing ? 14 : 9)) this.trailPoints.shift();
    // The trail's color tells the kind of spin, its thickness how much.
    const amount = Math.max(Math.abs(ball.top), Math.abs(ball.side));
    // Sidespin mixed with topspin or cut shows both colors in turn.
    const plain = ball.top > 0.3 ? TRAILS.top : ball.top < -0.1 || (!ball.side && ball.top < 0) ? TRAILS.back : TRAILS.none;
    const other = ball.side && plain === TRAILS.none ? TRAILS.side : plain;
    this.trailPoints.forEach((p, n) => {
      const i = (n * 9) / this.trailPoints.length;
      if (this.smashing) {
        this.trail.fillStyle(i > 5 ? 0xffffff : 0xff7a3d, 0.1 * i).fillCircle(p.x, p.y, 0.8 + i * 0.42);
        return;
      }
      this.trail.fillStyle(ball.side && p.n % 8 < 4 ? TRAILS.side : other, i * (0.04 + 0.07 * amount)).fillCircle(p.x, p.y, 0.8 + i * (0.12 + 0.2 * amount));
    });

    // Ring where the shot will land.
    if (match.canReturn === null && !match.isServe) {
      const spot = landing(ball);
      if (spot && overTable(spot)) {
        const land = project(spot.x, spot.y, TABLE.z);
        this.tableMarks.lineStyle(1, 0xffe478, 0.8)
          .strokeEllipse(land.x, land.y, 20 * land.scale, 10 * land.scale);
      }
    }
  }

  loop(sprite, key) {
    // These run once and hold the last picture.
    if (key.startsWith('toss') || key.startsWith('load')) {
      if (sprite.anims.getName() !== key) sprite.play(key);
      return;
    }
    if (sprite.anims.getName() !== key || !sprite.anims.isPlaying) sprite.play({ key, repeat: -1 });
  }

  /** The speaker once sound may play, or null. */
  get speaker() {
    const ctx = this.sound.context;
    if (!ctx || this.sound.mute || ctx.state !== 'running') return null;
    if (this.speakerNow?.ctx !== ctx) this.speakerNow = new Speaker(ctx);
    return this.speakerNow;
  }

  /** A knock where the ball is: quieter on the far side, and a little to the left or right. */
  knock(kind, volume, bright = 1) {
    const { x, y } = this.match.ball;
    const far = Math.min(1, Math.max(0, (y + TABLE.y) / (2 * TABLE.y)));
    this.speaker?.knock(kind, volume * (1 - 0.3 * far), { pan: Math.max(-0.5, Math.min(0.5, x / 160)), bright });
  }

  /** The racket meets the ball: a knock and a rub, mixed by the stroke, its spin and the rubber. */
  touch(e, clean, poor) {
    const { hit, brush, way, kind = 'racket' } = e.shot === 'serve' ? SERVE_TOUCHES[e.kind] : TOUCHES[e.shot];
    // Every other stroke stays well below a smash.
    const force = (0.6 + 0.5 * e.power) * (e.shot === 'smash' ? 1 : 0.75);
    // A grippy rubber rubs more. Off the sweet spot the ball is not caught, only bumped.
    const grip = Math.min(1.2, RUBBERS[this.match.rubbers[e.side]].spin) * (poor ? 0.45 : 1);
    this.knock(kind, hit * force * (clean ? 1.15 : poor ? 0.9 : 1), kind === 'smash' ? 1.6 : poor ? 0.05 : clean ? 0.8 : 0.4);
    if (brush) this.knock(way, brush * force * grip, clean ? 1 : 0.6);
  }

  bell(freq, length, delay = 0) {
    this.speaker?.bell(freq, length, delay);
  }
}

window.game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: VIEW.width * ZOOM,
  height: VIEW.height * ZOOM,
  antialias: true,
  backgroundColor: '#1a1c2c',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: GameScene,
});
