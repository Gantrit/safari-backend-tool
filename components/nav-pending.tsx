'use client';

import Link from 'next/link';
import { createContext, useContext, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

// Filterwechsel (Creator, Zeitraum) laufen als Transition: die alte Seite bleibt sichtbar,
// ein Ladebalken zeigt sofort, dass geklickt wurde.
const Ctx = createContext<{ go: (href: string) => void; pending: boolean; target: string | null }>({ go: () => {}, pending: false, target: null });
export const useNav = () => useContext(Ctx);

export function PendingProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const go = (href: string) => { setTarget(href); start(() => router.push(href, { scroll: false })); };
  return <Ctx.Provider value={{ go, pending, target: pending ? target : null }}>
    <main className="content" data-pending={pending ? 'true' : undefined} aria-busy={pending}>
      {pending && <div className="progress" role="progressbar" aria-label="Loading" />}
      {children}
    </main>
  </Ctx.Provider>;
}

// data-target: der angeklickte Filter sieht sofort gewählt aus, auch wenn die Daten noch laden (CSS).
export function NavLink({ href, className, current, children }: { href: string; className?: string; current?: boolean; children: React.ReactNode }) {
  const { go, target } = useNav();
  return <Link href={href} className={className} aria-current={current ? 'true' : undefined} data-target={target === href ? '' : undefined} prefetch={false}
    onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); go(href); }}>{children}</Link>;
}
