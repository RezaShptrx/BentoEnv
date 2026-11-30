import type { FriendlyError } from '@simpledb/core';
import { AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';

interface FriendlyErrorAlertProps {
  error: FriendlyError | string;
  onDismiss?: () => void;
}

export function FriendlyErrorAlert({ error, onDismiss }: FriendlyErrorAlertProps) {
  const [showRaw, setShowRaw] = useState(false);

  const parsed: FriendlyError =
    typeof error === 'string'
      ? { code: 'ERROR', message: error, suggestion: '', rawMessage: error }
      : error;

  return (
    <div
      role="alert"
      className="rounded-md border border-[var(--color-destructive)] bg-[#EF4444]/10 p-3.5 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-destructive)]" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium text-[var(--color-foreground)]">{parsed.message}</p>
          {parsed.suggestion && (
            <p className="text-xs text-[var(--color-muted-foreground)]">{parsed.suggestion}</p>
          )}
          {parsed.rawMessage && parsed.rawMessage !== parsed.message && (
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="inline-flex items-center gap-1 pt-1 text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              {showRaw ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              Detail teknis ({parsed.code})
            </button>
          )}
          {showRaw && (
            <pre className="mt-1 overflow-x-auto rounded bg-[var(--color-background)] p-2 font-mono text-xs text-[var(--color-muted-foreground)]">
              {parsed.rawMessage}
            </pre>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
          >
            Tutup
          </button>
        )}
      </div>
    </div>
  );
}
