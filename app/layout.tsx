import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
const inter = Inter({ subsets: ['latin'] });
export const metadata: Metadata = { title: 'QUATTROCCHI | Tourenplaner', manifest: '/manifest.json', appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Quattrocchi' } };
export const viewport: Viewport = { themeColor: '#fbbf24', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="de" className="dark"><body className={`${inter.className} bg-zinc-950 text-zinc-100 antialiased`}>{children}</body></html>);
}
