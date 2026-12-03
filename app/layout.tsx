import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'Safari Backend', description: 'Dashboard für Chatter und Management' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b0f0e' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="de"><body>{children}</body></html>;
}
