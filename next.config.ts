import type { NextConfig } from 'next';
const config: NextConfig = {
  poweredByHeader: false,
  // Browser fragen manchmal von sich aus nach /favicon.ico; ohne diese Regel gibt das ein 404 (und einen gelegentlich roten Klick-Test).
  async rewrites() { return [{ source: '/favicon.ico', destination: '/icon.svg' }]; },
};
export default config;
