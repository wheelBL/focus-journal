import { Button } from './ui';

const weekdays = [1, 2, 3, 4, 5, 6, 0];
/** Display Monday first. Stored day IDs follow local Date.getDay(). */
export function WeekdayPicker({
  days,
  onChange,
  disabled = false,
  label = '每周哪几天',
}: {
  days: readonly number[];
  onChange: (value: number[]) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className="work-weekdays" role="group" aria-label={label}>
      {weekdays.map(day => {
        const selected = days.includes(day),
          caption = '周' + '日一二三四五六'[day];
        return (
          <Button
            type="button"
            key={day}
            disabled={disabled}
            primary={selected}
            aria-label={caption}
            aria-pressed={selected}
            onClick={() => onChange(selected ? days.filter(d => d !== day) : [...days, day])}
          >
            {caption}
          </Button>
        );
      })}
    </div>
  );
}
