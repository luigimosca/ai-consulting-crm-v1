'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { 
  LayoutDashboard, 
  Users, 
  Building2,
  Search, 
  Sparkles, 
  Globe, 
  LogOut, 
  Bot, 
  ShieldCheck,
  Menu,
  X,
  FileText,
  Briefcase,
  FolderKanban,
  CheckSquare,
  Files,
  Workflow,
  Settings,
  Megaphone,
  Calendar,
  Share2,
  BookUser,
  Plus,
  ListChecks,
  UserPlus,
  ListPlus,
  CalendarPlus,
  PhoneCall,
  RotateCcw,
} from 'lucide-react';
import { cn, APP_VERSION } from '@/lib/utils';

export function Sidebar({ user }: { user?: { name: string; email: string; role: string; limitedAccess?: boolean } | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);

  const mainNav = [
    {
      label: 'Oggi',
      href: '/crm',
      icon: LayoutDashboard,
      active: pathname === '/crm',
    },
    {
      label: 'Task',
      href: '/crm/da-fare',
      icon: ListChecks,
      active: pathname.startsWith('/crm/da-fare'),
    },
    {
      label: 'Cerca',
      href: '/crm/cerca',
      icon: Search,
      active: pathname.startsWith('/crm/cerca'),
    },
  ];

  // Il "+" in alto: crea al volo, da qualsiasi pagina
  const plusItems = [
    { label: 'Nuova attività', hint: 'Cosa fare, quando, per chi', href: '/crm/da-fare/nuova', icon: ListPlus },
    { label: 'Nuovo contatto', hint: 'Nome e numero', href: '/crm/contacts?nuovo=contatto', icon: UserPlus },
    { label: 'Appuntamento', hint: 'Anche con Google Meet', href: '/crm/calendar?nuovo=appuntamento', icon: CalendarPlus },
    { label: 'Richiamata', hint: 'Da richiamare in un giorno e ora', href: '/crm/calendar?nuovo=richiamata', icon: RotateCcw },
    { label: 'Registra chiamata', hint: 'Esito di una telefonata', href: '/crm/calendar?nuovo=chiamata', icon: PhoneCall },
  ];

  const anagraficheNav = [
    {
      label: 'Rubrica',
      href: '/crm/contacts',
      icon: BookUser,
      active: pathname.startsWith('/crm/contacts'),
    },
    {
      label: 'Prospect & Pipeline',
      href: '/crm/leads',
      icon: Users,
      active: pathname.startsWith('/crm/leads'),
    },
    {
      label: 'Clienti',
      href: '/crm/companies',
      icon: Building2,
      active: pathname.startsWith('/crm/companies'),
    },
    {
      label: 'Calendario & Chiamate',
      href: '/crm/calendar',
      icon: Calendar,
      active: pathname.startsWith('/crm/calendar'),
    },
    {
      label: 'Lead Gen Territoriale',
      href: '/crm/lead-gen',
      icon: Search,
      active: pathname === '/crm/lead-gen',
    },
    {
      label: 'Preventivi',
      href: '/crm/quotes',
      icon: FileText,
      active: pathname.startsWith('/crm/quotes'),
    },
  ];

  const operationalNav = [
    {
      label: 'Commesse',
      href: '/crm/commesse',
      icon: Briefcase,
      active: pathname.startsWith('/crm/commesse'),
    },
    {
      label: 'Progetti',
      href: '/crm/projects',
      icon: FolderKanban,
      active: pathname.startsWith('/crm/projects'),
    },
    {
      label: 'Compiti & Attività',
      href: '/crm/tasks',
      icon: CheckSquare,
      active: pathname.startsWith('/crm/tasks'),
    },
    {
      label: 'Marketing Hub',
      href: '/crm/marketing',
      icon: Megaphone,
      active: pathname.startsWith('/crm/marketing'),
    },
    {
      label: 'Local Growth & Social',
      href: '/crm/local-growth',
      icon: Share2,
      active: pathname.startsWith('/crm/local-growth'),
    },
    {
      label: 'Documenti',
      href: '/crm/documents',
      icon: Files,
      active: pathname.startsWith('/crm/documents'),
    },
    {
      label: 'Enrichment AI',
      href: '/crm/enrichment',
      icon: Sparkles,
      active: pathname.startsWith('/crm/enrichment'),
    },
  ];

  const adminNav = [
    {
      label: 'Team & Permessi',
      href: '/crm/team',
      icon: ShieldCheck,
      active: pathname.startsWith('/crm/team'),
    },
    {
      label: 'Modelli di Processo',
      href: '/crm/process-templates',
      icon: Workflow,
      active: pathname.startsWith('/crm/process-templates'),
    },
    {
      label: 'Impostazioni',
      href: '/crm/settings',
      icon: Settings,
      active: pathname.startsWith('/crm/settings'),
    },
  ];

  const bottomBarItems = [
    {
      label: 'Oggi',
      href: '/crm',
      icon: LayoutDashboard,
      active: pathname === '/crm',
    },
    {
      // Sul telefono la rubrica è il punto di partenza: da lì si apre ogni scheda
      label: 'Rubrica',
      href: '/crm/contacts',
      icon: BookUser,
      active: pathname.startsWith('/crm/contacts') || pathname.startsWith('/crm/companies'),
    },
    {
      // Prospect resta nel menu e nei collegamenti rapidi di Oggi
      label: 'Task',
      href: '/crm/da-fare',
      icon: ListChecks,
      active: pathname.startsWith('/crm/da-fare'),
    },
    {
      // Progetti e Admin restano nel menu "Altro" e nei collegamenti rapidi di Oggi
      label: 'Calendario',
      href: '/crm/calendar',
      icon: Calendar,
      active: pathname.startsWith('/crm/calendar'),
    },
    {
      // Il resto del menu si apre con le tre righe in alto a sinistra
      label: 'Cerca',
      href: '/crm/cerca',
      icon: Search,
      active: pathname.startsWith('/crm/cerca'),
    },
  ];

  // Accesso limitato: solo le sezioni che lavorano sulle schede e sui progetti assegnati
  const limited = !!user?.limitedAccess;
  const LIMITED_HREFS = new Set(['/crm/contacts', '/crm/calendar', '/crm/projects', '/crm/tasks']);
  const allowNav = <T extends { href: string }>(items: T[]) => (limited ? items.filter((i) => LIMITED_HREFS.has(i.href)) : items);
  const bottomItems = limited
    ? [
        { label: 'Rubrica', href: '/crm/contacts', icon: BookUser, active: pathname.startsWith('/crm/contacts') || pathname.startsWith('/crm/leads') || pathname.startsWith('/crm/companies') },
        { label: 'Calendario', href: '/crm/calendar', icon: Calendar, active: pathname.startsWith('/crm/calendar') },
        { label: 'Progetti', href: '/crm/projects', icon: FolderKanban, active: pathname.startsWith('/crm/projects') },
        { label: 'Compiti', href: '/crm/tasks', icon: CheckSquare, active: pathname.startsWith('/crm/tasks') },
      ]
    : bottomBarItems;

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  const closeDrawer = () => {
    setIsMobileDrawerOpen(false);
  };

  return (
    <>
      {/* 1. TOP MOBILE HEADER BAR (md:hidden) */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-slate-950/95 border-b border-slate-800 backdrop-blur-md">
        <Link href={limited ? '/crm/contacts' : '/crm'} className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/20">
            <Bot className="h-4 w-4 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-bold tracking-tight text-white leading-tight">AI Agency CRM</h1>
              <span className="text-[9px] bg-blue-500/15 text-blue-400 border border-blue-500/30 px-1.5 py-0.2 rounded font-mono font-medium">{APP_VERSION}</span>
            </div>
            <span className="text-[9px] text-slate-400 font-medium tracking-wider uppercase block">Suite Backoffice</span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {!limited && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setPlusOpen((v) => !v)}
                aria-expanded={plusOpen}
                aria-haspopup="menu"
                aria-label="Crea nuovo"
                className="p-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-500"
              >
                <Plus className="h-5 w-5" />
              </button>
              {plusOpen && (
                <>
                  <button type="button" aria-label="Chiudi menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setPlusOpen(false)} />
                  <div role="menu" className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
                    {plusItems.map(({ label, hint, href, icon: Icon }, i) => (
                      <Link
                        key={href}
                        href={href}
                        role="menuitem"
                        onClick={(e) => {
                          setPlusOpen(false);
                          // Già su quella pagina: niente ricarica, la pagina apre da sola il modulo giusto
                          const [path, query] = href.split('?');
                          const nuovo = new URLSearchParams(query || '').get('nuovo');
                          if (nuovo && path === pathname) {
                            e.preventDefault();
                            window.dispatchEvent(new CustomEvent('crm:nuovo', { detail: nuovo }));
                          }
                        }}
                        className={cn('flex items-start gap-3 px-4 py-3 hover:bg-slate-800', i > 0 && 'border-t border-slate-800')}
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-blue-300" />
                        <span>
                          <span className="block text-sm font-medium text-slate-100">{label}</span>
                          <span className="block text-xs text-slate-400">{hint}</span>
                        </span>
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="h-7 w-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-[10px] text-blue-400">
            {user?.name ? user.name.slice(0, 2).toUpperCase() : 'AG'}
          </div>
          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(!isMobileDrawerOpen)}
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
            aria-label="Apri menu"
          >
            {isMobileDrawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* 2. MOBILE DRAWER SLIDE-OVER (md:hidden) */}
      {isMobileDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity animate-in fade-in"
            onClick={closeDrawer}
          />

          {/* Drawer Panel */}
          <div className="relative w-72 max-w-[85vw] bg-slate-950 border-r border-slate-800 flex flex-col justify-between h-full shadow-2xl z-10 animate-in slide-in-from-left duration-200">
            <div>
              {/* Drawer Brand Header */}
              <div className="p-4 border-b border-slate-800/80 flex items-center justify-between">
                <Link href="/crm" onClick={closeDrawer} className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/20">
                    <Bot className="h-4 w-4 text-white" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h1 className="text-sm font-bold tracking-tight text-white leading-tight">AI Agency CRM</h1>
                      <span className="text-[9px] bg-blue-500/15 text-blue-400 border border-blue-500/30 px-1.5 py-0.2 rounded font-mono font-medium">{APP_VERSION}</span>
                    </div>
                    <span className="text-[9px] text-blue-400 font-medium tracking-wider uppercase">Menu Navigazione</span>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={closeDrawer}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Navigation Links */}
              <nav className="p-3 space-y-4 overflow-y-auto max-h-[calc(100vh-160px)]">
                <div className={limited ? 'hidden' : undefined}>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Principale
                  </div>
                  {allowNav(mainNav).map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={closeDrawer}
                        className={cn(
                          'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                          item.active
                            ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                        )}
                      >
                        <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>

                <div>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Anagrafiche
                  </div>
                  {allowNav(anagraficheNav).map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={closeDrawer}
                        className={cn(
                          'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                          item.active
                            ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                        )}
                      >
                        <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>

                <div>
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Ciclo Operativo
                  </div>
                  {allowNav(operationalNav).map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={closeDrawer}
                        className={cn(
                          'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                          item.active
                            ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                        )}
                      >
                        <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>

                {(!user || user.role === 'admin') && (
                  <div>
                    <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-purple-400">
                      Area Admin
                    </div>
                    {adminNav.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={closeDrawer}
                          className={cn(
                            'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                            item.active
                              ? 'bg-purple-600/15 text-purple-300 border border-purple-500/30 font-semibold'
                              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                          )}
                        >
                          <Icon className={cn('h-4 w-4', item.active ? 'text-purple-400' : 'text-slate-400')} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-800">
                  <Link
                    href="/"
                    target="_blank"
                    onClick={closeDrawer}
                    className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-slate-900/80 transition-colors"
                  >
                    <Globe className="h-4 w-4 text-slate-400" />
                    <span>Sito Pubblico & Demo</span>
                  </Link>
                </div>
              </nav>
            </div>

            {/* Mobile Drawer Footer with User & Logout */}
            <div className="p-4 border-t border-slate-800/80 bg-slate-900/50 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs text-blue-400">
                    {user?.name ? user.name.slice(0, 2).toUpperCase() : 'AG'}
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-xs font-semibold text-slate-200 truncate">{user?.name || 'Operatore'}</p>
                    <div className="flex items-center gap-1 text-[10px] text-slate-400">
                      <ShieldCheck className="h-3 w-3 text-emerald-400" />
                      <span className="capitalize">{user?.role || 'admin'}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  title="Esci"
                  className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 rounded-lg transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>

              <div className="pt-2.5 border-t border-slate-800/60 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                <span className="text-slate-400 font-medium">Versione {APP_VERSION}</span>
                <span className="flex items-center gap-1.5 text-emerald-400 font-sans text-[10px]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. MOBILE BOTTOM NAVIGATION BAR (md:hidden) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 border-t border-slate-800 backdrop-blur-md px-2 py-1.5 flex items-center justify-around shadow-lg">
        {bottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-medium transition-colors',
                item.active
                  ? 'text-blue-400 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              )}
            >
              <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
              <span className="truncate max-w-[65px] text-center">{item.label}</span>
            </Link>
          );
        })}

        {limited && (
          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(true)}
            className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-lg text-[10px] font-medium text-slate-400 hover:text-slate-200"
          >
            <Menu className="h-4 w-4 text-slate-400" />
            <span>Altro</span>
          </button>
        )}
      </nav>

      {/* 4. DESKTOP PERMANENT SIDEBAR (hidden md:flex) */}
      <aside className="hidden md:flex w-64 border-r border-slate-800 bg-slate-950/90 flex-col justify-between h-screen sticky top-0 backdrop-blur-md shrink-0">
        <div className="overflow-y-auto max-h-[calc(100vh-100px)]">
          {/* Brand */}
          <div className="p-5 border-b border-slate-800/80 flex items-center justify-between">
            <Link href="/crm" className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center shadow-md shadow-blue-500/20">
                <Bot className="h-5 w-5 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-white">AI Agency CRM</h1>
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[10px] bg-blue-500/15 text-blue-400 border border-blue-500/30 px-1.5 py-0.2 rounded font-mono font-medium">
                    {APP_VERSION}
                  </span>
                  <span className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">Suite</span>
                </div>
              </div>
            </Link>
          </div>

          {/* Navigation Sections */}
          <nav className="p-3 space-y-3">
            <div className={limited ? 'hidden' : undefined}>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Principale
              </div>
              {allowNav(mainNav).map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                      item.active
                        ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 font-semibold'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                    )}
                  >
                    <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <div>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Anagrafiche
              </div>
              {allowNav(anagraficheNav).map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                      item.active
                        ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 font-semibold'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                    )}
                  >
                    <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <div>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Ciclo Operativo
              </div>
              {allowNav(operationalNav).map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                      item.active
                        ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 font-semibold'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                    )}
                  >
                    <Icon className={cn('h-4 w-4', item.active ? 'text-blue-400' : 'text-slate-400')} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>

            {(!user || user.role === 'admin') && (
              <div>
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-purple-400">
                  Area Admin
                </div>
                {adminNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                        item.active
                          ? 'bg-purple-600/15 text-purple-300 border border-purple-500/30 font-semibold'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80'
                      )}
                    >
                      <Icon className={cn('h-4 w-4', item.active ? 'text-purple-400' : 'text-slate-400')} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-slate-800/60">
              <Link
                href="/"
                target="_blank"
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-slate-900/80 transition-colors"
              >
                <Globe className="h-4 w-4 text-slate-400" />
                <span>Sito Pubblico & Demo</span>
              </Link>
            </div>
          </nav>
        </div>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-800/80 bg-slate-900/40 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs text-blue-400">
                {user?.name ? user.name.slice(0, 2).toUpperCase() : 'AG'}
              </div>
              <div className="overflow-hidden">
                <p className="text-xs font-semibold text-slate-200 truncate">{user?.name || 'Operatore'}</p>
                <div className="flex items-center gap-1 text-[10px] text-slate-400">
                  <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  <span className="capitalize">{user?.role || 'admin'}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Esci"
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 rounded-lg transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>

          <div className="pt-2.5 border-t border-slate-800/60 flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span className="text-slate-400 font-medium">Versione {APP_VERSION}</span>
            <span className="flex items-center gap-1.5 text-emerald-400 font-sans text-[10px]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Live
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
