import type { ImportDatabaseErrorItem, ImportDatabaseResult } from './types.js';

/**
 * Memecah skrip SQL dump menjadi daftar statement individual secara aman
 * dengan menghormati string literal, identifier kutip, komentar, dollar-quoting,
 * serta direktif DELIMITER.
 */
export function splitSqlStatements(sqlText: string): string[] {
  const input = sqlText.replace(/^\uFEFF/, '');
  const statements: string[] = [];
  let delimiter = ';';
  let current = '';
  let i = 0;

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) {
      statements.push(trimmed);
    }
    current = '';
  };

  while (i < input.length) {
    // Handle DELIMITER directive at statement start
    if (current.trim() === '') {
      const rest = input.slice(i);
      const delimMatch = rest.match(/^[ \t]*DELIMITER[ \t]+(\S+)[ \t]*(?:\r?\n|$)/i);
      if (delimMatch) {
        delimiter = delimMatch[1];
        i += delimMatch[0].length;
        continue;
      }
    }

    const ch = input[i];
    const next = input[i + 1];

    // Single-line comment: -- ... or # ...
    if ((ch === '-' && next === '-') || ch === '#') {
      const nl = input.indexOf('\n', i);
      if (nl === -1) break;
      i = nl + 1;
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && next === '*') {
      const end = input.indexOf('*/', i + 2);
      if (end === -1) break;
      current += ' ';
      i = end + 2;
      continue;
    }

    // Single-quoted string '...'
    if (ch === "'") {
      const start = i;
      i++;
      while (i < input.length) {
        if (input[i] === '\\' && i + 1 < input.length) {
          i += 2;
        } else if (input[i] === "'" && input[i + 1] === "'") {
          i += 2;
        } else if (input[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      current += input.slice(start, i);
      continue;
    }

    // Double-quoted identifier/string "..."
    if (ch === '"') {
      const start = i;
      i++;
      while (i < input.length) {
        if (input[i] === '\\' && i + 1 < input.length) {
          i += 2;
        } else if (input[i] === '"' && input[i + 1] === '"') {
          i += 2;
        } else if (input[i] === '"') {
          i++;
          break;
        } else {
          i++;
        }
      }
      current += input.slice(start, i);
      continue;
    }

    // Backtick-quoted identifier `...`
    if (ch === '`') {
      const start = i;
      i++;
      while (i < input.length) {
        if (input[i] === '`' && input[i + 1] === '`') {
          i += 2;
        } else if (input[i] === '`') {
          i++;
          break;
        } else {
          i++;
        }
      }
      current += input.slice(start, i);
      continue;
    }

    // PostgreSQL dollar-quoted string $tag$...$tag$
    if (ch === '$') {
      const tagMatch = input.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const closeIdx = input.indexOf(tag, i + tag.length);
        if (closeIdx !== -1) {
          current += input.slice(i, closeIdx + tag.length);
          i = closeIdx + tag.length;
          continue;
        }
      }
    }

    // Active statement delimiter
    if (input.startsWith(delimiter, i)) {
      pushCurrent();
      i += delimiter.length;
      continue;
    }

    current += ch;
    i++;
  }

  pushCurrent();
  return statements;
}

export async function runImportStatements(
  statements: string[],
  execStatement: (sql: string) => Promise<void> | void,
  continueOnError = false,
): Promise<Omit<ImportDatabaseResult, 'database' | 'skipped'>> {
  const start = performance.now();
  let executed = 0;
  let failed = 0;
  const errors: ImportDatabaseErrorItem[] = [];

  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i];
    try {
      await execStatement(stmt);
      executed++;
    } catch (err) {
      if (!continueOnError) {
        throw err;
      }
      failed++;
      if (errors.length < 50) {
        errors.push({
          statementIndex: i + 1,
          statementPreview: stmt.replace(/\s+/g, ' ').slice(0, 140),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return {
    totalStatements: statements.length,
    executed,
    failed,
    durationMs: Math.round(performance.now() - start),
    errors,
  };
}

const MAJOR_CLAUSES = [
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'INNER JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'FULL JOIN',
  'CROSS JOIN',
  'INSERT INTO',
  'DELETE FROM',
  'GROUP BY',
  'ORDER BY',
  'SELECT',
  'FROM',
  'WHERE',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'VALUES',
  'UPDATE',
  'SET',
  'UNION ALL',
  'UNION',
];

/**
 * Memformat teks SQL agar lebih mudah dibaca tanpa mengubah string literal atau komentar.
 */
export function formatSql(sqlText: string): string {
  const stmts = splitSqlStatements(sqlText);
  if (stmts.length === 0) return sqlText.trim();

  const formatSingle = (stmt: string): string => {
    const tokens: string[] = [];
    let i = 0;
    while (i < stmt.length) {
      const ch = stmt[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        const q = ch;
        const start = i;
        i++;
        while (i < stmt.length) {
          if (stmt[i] === '\\' && i + 1 < stmt.length) i += 2;
          else if (stmt[i] === q && stmt[i + 1] === q) i += 2;
          else if (stmt[i] === q) {
            i++;
            break;
          } else i++;
        }
        tokens.push(stmt.slice(start, i));
        continue;
      }
      if (ch === ',' || ch === '(' || ch === ')') {
        tokens.push(ch);
        i++;
        continue;
      }
      const start = i;
      while (i < stmt.length && !/[\s,'"()`]/.test(stmt[i])) {
        i++;
      }
      tokens.push(stmt.slice(start, i));
    }

    const clauseSet = new Set(MAJOR_CLAUSES);
    let out = '';
    let idx = 0;
    while (idx < tokens.length) {
      const t1 = tokens[idx].toUpperCase();
      const t2 = idx + 1 < tokens.length ? `${t1} ${tokens[idx + 1].toUpperCase()}` : '';
      const t3 = idx + 2 < tokens.length ? `${t2} ${tokens[idx + 2].toUpperCase()}` : '';

      let matched = '';
      let advance = 1;
      if (clauseSet.has(t3)) {
        matched = t3;
        advance = 3;
      } else if (clauseSet.has(t2)) {
        matched = t2;
        advance = 2;
      } else if (clauseSet.has(t1)) {
        matched = t1;
        advance = 1;
      }

      if (matched) {
        out += (out ? '\n' : '') + matched;
        idx += advance;
        continue;
      }

      const tok = tokens[idx];
      if (tok === ',') {
        out += ',';
      } else if (tok === ')') {
        out += ')';
      } else if (tok === '(') {
        out += out.endsWith('\n') || !out ? '(' : ' (';
      } else if (out.endsWith('(') || out.endsWith('\n') || !out) {
        out += tok;
      } else if (t1 === 'AND' || t1 === 'OR') {
        out += `\n  ${t1}`;
      } else {
        out += ` ${tok}`;
      }
      idx++;
    }
    return out.trim();
  };

  return stmts.map((s) => `${formatSingle(s)};`).join('\n\n');
}
