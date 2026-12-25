// The practice screen: what the player can do, what to train next, and what the last practice brought.
// The rules are in career.js, the practice itself in practice.js.

import { Career, GROWTH, PRACTICES, SKILLS, wear } from './career.js';

const SAVE = 'table-tennis-career';
const WHY = {
  weak: '약하게 넘어감', missed: '못 맞힘', out: '아웃', net: '네트', serve: '서브 실수', off: '과녁 벗어남',
  stretch: '겨우 닿음', double: '늦음',
};
const BAR = { x: 66, width: 100, height: 6 };
const HELP = '일주일에 세 번 연습합니다. 여러 가지를 고르게 하고, 지치면 쉬세요.';

export class Gym {
  constructor(scene) {
    const text = (x, y, size, color) => scene.label(x, y, size, color).setOrigin(0, 0.5).setAlign('left');
    this.bars = scene.add.graphics().setDepth(9.5);
    this.texts = {
      status: scene.label(240, 42, 8.5, '#c0cbdc'),
      skills: Object.values(SKILLS).map((name, n) => [
        text(22, 66 + n * 14, 8.5, '#ffffff').setText(name), text(172, 66 + n * 14, 8.5, '#ffe478')]),
      tired: [text(22, 170, 8.5, '#ffffff').setText('피로'), text(172, 170, 8.5, '#ffffff')],
      list: PRACTICES.map((_, n) => text(272, 66 + n * 13, 9, '#ffffff')),
      about: scene.label(364, 186, 7.5, '#c0cbdc'),
      result: scene.label(240, 218, 8.5, '#ffffff'),
      keys: scene.label(240, 246, 9.5, '#ffe478'),
    };
    this.screen = [
      scene.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.9).setDepth(9),
      scene.label(240, 22, 18, '#ffffff').setText('평소 연습'), this.bars, ...Object.values(this.texts).flat(2),
    ];
    this.pick = 0;
    this.load();
    this.close();
  }

  load() {
    this.career = new Career();
    try {
      const saved = localStorage.getItem(SAVE);
      if (saved) this.career = new Career(Math.random, JSON.parse(saved));
    } catch {
      // No storage here, or nothing usable in it: a new player.
    }
  }

  save() {
    try {
      localStorage.setItem(SAVE, JSON.stringify(this.career.data));
    } catch {
      // Without storage the player just does not survive a reload.
    }
  }

  /** result: what the last practice brought, from finish(). */
  show(result = null) {
    this.result = result;
    this.dropAsked = false;
    this.open = true;
    this.screen.forEach((o) => o.setVisible(true));
    this.draw();
  }

  close() {
    this.open = false;
    this.screen.forEach((o) => o.setVisible(false));
  }

  /** Counts a practice. results: how each ball went, none for running and resting. */
  finish(key, results = []) {
    const goods = results.filter((r) => r === 'good').length;
    const result = { ...this.career.finish(key, results.length ? goods / results.length : undefined), results, goods };
    this.save();
    return result;
  }

  /** Reacts to the keys. Returns the practice to start, 'menu' to leave, or null. */
  update(pressed, go) {
    const on = (...codes) => codes.some((c) => pressed.has(c));
    const step = Number(on('ArrowDown', 'KeyS')) - Number(on('ArrowUp', 'KeyW'));
    if (on('Escape')) return 'menu';
    if (on('KeyN')) {
      // Throwing a trained player away takes a second press.
      if (this.dropAsked) {
        this.career = new Career();
        this.save();
        this.show();
      } else {
        this.dropAsked = true;
        this.draw();
      }
      return null;
    }
    if (step) {
      this.pick = (this.pick + step + PRACTICES.length) % PRACTICES.length;
      this.dropAsked = false;
      this.draw();
    }
    if (!go) return null;
    const practice = PRACTICES[this.pick];
    if (this.career.missing(practice).length) return null;
    if (practice.key !== 'rest') return practice;
    this.show(this.finish('rest'));
    return null;
  }

  drawBar(y, value, color, before = value) {
    const { x, width, height } = BAR;
    const part = (from, to, c) => this.bars.fillStyle(c, 1).fillRect(x + (from * width) / 100, y - height / 2, ((to - from) * width) / 100, height);
    part(0, 100, 0x3a4466);
    part(0, value, color);
    if (value > before) part(before, Math.max(value, before + 1.5), 0x6dff8b); // what the last practice added
  }

  draw() {
    const { career, texts, result } = this;
    const { data, rank } = career;
    texts.status.setText(`${rank.name} · 구력 ${career.years} · 연습 ${data.count}번 · ${data.week}주째, 이번 주 ${GROWTH.sessions}번 중 ${data.done.length + 1}번째`);
    this.bars.clear();
    Object.keys(SKILLS).forEach((key, n) => {
      const value = data.skills[key];
      const before = result ? result.before[key] : value;
      const more = value - before;
      texts.skills[n][1].setText(value.toFixed(1) + (more >= 0.05 ? `  +${more.toFixed(1)}` : ''));
      this.drawBar(66 + n * 14, value, 0xffe478, before);
    });
    const worn = wear(data.tired);
    const [word, color, bar] = worn > 0.5 ? ['많이 지침', '#ff8a80', 0xff5a4d] : worn > 0 ? ['조금 지침', '#ffe478', 0xffa04d] : ['괜찮음', '#ffffff', 0x8ec5ff];
    texts.tired[1].setText(word).setColor(color);
    this.drawBar(170, data.tired, bar);
    PRACTICES.forEach((p, n) => {
      const locked = career.missing(p).length > 0;
      const times = p.key === 'rest' ? 0 : data.done.filter((k) => k === p.key).length;
      texts.list[n].setText(`${n === this.pick ? '▶ ' : ''}${p.name}${locked ? ' (잠김)' : times ? ` (이번 주 ${times}번)` : ''}`)
        .setColor(n === this.pick ? '#ffe478' : '#ffffff').setAlpha(locked ? 0.45 : 1);
    });
    const pick = PRACTICES[this.pick];
    const missing = career.missing(pick).map(([key, wanted]) => `${SKILLS[key]} ${wanted}`).join(', ');
    texts.about.setText(pick.about + (missing ? `\n${missing}부터 할 수 있습니다.` : ''));
    texts.result.setText(result ? this.summary(result) : HELP);
    texts.keys.setText(this.dropAsked ? 'N을 한 번 더 누르면 지금까지 키운 실력을 버리고 처음부터 시작합니다'
      : '↑ ↓ 고르기 · Space 또는 Enter로 시작 · N 처음부터 · Esc 메뉴');
  }

  summary({ key, tired, newWeek, results, goods }) {
    const { name } = PRACTICES.find((p) => p.key === key);
    const count = {};
    for (const r of results) if (r !== 'good') count[r] = (count[r] ?? 0) + 1;
    const why = Object.entries(count).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${WHY[r] ?? r} ${n}`).join(' · ');
    const line = key === 'rest' ? `푹 쉬었습니다. 피로 ${Math.round(tired[0])} → ${Math.round(tired[1])}`
      : results.length ? `${name}: ${results.length}개 중 ${goods}개 성공${why ? ` (${why})` : ''}` : `${name}: 끝까지 뛰었습니다.`;
    return line + (newWeek ? '\n한 주가 지나 피로가 풀렸습니다.' : '');
  }
}
