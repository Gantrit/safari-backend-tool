'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

// Seitenleiste. Am Handy steht nur die Kopfzeile mit Logo und Menü-Knopf; das Menü klappt darunter auf
// und schließt sich nach der Wahl einer Seite, mit Escape oder per Klick daneben.
export function Sidebar({ labels, children }: { labels: { menu: string; close: string }; children: React.ReactNode }) {
  const path = usePathname();
  // Merkt sich, auf welcher Seite das Menü geöffnet wurde: nach einem Seitenwechsel ist es dadurch von selbst zu.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const box = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpenOn(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpenOn(null); button.current?.focus(); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return <aside className="sidebar" ref={box} data-open={open ? 'true' : undefined}>
    <div className="side-top">
      <Link href="/" className="brand"><span className="brand-mark">S</span><span><strong>SAFARI</strong><small>BACKEND</small></span></Link>
      <button type="button" ref={button} className="btn small menu-btn" aria-expanded={open} aria-controls="side-menu" onClick={() => setOpenOn(open ? null : path)}>
        <span aria-hidden="true">{open ? '✕' : '☰'}</span> {open ? labels.close : labels.menu}
      </button>
    </div>
    {/* Klick auf die aktuelle Seite wechselt den Pfad nicht, schließt das Menü aber auch. */}
    <div className="side-menu" id="side-menu" onClick={e => { if ((e.target as HTMLElement).closest('a')) setOpenOn(null); }}>{children}</div>
  </aside>;
}
