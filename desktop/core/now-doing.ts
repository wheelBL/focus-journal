export const nowDoingTextLimit = 500;

export interface NowDoingList {
  entries: {id: string; text: string}[];
  firstId: string | null;
}

export type NowDoingChange =
  | {type: 'add'; text: string}
  | {type: 'edit'; id: string; text: string}
  | {type: 'remove'; id: string}
  | {type: 'choose'; id: string};

export interface NowDoingBridge {
  read(): Promise<NowDoingList>;
  change(action: NowDoingChange): Promise<NowDoingList>;
}

export const emptyNowDoing = (): NowDoingList => ({entries: [], firstId: null});

export function parseNowDoing(raw: string): NowDoingList {
  const value = JSON.parse(raw) as NowDoingList | null;
  if (!value || !Array.isArray(value.entries)) throw new Error('清单格式无效。');
  const ids = new Set<string>();
  for (const entry of value.entries) {
    if (!entry || typeof entry.id !== 'string' || !entry.id || ids.has(entry.id) ||
        typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > nowDoingTextLimit) {
      throw new Error('清单格式无效。');
    }
    ids.add(entry.id);
  }
  if (value.firstId !== null && !ids.has(value.firstId)) throw new Error('清单格式无效。');
  return value;
}

export function changeNowDoing(list: NowDoingList, action: NowDoingChange, newId: () => string): NowDoingList {
  switch (action?.type) {
    case 'add':
      return {...list, entries: [...list.entries, {id: newId(), text: entryText(action.text)}]};
    case 'edit': {
      const text = entryText(action.text);
      return {...list, entries: list.entries.map(entry => entry.id === action.id ? {...entry, text} : entry)};
    }
    case 'remove':
      return {entries: list.entries.filter(entry => entry.id !== action.id), firstId: list.firstId === action.id ? null : list.firstId};
    case 'choose':
      if (!list.entries.some(entry => entry.id === action.id)) return list;
      return {...list, firstId: list.firstId === action.id ? null : action.id};
    default:
      throw new Error('清单操作无效。');
  }
}

function entryText(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.trim().length > nowDoingTextLimit) {
    throw new Error(`请输入 1 至 ${nowDoingTextLimit} 个字符。`);
  }
  return input.trim();
}
