// The monthly tournament the trained player can enter: who comes, how many, and how it is played. The rules of the
// tournament itself are in tournament.js. No Phaser and no storage in here.

import { RIVALS } from './bout.js';
import { SKILLS } from './skills.js';
import { shuffle } from './random.js';
import { Tournament, drawField } from './tournament.js';

// How many come, and what happens after the groups. groups: how many of them, when that is fixed.
export const KINDS = [
  { least: 20, most: 32, size: 32, through: null }, // too few for a draw of 32: nobody is out after the groups
  { least: 48, most: 64, size: 32, through: 2, groups: 16 },
  { least: 40, most: 64, size: 64, through: null },
];
const MATES = 3; // members of the own club who come along
// For the rolled matches between others: how much one point more of strength adds to the chance of a point. Fitted to
// 685 played ones, in which the plain average of the skills told almost as much as each skill by itself.
const EDGE = 0.0041;

const SURNAMES = [...'김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민'];
const GIVEN = ['민수', '영호', '성진', '재훈', '상우', '동현', '태영', '준호', '기철', '용석', '병철', '현우', '미경', '은정', '수진', '지영', '혜숙', '정아', '선희', '보람', '가영', '다은', '유나', '소라', '한솔', '진서', '도윤', '하람', '새봄', '인철'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** One number for how good a player is, 0 to 100. */
export const strength = ({ skills }) => Object.values(skills).reduce((a, b) => a + b, 0) / Object.keys(skills).length;

/** Someone who comes to an amateur tournament: anything from a few weeks to many years of practice. */
export function stranger(random, name) {
  const level = 8 + 70 * random() ** 1.6;
  const skill = (part) => clamp(level * part * (0.6 + 0.8 * random()), 0, 95);
  const parts = { smash: 0.85, flick: 0.6 };
  const skills = Object.fromEntries(Object.keys(SKILLS).map((k) => [k, Math.round(skill(parts[k] ?? 1.05))]));
  const weeks = Math.round(5 * Math.exp(level / 16.5) * (0.7 + 0.6 * random()));
  const r = random();
  return { name, weeks, count: Math.round(weeks * 2.2), rubber: r < 0.6 ? 'tension' : r < 0.9 ? 'tacky' : 'anti', skills };
}

/** This month's tournament, before anybody has entered: { entrants, size, through, groups }. */
export function announce(random) {
  const { least, most, ...kind } = KINDS[Math.floor(random() * KINDS.length)];
  return { ...kind, entrants: least + Math.floor(random() * (most - least + 1)) };
}

/** The draw for it. me: see Career.entrant. */
export function enter(me, { entrants, size, through, groups }, random) {
  const names = shuffle(SURNAMES.flatMap((s) => GIVEN.map((g) => s + g)), random);
  const mates = shuffle(RIVALS, random).slice(0, MATES);
  const others = [...mates, ...names.slice(0, entrants - 1 - MATES).map((name) => stranger(random, name))];
  const players = [{ name: '나' }, ...others];
  // Good and weak players are spread evenly over the groups.
  const count = groups ?? Math.floor(entrants / 3);
  const order = players.map((_, id) => id).sort((a, b) => strength(players[b].skills ? players[b] : me) - strength(players[a].skills ? players[a] : me));
  const lists = Array.from({ length: count }, () => []);
  for (let from = 0; from < order.length; from += count) {
    const free = shuffle([...lists.keys()], random);
    // The last ones may be fewer than there are groups.
    order.slice(from, from + count).forEach((id, n) => lists[free[n]].push(id));
  }
  const drawn = lists.map((g) => (g.includes(0) ? [0, ...shuffle(g.filter((id) => id !== 0), random)] : shuffle(g, random)));
  return drawField({ players, groups: drawn, plan: { size, through } }, random);
}

/** data: what enter() returned. */
export const openTournament = (data, random = Math.random) => new Tournament(random, data, (a, b) => clamp(0.5 + EDGE * (strength(a) - strength(b)), 0.02, 0.98));
