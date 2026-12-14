import type { MetadataRoute } from 'next';

// Rende il CRM installabile sul telefono ("Aggiungi a schermata Home")
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/crm',
    name: 'AI Agency CRM',
    short_name: 'CRM',
    description: 'Prospect, chiamate, preventivi, progetti e attività.',
    lang: 'it',
    start_url: '/crm',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#070a12',
    theme_color: '#070a12',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Prospect', short_name: 'Prospect', url: '/crm/leads', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Attività', short_name: 'Attività', url: '/crm/tasks', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Calendario', short_name: 'Calendario', url: '/crm/calendar', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
