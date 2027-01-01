// Checks that the rules hold, over many matches. Each returns { count, faults }: how much was looked at and what was wrong.

import { RIVALS, TARGETS } from '../src/bout.js';
import { Career, SKILLS } from '../src/career.js';
import { Cpu, LEVELS } from '../src/cpu.js';
import { Match } from '../src/match.js';
import { LEAGUE, ME } from '../src/league.js';
import { KINDS, enter, openTournament, stranger, strength } from '../src/open.js';
import { PARTNERS } from '../src/practice.js';
import { seeded } from '../src/random.js';
import { GROUP, KNOCKOUT, Tournament, rollMatch } from '../src/tournament.js';
import { FRAME, HANDS, playBout, practise } from './people.js';

class Faults {
  constructor() {
    this.list = new Map();
  }

  expect(ok, text) {
    if (!ok) this.list.set(text, (this.list.get(text) ?? 0) + 1);
  }

  result(count) {
    return { count, faults: [...this.list].map(([text, times]) => `${text} (${times}번)`) };
  }
}

const finite = (o) => ['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => Number.isFinite(o[k]));

/** Follows a match from outside with its own count of the score and of whose serve it is. */
class Umpire {
  constructor(faults, match) {
    this.faults = faults;
    this.scores = [0, 0];
    this.first = match.server;
    this.games = [0, 0];
    this.serving = null;
  }

  watch(match, events) {
    const { faults } = this;
    faults.expect(finite(match.ball) && match.players.every((p) => Number.isFinite(p.x + p.y)), '공이나 선수의 위치가 숫자가 아님');
    if (match.phase === 'toss') this.serving = match.server;
    for (const e of events) {
      if (e.type !== 'point') continue;
      const total = this.scores[0] + this.scores[1];
      const turn = total < 20 ? Math.floor(total / 2) : total;
      faults.expect(this.serving === (this.first + turn) % 2, '서브 순서가 틀림');
      this.scores[e.side] += 1;
      const [a, b] = this.scores;
      if (Math.max(a, b) < 11 || Math.abs(a - b) < 2) continue;
      this.games[a > b ? 0 : 1] += 1;
      faults.expect(match.history.at(-1)?.join() === `${a},${b}`, '게임이 끝날 점수인데 끝나지 않음');
      this.scores = [0, 0];
      this.first = 1 - this.first;
    }
  }

  end(match, { bestOf, every }) {
    const need = Math.ceil(bestOf / 2);
    const [won, lost] = [match.games[match.winner], match.games[1 - match.winner]];
    this.faults.expect(this.games.join() === match.games.join(), '이긴 게임 수가 틀림');
    this.faults.expect(every ? won + lost === bestOf && won > lost : won === need && lost < need, every ? `${bestOf}판을 다 하지 않음` : `${bestOf}판 ${need}선승이 아님`);
  }
}

/** Matches of the trained player. */
export function bouts(count, seed) {
  const random = seeded(seed);
  const faults = new Faults();
  const keys = Object.keys(TARGETS);
  for (let n = 0; n < count; n += 1) {
    const format = [{ bestOf: 3 }, GROUP, KNOCKOUT][n % 3];
    const [me, rival] = [{ ...RIVALS[Math.floor(random() * RIVALS.length)], energy: 40 + 60 * random() }, RIVALS[n % RIVALS.length]];
    let umpire = null;
    let had = [true, true];
    let asks = 0;
    let changes = 0;
    let server = null;
    const watch = (bout, events) => {
      umpire ??= new Umpire(faults, bout);
      umpire.watch(bout, events);
      const key = `${bout.games.join()} ${bout.server}`;
      if (bout.phase === 'toss' && key !== server) {
        server = key;
        changes += 1;
      }
      bout.athletes.forEach((a, side) => {
        faults.expect(a.energy >= 0 && a.energy <= 100, '체력이 0~100을 벗어남');
        faults.expect(keys.every((k) => a.usedTo[k] >= 0 && a.usedTo[k] <= 1), '적응이 0~100%를 벗어남');
        faults.expect(had[side] || !a.timeout, '작전 시간을 두 번 씀');
      });
      had = bout.athletes.map((a) => a.timeout);
    };
    const aim = () => {
      asks += 1;
      return keys[Math.floor(random() * 3)];
    };
    const bout = playBout(me, rival, random, { format, aim, watch });
    umpire.end(bout, format);
    faults.expect(asks === changes, '서브가 바뀔 때마다 작전을 묻지 않음');
    const points = bout.history.flat().reduce((a, b) => a + b, 0);
    faults.expect(Object.values(bout.notes).flat().reduce((a, b) => a + b, 0) === points, '작전별 점수의 합이 전체 점수와 다름');
  }
  return faults.result(count);
}

/** Computer against computer in every pairing of levels, as in the automatic mode and the cup. */
export function matches(count, seed) {
  const random = seeded(seed);
  const faults = new Faults();
  const levels = Object.keys(LEVELS);
  const rubbers = ['tension', 'tacky', 'anti'];
  const share = {};
  for (let n = 0; n < count; n += 1) {
    const pair = [levels[n % 3], levels[Math.floor(n / 3) % 3]];
    const format = [{ bestOf: 1 }, GROUP, KNOCKOUT][Math.floor(n / 9) % 3];
    const L = pair.map((k) => LEVELS[k]);
    const m = new Match(random, [rubbers[n % 3], rubbers[Math.floor(random() * 3)]], { speed: L.map((l) => l.speed), reaction: L.map((l) => l.reaction) }, format.bestOf, format.every);
    const cpus = L.map((l, side) => new Cpu(side, l, random));
    const umpire = new Umpire(faults, m);
    let t = 0;
    for (; m.phase !== 'over' && t < 9000; t += FRAME) umpire.watch(m, m.update(FRAME, cpus.map((c) => c.think(m, FRAME))));
    faults.expect(m.phase === 'over', '경기가 끝나지 않음');
    if (m.phase === 'over') umpire.end(m, format);
    const s = (share[pair.join()] ??= [0, 0]);
    for (const g of m.history) g.forEach((p, side) => { s[side] += p; });
  }
  return { ...faults.result(count), share };
}

/** Practices with every partner and stroke by someone good and someone hopeless, and saving in between. */
export function practices(count, seed) {
  const random = seeded(seed);
  const faults = new Faults();
  const hands = [...Object.values(HANDS), { scatter: 0.3 }];
  for (let n = 0; n < count; n += 1) {
    const career = new Career(random);
    for (const k of Object.keys(SKILLS)) career.data.skills[k] = 100 * random();
    career.data.tired = 100 * random();
    const before = structuredClone(career.data);
    const done = practise(career, ['fore', 'back', 'cut'][n % 3], PARTNERS[Math.floor(n / 3) % 3], hands[Math.floor(n / 9) % 3], random);
    faults.expect(done.results.length === 8, '서브 후 공격이 8번이 아님');
    faults.expect(done.best <= done.hits, '최고 기록이 친 횟수보다 많음');
    career.finish('play', done);
    const { skills, tired } = career.data;
    faults.expect(Object.keys(SKILLS).every((k) => skills[k] >= before.skills[k] && skills[k] <= 100), '연습했는데 실력이 줄거나 100을 넘음');
    faults.expect(Object.keys(SKILLS).every((k) => skills[k] - before.skills[k] < 6), '한 번에 6 넘게 늚');
    faults.expect(Object.keys(skills).join() === Object.keys(before.skills).join() && Object.values(skills).every(Number.isFinite), '실력에 이름이나 값이 잘못된 것이 섞임');
    faults.expect(tired >= before.tired && tired <= 100, '연습했는데 피로가 줄거나 100을 넘음');
    faults.expect(JSON.stringify(new Career(random, JSON.parse(JSON.stringify(career.data))).data) === JSON.stringify(career.data), '저장했다 불러오면 달라짐');
  }
  return faults.result(count);
}

/** Tournaments of every kind. skill: how likely the person wins a game. Saved and loaded again after every match. */
export function cups(count, seed) {
  const random = seeded(seed);
  const faults = new Faults();
  const kinds = [null, ...KINDS];
  for (let n = 0; n < count; n += 1) {
    const kind = kinds[n % kinds.length];
    const skill = [0.3, 0.5, 0.75][Math.floor(n / kinds.length) % 3];
    const entrants = kind && kind.least + Math.floor(random() * (kind.most - kind.least + 1));
    const again = (data) => (kind ? openTournament(data, random) : new Tournament(random, data));
    let cup = again(kind ? enter({ ...stranger(random, '나') }, { ...kind, entrants }, random) : null);
    const { groups, players, plan } = cup.data;
    faults.expect(!kind || players.length === entrants, '참가 인원이 다름');
    faults.expect(groups.every((g) => g.length === 3 || g.length === 4) && groups.flat().length === players.length && new Set(groups.flat()).size === players.length, '예선이 3~4명씩이 아니거나 빠진 사람이 있음');
    faults.expect(new Set(players.map((p) => p.name)).size === players.length, '이름이 겹침');
    let played = 0;
    while (cup.next && played <= 9) {
      const { opponent, stage, ...format } = cup.next;
      const group = stage.startsWith('예선');
      faults.expect(group ? format.bestOf === 3 && format.every : format.bestOf === 5 && !format.every, '예선 3판 모두, 본선 5판 3선승이 아님');
      faults.expect(Boolean(opponent?.name), '상대가 없음');
      const { games, points } = rollMatch(0.5 + (skill - 0.5) / 4, format, random);
      cup.report(games, points);
      cup = again(JSON.parse(JSON.stringify(cup.data)));
      played += 1;
    }
    faults.expect(cup.out, '대회가 끝나지 않음');
    const { group, rounds } = cup.data;
    const [first] = rounds;
    const through = first.flatMap(({ a, b }) => [a, b]).filter((id) => id !== null);
    groups.forEach((g, k) => {
      const rows = cup.standings(k);
      faults.expect(rows.every((r) => r.won + r.lost === g.length - 1 && r.games[0] + r.games[1] === 3 * (g.length - 1)), '예선에서 모두와 3판씩 하지 않음');
      faults.expect(rows.every((r, i) => !i || rows[i - 1].games[0] >= r.games[0]), '예선 순위가 이긴 판 수 순서가 아님');
      faults.expect(rows.every((r, i) => through.includes(r.id) === (!plan.through || i < plan.through)), '본선에 갈 사람이 틀림');
    });
    faults.expect(first.length === plan.size / 2 && rounds.at(-1).length === 1 && rounds.every((r, i) => !i || r.length === rounds[i - 1].length / 2), '본선 대진 수가 틀림');
    const byes = first.filter((m) => m.b === null).map((m) => m.a);
    faults.expect(byes.length === plan.size - through.length && first.every((m) => m.a !== null), '부전승 수가 틀림');
    const places = Object.fromEntries(groups.flatMap((_, k) => cup.standings(k).map((r, place) => [r.id, place])));
    const worst = Math.max(-1, ...byes.map((id) => places[id]));
    faults.expect(through.every((id) => byes.includes(id) || places[id] >= worst), '예선 성적이 더 좋은 사람을 두고 다른 사람이 부전승');
    const groupOf = (id) => groups.findIndex((g) => g.includes(id));
    faults.expect(first.every((m) => m.b === null || groupOf(m.a) !== groupOf(m.b)), '같은 조가 본선 첫 경기에서 만남');
    if (plan.through) faults.expect(rounds.slice(0, -1).flat().every((m) => m.b === null || groupOf(m.a) !== groupOf(m.b)), '같은 조가 결승 전에 다시 만남');
    faults.expect((cup.champion.name === '나') === (cup.out === '우승!'), '우승자와 결과 글이 다름');
    faults.expect(plan.through || !cup.out.startsWith('예선'), '예선 탈락이 없는 대회에서 예선 탈락');
  }
  return faults.result(count);
}

/** Months in the club with rolled matches: the league, the tournament, the days, and saving in between. */
export function months(count, seed) {
  const random = seeded(seed);
  const faults = new Faults();
  let career = new Career(random);
  const roll = (rival, format) => {
    const { games, points } = rollMatch(0.35 + 0.3 * random(), format, random);
    return { winner: games[0] > games[1] ? 0 : 1, games, points, rival, notes: {}, history: Array(games[0] + games[1]).fill([0, 0]) };
  };
  const enterOthers = () => { for (const m of [...career.league.missing]) career.enterOthers(m, rollMatch(0.5, LEAGUE.format, random)); };
  let days = 0;
  while (career.data.history.league.length < count) {
    const { start } = career.data.league;
    // Sometimes the results of the others come only after the month is over.
    const late = random() < 0.3;
    if (!late) enterOthers();
    let today = 0;
    while (career.league.canPlay && random() < 0.6) {
      const { left } = career.league;
      career.finishMatch('league', roll(left[Math.floor(random() * left.length)], LEAGUE.format));
      today += 1;
    }
    faults.expect(today <= LEAGUE.perDay, '하루에 두 경기 넘게 함');
    const { league } = career;
    faults.expect(league.data.others.length === 21 && new Set(league.data.others.map((m) => [m.a, m.b].sort().join())).size === 21, '다른 사람들이 한 번씩 만나지 않음');
    faults.expect(new Set(league.data.mine.map((m) => m.b)).size === league.data.mine.length, '한 사람과 두 번 겨룸');
    faults.expect(league.table.length === 8 && league.table.every((r, i, all) => !i || all[i - 1].won >= r.won), '리그 순위가 이긴 수 순서가 아님');
    faults.expect(league.table.reduce((sum, r) => sum + r.won - r.lost, 0) === 0, '이긴 수와 진 수의 합이 다름');
    if (!career.data.open.cup && random() < 0.2) {
      career.enterOpen();
      faults.expect(career.away, '대회 날인데 다른 것을 할 수 있음');
      const cup = openTournament(career.data.open.cup, random);
      while (cup.next) {
        const { opponent, ...format } = cup.next;
        const bout = roll(opponent, format);
        career.finishMatch('open', bout);
        cup.report(bout.games, bout.points);
      }
      career.finish('open');
      faults.expect(!career.away, '대회가 끝났는데 다른 것을 할 수 없음');
    } else career.finish(random() < 0.5 ? 'rest' : 'run');
    days += 1;
    if (career.data.league.over) {
      faults.expect(late, '한 달이 지났는데 새 리그가 시작되지 않음');
      faults.expect(!career.league.canPlay, '끝난 리그에서 경기를 할 수 있음');
      enterOthers();
    }
    if (career.data.league.start !== start) faults.expect(career.data.league.start === start + LEAGUE.weeks, '리그가 한 달(4주)이 아님');
    const copy = new Career(random, JSON.parse(JSON.stringify(career.data)));
    faults.expect(JSON.stringify(copy.data) === JSON.stringify(career.data), '저장했다 불러오면 달라짐');
    career = copy;
    if (days > count * 13) {
      faults.expect(false, '한 달이 끝나지 않음');
      break;
    }
  }
  const { history, bouts: { won, lost } } = career.data;
  faults.expect(history.league.every((h) => h.place >= 1 && h.place <= 8 && h.won + h.lost <= 7), '리그 기록이 틀림');
  faults.expect(won + lost >= history.league.reduce((sum, h) => sum + h.won + h.lost, 0), '이기고 진 수가 틀림');
  faults.expect(!career.league.table.some((r) => r.id !== ME && !RIVALS.some((q) => q.name === r.id)), '모르는 사람이 순위표에 있음');
  return faults.result(count);
}

/** How often the better one of two strangers wins a game: really played against rolled. */
export function rolled(count, seed) {
  const random = seeded(seed);
  const shares = { played: 0, rolled: 0, count };
  for (let n = 0; n < count; n += 1) {
    const pair = [stranger(random, 'A'), stranger(random, 'B')];
    const [a, b] = random() < 0.5 ? pair : pair.reverse();
    const better = strength(a) > strength(b) ? 0 : 1;
    shares.played += playBout(a, b, random, { format: GROUP }).games[better] / 3;
    const t = openTournament({ players: [a, b], plan: {} }, random);
    for (let k = 0; k < 20; k += 1) shares.rolled += t.roll({ a: 0, b: 1 }, GROUP).games[better] / 60;
  }
  return shares;
}
