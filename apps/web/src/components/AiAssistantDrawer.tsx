import type { AlterTableInput, CreateTableInput, FriendlyError, QueryResult } from '@simpledb/core';
import {
  Bot,
  Check,
  CheckCheck,
  KeyRound,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  type AiChatMessage,
  type PendingAgentAction,
} from '../api.js';
import { FriendlyErrorAlert } from './FriendlyErrorAlert.js';

interface UiChatItem {
  role: 'user' | 'assistant';
  text: string;
  executedSqls?: string[];
  queryResults?: QueryResult[];
  pendingActions?: PendingAgentAction[];
  tokenUsage?: { promptTokens: number; outputTokens: number; totalTokens: number };
}

interface AiAssistantDrawerProps {
  open: boolean;
  connId: string;
  database: string;
  onClose: () => void;
  onSchemaChanged: () => void;
}

const DEFAULT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.8-pro',
  'gemini-3.8-flash-lite',
];

const STARTER_PROMPTS = [
  'Jelaskan isi dan relasi database ini',
  'Buatkan tabel produk dan kategori untuk toko online',
  'Tampilkan 10 data pertama dari tabel yang ada',
];

export function AiAssistantDrawer({
  open,
  connId,
  database,
  onClose,
  onSchemaChanged,
}: AiAssistantDrawerProps) {
  const [configured, setConfigured] = useState(false);
  const [model, setModel] = useState('gemini-3.8-flash');
  const [availableModels, setAvailableModels] = useState<string[]>(DEFAULT_MODELS);
  const [loadingModels, setLoadingModels] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');

  const [messages, setMessages] = useState<UiChatItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<FriendlyError | string | null>(null);
  const [actionStatus, setActionStatus] = useState<Record<string, 'done' | 'cancelled' | 'running'>>({});

  const abortRef = useRef<AbortController | null>(null);

  const loadModels = useCallback(async () => {
    setLoadingModels(true);
    try {
      const res = await api.getAiModels();
      if (res.models.length > 0) {
        setAvailableModels(res.models);
      }
    } catch {
      // Gunakan daftar default jika gagal mengambil dari API
    } finally {
      setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    api
      .getAiConfig()
      .then((cfg) => {
        setConfigured(cfg.configured);
        setModel(cfg.model);
        if (!cfg.configured) setShowSettings(true);
        else void loadModels();
      })
      .catch(() => {});
  }, [open, loadModels]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await api.saveAiConfig(apiKeyInput || undefined, model);
    setConfigured(res.configured);
    setModel(res.model);
    setApiKeyInput('');
    setShowSettings(false);
    if (res.configured) void loadModels();
  };

  const handleCancelAiTask = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);

    const nextUi: UiChatItem[] = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextUi);
    setInputText('');
    setSending(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const historyPayload: AiChatMessage[] = nextUi.map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const res = await api.aiChat(connId, database, historyPayload, controller.signal);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.reply,
          executedSqls: res.executedSqls,
          queryResults: res.queryResults,
          pendingActions: res.pendingActions,
          tokenUsage: res.tokenUsage,
        },
      ]);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof ApiError && err.friendly?.code === 'ABORTED')
      ) {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: 'Permintaan AI dibatalkan oleh pengguna.' },
        ]);
      } else {
        setError(
          err instanceof ApiError && err.friendly
            ? err.friendly
            : err instanceof Error
              ? err.message
              : 'Gagal berkomunikasi dengan Gemini AI Agent.',
        );
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  const handleApproveAction = async (action: PendingAgentAction) => {
    setActionStatus((prev) => ({ ...prev, [action.id]: 'running' }));
    setError(null);
    try {
      const res = await api.aiExecuteAction(connId, action);
      setActionStatus((prev) => ({ ...prev, [action.id]: 'done' }));
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.message,
          queryResults: res.result ? [res.result] : undefined,
        },
      ]);
      onSchemaChanged();
    } catch (err) {
      setActionStatus((prev) => {
        const copy = { ...prev };
        delete copy[action.id];
        return copy;
      });
      setError(
        err instanceof ApiError && err.friendly
          ? err.friendly
          : 'Gagal mengeksekusi aksi agent.',
      );
    }
  };

  const handleApproveAll = async (actions: PendingAgentAction[]) => {
    for (const act of actions) {
      if (!actionStatus[act.id]) {
        await handleApproveAction(act);
      }
    }
  };

  const isHighDemandError =
    typeof error === 'object' &&
    error !== null &&
    (error.code === 'HIGH_DEMAND' ||
      error.message.toLowerCase().includes('high demand') ||
      error.message.toLowerCase().includes('padat'));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-label="AI Database Agent"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--color-border)] bg-[var(--color-card)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--color-accent)] text-[var(--color-on-accent)]">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--color-foreground)]">AI Agent (Gemini)</h2>
              <p className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                {configured ? `Aktif · ${model}` : 'Belum diatur'} · DB: {database || '-'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              title="Pengaturan Gemini API Key & Model"
              aria-label="Pengaturan Gemini API"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel AI Agent"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[var(--color-muted-foreground)] hover:bg-[var(--color-muted)] hover:text-[var(--color-foreground)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {showSettings && (
          <form
            onSubmit={(e) => void handleSaveConfig(e)}
            className="space-y-3 border-b border-[var(--color-border)] bg-[var(--color-background)] p-4 text-xs"
          >
            <div className="flex items-center gap-1.5 font-semibold text-[var(--color-foreground)]">
              <KeyRound className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              <span>Pengaturan Gemini API</span>
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-muted-foreground)]">
                Gemini API Key {configured ? '(Sudah tersimpan — isi jika ingin ganti)' : '*'}
              </label>
              <input
                type="password"
                required={!configured}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[var(--color-muted-foreground)]">Model Gemini</label>
                {configured && (
                  <button
                    type="button"
                    disabled={loadingModels}
                    onClick={() => void loadModels()}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--color-accent)] hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                    {loadingModels ? 'Memuat...' : 'Muat Model API'}
                  </button>
                )}
              </div>
              <select
                value={availableModels.includes(model) ? model : DEFAULT_MODELS[0]}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-2 font-mono text-xs"
              >
                {availableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-[var(--color-muted-foreground)]">
                Tersedia khusus Gemini 3.8 series & Gemini 4 Hydrogen.
              </p>
            </div>
            <div className="flex items-center justify-between gap-2">
              {configured && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.clearAiConfig();
                    setConfigured(res.configured);
                  }}
                  className="text-[11px] text-[var(--color-destructive)] hover:underline"
                >
                  Hapus Key
                </button>
              )}
              <button
                type="submit"
                className="ml-auto rounded-md bg-[var(--color-accent)] px-3 py-1.5 font-semibold text-[var(--color-on-accent)]"
              >
                Simpan Pengaturan
              </button>
            </div>
          </form>
        )}

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {error && (
            <div className="space-y-2">
              <FriendlyErrorAlert error={error} onDismiss={() => setError(null)} />
              {isHighDemandError && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                  <span>Model <code>{model}</code> sedang padat. Coba pilih model lain.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(true);
                      if (configured) void loadModels();
                    }}
                    className="shrink-0 rounded bg-amber-400 px-2.5 py-1 text-[11px] font-semibold text-black"
                  >
                    Ganti Model
                  </button>
                </div>
              )}
            </div>
          )}

          {messages.length === 0 ? (
            <div className="space-y-3 pt-4">
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Minta AI membaca data, membuat tabel baru, mengisi data contoh, atau mengubah struktur database:
              </p>
              <div className="space-y-2">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={!configured || sending}
                    onClick={() => void sendMessage(p)}
                    className="block w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-2.5 text-left text-xs text-[var(--color-foreground)] hover:border-[var(--color-accent)] disabled:opacity-50"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, i) => {
              const pendingList = msg.pendingActions?.filter((a) => !actionStatus[a.id]) ?? [];
              return (
                <div
                  key={i}
                  className={`space-y-2 rounded-lg p-3 text-xs ${
                    msg.role === 'user'
                      ? 'ml-8 bg-[var(--color-muted)] text-[var(--color-foreground)]'
                      : 'mr-4 border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-foreground)]'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>

                  {msg.executedSqls && msg.executedSqls.length > 0 && (
                    <div className="space-y-1">
                      {msg.executedSqls.map((s, idx) => (
                        <pre
                          key={idx}
                          className="overflow-x-auto rounded bg-[var(--color-card)] p-2 font-mono text-[10px] text-[var(--color-accent)]"
                        >
                          {s}
                        </pre>
                      ))}
                    </div>
                  )}

                  {msg.queryResults &&
                    msg.queryResults.map(
                      (qr, idx) =>
                        qr.columns.length > 0 && (
                          <div key={idx} className="max-h-40 overflow-auto rounded border border-[var(--color-border)]">
                            <table className="w-full border-collapse text-left text-[10px]">
                              <thead className="bg-[var(--color-muted)]">
                                <tr>
                                  {qr.columns.map((c) => (
                                    <th key={c} className="whitespace-nowrap px-2 py-1">
                                      {c}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {qr.rows.slice(0, 10).map((r, rIdx) => (
                                  <tr key={rIdx} className="border-t border-[var(--color-border)]/50">
                                    {qr.columns.map((c) => (
                                      <td key={c} className="max-w-[140px] truncate px-2 py-1 font-mono">
                                        {r[c] === null ? 'NULL' : String(r[c])}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ),
                    )}

                  {pendingList.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void handleApproveAll(pendingList)}
                      className="inline-flex items-center gap-1 rounded bg-[var(--color-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-on-accent)]"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Setujui Semua ({pendingList.length})
                    </button>
                  )}

                  {msg.pendingActions?.map((act) => {
                    const status = actionStatus[act.id];
                    return (
                      <div
                        key={act.id}
                        className="space-y-2 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-2.5"
                      >
                        <p className="font-semibold text-[var(--color-foreground)]">{act.summary}</p>
                        {act.type === 'CREATE_TABLE' && act.input && (
                          <p className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                            CREATE TABLE {(act.input as CreateTableInput).name} (
                            {(act.input as CreateTableInput).columns.map((c) => c.name).join(', ')})
                          </p>
                        )}
                        {act.type === 'ALTER_TABLE' && act.input && (
                          <p className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                            ALTER TABLE {act.table} ({(act.input as AlterTableInput).action})
                          </p>
                        )}
                        {act.type === 'SEED_TABLE' && (
                          <p className="font-mono text-[10px] text-[var(--color-muted-foreground)]">
                            SEED {act.table} · {act.count} baris contoh
                          </p>
                        )}
                        {act.sql && (
                          <pre className="overflow-x-auto rounded bg-[var(--color-background)] p-2 font-mono text-[10px] text-amber-300">
                            {act.sql}
                          </pre>
                        )}
                        {act.isDestructive && (
                          <div className="flex items-center gap-1 text-[10px] text-[var(--color-destructive)]">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                            <span>{act.riskReasons?.[0] || 'Aksi destruktif — periksa sebelum setuju.'}</span>
                          </div>
                        )}

                        {status === 'done' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-accent)]">
                            <Check className="h-3.5 w-3.5" />
                            Diterapkan
                          </span>
                        ) : status === 'cancelled' ? (
                          <span className="text-[11px] text-[var(--color-muted-foreground)]">
                            Dibatalkan
                          </span>
                        ) : (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={status === 'running'}
                              onClick={() => void handleApproveAction(act)}
                              className="rounded bg-[var(--color-accent)] px-3 py-1 text-[11px] font-semibold text-[var(--color-on-accent)] disabled:opacity-50"
                            >
                              {status === 'running' ? 'Menjalankan...' : 'Setujui & Terapkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setActionStatus((prev) => ({ ...prev, [act.id]: 'cancelled' }))
                              }
                              className="rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px]"
                            >
                              Tolak
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {msg.tokenUsage && msg.tokenUsage.totalTokens > 0 && (
                    <p className="pt-0.5 font-mono text-[10px] text-[var(--color-muted-foreground)]">
                      Token: {msg.tokenUsage.totalTokens} (in {msg.tokenUsage.promptTokens} / out{' '}
                      {msg.tokenUsage.outputTokens})
                    </p>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-xs">
              <span className="text-[var(--color-muted-foreground)]">
                AI Agent sedang memproses ({model})...
              </span>
              <button
                type="button"
                onClick={handleCancelAiTask}
                className="inline-flex items-center gap-1 rounded bg-[var(--color-destructive)] px-2.5 py-1 text-[11px] font-semibold text-black"
              >
                <Square className="h-3 w-3" />
                Batalkan
              </button>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (sending) {
              handleCancelAiTask();
            } else {
              void sendMessage(inputText);
            }
          }}
          className="flex items-center gap-2 border-t border-[var(--color-border)] p-3"
        >
          <input
            disabled={!configured || sending}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              configured ? 'Tanya data atau minta buat tabel...' : 'Atur Gemini API Key dulu di atas'
            }
            className="min-h-[38px] flex-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs text-[var(--color-foreground)] disabled:opacity-50"
          />
          {sending ? (
            <button
              type="button"
              onClick={handleCancelAiTask}
              aria-label="Batalkan proses AI"
              title="Batalkan tugas AI yang sedang berjalan"
              className="flex min-h-[38px] items-center gap-1 rounded-md bg-[var(--color-destructive)] px-3 text-xs font-semibold text-black"
            >
              <Square className="h-3.5 w-3.5" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!configured || !inputText.trim()}
              aria-label="Kirim pesan ke AI Agent"
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md bg-[var(--color-accent)] text-[var(--color-on-accent)] disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
