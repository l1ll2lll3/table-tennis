// Amateur tournaments, all in one day. First groups of three or four, in which everybody meets everybody and all three
// games are always played, because the games won make the table. Then a knockout, best of five. Either the best of each
// group go through, or everybody does and the groups only make the draw; places left empty in it are byes for the best.
// Only the matches of player 0, the person, are really played. The rest are rolled point by point.

import { TUNING } from './match.js';
import { shuffle } from './random.js';

export const GROUP = { bestOf: 3, every: true };
export const KNOCKOUT = { bestOf: 5, every: false };
const PLAN = { size: 8, through: 2 }; // size: places in the knockout. through: from each group, or null for everybody

// Who meets whom in each turn, for groups of three and of four. The person is always the first of the group.
const TURNS = {
  3: [[[0, 1]], [[0, 2]], [[1, 2]]],
  4: [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]],
};

// For the tournament played by hand. style: what differs from the plain level (see LEVELS in cpu.js).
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

/** What a round with so many matches is called. */
export const roundName = (matches) => (matches === 1 ? '결승' : `${matches * 2}강`);
export const groupName = (n) => `${String.fromCharCode(65 + n)}조`;

/** The person with four of each level, the strong ones one fewer. */
function smallField(random) {
  const [easy, normal, hard] = Object.entries(FIELD)
    .map(([level, list]) => shuffle(list.map((p) => ({ ...p, level })), random));
  const players = [{ name: '나' }, ...easy, ...normal, ...hard];
  const id = (p) => players.indexOf(p);
  // Each group gets one entry per level; the person takes a strong one's place.
  const groups = [[0, ...shuffle([id(easy[3]), id(normal[3])], random)]];
  for (let n = 0; n < 3; n += 1) groups.push(shuffle([id(easy[n]), id(normal[n]), id(hard[n])], random));
  return { players, groups };
}

/** A tournament at its start. players: the person first. groups: lists of places in players, the person first in one. */
export function drawField({ players, groups, plan = { ...PLAN } }, random) {
  // lots: settles a tie that nothing else can.
  return { players, plan, groups: shuffle(groups, random), lots: players.map(() => random()), group: [], rounds: [], step: 0, out: null };
}

/** Adds up matches as { a, b, games, points }: one row for each of the ids, in the same order. */
export function tally(ids, matches) {
  return ids.map((id) => {
    const r = { id, won: 0, lost: 0, games: [0, 0], points: [0, 0] };
    for (const m of matches) {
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
}
const share = ([won, lost]) => (won + lost ? won / (won + lost) : 0);
const winnerOf = (m) => (m.b === null || m.games[0] > m.games[1] ? m.a : m.b);

export class Tournament {
  /**
   * data: a saved tournament, or null for a new small one. Everything lives in data, so it can be saved as JSON.
   * chance(a, b): how likely player a wins a point against b, for the matches that are rolled.
   */
  constructor(random = Math.random, data = null, chance = null) {
    this.random = random;
    this.data = data ?? drawField(smallField(random), random);
    this.data.plan ??= { ...PLAN };
    this.chance = chance ?? ((a, b) => 0.5 + POINT_EDGE * (STRENGTH[a.level] - STRENGTH[b.level]));
  }

  get myGroup() {
    return this.data.groups.findIndex((g) => g.includes(0));
  }

  /** Text for how it ended, or null while the person still has a match to play. */
  get out() {
    return this.data.out;
  }

  /** The person's next match: { stage, opponent, bestOf, every }, or null. */
  get next() {
    const { groups, players, rounds, step, out } = this.data;
    if (out) return null;
    if (!rounds.length) return { stage: `예선 ${groupName(this.myGroup)}`, opponent: players[groups[this.myGroup][step + 1]], ...GROUP };
    const { a, b } = rounds.at(-1).find((m) => m.a === 0 || m.b === 0);
    return { stage: roundName(rounds.at(-1).length), opponent: players[a === 0 ? b : a], ...KNOCKOUT };
  }

  /** Enters the person's result (games and points as [mine, theirs]) and plays the other matches of that turn. */
  report(games, points) {
    const { data } = this;
    if (data.out) return;
    if (!data.rounds.length) {
      this.playTurn({ games, points });
      if (data.step < data.groups[this.myGroup].length - 1) return;
      while (data.step < 3) this.playTurn();
      const place = this.standings(this.myGroup).findIndex((r) => r.id === 0) + 1;
      data.rounds.push(this.drawKnockout());
      if (data.plan.through && place > data.plan.through) this.finish(`예선 탈락 · 조 ${place}위`);
      else this.skipBye();
      return;
    }
    const round = data.rounds.at(-1);
    round.forEach((m, n) => {
      if (m.a === 0) round[n] = { ...m, games, points };
      else if (m.b === 0) round[n] = { ...m, games: [...games].reverse(), points: [...points].reverse() };
    });
    const name = roundName(round.length);
    if (games[0] < games[1]) this.finish(name === '결승' ? '준우승' : `${name} 탈락`);
    else if (round.length === 1) data.out = '우승!';
    else this.playRound();
  }

  /** One match in every group, two in those of four. */
  playTurn(mine = null) {
    const { data } = this;
    for (const g of data.groups) {
      for (const [p, q] of TURNS[g.length][data.step]) {
        const m = { a: g[p], b: g[q] };
        data.group.push(m.a === 0 ? { ...m, ...mine } : this.roll(m, GROUP));
      }
    }
    data.step += 1;
  }

  /** The first round of the knockout: better results from the groups meet worse ones, and one group stays apart. */
  drawKnockout() {
    const { groups, lots, plan } = this.data;
    const entries = groups.flatMap((_, group) => this.standings(group).slice(0, plan.through ?? undefined).map((r, place) => ({ ...r, group, place })));
    const perMatch = ({ won, lost, games }) => games[0] / (won + lost); // groups of four have played more
    entries.sort((p, q) => p.place - q.place || perMatch(q) - perMatch(p) || share(q.points) - share(p.points) || lots[q.id] - lots[p.id]);
    // The usual order of places: the first meets the last, and the best two can only meet in the final.
    let order = [0];
    while (order.length < plan.size) order = order.flatMap((s) => [s, order.length * 2 - 1 - s]);
    const slot = order.reduce((all, s, n) => { all[s] = n; return all; }, []); // where each rank stands in the draw
    const free = plan.size - entries.length; // that many of the best have no opponent in the first round
    const tier = (n) => `${entries[n].place} ${n < free}`;
    const tiers = Object.values(Object.groupBy(entries.keys(), tier));
    // Entries of one group should meet late. Within a tier they may change places, so swap for as long as it helps.
    const cost = () => {
      let sum = 0;
      for (const [n, p] of entries.entries()) {
        for (let k = n + 1; k < entries.length; k += 1) if (entries[k].group === p.group) sum += 4 ** (Math.clz32(slot[n] ^ slot[k]) - 32);
      }
      return sum;
    };
    let now = cost();
    for (let n = 0; n < 1500; n += 1) {
      const from = tiers[Math.floor(this.random() * tiers.length)];
      const [i, k] = [0, 1].map(() => from[Math.floor(this.random() * from.length)]);
      [entries[i], entries[k]] = [entries[k], entries[i]];
      const then = cost();
      if (then <= now) now = then;
      else [entries[i], entries[k]] = [entries[k], entries[i]];
    }
    const at = order.map((s) => entries[s]?.id ?? null);
    return at.flatMap((a, n) => (n % 2 ? [] : [{ a, b: at[n + 1] }]));
  }

  /** Without an opponent in the first round, the person waits for the second. */
  skipBye() {
    if (this.data.rounds.at(-1).some((m) => m.a === 0 && m.b === null)) this.playRound();
  }

  /** Rolls what is left of this round and draws up the next one. */
  playRound() {
    const { rounds } = this.data;
    const round = rounds.at(-1);
    round.forEach((m, n) => { if (!m.games && m.b !== null) round[n] = this.roll(m, KNOCKOUT); });
    if (round.length === 1) return false;
    const won = round.map(winnerOf);
    rounds.push(won.flatMap((a, n) => (n % 2 ? [] : [{ a, b: won[n + 1] }])));
    return true;
  }

  /** The person is out: the others play on to the end. */
  finish(text) {
    this.data.out = text;
    while (this.playRound());
  }

  /** The winner of the whole thing, or null while it is on. */
  get champion() {
    const last = this.data.rounds.at(-1);
    return last?.length === 1 && last[0].games ? this.data.players[winnerOf(last[0])] : null;
  }

  roll(m, format) {
    const { players } = this.data;
    return { ...m, ...rollMatch(this.chance(players[m.a], players[m.b]), format, this.random) };
  }

  /** One group's table, best first: games won, then matches won, then share of points won, then lots. */
  standings(n) {
    const { groups, group, lots } = this.data;
    return tally(groups[n], group).sort((p, q) => q.games[0] - p.games[0] || q.won - p.won
      || share(q.points) - share(p.points) || lots[q.id] - lots[p.id]);
  }
}

/** A match in which one side wins each point with the same chance. */
export function rollMatch(chance, { bestOf, every }, random) {
  const games = [0, 0];
  const points = [0, 0];
  while (every ? games[0] + games[1] < bestOf : Math.max(...games) <= bestOf / 2) {
    const s = [0, 0];
    while (Math.max(...s) < TUNING.winScore || Math.abs(s[0] - s[1]) < 2) s[random() < chance ? 0 : 1] += 1;
    games[s[0] > s[1] ? 0 : 1] += 1;
    points[0] += s[0];
    points[1] += s[1];
  }
  return { games, points };
}
