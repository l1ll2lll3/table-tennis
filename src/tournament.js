// An amateur-style tournament: groups of three (best of 3 games), then a knockout of eight (best of 5).
// Only the matches of player 0, the person, are really played. The rest are rolled point by point.

import { TUNING } from './match.js';

export const GROUP_BEST_OF = 3;
export const KNOCKOUT_BEST_OF = 5;
export const ROUND_NAMES = ['8강', '4강', '결승'];

// style: what differs from the plain level (see LEVELS in cpu.js).
const FIELD = {
  easy: [
    { name: '박로브', rubber: 'tension', style: { lob: 0.55 } },
    { name: '서초보', rubber: 'tension', style: {} },
    { name: '오커트', rubber: 'anti', style: { cut: 0.4 } },
    { name: '윤살살', rubber: 'tension', style: { spin: 0.1 } },
  ],
  normal: [
    { name: '이커트', rubber: 'tacky', style: { cut: 0.45 } },
    { name: '정횡회', rubber: 'tacky', style: { bend: 0.35 } },
    { name: '최강타', rubber: 'tension', style: { smash: 0.8 } },
    { name: '안티훈', rubber: 'anti', style: {} },
  ],
  hard: [
    { name: '강드라', rubber: 'tacky', style: { cut: 0.1, lob: 0.03 } },
    { name: '한구석', rubber: 'tension', style: { corner: 1 } },
    { name: '천스핀', rubber: 'tacky', style: { spin: 1, bend: 0.25 } },
  ],
};
const STRENGTH = { easy: 0, normal: 1, hard: 2 };
const POINT_EDGE = 0.1; // for rolled matches: how much one level more adds to the chance of a point

export class Tournament {
  /** data: a saved tournament, or null for a new draw. Everything lives in data, so it can be saved as JSON. */
  constructor(random = Math.random, data = null) {
    this.random = random;
    this.data = data ?? this.draw();
  }

  draw() {
    const [easy, normal, hard] = Object.entries(FIELD)
      .map(([level, list]) => this.shuffle(list.map((p) => ({ ...p, level }))));
    const players = [{ name: '나' }, ...easy, ...normal, ...hard];
    const id = (p) => players.indexOf(p);
    // Each group gets one entry per level; the person takes a strong one's place.
    const groups = [[0, ...this.shuffle([id(easy[3]), id(normal[3])])]];
    for (let n = 0; n < 3; n += 1) groups.push(this.shuffle([id(easy[n]), id(normal[n]), id(hard[n])]));
    // lots: settles a tie that nothing else can.
    return { players, groups: this.shuffle(groups), lots: players.map(() => this.random()), group: [], rounds: [], step: 0, out: null };
  }

  shuffle(list) {
    const a = [...list];
    for (let n = a.length - 1; n > 0; n -= 1) {
      const k = Math.floor(this.random() * (n + 1));
      [a[n], a[k]] = [a[k], a[n]];
    }
    return a;
  }

  get myGroup() {
    return this.data.groups.findIndex((g) => g.includes(0));
  }

  /** Text for how it ended, or null while the person still has a match to play. */
  get out() {
    return this.data.out;
  }

  /** The person's next match: { stage, opponent, bestOf }, or null. */
  get next() {
    const { groups, players, rounds, step, out } = this.data;
    if (out) return null;
    if (step < 2) {
      return { stage: `예선 ${'ABCD'[this.myGroup]}조`, opponent: players[groups[this.myGroup][step + 1]], bestOf: GROUP_BEST_OF };
    }
    const { a, b } = rounds.at(-1).find((m) => m.a === 0 || m.b === 0);
    return { stage: ROUND_NAMES[rounds.length - 1], opponent: players[a === 0 ? b : a], bestOf: KNOCKOUT_BEST_OF };
  }

  /** Enters the person's result (games and points as [mine, theirs]) and plays the other matches of that turn. */
  report(games, points) {
    const { data } = this;
    if (data.out) return;
    if (data.step < 2) {
      data.groups.forEach((g, n) => {
        const m = { a: g[0], b: g[data.step + 1] };
        data.group.push(n === this.myGroup ? { ...m, games, points } : this.roll(m, GROUP_BEST_OF));
      });
      data.step += 1;
      if (data.step < 2) return;
      for (const g of data.groups) data.group.push(this.roll({ a: g[1], b: g[2] }, GROUP_BEST_OF));
      // Group winners meet runners-up, and two from one group can only meet again in the final.
      const [A, B, C, D] = data.groups.map((_, n) => this.standings(n).map((r) => r.id));
      data.rounds.push([[A[0], B[1]], [C[0], D[1]], [B[0], A[1]], [D[0], C[1]]].map(([a, b]) => ({ a, b })));
      const place = this.standings(this.myGroup).findIndex((r) => r.id === 0) + 1;
      if (place > 2) this.finish(`예선 탈락 · 조 ${place}위`);
      return;
    }
    const round = data.rounds.at(-1);
    round.forEach((m, n) => {
      if (m.a === 0) round[n] = { ...m, games, points };
      else if (m.b === 0) round[n] = { ...m, games: [...games].reverse(), points: [...points].reverse() };
    });
    if (games[0] < games[1]) {
      const name = ROUND_NAMES[data.rounds.length - 1];
      this.finish(name === '결승' ? '준우승' : `${name} 탈락`);
    } else if (data.rounds.length === ROUND_NAMES.length) data.out = '우승!';
    else this.playRound();
  }

  /** Rolls what is left of this round and draws up the next one. */
  playRound() {
    const { rounds } = this.data;
    const round = rounds.at(-1);
    round.forEach((m, n) => { if (!m.games) round[n] = this.roll(m, KNOCKOUT_BEST_OF); });
    if (rounds.length === ROUND_NAMES.length) return false;
    const won = round.map((m) => (m.games[0] > m.games[1] ? m.a : m.b));
    rounds.push(won.flatMap((a, n) => (n % 2 ? [] : [{ a, b: won[n + 1] }])));
    return true;
  }

  /** The person is out: the others play on to the end. */
  finish(text) {
    this.data.out = text;
    while (this.playRound());
  }

  roll(m, bestOf) {
    const level = (n) => STRENGTH[this.data.players[n].level];
    const chance = 0.5 + POINT_EDGE * (level(m.a) - level(m.b));
    const games = [0, 0];
    const points = [0, 0];
    while (Math.max(...games) <= bestOf / 2) {
      const s = [0, 0];
      while (Math.max(...s) < TUNING.winScore || Math.abs(s[0] - s[1]) < 2) s[this.random() < chance ? 0 : 1] += 1;
      games[s[0] > s[1] ? 0 : 1] += 1;
      points[0] += s[0];
      points[1] += s[1];
    }
    return { ...m, games, points };
  }

  /** One group's table, best first: wins, then share of games won, then share of points won, then lots. */
  standings(n) {
    const { groups, group, lots } = this.data;
    const rows = groups[n].map((id) => {
      const r = { id, won: 0, lost: 0, games: [0, 0], points: [0, 0] };
      for (const m of group) {
        if (m.a !== id && m.b !== id) continue;
        const [me, them] = m.a === id ? [0, 1] : [1, 0];
        r[m.games[me] > m.games[them] ? 'won' : 'lost'] += 1;
        for (const k of ['games', 'points']) {
          r[k][0] += m[k][me];
          r[k][1] += m[k][them];
        }
      }
      return r;
    });
    const share = ([won, lost]) => (won + lost ? won / (won + lost) : 0);
    return rows.sort((p, q) => q.won - p.won || p.lost - q.lost || share(q.games) - share(p.games)
      || share(q.points) - share(p.points) || lots[q.id] - lots[p.id]);
  }
}
