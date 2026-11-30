import { describe, expect, it } from 'vitest';
import {
  analyzeSqlRisk,
  assertSafeFkAction,
  assertSafeMaintenanceAction,
  assertValidDatabaseName,
  buildParameterizedWhere,
  isSystemDatabase,
  validateColumnTypeExpression,
  validateTableScopedSql,
} from './safeguard.js';
import { diffDatabaseSchemas } from './schema-diff.js';
import { formatSql, splitSqlStatements } from './sql-splitter.js';
import { generateDummyRows } from './seeder.js';
import { getAbstractTypeLabel, isPasswordColumnName } from './type-mapper.js';

describe('analyzeSqlRisk', () => {
  it('flags DROP and TRUNCATE as destructive', () => {
    expect(analyzeSqlRisk('DROP TABLE users').isDestructive).toBe(true);
    expect(analyzeSqlRisk('TRUNCATE TABLE orders').isDestructive).toBe(true);
  });

  it('flags DELETE and UPDATE without WHERE', () => {
    expect(analyzeSqlRisk('DELETE FROM users').isDestructive).toBe(true);
    expect(analyzeSqlRisk('UPDATE users SET active = 0').isDestructive).toBe(true);
  });

  it('allows DELETE and UPDATE with WHERE', () => {
    expect(analyzeSqlRisk('DELETE FROM users WHERE id = 1').isDestructive).toBe(false);
    expect(analyzeSqlRisk('UPDATE users SET active = 0 WHERE id = 1').isDestructive).toBe(false);
  });

  it('ignores keywords inside string literals or comments', () => {
    const sql = "SELECT * FROM logs WHERE message = 'DROP TABLE' -- DELETE FROM users";
    expect(analyzeSqlRisk(sql).isDestructive).toBe(false);
  });
});

describe('validateTableScopedSql', () => {
  it('allows single-table SELECT, INSERT, UPDATE, DELETE, and DESCRIBE on allowedTable', () => {
    expect(validateTableScopedSql('SELECT * FROM `users` LIMIT 10;', 'users').ok).toBe(true);
    expect(validateTableScopedSql('INSERT INTO "users" (nama) VALUES (\'Budi\')', 'users').ok).toBe(true);
    expect(validateTableScopedSql('UPDATE users SET nama = \'A\' WHERE id = 1', 'users').ok).toBe(true);
    expect(validateTableScopedSql('DELETE FROM users WHERE id = 1', 'users').ok).toBe(true);
    expect(validateTableScopedSql('DESCRIBE users', 'users').ok).toBe(true);
  });

  it('blocks access to other tables, JOINs, subqueries, and database-level commands', () => {
    expect(validateTableScopedSql('SELECT * FROM orders', 'users').ok).toBe(false);
    expect(validateTableScopedSql('SELECT * FROM users JOIN orders ON users.id = orders.user_id', 'users').ok).toBe(false);
    expect(validateTableScopedSql('SELECT * FROM mysql.users', 'users').ok).toBe(false);
    expect(validateTableScopedSql('SHOW TABLES', 'users').ok).toBe(false);
    expect(validateTableScopedSql('DROP TABLE users', 'users').ok).toBe(false);
    expect(validateTableScopedSql('SELECT * FROM users; SELECT * FROM orders;', 'users').ok).toBe(false);
  });
});

describe('getAbstractTypeLabel', () => {
  it('returns standard data type labels', () => {
    expect(getAbstractTypeLabel('short_text')).toBe('String (VARCHAR)');
    expect(getAbstractTypeLabel('boolean')).toBe('Boolean (TRUE/FALSE)');
  });
});

describe('isPasswordColumnName', () => {
  it('detects common password-like column names', () => {
    expect(isPasswordColumnName('password')).toBe(true);
    expect(isPasswordColumnName('pass')).toBe(true);
    expect(isPasswordColumnName('user_password')).toBe(true);
    expect(isPasswordColumnName('kata_sandi')).toBe(true);
    expect(isPasswordColumnName('username')).toBe(false);
    expect(isPasswordColumnName('email')).toBe(false);
  });
});

describe('generateDummyRows', () => {
  it('generates dummy rows skipping auto_increment and honoring FK options', () => {
    const rows = generateDummyRows(
      {
        database: 'toko',
        table: 'orders',
        primaryKeys: ['id'],
        columns: [
          {
            name: 'id',
            rawType: 'int',
            abstractType: 'number',
            nullable: false,
            isPrimaryKey: true,
            isAutoIncrement: true,
            isUnique: true,
            defaultValue: null,
          },
          {
            name: 'user_id',
            rawType: 'int',
            abstractType: 'number',
            nullable: false,
            isPrimaryKey: false,
            isAutoIncrement: false,
            isUnique: false,
            defaultValue: null,
          },
          {
            name: 'email',
            rawType: 'varchar(255)',
            abstractType: 'short_text',
            nullable: false,
            isPrimaryKey: false,
            isAutoIncrement: false,
            isUnique: false,
            defaultValue: null,
          },
        ],
      },
      3,
      { user_id: [101, 102] },
    );

    expect(rows).toHaveLength(3);
    expect(rows[0].id).toBeUndefined();
    expect([101, 102]).toContain(rows[0].user_id);
    expect(String(rows[0].email)).toContain('@contoh.id');
  });

  it('generates realistic age, gender, password, and ENUM values', () => {
    const rows = generateDummyRows(
      {
        database: 'app',
        table: 'users',
        primaryKeys: ['id'],
        columns: [
          {
            name: 'umur',
            rawType: 'int',
            abstractType: 'number',
            nullable: false,
            isPrimaryKey: false,
            isAutoIncrement: false,
            isUnique: false,
            defaultValue: null,
          },
          {
            name: 'jenis_kelamin',
            rawType: "enum('Laki-laki','Perempuan')",
            abstractType: 'short_text',
            nullable: false,
            isPrimaryKey: false,
            isAutoIncrement: false,
            isUnique: false,
            defaultValue: null,
          },
          {
            name: 'password',
            rawType: 'varchar(255)',
            abstractType: 'short_text',
            nullable: false,
            isPrimaryKey: false,
            isAutoIncrement: false,
            isUnique: false,
            defaultValue: null,
          },
        ],
      },
      2,
      undefined,
      100,
    );

    expect(Number(rows[0].umur)).toBeGreaterThanOrEqual(18);
    expect(Number(rows[0].umur)).toBeLessThanOrEqual(55);
    expect(['Laki-laki', 'Perempuan']).toContain(rows[0].jenis_kelamin);
    expect(String(rows[0].password)).toContain('SandiDemo#');
  });
});

describe('database safeguard helpers', () => {
  it('identifies protected system databases per engine', () => {
    expect(isSystemDatabase('mysql', 'mysql')).toBe(true);
    expect(isSystemDatabase('mysql', 'INFORMATION_SCHEMA')).toBe(true);
    expect(isSystemDatabase('mysql', 'toko')).toBe(false);
    expect(isSystemDatabase('postgres', 'postgres')).toBe(true);
    expect(isSystemDatabase('postgres', 'app_db')).toBe(false);
    expect(isSystemDatabase('sqlite', 'main')).toBe(true);
  });

  it('validates and trims database names', () => {
    expect(assertValidDatabaseName('  toko_baru  ')).toBe('toko_baru');
    expect(() => assertValidDatabaseName('   ')).toThrow();
    expect(() => assertValidDatabaseName('bad\nname')).toThrow();
  });
});

describe('splitSqlStatements', () => {
  it('splits statements while preserving semicolons inside quotes, comments, and dollar quotes', () => {
    const sql = `
      -- Header comment; ignored
      /* Block comment;
         also ignored */
      CREATE TABLE notes (id INT, body TEXT);
      INSERT INTO notes VALUES (1, 'hello; world -- not comment');
      INSERT INTO notes VALUES (2, $$semi;colon\nline$$);
      # MySQL hash comment; ignored
      INSERT INTO notes VALUES (3, 'escaped \\'quote\\'; end');
    `;
    const stmts = splitSqlStatements(sql);
    expect(stmts).toHaveLength(4);
    expect(stmts[0]).toBe('CREATE TABLE notes (id INT, body TEXT)');
    expect(stmts[1]).toContain("'hello; world -- not comment'");
    expect(stmts[2]).toContain("$$semi;colon\nline$$");
    expect(stmts[3]).toContain("'escaped \\'quote\\'; end'");
  });

  it('supports DELIMITER directives', () => {
    const sql = `
      DELIMITER ;;
      CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END;;
      DELIMITER ;
      SELECT 3;
    `;
    const stmts = splitSqlStatements(sql);
    expect(stmts).toEqual([
      'CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END',
      'SELECT 3',
    ]);
  });
});

describe('formatSql & diffDatabaseSchemas', () => {
  it('formats SQL clauses neatly without altering string literals', () => {
    const formatted = formatSql("select id, nama from users where status = 'from where' and active = 1 limit 10");
    expect(formatted).toContain('SELECT id, nama\nFROM users\nWHERE status = \'from where\'');
    expect(formatted).toContain('\nLIMIT 10;');
  });

  it('diffs source vs target database schemas and emits migration SQL', () => {
    const diff = diffDatabaseSchemas(
      {
        database: 'dev',
        relations: [],
        schemas: [
          {
            database: 'dev',
            table: 'users',
            primaryKeys: ['id'],
            columns: [
              {
                name: 'id',
                rawType: 'int',
                abstractType: 'number',
                nullable: false,
                isPrimaryKey: true,
                isAutoIncrement: true,
                isUnique: true,
                defaultValue: null,
              },
              {
                name: 'email',
                rawType: 'varchar(255)',
                abstractType: 'short_text',
                nullable: false,
                isPrimaryKey: false,
                isAutoIncrement: false,
                isUnique: true,
                defaultValue: null,
              },
            ],
          },
          {
            database: 'dev',
            table: 'posts',
            primaryKeys: ['id'],
            columns: [
              {
                name: 'id',
                rawType: 'int',
                abstractType: 'number',
                nullable: false,
                isPrimaryKey: true,
                isAutoIncrement: true,
                isUnique: true,
                defaultValue: null,
              },
            ],
          },
        ],
      },
      {
        database: 'prod',
        relations: [],
        schemas: [
          {
            database: 'prod',
            table: 'users',
            primaryKeys: ['id'],
            columns: [
              {
                name: 'id',
                rawType: 'int',
                abstractType: 'number',
                nullable: false,
                isPrimaryKey: true,
                isAutoIncrement: true,
                isUnique: true,
                defaultValue: null,
              },
              {
                name: 'legacy_col',
                rawType: 'varchar(50)',
                abstractType: 'short_text',
                nullable: true,
                isPrimaryKey: false,
                isAutoIncrement: false,
                isUnique: false,
                defaultValue: null,
              },
            ],
          },
        ],
      },
      'mysql',
    );
    expect(diff.items.map((i) => i.kind)).toEqual(['ADD_COLUMN', 'DROP_COLUMN', 'ADD_TABLE']);
    expect(diff.migrationSql).toContain('ALTER TABLE `users` ADD COLUMN `email`');
    expect(diff.migrationSql).toContain('ALTER TABLE `users` DROP COLUMN `legacy_col`');
    expect(diff.migrationSql).toContain('CREATE TABLE `posts`');
  });
});

describe('SQL expression & filter security validators', () => {
  it('validates column type expressions and rejects SQL injection attempts', () => {
    expect(validateColumnTypeExpression('varchar(120)')).toEqual({ explicitType: 'VARCHAR(120)' });
    expect(validateColumnTypeExpression('int', '11')).toEqual({
      baseType: 'INT',
      lengthOrValues: '11',
    });
    expect(() => validateColumnTypeExpression('INT); DROP TABLE users; --')).toThrow();
    expect(() => validateColumnTypeExpression('varchar', '10); DROP TABLE users')).toThrow();
  });

  it('validates FK actions and maintenance verbs', () => {
    expect(assertSafeFkAction('CASCADE')).toBe('CASCADE');
    expect(() => assertSafeFkAction('CASCADE; DROP TABLE x' as never)).toThrow();
    expect(assertSafeMaintenanceAction('ANALYZE', ['ANALYZE', 'VACUUM'], 'nope')).toBe('ANALYZE');
    expect(() =>
      assertSafeMaintenanceAction('DROP TABLE users' as never, ['ANALYZE', 'VACUUM'], 'Dilarang'),
    ).toThrow('Dilarang');
  });

  it('builds parameterized WHERE clauses safely and rejects unknown operators', () => {
    const built = buildParameterizedWhere(
      [
        { column: 'name', operator: 'contains', value: 'kopi' },
        { column: 'price', operator: 'between', value: '1000,5000' },
        { column: 'status', operator: 'in', value: 'a,b' },
      ],
      {
        escapeId: (id) => `"${id}"`,
        placeholder: (i) => `$${i}`,
        containsExpr: (c, p) => `${c} ILIKE ${p}`,
      },
    );
    expect(built.sql).toBe('WHERE "name" ILIKE $1 AND "price" BETWEEN $2 AND $3 AND "status" IN ($4, $5)');
    expect(built.params).toEqual(['%kopi%', '1000', '5000', 'a', 'b']);

    expect(() =>
      buildParameterizedWhere(
        [{ column: 'id', operator: 'OR 1=1' as never, value: '1' }],
        {
          escapeId: (id) => `"${id}"`,
          placeholder: () => '?',
          containsExpr: (c, p) => `${c} LIKE ${p}`,
        },
      ),
    ).toThrow();
  });
});
