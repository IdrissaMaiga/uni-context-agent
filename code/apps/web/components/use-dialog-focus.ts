'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

// The keyboard behaviour of a modal panel (the menu and the sources sheet on a narrow screen):
// while it is open, focus moves into it, Tab and Shift+Tab stay inside it and Escape closes it;
// when it closes, focus returns to the control that was focused before it opened.

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(element => !element.closest('[hidden], [inert]') && element.getClientRects().length > 0);
}

export function useDialogFocus(ref: RefObject<HTMLElement | null>, active: boolean, onClose: () => void, initial?: RefObject<HTMLElement | null>): void {
  // The latest close action, so that a new function on every render does not move focus again
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const container = ref.current;
    if (!active || !container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = initial?.current ?? focusableIn(container)[0] ?? container;
    // A panel that slides in is still hidden for the first frame of its transition, and a hidden
    // control takes no focus: try again on the next frames until it does
    let frames = 0;
    let frame = 0;
    const place = () => {
      first.focus();
      if (document.activeElement !== first && frames++ < 30) frame = requestAnimationFrame(place);
    };
    place();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusableIn(container);
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const head = items[0]!;
      const tail = items.at(-1)!;
      if (event.shiftKey && (document.activeElement === head || !container.contains(document.activeElement))) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && (document.activeElement === tail || !container.contains(document.activeElement))) {
        event.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      // Back to where the reader was, when that control is still on the page
      if (previous && previous.isConnected) previous.focus();
    };
  }, [ref, active, initial]);
}

// True while the media query matches; false on the server and before the first effect
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener?.('change', update);
    return () => list.removeEventListener?.('change', update);
  }, [query, setMatches]);
  return matches;
}

