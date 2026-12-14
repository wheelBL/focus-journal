import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  changeNowDoing,
  emptyNowDoing,
  parseNowDoing,
  type NowDoingChange,
  type NowDoingList,
} from '../core/now-doing';
import { atomicWrite } from './sync-storage';

export class NowDoingStore {
  private cached: NowDoingList | null = null;
  constructor(private file: string) {}

  read() {
    if (this.cached) return this.cached;
    try {
      this.cached = parseNowDoing(readFileSync(this.file, 'utf8'));
      return this.cached;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cached = emptyNowDoing();
        return this.cached;
      }
      throw new Error('暂时无法读取手头清单。');
    }
  }

  change(action: NowDoingChange) {
    const current = this.read();
    const next = changeNowDoing(current, action, randomUUID);
    if (next !== current) {
      try {
        atomicWrite(this.file, JSON.stringify(next));
        this.cached = next;
      } catch {
        throw new Error('清单未保存，请重试。');
      }
    }
    return next;
  }
}
