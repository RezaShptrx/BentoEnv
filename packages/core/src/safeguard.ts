import type {
  DatabaseMaintenanceAction,
  EngineType,
  FilterCondition,
  ForeignKeyAction,
  SqlRiskReport,
} from './types.js';

const SYSTEM_DATABASES: Record<EngineType, ReadonlySet<string>> = {
  mysql: new Set(['information_schema', 'performance_schema', 'mysql', 'sys']),
  postgres: new Set(['postgres', 'template0', 'template1']),
  sqlite: new Set(['main']),
  redis: new Set<string>(),
};

const BASE_SQL_TYPE_RE = /^[A-Za-z]+(\s+[A-Za-z]+)?$/;
const LENGTH_VALUES_RE = /^[0-9,\s'A-Za-z0-9_.-]+$/;
const ALLOWED_FK_ACTIONS = new Set<ForeignKeyAction>(['RESTRICT', 'CASCADE', 'SET NULL', 'NO ACTION']);

export function validateColumnTypeExpression(
  rawTypeOverride?: string,
  lengthOrValues?: string,
): { baseType?: string; explicitType?: string; lengthOrValues?: string } {
  const raw = rawTypeOverride?.trim();
  const len = lengthOrValues?.trim();
  if (len && !LENGTH_VALUES_RE.test(len)) {
    throw new Error(`Panjang/nilai kolom "${len}" tidak valid.`);
  }
  if (!raw) {
    return { lengthOrValues: len || undefined };
  }
  const parenMatch = raw.match(/^([A-Za-z]+)\s*\(([^)]+)\)$/);
  if (parenMatch) {
    const inner = parenMatch[2].trim();
    if (!LENGTH_VALUES_RE.test(inner)) {
      throw new Error(`Panjang/nilai tipe "${raw}" tidak valid.`);
    }
    return { explicitType: `${parenMatch[1].toUpperCase()}(${inner})` };
  }
  if (!BASE_SQL_TYPE_RE.test(raw)) {
    throw new Error(`Tipe SQL "${raw}" tidak valid.`);
  }
  return {
    baseType: raw.toUpperCase(),
    lengthOrValues: len || undefined,
  };
}

export function assertSafeFkAction(
  action: ForeignKeyAction | undefined,
  fallback: ForeignKeyAction = 'RESTRICT',
): ForeignKeyAction {
  if (!action) return fallback;
  if (!ALLOWED_FK_ACTIONS.has(action)) {
    throw new Error(`Aksi Foreign Key "${String(action)}" tidak valid.`);
  }
  return action;
}

export function assertSafeMaintenanceAction(
  action: string,
  allowed: readonly DatabaseMaintenanceAction[],
  unsupportedMessage: string,
): DatabaseMaintenanceAction {
  if (!allowed.includes(action as DatabaseMaintenanceAction)) {
    throw new Error(unsupportedMessage);
  }
  return action as DatabaseMaintenanceAction;
}

const COMPARE_OP_MAP: Record<string, string> = {
  eq: '=',
  neq: '!=',
  gt: '>',
  lt: '<',
  gte: '>=',
  lte: '<=',
};

export function buildParameterizedWhere(
  filters: FilterCondition[] | undefined,
  opts: {
    escapeId: (id: string) => string;
    placeholder: (index1Based: number) => string;
    containsExpr: (colRef: string, paramPlaceholder: string) => string;
    inColExpr?: (colRef: string) => string;
  },
): { sql: string; params: string[] } {
  if (!filters || filters.length === 0) return { sql: '', params: [] };
  const clauses: string[] = [];
  const params: string[] = [];

  for (const f of filters) {
    if (!f.column) continue;
    const colRef = opts.escapeId(f.column);
    if (f.operator === 'is_null') {
      clauses.push(`${colRef} IS NULL`);
      continue;
    }
    if (f.operator === 'is_not_null') {
      clauses.push(`${colRef} IS NOT NULL`);
      continue;
    }
    if (f.operator === 'in') {
      const items = String(f.value ?? '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      if (items.length > 0) {
        const placeholders = items
          .map((item) => {
            params.push(item);
            return opts.placeholder(params.length);
          })
          .join(', ');
        const targetCol = opts.inColExpr ? opts.inColExpr(colRef) : colRef;
        clauses.push(`${targetCol} IN (${placeholders})`);
      }
      continue;
    }
    if (f.operator === 'between') {
      const parts = String(f.value ?? '')
        .split(/,|\.\./)
        .map((v) => v.trim());
      if (parts.length >= 2 && parts[0] !== '' && parts[1] !== '') {
        params.push(parts[0]);
        const p1 = opts.placeholder(params.length);
        params.push(parts[1]);
        const p2 = opts.placeholder(params.length);
        clauses.push(`${colRef} BETWEEN ${p1} AND ${p2}`);
      }
      continue;
    }
    if (f.operator === 'contains') {
      params.push(`%${String(f.value ?? '')}%`);
      clauses.push(opts.containsExpr(colRef, opts.placeholder(params.length)));
      continue;
    }
    const sqlOp = COMPARE_OP_MAP[f.operator];
    if (!sqlOp) {
      throw new Error(`Operator filter "${String(f.operator)}" tidak valid.`);
    }
    params.push(String(f.value ?? ''));
    clauses.push(`${colRef} ${sqlOp} ${opts.placeholder(params.length)}`);
  }

  return clauses.length > 0
    ? { sql: `WHERE ${clauses.join(' AND ')}`, params }
    : { sql: '', params: [] };
}

export function isSystemDatabase(engine: EngineType, name: string): boolean {
  return SYSTEM_DATABASES[engine].has(name.trim().toLowerCase());
}

export function assertValidDatabaseName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Nama database tidak boleh kosong.');
  }
  if (/[\0\r\n]/.test(trimmed)) {
    throw new Error('Nama database mengandung karakter yang tidak valid.');
  }
  return trimmed;
}

function stripCommentsAndStrings(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""');
}

function stripCommentsAndSingleQuotes(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");
}

function normalizeTableToken(raw: string): string {
  return raw.trim().replace(/^[`"]|[`"]$/g, '');
}

export function validateTableScopedSql(
  sql: string,
  allowedTable: string,
): { ok: boolean; reason?: string } {
  const cleaned = stripCommentsAndSingleQuotes(sql).trim();
  if (!cleaned) {
    return { ok: false, reason: 'Query SQL masih kosong.' };
  }

  const statements = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  if (statements.length !== 1) {
    return {
      ok: false,
      reason: 'SQL Tabel hanya boleh menjalankan 1 perintah sekaligus untuk tabel aktif.',
    };
  }

  const stmt = statements[0];
  const target = allowedTable.trim().toLowerCase();

  if (/\bJOIN\b/i.test(stmt) || /\bUNION\b/i.test(stmt) || /\(\s*SELECT\b/i.test(stmt)) {
    return {
      ok: false,
      reason: `SQL Tabel tidak boleh menggabungkan atau mengakses tabel lain. Gunakan tab "SQL Database" untuk JOIN atau subquery.`,
    };
  }

  let matchedTable: string | null = null;

  if (/^\s*(?:SELECT|WITH)\b/i.test(stmt)) {
    if (/\bFROM\s+[^\s,]+\s*,/i.test(stmt)) {
      return {
        ok: false,
        reason: `SQL Tabel hanya boleh membaca dari tabel "${allowedTable}".`,
      };
    }
    const m = stmt.match(/\bFROM\s+([`"]?[A-Za-z0-9_.\-`"]+)/i);
    matchedTable = m ? normalizeTableToken(m[1]) : null;
  } else if (/^\s*INSERT\b/i.test(stmt)) {
    const m = stmt.match(/^\s*INSERT\s+(?:IGNORE\s+)?INTO\s+([`"]?[A-Za-z0-9_.\-`"]+)/i);
    matchedTable = m ? normalizeTableToken(m[1]) : null;
  } else if (/^\s*UPDATE\b/i.test(stmt)) {
    const m = stmt.match(/^\s*UPDATE\s+([`"]?[A-Za-z0-9_.\-`"]+)/i);
    matchedTable = m ? normalizeTableToken(m[1]) : null;
  } else if (/^\s*DELETE\b/i.test(stmt)) {
    const m = stmt.match(/^\s*DELETE\s+FROM\s+([`"]?[A-Za-z0-9_.\-`"]+)/i);
    matchedTable = m ? normalizeTableToken(m[1]) : null;
  } else if (/^\s*(?:DESCRIBE|DESC)\b/i.test(stmt)) {
    const m = stmt.match(/^\s*(?:DESCRIBE|DESC)\s+([`"]?[A-Za-z0-9_.\-`"]+)/i);
    matchedTable = m ? normalizeTableToken(m[1]) : null;
  } else {
    return {
      ok: false,
      reason: `Perintah ini hanya tersedia di tab "SQL Database". SQL Tabel hanya untuk SELECT, INSERT, UPDATE, DELETE, dan DESCRIBE pada "${allowedTable}".`,
    };
  }

  if (!matchedTable || matchedTable.includes('.') || matchedTable.toLowerCase() !== target) {
    return {
      ok: false,
      reason: `SQL Tabel hanya boleh mengakses tabel "${allowedTable}". Gunakan tab "SQL Database" untuk mengakses tabel lain.`,
    };
  }

  return { ok: true };
}

export function analyzeSqlRisk(sql: string): SqlRiskReport {
  const cleaned = stripCommentsAndStrings(sql);
  const statements = cleaned
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const reasons: string[] = [];

  for (const stmt of statements) {
    if (/^\s*DROP\s+/i.test(stmt)) {
      reasons.push('Perintah DROP akan menghapus struktur tabel/database secara permanen.');
    }
    if (/^\s*TRUNCATE\s+/i.test(stmt)) {
      reasons.push('Perintah TRUNCATE akan mengosongkan seluruh isi tabel.');
    }
    if (/^\s*DELETE\s+FROM\s+/i.test(stmt) && !/\bWHERE\b/i.test(stmt)) {
      reasons.push('DELETE tanpa WHERE akan menghapus seluruh baris di tabel.');
    }
    if (/^\s*UPDATE\s+/i.test(stmt) && !/\bWHERE\b/i.test(stmt)) {
      reasons.push('UPDATE tanpa WHERE akan mengubah seluruh baris di tabel.');
    }
  }

  return {
    isDestructive: reasons.length > 0,
    reasons,
  };
}
