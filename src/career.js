// Practice between tournaments: a beginner trains three times a week, gets tired, and slowly gets better.
// No Phaser and no storage in here; main.js draws and saves it.

export const SKILLS = {
  drive: '드라이브', cut: '커트', smash: '스매시', serve: '서브', flick: '치키타', feet: '스텝', stamina: '체력',
};

// tires: how much one session tires a beginner. needs: skills to have before it can be trained.
export const PRACTICES = [
  { key: 'drive', name: '드라이브 연습', tires: 20, about: '공을 아래에서 위로 감아 쳐 앞으로 도는 회전을 줍니다.\n탁구에서 가장 많이 쓰는 공격입니다.' },
  { key: 'cut', name: '커트 연습', tires: 17, about: '공 밑을 깎듯이 쳐 뒤로 도는 회전을 줍니다.\n낮고 짧게 보내 상대가 공격하기 어렵게 합니다.' },
  { key: 'smash', name: '스매시 연습', tires: 24, about: '높이 뜬 공을 힘껏 내리칩니다.\n가장 빠르지만 힘이 많이 듭니다.' },
  { key: 'serve', name: '서브 연습', tires: 12, about: '탁구대의 초록 과녁을 노려 서브를 넣습니다.\n혼자 할 수 있고 덜 지칩니다.' },
  { key: 'flick', name: '치키타 연습', tires: 20, needs: { drive: 30, feet: 20 }, about: '짧은 서브를 탁구대 위로 숙여 손목으로 감아 칩니다.\n어려운 기술이라 기본기가 먼저입니다.' },
  { key: 'feet', name: '스텝 연습', tires: 26, about: '왼쪽, 오른쪽으로 번갈아 오는 공을 쫓아가 칩니다.\n발이 빨라야 멀리 온 공도 칠 수 있습니다.' },
  { key: 'stamina', name: '달리기', tires: 28, about: '체력을 키웁니다.\n체력이 좋으면 덜 지치고 다음 주에 더 회복합니다.' },
  { key: 'rest', name: '쉬기', tires: -34, about: '피로를 풉니다.\n지친 채로 연습하면 실수가 늘고 실력은 덜 늡니다.' },
];

export const GROWTH = {
  sessions: 3, // a week
  gain: 2.8, // at most, for a beginner
  again: [1, 0.65, 0.4], // the same practice for the second and third time in one week
  recover: [38, 24], // tiredness gone by the next week, and how much more with full stamina
  fresh: 45, // up to here tiredness costs nothing
};

const START = { drive: 10, cut: 10, smash: 5, serve: 8, flick: 0, feet: 10, stamina: 12 };
const RANKS = [[75, '고수'], [55, '상급'], [35, '중급'], [20, '초급'], [0, '입문']];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 0 while fresh, 1 when worn out. */
export const wear = (tired) => clamp((tired - GROWTH.fresh) / (100 - GROWTH.fresh), 0, 1);

/** How a computer plays with this skill, footwork and tiredness: the same numbers as LEVELS in cpu.js. */
export function levelFrom(skill, feet, tired = 0) {
  const q = clamp(skill / 100 - 0.18 * wear(tired), 0, 1);
  const f = clamp(feet / 100 - 0.22 * wear(tired), 0, 1);
  return {
    reaction: 0.36 - 0.22 * f, speed: 0.6 + 0.45 * f,
    timing: 0.27 - 0.225 * q ** 0.7, slip: 0.005 + 0.14 * (1 - q) ** 2, read: 1.2 - 0.85 * q,
    miss: 0, missSmash: 0, smash: 0, lob: 0, cut: 0, bend: 0, flick: 0, plan: 0,
    corner: 0.3, spin: 0.2 + 0.7 * q, tempo: 1.1,
  };
}

export class Career {
  constructor(random = Math.random, data = null) {
    this.random = random;
    this.data = data ?? { version: 1, week: 1, done: [], tired: 0, count: 0, skills: { ...START } };
    const { skills, done } = this.data;
    if (!Array.isArray(done) || Object.keys(SKILLS).some((k) => !Number.isFinite(skills[k]))) throw new Error('unusable save');
  }

  /** The average of all skills, and what to call it. */
  get rank() {
    const all = Object.values(this.data.skills);
    const average = all.reduce((a, b) => a + b, 0) / all.length;
    return { average, name: RANKS.find(([least]) => average >= least)[1] };
  }

  /** Time spent with the sport, as people in a club count it. */
  get years() {
    const months = Math.floor((this.data.week - 1) / 4.35);
    const [y, m] = [Math.floor(months / 12), months % 12];
    return [y ? `${y}년` : '', m ? `${m}개월` : ''].filter(Boolean).join(' ') || '1개월 미만';
  }

  /** What is still missing for a practice, as [[skill, wanted], ...]. */
  missing({ needs = {} }) {
    return Object.entries(needs).filter(([k, wanted]) => this.data.skills[k] < wanted);
  }

  /** The player as a computer opponent's level, for this practice. */
  levelFor(key) {
    const { skills, tired } = this.data;
    // For footwork only the feet should decide, so the stroke itself is a fairly good one.
    return levelFrom(key === 'feet' ? 70 : skills[key] ?? 0, skills.feet, tired);
  }

  /** Counts one session. share: how many of the balls went well, 0 to 1. Returns what changed. */
  finish(key, share = 0.5) {
    const { data } = this;
    const { tires } = PRACTICES.find((p) => p.key === key);
    const before = { ...data.skills };
    const tiredBefore = data.tired;
    if (key !== 'rest') {
      const times = data.done.filter((k) => k === key).length;
      const effect = GROWTH.again[Math.min(times, GROWTH.again.length - 1)] * (1 - 0.6 * wear(data.tired))
        * (0.7 + 0.6 * share) * (0.85 + 0.3 * this.random());
      const learn = (skill, part) => {
        const now = data.skills[skill];
        data.skills[skill] = Math.min(100, now + GROWTH.gain * part * effect * (1 - now / 105) ** 1.2);
      };
      learn(key, 1);
      // Running after balls also trains stamina and the stroke; hard hitting trains stamina a little.
      if (key === 'feet') [['stamina', 0.3], ['drive', 0.15]].forEach(([k, part]) => learn(k, part));
      if (key === 'smash') learn('stamina', 0.15);
      data.count += 1;
    }
    const cost = tires > 0 ? tires * (1.15 - 0.6 * (before.stamina / 100)) : tires;
    data.tired = clamp(data.tired + cost, 0, 100);
    data.done.push(key);
    const result = { key, before, after: { ...data.skills }, tired: [tiredBefore, data.tired], newWeek: false };
    if (data.done.length >= GROWTH.sessions) {
      const [least, more] = GROWTH.recover;
      data.week += 1;
      data.done = [];
      data.tired = Math.max(0, data.tired - least - more * (data.skills.stamina / 100));
      result.newWeek = true;
    }
    return result;
  }
}
