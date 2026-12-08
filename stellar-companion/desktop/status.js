'use strict';

const workPhases = new Set(['thinking', 'continue', 'tool', 'background']);
const confirmedResults = new Set(['done', 'error', 'quota', 'limit', 'interrupt', 'interruptTool']);
const bubbleDuration = {result: 12_000, mutter: 9000, poke: 7000};

function assess(state, surface, now) {
  const fromHook = Boolean(state?.event);
  const age = Math.max(0, now - (state?.updated ?? 0));
  const newerWorkOnScreen = surface.busy && surface.busySince > state?.updated;
  const result = fromHook && !newerWorkOnScreen && state.event === 'Stop' && confirmedResults.has(state.result) ?
    state.result : null;
  const endedOnScreen = surface.idleAt >= (state?.updated ?? Infinity);
  const hookWorking = fromHook && workPhases.has(state.status) && age < 180_000 &&
    (!endedOnScreen || state.status === 'background');
  const phase = hookWorking ? state.status : surface.busy ? 'working' : 'standby';
  const waiting = hookWorking ? age >= 40_000 :
    phase === 'working' && now - surface.busySince >= 40_000;
  const recentResult = result && age < bubbleDuration.result ? result : null;
  return {
    fromHook, phase, waiting, result, recentResult,
    source: hookWorking || (result && !surface.busy) ? 'Antigravity Hook' :
      surface.observed ? '界面信号' : '等待连接'
  };
}

module.exports = {assess, bubbleDuration};
