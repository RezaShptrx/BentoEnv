import { describe, expect, it } from 'vitest';
import { SQLiteAdapter } from './sqlite-adapter.js';

describe('SQLiteAdapter end-to-end (:memory:)', () => {
  it('connects, creates tables, inserts/queries rows, and exports SQL', async () => {
    const adapter = new SQLiteAdapter();
    await adapter.connect({
      id: 'mem',
      name: 'Memory',
      engine: 'sqlite',
      host: '',
      port: 0,
      user: '',
      password: '',
      filePath: ':memory:',
    });

    await adapter.createTable('main', {
      name: 'produk',
      columns: [
        { name: 'id', abstractType: 'number', isPrimaryKey: true, isAutoIncrement: true },
        { name: 'nama', abstractType: 'short_text', nullable: false },
      ],
    });

    await adapter.insertRow('main', 'produk', { nama: 'Kopi Tubruk' });
    const res = await adapter.getRows('main', 'produk', { page: 1, pageSize: 10 });
    expect(res.total).toBe(1);
    expect(res.rows[0].nama).toBe('Kopi Tubruk');

    const dump = await adapter.exportDatabaseSql('main');
    expect(dump).toContain('CREATE TABLE');
    expect(dump).toContain('Kopi Tubruk');

    const info = await adapter.getDatabaseInfo('main');
    expect(info.name).toBe('main');
    expect(info.tableCount).toBe(1);
    expect(info.totalRowsEstimate).toBe(1);

    const check = await adapter.maintainDatabase('main', 'CHECK');
    expect(check.details[0]).toContain('ok');

    const truncated = await adapter.truncateDatabase('main');
    expect(truncated).toBe(1);
    expect((await adapter.getRows('main', 'produk', { page: 1, pageSize: 10 })).total).toBe(0);

    const dropped = await adapter.emptyDatabase('main');
    expect(dropped).toBe(1);
    expect(await adapter.listTables()).toHaveLength(0);

    const importRes = await adapter.importSql(
      'main',
      [
        'CREATE TABLE kategori (id INTEGER PRIMARY KEY, nama TEXT NOT NULL)',
        "INSERT INTO kategori (nama) VALUES ('Minuman; Dingin')",
        'INSERT INTO tabel_tidak_ada VALUES (1)',
      ],
      { disableForeignKeyChecks: true, continueOnError: true },
    );
    expect(importRes.executed).toBe(2);
    expect(importRes.failed).toBe(1);
    expect(importRes.errors[0].statementIndex).toBe(3);
    const importedRows = await adapter.getRows('main', 'kategori', { page: 1, pageSize: 10 });
    expect(importedRows.rows[0].nama).toBe('Minuman; Dingin');

    await adapter.createCompositeIndex('main', 'kategori', {
      indexName: 'idx_kat_nama',
      columns: ['nama'],
      indexType: 'UNIQUE',
    });
    const indexes = await adapter.getTableIndexes('main', 'kategori');
    expect(indexes.some((i) => i.name === 'idx_kat_nama' && i.unique)).toBe(true);

    await adapter.copyTable('main', 'kategori', {
      targetName: 'kategori_backup',
      mode: 'STRUCTURE_AND_DATA',
    });
    expect((await adapter.getRows('main', 'kategori_backup', { page: 1, pageSize: 10 })).total).toBe(1);

    await adapter.createView('main', 'v_kategori', 'SELECT id, nama FROM kategori');
    const objects = await adapter.listDatabaseObjects();
    expect(objects.views.some((v) => v.name === 'v_kategori')).toBe(true);

    const searchRes = await adapter.searchDatabase('main', 'Minuman');
    expect(searchRes.length).toBeGreaterThanOrEqual(1);
    expect(searchRes[0].matchedColumns).toContain('nama');

    const filtered = await adapter.getRows('main', 'kategori', {
      page: 1,
      pageSize: 10,
      filters: [{ column: 'nama', operator: 'is_not_null', value: '' }],
    });
    expect(filtered.total).toBe(1);

    await adapter.truncateTable('main', 'kategori_backup');
    expect((await adapter.getRows('main', 'kategori_backup', { page: 1, pageSize: 10 })).total).toBe(0);

    await adapter.dropView('main', 'v_kategori');
    expect((await adapter.listDatabaseObjects()).views).toHaveLength(0);

    const preview = await adapter.findAndReplace('main', 'kategori', {
      column: 'nama',
      find: 'Dingin',
      replace: 'Segar',
      previewOnly: true,
    });
    expect(preview.matched).toBe(1);
    expect(preview.updated).toBe(0);

    const replaced = await adapter.findAndReplace('main', 'kategori', {
      column: 'nama',
      find: 'Dingin',
      replace: 'Segar',
      previewOnly: false,
    });
    expect(replaced.updated).toBe(1);
    const afterFr = await adapter.getRows('main', 'kategori', { page: 1, pageSize: 10 });
    expect(afterFr.rows[0].nama).toBe('Minuman; Segar');

    await adapter.createTrigger('main', {
      name: 'trg_kat_noop',
      table: 'kategori',
      timing: 'AFTER',
      event: 'INSERT',
      body: 'SELECT 1;',
    });
    expect((await adapter.listDatabaseObjects()).triggers.some((t) => t.name === 'trg_kat_noop')).toBe(true);

    const vars = await adapter.getServerVariables();
    expect(vars.length).toBeGreaterThan(0);

    await expect(adapter.renameDatabase('main', 'other')).rejects.toThrow();
    await expect(adapter.copyDatabase('main', { targetName: 'copy', mode: 'STRUCTURE_AND_DATA' })).rejects.toThrow();
    await expect(adapter.dropDatabase('main')).rejects.toThrow();
    await expect(adapter.maintainDatabase('main', 'DROP TABLE kategori' as never)).rejects.toThrow();
    await expect(
      adapter.createTable('main', {
        name: 'evil',
        columns: [{ name: 'id', abstractType: 'number', rawTypeOverride: 'INT); DROP TABLE kategori; --' }],
      }),
    ).rejects.toThrow();

    await adapter.disconnect();
  });
});
