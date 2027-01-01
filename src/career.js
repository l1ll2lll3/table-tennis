// Practice between tournaments: a beginner trains three times a week, gets tired, and slowly gets better.
// No Phaser and no storage in here; gym.js draws and saves it, practice.js is the practice itself.

import { RIVALS } from './bout.js';
import { LEAGUE, League, ME, drawLeague } from './league.js';
import { announce, enter } from './open.js';
import { SKILLS } from './skills.js';

export { SKILLS };

export const GROWTH = {
  sessions: 3, // a week
  gain: 2.8, // at most, for a beginner
  slower: 2.4, // how much harder it gets with skill: a year of practice makes a decent club player, not a master
  // For each attack after the serve that works. A chiquita comes up seldom, so one teaches more.
  attack: { drive: 0.07, smash: 0.16, flick: 0.6 },
  bout: { fore: 0.2, back: 0.2, cut: 0.15, smash: 0.08, flick: 0.05, serve: 0.2, feet: 0.2, stamina: 0.35 }, // for a match
  again: [1, 0.65, 0.4], // everything learned from the same practice for the second and third time in one week
  tires: { play: 27, run: 24, bout: 30, rest: -36, open: 0 }, // for a beginner; stamina makes it less
  game: 5, // the same for each game in the league or a tournament, which come on top of the practice of that day
  recover: [38, 24], // tiredness gone by the next week, and how much more with full stamina
  fresh: 45, // up to here tiredness costs nothing
  rally: { hits: 26, best: 20 }, // what counts as a full first part
};

const START = { fore: 10, back: 8, cut: 8, smash: 5, flick: 2, serve: 8, feet: 10, stamina: 12 };
const RANKS = [[75, '고수'], [55, '상급'], [35, '중급'], [20, '초급'], [0, '입문']];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Weeks since the start, as people in a club count them. */
export function timeOf(weeks) {
  const months = Math.floor((weeks - 1) / 4.35);
  const [y, m] = [Math.floor(months / 12), months % 12];
  return [y ? `${y}년` : '', m ? `${m}개월` : ''].filter(Boolean).join(' ') || '1개월 미만';
}

/** 0 while fresh, 1 when worn out. */
export const wear = (tired) => clamp((tired - GROWTH.fresh) / (100 - GROWTH.fresh), 0, 1);

export class Career {
  constructor(random = Math.random, data = null) {
    this.random = random;
    this.data = data ?? { version: 2, week: 1, done: [], tired: 0, count: 0, skills: { ...START }, records: {}, seen: {} };
    if (this.data.version === 1) this.upgrade();
    this.data.bouts ??= { won: 0, lost: 0, beaten: [] }; // saves from before there were any
    this.data.history ??= { league: [], open: [] }; // how past leagues and tournaments ended
    const { skills, done, records, seen, bouts } = this.data;
    for (const k of Object.keys(skills ?? {})) if (!(k in SKILLS)) delete skills[k]; // older versions could save a stray one
    if (!Array.isArray(done) || !Array.isArray(bouts.beaten) || !records || !seen || Object.keys(SKILLS).some((k) => !Number.isFinite(skills[k]))) throw new Error('unusable save');
    if (!this.data.league) this.newMonth();
  }

  /** Saves from when the drive was one skill. */
  upgrade() {
    const { drive, ...others } = this.data.skills;
    Object.assign(this.data, { version: 2, done: [], records: {}, seen: {}, skills: { fore: drive, back: drive * 0.8, ...others } });
  }

  /** The average of all skills, and what to call it. */
  get rank() {
    const all = Object.keys(SKILLS).map((k) => this.data.skills[k]);
    const average = all.reduce((a, b) => a + b, 0) / all.length;
    return { average, name: RANKS.find(([least]) => average >= least)[1] };
  }

  /** A new league, and a tournament to enter some day this month. open: { plan, cup }, cup: see Tournament, once entered. */
  newMonth() {
    this.data.league = drawLeague(this.data.week, GROWTH.sessions, this.random);
    this.data.open = { plan: announce(this.random), cup: null };
  }

  get league() {
    const { league, week, done } = this.data;
    return new League(league, (week - league.start) * GROWTH.sessions + done.length);
  }

  /** The tournament is on: that day has to be finished first. */
  get away() {
    const { cup } = this.data.open;
    return Boolean(cup) && !cup.out;
  }

  /** Enters this month's tournament. */
  enterOpen() {
    this.data.open.cup = enter(this.entrant, this.data.open.plan, this.random);
  }

  /** The result of a league match between two others: m is one of League.missing. */
  enterOthers(m, { games, points }) {
    Object.assign(m, { games: [...games], points: [...points] });
    delete m.seed;
    this.closeMonth();
  }

  /** Once the month is over and all results are in, the league goes into the records and a new one starts. */
  closeMonth() {
    const { league } = this;
    if (!league.data.over || league.missing.length) return;
    const { table } = league;
    const place = table.findIndex((r) => r.id === ME);
    this.data.history.league.push({ week: this.data.week, place: place + 1, of: table.length, won: table[place].won, lost: table[place].lost, first: table[0].id });
    this.newMonth();
  }

  /** Time spent with the sport, as people in a club count it. */
  get years() {
    return timeOf(this.data.week);
  }

  /** The player as an entrant of a match: see Bout. Tiredness from practice is carried into it. */
  get entrant() {
    const { week, count, skills, tired } = this.data;
    return { name: '나', weeks: week, count, rubber: 'tension', skills: { ...skills }, energy: 100 - 0.4 * tired };
  }

  /** What the training gives the person at the keys: see Practice. */
  get abilities() {
    const { skills, tired } = this.data;
    const worn = wear(tired);
    return {
      ease: Object.fromEntries(Object.entries(skills).map(([k, v]) => [k, 0.9 + 0.6 * (v / 100) - 0.2 * worn])),
      speed: 0.4 + 0.5 * (skills.feet / 100) - 0.08 * worn,
    };
  }

  learn(skill, part, effect) {
    const now = this.data.skills[skill];
    this.data.skills[skill] = Math.min(100, now + GROWTH.gain * part * effect * (1 - now / 105) ** GROWTH.slower);
  }

  tire(cost, stamina) {
    this.data.tired = clamp(this.data.tired + (cost > 0 ? cost * (1.15 - 0.6 * (stamina / 100)) : cost), 0, 100);
  }

  /** A match in the league or the tournament. It does not use up the day. where: 'league' or 'open'. */
  finishMatch(where, bout) {
    const { data } = this;
    const before = { ...data.skills };
    const tiredBefore = data.tired;
    const nth = where === 'league' ? data.league.today : data.open.cup.step + data.open.cup.rounds.length;
    const effect = (1 - 0.6 * wear(data.tired)) * GROWTH.again[Math.min(nth, GROWTH.again.length - 1)];
    const result = { kind: where, before, record: false, ...this.learnFromBout(bout, effect) };
    this.tire(GROWTH.game * bout.history.length, before.stamina);
    if (where === 'league') {
      data.league.today += 1;
      data.league.mine.push({ a: ME, b: bout.rival.name, games: [...bout.games], points: bout.points });
    }
    result.tired = [tiredBefore, data.tired];
    return result;
  }

  /** kind: 'play', 'run', 'bout', 'open' (the day of the tournament) or 'rest'. played: the finished Practice or Bout. Returns what changed. */
  finish(kind, played = null) {
    const { data } = this;
    const before = { ...data.skills };
    const tiredBefore = data.tired;
    const effect = (1 - 0.6 * wear(data.tired)) * (0.9 + 0.2 * this.random());
    const result = { kind, before, record: false };
    if (kind === 'run') this.learn('stamina', 1, effect);
    if (kind === 'play') Object.assign(result, this.learnFrom(played, effect));
    if (kind === 'bout') Object.assign(result, this.learnFromBout(played, effect));
    if (kind === 'open') data.history.open.push({ week: data.week, entrants: data.open.cup.players.length, out: data.open.cup.out });
    else if (kind !== 'rest') data.count += 1;
    this.tire(GROWTH.tires[kind], before.stamina);
    data.done.push(kind === 'play' ? played.strokeKey : kind);
    data.league.today = 0;
    result.newWeek = data.done.length >= GROWTH.sessions;
    result.tired = [tiredBefore, data.tired];
    if (result.newWeek) {
      const [least, more] = GROWTH.recover;
      data.week += 1;
      data.done = [];
      data.tired = Math.max(0, data.tired - least - more * (data.skills.stamina / 100));
      if (data.week >= data.league.start + LEAGUE.weeks) {
        data.league.over = true;
        this.closeMonth();
      }
    }
    return result;
  }

  /** A match teaches a little of everything, more so when it was close or lost. */
  learnFromBout({ winner, games, rival, notes }, effect) {
    const { bouts } = this.data;
    const won = winner === 0;
    bouts[won ? 'won' : 'lost'] += 1;
    if (won && RIVALS.some((r) => r.name === rival.name) && !bouts.beaten.includes(rival.name)) bouts.beaten.push(rival.name);
    const share = games[1] === 0 ? 0.6 : 1; // an easy win
    for (const [skill, part] of Object.entries(GROWTH.bout)) this.learn(skill, part * share, effect);
    return { bout: { won, games: [...games], rival: rival.name, notes } };
  }

  learnFrom({ strokeKey, partner, hits, best, results, seen }, base) {
    const { data } = this;
    const { rally, again } = GROWTH;
    const times = data.done.filter((k) => k === strokeKey).length;
    const effect = base * partner.gain * again[Math.min(times, again.length - 1)];
    const kept = 0.6 * Math.min(1, hits / rally.hits) + 0.4 * Math.min(1, best / rally.best);
    this.learn(strokeKey, 0.3 + 0.9 * kept, effect);
    this.learn('stamina', 0.45 * Math.min(1, hits / rally.hits), effect);
    const good = results.filter((r) => r.good);
    if (results.length) {
      const share = good.length / results.length;
      this.learn('serve', 0.35 + 0.45 * share, effect);
      this.learn('feet', 0.3 + 0.6 * share, effect);
      for (const { shot, hand } of good) {
        // shot is null when the partner made a mistake before I attacked: a point, but nothing learned.
        if (shot in GROWTH.attack) this.learn(shot === 'drive' ? (hand > 0 ? 'fore' : 'back') : shot, GROWTH.attack[shot], effect);
      }
    }
    const old = data.records[strokeKey] ?? 0;
    data.records[strokeKey] = Math.max(old, best);
    data.seen[partner.key] = seen;
    return { played: { hits, best, goods: good.length, sets: results.length, planned: good.filter((r) => r.planned).length }, record: best > old && old > 0, strokeKey };
  }
}
