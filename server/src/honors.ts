import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type HonorPeriod = 'today' | 'week';
type Tier = { min: number; title: string };
const defaults = [
  { min: 0, title: '今天不上班？', key: 'focused' },
  { min: 1000, title: '直接耍起！', key: 'steady' },
  { min: 3000, title: '从容摸鱼', key: 'dedicated' },
  { min: 5000, title: '算个牛马', key: 'warrior' },
  { min: 7500, title: '资深牛马', key: 'intense' },
  { min: 10000, title: '牛马之王', key: 'king' },
];
const forbidden = /[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/u;
export function defaultTiers(period: HonorPeriod): Tier[] {
  return defaults.map(({ min, title }) => ({ min: period === 'week' ? min * 7 : min, title }));
}
export function validTiers(value: unknown, period: HonorPeriod): value is Tier[] {
  const max = period === 'week' ? 70_000_000 : 10_000_000;
  return Array.isArray(value) && value.length > 0 && value.length <= 32 && value.every((row, i) =>
    row && Object.keys(row).length === 2 && Number.isSafeInteger(row.min) && row.min <= max &&
    (i === 0 ? row.min === 0 : row.min > value[i - 1].min) && typeof row.title === 'string' &&
    row.title === row.title.trim() && row.title.length > 0 && row.title.length <= 40 && !forbidden.test(row.title));
}
export function publicTiers(tiers: Tier[]) {
  return tiers.map(row => ({ ...row, key: defaults.find(item => item.title === row.title)?.key }));
}
export class HonorStore {
  private readonly writing = new Set<HonorPeriod>();
  constructor(private readonly directory: string, private readonly warn: (message: string) => void = () => {}) {}
  async get(period: HonorPeriod) {
    let tiers: Tier[];
    try {
      const value: unknown = JSON.parse(await readFile(join(this.directory, period + '.json'), 'utf8'));
      if (!validTiers(value, period)) throw new Error('Invalid stored honor rules');
      tiers = value;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        tiers = defaultTiers(period);
      } else {
        // Quarantine the unreadable file so the admin page keeps working and can save again.
        const bad = join(this.directory, `${period}.invalid-${Date.now()}.json`);
        await rename(join(this.directory, period + '.json'), bad).catch(() => {});
        this.warn(`Stored honor rules for ${period} were unreadable and were moved aside: ${bad}`);
        tiers = defaultTiers(period);
      }
    }
    const revision = createHash('sha256').update(JSON.stringify(tiers)).digest('hex');
    return { tiers, revision };
  }
  async save(period: HonorPeriod, tiers: Tier[], revision: string) {
    if (this.writing.has(period)) return null;
    this.writing.add(period);
    const temp = join(this.directory, randomUUID() + '.tmp');
    try {
      if ((await this.get(period)).revision !== revision) return null;
      await mkdir(this.directory, { recursive: true });
      try {
        await writeFile(temp, JSON.stringify(tiers), { flag: 'wx' });
        await rename(temp, join(this.directory, period + '.json'));
      } catch (error) {
        await rm(temp, { force: true }).catch(() => {});
        throw error;
      }
      return await this.get(period);
    } finally {
      this.writing.delete(period);
    }
  }
}
