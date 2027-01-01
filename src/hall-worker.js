// Plays a match between two others in the background, by the same rules as those of the trained player.
import { Bout } from './bout.js';
import { seeded } from './random.js';

onmessage = ({ data: { a, b, format, seed } }) => {
  const { games, points } = new Bout(a, b, format, seeded(seed)).playOut();
  postMessage({ games, points });
};
