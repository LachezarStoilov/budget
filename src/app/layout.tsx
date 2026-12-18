import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister';
import './globals.css';

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Семеен Бюджет',
  description: 'Семеен бюджет и паричен поток в EUR',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#07080d',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="bg" className={inter.variable}>
      <body className="font-sans bg-[#07080d] text-zinc-100 antialiased selection:bg-emerald-500/30">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
