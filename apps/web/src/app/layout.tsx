import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Agency - Consulenza & Soluzioni AI per Imprese e Professionisti',
  description: 'Sviluppiamo assistenti WhatsApp h24, segreterie virtuali intelligenti, agenti documentali e lead generation arricchita per Studi Professionali, HORECA ed E-commerce.',
  icons: {
    icon: [{ url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  // iPhone: app a tutto schermo quando aggiunta alla schermata Home
  appleWebApp: { capable: true, title: 'CRM', statusBarStyle: 'black' },
  // iPhone con iOS meno recenti leggono ancora il vecchio nome del meta
  other: { 'apple-mobile-web-app-capable': 'yes' },
};

export const viewport: Viewport = {
  themeColor: '#070a12',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="it" className="dark">
      <body className="min-h-screen bg-[#090d16] text-slate-100 antialiased selection:bg-blue-600 selection:text-white">
        {children}
      </body>
    </html>
  );
}
