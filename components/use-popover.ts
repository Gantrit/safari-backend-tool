import { useEffect, useRef, useState } from 'react';

// Gemeinsames Verhalten der Overlays (Kalender, Spaltenauswahl): Klick daneben oder Escape schließt,
// der Fokus springt beim Öffnen hinein und nach Escape zurück auf den Knopf.
export function usePopover<T extends HTMLElement>() {
  const [open, setOpen] = useState(false);
  const box = useRef<T>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = box.current?.querySelector<HTMLElement>('[role="dialog"]');
    (dialog?.querySelector<HTMLElement>('[aria-current="true"]') ?? dialog?.querySelector<HTMLElement>('a, button, input'))?.focus({ preventScroll: true });
    const close = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    // Wer mit Tab aus dem Overlay hinausgeht, schließt es.
    const leave = (e: FocusEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    document.addEventListener('focusin', leave);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); document.removeEventListener('focusin', leave); };
  }, [open]);
  return { open, setOpen, box, trigger };
}
