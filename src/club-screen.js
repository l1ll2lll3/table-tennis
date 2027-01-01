// The league of the own club and the monthly tournament of the trained player: tables, whom to play next, and results.
// The rules are in league.js, open.js and tournament.js.

import { RIVALS } from './bout.js';
import { GROWTH } from './career.js';
import { LEAGUE, ME } from './league.js';
import { openTournament } from './open.js';
import { groupName, roundName, tally } from './tournament.js';

const ROW = 14;
const COLUMNS = [34, 62, 112, 140, 176]; // of a table: place, name, won, lost, games
const on = (pressed, ...codes) => codes.some((c) => pressed.has(c));
const signed = (n) => (n > 0 ? `+${n}` : String(n));

/** How the groups and the knockout of a tournament are played, in words. */
export const describe = ({ entrants, size, through }) => `${entrants}명 · 본선 ${size}강 · ${through ? `조 ${through}위까지 본선` : '예선 탈락 없음'}`;

export class ClubScreen {
  constructor(scene, gym) {
    this.gym = gym;
    const left = (x, y, size, color) => scene.label(x, y, size, color).setOrigin(0, 0.5).setAlign('left');
    this.texts = {
      title: scene.label(240, 22, 18, '#ffffff'),
      about: scene.label(240, 42, 8, '#c0cbdc'),
      heads: COLUMNS.map((x) => scene.label(x, 62, 7.5, '#c0cbdc')),
      rows: Array.from({ length: RIVALS.length + 1 }, (_, n) => COLUMNS.map((x) => scene.label(x, 78 + n * ROW, 8.5, '#ffffff'))),
      side: left(220, 62, 7.5, '#c0cbdc'),
      list: RIVALS.map((_, n) => left(220, 78 + n * ROW, 8.5, '#ffffff')),
      marks: RIVALS.map((_, n) => left(330, 78 + n * ROW, 8.5, '#ffffff')),
      result: scene.label(240, 212, 9, '#ffffff'),
      keys: scene.label(240, 246, 9, '#ffe478'),
    };
    this.screen = [scene.add.rectangle(240, 135, 480, 270, 0x1a1c2c, 0.9).setDepth(9), ...Object.values(this.texts).flat(2)];
    this.working = false;
    this.close();
  }

  close() {
    this.where = null; // 'league' or 'open' while it is on screen
    this.screen.forEach((o) => o.setVisible(false));
  }

  /** where: 'league' or 'open'. result: what the last match brought, from finishMatch(). */
  show(where, result = null) {
    this.where = where;
    this.result = result;
    if (!result) this.cup = null;
    this.screen.forEach((o) => o.setVisible(true));
    this.draw();
  }

  /** The tournament on screen, or null before it starts. Kept here because a new month may already have begun. */
  get tournament() {
    const { open } = this.gym.career.data;
    if (!this.cup && open.cup) this.cup = openTournament(open.cup);
    return this.cup ?? null;
  }

  // ---- keys ----

  /** Reacts to the keys. Returns the match to play as { rival, format, stage }, 'back', or null. */
  update(pressed, go) {
    if (on(pressed, 'Escape')) return 'back';
    return this.where === 'league' ? this.updateLeague(pressed, go) : this.updateOpen(go);
  }

  updateLeague(pressed, go) {
    const { league } = this.gym.career;
    const { left } = league;
    const step = Number(on(pressed, 'ArrowDown', 'KeyS')) - Number(on(pressed, 'ArrowUp', 'KeyW'));
    if (step && left.length) {
      this.rival = left[(left.indexOf(this.chosen(left)) + step + left.length) % left.length].name;
      this.draw();
    }
    if (!go) return null;
    if (!league.canPlay) return 'back';
    return { rival: this.chosen(left), format: LEAGUE.format, stage: '탁구장 리그전' };
  }

  chosen(left) {
    return left.find((r) => r.name === this.rival) ?? left[0];
  }

  updateOpen(go) {
    if (!go) return null;
    const { career } = this.gym;
    if (!this.tournament) {
      career.enterOpen();
      this.gym.save();
      this.draw();
      return null;
    }
    const { next, data } = this.tournament;
    if (!next) return 'back';
    // The others get tired over the day as well.
    const played = tally([data.players.indexOf(next.opponent)], [...data.group, ...data.rounds.flat().filter((m) => m.games)])[0];
    const tired = played.games[0] + played.games[1];
    const energy = 100 - 0.4 * Math.min(100, tired * GROWTH.game * (1.15 - 0.6 * (next.opponent.skills.stamina / 100)));
    return { rival: { ...next.opponent, energy }, format: { bestOf: next.bestOf, every: next.every }, stage: next.stage };
  }

  // ---- results ----

  /** Counts a match that was played to the end, and shows where that leaves everybody. */
  finishMatch(where, bout) {
    const { career } = this.gym;
    const { tournament } = this;
    const result = career.finishMatch(where, bout);
    if (where === 'open') {
      tournament.report([...bout.games], bout.points);
      if (tournament.out) result.day = career.finish('open');
    }
    this.gym.save();
    return result;
  }

  /** Works out the league matches of the others in the background, one after the other. */
  work() {
    const { career } = this.gym;
    const [m] = career.league.missing;
    if (this.working || !m) return;
    this.working = true;
    const worker = (this.worker ??= new Worker(new URL('./hall-worker.js', import.meta.url), { type: 'module' }));
    worker.onmessage = ({ data }) => {
      this.working = false;
      if (career === this.gym.career && !m.games) {
        career.enterOthers(m, data);
        this.gym.save();
        if (this.where === 'league') this.draw();
        if (this.gym.open) this.gym.draw();
      }
      this.work();
    };
    const [a, b] = [m.a, m.b].map((name) => RIVALS.find((r) => r.name === name));
    worker.postMessage({ a, b, format: LEAGUE.format, seed: m.seed });
  }

  // ---- drawing ----

  draw() {
    const { texts } = this;
    [...texts.heads, ...texts.rows.flat(), ...texts.list, ...texts.marks, texts.side].forEach((t) => t.setText('').setColor('#ffffff'));
    [...texts.heads, texts.side].forEach((t) => t.setColor('#c0cbdc'));
    if (this.where === 'league') this.drawLeague();
    else this.drawOpen();
  }

  drawTable(rows, name, lead) {
    ['', '이름', '승', '패', lead].forEach((text, n) => this.texts.heads[n].setText(text));
    rows.forEach((r, n) => {
      const mine = r.id === ME || r.id === 0;
      const games = r.games[0] - r.games[1];
      const cells = [n + 1, name(r.id), r.won, r.lost, lead === '게임' ? `${r.games.join('-')}` : signed(games)];
      cells.forEach((text, k) => this.texts.rows[n][k].setText(String(text)).setColor(mine ? '#ffe478' : '#ffffff'));
    });
  }

  /** What the last match brought. */
  matchLine() {
    if (!this.result) return '';
    const { bout: { won, rival, games }, tired } = this.result;
    return `${rival}에게 ${won ? '이겼습니다!' : '졌습니다.'} (${games.join(' : ')})  피로 ${Math.round(tired[0])} → ${Math.round(tired[1])}`;
  }

  drawLeague() {
    const { texts } = this;
    const { career } = this.gym;
    const { league } = career;
    const { data, left } = league;
    const past = career.data.history.league;
    texts.title.setText('탁구장 리그전');
    texts.about.setText(`한 달 동안 모두와 한 번씩 · 5판 3선승 · ${Math.min(LEAGUE.weeks, career.data.week - data.start + 1)} / ${LEAGUE.weeks}주째${
      past.length ? ` · 지난 리그 ${past.at(-1).place}위 · 최고 ${Math.min(...past.map((p) => p.place))}위` : ''}`);
    this.drawTable(league.table, (id) => id, '게임 차');
    texts.side.setText(`내 경기 ${data.mine.length} / ${RIVALS.length}`);
    const pick = league.canPlay ? this.chosen(left).name : null;
    RIVALS.forEach(({ name }, n) => {
      const m = data.mine.find((x) => x.b === name);
      const color = name === pick ? '#ffe478' : m ? '#8b9bb4' : '#ffffff';
      texts.list[n].setText(`${name === pick ? '▶ ' : ''}${name}`).setColor(color);
      texts.marks[n].setText(m ? `${m.games.join(' : ')} ${m.games[0] > m.games[1] ? '승' : '패'}` : '아직').setColor(color);
    });
    const { tired, skills } = career.data;
    const today = data.over ? '한 달이 끝났습니다. 다른 사람들의 마지막 경기를 기다리는 중입니다.'
      : !left.length ? '이번 달 경기를 모두 했습니다. 한 달이 끝나면 순위가 정해집니다.'
      : !league.canPlay ? `오늘은 ${LEAGUE.perDay}경기를 다 했습니다. 연습하거나 쉬면 다음 날이 됩니다.`
      : tired > 60 ? '지금 많이 지쳤습니다. 오늘은 안 하고 쉬어도 됩니다.'
      : !past.length && !data.mine.length && skills.fore < 20 ? '아직 초보라 이기기 어렵습니다. 몇 주 연습한 뒤에 해도 됩니다.'
      : `오늘 ${LEAGUE.perDay - data.today}경기 더 할 수 있습니다. 안 해도 됩니다. 월말까지 못 한 경기는 승도 패도 아닙니다.`;
    texts.result.setText([this.matchLine(), today].filter(Boolean).join('\n'));
    texts.keys.setText(league.canPlay ? '↑ ↓ 상대 · Space 경기하기 · Esc 연습으로' : 'Space 또는 Esc 연습으로');
  }

  drawOpen() {
    const { texts, tournament } = this;
    const { plan } = this.gym.career.data.open;
    texts.title.setText('이달의 대회');
    if (!tournament) {
      texts.about.setText(describe(plan));
      texts.side.setX(110).setText('');
      texts.result.setY(130).setText([
        '하루에 모두 치르는 대회입니다. 이번 달에 한 번 나갈 수 있고, 하루를 씁니다.', '',
        `예선: 3~4명이 한 조. 모두와 3판씩 다 하고, 이긴 판 수로 순위를 정합니다.`,
        plan.through ? `조 ${plan.through}위까지 본선에 갑니다.` : '예선에서 떨어지는 사람은 없습니다. 예선 성적으로 본선 대진표를 만듭니다.',
        `본선: ${plan.size}강부터 5판 3선승, 지면 끝입니다.${plan.through ? '' : ' 빈자리는 예선 성적이 좋은 사람의 부전승이 됩니다.'}`, '',
        '경기를 할수록 지칩니다. 푹 쉬고 나가면 좋습니다.',
      ].join('\n'));
      texts.keys.setText('Space 참가하기 · Esc 연습으로');
      return;
    }
    texts.side.setX(220);
    texts.result.setY(212);
    const { data, next, out, myGroup, champion } = tournament;
    const name = (id) => (id === null ? '-' : id === 0 ? ME : data.players[id].name);
    texts.about.setText(describe({ entrants: data.players.length, ...data.plan }));
    this.drawTable(tournament.standings(myGroup), name, '게임');
    texts.heads[1].setText(`예선 ${groupName(myGroup)}`);
    texts.side.setText(data.rounds.length ? '본선' : `다음 경기`);
    // My way through the knockout, then how it ended for the others.
    const lines = [];
    data.rounds.forEach((round) => {
      const m = round.find((x) => x.a === 0 || x.b === 0);
      if (!m) return;
      const mine = m.a === 0;
      const games = m.games && (mine ? m.games : [...m.games].reverse());
      lines.push([`${roundName(round.length)}  ${name(mine ? m.b : m.a)}`, m.b === null ? '부전승' : games ? `${games.join(' : ')} ${games[0] > games[1] ? '승' : '패'}` : '다음 경기']);
    });
    if (!data.rounds.length) lines.push([next.opponent.name, `${data.step + 1}번째 예선 경기`]);
    else if (out?.startsWith('예선')) lines.push(['본선에 오르지 못했습니다', '']);
    lines.forEach(([a, b], n) => {
      const now = !out && n === lines.length - 1;
      texts.list[n].setText(a).setColor(now ? '#ffe478' : '#ffffff');
      texts.marks[n].setText(b).setColor(now ? '#ffe478' : '#ffffff');
    });
    texts.result.setText([this.matchLine(), out ? `결과: ${out}${out === '우승!' ? ' 축하합니다!' : ` · 우승 ${champion.name}`}` : ''].filter(Boolean).join('\n'));
    texts.keys.setText(next ? 'Space 경기하기 · Esc 연습으로 (대회는 그대로 있습니다)' : 'Space 연습으로');
  }
}
