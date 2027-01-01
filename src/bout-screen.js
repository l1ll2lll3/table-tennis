// What is drawn for a match of the trained player: both players side by side before it, where to aim, and
// how tired and how used to it everybody is. The rules are in bout.js.

import { RIVALS, TARGETS } from './bout.js';
import { SKILLS, timeOf } from './career.js';
import { RUBBERS, TABLE } from './match.js';
import { project } from './view.js';

const STROKES = ['fore', 'back', 'cut', 'smash', 'flick', 'serve'];
const ARROWS = { fore: ['ArrowLeft', 'KeyA'], back: ['ArrowRight', 'KeyD'], short: ['ArrowDown', 'KeyS'] };
const COLUMNS = { fore: 120, short: 240, back: 360 }; // in the order of the arrows on screen
const PANEL = { x: 50, y: 192, width: 380, height: 76 };
const NET_ZONE = 62; // how deep the part behind the net is
// Each part of the opponent's half, as [left, right, near, far].
const ZONES = {
  fore: [-TABLE.x, 0, NET_ZONE, TABLE.y], back: [0, TABLE.x, NET_ZONE, TABLE.y], short: [-TABLE.x, TABLE.x, 3, NET_ZONE],
};

/** The strokes a player is best at, in words. */
function strong(skills) {
  const [a, b] = [...STROKES].sort((p, q) => skills[q] - skills[p]);
  return `${SKILLS[a]}, ${SKILLS[b]}`;
}

export class BoutScreen {
  constructor(scene) {
    this.scene = scene;
    const heads = ['구력', '연습', '체력', '러버', '잘하는 것'].map((name, n) => scene.label(240, 98 + n * 18, 8.5, '#c0cbdc').setText(name));
    this.rows = heads.map(({ y }) => [130, 350].map((x) => scene.label(x, y, 9, '#ffffff')));
    this.names = [scene.label(130, 72, 13, '#ff8a80').setText('나'), scene.label(350, 72, 13, '#8ec5ff')];
    this.about = scene.label(240, 206, 8, '#c0cbdc');
    this.keys = scene.label(240, 244, 9.5, '#ffe478');
    this.title = scene.label(240, 28, 18, '#ffffff');
    this.intro = [
      scene.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.9).setDepth(9),
      this.title, ...heads, ...this.names, ...this.rows.flat(), this.about, this.keys,
    ];
    this.target = 'fore';
    this.panel = scene.add.graphics().setDepth(9);
    this.zones = scene.add.graphics().setDepth(3.6);
    this.bars = scene.add.graphics().setDepth(9);
    this.strength = [34, 354].map((x) => scene.label(x, 36, 6.5, '#ffffff'));
    this.notice = scene.label(240, 201, 8, '#ffe478');
    this.options = Object.fromEntries(Object.entries(COLUMNS).map(([key, x]) => [key, [
      scene.label(x, 217, 9.5, '#ffffff'), scene.label(x, 230, 7.5, '#c0cbdc'), scene.label(x - 38, 242, 6.5, '#c0cbdc').setText('적응'),
    ]]));
    this.help = scene.label(240, 258, 8, '#ffe478');
    this.close();
  }

  // ---- before the match ----

  /** me: what Career.entrant returns. beaten: names of those beaten before. event: a match already fixed, as { rival, stage, format: text }. */
  show(me, beaten, event = null) {
    this.me = me;
    this.beaten = beaten;
    this.event = event;
    if (this.pick === undefined) this.pick = Math.max(0, RIVALS.findIndex((r) => !beaten.includes(r.name)));
    this.open = true;
    this.intro.forEach((o) => o.setVisible(true));
    this.drawIntro();
  }

  close() {
    this.open = false;
    this.intro.forEach((o) => o.setVisible(false));
    this.drawBout(null);
  }

  /** Reacts to the keys before the match. Returns the opponent to play, 'back', or null. */
  update(pressed, go) {
    const on = (codes) => codes.some((c) => pressed.has(c));
    if (pressed.has('Escape')) return 'back';
    const turn = Number(on(ARROWS.back)) - Number(on(ARROWS.fore));
    if (turn && !this.event) {
      this.pick = (this.pick + turn + RIVALS.length) % RIVALS.length;
      this.drawIntro();
    }
    return go ? this.rival : null;
  }

  get rival() {
    return this.event?.rival ?? RIVALS[this.pick];
  }

  drawIntro() {
    const { me, rival, event } = this;
    this.title.setText(event?.stage ?? '연습 시합');
    this.names[1].setText(event ? rival.name : `◀ ${rival.name} ▶`);
    this.keys.setText(`${event ? '' : '← → 상대 · '}Space 시합 시작 · Esc 돌아가기`);
    [me, rival].forEach((p, side) => {
      const words = [timeOf(p.weeks), `${p.count}번`, String(Math.round(p.skills.stamina)), RUBBERS[p.rubber].name, strong(p.skills)];
      words.forEach((text, n) => this.rows[n][side].setText(text));
    });
    this.about.setText([
      `${event ? event.format : `${this.pick + 1} / ${RIVALS.length}번째 상대 · 3판 2선승`}${this.beaten.includes(rival.name) ? ' · 이긴 적 있음' : ''}`,
      me.energy < 88 ? '지금 피로가 쌓여서 지친 채로 시작합니다. 쉬고 나가면 낫습니다.' : '선수는 스스로 치고, 두 점마다 어디를 노릴지 고릅니다.',
    ].join('\n'));
  }

  // ---- during the match ----

  /** Reacts to the keys while the match waits for a choice. True once it goes on. */
  choose(match, pressed, go) {
    const target = Object.keys(ARROWS).find((k) => ARROWS[k].some((c) => pressed.has(c)));
    if (target) this.target = target;
    if (pressed.has('KeyT') && match.canPause) {
      match.pauseFor(0);
      match.notice = '작전 시간! 체력을 조금 되찾고 상대의 기세를 끊었습니다';
    }
    if (pressed.has('KeyR')) match.playOut();
    else if (go) match.choose(this.target);
    return go;
  }

  /** match: the Bout to draw, or null to clear everything. */
  drawBout(match) {
    const choosing = Boolean(match?.choosing);
    this.bars.clear();
    this.strength.forEach((text, side) => {
      text.setVisible(Boolean(match));
      if (!match) return;
      const { energy } = match.athletes[side];
      const x = text.x + 12;
      const { run } = match;
      text.setText('체력');
      this.bars.fillStyle(0x1a1c2c, 0.8).fillRect(x - 1, 32, 82, 8);
      this.bars.fillStyle(energy > 50 ? 0x6dff8b : energy > 25 ? 0xffa04d : 0xff5a4d, 1).fillRect(x, 33, 0.8 * energy, 6);
      // A run of points, one mark each.
      if (run.side === side) for (let n = 0; n < Math.min(8, run.count); n += 1) this.bars.fillStyle(0xffe478, 1).fillRect(x + n * 6, 42, 4, 3);
    });
    this.panel.clear();
    this.zones.clear();
    for (const o of [this.notice, this.help, ...Object.values(this.options).flat()]) o.setVisible(choosing);
    if (!choosing) return;
    const { x, y, width, height } = PANEL;
    this.panel.fillStyle(0x1a1c2c, 0.9).fillRect(x, y, width, height);
    this.notice.setText(match.notice);
    this.help.setText(`화살표로 노릴 곳을 고르고 Space${match.canPause ? ' · T 작전 시간 (한 번)' : ''} · R 끝까지 맡기기`);
    for (const [key, [name, record, label]] of Object.entries(this.options)) {
      const picked = key === this.target;
      const [won, lost] = match.notes[key];
      name.setText(`${TARGETS[key].key} ${TARGETS[key].name}`).setColor(picked ? '#ffe478' : '#ffffff');
      record.setText(won + lost ? `딴 점 ${won} · 잃은 점 ${lost}` : '아직 모름');
      this.panel.fillStyle(0x3a4466, 1).fillRect(label.x + 12, 239, 64, 6);
      this.panel.fillStyle(0xff8a80, 1).fillRect(label.x + 12, 239, 64 * match.athletes[1].usedTo[key], 6);
      if (picked) this.panel.lineStyle(1, 0xffe478, 1).strokeRect(COLUMNS[key] - 56, 209, 112, 40);
      const [left, right, near, far] = ZONES[key];
      const corners = [[left, near], [right, near], [right, far], [left, far]].map(([a, b]) => project(a, b, TABLE.z));
      this.zones.fillStyle(picked ? 0xffe478 : 0xffffff, picked ? 0.6 : 0.12).fillPoints(corners, true);
    }
  }
}
