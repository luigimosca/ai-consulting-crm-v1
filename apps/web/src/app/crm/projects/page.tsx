'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import {
  FolderKanban,
  Search,
  Briefcase,
  Calendar,
  Eye,
  CheckCircle2,
  Clock,
  User,
  Plus,
  Building2,
  Sparkles,
  ShieldCheck,
  Layers,
  Filter,
  AlertTriangle,
  ChevronRight,
} from 'lucide-react';

const STATUS_ORDER: Record<string, number> = { in_corso: 0, pianificato: 1, in_pausa: 2, completato: 3, annullato: 4 };

function formatShortDate(value: string | null | undefined): string {
  if (!value) return '';
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

export default function ProjectsListPage() {
  const router = useRouter();
  const [projectsList, setProjectsList] = useState<any[]>([]);
  const [today, setToday] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  // Modal State
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ordersList, setOrdersList] = useState<any[]>([]);
  const [leadsList, setLeadsList] = useState<any[]>([]);
  const [companiesList, setCompaniesList] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);

  const [newProjectForm, setNewProjectForm] = useState({
    projectType: 'client' as 'internal' | 'presales' | 'client',
    title: '',
    description: '',
    orderId: '',
    leadId: '',
    companyId: '',
    managerId: '',
    startDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    budgetHours: 40,
    status: 'pianificato',
  });

  const fetchProjects = async () => {
    setIsLoading(true);
    try {
      let url = `/api/projects?t=${Date.now()}`;
      if (statusFilter !== 'all') url += `&status=${statusFilter}`;
      if (typeFilter !== 'all') url += `&projectType=${typeFilter}`;
      if (searchQuery) url += `&q=${encodeURIComponent(searchQuery)}`;

      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setProjectsList(data.projects || []);
        if (data.today) setToday(data.today);
      }
    } catch (err) {
      console.error('Failed to load projects:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchDependencies = async () => {
    try {
      const [ordRes, leadRes, compRes, usrRes] = await Promise.all([
        fetch('/api/orders'),
        fetch('/api/leads'),
        fetch('/api/companies'),
        fetch('/api/users'),
      ]);

      if (ordRes.ok) {
        const data = await ordRes.json();
        setOrdersList(data.orders || []);
      }
      if (leadRes.ok) {
        const data = await leadRes.json();
        setLeadsList(data.leads || []);
      }
      if (compRes.ok) {
        const data = await compRes.json();
        setCompaniesList(data.companies || []);
      }
      if (usrRes.ok) {
        const data = await usrRes.json();
        setUsersList(data.users || []);
      }
    } catch (err) {
      console.error('Failed to load project form dependencies:', err);
    }
  };

  // Search updates as you type (short pause to avoid a request per key).
  useEffect(() => {
    const timer = setTimeout(fetchProjects, searchQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [statusFilter, typeFilter, searchQuery]);

  // Projects that need attention first: late tasks, then nearest deadline; closed ones last.
  const sortedProjects = useMemo(() => {
    return [...projectsList].sort((a, b) => {
      const sa = STATUS_ORDER[a.status] ?? 5;
      const sb = STATUS_ORDER[b.status] ?? 5;
      const closedA = sa >= 3 ? 1 : 0;
      const closedB = sb >= 3 ? 1 : 0;
      if (closedA !== closedB) return closedA - closedB;
      if ((b.overdueTasks > 0 ? 1 : 0) !== (a.overdueTasks > 0 ? 1 : 0)) return (b.overdueTasks > 0 ? 1 : 0) - (a.overdueTasks > 0 ? 1 : 0);
      const da = a.nextDueDate || '9999';
      const dbb = b.nextDueDate || '9999';
      if (da !== dbb) return da < dbb ? -1 : 1;
      return sa - sb;
    });
  }, [projectsList]);

  const totals = useMemo(() => {
    const active = projectsList.filter((p) => p.status === 'in_corso' || p.status === 'pianificato');
    return {
      active: active.length,
      openTasks: active.reduce((n, p) => n + (p.openTasks || 0), 0),
      overdueTasks: active.reduce((n, p) => n + (p.overdueTasks || 0), 0),
    };
  }, [projectsList]);

  useEffect(() => {
    fetchDependencies();
  }, []);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectForm.title.trim()) return;

    setIsSubmitting(true);
    try {
      const payload: any = {
        projectType: newProjectForm.projectType,
        title: newProjectForm.title.trim(),
        description: newProjectForm.description || undefined,
        managerId: newProjectForm.managerId || undefined,
        startDate: newProjectForm.startDate || undefined,
        dueDate: newProjectForm.dueDate || undefined,
        budgetHours: Number(newProjectForm.budgetHours) || 0,
        status: newProjectForm.status,
      };

      if (newProjectForm.projectType === 'client') {
        if (newProjectForm.orderId) payload.orderId = newProjectForm.orderId;
        if (newProjectForm.companyId) payload.companyId = newProjectForm.companyId;
        if (newProjectForm.leadId) payload.leadId = newProjectForm.leadId;
      } else if (newProjectForm.projectType === 'presales') {
        if (newProjectForm.leadId) payload.leadId = newProjectForm.leadId;
      }

      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setIsNewProjectModalOpen(false);
        setNewProjectForm({
          projectType: 'client',
          title: '',
          description: '',
          orderId: '',
          leadId: '',
          companyId: '',
          managerId: '',
          startDate: new Date().toISOString().slice(0, 10),
          dueDate: '',
          budgetHours: 40,
          status: 'pianificato',
        });
        fetchProjects();
      } else {
        const errData = await res.json();
        alert(errData.error || 'Errore nella creazione del progetto');
      }
    } catch (err) {
      console.error('Error creating project:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pianificato':
        return <Badge variant="outline" className="bg-slate-800/80 text-slate-300 border-slate-700">Pianificato</Badge>;
      case 'in_corso':
        return <Badge variant="outline" className="bg-blue-500/15 text-blue-300 border-blue-500/30">In Corso</Badge>;
      case 'in_pausa':
        return <Badge variant="outline" className="bg-amber-500/15 text-amber-300 border-amber-500/30">In Pausa</Badge>;
      case 'completato':
        return <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30">Completato</Badge>;
      case 'annullato':
        return <Badge variant="outline" className="bg-rose-500/15 text-rose-300 border-rose-500/30">Annullato</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getTypeBadge = (type: string) => {
    switch (type) {
      case 'internal':
        return (
          <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 gap-1 text-xs">
            <ShieldCheck className="h-3 w-3" />
            <span>Interno</span>
          </Badge>
        );
      case 'presales':
        return (
          <Badge variant="outline" className="bg-purple-500/15 text-purple-300 border-purple-500/30 gap-1 text-xs">
            <Sparkles className="h-3 w-3" />
            <span>Pre-vendita</span>
          </Badge>
        );
      case 'client':
      default:
        return (
          <Badge variant="outline" className="bg-blue-500/15 text-blue-300 border-blue-500/30 gap-1 text-xs">
            <Building2 className="h-3 w-3" />
            <span>Cliente</span>
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Header: title, workload summary and main action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
            <FolderKanban className="h-5 w-5 text-blue-400" />
            Progetti
          </h1>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
              <strong className="font-semibold text-white">{totals.active}</strong> attivi
            </span>
            <span className="px-2 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">
              <strong className="font-semibold text-white">{totals.openTasks}</strong> attività aperte
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 px-2 py-1 rounded-lg border',
                totals.overdueTasks > 0
                  ? 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              )}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <strong className="font-semibold">{totals.overdueTasks}</strong> in ritardo
            </span>
          </div>
        </div>

        <Button onClick={() => setIsNewProjectModalOpen(true)} className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500">
          <Plus className="h-4 w-4" />
          <span>Nuovo progetto</span>
        </Button>
      </div>

      {/* Toolbar: type, search, status */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2 bg-slate-900/80 border border-slate-800 rounded-xl p-2">
        <div className="flex items-center gap-1 overflow-x-auto text-sm">
          <button
            onClick={() => setTypeFilter('all')}
            className={cn(
              'px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 shrink-0',
              typeFilter === 'all' ? 'bg-slate-700 text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            )}
          >
            <Layers className="h-4 w-4" />
            <span>Tutti</span>
          </button>
          <button
            onClick={() => setTypeFilter('client')}
            className={cn(
              'px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 shrink-0',
              typeFilter === 'client' ? 'bg-blue-600/30 text-blue-100' : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            )}
          >
            <Building2 className="h-4 w-4 text-blue-400" />
            <span>Clienti</span>
          </button>
          <button
            onClick={() => setTypeFilter('presales')}
            className={cn(
              'px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 shrink-0',
              typeFilter === 'presales' ? 'bg-purple-600/30 text-purple-100' : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            )}
          >
            <Sparkles className="h-4 w-4 text-purple-400" />
            <span>Pre-vendita</span>
          </button>
          <button
            onClick={() => setTypeFilter('internal')}
            className={cn(
              'px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1.5 shrink-0',
              typeFilter === 'internal' ? 'bg-emerald-600/30 text-emerald-100' : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            )}
          >
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Interni</span>
          </button>
        </div>
        <div className="flex flex-1 items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 z-10 h-4 w-4 text-slate-400 pointer-events-none" />
            <Input
              placeholder="Cerca per titolo, cliente, codice o commessa…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 bg-slate-950 border-slate-700 text-sm"
            />
          </div>
          <div className="w-44 shrink-0">
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-950 border-slate-700 text-sm w-full"
            aria-label="Filtra per stato"
          >
            <option value="all">Tutti gli stati</option>
            <option value="pianificato">Pianificato</option>
            <option value="in_corso">In corso</option>
            <option value="in_pausa">In pausa</option>
            <option value="completato">Completato</option>
            <option value="annullato">Annullato</option>
          </Select>
          </div>
        </div>
      </div>

      {/* Projects table: the whole row opens the project */}
      <Card className="bg-slate-950 border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/70 text-xs font-semibold text-slate-300 uppercase tracking-wide">
                <th className="py-2.5 px-4">Progetto</th>
                <th className="py-2.5 px-3">Stato</th>
                <th className="py-2.5 px-3">Attività</th>
                <th className="py-2.5 px-3">Prossima scadenza</th>
                <th className="py-2.5 px-3">Avanzamento</th>
                <th className="py-2.5 px-3">Responsabile</th>
                <th className="py-2.5 px-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {isLoading && projectsList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-300">
                    Caricamento progetti…
                  </td>
                </tr>
              ) : sortedProjects.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-300">
                    Nessun progetto con questi filtri. Premi &quot;Nuovo progetto&quot; per crearne uno.
                  </td>
                </tr>
              ) : (
                sortedProjects.map((p) => {
                  const client = p.companyName || p.leadCompanyName;
                  const dueState = !p.nextDueDate ? 'none' : p.nextDueDate < today ? 'late' : p.nextDueDate === today ? 'today' : 'future';
                  const closed = p.status === 'completato' || p.status === 'annullato';
                  return (
                    <tr
                      key={p.id}
                      onClick={() => router.push(`/crm/projects/${p.id}`)}
                      onKeyDown={(e) => e.key === 'Enter' && router.push(`/crm/projects/${p.id}`)}
                      tabIndex={0}
                      className={cn('cursor-pointer hover:bg-slate-900/70 focus:bg-slate-900/70 focus:outline-none transition-colors', closed && 'opacity-60')}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white leading-snug">{p.title}</div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-300">
                          {getTypeBadge(p.projectType)}
                          {client && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3.5 w-3.5 text-slate-400" />
                              {client}
                            </span>
                          )}
                          {p.orderCode && (
                            <span className="inline-flex items-center gap-1 text-indigo-300">
                              <Briefcase className="h-3.5 w-3.5" />
                              {p.orderCode}
                            </span>
                          )}
                          <span className="font-mono text-slate-400">{p.code}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3">{getStatusBadge(p.status)}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {p.totalTasks === 0 ? (
                          <span className="text-slate-400">Nessuna</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-slate-100">
                              <strong className="font-semibold">{p.openTasks}</strong>
                              <span className="text-slate-400"> aperte su {p.totalTasks}</span>
                            </span>
                            {p.overdueTasks > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-xs font-semibold">
                                {p.overdueTasks} in ritardo
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 max-w-[16rem]">
                        {dueState === 'none' ? (
                          <span className="text-slate-400">{p.openTasks > 0 ? 'Nessuna data' : '—'}</span>
                        ) : (
                          <div>
                            <div
                              className={cn(
                                'font-semibold',
                                dueState === 'late' ? 'text-rose-300' : dueState === 'today' ? 'text-amber-300' : 'text-slate-100'
                              )}
                            >
                              {dueState === 'today' ? 'Oggi' : formatShortDate(p.nextDueDate)}
                              {dueState === 'late' && ' · in ritardo'}
                            </div>
                            <div className="text-xs text-slate-300 truncate" title={p.nextDueTitle}>
                              {p.nextDueTitle}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2 w-36">
                          <div className="flex-1 bg-slate-800 h-2 rounded-full overflow-hidden">
                            <div
                              className={cn('h-full rounded-full', p.progressPercent >= 100 ? 'bg-emerald-500' : 'bg-blue-500')}
                              style={{ width: `${p.progressPercent || 0}%` }}
                            />
                          </div>
                          <span className="text-xs text-slate-200 tabular-nums w-9 text-right">{p.progressPercent || 0}%</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-200 whitespace-nowrap">
                        {p.managerName || <span className="text-slate-400">Non assegnato</span>}
                      </td>
                      <td className="py-3 px-2 text-slate-400">
                        <ChevronRight className="h-4 w-4" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal: Nuovo Progetto */}
      <Dialog
        isOpen={isNewProjectModalOpen}
        onClose={() => setIsNewProjectModalOpen(false)}
        title="Crea Nuovo Progetto"
        description="Seleziona la tipologia di progetto e compila i dettagli operativi."
        size="3xl"
      >
        <form onSubmit={handleCreateProject} className="space-y-5">
          {/* Project Type Selector Cards */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              Tipologia di Progetto *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => setNewProjectForm({ ...newProjectForm, projectType: 'client' })}
                className={cn(
                  'p-3.5 rounded-xl border text-left transition-all',
                  newProjectForm.projectType === 'client'
                    ? 'border-blue-500 bg-blue-500/15 text-white ring-1 ring-blue-500'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                )}
              >
                <div className="flex items-center gap-2 font-bold text-xs">
                  <Building2 className="h-4 w-4 text-blue-400" />
                  <span className="text-white">Progetto Cliente</span>
                </div>
                <p className="text-xs text-slate-300 mt-1.5 leading-snug">
                  Lavori contrattuali, commesse o progetti diretti per clienti.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setNewProjectForm({ ...newProjectForm, projectType: 'presales' })}
                className={cn(
                  'p-3.5 rounded-xl border text-left transition-all',
                  newProjectForm.projectType === 'presales'
                    ? 'border-purple-500 bg-purple-500/15 text-white ring-1 ring-purple-500'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                )}
              >
                <div className="flex items-center gap-2 font-bold text-xs">
                  <Sparkles className="h-4 w-4 text-purple-400" />
                  <span className="text-white">Pre-vendita / POC</span>
                </div>
                <p className="text-xs text-slate-300 mt-1.5 leading-snug">
                  Demo tecniche, proof-of-concept e studi prima della firma.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setNewProjectForm({ ...newProjectForm, projectType: 'internal' })}
                className={cn(
                  'p-3.5 rounded-xl border text-left transition-all',
                  newProjectForm.projectType === 'internal'
                    ? 'border-emerald-500 bg-emerald-500/15 text-white ring-1 ring-emerald-500'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                )}
              >
                <div className="flex items-center gap-2 font-bold text-xs">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span className="text-white">Interno / R&D</span>
                </div>
                <p className="text-xs text-slate-300 mt-1.5 leading-snug">
                  Sviluppo tool interni, formazione o R&D aziendale.
                </p>
              </button>
            </div>
          </div>

          {/* Conditional Entity Linking */}
          {newProjectForm.projectType === 'client' && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Commessa Collegata (opzionale se non ancora creata)
                </label>
                <Select
                  value={newProjectForm.orderId}
                  onChange={(e) => {
                    const selOrder = ordersList.find((o) => o.id === e.target.value);
                    setNewProjectForm({
                      ...newProjectForm,
                      orderId: e.target.value,
                      leadId: selOrder?.leadId || newProjectForm.leadId,
                      companyId: selOrder?.companyId || newProjectForm.companyId,
                    });
                  }}
                  className="bg-slate-900 border-slate-700 text-xs"
                >
                  <option value="">Nessuna commessa (progetto cliente diretto)</option>
                  {ordersList.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} - {o.title} {o.leadCompanyName ? `(${o.leadCompanyName})` : ''}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Azienda Cliente o Lead *
                </label>
                <Select
                  value={newProjectForm.companyId || (newProjectForm.leadId ? `lead_${newProjectForm.leadId}` : '')}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('lead_')) {
                      setNewProjectForm({ ...newProjectForm, leadId: val.replace('lead_', ''), companyId: '' });
                    } else {
                      setNewProjectForm({ ...newProjectForm, companyId: val, leadId: '' });
                    }
                  }}
                  className="bg-slate-900 border-slate-700 text-xs"
                >
                  <option value="">Seleziona Cliente...</option>
                  <optgroup label="Aziende">
                    {companiesList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.sector || 'Azienda'})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Lead CRM">
                    {leadsList.map((l) => (
                      <option key={l.id} value={`lead_${l.id}`}>
                        {l.companyName} ({l.city || l.sector})
                      </option>
                    ))}
                  </optgroup>
                </Select>
              </div>
            </div>
          )}

          {newProjectForm.projectType === 'presales' && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800/80">
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Lead / Opportunità Collegata (Opzionale)
              </label>
              <Select
                value={newProjectForm.leadId}
                onChange={(e) => setNewProjectForm({ ...newProjectForm, leadId: e.target.value })}
                className="bg-slate-900 border-slate-700 text-xs"
              >
                <option value="">Nessun lead associato</option>
                {leadsList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.companyName} ({l.city || l.sector})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {/* Common Project Fields */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Titolo del Progetto *
              </label>
              <Input
                required
                placeholder="Es. Sviluppo Assistente AI WhatsApp & Automazione Prenotazioni"
                value={newProjectForm.title}
                onChange={(e) => setNewProjectForm({ ...newProjectForm, title: e.target.value })}
                className="bg-slate-950 border-slate-700 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Descrizione & Obiettivi
              </label>
              <textarea
                rows={2}
                placeholder="Dettagli operativi, deliverables previsti, vincoli tecnici..."
                value={newProjectForm.description}
                onChange={(e) => setNewProjectForm({ ...newProjectForm, description: e.target.value })}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Project Manager
                </label>
                <Select
                  value={newProjectForm.managerId}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, managerId: e.target.value })}
                  className="bg-slate-950 border-slate-700 text-xs"
                >
                  <option value="">Seleziona Manager...</option>
                  {usersList.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Data Inizio
                </label>
                <Input
                  type="date"
                  value={newProjectForm.startDate}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, startDate: e.target.value })}
                  className="bg-slate-950 border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Scadenza Prevista
                </label>
                <Input
                  type="date"
                  value={newProjectForm.dueDate}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, dueDate: e.target.value })}
                  className="bg-slate-950 border-slate-700 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Budget Ore Stimate
                </label>
                <Input
                  type="number"
                  min="0"
                  value={newProjectForm.budgetHours}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, budgetHours: Number(e.target.value) })}
                  className="bg-slate-950 border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Stato Iniziale
                </label>
                <Select
                  value={newProjectForm.status}
                  onChange={(e) => setNewProjectForm({ ...newProjectForm, status: e.target.value })}
                  className="bg-slate-950 border-slate-700 text-xs"
                >
                  <option value="pianificato">Pianificato</option>
                  <option value="in_corso">In Corso</option>
                  <option value="in_pausa">In Pausa</option>
                </Select>
              </div>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsNewProjectModalOpen(false)}
              className="border-slate-800"
            >
              Annulla
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-blue-600 hover:bg-blue-500 font-semibold"
            >
              {isSubmitting ? 'Creazione in corso...' : 'Crea Progetto'}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

