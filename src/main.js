import { Cpu, LEVELS, SHOWCASE } from './cpu.js';
import { Drill, Feeder, LESSONS } from './drill.js';
import { Match, RUBBERS, TABLE, dirOf } from './match.js';
import { landing, overTable } from './physics.js';
import { VIEW, project } from './view.js';

const Phaser = window.Phaser;
const ZOOM = 2; // the court is 480x270; drawing it at 2x keeps the text sharp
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
  { label: '2인', cpus: [null, null] },
  { label: '자동 (관전)', cpus: [SHOWCASE, SHOWCASE] },
  { label: '스핀 연습', cpus: [null, null], drill: true },
];
const COLORS = ['#ff8a80', '#8ec5ff'];
const SHOTS = { drive: '드라이브', cut: '커트', lob: '로브', smash: '스매시!' };
const RUBBER_KEYS = Object.keys(RUBBERS);
const RUBBER_NOTES = {
  tension: '빠르고 잘 튀며 다루기 고른 러버',
  tacky: '회전이 강함 · 세게 쳐야 살고 상대 회전도 많이 탐',
  anti: '느리고 회전이 약함 · 상대 회전을 안 타고 뒤집어 보냄',
};
const STROKES = ['swing', 'backhand', 'drive', 'drive-backhand', 'strike'];
const AUTO_RESTART = 4; // seconds until the next automatic match
const REASONS = {
  net: '네트!', out: '아웃!', double: '투 바운드!', missed: '받지 못했어요!', serve: '서브 실수!',
  good: '성공!', high: '공이 떴어요!',
};
const SERVES = { drive: '탑스핀', cut: '커트', lob: '횡회전', smash: '무회전' };
const TRAILS = { top: 0xffa04d, back: 0x7df0ff, side: 0xd79bff, none: 0xfff7e0 };

const serveName = (e) => `${e.long ? '긴' : '짧은'} ${SERVES[e.kind]} 서브${[' ←', '', ' →'][e.curve + 1]}`;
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
    this.match = new Match();
    this.started = false;
    this.paused = false;
    this.mode = 1;
    this.rubbers = ['tension', 'tension'];
    this.cpus = [null, null];

    this.cameras.main.setZoom(ZOOM).centerOn(VIEW.width / 2, VIEW.height / 2);
    // Back to front: far player, table, net, near player. The ball moves between these layers.
    this.add.image(0, 0, 'background').setOrigin(0).setDepth(0);
    this.floorShadows = this.add.graphics().setDepth(1);
    this.add.image(0, 0, 'table').setOrigin(0).setDepth(3);
    this.tableMarks = this.add.graphics().setDepth(3.5);
    this.add.image(0, 0, 'net').setOrigin(0).setDepth(4);

    this.sprites = [0, 1].map((side) => {
      const key = `player${side + 1}`;
      const s = this.add.sprite(0, 0, key).setOrigin(0.5, 1).setFlipX(side === 1).setDepth(side ? 2 : 5);
      this.anims.createFromAseprite(key, undefined, s);
      s.play({ key: 'idle', repeat: -1 });
      return s;
    });
    this.trail = this.add.graphics();
    this.trailPoints = [];
    this.ball = this.add.sprite(0, 0, 'ball', '1');
    this.anims.createFromAseprite('spark');

    this.scoreTexts = [0, 1].map((side) => this.label(side ? 274 : 206, 18, 24, COLORS[side]));
    this.colon = this.label(240, 17, 18, '#ffffff').setText(':');
    this.serveTexts = [0, 1].map((side) => this.label(side ? 322 : 158, 18, 10, '#ffe478').setText('● 서브'));
    this.rubberTexts = [0, 1].map((side) => this.label(side ? 400 : 80, 18, 9, COLORS[side]));
    this.message = this.label(240, 36, 14, '#ffffff');
    this.hint = this.label(240, 49, 8, '#ffe478');
    this.shotTexts = COLORS.map((color) => this.label(0, 0, 10, color).setAlpha(0).setDepth(8));
    this.createTitle();
  }

  label(x, y, size, color) {
    return this.add.text(x, y, '', {
      fontFamily: FONT, fontSize: `${size * ZOOM}px`, fontStyle: 'bold', color,
      stroke: '#1a1c2c', strokeThickness: size > 12 ? 8 : 5, align: 'center',
    }).setOrigin(0.5).setScale(1 / ZOOM).setDepth(10);
  }

  createTitle() {
    const shade = this.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.82).setDepth(9);
    this.modeText = this.label(240, 60, 16, '#ffe478');
    this.leftKeys = this.label(130, 150, 9, '#ffffff');
    this.rightName = this.label(350, 82, 13, COLORS[1]);
    this.rightKeys = this.label(350, 150, 9, '#ffffff');
    this.leftName = this.label(130, 82, 13, COLORS[0]);
    this.rubberMenu = [130, 350].map((x) => this.label(x, 105, 8, '#ffe478'));
    this.title = [
      shade, ...this.rubberMenu, this.modeText, this.leftName, this.leftKeys, this.rightName, this.rightKeys,
      this.label(240, 32, 26, '#ffffff').setText('도트 탁구'),
      this.label(240, 205, 8, '#c0cbdc').setText('공이 내 쪽에 튄 뒤에 치세요. 치는 순간 좌우 키는 방향, 네트 쪽 키는 강하게, 뒤쪽 키는 약하게.\n회전에 맞지 않게 치면 네트에 걸리거나 뜨거나 아웃됩니다. 스매시는 높은 공에만 쓰세요.\n서브: 드라이브 키 탑스핀, 커트 키 커트, 로브 키 횡회전(← →로 휘는 쪽), 스매시 키 무회전 · 네트 쪽 키를 누르면 긴 서브\n11점 선취, 10:10부터는 2점 차 · P 일시정지 · M 소리 · Esc 메뉴'),
      this.label(240, 240, 11, '#ffe478').setText('← → 모드 · W S 빨강 러버 · ↑ ↓ 파랑 러버 · Space 또는 Enter로 시작'),
    ];
    this.showMode();
  }

  showMode() {
    const { label, cpus, drill } = MODES[this.mode];
    const level = cpus[1];
    this.modeText.setText(`◀  ${label}  ▶`);
    this.leftName.setText(cpus[0] ? '빨강 (컴퓨터)' : '빨강 (아래쪽)');
    this.rubberMenu.forEach((text, side) => {
      const key = this.rubbers[side];
      const { name, hardness } = RUBBERS[key];
      text.setText(drill && side ? '' : `${side ? '↑ ↓' : 'W S'}  ${name} 러버 (경도 ${hardness})\n${RUBBER_NOTES[key]}`);
    });
    if (cpus[0]) {
      this.leftKeys.setText('컴퓨터끼리 경기합니다\n드라이브 · 커트\n로브 · 스매시를\n고루 섞어 칩니다');
      this.rightName.setText('파랑 (컴퓨터)');
      this.rightKeys.setText('칠 때마다 타구 이름이 나오고\n경기가 끝나면\n자동으로 다시 시작해요');
      return;
    }
    this.leftKeys.setText('W A S D  이동\nSpace  서브 · 드라이브\nF  커트 (낮고 짧음)\nG  로브 (높고 느림)\nH  스매시 (빠름)');
    if (drill) {
      this.rightName.setText('파랑 (공 주는 기계)');
      this.rightKeys.setText('짧은 서브: 1 커트 · 2 탑스핀\n3 횡회전 ← · 4 횡회전 →\n긴 서브: 5 커트 · 6 탑스핀\n7 횡회전 ← · 8 횡회전 →\n9 회전 약한 커트 · 0 섞어서');
      return;
    }
    this.rightName.setText(level ? '파랑 (컴퓨터)' : '파랑 (위쪽)');
    this.rightKeys.setText(level ? '빨강은 이 키로도 조작해요\n방향키  이동\nZ  드라이브 · X  커트\nC  로브 · V  스매시'
      : '방향키  이동\nEnter  서브 · 드라이브\n,  커트 (낮고 짧음)\n.  로브 (높고 느림)\n/  스매시 (빠름)');
  }

  startMatch() {
    const { cpus, drill } = MODES[this.mode];
    this.cpus = drill ? [null, new Feeder()] : cpus.map((level, side) => level && new Cpu(side, level));
    this.drill = Boolean(drill);
    this.overTime = 0;
    const rubbers = drill ? [this.rubbers[0], 'tension'] : [...this.rubbers];
    this.match = drill ? new Drill(Math.random, rubbers) : new Match(Math.random, rubbers);
    this.lastPoint = null;
    this.paused = false;
    this.started = true;
    this.message.setText('');
    this.title.forEach((o) => o.setVisible(false));
  }

  get auto() {
    return this.started && this.cpus[0] !== null;
  }

  openMenu() {
    this.started = false;
    this.paused = false;
    this.drill = false;
    this.match = new Match();
    this.message.setText('');
    this.title.forEach((o) => o.setVisible(true));
  }

  update(time, delta) {
    const pressed = this.controls.pressed;
    const go = this.controls.read(SOLO_KEYS).shot !== null;
    if (pressed.has('KeyM')) this.sound.mute = !this.sound.mute;
    if (!this.started) {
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
      if (go) this.startMatch();
    } else if (pressed.has('Escape')) {
      this.openMenu();
    } else if (this.match.phase === 'over') {
      this.overTime += delta / 1000;
      if (go || (this.auto && this.overTime > AUTO_RESTART)) this.startMatch();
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
      if (!this.paused) {
        const dt = delta / 1000;
        const solo = this.cpus[1] !== null;
        const inputs = this.cpus.map((cpu, side) => (
          cpu ? cpu.think(this.match, dt) : this.controls.read(solo ? SOLO_KEYS : KEYS[side])));
        for (const e of this.match.update(dt, inputs)) this.handle(e);
      }
    }
    pressed.clear();
    this.draw();
  }

  handle(e) {
    if (e.type === 'swing') {
      this.playStroke(e.side, 0);
    } else if (e.type === 'hit') {
      const smash = e.shot === 'smash';
      if (e.shot === 'serve') this.sprites[e.side].play('strike');
      else this.playStroke(e.side, 2); // jump to the contact pose
      this.beep(smash ? 900 : e.cut ? 440 : 620, smash ? 0.09 : 0.05, 'square');
      const at = project(e.x, e.y, e.z);
      const spark = this.add.sprite(at.x, at.y, 'spark').setDepth(e.side ? 2.5 : 6).play('burst');
      spark.once('animationcomplete', () => spark.destroy());
      if (smash) this.cameras.main.shake(90, 0.004);
      this.message.setText('');
      this.showShot(e, at);
    } else if (e.type === 'bounce') {
      this.beep(380, 0.04, 'triangle');
    } else if (e.type === 'net') {
      this.beep(150, 0.09, 'triangle');
    } else if (e.type === 'point') {
      this.lastPoint = spinReason(e.reason, this.match.lastContact);
      this.message.setText(this.drill ? REASONS[e.reason] : `${REASONS[e.reason]} ${NAMES[e.side]} 득점`).setColor(COLORS[e.side]);
      this.beep(520, 0.1, 'square', 0.15);
      this.beep(780, 0.16, 'square', 0.26);
    } else if (e.type === 'over') {
      this.message.setText(`${NAMES[e.side]} 승리!`).setColor(COLORS[e.side]);
      [523, 659, 784, 1047].forEach((f, i) => this.beep(f, 0.16, 'square', i * 0.13));
    }
  }

  showShot(e, at) {
    const text = this.shotTexts[e.side];
    this.tweens.killTweensOf(text);
    const name = e.shot === 'serve' ? serveName(e) : SHOTS[e.shot];
    text.setText(e.shot === 'smash' || e.shot === 'serve' ? name : strength(e.power) + name).setPosition(at.x + (e.side ? 60 : 0), at.y - (e.side ? 0 : 14)).setAlpha(1);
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
    // A drive has its own stroke: down on one knee, then up through the ball.
    const drive = stroke === 'backhand' ? 'drive-backhand' : 'drive';
    const config = { key: shot === 'drive' ? drive : stroke, startFrame };
    // A cut chops from high to low: the same stroke backwards.
    if (shot === 'cut') anims.playReverse(config);
    else anims.play(config);
  }

  /** What a player does between strokes. */
  pose(p, side) {
    const { match } = this;
    const { ball } = match;
    if (match.phase === 'serve' && side === match.server) return 'serve';
    if (match.phase === 'toss' && side === match.server) return 'toss';
    // The ball is about to arrive: sink onto the knee on that side, ready to push off.
    const ahead = (ball.y - p.y) * dirOf(side);
    if (match.canReturn === side && ahead > 0 && ahead < 75 && Math.abs(ball.x - p.x) < 55) {
      return this.stroke(side) === 'backhand' ? 'load-backhand' : 'load';
    }
    return p.moving && !this.paused ? 'run' : 'idle';
  }

  draw() {
    const { match } = this;
    const { ball } = match;
    const finished = match.phase === 'point' || match.phase === 'over';

    this.colon.setVisible(this.started);
    this.floorShadows.clear().fillStyle(0x1a1c2c, 0.35);
    this.tableMarks.clear();
    match.players.forEach((p, side) => {
      const s = this.sprites[side];
      const feet = project(p.x, p.y, 0);
      s.setPosition(Math.round(feet.x), Math.round(feet.y));
      this.floorShadows.fillEllipse(s.x, s.y, 26 * feet.scale, 5 * feet.scale);
      const swinging = s.anims.isPlaying && STROKES.includes(s.anims.getName());
      if (match.phase === 'over') this.loop(s, side === match.winner ? 'win' : 'lose');
      else if (!swinging) this.loop(s, this.pose(p, side));
      this.scoreTexts[side].setText(String(match.scores[side])).setVisible(this.started);
      this.rubberTexts[side].setText(`${RUBBERS[match.rubbers[side]].name} 러버`).setVisible(this.started);
      this.serveTexts[side].setVisible(this.started && !finished && match.server === side);
    });

    this.drawBall(ball);

    if (match.phase === 'over') this.hint.setText(this.auto ? '곧 다음 경기를 시작합니다 · Esc 메뉴' : 'Space 또는 Enter로 다시 하기 · Esc 메뉴');
    else if (this.started && match.phase === 'point') this.hint.setText(this.lastPoint ?? '');
    else if (this.drill) this.hint.setText(`${match.lesson.name}: ${match.lesson.tip} · 1~9 공 선택, 0 섞어서`);
    else if (this.started && match.phase === 'serve') {
      const keys = this.cpus[match.server] ? '컴퓨터' : match.server
        ? 'Enter 탑스핀 · , 커트 · . 횡회전(← →) · / 무회전 · ↓ 누르면 길게'
        : 'Space 탑스핀 · F 커트 · G 횡회전(A D) · H 무회전 · W 누르면 길게';
      this.hint.setText(`${NAMES[match.server]} 서브: ${keys}`);
    } else if (match.rally >= 5) this.hint.setText(`랠리 ${match.rally}`);
    else this.hint.setText('');
  }

  drawBall(ball) {
    const { match } = this;
    const at = project(ball.x, ball.y, ball.z);
    const behindTable = ball.y > TABLE.y;
    const depth = behindTable ? 2.6 : ball.y > 0 ? 3.8 : 6;
    this.ball.setPosition(Math.round(at.x), Math.round(at.y)).setDepth(depth)
      .setFrame(String(ball.y > 40 ? 0 : ball.y > -80 ? 1 : 2)).setVisible(match.phase !== 'over');

    // The shadow shows where the ball is over the table or floor.
    const onTable = Math.abs(ball.x) <= TABLE.x && Math.abs(ball.y) <= TABLE.y && ball.z >= TABLE.z;
    if (match.phase !== 'over') {
      const under = project(ball.x, ball.y, onTable ? TABLE.z : 0);
      const layer = onTable ? this.tableMarks : this.floorShadows;
      layer.fillStyle(0x1a1c2c, 0.5).fillEllipse(under.x, under.y, 6 * under.scale, 3 * under.scale);
    }

    this.trail.clear().setDepth(depth - 0.1);
    if (match.phase !== 'rally') {
      this.trailPoints.length = 0;
      return;
    }
    if (!this.paused) this.trailPoints.push(at);
    // Sidespin leaves a long trail, so the curve can be seen.
    while (this.trailPoints.length > (ball.side ? 45 : 9)) this.trailPoints.shift();
    // The trail's color tells the kind of spin, its thickness how much.
    const amount = Math.max(Math.abs(ball.top), Math.abs(ball.side));
    const color = ball.side ? TRAILS.side : ball.top > 0.3 ? TRAILS.top : ball.top < 0 ? TRAILS.back : TRAILS.none;
    this.trailPoints.forEach((p, n) => {
      const i = (n * 9) / this.trailPoints.length;
      this.trail.fillStyle(color, i * (0.04 + 0.07 * amount)).fillCircle(p.x, p.y, 0.8 + i * (0.12 + 0.2 * amount));
    });

    // Ring where the shot will land.
    if (match.canReturn === null && !match.isServe) {
      const spot = landing(ball);
      if (spot && overTable(spot)) {
        const land = project(spot.x, spot.y, TABLE.z);
        this.tableMarks.lineStyle(1, 0xffe478, 0.8)
          .strokeEllipse(land.x, land.y, 14 * land.scale, 7 * land.scale);
      }
    }
  }

  loop(sprite, key) {
    // These run once and hold the last picture.
    if (key === 'toss' || key.startsWith('load')) {
      if (sprite.anims.getName() !== key) sprite.play(key);
      return;
    }
    if (sprite.anims.getName() !== key || !sprite.anims.isPlaying) sprite.play({ key, repeat: -1 });
  }

  beep(freq, length, wave, delay = 0) {
    const ctx = this.sound.context;
    if (!ctx || this.sound.mute || ctx.state !== 'running') return;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(wave === 'square' ? 0.05 : 0.16, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length);
  }
}

window.game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: VIEW.width * ZOOM,
  height: VIEW.height * ZOOM,
  pixelArt: true,
  backgroundColor: '#1a1c2c',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: GameScene,
});
