import type { Command } from '../core/types';
import { Button, useJournal } from './ui';

/** Deliberate parallel work is always a separate, labelled action. */
export function ParallelStart({
  command,
  disabled = false,
  label = '并行计时',
}: {
  command: Command;
  disabled?: boolean;
  label?: string;
}) {
  const { run, busy } = useJournal();
  return (
    <Button
      type="button"
      subtle
      disabled={busy || disabled}
      aria-label={label}
      title="保留其他正在运行的计时，同时计时"
      onClick={event => {
        event.stopPropagation();
        void run({ ...command, payload: { ...command.payload, parallel: true } }).catch(() => {});
      }}
    >
      并行计时
    </Button>
  );
}
