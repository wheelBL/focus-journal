import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {changeNowDoing, emptyNowDoing, parseNowDoing, type NowDoingChange} from '../core/now-doing';
import {atomicWrite} from './sync-storage';

export class NowDoingStore {
  constructor(private file: string) {}

  read() {
    try {
      return parseNowDoing(readFileSync(this.file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyNowDoing();
      throw new Error('暂时无法读取「正在做」清单。');
    }
  }

  change(action: NowDoingChange) {
    const current = this.read();
    const next = changeNowDoing(current, action, randomUUID);
    if (next !== current) {
      try {
        atomicWrite(this.file, JSON.stringify(next));
      } catch {
        throw new Error('清单未保存，请重试。');
      }
    }
    return next;
  }
}
