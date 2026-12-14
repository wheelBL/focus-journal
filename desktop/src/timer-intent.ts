import type { Command } from '../core/types';

const starts = new Set(['focus.start', 'focus.start-unassigned', 'hand.start', 'focus.resume']);

/** UI starts focus one timer by default; direct service/API calls keep their existing semantics. */
export function routeTimerIntent(command: Command): Command {
  const payload = command.payload ?? {};
  const createsAndStarts =
    ['capture.create', 'task.save'].includes(command.type) && payload.start === true;
  if (!starts.has(command.type) && !createsAndStarts) return command;
  if (
    payload.pauseOthers !== undefined ||
    payload.parallel === true ||
    payload.mode === 'switch' ||
    payload.mode === 'concurrent'
  )
    return command;
  return { ...command, payload: { ...payload, pauseOthers: true } };
}
