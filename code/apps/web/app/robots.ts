import type { MetadataRoute } from 'next';

// /robots.txt: the API routes, the public API of Section 6.6 among them, are excluded from crawling;
// its answers also carry X-Robots-Tag: noindex, and so is the source archive of the thesis. /llms.txt
// and the developer page stay readable.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: ['/api/', '/archive/'] }] };
}
