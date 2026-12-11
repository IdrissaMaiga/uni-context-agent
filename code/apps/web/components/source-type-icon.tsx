import type { SourceType } from '@rag/shared';
import { PastedTextIcon, PdfIcon, SpreadsheetIcon, WebPageIcon, WebsiteIcon, WordIcon } from './icons.tsx';

// The icon of a source type (architecture.md, Section 4.1), shared by the admin pages and the chat.
// Decorative: the row that holds it names the type in text or in its label.

const ICONS = { web_page: WebPageIcon, pdf: PdfIcon, word: WordIcon, spreadsheet: SpreadsheetIcon, text: PastedTextIcon, website: WebsiteIcon } as const;

export function SourceTypeIcon({ type, size = 18, className }: { type: SourceType; size?: number; className?: string }) {
  const Icon = ICONS[type];
  return <Icon size={size} className={className ? `source-type-icon source-type-${type} ${className}` : `source-type-icon source-type-${type}`} />;
}
