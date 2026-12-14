import { History20Regular, Settings24Regular } from '@fluentui/react-icons';
import { symbols } from './TaskSymbols';
import { Today } from './Today';
import { Projects } from './Projects';
import { deferredModule } from './DeferredModule';

const Notes = deferredModule<{}>('笔记', () =>
  import('./Notes').then(module => ({ default: module.Notes })),
);
const Reminders = deferredModule<{}>('提醒', () =>
  import('./Reminders').then(module => ({ default: module.Reminders })),
);
const Inbox = deferredModule<{}>('收件箱', () =>
  import('./Inbox').then(module => ({ default: module.Inbox })),
);
const Calendar = deferredModule<{}>('日历', () =>
  import('./Calendar').then(module => ({ default: module.Calendar })),
);
const Review = deferredModule<{}>('回顾', () =>
  import('./Review').then(module => ({ default: module.Review })),
);
const Settings = deferredModule<{}>('设置', () =>
  import('./Settings').then(module => ({ default: module.Settings })),
);
export const SearchResults = deferredModule<{ query: string }>('搜索', () =>
  import('./SearchResults').then(module => ({ default: module.SearchResults })),
);

/** Built-in screen identity, navigation and loading live together; domain commands remain in the service. */
export const modules = [
  { id: 'today', name: '今日', icon: symbols.today, View: Today },
  { id: 'inbox', name: '收件箱', icon: symbols.inbox, View: Inbox, preload: Inbox.preload },
  { id: 'projects', name: '任务', icon: symbols.tasks, View: Projects },
  { id: 'notes', name: '笔记', icon: symbols.note, View: Notes, preload: Notes.preload },
  {
    id: 'reminders',
    name: '提醒',
    icon: symbols.reminder,
    View: Reminders,
    preload: Reminders.preload,
  },
  { id: 'calendar', name: '日历', icon: symbols.event, View: Calendar, preload: Calendar.preload },
  { id: 'review', name: '回顾', icon: History20Regular, View: Review, preload: Review.preload },
  {
    id: 'settings',
    name: '设置',
    icon: Settings24Regular,
    View: Settings,
    preload: Settings.preload,
  },
] as const;
