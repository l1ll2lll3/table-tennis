// Made-up people who play the game by its own rules, so that weeks and leagues can be run without a person.
// Everything random comes from one seed: the same seed always gives the same result.

import { Bout, RIVALS } from '../src/bout.js';
import { Career } from '../src/career.js';
import { LEAGUE } from '../src/league.js';
import { openTournament } from '../src/open.js';
import { PARTNERS, Practice, SERVES } from '../src/practice.js';
import { seeded } from '../src/random.js';

export const FRAME = 1 / 60;

const bell = (random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

// How well someone lets go of the key at the right moment. scatter: in seconds, assumed, not measured on real people.
export const HANDS = { rough: { name: '서툰 손', scatter: 0.07 }, steady: { name: '익숙한 손', scatter: 0.04 } };

/** Plays one practice with the same keys a person has, and returns it finished. */
export function practise(career, stroke, partner, hand, random) {
  const seen = structuredClone(career.data.seen[partner.key] ?? {});
  const m = new Practice({ stroke, partner, ...career.abilities, seen }, random);
  let ball = null; // the stroke of the partner now on its way: { error, since }
  let moved = false;
  for (let t = 0; m.phase !== 'over'; t += FRAME) {
    if (t > 900) throw new Error('연습이 끝나지 않습니다');
    const pressed = new Set();
    const held = new Set();
    if (m.stage === 'serve' && m.phase === 'serve' && m.serveKey === null) {
      const keys = Object.keys(SERVES);
      const key = keys[Math.floor(random() * keys.length)];
      pressed.add({ drive: 'ArrowUp', cut: 'ArrowDown', left: 'ArrowLeft', side: 'ArrowRight' }[key]);
      moved = false;
    } else if (m.stage === 'serve' && m.phase === 'rally' && !moved && m.serveKey) {
      const [left, right] = m.seen[m.serveKey] ?? [0, 0];
      if (left !== right) pressed.add(right > left ? 'ArrowRight' : 'ArrowLeft'); // goes where it came before
      moved = true;
    }
    if (m.canReturn === 0 || (m.phase === 'rally' && m.lastHitter === 1)) {
      ball ??= { error: bell(random) * hand.scatter, since: m.clock };
      const { meet, pressedAt } = m.players[0];
      const seenIt = m.clock - ball.since > 0.25 * m.tempo;
      if (m.stage === 'serve' && seenIt && m.comes && m.expect !== m.comes) pressed.add(m.comes > 0 ? 'ArrowRight' : 'ArrowLeft');
      const at = (m.canFlick(0) ? meet?.flick?.at : meet?.at) ?? Infinity;
      if (pressedAt === null && m.clock < at + ball.error * m.tempo) held.add('Space');
    } else ball = null;
    m.update(FRAME * m.tempo, m.read(pressed, held));
  }
  return m;
}

/** Plays a match to the end. aim(bout): where to aim next. watch(bout, events): called every frame, for checks. */
export function playBout(me, rival, random, { format, aim, watch = null } = {}) {
  const bout = new Bout(me, rival, format, random);
  return bout.playOut(aim, watch && ((events) => watch(bout, events)));
}

// Ways to spend a year. Each returns what to do next: a stroke, 'run', 'rest' or 'bout'.
const STROKES = ['fore', 'back', 'cut'];
export const PLANS = {
  all: { name: '골고루, 지치면 쉼', next: (c, n) => (c.data.tired > 55 ? 'rest' : n % 7 === 6 ? 'bout' : n % 7 === 3 ? 'run' : STROKES[n % 3]) },
  events: { name: '골고루 + 리그전과 대회', events: true, next: (c, n) => (c.data.tired > 55 ? 'rest' : n % 7 === 3 ? 'run' : STROKES[n % 3]) },
  never: { name: '골고루, 쉬지 않음', next: (c, n) => (n % 7 === 6 ? 'bout' : n % 7 === 3 ? 'run' : STROKES[n % 3]) },
  fore: { name: '포핸드만, 지치면 쉼', next: (c) => (c.data.tired > 55 ? 'rest' : 'fore') },
  bouts: { name: '시합만, 지치면 쉼', next: (c) => (c.data.tired > 55 ? 'rest' : 'bout') },
};
export const MONTHS = [0, 3, 6, 9, 12];

/** A year of one plan. Returns how the player stood every three months, and what happened. */
export function year(planKey, handKey, seed) {
  const random = seeded(seed);
  const career = new Career(random);
  const plan = PLANS[planKey];
  const stands = [];
  const kept = []; // best run of strokes in each practice
  const firstWin = {};
  let falls = 0; // a skill that went down, which must never happen
  let n = 0;
  const stand = () => ({ week: career.data.week, skills: { ...career.data.skills }, tired: career.data.tired, average: career.rank.average, rank: career.rank.name, entrant: { ...career.entrant, energy: 100 } });
  for (const month of MONTHS) {
    while (career.data.week < 1 + month * 4.35) {
      const before = { ...career.data.skills };
      if (plan.events) events(career, random);
      const what = plan.next(career, n);
      if (what === 'rest' || what === 'run') career.finish(what);
      else if (what === 'bout') {
        const rival = RIVALS.find((r) => !career.data.bouts.beaten.includes(r.name)) ?? RIVALS.at(-1);
        const bout = playBout(career.entrant, rival, random);
        career.finish('bout', bout);
        if (bout.winner === 0) firstWin[rival.name] ??= career.data.week;
      } else {
        const partner = PARTNERS[career.data.skills[what] < 25 ? 0 : career.data.skills[what] < 45 ? 1 : 2];
        const done = practise(career, what, partner, HANDS[handKey], random);
        kept.push(done.best);
        career.finish('play', done);
      }
      if (Object.keys(before).some((k) => career.data.skills[k] < before[k])) falls += 1;
      n += 1;
    }
    stands.push(stand());
  }
  const { won, lost } = career.data.bouts;
  return { history: career.data.history, plan: planKey, hand: handKey, stands, kept, firstWin, falls, won, lost, count: career.data.count, save: career.data };
}

/**
 * What a day brings besides practice: league matches while not too tired, and the tournament in the second week.
 * The matches of the others are rolled, not played, which is much faster.
 */
function events(career, random) {
  for (const m of [...career.league.missing]) career.enterOthers(m, { games: random() < 0.5 ? [3, 1] : [1, 3], points: [40, 40] });
  while (career.league.canPlay && career.data.tired < 60) {
    career.finishMatch('league', playBout(career.entrant, career.league.left[0], random, { format: LEAGUE.format }));
  }
  const { open, league, week, tired } = career.data;
  if (open.cup || week === league.start || tired > 60) return;
  career.enterOpen();
  const cup = openTournament(career.data.open.cup, random);
  while (cup.next) {
    const { opponent, bestOf, every } = cup.next;
    const bout = playBout(career.entrant, opponent, random, { format: { bestOf, every } });
    career.finishMatch('open', bout);
    cup.report([...bout.games], bout.points);
  }
  career.finish('open');
}

/** League matches between pairs of players: a list of { a, b, games, points }. */
export function meet(pairs, seed) {
  const random = seeded(seed);
  return pairs.map(([a, b]) => {
    // They take turns on the person's side.
    const swap = random() < 0.5;
    const { games, points } = playBout(...(swap ? [b, a] : [a, b]), random, { format: LEAGUE.format });
    return { a: a.name, b: b.name, games: swap ? games.reverse() : games, points: swap ? points.reverse() : points };
  });
}

/** Several matches between two players, who take turns on the person's side. Returns how many the first one won. */
export function duel(a, b, count, seed) {
  const random = seeded(seed);
  let won = 0;
  for (let n = 0; n < count; n += 1) {
    const swap = n % 2;
    won += playBout(...(swap ? [b, a] : [a, b]), random).winner === swap ? 1 : 0;
  }
  return { won, count };
}
