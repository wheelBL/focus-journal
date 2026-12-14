import type { ReactNode } from 'react';
import { Pause20Filled, Play20Filled, Stop20Filled } from '@fluentui/react-icons';
import { timerTargetMs } from '../core/timer-target';
import type { TimerView } from '../core/types';
import { StopForBreak } from './BreakBar';
import { SessionStartControl } from './SessionStart';
import { ParallelStart } from './ParallelStart';
import { useLiveJournal, Button, minuteText, timerText } from './ui';

function focusStatus(timer: TimerView) {
  if (timer.paused) return '暂停期间不计入投入';
  const remaining = timerTargetMs(timer) - timer.durationMs;
  if (remaining <= 0)
    return (
      (remaining <= -1000 ? '超过目标 ' + minuteText(-remaining) : '目标时间已到') + ' · 继续计时'
    );
  if (timer.targetOffsetMs !== undefined) return '距离提醒 ' + timerText(remaining) + ' · 计时继续';
  return '本次目标 ' + timer.targetMinutes + ' 分钟 · 到时提醒';
}

/** Task, temporary work and free focus share the same timer and the same control order. */
export function FocusControls({
  timer,
  name,
  stopLabel,
  blocked,
  nextAction,
  complete,
}: {
  timer: TimerView;
  name: string;
  stopLabel: string;
  blocked?: string | null;
  nextAction?: string;
  complete?: ReactNode;
}) {
  const { run, busy, data } = useLiveJournal();
  const payload = { sessionId: timer.sessionId };
  const otherRunning = data.timers.some(
    other => !other.paused && other.sessionId !== timer.sessionId,
  );
  return (
    <div className="focus-area">
      <div>
        <div className="field-caption">{timer.paused ? '专注已暂停' : '本次已投入'}</div>
        <div className="big-timer">{timerText(timer.durationMs)}</div>
        <div className="focus-status">{focusStatus(timer)}</div>
        <SessionStartControl sessionId={timer.sessionId} />
        {nextAction && (
          <p className="work-next-step">
            <span>下一步</span> {nextAction}
          </p>
        )}
      </div>
      <div className="focus-actions">
        <Button
          primary
          aria-label={stopLabel}
          disabled={busy}
          onClick={() => void run({ type: 'focus.stop', payload }).catch(() => {})}
        >
          <Stop20Filled />
          结束本次
        </Button>
        <StopForBreak sessionId={timer.sessionId} />
        <Button
          aria-label={(timer.paused ? '恢复 ' : '暂停 ') + name}
          disabled={busy || (timer.paused && !!blocked)}
          onClick={() =>
            void run({ type: timer.paused ? 'focus.resume' : 'focus.pause', payload }).catch(
              () => {},
            )
          }
        >
          {timer.paused ? <Play20Filled /> : <Pause20Filled />}
          {timer.paused ? '恢复专注' : '暂停'}
        </Button>
        {timer.paused && otherRunning && (
          <ParallelStart
            command={{ type: 'focus.resume', payload }}
            disabled={!!blocked}
            label={'并行计时 ' + name}
          />
        )}
        {complete}
      </div>
      {timer.recovered && (
        <div className="recovery-notice">
          已恢复上次保存的投入，当前处于暂停状态。休眠或应用关闭期间未计入；如有遗漏，可在结束后补记或校正。
        </div>
      )}
    </div>
  );
}
