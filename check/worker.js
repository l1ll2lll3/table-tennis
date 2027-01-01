import { duel, meet, year } from './people.js';
import * as rules from './rules.js';

const JOBS = { ...rules, year, meet, duel };

onmessage = ({ data: { id, job, args } }) => {
  const from = performance.now();
  try {
    postMessage({ id, result: JOBS[job](...args), time: performance.now() - from });
  } catch (error) {
    postMessage({ id, error: String(error.stack ?? error) });
  }
};
