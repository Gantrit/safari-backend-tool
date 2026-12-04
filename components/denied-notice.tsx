'use client';

import { useSearchParams } from 'next/navigation';

// Hinweis nach Weiterleitung von einer gesperrten Seite (?denied=traffic).
export function DeniedNotice({ text }: { text: string }) {
  const denied = useSearchParams().get('denied');
  if (!denied) return null;
  return <p className="notice small" role="alert">{text}</p>;
}
