import { describe, expect, it } from 'vitest';
import { buildAlterTableSql, buildCreateTableSql } from './ddl-builder.js';
import { translateMysqlError } from './error-translator.js';
import { MySQLAdapter } from './mysql-adapter.js';
import { abstractToMysqlType, mysqlToAbstractType } from './type-mapping.js';

describe('type-mapping', () => {
  it('maps abstract types to MySQL DDL types', () => {
    expect(abstractToMysqlType('short_text')).toBe('VARCHAR(255)');
    expect(abstractToMysqlType('number')).toBe('INT');
    expect(abstractToMysqlType('boolean')).toBe('TINYINT(1)');
    expect(abstractToMysqlType('datetime')).toBe('DATETIME');
  });

  it('maps MySQL raw types back to abstract types', () => {
    expect(mysqlToAbstractType('tinyint(1)')).toBe('boolean');
    expect(mysqlToAbstractType('int(11)')).toBe('number');
    expect(mysqlToAbstractType('decimal(10,2)')).toBe('decimal');
    expect(mysqlToAbstractType('varchar(100)')).toBe('short_text');
  });
});

describe('buildCreateTableSql', () => {
  it('builds full phpMyAdmin-style CREATE TABLE DDL with engine, attributes, indexes, and FK', () => {
    const ddl = buildCreateTableSql('toko', {
      name: 'orders',
      engine: 'InnoDB',
      collation: 'utf8mb4_unicode_ci',
      comment: 'Tabel pesanan',
      columns: [
        {
          name: 'id',
          abstractType: 'number',
          attribute: 'UNSIGNED',
          indexType: 'PRIMARY',
          isAutoIncrement: true,
        },
        {
          name: 'user_id',
          abstractType: 'number',
          attribute: 'UNSIGNED',
          indexType: 'INDEX',
          foreignKey: {
            referencedTable: 'users',
            referencedColumn: 'id',
            onDelete: 'CASCADE',
          },
        },
        {
          name: 'status',
          abstractType: 'short_text',
          rawTypeOverride: 'ENUM',
          lengthOrValues: "'pending','paid'",
          defaultType: 'USER_DEFINED',
          defaultValue: 'pending',
          comment: 'Status order',
        },
        {
          name: 'created_at',
          abstractType: 'datetime',
          defaultType: 'CURRENT_TIMESTAMP',
        },
      ],
    });

    expect(ddl).toContain('CREATE TABLE `toko`.`orders`');
    expect(ddl).toContain('`id` INT UNSIGNED NOT NULL AUTO_INCREMENT');
    expect(ddl).toContain('PRIMARY KEY (`id`)');
    expect(ddl).toContain('KEY `idx_user_id` (`user_id`)');
    expect(ddl).toContain("`status` ENUM('pending','paid') NOT NULL DEFAULT 'pending' COMMENT 'Status order'");
    expect(ddl).toContain('`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP');
    expect(ddl).toContain('FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE');
    expect(ddl).toContain("ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Tabel pesanan'");
  });

  it('rejects unsafe engine or collation identifiers', () => {
    expect(() =>
      buildCreateTableSql('toko', {
        name: 'test',
        engine: 'InnoDB; DROP TABLE users',
        columns: [{ name: 'id', abstractType: 'number' }],
      }),
    ).toThrow();
  });
});

describe('buildAlterTableSql', () => {
  it('builds ADD_COLUMN, MODIFY_COLUMN, DROP_COLUMN, and RENAME_TABLE SQL', () => {
    expect(
      buildAlterTableSql('toko', 'users', {
        action: 'ADD_COLUMN',
        position: 'LAST',
        afterColumn: 'nama',
        column: { name: 'telepon', abstractType: 'short_text', lengthOrValues: '20', nullable: true },
      }),
    ).toBe('ALTER TABLE `toko`.`users` ADD COLUMN `telepon` VARCHAR(20) NULL AFTER `nama`');

    expect(
      buildAlterTableSql('toko', 'users', {
        action: 'MODIFY_COLUMN',
        originalName: 'nama',
        column: { name: 'full_name', abstractType: 'short_text', lengthOrValues: '120', nullable: false },
      }),
    ).toBe('ALTER TABLE `toko`.`users` CHANGE COLUMN `nama` `full_name` VARCHAR(120) NOT NULL');

    expect(
      buildAlterTableSql('toko', 'users', { action: 'DROP_COLUMN', columnName: 'telepon' }),
    ).toBe('ALTER TABLE `toko`.`users` DROP COLUMN `telepon`');

    expect(
      buildAlterTableSql('toko', 'users', { action: 'RENAME_TABLE', newName: 'pelanggan' }),
    ).toBe('ALTER TABLE `toko`.`users` RENAME TO `toko`.`pelanggan`');

    expect(
      buildAlterTableSql('toko', 'orders', {
        action: 'ADD_FOREIGN_KEY',
        column: 'user_id',
        referencedTable: 'users',
        referencedColumn: 'id',
        onDelete: 'CASCADE',
        onUpdate: 'RESTRICT',
      }),
    ).toBe(
      'ALTER TABLE `toko`.`orders` ADD CONSTRAINT `fk_orders_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT',
    );

    expect(
      buildAlterTableSql('toko', 'orders', {
        action: 'DROP_FOREIGN_KEY',
        constraintName: 'fk_orders_user_id',
      }),
    ).toBe('ALTER TABLE `toko`.`orders` DROP FOREIGN KEY `fk_orders_user_id`');

    expect(
      buildAlterTableSql('toko', 'users', {
        action: 'MODIFY_COLUMN',
        originalName: 'email',
        position: 'AFTER',
        afterColumn: 'id',
        column: {
          name: 'email',
          abstractType: 'short_text',
          rawTypeOverride: 'VARCHAR',
          lengthOrValues: '191',
          attribute: 'BINARY',
          nullable: false,
          comment: 'Email user',
        },
      }),
    ).toBe(
      "ALTER TABLE `toko`.`users` MODIFY COLUMN `email` VARCHAR(191) BINARY NOT NULL COMMENT 'Email user' AFTER `id`",
    );

    expect(
      buildAlterTableSql('toko', 'users', {
        action: 'ADD_INDEX',
        column: 'email',
        indexType: 'UNIQUE',
      }),
    ).toBe('ALTER TABLE `toko`.`users` ADD UNIQUE KEY `uq_email` (`email`)');

    expect(
      buildAlterTableSql('toko', 'places', {
        action: 'ADD_INDEX',
        column: 'coords',
        indexType: 'SPATIAL',
      }),
    ).toBe('ALTER TABLE `toko`.`places` ADD SPATIAL KEY `sp_coords` (`coords`)');
  });
});

describe('translateMysqlError', () => {
  it('translates ER_DUP_ENTRY into friendly Indonesian message', () => {
    const err = translateMysqlError({
      code: 'ER_DUP_ENTRY',
      message: "Duplicate entry 'a@b.com' for key 'email'",
    });
    expect(err.code).toBe('ER_DUP_ENTRY');
    expect(err.message).toContain('duplikat');
    expect(err.suggestion.length).toBeGreaterThan(0);
  });

  it('handles unknown errors gracefully', () => {
    const err = translateMysqlError(new Error('weird failure'));
    expect(err.code).toBe('UNKNOWN');
    expect(err.rawMessage).toBe('weird failure');
  });
});

describe('MySQLAdapter database operations', () => {
  function createMockMysqlAdapter(handler: (sql: string) => unknown) {
    const adapter = new MySQLAdapter();
    const queries: string[] = [];
    const mockConn = {
      query: async (sql: string) => {
        queries.push(sql);
        return [handler(sql) ?? []];
      },
      release: () => {},
    };
    const mockPool = {
      query: async (sql: string) => {
        queries.push(sql);
        return [handler(sql) ?? []];
      },
      getConnection: async () => mockConn,
    };
    (adapter as unknown as { pool: unknown }).pool = mockPool;
    return { adapter, queries };
  }

  it('rejects destructive operations on system databases', async () => {
    const { adapter } = createMockMysqlAdapter(() => []);
    await expect(adapter.dropDatabase('mysql')).rejects.toThrow('Database sistem');
    await expect(adapter.renameDatabase('information_schema', 'foo')).rejects.toThrow('Database sistem');
    await expect(adapter.emptyDatabase('sys')).rejects.toThrow('Database sistem');
  });

  it('renames database atomically using RENAME TABLE and drops old db', async () => {
    const { adapter, queries } = createMockMysqlAdapter((sql) => {
      if (sql === 'SHOW DATABASES') return [{ Database: 'toko_lama' }];
      if (sql.includes('information_schema.SCHEMATA')) {
        return [{ charset: 'utf8mb4', collation: 'utf8mb4_unicode_ci' }];
      }
      if (sql.includes('information_schema.TABLES')) {
        return [
          { name: 'users', tableType: 'BASE TABLE' },
          { name: 'orders', tableType: 'BASE TABLE' },
        ];
      }
      return [];
    });

    await adapter.renameDatabase('toko_lama', 'toko_baru');
    expect(queries).toContain('SET FOREIGN_KEY_CHECKS=0');
    expect(queries.some((q) => q.includes('CREATE DATABASE `toko_baru`'))).toBe(true);
    expect(queries).toContain(
      'RENAME TABLE `toko_lama`.`users` TO `toko_baru`.`users`, `toko_lama`.`orders` TO `toko_baru`.`orders`',
    );
    expect(queries).toContain('DROP DATABASE `toko_lama`');
    expect(queries).toContain('SET FOREIGN_KEY_CHECKS=1');
  });

  it('copies database structure only or structure with data', async () => {
    const { adapter, queries } = createMockMysqlAdapter((sql) => {
      if (sql === 'SHOW DATABASES') return [{ Database: 'src_db' }];
      if (sql.includes('information_schema.SCHEMATA')) {
        return [{ charset: 'utf8mb4', collation: 'utf8mb4_unicode_ci' }];
      }
      if (sql.includes('information_schema.TABLES')) {
        return [{ name: 'items', tableType: 'BASE TABLE' }];
      }
      if (sql.startsWith('SHOW CREATE TABLE')) {
        return [{ 'Create Table': 'CREATE TABLE `items` (`id` INT PRIMARY KEY)' }];
      }
      return [];
    });

    await adapter.copyDatabase('src_db', {
      targetName: 'dst_struct',
      mode: 'STRUCTURE_ONLY',
      createTarget: true,
    });
    expect(queries.some((q) => q.includes('INSERT INTO `dst_struct`'))).toBe(false);

    queries.length = 0;
    await adapter.copyDatabase('src_db', {
      targetName: 'dst_full',
      mode: 'STRUCTURE_AND_DATA',
      createTarget: true,
    });
    expect(queries).toContain('INSERT INTO `dst_full`.`items` SELECT * FROM `src_db`.`items`');
  });

  it('truncates, empties, updates options, and runs maintenance', async () => {
    const { adapter, queries } = createMockMysqlAdapter((sql) => {
      if (sql.includes('information_schema.TABLES')) {
        return [{ name: 'users', tableType: 'BASE TABLE' }];
      }
      if (sql.startsWith('OPTIMIZE TABLE')) {
        return [{ Table: 'app.users', Msg_type: 'status', Msg_text: 'OK' }];
      }
      return [];
    });

    expect(await adapter.truncateDatabase('app')).toBe(1);
    expect(queries).toContain('TRUNCATE TABLE `app`.`users`');

    expect(await adapter.emptyDatabase('app')).toBe(1);
    expect(queries).toContain('DROP TABLE IF EXISTS `app`.`users`');

    await adapter.updateDatabaseOptions('app', { collation: 'utf8mb4_general_ci' });
    expect(queries).toContain(
      'ALTER DATABASE `app` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci',
    );

    const maint = await adapter.maintainDatabase('app', 'OPTIMIZE');
    expect(maint.details[0]).toContain('OK');
  });

  it('imports SQL statements on a single connection with FK checks toggled', async () => {
    const changeUserCalls: string[] = [];
    const adapter = new MySQLAdapter();
    const queries: string[] = [];
    const mockConn = {
      changeUser: async ({ database }: { database: string }) => {
        changeUserCalls.push(database);
      },
      query: async (sql: string) => {
        queries.push(sql);
        return [[]];
      },
      release: () => {},
    };
    (adapter as unknown as { pool: unknown }).pool = {
      getConnection: async () => mockConn,
    };

    const res = await adapter.importSql('toko', ['CREATE TABLE a (id INT)', 'INSERT INTO a VALUES (1)'], {
      disableForeignKeyChecks: true,
    });
    expect(changeUserCalls).toEqual(['toko']);
    expect(res.executed).toBe(2);
    expect(queries[0]).toBe('SET FOREIGN_KEY_CHECKS=0');
    expect(queries[queries.length - 1]).toBe('SET FOREIGN_KEY_CHECKS=1');
  });

  it('updates user password, lock state, and granular privileges safely', async () => {
    const adapter = new MySQLAdapter();
    const queries: string[] = [];
    (adapter as unknown as { pool: unknown }).pool = {
      query: async (sql: string) => {
        queries.push(sql);
        return [[]];
      },
    };

    await adapter.updateUser({
      username: 'dev',
      host: 'localhost',
      newPassword: 'secret',
      lockAccount: true,
      privileges: ['SELECT', 'INSERT', 'BOGUS_INJECTION'],
      database: 'app',
      table: 'orders',
    });

    expect(queries.some((q) => q.includes("ALTER USER 'dev'@'localhost' IDENTIFIED BY 'secret'"))).toBe(true);
    expect(queries.some((q) => q.includes("ALTER USER 'dev'@'localhost' ACCOUNT LOCK"))).toBe(true);
    expect(queries.some((q) => q.includes('GRANT SELECT, INSERT ON `app`.`orders`'))).toBe(true);
    expect(queries.some((q) => q.includes('BOGUS_INJECTION'))).toBe(false);
  });
});
