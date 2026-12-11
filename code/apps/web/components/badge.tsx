import type { ReactNode } from 'react';

// A small status label; the tone only colours it, the text always says what it means

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

// A status value as read in a table: "pending_review" becomes "pending review"
export const statusLabel = (value: string) => value.replaceAll('_', ' ');
