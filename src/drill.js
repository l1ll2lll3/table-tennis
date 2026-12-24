// Spin practice: the far side feeds one kind of serve, and only the near player's return is judged.

import { Match } from './match.js';

// x, y: what the feeder holds while serving. For the far side minus y is toward the net: a long serve.
export const LESSONS = [
  { name: '짧은 커트', shot: 'cut', x: 0, y: 1, tip: '앞으로 나가 강한 드라이브 또는 커트' },
  { name: '짧은 탑스핀', shot: 'drive', x: 0, y: 1, tip: '앞으로 나가 드라이브' },
  { name: '짧은 횡회전 ←', shot: 'lob', x: -1, y: 1, tip: '앞으로 나가 왼쪽을 누르고 치기' },
  { name: '짧은 횡회전 →', shot: 'lob', x: 1, y: 1, tip: '앞으로 나가 오른쪽을 누르고 치기' },
  { name: '긴 커트', shot: 'cut', x: 0, y: -1, tip: '강한 드라이브 또는 커트' },
  { name: '긴 탑스핀', shot: 'drive', x: 0, y: -1, tip: '뒤에서 드라이브, 커트는 뜹니다' },
  { name: '긴 횡회전 ←', shot: 'lob', x: -1, y: -1, tip: '왼쪽을 누르고 치기' },
  { name: '긴 횡회전 →', shot: 'lob', x: 1, y: -1, tip: '오른쪽을 누르고 치기' },
  { name: '회전 약한 커트', shot: 'cut', x: 0, y: 1, power: 0.25, tip: '약한 드라이브, 강하면 아웃' },
];

export class Drill extends Match {
  /** choice: index in LESSONS, or null for a random one each time. */
  choose(choice) {
    this.choice = choice;
    if (this.phase === 'serve') this.pickLesson();
  }

  pickLesson() {
    this.lesson = LESSONS[this.choice ?? Math.floor(this.random() * LESSONS.length)];
  }

  get server() {
    return 1;
  }

  startPoint() {
    super.startPoint();
    this.choice ??= null;
    this.pickLesson();
  }

  judgeBounce(side, events) {
    const good = this.lastHitter === 0 && side === 1;
    if (!good) super.judgeBounce(side, events);
    else if (this.lastContact.pop > 0.3) this.score(1, 'high', events);
    else this.score(0, 'good', events);
  }

  // Counts good and bad returns; practice never ends.
  score(side, reason, events) {
    super.score(side, reason, events);
    this.winner = null;
  }
}

export class Feeder {
  constructor() {
    this.wait = 1;
  }

  think(match, dt) {
    const idle = { x: 0, y: 0, shot: null };
    if (match.phase !== 'serve') {
      this.wait = 1;
      return idle;
    }
    this.wait -= dt;
    if (this.wait > 0) return idle;
    const { x, y, shot, power = 0.95 } = match.lesson;
    return { x, y, shot, power };
  }
}
