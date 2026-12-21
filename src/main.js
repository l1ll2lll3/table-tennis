import { Cpu, LEVELS } from './cpu.js';
import { COURT, Match } from './match.js';

const Phaser = window.Phaser;
const ZOOM = 2; // the court is 480x270; drawing it at 2x keeps the text sharp
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

// Physical key codes, so the controls also work while the Korean input mode is on.
const KEYS = [
  { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], swing: ['Space', 'KeyF'] },
  { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], swing: ['Enter', 'NumpadEnter', 'Slash'] },
];
const GAME_KEYS = new Set(KEYS.flatMap((k) => Object.values(k).flat()));
const NAMES = ['빨강', '파랑'];
const MODES = [
  ...Object.values(LEVELS).map((level) => ({ label: `1인 · ${level.name}`, level })),
  { label: '2인', level: null },
];
const COLORS = ['#ff8a80', '#8ec5ff'];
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

  /** sides: whose keys to read. A single player may use either set. */
  read(sides) {
    const codesFor = (name) => sides.flatMap((side) => KEYS[side][name]);
    const k = Object.fromEntries(Object.keys(KEYS[0]).map((name) => [name, codesFor(name)]));
    const down = (codes) => codes.some((c) => this.held.has(c));
    const hit = (codes) => codes.some((c) => this.pressed.has(c));
    return {
      move: Number(down(k.right)) - Number(down(k.left)),
      aim: down(k.up) ? 'lob' : down(k.down) ? 'smash' : 'drive',
      swing: hit(k.swing),
    };
  }
}

class GameScene extends Phaser.Scene {
  constructor() {
    super('game');
  }

  preload() {
    for (const name of ['background', 'table', 'ball', 'spark', 'player1', 'player2']) {
      this.load.aseprite(name, `assets/${name}.png`, `assets/${name}.json`);
    }
  }

  create() {
    this.controls = new Controls();
    this.match = new Match();
    this.started = false;
    this.paused = false;
    this.mode = 1;
    this.cpu = null;

    this.cameras.main.setZoom(ZOOM).centerOn(COURT.width / 2, 135);
    this.add.image(0, 0, 'background').setOrigin(0);
    this.shadows = this.add.graphics();
    this.add.image(108, 176, 'table').setOrigin(0);

    this.sprites = [0, 1].map((side) => {
      const key = `player${side + 1}`;
      const s = this.add.sprite(0, COURT.floor, key).setOrigin(0.5, 1).setFlipX(side === 1);
      this.anims.createFromAseprite(key, undefined, s);
      s.play({ key: 'idle', repeat: -1 });
      return s;
    });
    this.trail = this.add.graphics();
    this.trailPoints = [];
    this.ball = this.add.image(0, 0, 'ball');
    this.anims.createFromAseprite('spark');

    this.scoreTexts = [0, 1].map((side) => this.label(side ? 282 : 198, 24, 30, COLORS[side]));
    this.colon = this.label(240, 24, 20, '#ffffff').setText(':');
    this.serveTexts = [0, 1].map((side) => this.label(side ? 340 : 140, 24, 10, '#ffe478').setText('● 서브'));
    this.message = this.label(240, 62, 18, '#ffffff');
    this.hint = this.label(240, 80, 9, '#ffe478');
    this.createTitle();
  }

  label(x, y, size, color) {
    return this.add.text(x, y, '', {
      fontFamily: FONT, fontSize: `${size * ZOOM}px`, fontStyle: 'bold', color,
      stroke: '#1a1c2c', strokeThickness: size > 12 ? 8 : 5, align: 'center',
    }).setOrigin(0.5).setScale(1 / ZOOM).setDepth(10);
  }

  createTitle() {
    const shade = this.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.78).setDepth(9);
    this.modeText = this.label(240, 74, 16, '#ffe478');
    this.leftKeys = this.label(130, 139, 10, '#ffffff');
    this.rightName = this.label(350, 102, 13, COLORS[1]);
    this.rightKeys = this.label(350, 139, 10, '#ffffff');
    this.title = [
      shade, this.modeText, this.leftKeys, this.rightName, this.rightKeys,
      this.label(240, 40, 28, '#ffffff').setText('도트 탁구'),
      this.label(130, 102, 13, COLORS[0]).setText('빨강 (왼쪽)'),
      this.label(240, 194, 9, '#c0cbdc').setText('공이 내 쪽 테이블에 튄 뒤에 치세요. 스매시는 공이 높을 때만 네트를 넘어갑니다.\n11점 선취, 10:10부터는 2점 차 · P 일시정지 · M 소리 · Esc 메뉴'),
      this.label(240, 228, 12, '#ffe478').setText('← → 로 모드 선택 · Space 또는 Enter로 시작'),
    ];
    this.showMode();
  }

  showMode() {
    const { label, level } = MODES[this.mode];
    this.modeText.setText(`◀  ${label}  ▶`);
    this.leftKeys.setText('A D  이동\nSpace  서브 · 스윙\nW 누른 채  로브\nS 누른 채  스매시');
    this.rightName.setText(level ? '파랑 (컴퓨터)' : '파랑 (오른쪽)');
    this.rightKeys.setText(level ? '방향키와 Enter로도\n빨강을 조작할 수 있어요'
      : '← →  이동\nEnter  서브 · 스윙\n↑ 누른 채  로브\n↓ 누른 채  스매시');
  }

  startMatch() {
    const { level } = MODES[this.mode];
    this.cpu = level ? new Cpu(1, level) : null;
    this.match.reset();
    this.paused = false;
    this.started = true;
    this.message.setText('');
    this.title.forEach((o) => o.setVisible(false));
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
    const go = this.controls.read([0, 1]).swing;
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
      if (go) this.startMatch();
    } else {
      if (pressed.has('KeyP')) {
        this.paused = !this.paused;
        this.message.setText(this.paused ? '일시정지' : '');
      }
      if (!this.paused) {
        const dt = delta / 1000;
        const inputs = this.cpu
          ? [this.controls.read([0, 1]), this.cpu.think(this.match, dt)]
          : [this.controls.read([0]), this.controls.read([1])];
        for (const e of this.match.update(dt, inputs)) this.handle(e);
      }
    }
    pressed.clear();
    this.draw();
  }

  handle(e) {
    if (e.type === 'swing') {
      this.sprites[e.side].play('swing');
    } else if (e.type === 'hit') {
      const smash = e.shot === 'smash';
      this.sprites[e.side].play({ key: 'swing', startFrame: 2 }); // jump to the contact pose
      this.beep(smash ? 900 : 620, smash ? 0.09 : 0.05, 'square');
      const spark = this.add.sprite(e.x, e.y, 'spark').play('burst');
      spark.once('animationcomplete', () => spark.destroy());
      if (smash) this.cameras.main.shake(90, 0.004);
      this.message.setText('');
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

  draw() {
    const { match } = this;
    const { ball } = match;
    const finished = match.phase === 'point' || match.phase === 'over';

    this.colon.setVisible(this.started);
    this.shadows.clear().fillStyle(0x1a1c2c, 0.35);
    match.players.forEach((p, side) => {
      const s = this.sprites[side];
      s.x = Math.round(p.x);
      this.shadows.fillEllipse(s.x, COURT.floor, 36, 6);
      const swinging = s.anims.isPlaying && s.anims.getName() === 'swing';
      if (match.phase === 'over') this.loop(s, side === match.winner ? 'win' : 'lose');
      else if (!swinging) this.loop(s, p.moving && !this.paused ? 'run' : 'idle');
      this.scoreTexts[side].setText(String(match.scores[side])).setVisible(this.started);
      this.serveTexts[side].setVisible(this.started && !finished && match.server === side);
    });

    this.ball.setPosition(Math.round(ball.x), Math.round(ball.y)).setVisible(match.phase !== 'over');
    this.trail.clear();
    if (match.phase === 'rally') {
      if (!this.paused) this.trailPoints.push({ x: ball.x, y: ball.y });
      if (this.trailPoints.length > 9) this.trailPoints.shift();
      this.trailPoints.forEach((p, i) => {
        this.trail.fillStyle(0xfff7e0, i * 0.06).fillCircle(p.x, p.y, 1 + i * 0.2);
      });
    } else {
      this.trailPoints.length = 0;
    }

    if (match.phase === 'over') this.hint.setText('Space 또는 Enter로 다시 하기 · Esc 메뉴');
    else if (this.started && match.phase === 'serve') {
      const key = !match.server ? 'Space' : this.cpu ? '컴퓨터' : 'Enter';
      this.hint.setText(`${NAMES[match.server]} 서브: ${key}`);
    } else if (match.rally >= 5) this.hint.setText(`랠리 ${match.rally}`);
    else this.hint.setText('');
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
  width: COURT.width * ZOOM,
  height: 270 * ZOOM,
  pixelArt: true,
  backgroundColor: '#1a1c2c',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: GameScene,
});
