import {
  Alert20Regular,
  BranchFork20Regular,
  Briefcase20Regular,
  Calendar20Regular,
  CalendarLtr24Regular,
  CalendarWeekStart20Regular,
  CheckboxUnchecked20Regular,
  CheckmarkCircle20Regular,
  ClipboardTaskListLtr20Regular,
  Clock20Regular,
  Hourglass20Regular,
  Delete20Regular,
  Flag20Regular,
  Folder20Regular,
  Link20Regular,
  MailInbox20Regular,
  Note20Regular,
  PersonArrowRight20Regular,
  PersonClock20Regular,
  Tag20Regular,
  TextBulletListLtr20Regular,
  TextBulletListTree20Regular,
  WeatherSunny24Filled,
} from '@fluentui/react-icons';
import { isGroup, isEvent, isReminder, isNote } from '../core/item-kind';
import type { Task } from '../core/types';

/** Navigation, outline, draft and inspector use the same symbol for the same object. */
export const symbols = {
  tasks: ClipboardTaskListLtr20Regular,
  task: CheckboxUnchecked20Regular,
  group: Folder20Regular,
  project: Briefcase20Regular,
  inbox: MailInbox20Regular,
  note: Note20Regular,
  reminder: Alert20Regular,
  event: CalendarLtr24Regular,
  today: WeatherSunny24Filled,
  planned: Calendar20Regular,
  deadline: Flag20Regular,
  tag: Tag20Regular,
  week: CalendarWeekStart20Regular,
  dependency: Link20Regular,
  estimate: Hourglass20Regular,
  elapsed: Clock20Regular,
  tree: TextBulletListTree20Regular,
  flat: TextBulletListLtr20Regular,
  path: BranchFork20Regular,
  done: CheckmarkCircle20Regular,
  handedOff: PersonArrowRight20Regular,
  following: PersonClock20Regular,
  trash: Delete20Regular,
} as const;

export function itemSymbol(task: Task) {
  if (task.id === 'inbox') return 'inbox';
  if (isGroup(task)) return 'group';
  if (isReminder(task)) return 'reminder';
  if (isEvent(task)) return 'event';
  if (isNote(task)) return 'note';
  return task.isProject ? 'project' : 'task';
}

export function ItemSymbol({ task, path = false }: { task: Task; path?: boolean }) {
  const kind = itemSymbol(task),
    key = path && kind === 'task' ? 'path' : kind;
  const Icon = symbols[key];
  return <Icon aria-hidden="true" data-symbol={key} />;
}
