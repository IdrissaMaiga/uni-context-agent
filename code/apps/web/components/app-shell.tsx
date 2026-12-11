'use client';

import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n/context.tsx';
import { Brand } from './brand.tsx';
import { CloseIcon, MenuIcon } from './icons.tsx';
import { useDialogFocus, useMediaQuery } from './use-dialog-focus.ts';

// The frame of the signed-in pages: the sidebar with the product name, the page's own sidebar part
// (the conversations on the chat page) and the account links at its foot, and the main column,
// which the skip link of the root layout names. On a narrow screen the sidebar slides in behind the
// menu button of the top bar as a modal panel: focus moves to its close button and stays inside it,
// and a choice inside it, the backdrop or the Escape key closes it and returns focus to the menu
// button.

const ShellContext = createContext<{ closeMenu(): void }>({ closeMenu() {} });

// For the parts inside the sidebar that should close it on a narrow screen after a choice
export const useShell = () => useContext(ShellContext);

export function AppShell({ nav, sidebar, children }: { nav?: ReactNode; sidebar?: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const shell = useMemo(() => ({ closeMenu: () => setOpen(false) }), []);
  const narrow = useMediaQuery('(max-width: 899px)');
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const modal = open && narrow;

  useDialogFocus(panel, modal, shell.closeMenu, closeButton);

  return (
    <ShellContext.Provider value={shell}>
      <div className={open ? 'app-shell menu-open' : 'app-shell'}>
        <header className="app-topbar">
          <button type="button" className="icon-button" aria-label={t.shell.openMenu} aria-expanded={open} aria-controls="app-sidebar" onClick={() => setOpen(true)}>
            <MenuIcon size={20} />
          </button>
          <Brand size="small" />
        </header>
        <section
          id="app-sidebar"
          ref={panel}
          className="app-sidebar"
          aria-label={t.shell.menu}
          role={modal ? 'dialog' : 'complementary'}
          {...(modal && { 'aria-modal': true })}
        >
          <div className="sidebar-head">
            <a href="/chat" className="brand-link">
              <Brand />
            </a>
            <button ref={closeButton} type="button" className="icon-button sidebar-close" aria-label={t.shell.closeMenu} onClick={() => setOpen(false)}>
              <CloseIcon size={20} />
            </button>
          </div>
          <div className="sidebar-body">{sidebar}</div>
          {nav && <div className="sidebar-foot">{nav}</div>}
        </section>
        <div className="app-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
        <main className="app-main" id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </ShellContext.Provider>
  );
}
