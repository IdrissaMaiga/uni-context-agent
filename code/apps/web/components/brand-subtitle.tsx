'use client';

import { useI18n } from '../lib/i18n/context.tsx';

// The subtitle under the product name, in the language of the page
export function BrandSubtitle() {
  return <span className="brand-subtitle">{useI18n().t.brand.subtitle}</span>;
}
