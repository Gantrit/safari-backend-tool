import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'Safari Backend', description: 'Dashboard for chatters and management' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b0f0e' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
