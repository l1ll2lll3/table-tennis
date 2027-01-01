// The league of the own club: for a month everybody plays everybody once, best of five. On one day someone plays one or
// two of these matches, or none. No Phaser and no storage in here; Career keeps the data.

import { RIVALS } from './bout.js';
import { shuffle } from './random.js';
import { tally } from './tournament.js';

export const LEAGUE = { weeks: 4, perDay: 2, format: { bestOf: 5, every: false } };
export const ME = '나';

/** A new month. others: the matches without me, spread over its days. Their results are entered once they are known. */
export function drawLeague(week, sessions, random) {
  const pairs = RIVALS.flatMap(({ name }, n) => RIVALS.slice(n + 1).map((r) => (random() < 0.5 ? [name, r.name] : [r.name, name])));
  const days = LEAGUE.weeks * sessions;
  const others = shuffle(pairs, random).map(([a, b], n, all) => ({ a, b, day: Math.floor((n * days) / all.length), seed: Math.floor(random() * 2 ** 31) }));
  return { start: week, today: 0, over: false, mine: [], others };
}

export class League {
  /** data: from drawLeague. day: how many days of the month have gone by. */
  constructor(data, day) {
    this.data = data;
    this.day = day;
  }

  /** Whom I have not played yet, from the weakest to the strongest. */
  get left() {
    return RIVALS.filter((r) => !this.data.mine.some((m) => m.b === r.name));
  }

  get canPlay() {
    return !this.data.over && this.data.today < LEAGUE.perDay && this.left.length > 0;
  }

  /** Matches of the others whose result is still to be worked out, the next ones first. */
  get missing() {
    return this.data.others.filter((m) => !m.games);
  }

  /** What has been played so far. */
  get played() {
    return [...this.data.mine, ...this.data.others.filter((m) => m.games && (this.data.over || m.day < this.day))];
  }

  /** Best first: matches won, then fewer lost, then the difference in games, then in points. */
  get table() {
    const lead = ([won, lost]) => won - lost;
    return tally([ME, ...RIVALS.map((r) => r.name)], this.played)
      .sort((p, q) => q.won - p.won || p.lost - q.lost || lead(q.games) - lead(p.games) || lead(q.points) - lead(p.points));
  }
}
