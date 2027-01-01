// Runs all checks in the background and shows what came out.

import { RIVALS } from '../src/bout.js';
import { tally } from '../src/tournament.js';
import { SKILLS } from '../src/career.js';
import { HANDS, MONTHS, PLANS } from './people.js';

const WORKERS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)); // leaves one core for everything else
const out = document.getElementById('out');
const button = document.getElementById('run');
const progress = document.getElementById('progress');
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

let finished = 0;
let total = 0;
const show = () => { progress.textContent = `${finished} / ${total}`; };

/** jobs: [name, ...arguments]. Resolves to the results in the same order. */
async function runAll(jobs) {
  const results = [];
  let next = 0;
  const work = async () => {
    const worker = new Worker('worker.js', { type: 'module' });
    while (next < jobs.length) {
      const id = next;
      next += 1;
      const [job, ...args] = jobs[id];
      results[id] = await new Promise((resolve) => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = (e) => resolve({ error: e.message });
        worker.postMessage({ id, job, args });
      });
      finished += 1;
      show();
    }
    worker.terminate();
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  const broken = results.find((r) => r.error);
  if (broken) throw new Error(broken.error);
  return results.map((r) => r.result);
}

function add(tag, text, className = '') {
  const o = document.createElement(tag);
  o.textContent = text;
  o.className = className;
  out.append(o);
  return o;
}

function table(head, rows) {
  const box = add('div', '', 'wide');
  const t = document.createElement('table');
  for (const [n, row] of [head, ...rows].entries()) {
    const tr = t.insertRow();
    for (const cell of row) {
      const o = document.createElement(n ? 'td' : 'th');
      o.textContent = cell;
      tr.append(o);
    }
  }
  box.append(t);
}

const verdicts = [];
function judge(list) {
  const ul = add('ul', '');
  for (const [ok, text] of list) {
    const li = document.createElement('li');
    li.className = ok ? 'ok' : 'bad';
    li.textContent = text;
    ul.append(li);
    verdicts.push([ok, text]);
  }
}

const RULES = [
  ['연습', [1, 2, 3].map((seed) => ['practices', 36, seed]), '기록, 실력, 피로, 저장'],
  ['키운 선수의 시합', [4, 5, 6].map((seed) => ['bouts', 14, seed]), '점수, 서브 순서, 작전, 체력, 적응, 작전 시간'],
  ['컴퓨터끼리 한 경기', [7, 8].map((seed) => ['matches', 27, seed]), '점수, 서브 순서, 1·3·5판제'],
  ['대회', [9, 10].map((seed) => ['cups', 240, seed]), '인원, 예선 3판, 순위, 본선 대진, 부전승, 저장'],
  ['탁구장 한 달', [['months', 60, 17]], '하루 두 경기, 리그 순위, 대회 날, 달 바뀜, 저장'],
];
const YEARS = [['events', 'rough', 18], ['all', 'rough', 11], ['never', 'rough', 12], ['bouts', 'rough', 13], ['fore', 'rough', 14], ['all', 'steady', 15], ['fore', 'steady', 16]];
const STAGES = [0, 1, 2, 4]; // of MONTHS
const SEEDS = [1, 2, 3];

async function rules() {
  const results = await runAll(RULES.flatMap(([, jobs]) => jobs));
  add('h2', '1. 규칙');
  const rows = [];
  const list = [];
  for (const [name, jobs, what] of RULES) {
    const mine = results.splice(0, jobs.length);
    const count = mine.reduce((sum, r) => sum + r.count, 0);
    const faults = mine.flatMap((r) => r.faults);
    rows.push([name, `${count}번`, what]);
    list.push([!faults.length, faults.length ? `${name}: ${faults.join(', ')}` : `${name}: 틀린 것 없음`]);
  }
  table(['무엇을', '횟수', '살핀 것'], rows);
  judge(list);
}

async function growth() {
  const years = await runAll(YEARS.map((y) => ['year', ...y]));
  add('h2', '2. 1년 동안 키우기');
  add('p', '일주일에 세 번. 숫자는 여덟 실력의 평균이고, 100이 끝입니다.');
  table(['키우는 법', ...MONTHS.map((m) => (m ? `${m}개월` : '처음')), '1년 뒤', '시합'], years.map((y) => [
    `${PLANS[y.plan].name} (${HANDS[y.hand].name})`, ...y.stands.map((s) => s.average.toFixed(0)), y.stands.at(-1).rank, `${y.won}승 ${y.lost}패`]));
  add('p', '1년 뒤의 실력');
  table(['키우는 법', ...Object.values(SKILLS)], years.map((y) => [
    `${PLANS[y.plan].name} (${HANDS[y.hand].name})`, ...Object.keys(SKILLS).map((k) => y.stands.at(-1).skills[k].toFixed(0))]));
  const [events, all, never, bouts, fore] = years;
  const end = (y) => y.stands.at(-1);
  const wins = await runAll([1, 2, 3].map((seed) => ['duel', end(all).entrant, end(fore).entrant, 40, seed]));
  const won = wins.reduce((sum, w) => sum + w.won, 0);
  const played = wins.reduce((sum, w) => sum + w.count, 0);
  const master = RIVALS.at(-1).skills;
  judge([
    [years.every((y) => y.falls === 0), '연습이나 시합으로 실력이 줄지 않음'],
    [end(all).average >= 35 && end(all).average < 60, `꾸준히 1년 하면 중급쯤 (평균 ${end(all).average.toFixed(0)})`],
    [years.every((y) => y.stands.at(-1).skills.fore < master.fore), `1년으로는 12년 친 진고수의 포핸드(${master.fore})를 넘지 못함`],
    [end(events).average < 62 && end(events).average > end(all).average - 5, `리그전과 대회에 나가도 느는 속도는 비슷함 (${end(events).average.toFixed(0)} 대 ${end(all).average.toFixed(0)})`],
    [end(all).average > end(never).average, `지치면 쉬는 쪽이 더 늚 (${end(all).average.toFixed(0)} 대 ${end(never).average.toFixed(0)})`],
    [end(all).average > end(bouts).average, `시합만 나가는 것보다 연습이 더 늚 (${end(all).average.toFixed(0)} 대 ${end(bouts).average.toFixed(0)})`],
    [won >= played * 0.45, `포핸드만 키워도 골고루 키운 선수보다 세지 않음 (골고루가 ${played}번 중 ${won}번 이김)`],
  ]);
  return events;
}

async function leagues(grown) {
  // The others are always the same, so their matches do not have to be played again for every stage.
  const pairs = RIVALS.flatMap((a, n) => RIVALS.slice(n + 1).map((b) => [a, b]));
  const jobs = [
    ...SEEDS.flatMap((seed) => [0, 1].map((part) => ['meet', pairs.filter((_, n) => n % 2 === part), 10 * seed + part])),
    ...STAGES.flatMap((n) => SEEDS.map((seed) => ['meet', RIVALS.map((r) => [grown.stands[n].entrant, r]), 100 * (n + 1) + seed])),
  ];
  const results = await runAll(jobs);
  const others = SEEDS.map(() => [...results.shift(), ...results.shift()]);
  add('h2', '3. 탁구장 리그전');
  add('p', `리그전과 대회에 나가며 골고루 키운 선수와 일곱 상대가 모두 한 번씩, 5판 3선승으로 겨룹니다. 시기마다 ${SEEDS.length}번. 숫자는 일곱 경기 중 이긴 경기의 평균입니다.`);
  const names = ['나', ...RIVALS.map((r) => r.name)];
  const wins = STAGES.map(() => {
    const tables = SEEDS.map((_, k) => tally(names, [...others[k], ...results.shift()]));
    return names.map((_, p) => mean(tables.map((t) => t[p].won)));
  });
  table(['선수', ...STAGES.map((n) => (MONTHS[n] ? `${MONTHS[n]}개월` : '처음'))], names.map((name, p) => [name, ...wins.map((w) => w[p].toFixed(1))]));
  const rivals = RIVALS.map((_, p) => mean(wins.map((w) => w[p + 1])));
  judge([
    [rivals.every((w, p) => !p || w >= rivals[p - 1] - 0.5), `상대는 뒤로 갈수록 셈 (평균 ${rivals.map((w) => w.toFixed(1)).join(', ')}승)`],
    [wins.at(-1)[0] > wins[0][0] + 1, `키울수록 많이 이김 (${wins.map((w) => w[0].toFixed(1)).join(' → ')}승)`],
    [wins.at(-1)[0] < 7, '1년 만에 모두 이기지는 못함'],
  ]);
  add('h2', '4. 대회');
  add('p', '같은 선수가 1년 동안 달마다 나간 대회의 결과입니다.');
  table(['주', '참가', '결과'], grown.history.open.map((o) => [`${o.week}주째`, `${o.entrants}명`, o.out]));
  const rolls = await runAll([1, 2, 3].map((seed) => ['rolled', 30, seed]));
  const [played, rolled] = ['played', 'rolled'].map((k) => mean(rolls.map((r) => r[k] / r.count)));
  judge([[Math.abs(played - rolled) < 0.08, `다른 선수끼리 확률로 정한 경기가 실제로 치른 경기와 비슷함 (나은 쪽이 이긴 판: ${Math.round(100 * rolled)}% 대 ${Math.round(100 * played)}%)`]]);
}

button.addEventListener('click', async () => {
  button.disabled = true;
  out.replaceChildren();
  verdicts.length = 0;
  finished = 0;
  total = RULES.flatMap(([, jobs]) => jobs).length + YEARS.length + 3 + (STAGES.length + 2) * SEEDS.length + 3;
  show();
  const from = performance.now();
  try {
    await rules();
    await leagues(await growth());
    const bad = verdicts.filter(([ok]) => !ok).length;
    progress.textContent = `${bad ? `확인할 것 ${bad}가지` : '모두 통과'} · ${Math.round((performance.now() - from) / 1000)}초`;
  } catch (error) {
    progress.textContent = '점검이 멈췄습니다';
    add('pre', String(error.message));
  }
  button.disabled = false;
});
