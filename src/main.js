import { Cpu, LEVELS, SHOWCASE } from './cpu.js';
import { Match, TABLE, dirOf, timeToTable } from './match.js';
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
];
const COLORS = ['#ff8a80', '#8ec5ff'];
const SHOTS = { drive: '드라이브', cut: '커트', lob: '로브', smash: '스매시!' };
const AUTO_RESTART = 4; // seconds until the next automatic match
const REASONS = {
  net: '네트!', out: '아웃!', double: '투 바운드!', missed: '받지 못했어요!', serve: '서브 실수!',
};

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
    this.modeText = this.label(240, 74, 16, '#ffe478');
    this.leftKeys = this.label(130, 144, 10, '#ffffff');
    this.rightName = this.label(350, 102, 13, COLORS[1]);
    this.rightKeys = this.label(350, 144, 10, '#ffffff');
    this.leftName = this.label(130, 102, 13, COLORS[0]);
    this.title = [
      shade, this.modeText, this.leftName, this.leftKeys, this.rightName, this.rightKeys,
      this.label(240, 40, 28, '#ffffff').setText('도트 탁구'),
      this.label(240, 202, 9, '#c0cbdc').setText('공이 내 쪽에 튄 뒤에 치세요. 치는 순간 좌우 키를 누르면 그쪽으로 보냅니다.\n스매시는 공이 높을 때만 네트를 넘어갑니다.\n11점 선취, 10:10부터는 2점 차 · P 일시정지 · M 소리 · Esc 메뉴'),
      this.label(240, 236, 12, '#ffe478').setText('← → 로 모드 선택 · Space 또는 Enter로 시작'),
    ];
    this.showMode();
  }

  showMode() {
    const { label, cpus } = MODES[this.mode];
    const level = cpus[1];
    this.modeText.setText(`◀  ${label}  ▶`);
    this.leftName.setText(cpus[0] ? '빨강 (컴퓨터)' : '빨강 (아래쪽)');
    if (cpus[0]) {
      this.leftKeys.setText('컴퓨터끼리 경기합니다\n드라이브 · 커트\n로브 · 스매시를\n고루 섞어 칩니다');
      this.rightName.setText('파랑 (컴퓨터)');
      this.rightKeys.setText('칠 때마다 타구 이름이 나오고\n경기가 끝나면\n자동으로 다시 시작해요');
      return;
    }
    this.leftKeys.setText('W A S D  이동\nSpace  서브 · 드라이브\nF  커트 (낮고 짧음)\nG  로브 (높고 느림)\nH  스매시 (빠름)');
    this.rightName.setText(level ? '파랑 (컴퓨터)' : '파랑 (위쪽)');
    this.rightKeys.setText(level ? '빨강은 이 키로도 조작해요\n방향키  이동\nZ  드라이브 · X  커트\nC  로브 · V  스매시'
      : '방향키  이동\nEnter  서브 · 드라이브\n,  커트 (낮고 짧음)\n.  로브 (높고 느림)\n/  스매시 (빠름)');
  }

  startMatch() {
    this.cpus = MODES[this.mode].cpus.map((level, side) => level && new Cpu(side, level));
    this.overTime = 0;
    this.match.reset();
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
    this.match.reset();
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
      this.playStroke(e.side, 2); // jump to the contact pose
      this.beep(smash ? 900 : e.cut ? 440 : 620, smash ? 0.09 : 0.05, 'square');
      const at = project(e.x, e.y, e.z);
      const spark = this.add.sprite(at.x, at.y, 'spark').setDepth(e.side ? 2.5 : 6).play('burst');
      spark.once('animationcomplete', () => spark.destroy());
      if (smash) this.cameras.main.shake(90, 0.004);
      this.message.setText('');
      if (this.auto && e.shot !== 'serve') this.showShot(e, at);
    } else if (e.type === 'bounce') {
      this.beep(380, 0.04, 'triangle');
    } else if (e.type === 'net') {
      this.beep(150, 0.09, 'triangle');
    } else if (e.type === 'point') {
      this.message.setText(`${REASONS[e.reason]} ${NAMES[e.side]} 득점`).setColor(COLORS[e.side]);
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
    text.setText(SHOTS[e.shot]).setPosition(at.x, at.y - 14).setAlpha(1);
    this.tweens.add({ targets: text, y: text.y - 12, alpha: 0, delay: 350, duration: 350 });
  }

  // Both players are right-handed. The far one faces us, so that hand is on the left of the screen.
  stroke(side) {
    const offset = (this.match.ball.x - this.match.players[side].x) * dirOf(side);
    return offset < 0 ? 'backhand' : 'swing';
  }

  playStroke(side, startFrame) {
    const { anims } = this.sprites[side];
    const config = { key: this.stroke(side), startFrame };
    // A cut chops from high to low: the same stroke backwards.
    if (this.match.players[side].shot === 'cut') anims.playReverse(config);
    else anims.play(config);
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
      const swinging = s.anims.isPlaying && ['swing', 'backhand'].includes(s.anims.getName());
      if (match.phase === 'over') this.loop(s, side === match.winner ? 'win' : 'lose');
      else if (!swinging) this.loop(s, p.moving && !this.paused ? 'run' : 'idle');
      this.scoreTexts[side].setText(String(match.scores[side])).setVisible(this.started);
      this.serveTexts[side].setVisible(this.started && !finished && match.server === side);
    });

    this.drawBall(ball);

    if (match.phase === 'over') this.hint.setText(this.auto ? '곧 다음 경기를 시작합니다 · Esc 메뉴' : 'Space 또는 Enter로 다시 하기 · Esc 메뉴');
    else if (this.started && match.phase === 'serve') {
      const key = this.cpus[match.server] ? '컴퓨터' : match.server ? 'Enter' : 'Space';
      this.hint.setText(`${NAMES[match.server]} 서브: ${key}`);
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
    if (this.trailPoints.length > 9) this.trailPoints.shift();
    this.trailPoints.forEach((p, i) => {
      this.trail.fillStyle(ball.cut ? 0x7df0ff : 0xfff7e0, i * 0.06).fillCircle(p.x, p.y, 0.8 + i * 0.2);
    });

    // Ring where the shot will land.
    if (match.canReturn === null && !match.isServe) {
      const t = timeToTable(ball);
      const x = ball.x + ball.vx * t;
      const y = ball.y + ball.vy * t;
      if (Math.abs(x) <= TABLE.x && Math.abs(y) <= TABLE.y) {
        const land = project(x, y, TABLE.z);
        this.tableMarks.lineStyle(1, 0xffe478, 0.8)
          .strokeEllipse(land.x, land.y, 14 * land.scale, 7 * land.scale);
      }
    }
  }

  loop(sprite, key) {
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
