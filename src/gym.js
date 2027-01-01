// The practice screen: how good the player is, what to practise next and with whom, and what the last practice brought.
// The rules are in career.js, the practice itself in practice.js.

import { Career, GROWTH, SKILLS, wear } from './career.js';
import { describe } from './club-screen.js';
import { RIVALS } from './bout.js';
import { PARTNERS } from './practice.js';

const SAVE = 'table-tennis-career';
const CHOICES = [
  { name: '포핸드 연습', stroke: 'fore', about: '몸 오른쪽 공을 끊기지 않게 이어 친 뒤, 서브 후 공격을 8번 합니다.' },
  { name: '백핸드 연습', stroke: 'back', about: '몸 왼쪽 공을 끊기지 않게 이어 친 뒤, 서브 후 공격을 8번 합니다.' },
  { name: '커트 연습', stroke: 'cut', about: '서로 깎아 치는 공을 이어 간 뒤, 서브 후 공격을 8번 합니다.' },
  { name: '연습 시합', kind: 'bout', about: '탁구장 사람과 3판 2선승으로 겨룹니다.\n선수는 스스로 치고, 두 점마다 어디를 노릴지 고릅니다.' },
  { name: '리그전', kind: 'league', about: '한 달 동안 탁구장 사람 모두와 5판 3선승으로 겨룹니다.\n연습하는 날에 하루 두 경기까지 더 할 수 있습니다.' },
  { name: '대회', kind: 'open', about: '한 달에 한 번, 하루에 예선과 본선을 모두 치릅니다.' },
  { name: '달리기', kind: 'run', about: '체력만 늘립니다. 바로 끝납니다. 체력이 좋으면 덜 지칩니다.' },
  { name: '쉬기', kind: 'rest', about: '피로를 풉니다. 바로 끝납니다.\n지치면 타이밍이 빠듯하고 덜 늡니다.' },
];
const BAR = { x: 66, width: 100, height: 6 };
const HELP = '일주일에 세 번 연습하거나 시합합니다. 같은 것만 되풀이하면 덜 늡니다.';

export class Gym {
  constructor(scene) {
    const text = (x, y, size, color) => scene.label(x, y, size, color).setOrigin(0, 0.5).setAlign('left');
    this.bars = scene.add.graphics().setDepth(9.5);
    this.texts = {
      status: scene.label(240, 42, 8.5, '#c0cbdc'),
      skills: Object.values(SKILLS).map((name, n) => [
        text(22, 66 + n * 14, 8.5, '#ffffff').setText(name), text(172, 66 + n * 14, 8.5, '#ffe478')]),
      tired: [text(22, 184, 8.5, '#ffffff').setText('피로'), text(172, 184, 8.5, '#ffffff')],
      list: CHOICES.map((_, n) => text(262, 64 + n * 12.5, 9, '#ffffff')),
      partner: scene.label(356, 164, 9, '#ffe478'),
      about: scene.label(356, 189, 7, '#c0cbdc'),
      result: scene.label(240, 218, 8.5, '#ffffff'),
      keys: scene.label(240, 249, 9, '#ffe478'),
    };
    this.texts.about.setWordWrapWidth(640);
    this.screen = [
      scene.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.9).setDepth(9),
      scene.label(240, 22, 18, '#ffffff').setText('평소 연습'), this.bars, ...Object.values(this.texts).flat(2),
    ];
    this.pick = 0;
    this.mate = 0;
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
    if (this.career.away) this.pick = CHOICES.findIndex((c) => c.kind === 'open');
    this.dropAsked = false;
    this.open = true;
    this.screen.forEach((o) => o.setVisible(true));
    this.draw();
  }

  close() {
    this.open = false;
    this.screen.forEach((o) => o.setVisible(false));
  }

  /** Counts a practice: see Career.finish. */
  finish(kind, played) {
    const result = this.career.finish(kind, played);
    this.save();
    return result;
  }

  /** Reacts to the keys. Returns what to start, for Practice, 'bout', 'league' or 'open' for a match, 'menu' to leave, or null. */
  update(pressed, go) {
    const on = (...codes) => codes.some((c) => pressed.has(c));
    const step = Number(on('ArrowDown', 'KeyS')) - Number(on('ArrowUp', 'KeyW'));
    const turn = Number(on('ArrowRight', 'KeyD')) - Number(on('ArrowLeft', 'KeyA'));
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
    if (step || turn) {
      this.pick = (this.pick + step + CHOICES.length) % CHOICES.length;
      this.mate = (this.mate + turn + PARTNERS.length) % PARTNERS.length;
      this.dropAsked = false;
      this.draw();
    }
    if (!go) return null;
    const { stroke, kind } = CHOICES[this.pick];
    if (kind === 'open' && this.career.data.open.cup?.out) return null; // once a month
    if (this.career.away && kind !== 'open') {
      this.texts.result.setText('오늘은 대회 날입니다. 대회를 마쳐야 다른 것을 할 수 있습니다.');
      return null;
    }
    if (['bout', 'league', 'open'].includes(kind)) return kind;
    if (kind) {
      this.show(this.finish(kind));
      return null;
    }
    const partner = PARTNERS[this.mate];
    return { stroke, partner, ...this.career.abilities, seen: structuredClone(this.career.data.seen[partner.key] ?? {}) };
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
    texts.status.setText(`${rank.name} · 구력 ${career.years} · 연습 ${data.count}번 · ${data.week}주째, 이번 주 ${GROWTH.sessions}번 중 ${data.done.length + 1}번째${data.bouts.won + data.bouts.lost ? ` · 시합 ${data.bouts.won}승 ${data.bouts.lost}패` : ''}`);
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
    this.drawBar(184, data.tired, bar);
    const { cup, plan } = data.open;
    const extra = {
      league: `  ${data.league.mine.length} / ${RIVALS.length}경기`,
      open: cup ? `  ${cup.out ?? '하는 중'}` : `  ${plan.entrants}명`,
    };
    CHOICES.forEach(({ name, stroke, kind }, n) => {
      const best = stroke && data.records[stroke];
      texts.list[n].setText(`${n === this.pick ? '▶ ' : ''}${name}${best ? `  최고 ${best}번` : extra[kind] ?? ''}`).setColor(n === this.pick ? '#ffe478' : '#ffffff');
    });
    const { about, stroke, kind } = CHOICES[this.pick];
    const mate = PARTNERS[this.mate];
    texts.partner.setText(stroke ? `상대  ◀ ${mate.name} ▶` : '');
    texts.about.setText(stroke ? `${mate.about.replace('. ', '.\n')}\n${about}` : kind === 'open' ? `${about}\n${cup?.out ? '이번 달 대회는 끝났습니다.' : describe(plan)}` : about);
    texts.result.setText(result ? this.summary(result) : HELP);
    texts.keys.setText(this.dropAsked ? 'N을 한 번 더 누르면 지금까지 키운 실력을 버리고 처음부터 시작합니다'
      : `↑ ↓ 고르기${stroke ? ' · ← → 상대' : ''} · Space 시작 · N 처음부터 · Esc 메뉴`);
  }

  summary({ kind, tired, newWeek, played, record, bout }) {
    const line = kind === 'open' ? `대회를 마쳤습니다: ${this.career.data.history.open.at(-1).out}`
      : kind === 'bout' ? `${bout.rival}에게 ${bout.won ? '이겼습니다!' : '졌습니다.'} (${bout.games.join(' : ')})`
      : kind === 'rest' ? `푹 쉬었습니다. 피로 ${Math.round(tired[0])} → ${Math.round(tired[1])}`
      : kind === 'run' ? '달리기를 마쳤습니다.'
      : `이어 치기 최고 ${played.best}번${record ? ' (새 기록!)' : ''} · 서브 후 공격 ${played.sets}번 중 ${played.goods}번 성공, 그중 ${played.planned}번은 예상대로`;
    const { league } = this.career.data.history;
    const month = newWeek && league.at(-1)?.week === this.career.data.week;
    return line + (month ? `\n한 달 리그전이 끝났습니다: ${league.at(-1).of}명 중 ${league.at(-1).place}위 (${league.at(-1).won}승 ${league.at(-1).lost}패). 새 리그가 시작됩니다.`
      : newWeek ? '\n한 주가 지나 피로가 풀렸습니다.' : '');
  }
}
