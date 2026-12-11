'use client';

import { usePathname } from 'next/navigation';
import { useI18n } from '../lib/i18n/context.tsx';

// The views of the admin area as links, the current one marked (architecture.md, Section 3.1)

const ADMIN_HREFS = ['/admin', '/admin/sources', '/admin/tags', '/admin/jobs', '/admin/history', '/admin/ratings', '/admin/users'] as const;

export function currentView(pathname: string): string {
  // The discovery runs belong to the sources
  if (pathname === '/admin/discover' || pathname.startsWith('/admin/discover/')) return '/admin/sources';
  const match = [...ADMIN_HREFS].reverse().find(href => (href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`)));
  return match ?? '/admin';
}

export function AdminTabs() {
  const { t } = useI18n();
  const current = currentView(usePathname() ?? '/admin');
  const tabs = t.admin.tabs;
  const views = [
    { href: '/admin' as const, label: tabs.overview },
    { href: '/admin/sources' as const, label: tabs.sources },
    { href: '/admin/tags' as const, label: tabs.tags },
    { href: '/admin/jobs' as const, label: tabs.jobs },
    { href: '/admin/history' as const, label: tabs.history },
    { href: '/admin/ratings' as const, label: tabs.ratings },
    { href: '/admin/users' as const, label: tabs.users }
  ];
  return (
    <nav className="admin-tabs" aria-label={tabs.label}>
      {views.map(view => (
        <a key={view.href} href={view.href} aria-current={view.href === current ? 'page' : undefined}>
          {view.label}
        </a>
      ))}
    </nav>
  );
}
