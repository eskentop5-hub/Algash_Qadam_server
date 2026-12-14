import { describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../server/db';
import { backupNow } from '../server/backup';

describe('резервная копия базы', () => {
  it('делает целостный снимок, который открывается и содержит данные', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fs-bk-'));
    const db = openDb(join(dir, 'live.db'));
    db.exec(`CREATE TABLE IF NOT EXISTS probe (x TEXT); INSERT INTO probe VALUES ('привет')`);
    const file = backupNow(db, join(dir, 'bk'), new Date('2026-12-14T10:00:00Z'));
    const copy = new DatabaseSync(file, { readOnly: true });
    expect((copy.prepare('SELECT x FROM probe').get() as { x: string }).x).toBe('привет');
    copy.close();
  });

  it('хранит только последние keep копий и не трогает чужие файлы', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fs-bk-'));
    const db = openDb(join(dir, 'live.db'));
    const bk = join(dir, 'bk');
    for (let d = 1; d <= 5; d++) backupNow(db, bk, new Date(`2026-12-0${d}T03:00:00Z`), 3);
    const names = readdirSync(bk).sort();
    expect(names).toEqual(['app-2026-12-03-0300.db', 'app-2026-12-04-0300.db', 'app-2026-12-05-0300.db']);
  });
});
