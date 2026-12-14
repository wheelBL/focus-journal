export const nowDoingTextLimit = 500;
export interface HandEntry {
  id: string;
  text: string;
}
export interface HandRemoval {
  entry: HandEntry;
  before: string | null;
  index: number;
  first: boolean;
}

export interface NowDoingList {
  entries: HandEntry[];
  firstId: string | null;
  formerTitles?: HandEntry[];
}

export type NowDoingChange =
  | { type: 'add'; text: string }
  | { type: 'edit'; id: string; text: string }
  | { type: 'remove'; id: string; retainTitle?: boolean }
  | { type: 'restore'; removal: HandRemoval }
  | { type: 'choose'; id: string };

export interface NowDoingBridge {
  read(): Promise<NowDoingList>;
  change(action: NowDoingChange): Promise<NowDoingList>;
}

export const emptyNowDoing = (): NowDoingList => ({ entries: [], firstId: null });

/** A receipt restores only this entry. Later edits and additions survive undo. */
export function handRemoval(list: NowDoingList, id: string): HandRemoval | null {
  const index = list.entries.findIndex(entry => entry.id === id);
  return index < 0
    ? null
    : {
        entry: { ...list.entries[index] },
        before: list.entries[index + 1]?.id ?? null,
        index,
        first: list.firstId === id,
      };
}

export function parseNowDoing(raw: string): NowDoingList {
  const value = JSON.parse(raw) as NowDoingList | null;
  if (!value || !Array.isArray(value.entries)) throw new Error('清单格式无效。');
  const ids = new Set<string>();
  for (const entry of value.entries) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !entry.id ||
      ids.has(entry.id) ||
      typeof entry.text !== 'string' ||
      !entry.text.trim() ||
      entry.text.length > nowDoingTextLimit
    ) {
      throw new Error('清单格式无效。');
    }
    ids.add(entry.id);
  }
  if (value.firstId !== null && !ids.has(value.firstId)) throw new Error('清单格式无效。');
  if (
    value.formerTitles !== undefined &&
    (!Array.isArray(value.formerTitles) ||
      value.formerTitles.length > 10000 ||
      value.formerTitles.some(
        entry =>
          !entry ||
          typeof entry.id !== 'string' ||
          typeof entry.text !== 'string' ||
          entry.text.length > nowDoingTextLimit,
      ))
  )
    throw Error('清单格式无效。');
  return value;
}

export function changeNowDoing(
  list: NowDoingList,
  action: NowDoingChange,
  newId: () => string,
): NowDoingList {
  switch (action?.type) {
    case 'add':
      return { ...list, entries: [...list.entries, { id: newId(), text: entryText(action.text) }] };
    case 'edit': {
      const text = entryText(action.text);
      return {
        ...list,
        entries: list.entries.map(entry => (entry.id === action.id ? { ...entry, text } : entry)),
      };
    }
    case 'remove': {
      const entry = list.entries.find(item => item.id === action.id);
      const history = list.formerTitles ?? [];
      return {
        ...list,
        entries: list.entries.filter(item => item.id !== action.id),
        firstId: list.firstId === action.id ? null : list.firstId,
        ...(action.retainTitle && entry
          ? { formerTitles: [...history.filter(item => item.id !== entry.id).slice(-9999), entry] }
          : {}),
      };
    }
    case 'restore': {
      const receipt = action.removal,
        id = receipt?.entry?.id;
      if (
        typeof id !== 'string' ||
        !id ||
        !Number.isSafeInteger(receipt.index) ||
        receipt.index < 0
      )
        throw new Error('无法恢复这条记录。');
      if (list.entries.some(entry => entry.id === id)) return list;
      const anchor = list.entries.findIndex(entry => entry.id === receipt.before);
      const entries = [...list.entries];
      entries.splice(anchor >= 0 ? anchor : Math.min(entries.length, receipt.index), 0, {
        id,
        text: entryText(receipt.entry.text),
      });
      return { ...list, entries, firstId: list.firstId ?? (receipt.first === true ? id : null) };
    }
    case 'choose':
      if (!list.entries.some(entry => entry.id === action.id)) return list;
      return { ...list, firstId: list.firstId === action.id ? null : action.id };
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
