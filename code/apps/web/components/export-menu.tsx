'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { fetchWithSession } from '../lib/auth/client.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { responseProblemText } from '../lib/i18n/messages.ts';
import { DownloadIcon } from './icons.tsx';

// The export of the student's own conversations (architecture.md, Sections 3.1 and 4.4): one
// conversation from its header, or all of them from the conversation list, as Markdown or JSON with
// the sources of every answer. The file comes from GET /api/conversations/export through the
// session-aware fetch, so an expired access token is rotated first, and is saved under the name the
// server gives. The two formats sit behind a disclosure button; Escape or a click elsewhere closes it.

export type ExportFormat = 'md' | 'json';

export function exportPath(format: ExportFormat, conversationId?: string | null): string {
  const query = new URLSearchParams({ format });
  if (conversationId) query.set('id', conversationId);
  return `/api/conversations/export?${query.toString()}`;
}

// The file name of a Content-Disposition header, the fallback when there is none
export function fileNameOf(disposition: string | null, fallback: string): string {
  const encoded = disposition && /filename\*\s*=\s*UTF-8''([^;]+)/iu.exec(disposition)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // fall through to the plain name
    }
  }
  const plain = disposition && /filename\s*=\s*"?([^";]+)"?/iu.exec(disposition)?.[1];
  return plain ? plain.trim() : fallback;
}

export function ExportMenu({
  conversationId,
  variant,
  disabled,
  onError
}: {
  // One conversation; all of them when absent
  conversationId?: string | null;
  variant: 'header' | 'sidebar';
  disabled?: boolean;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const one = Boolean(conversationId);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (root.current && event.target instanceof Node && !root.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  async function download(format: ExportFormat) {
    setBusy(true);
    try {
      const response = await fetchWithSession(exportPath(format, conversationId), { headers: { accept: format === 'md' ? 'text/markdown' : 'application/json' } });
      if (!response.ok) {
        onError(await responseProblemText(response, t));
        return;
      }
      const blob = await response.blob();
      const name = fileNameOf(response.headers.get('content-disposition'), `conversations.${format}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setOpen(false);
      trigger.current?.focus();
    } catch {
      onError(t.exporting.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`export-menu export-${variant}`} ref={root}>
      <button
        ref={trigger}
        type="button"
        className={variant === 'header' ? 'button button-small' : 'sidebar-action'}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(current => !current)}
        disabled={disabled || busy}
      >
        {busy ? <span className="spinner" aria-hidden="true" /> : <DownloadIcon size={15} />}
        <span>{one ? t.exporting.one : t.exporting.all}</span>
      </button>
      <div id={menuId} className="export-options" hidden={!open}>
        <button type="button" onClick={() => void download('md')} disabled={busy}>
          {t.exporting.markdown}
        </button>
        <button type="button" onClick={() => void download('json')} disabled={busy}>
          {t.exporting.json}
        </button>
      </div>
    </div>
  );
}
