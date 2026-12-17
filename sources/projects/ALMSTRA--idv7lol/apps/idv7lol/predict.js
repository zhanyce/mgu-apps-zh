'use strict';
/**
 * predict.js - the predictive needle (binding.predict), the same algorithm as
 * packages/theme-engine/src/predict.ts; keep the two in step.
 *
 * Between two samples the value carries on at the rate the last two samples
 * showed, for at most maxLeadMs and never longer than the gap between them;
 * with no new sample it holds that lead as long again, then settles back to
 * the last real reading. A gap over four leads or an unchanged reading means
 * rate zero. Node 8: ES2017, no optional chaining.
 */

function memory() {
  return { at: NaN, value: 0, rate: 0, interval: 0 };
}

/** Feed the latest sample (value sampled at `at`) and get the value to show at `now`. */
function step(mem, value, at, now, maxLeadMs, maxRate) {
  const lead = Math.max(0, maxLeadMs || 0);
  if (mem.at !== mem.at) {
    mem.at = at;
    mem.value = value;
    mem.rate = 0;
    mem.interval = 0;
    return value;
  }
  if (at !== mem.at) {
    const dt = at - mem.at;
    if (dt > 0 && dt <= lead * 4) {
      let r = (value - mem.value) / dt;
      if (maxRate > 0) {
        const m = maxRate / 1000;
        r = Math.max(-m, Math.min(m, r));
      }
      mem.rate = r;
      mem.interval = dt;
    } else {
      mem.rate = 0;
      mem.interval = 0;
    }
    mem.at = at;
    mem.value = value;
  } else if (value !== mem.value) {
    mem.value = value;
    mem.rate = 0;
  }
  if (mem.rate === 0 || lead === 0) return value;
  const span = Math.min(lead, mem.interval || lead);
  const e = Math.max(0, now - mem.at);
  let k;
  if (e <= span) k = e;
  else if (e <= span * 2) k = span;
  else if (e <= span * 3) k = span * (1 - (e - span * 2) / span);
  else k = 0;
  return value + mem.rate * k;
}

module.exports = { memory, step };
