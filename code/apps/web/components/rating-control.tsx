'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { fetchWithSession } from '../lib/auth/client.ts';
import { useI18n } from '../lib/i18n/context.tsx';
import { responseProblemText } from '../lib/i18n/messages.ts';
import { CommentIcon, StarIcon } from './icons.tsx';

// The per-answer rating (architecture.md, Sections 3.1 and 4.2): five stars, 1 to 5, which post the
// rating of the stored answer to POST /api/feedback with the CSRF header; the chosen value is shown
// and a second choice replaces the first. Once the answer is rated, an optional comment of at most
// 1000 characters can be added; it travels with the rating and is stored on the same Feedback row.
// A stored comment comes back with the conversation and fills the box again; a box saved unchanged
// sends nothing, so an empty box never removes a comment by accident. Only answers carry the
// control: an error notice has none, and the route refuses to rate one.

export const RATING_VALUES = [1, 2, 3, 4, 5] as const;
export const MAX_COMMENT_LENGTH = 1000;

export function RatingControl({
  messageId,
  rating,
  comment: storedComment = null,
  csrf,
  onRated,
  onRefused
}: {
  messageId: string;
  rating: number | null;
  // The comment stored with the rating, when the conversation was loaded
  comment?: string | null;
  csrf: string;
  // The comment is given when the server answered with it: the stored one after a rating alone
  onRated: (rating: number, comment?: string | null) => void;
  // The route refused the message as not rateable (an error notice): the control goes away
  onRefused?: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [comment, setComment] = useState('');
  const [savedComment, setSavedComment] = useState<string | null>(storedComment);
  const [status, setStatus] = useState<string | null>(null);
  const commentId = useId();
  const hintId = useId();
  const field = useRef<HTMLTextAreaElement>(null);

  async function post(value: number, withComment?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const response = await fetchWithSession('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ messageId, rating: value, ...(withComment !== undefined && { comment: withComment }) })
      });
      if (response.status === 409 && onRefused) {
        onRefused();
        return false;
      }
      if (!response.ok) {
        setError(await responseProblemText(response, t));
        return false;
      }
      const body = (await response.json().catch(() => null)) as { comment?: unknown } | null;
      const kept = typeof body?.comment === 'string' || body?.comment === null ? (body.comment as string | null) : undefined;
      if (kept !== undefined) setSavedComment(kept);
      onRated(value, kept);
      return true;
    } catch {
      setError(t.common.connectionFailed);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveComment(event: FormEvent) {
    event.preventDefault();
    if (rating === null) return;
    const text = comment.trim();
    // Nothing changed: nothing is sent, so the stored comment stays as it is
    if (text === (savedComment ?? '')) {
      setWriting(false);
      return;
    }
    if (await post(rating, text)) {
      setSavedComment(text === '' ? null : text);
      setWriting(false);
      setStatus(t.rating.commentSaved);
    }
  }

  function openComment() {
    setComment(savedComment ?? '');
    setWriting(true);
    setStatus(null);
    requestAnimationFrame(() => field.current?.focus());
  }

  return (
    <div className="rating-block">
      <fieldset className="rating" disabled={busy}>
        <legend className="visually-hidden">{t.rating.legend}</legend>
        <span className="rating-stars">
          {RATING_VALUES.map(value => (
            <button
              key={value}
              type="button"
              className={rating !== null && value <= rating ? 'star filled' : 'star'}
              aria-pressed={rating === value}
              aria-label={t.rating.star(value)}
              title={t.rating.star(value)}
              onClick={() => void post(value)}
            >
              <StarIcon size={16} />
            </button>
          ))}
        </span>
        {rating !== null ? (
          <span className="rating-note">{t.rating.yours(rating)}</span>
        ) : (
          <span className="rating-note" aria-hidden="true">
            {t.rating.prompt}
          </span>
        )}
        {rating !== null && !writing && (
          <button type="button" className="rating-comment-toggle" onClick={openComment}>
            <CommentIcon size={14} />
            {savedComment ? t.rating.editComment : t.rating.addComment}
          </button>
        )}
        {error && (
          <span className="error" role="alert">
            {error}
          </span>
        )}
        {status && (
          <span className="rating-status" role="status">
            {status}
          </span>
        )}
      </fieldset>
      {writing && rating !== null && (
        <form className="rating-comment" onSubmit={saveComment}>
          <label htmlFor={commentId} className="field-label">
            {t.rating.commentLabel}
          </label>
          <textarea
            id={commentId}
            ref={field}
            name="comment"
            rows={3}
            maxLength={MAX_COMMENT_LENGTH}
            value={comment}
            aria-describedby={hintId}
            onChange={event => setComment(event.target.value)}
            disabled={busy}
          />
          <span className="field-hint" id={hintId}>
            {t.rating.commentHint(MAX_COMMENT_LENGTH)} {comment.length}/{MAX_COMMENT_LENGTH}
          </span>
          <span className="rating-comment-actions">
            <button type="submit" className="button button-small button-primary" disabled={busy}>
              {t.rating.saveComment}
            </button>
            <button type="button" className="button button-small" onClick={() => setWriting(false)} disabled={busy}>
              {t.common.cancel}
            </button>
          </span>
        </form>
      )}
    </div>
  );
}
