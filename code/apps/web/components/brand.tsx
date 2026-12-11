import { BrandSubtitle } from './brand-subtitle.tsx';
import { LogoMark } from './icons.tsx';

// The product name with its mark, in the sidebar, the top bar and the sign-in card; the name stays
// as it is in both languages, the subtitle follows the page

export const PRODUCT_NAME = 'Uni Context Agent';
// The English subtitle, for places without a page language (the catalogues hold both)
export const PRODUCT_SUBTITLE = 'Óbuda University study assistant';

export function Brand({ size = 'medium' }: { size?: 'small' | 'medium' | 'large' }) {
  return (
    <span className={`brand brand-${size}`}>
      <LogoMark size={size === 'large' ? 48 : size === 'small' ? 28 : 34} />
      <span className="brand-text">
        <span className="brand-name">{PRODUCT_NAME}</span>
        {size !== 'small' && <BrandSubtitle />}
      </span>
    </span>
  );
}
