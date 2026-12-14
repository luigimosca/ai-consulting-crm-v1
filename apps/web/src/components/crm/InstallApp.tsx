'use client';

/**
 * App installabile (PWA):
 * - registra il service worker (in produzione; in sviluppo solo con localStorage "pwa.dev" = "1");
 * - sul telefono, se il CRM non è ancora installato, propone "Installa l'app":
 *   su Android con il pulsante di sistema, su iPhone spiegando "Condividi → Aggiungi alla schermata Home".
 */

import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

const DISMISS_KEY = 'pwa.installDismissedAt';
const DISMISS_DAYS = 30;

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // iPhone
    (navigator as any).standalone === true
  );
}

function isIos() {
  const ua = navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86400000;
  } catch {
    return false;
  }
}

export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [mode, setMode] = useState<'android' | 'ios' | null>(null);

  // Service worker
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const devOptIn = (() => {
      try {
        return localStorage.getItem('pwa.dev') === '1';
      } catch {
        return false;
      }
    })();
    if (process.env.NODE_ENV !== 'production' && !devOptIn) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }, []);

  // Proposta di installazione (solo telefono e tablet, solo se non già installata)
  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (!touch) return;

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
      setMode('android');
    };
    const onInstalled = () => {
      setMode(null);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    if (isIos()) setMode('ios');
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    setMode(null);
  };

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    setPrompt(null);
    if (choice.outcome === 'accepted') setMode(null);
  };

  if (!mode) return null;

  return (
    <div
      role="region"
      aria-label="Installa l'app"
      className="fixed inset-x-3 bottom-20 z-40 rounded-2xl border border-slate-700 bg-slate-900/95 p-3 shadow-2xl shadow-black/50 backdrop-blur md:hidden"
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white">Installa il CRM sul telefono</p>
          {mode === 'android' ? (
            <p className="mt-0.5 text-xs text-slate-300">Icona sulla schermata Home, a tutto schermo, accesso sempre pronto.</p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-300">
              Tocca <Share className="inline h-3.5 w-3.5 -translate-y-px" aria-label="Condividi" /> in basso, poi{' '}
              <strong className="font-semibold text-slate-100">Aggiungi alla schermata Home</strong>.
            </p>
          )}
          {mode === 'android' && (
            <button
              type="button"
              onClick={install}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500"
            >
              <Download className="h-4 w-4" /> Installa
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Non ora"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
