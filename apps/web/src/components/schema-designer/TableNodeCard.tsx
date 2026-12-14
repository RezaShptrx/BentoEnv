import { type TableSchema } from '@simpledb/core';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, CircleDot, ExternalLink, KeyRound, Link2, Table2 } from 'lucide-react';

export interface TableNodeData extends Record<string, unknown> {
  schema: TableSchema;
  showTypes: boolean;
  collapsed: boolean;
  isHighlighted: boolean;
  onToggleCollapse: (table: string) => void;
  onOpenTable?: (table: string, tab: 'data' | 'schema') => void;
}

export type TableFlowNode = Node<TableNodeData, 'tableNode'>;

export function TableNodeCard({ data }: NodeProps<TableFlowNode>) {
  const {
    schema,
    showTypes,
    collapsed,
    isHighlighted,
    onToggleCollapse,
    onOpenTable,
  } = data;

  return (
    <div
      className={`min-w-[250px] overflow-hidden rounded-md border bg-[var(--color-card)] shadow-lg ${
        isHighlighted
          ? 'border-[var(--color-accent)] ring-2 ring-[var(--color-accent)]/40'
          : 'border-[var(--color-border)]'
      }`}
    >
      {/* Header khas phpMyAdmin Designer */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] bg-[var(--color-muted)] px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse(schema.table);
            }}
            title={collapsed ? 'Tampilkan kolom' : 'Ciutkan tabel'}
            className="rounded p-0.5 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          <Table2 className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
          <span className="truncate font-mono text-xs font-bold text-[var(--color-foreground)]">
            {schema.table}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onOpenTable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTable(schema.table, 'schema');
              }}
              title="Buka struktur tabel"
              className="rounded p-0.5 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Daftar Kolom */}
      {!collapsed && (
        <div className="divide-y divide-[var(--color-border)]/40">
          {schema.columns.map((col) => (
            <div
              key={col.name}
              title={`${col.name} — ${col.rawType} (${col.nullable ? 'NULL' : 'NOT NULL'})${
                col.foreignKey
                  ? ` → ${col.foreignKey.referencedTable}.${col.foreignKey.referencedColumn}`
                  : ''
              }`}
              className="relative flex items-center justify-between gap-3 px-3 py-1.5 text-xs hover:bg-[var(--color-muted)]/40"
            >
              <Handle
                type="target"
                position={Position.Left}
                id={`t-${col.name}`}
                className="!h-2.5 !w-2.5 !border-[var(--color-background)] !bg-sky-400"
              />
              <div className="flex min-w-0 items-center gap-1.5">
                {col.isPrimaryKey ? (
                  <KeyRound
                    className="h-3 w-3 shrink-0 text-amber-400"
                    aria-label="Primary Key"
                  />
                ) : col.foreignKey ? (
                  <Link2
                    className="h-3 w-3 shrink-0 text-sky-400"
                    aria-label="Foreign Key"
                  />
                ) : col.isUnique ? (
                  <CircleDot
                    className="h-3 w-3 shrink-0 text-emerald-400"
                    aria-label="Unique"
                  />
                ) : (
                  <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-border)]" />
                )}
                <span
                  className={`truncate font-mono text-[11px] ${
                    col.isPrimaryKey
                      ? 'font-bold text-amber-200'
                      : col.foreignKey
                        ? 'font-semibold text-sky-200'
                        : 'text-[var(--color-foreground)]'
                  }`}
                >
                  {col.name}
                </span>
                {col.nullable && (
                  <span className="font-mono text-[9px] text-[var(--color-muted-foreground)]">
                    ?
                  </span>
                )}
              </div>

              {showTypes && (
                <span className="shrink-0 font-mono text-[10px] text-[var(--color-muted-foreground)]">
                  {col.rawType}
                </span>
              )}

              <Handle
                type="source"
                position={Position.Right}
                id={`s-${col.name}`}
                className="!h-2.5 !w-2.5 !border-[var(--color-background)] !bg-[var(--color-accent)]"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const NODE_TYPES = { tableNode: TableNodeCard };

interface SchemaDesignerProps {
  connId: string;
  database: string;
  onOpenTable?: (table: string, tab: 'data' | 'schema') => void;
}

export type SavedPositions = Record<string, { x: number; y: number }>;

export function loadSavedPositions(storageKey: string): SavedPositions {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as SavedPositions) : {};
  } catch {
    return {};
  }
}
