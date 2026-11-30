import {
  type DatabaseRelation,
  type ForeignKeyAction,
  type FriendlyError,
  type TableSchema,
} from '@simpledb/core';
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ChevronDown,
  ChevronRight,
  CircleDot,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Link2,
  Map as MapIcon,
  PanelLeft,
  Plus,
  RefreshCw,
  Table2,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';
import { Modal } from './Modal.js';

interface TableNodeData extends Record<string, unknown> {
  schema: TableSchema;
  showTypes: boolean;
  collapsed: boolean;
  isHighlighted: boolean;
  onToggleCollapse: (table: string) => void;
  onOpenTable?: (table: string, tab: 'data' | 'schema') => void;
}

type TableFlowNode = Node<TableNodeData, 'tableNode'>;

function TableNodeCard({ data }: NodeProps<TableFlowNode>) {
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

const NODE_TYPES = { tableNode: TableNodeCard };

interface SchemaDesignerProps {
  connId: string;
  database: string;
  onOpenTable?: (table: string, tab: 'data' | 'schema') => void;
}

type SavedPositions = Record<string, { x: number; y: number }>;

function loadSavedPositions(storageKey: string): SavedPositions {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as SavedPositions) : {};
  } catch {
    return {};
  }
}

export function SchemaDesigner({
  connId,
  database,
  onOpenTable,
}: SchemaDesignerProps) {
  const storageKey = `simpledb:designer:${connId}:${database}`;

  const [schemas, setSchemas] = useState<TableSchema[]>([]);
  const [relations, setRelations] = useState<DatabaseRelation[]>([]);
  const [nodes, setNodes, onNodesChange] = useNodesState<TableFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // phpMyAdmin Designer controls
  const [showSidebar, setShowSidebar] = useState(true);
  const [showLines, setShowLines] = useState(true);
  const [showTypes, setShowTypes] = useState(true);
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [tableSearch, setTableSearch] = useState('');
  const [hiddenTables, setHiddenTables] = useState<Set<string>>(new Set());
  const [collapsedTables, setCollapsedTables] = useState<Set<string>>(new Set());
  const [focusedTable, setFocusedTable] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<FriendlyError | string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [fromTable, setFromTable] = useState('');
  const [fromColumn, setFromColumn] = useState('');
  const [toTable, setToTable] = useState('');
  const [toColumn, setToColumn] = useState('');
  const [onDelete, setOnDelete] = useState<ForeignKeyAction>('RESTRICT');
  const [onUpdate, setOnUpdate] = useState<ForeignKeyAction>('CASCADE');
  const [saving, setSaving] = useState(false);

  const [selectedRelation, setSelectedRelation] = useState<DatabaseRelation | null>(null);

  const toggleCollapse = useCallback((tableName: string) => {
    setCollapsedTables((prev) => {
      const next = new Set(prev);
      if (next.has(tableName)) next.delete(tableName);
      else next.add(tableName);
      return next;
    });
  }, []);

  const syncGraph = useCallback(
    (
      loadedSchemas: TableSchema[],
      loadedRelations: DatabaseRelation[],
      forceResetPositions = false,
    ) => {
      const saved = forceResetPositions ? {} : loadSavedPositions(storageKey);
      const visibleSchemas = loadedSchemas.filter((s) => !hiddenTables.has(s.table));

      const connectedToFocus = new Set<string>();
      if (focusedTable) {
        connectedToFocus.add(focusedTable);
        for (const r of loadedRelations) {
          if (r.fromTable === focusedTable) connectedToFocus.add(r.toTable);
          if (r.toTable === focusedTable) connectedToFocus.add(r.fromTable);
        }
      }

      const nextNodes: TableFlowNode[] = visibleSchemas.map((schema, idx) => {
        const pos = saved[schema.table] ?? {
          x: 36 + (idx % 3) * 320,
          y: 36 + Math.floor(idx / 3) * 280,
        };
        return {
          id: schema.table,
          type: 'tableNode',
          position: pos,
          data: {
            schema,
            showTypes,
            collapsed: collapsedTables.has(schema.table),
            isHighlighted: focusedTable ? connectedToFocus.has(schema.table) : false,
            onToggleCollapse: toggleCollapse,
            onOpenTable,
          },
        };
      });

      const visibleSet = new Set(visibleSchemas.map((s) => s.table));
      const nextEdges: Edge[] = showLines
        ? loadedRelations
            .filter((r) => visibleSet.has(r.fromTable) && visibleSet.has(r.toTable))
            .map((rel) => {
              const isRelatedToFocus =
                !focusedTable ||
                rel.fromTable === focusedTable ||
                rel.toTable === focusedTable;
              const strokeColor = focusedTable
                ? isRelatedToFocus
                  ? '#22C55E'
                  : '#475569'
                : '#38BDF8';

              return {
                id: `${rel.fromTable}.${rel.constraintName}`,
                source: rel.fromTable,
                sourceHandle: `s-${rel.fromColumn}`,
                target: rel.toTable,
                targetHandle: `t-${rel.toColumn}`,
                label: `${rel.fromColumn} → ${rel.toColumn}`,
                type: 'smoothstep',
                animated: isRelatedToFocus && !!focusedTable,
                style: {
                  stroke: strokeColor,
                  strokeWidth: isRelatedToFocus ? 2.2 : 1.2,
                  opacity: isRelatedToFocus ? 1 : 0.35,
                },
                labelStyle: { fill: '#F8FAFC', fontSize: 10, fontFamily: 'JetBrains Mono' },
                labelBgStyle: { fill: '#1B2336', fillOpacity: 0.92 },
                markerEnd: { type: MarkerType.ArrowClosed, color: strokeColor },
              };
            })
        : [];

      setNodes(nextNodes);
      setEdges(nextEdges);
    },
    [
      storageKey,
      hiddenTables,
      focusedTable,
      showTypes,
      collapsedTables,
      toggleCollapse,
      onOpenTable,
      showLines,
      setNodes,
      setEdges,
    ],
  );

  const loadDesigner = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { designer } = await api.getDesigner(connId, database);
      setSchemas(designer.schemas);
      setRelations(designer.relations);
      if (designer.schemas.length > 0 && !fromTable) {
        setFromTable(designer.schemas[0].table);
        setFromColumn(designer.schemas[0].columns[0]?.name ?? '');
        const target = designer.schemas[1] ?? designer.schemas[0];
        setToTable(target.table);
        setToColumn(target.columns[0]?.name ?? '');
      }
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal memuat diagram relasi database.',
      );
    } finally {
      setLoading(false);
    }
  }, [connId, database, fromTable]);

  useEffect(() => {
    void loadDesigner();
  }, [loadDesigner]);

  useEffect(() => {
    if (schemas.length > 0) {
      syncGraph(schemas, relations);
    }
  }, [schemas, relations, syncGraph]);

  const handleSaveNodePosition = (_: unknown, node: TableFlowNode) => {
    const saved = loadSavedPositions(storageKey);
    saved[node.id] = node.position;
    try {
      localStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      // Abaikan jika storage penuh
    }
  };

  const handleResetLayout = () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Abaikan
    }
    syncGraph(schemas, relations, true);
  };

  const handleDragConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    const srcCol = (connection.sourceHandle || '').replace(/^[st]-/, '');
    const tgtCol = (connection.targetHandle || '').replace(/^[st]-/, '');
    setFromTable(connection.source);
    setFromColumn(srcCol);
    setToTable(connection.target);
    setToColumn(tgtCol);
    setCreateOpen(true);
  };

  const handleCreateRelation = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.alterTable(connId, database, fromTable, {
        action: 'ADD_FOREIGN_KEY',
        column: fromColumn,
        referencedTable: toTable,
        referencedColumn: toColumn,
        onDelete,
        onUpdate,
      });
      setCreateOpen(false);
      await loadDesigner();
    } catch (err) {
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal membuat relasi Foreign Key.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDropRelation = async () => {
    if (!selectedRelation) return;
    setSaving(true);
    setError(null);
    try {
      await api.alterTable(connId, database, selectedRelation.fromTable, {
        action: 'DROP_FOREIGN_KEY',
        constraintName: selectedRelation.constraintName,
      });
      setSelectedRelation(null);
      await loadDesigner();
    } catch (err) {
      setSelectedRelation(null);
      setError(
        err instanceof ApiError && err.friendly ? err.friendly : 'Gagal menghapus relasi.',
      );
    } finally {
      setSaving(false);
    }
  };

  const fromCols = schemas.find((s) => s.table === fromTable)?.columns ?? [];
  const toCols = schemas.find((s) => s.table === toTable)?.columns ?? [];
  const filteredSidebarSchemas = useMemo(
    () =>
      schemas.filter((s) =>
        s.table.toLowerCase().includes(tableSearch.trim().toLowerCase()),
      ),
    [schemas, tableSearch],
  );

  const buildDesignerSvg = useCallback((): { svg: string; width: number; height: number } => {
    const visibleNodes = nodes;
    const cardW = 260;
    const rowH = 24;
    const headerH = 34;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const boxes = visibleNodes.map((n) => {
      const h = headerH + (n.data.collapsed ? 0 : n.data.schema.columns.length * rowH + 6);
      return {
        table: n.id,
        x: n.position.x,
        y: n.position.y,
        w: cardW,
        h,
        schema: n.data.schema,
        collapsed: n.data.collapsed,
      };
    });

    const minX = Math.min(0, ...boxes.map((b) => b.x)) - 40;
    const minY = Math.min(0, ...boxes.map((b) => b.y)) - 40;
    const maxX = Math.max(800, ...boxes.map((b) => b.x + b.w)) + 60;
    const maxY = Math.max(500, ...boxes.map((b) => b.y + b.h)) + 60;
    const width = Math.ceil(maxX - minX);
    const height = Math.ceil(maxY - minY);
    const boxMap = new Map(boxes.map((b) => [b.table, b]));

    const edgePaths = showLines
      ? relations
          .map((rel) => {
            const from = boxMap.get(rel.fromTable);
            const to = boxMap.get(rel.toTable);
            if (!from || !to) return '';
            const fromColIdx = from.schema.columns.findIndex((c) => c.name === rel.fromColumn);
            const toColIdx = to.schema.columns.findIndex((c) => c.name === rel.toColumn);
            const y1 = from.y + headerH + (fromColIdx >= 0 ? fromColIdx * rowH + 14 : 14);
            const y2 = to.y + headerH + (toColIdx >= 0 ? toColIdx * rowH + 14 : 14);
            const x1 = from.x + from.w;
            const x2 = to.x;
            const cx = (x1 + x2) / 2;
            return `<path d="M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}" fill="none" stroke="#38BDF8" stroke-width="1.8" />`;
          })
          .join('\n')
      : '';

    const nodeCards = boxes
      .map((b) => {
        const colsSvg = b.collapsed
          ? ''
          : b.schema.columns
              .map((c, idx) => {
                const cy = b.y + headerH + idx * rowH + 18;
                const badge = c.isPrimaryKey ? 'PK ' : c.foreignKey ? 'FK ' : '';
                const typeLabel = c.rawType;
                return `<text x="${b.x + 12}" y="${cy}" fill="#E2E8F0" font-family="monospace" font-size="11">${esc(badge + c.name)}</text>
                        <text x="${b.x + b.w - 12}" y="${cy}" text-anchor="end" fill="#94A3B8" font-family="monospace" font-size="10">${esc(typeLabel)}</text>`;
              })
              .join('\n');
        return `<g>
          <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" fill="#0F172A" stroke="#334155" stroke-width="1.5" />
          <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${headerH}" rx="6" fill="#1E293B" />
          <text x="${b.x + 12}" y="${b.y + 22}" fill="#22C55E" font-family="monospace" font-size="12" font-weight="bold">${esc(b.table)}</text>
          ${colsSvg}
        </g>`;
      })
      .join('\n');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">
      <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#0B1220" />
      ${edgePaths}
      ${nodeCards}
    </svg>`;
    return { svg, width, height };
  }, [nodes, relations, showLines]);

  const handleExportSvg = () => {
    const { svg } = buildDesignerSvg();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${database}-erd.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const { svg, width, height } = buildDesignerSvg();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${database}-erd.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <div className="space-y-3">
      {/* Toolbar Designer ala phpMyAdmin */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 text-xs ${
              showSidebar
                ? 'border-[var(--color-accent)] bg-[#22C55E]/15 text-[var(--color-foreground)]'
                : 'border-[var(--color-border)] text-[var(--color-muted-foreground)]'
            }`}
          >
            <PanelLeft className="h-3.5 w-3.5" />
            Daftar Tabel
          </button>

          <button
            type="button"
            onClick={() => setShowLines((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 text-xs ${
              showLines
                ? 'border-[var(--color-border)] bg-[var(--color-muted)] text-[var(--color-foreground)]'
                : 'border-[var(--color-border)] text-[var(--color-muted-foreground)]'
            }`}
          >
            {showLines ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            Garis Relasi
          </button>

          <button
            type="button"
            onClick={() => setShowTypes((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 text-xs ${
              showTypes
                ? 'border-[var(--color-border)] bg-[var(--color-muted)] text-[var(--color-foreground)]'
                : 'border-[var(--color-border)] text-[var(--color-muted-foreground)]'
            }`}
          >
            Tipe Kolom
          </button>

          <button
            type="button"
            onClick={() => setShowMiniMap((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 text-xs ${
              showMiniMap
                ? 'border-[var(--color-border)] bg-[var(--color-muted)] text-[var(--color-foreground)]'
                : 'border-[var(--color-border)] text-[var(--color-muted-foreground)]'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            Peta Mini
          </button>

          <button
            type="button"
            onClick={handleResetLayout}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[var(--color-border)] px-2.5 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Rapikan Grid
          </button>

          <button
            type="button"
            onClick={() => void loadDesigner()}
            aria-label="Muat ulang designer"
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded border border-[var(--color-border)] px-2.5 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {focusedTable && (
            <button
              type="button"
              onClick={() => setFocusedTable(null)}
              className="text-xs text-sky-300 hover:underline"
            >
              Reset sorotan ({focusedTable})
            </button>
          )}
          <button
            type="button"
            disabled={schemas.length === 0}
            onClick={handleExportSvg}
            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-border)] px-2.5 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            SVG
          </button>
          <button
            type="button"
            disabled={schemas.length === 0}
            onClick={handleExportPng}
            className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[var(--color-border)] px-2.5 text-xs text-[var(--color-foreground)] hover:bg-[var(--color-muted)] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
          <button
            type="button"
            disabled={schemas.length === 0}
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3 text-xs font-semibold text-[var(--color-on-accent)] hover:brightness-110 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Buat Relasi
          </button>
        </div>
      </div>

      {/* Legenda Ikon ala phpMyAdmin */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[var(--color-muted-foreground)]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1">
            <KeyRound className="h-3 w-3 text-amber-400" /> Primary Key
          </span>
          <span className="inline-flex items-center gap-1">
            <Link2 className="h-3 w-3 text-sky-400" /> Foreign Key
          </span>
          <span className="inline-flex items-center gap-1">
            <CircleDot className="h-3 w-3 text-emerald-400" /> Unique
          </span>
        </div>
        <span>
          Tarik titik kolom kanan → kiri untuk membuat relasi · Klik garis relasi untuk melihat detail
        </span>
      </div>

      {error && <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-12 text-center text-sm text-[var(--color-muted-foreground)]">
          Memuat diagram tabel dan relasi...
        </div>
      ) : schemas.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-card)] p-12 text-center">
          <p className="text-sm font-medium text-[var(--color-foreground)]">
            Belum ada tabel di database {database}
          </p>
          <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
            Buat minimal 2 tabel dari sidebar kiri untuk mulai menghubungkan relasi.
          </p>
        </div>
      ) : (
        <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[#0B1220] lg:flex-row">
          {/* Panel Daftar Tabel phpMyAdmin */}
          {showSidebar && (
            <aside className="w-full shrink-0 border-b border-[var(--color-border)] bg-[var(--color-card)] p-3 lg:w-60 lg:border-b-0 lg:border-r">
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Cari tabel..."
                className="mb-2.5 w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5 text-xs"
              />
              <div className="max-h-52 space-y-1 overflow-y-auto lg:max-h-[440px]">
                {filteredSidebarSchemas.map((s) => {
                  const isVisible = !hiddenTables.has(s.table);
                  const isFocused = focusedTable === s.table;
                  return (
                    <div
                      key={s.table}
                      className={`flex items-center justify-between gap-1.5 rounded px-2 py-1 text-xs ${
                        isFocused ? 'bg-[var(--color-muted)] font-semibold' : 'hover:bg-[var(--color-muted)]/50'
                      }`}
                    >
                      <label className="flex min-w-0 flex-1 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isVisible}
                          onChange={(e) => {
                            setHiddenTables((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.delete(s.table);
                              else next.add(s.table);
                              return next;
                            });
                          }}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFocusedTable((cur) => (cur === s.table ? null : s.table))
                          }
                          title="Klik untuk menyorot relasi tabel ini"
                          className="truncate text-left font-mono text-[11px] text-[var(--color-foreground)]"
                        >
                          {s.table}
                        </button>
                      </label>
                      <span className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                        {s.columns.length}
                      </span>
                    </div>
                  );
                })}
              </div>
            </aside>
          )}

          {/* Kanvas Diagram Relasi */}
          <div className="h-[500px] flex-1">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeDragStop={handleSaveNodePosition}
              onNodeClick={(_, node) =>
                setFocusedTable((cur) => (cur === node.id ? null : node.id))
              }
              onPaneClick={() => setFocusedTable(null)}
              onConnect={handleDragConnect}
              onEdgeClick={(_, edge) => {
                const found = relations.find((r) => `${r.fromTable}.${r.constraintName}` === edge.id);
                if (found) setSelectedRelation(found);
              }}
              nodeTypes={NODE_TYPES}
              connectionMode={ConnectionMode.Loose}
              fitView
            >
              <Background color="#334155" gap={20} />
              <Controls />
              {showMiniMap && (
                <MiniMap
                  bgColor="#1B2336"
                  nodeColor="#334155"
                  maskColor="rgba(15, 23, 42, 0.7)"
                />
              )}
            </ReactFlow>
          </div>
        </div>
      )}

      {/* Ringkasan Daftar Relasi Foreign Key */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">
          Daftar Relasi Foreign Key ({relations.length})
        </h3>
        {relations.length === 0 ? (
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Belum ada relasi Foreign Key di database ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--color-border)] bg-[var(--color-muted)]">
                <tr>
                  <th className="px-3 py-2">Tabel & Kolom Asal</th>
                  <th className="px-3 py-2">Mengacu ke (Induk)</th>
                  <th className="px-3 py-2">ON DELETE</th>
                  <th className="px-3 py-2">ON UPDATE</th>
                  <th className="px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {relations.map((rel) => (
                  <tr
                    key={`${rel.fromTable}-${rel.constraintName}`}
                    className="border-b border-[var(--color-border)]/60 last:border-b-0"
                  >
                    <td className="px-3 py-2 font-mono">
                      {rel.fromTable}.{rel.fromColumn}
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--color-accent)]">
                      {rel.toTable}.{rel.toColumn}
                    </td>
                    <td className="px-3 py-2 font-mono">{rel.onDelete}</td>
                    <td className="px-3 py-2 font-mono">{rel.onUpdate}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedRelation(rel)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] text-[var(--color-muted-foreground)] hover:border-[var(--color-destructive)] hover:text-[var(--color-destructive)]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Putus Relasi
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Buat Relasi */}
      <Modal
        open={createOpen}
        title="Buat Relasi Foreign Key"
        onClose={() => setCreateOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleCreateRelation(e)} className="space-y-4 text-xs">
          <div className="rounded-md border border-sky-400/30 bg-sky-400/10 p-2.5 text-[11px] text-sky-200">
            Tips pemula: Pastikan tipe data kedua kolom sama (misal sama-sama <code>INT</code>) dan
            kolom referensi di tabel induk memiliki Primary Key atau Index.
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Tabel Asal (Anak)
              </label>
              <select
                value={fromTable}
                onChange={(e) => {
                  const t = e.target.value;
                  setFromTable(t);
                  const firstCol = schemas.find((s) => s.table === t)?.columns[0]?.name ?? '';
                  setFromColumn(firstCol);
                }}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                {schemas.map((s) => (
                  <option key={s.table} value={s.table}>
                    {s.table}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Kolom Asal
              </label>
              <select
                value={fromColumn}
                onChange={(e) => setFromColumn(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                {fromCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.rawType})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Tabel Referensi (Induk)
              </label>
              <select
                value={toTable}
                onChange={(e) => {
                  const t = e.target.value;
                  setToTable(t);
                  const firstCol = schemas.find((s) => s.table === t)?.columns[0]?.name ?? '';
                  setToColumn(firstCol);
                }}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                {schemas.map((s) => (
                  <option key={s.table} value={s.table}>
                    {s.table}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Kolom Referensi
              </label>
              <select
                value={toColumn}
                onChange={(e) => setToColumn(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                {toCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.rawType})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Saat Induk Dihapus (ON DELETE)
              </label>
              <select
                value={onDelete}
                onChange={(e) => setOnDelete(e.target.value as ForeignKeyAction)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                <option value="RESTRICT">RESTRICT (Tolak hapus)</option>
                <option value="CASCADE">CASCADE (Ikut hapus)</option>
                <option value="SET NULL">SET NULL (Jadi kosong)</option>
                <option value="NO ACTION">NO ACTION</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--color-muted-foreground)]">
                Saat Induk Diubah (ON UPDATE)
              </label>
              <select
                value={onUpdate}
                onChange={(e) => setOnUpdate(e.target.value as ForeignKeyAction)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-2 font-mono"
              >
                <option value="CASCADE">CASCADE (Ikut ubah)</option>
                <option value="RESTRICT">RESTRICT</option>
                <option value="SET NULL">SET NULL</option>
                <option value="NO ACTION">NO ACTION</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[36px] rounded-md border border-[var(--color-border)] px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[36px] rounded-md bg-[var(--color-accent)] px-4 font-semibold text-[var(--color-on-accent)] disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Buat Relasi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Detail & Putus Relasi */}
      <Modal
        open={!!selectedRelation}
        title="Detail Relasi Foreign Key"
        onClose={() => setSelectedRelation(null)}
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono">
            <p>
              <span className="text-[var(--color-muted-foreground)]">Constraint:</span>{' '}
              {selectedRelation?.constraintName}
            </p>
            <p>
              <span className="text-[var(--color-muted-foreground)]">Relasi:</span>{' '}
              {selectedRelation?.fromTable}.{selectedRelation?.fromColumn} →{' '}
              <span className="text-[var(--color-accent)]">
                {selectedRelation?.toTable}.{selectedRelation?.toColumn}
              </span>
            </p>
            <p>
              <span className="text-[var(--color-muted-foreground)]">ON DELETE:</span>{' '}
              {selectedRelation?.onDelete} ·{' '}
              <span className="text-[var(--color-muted-foreground)]">ON UPDATE:</span>{' '}
              {selectedRelation?.onUpdate}
            </p>
          </div>

          <p className="text-[var(--color-muted-foreground)]">
            Memutus relasi tidak menghapus data di kedua tabel, hanya melepas aturan Foreign Key.
          </p>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSelectedRelation(null)}
              className="min-h-[38px] rounded-md border border-[var(--color-border)] px-4"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDropRelation()}
              className="min-h-[38px] rounded-md bg-[var(--color-destructive)] px-4 font-semibold text-black"
            >
              Putus Relasi
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
