import type { MetadataRoute } from 'next';
import { PRODUCT_NAME } from '../components/brand.tsx';
import { hu } from '../lib/i18n/hu.ts';

// The web application manifest, so that a phone keeps the assistant on its home screen with the
// icon and opens it on the chat
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: PRODUCT_NAME,
    short_name: PRODUCT_NAME,
    description: hu.brand.subtitle,
    lang: 'hu',
    start_url: '/chat',
    display: 'standalone',
    background_color: '#f6f7fb',
    theme_color: '#1f2a6b',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' }
    ]
  };
}
