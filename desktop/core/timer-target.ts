/** The work already recorded is independent from the next focus reminder. */
export function timerTargetMs(timer: { targetMinutes: number; targetOffsetMs?: number }) {
  return (timer.targetOffsetMs ?? 0) + timer.targetMinutes * 60000;
}

const retryableTimerCommands = new Set([
  'focus.start',
  'focus.start-unassigned',
  'focus.switch',
  'focus.pause',
  'focus.resume',
  'focus.stop',
  'hand.start',
]);
export const isTimerCommand = (type: string) => retryableTimerCommands.has(type);
