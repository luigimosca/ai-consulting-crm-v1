'use client';

import React, { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Dialog } from '@/components/ui/Dialog';
import { GanttChart } from '@/components/crm/GanttChart';
import {
  ArrowLeft,
  FolderKanban,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Users,
  Plus,
  Edit2,
  Trash2,
  FileText,
  Upload,
  Download,
  Flag,
  ListTodo,
  ExternalLink,
  CheckSquare,
  Square,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Workflow,
  Layers,
  CheckCircle,
  HelpCircle,
  RefreshCw,
  Inbox,
  Megaphone,
  Receipt,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { SUGGESTED_ROLES_TAXONOMY } from '@ai-crm/ai';
import { ClientRequestsTab } from '@/components/crm/ClientRequestsTab';
import { ProjectTeamTab } from '@/components/crm/ProjectTeamTab';
import { ProjectAccessesTab } from '@/components/crm/ProjectAccessesTab';
import { ProjectMarketingTab } from '@/components/crm/ProjectMarketingTab';
import { ProjectTasksPanel, todayKey, dueState, formatDueLabel, personKeyOf, type ProjectPersonOption } from '@/components/crm/ProjectTasksPanel';
import { ProjectQuotesPanel } from '@/components/crm/ProjectQuotesPanel';
import { ContactPicker } from '@/components/crm/ContactPicker';
import { ProjectPeopleTab } from '@/components/crm/ProjectPeopleTab';

export default function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const { id } = use(params);

  const [projectData, setProjectData] = useState<any>(null);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'people' | 'tasks' | 'gantt' | 'quotes' | 'documents' | 'materials' | 'accesses' | 'team' | 'marketing'>('overview');
  const [quotesCount, setQuotesCount] = useState<number | null>(null);

  // Process Templates State
  const [appliedTemplates, setAppliedTemplates] = useState<any[]>([]);
  const [isApplyTemplateModalOpen, setIsApplyTemplateModalOpen] = useState(false);
  const [templateCatalog, setTemplateCatalog] = useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateStartDate, setTemplateStartDate] = useState('');
  const [roleMappings, setRoleMappings] = useState<Record<string, string>>({});
  const [excludedTaskCodes, setExcludedTaskCodes] = useState<string[]>([]);
  const [defaultFallbackUserId, setDefaultFallbackUserId] = useState('');
  const [templatePreviewData, setTemplatePreviewData] = useState<any>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applySuccessMessage, setApplySuccessMessage] = useState<string | null>(null);
  const [applyModalStep, setApplyModalStep] = useState<'config' | 'preview'>('config');

  // Modals state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any>(null);
  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    milestoneId: '',
    status: 'da_fare',
    priority: 'media',
    plannedStartDate: '',
    plannedEndDate: '',
    estimatedHours: 0,
    progressPercent: 0,
    assignedUserIds: [] as string[],
    predecessorTaskId: '',
    personKey: '',
    checklist: [] as Array<{ id: string; text: string; completed: boolean }>,
  });
  const [projectPeople, setProjectPeople] = useState<ProjectPersonOption[]>([]);
  useEffect(() => {
    if (activeTab !== 'tasks' && activeTab !== 'gantt' && !isTaskModalOpen) return;
    fetch(`/api/projects/${id}/people`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { people: [] }))
      .then((d) =>
        setProjectPeople(
          (d.people || []).map((p: any) => ({ key: p.leadId ? `l:${p.leadId}` : `c:${p.companyId}`, name: p.name, role: p.role }))
        )
      )
      .catch(() => {});
  }, [id, activeTab, isTaskModalOpen]);
  const [newChecklistText, setNewChecklistText] = useState('');

  const [pageError, setPageError] = useState<string | null>(null);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<any>(null);
  const [clientOptions, setClientOptions] = useState<{ companies: any[]; leads: any[] } | null>(null);
  const [isMilestoneModalOpen, setIsMilestoneModalOpen] = useState(false);
  const [milestoneForm, setMilestoneForm] = useState({
    title: '',
    dueDate: '',
    description: '',
  });

  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docCategory, setDocCategory] = useState('deliverable');
  const [docTitle, setDocTitle] = useState('');
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);

  // Conversion & Linking to Order Modal
  const [isLinkOrderModalOpen, setIsLinkOrderModalOpen] = useState(false);
  const [selectedOrderIdToLink, setSelectedOrderIdToLink] = useState('');
  const [ordersList, setOrdersList] = useState<any[]>([]);
  const [isLinkingOrder, setIsLinkingOrder] = useState(false);

  const [isEditProjectOpen, setIsEditProjectOpen] = useState(false);
  const [pickedLeadName, setPickedLeadName] = useState<string | null>(null);
  const [projectForm, setProjectForm] = useState({
    title: '',
    description: '',
    projectType: 'client',
    status: 'pianificato',
    startDate: '',
    dueDate: '',
    budgetHours: 0,
    managerId: '',
    companyId: '',
    leadId: '',
  });

  /** Shows the API's error message (or a fallback) in the banner at the top. */
  const reportFailure = async (res: Response, fallback: string) => {
    const data = await res.json().catch(() => ({}));
    setPageError(data?.error || fallback);
  };

  // silent: refresh after a save without replacing the page with the spinner.
  const fetchProject = async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const [projRes, usersRes, appliedTemplatesRes] = await Promise.all([
        fetch(`/api/projects/${id}?t=${Date.now()}`),
        fetch(`/api/users?projectId=${id}&t=${Date.now()}`),
        fetch(`/api/projects/${id}/applied-templates?t=${Date.now()}`),
      ]);

      if (!projRes.ok) {
        router.push('/crm/projects');
        return;
      }

      const data = await projRes.json();
      setProjectData(data);

      if (usersRes.ok) {
        const uData = await usersRes.json();
        setUsersList(uData.users || []);
      }


      if (appliedTemplatesRes.ok) {
        const atData = await appliedTemplatesRes.json();
        setAppliedTemplates(atData.appliedTemplates || []);
      }

      if (data.project) {
        setProjectForm({
          title: data.project.title || '',
          description: data.project.description || '',
          projectType: data.project.projectType || 'client',
          status: data.project.status || 'pianificato',
          startDate: data.project.startDate || '',
          dueDate: data.project.dueDate || '',
          budgetHours: data.project.budgetHours || 0,
          managerId: data.project.managerId || '',
          companyId: data.project.companyId || '',
          leadId: data.project.leadId || '',
        });
      }
    } catch (err) {
      console.error('Failed to load project details:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProject();
  }, [id]);

  // Numero di preventivi collegati, per l'etichetta della scheda
  useEffect(() => {
    fetch(`/api/quotes?projectId=${encodeURIComponent(id)}`)
      .then((res) => (res.ok ? res.json() : { quotes: [] }))
      .then((data) => setQuotesCount((data.quotes || []).filter((q: any) => q.projectId === id).length))
      .catch(() => {});
  }, [id]);

  // The orders list is only needed by the "link to order" dialog: load it when it opens.
  useEffect(() => {
    if (!isLinkOrderModalOpen || ordersList.length > 0) return;
    fetch('/api/orders')
      .then((res) => (res.ok ? res.json() : { orders: [] }))
      .then((data) => setOrdersList(data.orders || []))
      .catch(() => setOrdersList([]));
  }, [isLinkOrderModalOpen]);

  const initRoleMappings = (tmpl: any, fallbackUserId: string, availableUsers: any[]) => {
    const mappings: Record<string, string> = {};
    if (tmpl && tmpl.activeVersion?.definition?.tasks) {
      const distinctRoles = Array.from(
        new Set(tmpl.activeVersion.definition.tasks.map((t: any) => t.suggestedRole || 'generic'))
      ) as string[];
      for (const r of distinctRoles) {
        // Find matching user by role keyword if possible, else fallback to manager/admin
        const matchingUser = availableUsers.find((u) => u.role?.toLowerCase().includes(r.toLowerCase())) || null;
        mappings[r] = matchingUser ? matchingUser.id : fallbackUserId;
      }
    }
    setRoleMappings(mappings);
  };

  const handleOpenApplyTemplateModal = async () => {
    setApplyError(null);
    setApplySuccessMessage(null);
    setTemplatePreviewData(null);
    setApplyModalStep('config');
    setExcludedTaskCodes([]);

    const initialStartDate = projectData?.project?.startDate || new Date().toISOString().slice(0, 10);
    setTemplateStartDate(initialStartDate);

    const defaultUser = projectData?.project?.managerId || usersList[0]?.id || '';
    setDefaultFallbackUserId(defaultUser);

    try {
      const res = await fetch('/api/process-templates?status=active');
      if (res.ok) {
        const data = await res.json();
        const activeTmpls = data.templates || [];
        setTemplateCatalog(activeTmpls);
        if (activeTmpls.length > 0) {
          const firstTmpl = activeTmpls[0];
          setSelectedTemplateId(firstTmpl.id);
          initRoleMappings(firstTmpl, defaultUser, usersList);
        }
      }
    } catch (err) {
      console.error('Failed to load process templates catalog:', err);
    }
    setIsApplyTemplateModalOpen(true);
  };

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    setExcludedTaskCodes([]);
    setTemplatePreviewData(null);
    const tmpl = templateCatalog.find((t) => t.id === templateId);
    if (tmpl) {
      initRoleMappings(tmpl, defaultFallbackUserId, usersList);
    }
  };

  const handleGeneratePreview = async () => {
    if (!selectedTemplateId) {
      setApplyError('Seleziona un modello di processo');
      return;
    }
    setApplyError(null);
    setIsPreviewLoading(true);
    try {
      const res = await fetch('/api/process-templates/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: selectedTemplateId,
          projectId: id,
          startDate: templateStartDate,
          roleMappings,
          excludedTaskCodes,
          defaultAssigneeUserId: defaultFallbackUserId,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setTemplatePreviewData(data);
        setApplyModalStep('preview');
      } else {
        const err = await res.json();
        setApplyError(err.error || 'Errore durante la generazione dell\'anteprima');
      }
    } catch (err: any) {
      setApplyError(err?.message || 'Errore di connessione');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleExecuteApplyTemplate = async () => {
    if (!selectedTemplateId) return;
    setApplyError(null);
    setIsApplyingTemplate(true);
    try {
      const res = await fetch('/api/process-templates/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: selectedTemplateId,
          projectId: id,
          startDate: templateStartDate,
          roleMappings,
          excludedTaskCodes,
          defaultAssigneeUserId: defaultFallbackUserId,
          idempotencyKey: `apply_${id}_${selectedTemplateId}_${Date.now()}`,
        }),
      });

      if (res.ok) {
        const result = await res.json();
        setIsApplyTemplateModalOpen(false);
        setApplySuccessMessage(
          `Modello applicato con successo: generate ${result.tasksCreated} attività operative e ${result.milestonesCreated} milestone.`
        );
        await fetchProject(true);
      } else {
        const err = await res.json();
        setApplyError(err.error || 'Errore durante l\'applicazione del modello');
      }
    } catch (err: any) {
      setApplyError(err?.message || 'Errore di connessione');
    } finally {
      setIsApplyingTemplate(false);
    }
  };

  const handleLinkToOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderIdToLink) return;

    setIsLinkingOrder(true);
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: selectedOrderIdToLink,
          projectType: 'client',
        }),
      });

      if (res.ok) {
        setIsLinkOrderModalOpen(false);
        setSelectedOrderIdToLink('');
        fetchProject(true);
      } else {
        const errData = await res.json();
        alert(errData.error || 'Errore nel collegamento della commessa');
      }
    } catch (err) {
      console.error('Failed to link order:', err);
    } finally {
      setIsLinkingOrder(false);
    }
  };

  const handleUpdateProjectStatus = async (newStatus: string) => {
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        fetchProject(true);
      } else {
        await reportFailure(res, 'Stato del progetto non aggiornato');
      }
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  };

  const handleSaveProjectDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...projectForm,
          companyId: projectForm.companyId || null,
          leadId: projectForm.leadId || null,
          // "Seleziona manager" vuoto = nessun responsabile (una stringa vuota viene rifiutata dal database)
          managerId: projectForm.managerId || null,
        }),
      });
      if (res.ok) {
        setIsEditProjectOpen(false);
        fetchProject(true);
      } else {
        await reportFailure(res, 'Modifiche al progetto non salvate');
      }
    } catch (err) {
      console.error('Failed to save project:', err);
    }
  };

  const handleOpenCreateTask = () => {
    setEditingTask(null);
    setTaskForm({
      title: '',

      description: '',
      milestoneId: '',
      status: 'da_fare',
      priority: 'media',
      plannedStartDate: '',
      plannedEndDate: '',
      estimatedHours: 0,
      progressPercent: 0,
      assignedUserIds: [],
      predecessorTaskId: '',
      personKey: '',
      checklist: [],
    });
    setNewChecklistText('');
    setIsTaskModalOpen(true);
  };

  const handleOpenEditTask = (task: any) => {
    setEditingTask(task);
    const assignedIds = task.assignments?.map((a: any) => a.userId) || task.assignees?.map((a: any) => a.userId) || [];
    const pred = task.predecessors?.[0]?.predecessorTaskId || '';

    setTaskForm({
      title: task.title || '',
      description: task.description || '',
      milestoneId: task.milestoneId || '',
      status: task.status || 'da_fare',
      priority: task.priority || 'media',
      plannedStartDate: task.plannedStartDate || '',
      plannedEndDate: task.plannedEndDate || '',
      estimatedHours: task.estimatedHours || 0,
      progressPercent: task.progressPercent || 0,
      assignedUserIds: assignedIds,
      predecessorTaskId: pred,
      personKey: personKeyOf(task),
      checklist: Array.isArray(task.checklist) ? task.checklist : [],
    });
    setNewChecklistText('');
    setIsTaskModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingTask) {
        // Update task
        const res = await fetch(`/api/tasks/${editingTask.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: taskForm.title,
            description: taskForm.description,
            milestoneId: taskForm.milestoneId || null,
            status: taskForm.status,
            priority: taskForm.priority,
            plannedStartDate: taskForm.plannedStartDate || null,
            plannedEndDate: taskForm.plannedEndDate || null,
            estimatedHours: taskForm.estimatedHours,
            assignedUserIds: taskForm.assignedUserIds,
            checklist: taskForm.checklist,
            leadId: taskForm.personKey.startsWith('l:') ? taskForm.personKey.slice(2) : null,
            companyId: taskForm.personKey.startsWith('c:') ? taskForm.personKey.slice(2) : null,
          }),
        });

        if (res.ok) {
          // Predecessor changed or removed: drop the old link, then add the new one.
          const previous: any[] = editingTask.predecessors || [];
          const previousId = previous[0]?.predecessorTaskId || '';
          if (taskForm.predecessorTaskId !== previousId) {
            for (const dep of previous) {
              await fetch(`/api/tasks/${editingTask.id}/dependencies?dependencyId=${encodeURIComponent(dep.id)}`, {
                method: 'DELETE',
              });
            }
            if (taskForm.predecessorTaskId) {
              const depRes = await fetch(`/api/tasks/${editingTask.id}/dependencies`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  predecessorTaskId: taskForm.predecessorTaskId,
                  dependencyType: 'finish_to_start',
                }),
              });
              if (!depRes.ok) await reportFailure(depRes, 'Dipendenza non salvata');
            }
          }
          setIsTaskModalOpen(false);
          fetchProject(true);
        } else {
          await reportFailure(res, 'Attività non salvata');
        }
      } else {
        // Create new task
        const res = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: id,
            title: taskForm.title,
            description: taskForm.description,
            milestoneId: taskForm.milestoneId || null,
            status: taskForm.status,
            priority: taskForm.priority,
            plannedStartDate: taskForm.plannedStartDate || null,
            plannedEndDate: taskForm.plannedEndDate || null,
            estimatedHours: taskForm.estimatedHours,
            assignedUserIds: taskForm.assignedUserIds,
            checklist: taskForm.checklist,
            leadId: taskForm.personKey.startsWith('l:') ? taskForm.personKey.slice(2) : null,
            companyId: taskForm.personKey.startsWith('c:') ? taskForm.personKey.slice(2) : null,
          }),
        });

        if (res.ok) {
          const data = await res.json();
          if (taskForm.predecessorTaskId && data.task?.id) {
            await fetch(`/api/tasks/${data.task.id}/dependencies`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                predecessorTaskId: taskForm.predecessorTaskId,
                dependencyType: 'finish_to_start',
              }),
            });
          }
          setIsTaskModalOpen(false);
          fetchProject(true);
        } else {
          await reportFailure(res, 'Attività non creata');
        }
      }
    } catch (err) {
      console.error('Failed to save task:', err);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!confirm('Sei sicuro di voler eliminare questa attività?')) return;
    try {
      const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
      if (res.ok) {
        fetchProject(true);
      } else {
        await reportFailure(res, 'Attività non eliminata');
      }
    } catch (err) {
      console.error('Failed to delete task:', err);
    }
  };

  const handleToggleTaskStatus = async (task: any) => {
    const nextStatus = task.status === 'completato' ? 'da_fare' : 'completato';
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        fetchProject(true);
      } else {
        await reportFailure(res, 'Stato attività non aggiornato');
      }
    } catch (err) {
      console.error('Failed to toggle status:', err);
    }
  };

  const openMilestoneModal = (m?: any) => {
    setEditingMilestone(m || null);
    setMilestoneForm(
      m
        ? { title: m.title || '', dueDate: m.dueDate || '', description: m.description || '' }
        : { title: '', dueDate: '', description: '' }
    );
    setIsMilestoneModalOpen(true);
  };

  const handleDeleteMilestone = async (m: any) => {
    if (!confirm(`Eliminare la milestone "${m.title}"? Le attività collegate restano.`)) return;
    try {
      const res = await fetch(`/api/projects/${id}/milestones?milestoneId=${encodeURIComponent(m.id)}`, { method: 'DELETE' });
      if (res.ok) fetchProject(true);
      else await reportFailure(res, 'Milestone non eliminata');
    } catch (err) {
      console.error('Failed to delete milestone:', err);
    }
  };

  const handleCreateMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(`/api/projects/${id}/milestones`, {
        method: editingMilestone ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingMilestone ? { milestoneId: editingMilestone.id, ...milestoneForm } : milestoneForm),
      });
      if (res.ok) {
        setIsMilestoneModalOpen(false);
        setEditingMilestone(null);
        setMilestoneForm({ title: '', dueDate: '', description: '' });
        fetchProject(true);
      } else {
        await reportFailure(res, 'Milestone non salvata');
      }
    } catch (err) {
      console.error('Failed to create milestone:', err);
    }
  };

  const handleToggleMilestone = async (m: any) => {
    const nextStatus = m.status === 'raggiunta' ? 'in_programma' : 'raggiunta';
    try {
      const res = await fetch(`/api/projects/${id}/milestones`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          milestoneId: m.id,
          status: nextStatus,
        }),
      });
      if (res.ok) {
        fetchProject(true);
      } else {
        await reportFailure(res, 'Milestone non aggiornata');
      }
    } catch (err) {
      console.error('Failed to toggle milestone:', err);
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setIsUploadingDoc(true);

    try {
      const formData = new FormData();
      formData.append('file', docFile);
      formData.append('title', docTitle || docFile.name);
      formData.append('category', docCategory);
      formData.append('entityType', 'project');
      formData.append('entityId', id);

      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      if (res.ok) {
        setIsDocModalOpen(false);
        setDocFile(null);
        setDocTitle('');
        fetchProject(true);
      } else {
        const errData = await res.json();
        alert(errData.error || 'Errore caricamento documento');
      }
    } catch (err) {
      console.error('Upload failed:', err);
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!confirm('Sei sicuro di voler eliminare questo documento?')) return;
    try {
      const res = await fetch(`/api/documents/${docId}`, { method: 'DELETE' });
      if (res.ok) {
        fetchProject(true);
      } else {
        await reportFailure(res, 'Documento non eliminato');
      }
    } catch (err) {
      console.error('Delete doc failed:', err);
    }
  };

  const openEditProject = async () => {
    setPickedLeadName(null);
    setIsEditProjectOpen(true);
    if (clientOptions) return;
    try {
      const [compRes, leadRes] = await Promise.all([fetch('/api/companies'), fetch('/api/leads')]);
      const companiesData = compRes.ok ? await compRes.json() : {};
      const leadsData = leadRes.ok ? await leadRes.json() : {};
      setClientOptions({ companies: companiesData.companies || [], leads: leadsData.leads || [] });
    } catch (err) {
      console.error('Failed to load clients:', err);
      setClientOptions({ companies: [], leads: [] });
    }
  };

  if (isLoading || !projectData) {
    return (
      <div className="py-20 text-center text-slate-400">
        <div className="animate-spin h-8 w-8 border-2 border-blue-500 border-t-transparent rounded-full mx-auto mb-3" />
        <p className="text-sm">Caricamento Hub Progetto...</p>
      </div>
    );
  }

  const getTypeBadge = (type: string) => {
    switch (type) {
      case 'internal':
        return (
          <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 gap-1 text-xs">
            <ShieldCheck className="h-3 w-3" />
            <span>Interno / R&D</span>
          </Badge>
        );
      case 'presales':
        return (
          <Badge variant="outline" className="bg-purple-500/15 text-purple-300 border-purple-500/30 gap-1 text-xs">
            <Sparkles className="h-3 w-3" />
            <span>Pre-vendita / POC</span>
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

  const { project, order, lead, company, manager, milestones = [], tasks = [], documents = [] } = projectData;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pianificato':
        return <Badge variant="outline" className="bg-slate-800 text-slate-300">Pianificato</Badge>;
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

  const getTaskStatusBadge = (status: string) => {
    switch (status) {
      case 'da_fare':
        return <Badge variant="outline" className="bg-slate-800 text-slate-400">Da Fare</Badge>;
      case 'in_corso':
        return <Badge variant="outline" className="bg-blue-500/15 text-blue-300 border-blue-500/30">In Corso</Badge>;
      case 'in_revisione':
        return <Badge variant="outline" className="bg-purple-500/15 text-purple-300 border-purple-500/30">In Revisione</Badge>;
      case 'bloccato':
        return <Badge variant="outline" className="bg-rose-500/15 text-rose-300 border-rose-500/30">Bloccato</Badge>;
      case 'completato':
        return <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30">Completato</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  // Convert tasks to GanttTask format
  const ganttTasks = tasks.map((t: any) => ({
    id: t.id,
    projectId: t.projectId,
    milestoneId: t.milestoneId,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    plannedStartDate: t.plannedStartDate,
    plannedEndDate: t.plannedEndDate,
    actualStartDate: t.actualStartDate,
    actualEndDate: t.actualEndDate,
    progressPercent: t.progressPercent,
    estimatedHours: t.estimatedHours,
    isBlocked: t.isBlocked,
    isOverdue: t.isOverdue,
    assignees: t.assignments?.map((a: any) => ({ userId: a.userId, userName: a.userName || 'Utente' })) || [],
    predecessors: t.predecessors,
  }));

  const projectRole: string | null = projectData?.currentUser?.role ?? null;
  const isManagerOrEditor = projectRole === 'manager' || projectRole === 'editor';
  const currentUserId: string | null = projectData?.currentUser?.userId ?? null;
  const today = todayKey();
  const openTasks = tasks.filter((t: any) => t.status !== 'completato');
  const lateTasks = openTasks.filter((t: any) => dueState(t, today) === 'late');
  const clientName = company?.name || lead?.companyName || null;
  const formatDay = (value: string, withYear = false) =>
    new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });

  const tabs: Array<{ key: typeof activeTab; label: string; icon: React.ReactNode }> = [
    { key: 'overview', label: 'Panoramica', icon: <FolderKanban className="h-4 w-4" /> },
    { key: 'people', label: 'Persone e storico', icon: <Users className="h-4 w-4" /> },
    { key: 'tasks', label: `Attività (${openTasks.length})`, icon: <ListTodo className="h-4 w-4" /> },
    { key: 'gantt', label: 'Gantt', icon: <Calendar className="h-4 w-4" /> },
    { key: 'quotes', label: quotesCount === null ? 'Preventivi' : `Preventivi (${quotesCount})`, icon: <Receipt className="h-4 w-4" /> },
    { key: 'documents', label: `Documenti (${documents.length})`, icon: <FileText className="h-4 w-4" /> },
    { key: 'materials', label: 'Richieste cliente', icon: <Inbox className="h-4 w-4" /> },
    { key: 'team', label: 'Team', icon: <Users className="h-4 w-4" /> },
    { key: 'accesses', label: 'Account', icon: <ShieldCheck className="h-4 w-4" /> },
    { key: 'marketing', label: 'Marketing', icon: <Megaphone className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4 pb-16">
      {pageError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 px-4 py-3 rounded-xl border bg-rose-950/60 border-rose-700 text-rose-100 text-sm"
        >
          <span>{pageError}</span>
          <button type="button" onClick={() => setPageError(null)} aria-label="Chiudi" className="opacity-80 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {applySuccessMessage && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-950/60 border border-emerald-700 text-sm text-emerald-100">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0" />
            <span>{applySuccessMessage}</span>
          </div>
          <button type="button" onClick={() => setApplySuccessMessage(null)} aria-label="Chiudi" className="opacity-80 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Header: back link, title, key facts, status and actions */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <Link href="/crm/projects" className="inline-flex items-center gap-1 text-sm text-slate-300 hover:text-white">
              <ArrowLeft className="h-4 w-4" />
              Progetti
            </Link>
            <h1 className="text-xl font-bold text-white leading-tight">{project.title}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-slate-300">
              {getTypeBadge(project.projectType)}
              {clientName && (
                <span className="inline-flex items-center gap-1">
                  <Building2 className="h-4 w-4 text-slate-400" />
                  {lead ? (
                    <Link href={`/crm/leads/${lead.id}`} className="text-blue-300 hover:underline">
                      {clientName}
                    </Link>
                  ) : (
                    clientName
                  )}
                </span>
              )}
              {order && (
                <Link href={`/crm/commesse/${order.id}`} className="inline-flex items-center gap-1 text-indigo-300 hover:underline">
                  <Briefcase className="h-4 w-4" />
                  {order.code}
                </Link>
              )}
              <span className="inline-flex items-center gap-1">
                <Users className="h-4 w-4 text-slate-400" />
                {manager?.name || 'Nessun responsabile'}
              </span>
              <span className="font-mono text-xs text-slate-400">{project.code}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36 shrink-0">
            <Select
              value={project.status}
              onChange={(e) => handleUpdateProjectStatus(e.target.value)}
              className="bg-slate-950 border-slate-700 text-sm w-full"
              aria-label="Stato del progetto"
            >
              <option value="pianificato">Pianificato</option>
              <option value="in_corso">In corso</option>
              <option value="in_pausa">In pausa</option>
              <option value="completato">Completato</option>
              <option value="annullato">Annullato</option>
            </Select>
            </div>
            <Button size="sm" variant="outline" onClick={openEditProject} className="gap-1.5 text-sm border-slate-700">
              <Edit2 className="h-4 w-4" />
              Modifica
            </Button>
            <div className="relative">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsActionsMenuOpen((v) => !v)}
                className="gap-1.5 text-sm border-slate-700"
                aria-haspopup="menu"
                aria-expanded={isActionsMenuOpen}
              >
                <MoreHorizontal className="h-4 w-4" />
                Altro
              </Button>
              {isActionsMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setIsActionsMenuOpen(false)} />
                  <div role="menu" className="absolute right-0 z-40 mt-1 w-64 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl text-sm">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        handleOpenApplyTemplateModal();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800"
                    >
                      <Workflow className="h-4 w-4 text-blue-300" />
                      Applica un modello di processo
                    </button>
                    {!project.orderId && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          setIsLinkOrderModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800"
                      >
                        <Briefcase className="h-4 w-4 text-indigo-300" />
                        Collega a una commessa
                      </button>
                    )}
                    <Link
                      href={`/crm/projects/${id}/gantt`}
                      role="menuitem"
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-slate-100 hover:bg-slate-800"
                    >
                      <Calendar className="h-4 w-4 text-amber-300" />
                      Gantt a schermo intero
                    </Link>
                  </div>
                </>
              )}
            </div>
            <Button size="sm" onClick={handleOpenCreateTask} className="gap-1.5 text-sm bg-blue-600 hover:bg-blue-500">
              <Plus className="h-4 w-4" />
              Nuova attività
            </Button>
          </div>
        </div>

        {/* Key numbers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-3 border-t border-slate-800">
          <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2">
            <div className="text-xs text-slate-300">Avanzamento</div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-lg font-bold text-white tabular-nums">{project.progressPercent || 0}%</span>
              <div className="flex-1 bg-slate-800 h-2 rounded-full overflow-hidden">
                <div className="bg-blue-500 h-full rounded-full" style={{ width: `${project.progressPercent || 0}%` }} />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('tasks')}
            className="text-left rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2 hover:border-slate-600"
          >
            <div className="text-xs text-slate-300">Attività aperte</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-lg font-bold text-white tabular-nums">{openTasks.length}</span>
              <span className="text-sm text-slate-300">su {tasks.length}</span>
              {lateTasks.length > 0 && (
                <span className="ml-auto px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-xs font-semibold">
                  {lateTasks.length} in ritardo
                </span>
              )}
            </div>
          </button>
          <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2">
            <div className="text-xs text-slate-300">Date del progetto</div>
            <div className="text-sm font-semibold text-slate-100 mt-1">
              {project.startDate ? formatDay(project.startDate) : 'Inizio non definito'}
              {' → '}
              {project.dueDate ? formatDay(project.dueDate, true) : 'fine non definita'}
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2">
            <div className="text-xs text-slate-300">Ore stimate / budget</div>
            <div className="text-sm font-semibold text-slate-100 mt-1 tabular-nums">
              {tasks.reduce((sum: number, t: any) => sum + (t.estimatedHours || 0), 0)} h / {project.budgetHours || 0} h
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-800 overflow-x-auto whitespace-nowrap text-sm" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={activeTab === t.key}
            onClick={() => setActiveTab(t.key)}
            className={`flex items-center gap-2 px-3.5 py-2.5 -mb-px border-b-2 font-medium transition-colors ${
              activeTab === t.key
                ? 'border-blue-500 text-white'
                : 'border-transparent text-slate-300 hover:text-white hover:border-slate-600'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {/* TAB 1: PANORAMICA & MILESTONE */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Cols: Description & Milestones */}
          <div className="lg:col-span-2 space-y-6">
            {/* What needs doing now: late, today and the next 7 days */}
            {(() => {
              const weekAhead = new Date(`${today}T12:00:00`);
              weekAhead.setDate(weekAhead.getDate() + 7);
              const limit = `${weekAhead.getFullYear()}-${String(weekAhead.getMonth() + 1).padStart(2, '0')}-${String(weekAhead.getDate()).padStart(2, '0')}`;
              const upcoming = openTasks
                .filter((t: any) => t.plannedEndDate && t.plannedEndDate.slice(0, 10) <= limit)
                .sort((x: any, y: any) => (x.plannedEndDate < y.plannedEndDate ? -1 : 1));
              const undated = openTasks.filter((t: any) => !t.plannedEndDate).length;
              const undatedNote =
                undated > 0
                  ? `${undated} ${undated === 1 ? 'attività aperta non ha' : 'attività aperte non hanno'} una scadenza.`
                  : '';
              return (
                <Card className="bg-slate-950 border-slate-800 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-300" />
                      Da fare adesso
                    </CardTitle>
                    <button type="button" onClick={() => setActiveTab('tasks')} className="text-sm text-blue-300 hover:underline">
                      Tutte le attività →
                    </button>
                  </div>
                  {upcoming.length === 0 ? (
                    <p className="text-sm text-slate-300">
                      Nessuna attività in ritardo o in scadenza nei prossimi 7 giorni. {undatedNote}
                    </p>
                  ) : (
                    <>
                      <ul className="divide-y divide-slate-800">
                        {upcoming.map((t: any) => {
                          const st = dueState(t, today);
                          return (
                            <li key={t.id} className="flex items-center gap-3 py-2">
                              <span
                                className={`shrink-0 w-24 text-center px-2 py-0.5 rounded-md text-xs font-semibold ${
                                  st === 'late'
                                    ? 'bg-rose-600 text-white'
                                    : st === 'today'
                                    ? 'bg-amber-400 text-amber-950'
                                    : 'bg-slate-800 text-slate-100'
                                }`}
                              >
                                {formatDueLabel(t.plannedEndDate, today)}
                                {st === 'late' && ' · ritardo'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleOpenEditTask(t)}
                                className="flex-1 min-w-0 text-left text-sm text-white hover:underline truncate"
                              >
                                {t.title}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {undatedNote && <p className="text-xs text-slate-300">{undatedNote}</p>}
                    </>
                  )}
                </Card>
              );
            })()}

            <Card className="bg-slate-950 border-slate-800 p-5 space-y-3">
              <CardTitle className="text-sm font-bold text-white flex items-center gap-2">
                <FolderKanban className="h-4 w-4 text-blue-400" />
                Obiettivi & Descrizione del Progetto
              </CardTitle>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                {project.description || 'Nessuna descrizione o specifica inserita per questo progetto.'}
              </p>
            </Card>

            {/* Milestones Card */}
            <Card className="bg-slate-950 border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Flag className="h-4 w-4 text-amber-400" />
                  <CardTitle className="text-sm font-bold text-white">
                    Milestone di Progetto ({milestones.length})
                  </CardTitle>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openMilestoneModal()}
                  className="text-sm gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Nuova Milestone</span>
                </Button>
              </div>

              <div className="divide-y divide-slate-800">
                {milestones.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    Nessuna milestone definita. Aggiungi milestone con date di scadenza chiave.
                  </p>
                ) : (
                  milestones.map((m: any) => (
                    <div key={m.id} className="py-3 flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => handleToggleMilestone(m)}
                          className={`mt-0.5 h-5 w-5 rounded border flex items-center justify-center transition-colors ${
                            m.status === 'raggiunta'
                              ? 'bg-emerald-600 border-emerald-500 text-white'
                              : 'border-slate-700 bg-slate-900 text-transparent hover:border-slate-500'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 fill-current" />
                        </button>
                        <div>
                          <h4 className={`text-xs font-semibold ${m.status === 'raggiunta' ? 'line-through text-slate-400' : 'text-slate-200'}`}>
                            {m.title}
                          </h4>
                          {m.description && (
                            <p className="text-xs text-slate-400 mt-0.5">{m.description}</p>
                          )}
                          <div className="flex items-center gap-2 text-xs text-slate-300 mt-1">
                            <span>Scadenza: {m.dueDate ? formatDay(m.dueDate, true) : '—'}</span>
                            {m.status === 'raggiunta' && (
                              <Badge variant="outline" className="text-xs bg-emerald-500/10 text-emerald-400 border-emerald-500/30">
                                Raggiunta
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openMilestoneModal(m)}
                          className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800"
                          aria-label="Modifica milestone"
                          title="Modifica"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMilestone(m)}
                          className="p-1.5 rounded text-slate-300 hover:text-rose-300 hover:bg-rose-500/10"
                          aria-label="Elimina milestone"
                          title="Elimina"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* Right Col: Parent Order & Applied Templates */}
          <div className="space-y-6">
            {/* Applied Process Templates Card */}
            <Card className="bg-slate-950 border-slate-800 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-blue-400 flex items-center gap-2">
                  <Workflow className="h-4 w-4" />
                  <span>Modelli Applicati ({appliedTemplates.length})</span>
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleOpenApplyTemplateModal}
                  className="text-xs h-7 px-2.5 border-blue-500/30 text-blue-300 hover:bg-blue-950/40"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Applica
                </Button>
              </div>

              <div className="divide-y divide-slate-800">
                {appliedTemplates.length === 0 ? (
                  <div className="py-4 text-center space-y-2">
                    <p className="text-xs text-slate-400">
                      Nessun modello di processo applicato a questo progetto.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleOpenApplyTemplateModal}
                      className="text-xs gap-1.5 border-dashed border-slate-700 hover:border-blue-500 text-slate-300"
                    >
                      <Workflow className="h-3.5 w-3.5 text-blue-400" />
                      <span>Scegli dal catalogo modelli</span>
                    </Button>
                  </div>
                ) : (
                  appliedTemplates.map((at: any) => (
                    <div key={at.id} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-200">{at.templateName}</span>
                        <Badge variant="outline" className="text-xs bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">
                          v{at.versionNumber}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono text-slate-300">{at.tasksCreatedCount} task generati</span>
                        <span>•</span>
                        <span>{at.milestonesCreatedCount} milestone</span>
                        <span>•</span>
                        <span>{at.appliedAt?.slice(0, 10)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>

            {order && (
              <Card className="bg-slate-950 border-slate-800 p-5 space-y-3">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
                  <Briefcase className="h-4 w-4" />
                  Dati Commessa Collegata
                </CardTitle>
                <div className="text-xs text-slate-300 space-y-1.5">
                  <div>
                    <span className="text-slate-400">Codice:</span>{' '}
                    <span className="font-mono font-bold text-indigo-300">{order.code}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Titolo:</span>{' '}
                    <span className="font-medium text-slate-200">{order.title}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Stato:</span>{' '}
                    <span className="capitalize">{order.status}</span>
                  </div>
                  {order.totalAmountCents && (
                    <div>
                      <span className="text-slate-400">Valore Commessa:</span>{' '}
                      <span className="font-mono text-emerald-400 font-bold">
                        €{(order.totalAmountCents / 100).toLocaleString('it-IT', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                </div>
                <div className="pt-2">
                  <Link href={`/crm/commesse/${order.id}`}>
                    <Button size="sm" variant="outline" className="w-full text-xs">
                      Vai alla Commessa &rarr;
                    </Button>
                  </Link>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ATTIVITÀ */}
      {activeTab === 'tasks' && (
        <ProjectTasksPanel
          projectId={id}
          tasks={tasks}
          milestones={milestones}
          currentUserId={currentUserId}
          canAssignSelf={!!currentUserId && usersList.some((u: any) => u.id === currentUserId)}
          onChanged={() => fetchProject(true)}
          onEditTask={handleOpenEditTask}
          onDeleteTask={handleDeleteTask}
          onError={setPageError}
          people={projectPeople}
        />
      )}
      {/* TAB 3: CRONOPROGRAMMA GANTT */}
      {activeTab === 'gantt' && (
        <div className="space-y-4">
          <GanttChart
            tasks={ganttTasks}
            milestones={milestones}
            onTaskClick={(t) => {
              const originalTask = tasks.find((x: any) => x.id === t.id);
              if (originalTask) handleOpenEditTask(originalTask);
            }}
            onAddTask={handleOpenCreateTask}
          />
        </div>
      )}

      {activeTab === 'quotes' && (
        <ProjectQuotesPanel
          projectId={id}
          leadId={project.leadId}
          companyId={project.companyId}
          clientName={clientName}
          onCountChange={setQuotesCount}
          onError={setPageError}
        />
      )}

      {/* TAB 4: DOCUMENTI & FILE */}
      {activeTab === 'documents' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white">Documenti & Vault del Progetto</h3>
              <p className="text-xs text-slate-400">
                Brief, contratti, deliverable, specifiche tecniche archiviati in modo sicuro.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => setIsDocModalOpen(true)}
              className="text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-500"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Carica Documento</span>
            </Button>
          </div>

          <Card className="bg-slate-950 border-slate-800 shadow-xl overflow-hidden">
            <div className="divide-y divide-slate-800">
              {documents.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  Nessun documento caricato per questo progetto.
                </div>
              ) : (
                documents.map((doc: any) => (
                  <div key={doc.id} className="p-4 flex items-center justify-between gap-4 hover:bg-slate-900/40 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-lg bg-emerald-950/50 border border-emerald-700/60 flex items-center justify-center text-emerald-400 shrink-0">
                        <FileText className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-semibold text-slate-200">{doc.title}</h4>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5">
                          <span className="font-mono">{doc.originalName}</span>
                          <span>•</span>
                          <span className="font-mono">{(doc.fileSize / 1024).toFixed(1)} KB</span>
                          <span>•</span>
                          <span className="capitalize">{doc.category}</span>
                          <span>•</span>
                          <span>{doc.createdAt?.slice(0, 10)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <a href={`/api/documents/${doc.id}/download`} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="outline" className="text-xs gap-1">
                          <Download className="h-3.5 w-3.5" />
                          <span>Scarica</span>
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteDocument(doc.id)}
                        className="text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 p-1.5 h-8 w-8"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 5: MATERIALI & RICHIESTE CLIENTE */}
      {activeTab === 'materials' && (
        <ClientRequestsTab
          projectId={id}
          projectTitle={project.title}
          projectCode={project.code}
          tasksList={tasks}
          documentsList={documents}
          onRefreshProject={() => fetchProject(true)}
        />
      )}

      {/* TAB 6: ACCOUNT & DELEGHE DIGITALI (VAULT) */}
      {activeTab === 'accesses' && (
        <ProjectAccessesTab
          projectId={id}
          companyId={project.companyId || ''}
          isManagerOrEditor={isManagerOrEditor}
          currentUserRole={projectRole ?? undefined}
        />
      )}

      {activeTab === 'people' && (
        <ProjectPeopleTab
          projectId={id}
          canEdit={projectRole === 'manager' || projectRole === 'editor' || projectRole === 'contributor'}
        />
      )}

      {/* TAB 7: TEAM & PERMESSI */}
      {activeTab === 'team' && (
        <ProjectTeamTab projectId={id} onMembersUpdated={() => fetchProject(true)} />
      )}

      {/* TAB 8: CLIENT MARKETING & ADS HUB */}
      {activeTab === 'marketing' && (
        <ProjectMarketingTab
          projectId={id}
          projectTitle={project.title}
          projectCode={project.code}
          isManagerOrEditor={isManagerOrEditor}
          currentUserRole={projectRole ?? undefined}
          onRefreshProject={() => fetchProject(true)}
        />
      )}

      {/* MODAL: TASK CREATE / EDIT */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-6 max-w-xl w-full space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-white">
              {editingTask ? 'Modifica Attività' : 'Nuova Attività Operativa'}
            </h3>

            <form onSubmit={handleSaveTask} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Titolo Attività *</label>
                <Input
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="Es: Configurazione Funnel e Agente AI"
                  className="bg-slate-900 border-slate-800"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Descrizione & Deliverable</label>
                <textarea
                  rows={3}
                  value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                  placeholder="Dettagli operativi o criteri di accettazione..."
                  className="w-full rounded-lg bg-slate-900 border border-slate-800 p-2 text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-slate-400 block font-medium">Stato</label>
                  <Select
                    value={taskForm.status}
                    onChange={(e) => setTaskForm({ ...taskForm, status: e.target.value })}
                    className="bg-slate-900 border-slate-800 text-xs w-full"
                  >
                    <option value="da_fare">Da Fare</option>
                    <option value="in_corso">In Corso</option>
                    <option value="in_revisione">In Revisione</option>
                    <option value="bloccato">Bloccato</option>
                    <option value="completato">Completato</option>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-slate-400 block font-medium">Priorità</label>
                  <Select
                    value={taskForm.priority}
                    onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                    className="bg-slate-900 border-slate-800 text-xs w-full"
                  >
                    <option value="bassa">Bassa</option>
                    <option value="media">Media</option>
                    <option value="alta">Alta</option>
                    <option value="urgente">Urgente</option>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-slate-400 block font-medium">Data Inizio Pianificata</label>
                  <Input
                    type="date"
                    value={taskForm.plannedStartDate}
                    onChange={(e) => setTaskForm({ ...taskForm, plannedStartDate: e.target.value })}
                    className="bg-slate-900 border-slate-800"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-slate-400 block font-medium">Data Fine Pianificata</label>
                  <Input
                    type="date"
                    value={taskForm.plannedEndDate}
                    onChange={(e) => setTaskForm({ ...taskForm, plannedEndDate: e.target.value })}
                    className="bg-slate-900 border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-slate-400 block font-medium">Ore Stimate</label>
                  <Input
                    type="number"
                    value={taskForm.estimatedHours}
                    onChange={(e) => setTaskForm({ ...taskForm, estimatedHours: Number(e.target.value) })}
                    className="bg-slate-900 border-slate-800"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-slate-400 block font-medium">Milestone Associata</label>
                  <Select
                    value={taskForm.milestoneId}
                    onChange={(e) => setTaskForm({ ...taskForm, milestoneId: e.target.value })}
                    className="bg-slate-900 border-slate-800 text-xs w-full"
                  >
                    <option value="">Nessuna milestone</option>
                    {milestones.map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.title} ({m.dueDate})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Predecessor Dependency (DAG) */}
              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">
                  Dipendenza Predecessore (Finish-to-Start)
                </label>
                <Select
                  value={taskForm.predecessorTaskId}
                  onChange={(e) => setTaskForm({ ...taskForm, predecessorTaskId: e.target.value })}
                  className="bg-slate-900 border-slate-800 text-xs w-full"
                >
                  <option value="">Nessun predecessore (può iniziare subito)</option>
                  {tasks
                    .filter((t: any) => !editingTask || t.id !== editingTask.id)
                    .map((t: any) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.status})
                      </option>
                    ))}
                </Select>
                <span className="text-xs text-slate-400">
                  Questa attività rimarrà &ldquo;Bloccata&rdquo; fino al completamento del task precedente.
                </span>
              </div>

              {/* Persona esterna che deve farlo */}
              <div className="space-y-1">
                <label htmlFor="task-person" className="text-slate-400 block font-medium">
                  Chi deve farlo <span className="font-normal text-slate-500">(persona del progetto, se non è del team)</span>
                </label>
                <Select
                  id="task-person"
                  value={taskForm.personKey}
                  onChange={(e) => setTaskForm({ ...taskForm, personKey: e.target.value })}
                  className="bg-slate-900 border-slate-800 text-xs w-full"
                >
                  <option value="">Nessuno: lo facciamo noi</option>
                  {projectPeople.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                      {p.role ? ` · ${p.role}` : ''}
                    </option>
                  ))}
                </Select>
                {projectPeople.length === 0 && (
                  <span className="text-xs text-slate-400">Aggiungi le persone in &ldquo;Persone e storico&rdquo; per sceglierle qui.</span>
                )}
              </div>

              {/* Assignees multi select */}
              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Assegnatari (Operatori)</label>
                <div className="grid grid-cols-2 gap-2 p-2 bg-slate-900 border border-slate-800 rounded-lg max-h-32 overflow-y-auto">
                  {usersList.map((u) => {
                    const isSelected = taskForm.assignedUserIds.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center gap-2 cursor-pointer text-slate-200">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setTaskForm({ ...taskForm, assignedUserIds: [...taskForm.assignedUserIds, u.id] });
                            } else {
                              setTaskForm({
                                ...taskForm,
                                assignedUserIds: taskForm.assignedUserIds.filter((id) => id !== u.id),
                              });
                            }
                          }}
                          className="rounded bg-slate-800 border-slate-700"
                        />
                        <span className="truncate">{u.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Checklist */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <label className="text-slate-400 block font-medium">Checklist di Avanzamento</label>
                <div className="space-y-1.5">
                  {taskForm.checklist.map((item, idx) => (
                    <div key={item.id || idx} className="flex items-center justify-between gap-2 p-1.5 rounded bg-slate-900 border border-slate-800">
                      <label className="flex items-center gap-2 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={item.completed}
                          onChange={(e) => {
                            const updated = [...taskForm.checklist];
                            updated[idx].completed = e.target.checked;
                            setTaskForm({ ...taskForm, checklist: updated });
                          }}
                          className="rounded bg-slate-800 border-slate-700"
                        />
                        <span className={`text-xs ${item.completed ? 'line-through text-slate-400' : 'text-slate-200'}`}>
                          {item.text}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = taskForm.checklist.filter((_, i) => i !== idx);
                          setTaskForm({ ...taskForm, checklist: updated });
                        }}
                        className="text-rose-400 hover:text-rose-300 text-xs px-1"
                      >
                        &times;
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <Input
                    placeholder="Aggiungi punto checklist..."
                    value={newChecklistText}
                    onChange={(e) => setNewChecklistText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (newChecklistText.trim()) {
                          setTaskForm({
                            ...taskForm,
                            checklist: [
                              ...taskForm.checklist,
                              { id: `chk_${Date.now()}`, text: newChecklistText.trim(), completed: false },
                            ],
                          });
                          setNewChecklistText('');
                        }
                      }
                    }}
                    className="bg-slate-900 border-slate-800 text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (newChecklistText.trim()) {
                        setTaskForm({
                          ...taskForm,
                          checklist: [
                            ...taskForm.checklist,
                            { id: `chk_${Date.now()}`, text: newChecklistText.trim(), completed: false },
                          ],
                        });
                        setNewChecklistText('');
                      }
                    }}
                  >
                    +
                  </Button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-800">
                <Button type="button" variant="ghost" onClick={() => setIsTaskModalOpen(false)}>
                  Annulla
                </Button>
                <Button type="submit" className="bg-blue-600 hover:bg-blue-500">
                  {editingTask ? 'Salva Modifiche' : 'Crea Attività'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE MILESTONE */}
      {isMilestoneModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-base font-bold text-white">{editingMilestone ? 'Modifica milestone' : 'Nuova milestone'}</h3>
            <form onSubmit={handleCreateMilestone} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Titolo Milestone *</label>
                <Input
                  required
                  placeholder="Es: Rilascio MVP & Collaudo"
                  value={milestoneForm.title}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, title: e.target.value })}
                  className="bg-slate-900 border-slate-800"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Data di Scadenza *</label>
                <Input
                  type="date"
                  required
                  value={milestoneForm.dueDate}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, dueDate: e.target.value })}
                  className="bg-slate-900 border-slate-800"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Descrizione / Criteri</label>
                <textarea
                  rows={2}
                  placeholder="Criteri per considerare la milestone raggiunta..."
                  value={milestoneForm.description}
                  onChange={(e) => setMilestoneForm({ ...milestoneForm, description: e.target.value })}
                  className="w-full rounded-lg bg-slate-900 border border-slate-800 p-2 text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setIsMilestoneModalOpen(false);
                    setEditingMilestone(null);
                  }}
                >
                  Annulla
                </Button>
                <Button type="submit" className="bg-amber-600 hover:bg-amber-500">
                  {editingMilestone ? 'Salva' : 'Crea milestone'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: UPLOAD DOCUMENT */}
      {isDocModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-base font-bold text-white">Carica Documento di Progetto</h3>
            <form onSubmit={handleUploadDocument} className="space-y-4 text-xs">
              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Titolo Documento</label>
                <Input
                  placeholder="Es: Brief Iniziale / Report Collaudo"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="bg-slate-900 border-slate-800"
                />
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">Categoria</label>
                <Select
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value)}
                  className="bg-slate-900 border-slate-800 text-xs w-full"
                >
                  <option value="deliverable">Deliverable</option>
                  <option value="brief">Brief</option>
                  <option value="contratto">Contratto</option>
                  <option value="specifica_tecnica">Specifica Tecnica</option>
                  <option value="report">Report</option>
                  <option value="altro">Altro</option>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-slate-400 block font-medium">File (PDF, Doc, Immagini, max 25MB) *</label>
                <input
                  type="file"
                  required
                  onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-500 cursor-pointer"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setIsDocModalOpen(false)}>
                  Annulla
                </Button>
                <Button type="submit" isLoading={isUploadingDoc} className="bg-emerald-600 hover:bg-emerald-500">
                  Carica nel Vault
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: LINK TO ORDER (CONVERSION) */}
      <Dialog
        isOpen={isLinkOrderModalOpen}
        onClose={() => setIsLinkOrderModalOpen(false)}
        title="Collega a Commessa Operativa"
        description="Associa questo progetto a una commessa cliente. Tutte le attività, milestone e documenti saranno integralmente preservati."
        size="lg"
      >
        <form onSubmit={handleLinkToOrder} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 font-semibold mb-1">
              Seleziona Commessa Cliente *
            </label>
            <Select
              required
              value={selectedOrderIdToLink}
              onChange={(e) => setSelectedOrderIdToLink(e.target.value)}
              className="bg-slate-950 border-slate-700 text-xs w-full"
            >
              <option value="">Seleziona una commessa...</option>
              {ordersList.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} - {o.title} {o.leadCompanyName ? `(${o.leadCompanyName})` : ''}
                </option>
              ))}
            </Select>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 space-y-1">
            <div className="font-semibold text-slate-300 flex items-center gap-1">
              <Briefcase className="h-3.5 w-3.5 text-indigo-400" />
              <span>Conservazione integrale dei dati & Audit</span>
            </div>
            <p>
              Il tipo di progetto diventerà &ldquo;Cliente&rdquo; e verrà collegato alla commessa selezionata. Nessuna attività o documento verrà duplicato o rimosso.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsLinkOrderModalOpen(false)}
              className="border-slate-800"
            >
              Annulla
            </Button>
            <Button
              type="submit"
              disabled={isLinkingOrder || !selectedOrderIdToLink}
              className="bg-indigo-600 hover:bg-indigo-500 font-semibold"
            >
              {isLinkingOrder ? 'Collegamento in corso...' : 'Conferma e Collega'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* MODAL: EDIT PROJECT INFO */}
      <Dialog
        isOpen={isEditProjectOpen}
        onClose={() => setIsEditProjectOpen(false)}
        title="Modifica Dettagli Progetto"
        description="Aggiorna i parametri di pianificazione e la tipologia del progetto."
        size="lg"
      >
        <form onSubmit={handleSaveProjectDetails} className="space-y-4 text-xs">
          <div>
            <label className="text-slate-300 block font-semibold mb-1">Titolo Progetto *</label>
            <Input
              required
              value={projectForm.title}
              onChange={(e) => setProjectForm({ ...projectForm, title: e.target.value })}
              className="bg-slate-950 border-slate-700"
            />
          </div>

          <div>
            <label className="text-slate-300 block font-semibold mb-1">Tipologia di Progetto</label>
            <Select
              value={projectForm.projectType}
              onChange={(e) => setProjectForm({ ...projectForm, projectType: e.target.value as any })}
              className="bg-slate-950 border-slate-700 text-xs w-full"
            >
              <option value="client">Cliente (Progetto commessa / cliente)</option>
              <option value="presales">Pre-vendita (POC / Studio fattibilità)</option>
              <option value="internal">Interno (R&D / Iniziative aziendali)</option>
            </Select>
          </div>

          <div>
            <label className="text-slate-300 block font-semibold mb-1">Descrizione & Obiettivi</label>
            <textarea
              rows={3}
              value={projectForm.description}
              onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 block font-semibold mb-1">Data Inizio</label>
              <Input
                type="date"
                value={projectForm.startDate}
                onChange={(e) => setProjectForm({ ...projectForm, startDate: e.target.value })}
                className="bg-slate-950 border-slate-700"
              />
            </div>

            <div>
              <label className="text-slate-300 block font-semibold mb-1">Data Scadenza</label>
              <Input
                type="date"
                value={projectForm.dueDate}
                onChange={(e) => setProjectForm({ ...projectForm, dueDate: e.target.value })}
                className="bg-slate-950 border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-slate-300 block font-semibold mb-1">Azienda cliente</label>
              <Select
                value={projectForm.companyId}
                onChange={(e) => setProjectForm({ ...projectForm, companyId: e.target.value })}
                className="bg-slate-950 border-slate-700 text-sm w-full"
              >
                <option value="">Nessuna azienda</option>
                {projectForm.companyId && company && !(clientOptions?.companies || []).some((c: any) => c.id === projectForm.companyId) && (
                  <option value={projectForm.companyId}>{company.name}</option>
                )}
                {(clientOptions?.companies || []).map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-slate-300 block font-semibold mb-1">Persona / prospect collegato</label>
              {projectForm.leadId ? (
                <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100">
                  <span className="min-w-0 flex-1 truncate">
                    {pickedLeadName ||
                      (() => {
                        const l = (clientOptions?.leads || []).find((x: any) => x.id === projectForm.leadId) || (lead?.id === projectForm.leadId ? lead : null);
                        return l ? l.contactName && l.contactName !== l.companyName ? `${l.contactName} · ${l.companyName}` : l.companyName || l.contactName : 'Contatto collegato';
                      })()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectForm({ ...projectForm, leadId: '' });
                      setPickedLeadName(null);
                    }}
                    className="shrink-0 text-xs text-slate-400 underline hover:text-white"
                  >
                    Cambia
                  </button>
                </div>
              ) : (
                <ContactPicker
                  placeholder="Cerca nel CRM o in Google…"
                  onPick={(c) => {
                    if (c.leadId) {
                      setProjectForm({ ...projectForm, leadId: c.leadId });
                      setPickedLeadName(c.company && c.company !== c.name ? `${c.name} · ${c.company}` : c.name);
                    } else if (c.companyId) {
                      setProjectForm({ ...projectForm, companyId: c.companyId });
                    }
                  }}
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-300 block font-semibold mb-1">Budget Ore Totali</label>

              <Input
                type="number"
                min="0"
                value={projectForm.budgetHours}
                onChange={(e) => setProjectForm({ ...projectForm, budgetHours: Number(e.target.value) })}
                className="bg-slate-950 border-slate-700"
              />
            </div>

            <div>
              <label className="text-slate-300 block font-semibold mb-1">Project Manager</label>
              <Select
                value={projectForm.managerId}
                onChange={(e) => setProjectForm({ ...projectForm, managerId: e.target.value })}
                className="bg-slate-950 border-slate-700 text-xs w-full"
              >
                <option value="">Seleziona manager</option>
                {usersList.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <Button type="button" variant="outline" onClick={() => setIsEditProjectOpen(false)} className="border-slate-800">
              Annulla
            </Button>
            <Button type="submit" className="bg-blue-600 hover:bg-blue-500 font-semibold">
              Salva Modifiche
            </Button>
          </div>
        </form>
      </Dialog>

      {/* MODAL: APPLICA MODELLO DI PROCESSO */}
      <Dialog
        isOpen={isApplyTemplateModalOpen}
        onClose={() => setIsApplyTemplateModalOpen(false)}
        title="Applica Modello di Processo Operativo"
        description="Genera automaticamente compiti con durate lavorative, ruoli assegnati, checklist, milestone e dipendenze sequenziali (DAG)."
        size="xl"
      >
        <div className="space-y-4 text-xs">
          {applyError && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-300">
              {applyError}
            </div>
          )}

          {/* Stepper Header */}
          <div className="flex items-center gap-2 p-2 bg-slate-900/80 rounded-lg border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setApplyModalStep('config')}
              className={`flex-1 py-1.5 px-3 rounded-md font-semibold text-center transition-colors flex items-center justify-center gap-2 ${
                applyModalStep === 'config'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-black/30 flex items-center justify-center text-xs">1</span>
              <span>1. Configurazione & Ruoli</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (selectedTemplateId) handleGeneratePreview();
              }}
              className={`flex-1 py-1.5 px-3 rounded-md font-semibold text-center transition-colors flex items-center justify-center gap-2 ${
                applyModalStep === 'preview'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-black/30 flex items-center justify-center text-xs">2</span>
              <span>2. Anteprima Calendario & Duplicati</span>
            </button>
          </div>

          {/* STEP 1: CONFIGURATION */}
          {applyModalStep === 'config' && (
            <div className="space-y-4 max-h-[68vh] overflow-y-auto pr-1">
              {/* Template Selector */}
              <div>
                <label className="text-slate-300 block font-semibold mb-1">
                  Seleziona Modello di Processo dal Catalogo *
                </label>
                <Select
                  value={selectedTemplateId}
                  onChange={(e) => handleSelectTemplate(e.target.value)}
                  className="bg-slate-950 border-slate-700 text-xs w-full"
                >
                  <option value="">Seleziona un modello...</option>
                  {templateCatalog.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.code}) - {t.tasksCount} task, ~{t.estimatedWorkDays} gg lavorativi
                    </option>
                  ))}
                </Select>
              </div>

              {/* Selected Template Highlights */}
              {(() => {
                const currentTmpl = templateCatalog.find((t) => t.id === selectedTemplateId);
                if (!currentTmpl) return null;
                return (
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-200">{currentTmpl.name}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-xs bg-blue-500/10 text-blue-400 border-blue-500/30 font-mono">
                          v{currentTmpl.publishedVersionNumber || currentTmpl.currentVersionNumber || 1}
                        </Badge>
                        <Badge variant="outline" className="text-xs bg-purple-500/10 text-purple-400 border-purple-500/30">
                          {currentTmpl.category}
                        </Badge>
                      </div>
                    </div>
                    {currentTmpl.description && (
                      <p className="text-slate-400 leading-relaxed">{currentTmpl.description}</p>
                    )}
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800 text-slate-300">
                      <span>• {currentTmpl.phasesCount} Fasi operative</span>
                      <span>• {currentTmpl.milestonesCount} Milestone</span>
                      <span>• ~{currentTmpl.estimatedWorkDays} gg lavorativi</span>
                    </div>
                  </div>
                );
              })()}

              {/* Schedule Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block font-semibold mb-1">
                    Data di Avvio Lavori (Giorno 1) *
                  </label>
                  <Input
                    type="date"
                    required
                    value={templateStartDate}
                    onChange={(e) => setTemplateStartDate(e.target.value)}
                    className="bg-slate-950 border-slate-700"
                  />
                  <span className="text-xs text-slate-400 mt-0.5 block">
                    Il motore calcola automaticamente il calendario escludendo sabato e domenica.
                  </span>
                </div>

                <div>
                  <label className="text-slate-300 block font-semibold mb-1">
                    Assegnatario Predefinito / Fallback
                  </label>
                  <Select
                    value={defaultFallbackUserId}
                    onChange={(e) => setDefaultFallbackUserId(e.target.value)}
                    className="bg-slate-950 border-slate-700 text-xs w-full"
                  >
                    <option value="">Seleziona utente...</option>
                    {usersList.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.role})
                      </option>
                    ))}
                  </Select>
                  <span className="text-xs text-slate-400 mt-0.5 block">
                    Usato se nessun assegnatario specifico è mappato al ruolo.
                  </span>
                </div>
              </div>

              {/* Role Mapping Section */}
              {(() => {
                const currentTmpl = templateCatalog.find((t) => t.id === selectedTemplateId);
                const tmplTasks = currentTmpl?.activeVersion?.definition?.tasks || [];
                const distinctRoles = Array.from(new Set(tmplTasks.map((t: any) => t.suggestedRole || 'generic'))) as string[];
                if (distinctRoles.length === 0) return null;

                return (
                  <div className="space-y-2 p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                    <label className="text-slate-200 block font-semibold flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-blue-400" />
                      <span>Mappatura Ruoli Agenzia &rarr; Membri del Team</span>
                    </label>
                    <p className="text-xs text-slate-400">
                      Assegna automaticamente le attività a membri specifici in base al ruolo suggerito dal modello.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {distinctRoles.map((roleKey) => {
                        const foundRole = SUGGESTED_ROLES_TAXONOMY.find((r) => r.key === roleKey);
                        const roleLabel = foundRole ? foundRole.label : roleKey;
                        const matchingCount = tmplTasks.filter((t: any) => (t.suggestedRole || 'generic') === roleKey).length;

                        return (
                          <div key={roleKey} className="p-2 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-300">{roleLabel}</span>
                              <span className="text-xs text-slate-400">{matchingCount} task</span>
                            </div>
                            <Select
                              value={roleMappings[roleKey] || ''}
                              onChange={(e) => setRoleMappings({ ...roleMappings, [roleKey]: e.target.value })}
                              className="bg-slate-950 border-slate-700 text-xs w-full"
                            >
                              <option value="">Nessuno (usa fallback)</option>
                              {usersList.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name} ({u.role})
                                </option>
                              ))}
                            </Select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Exclusion Checklist */}
              {(() => {
                const currentTmpl = templateCatalog.find((t) => t.id === selectedTemplateId);
                const definition = currentTmpl?.activeVersion?.definition;
                if (!definition || !definition.phases) return null;

                return (
                  <div className="space-y-2 p-3.5 bg-slate-950 rounded-xl border border-slate-800">
                    <div className="flex items-center justify-between">
                      <label className="text-slate-200 block font-semibold flex items-center gap-1.5">
                        <ListTodo className="h-3.5 w-3.5 text-indigo-400" />
                        <span>Personalizzazione Perimetro (Escludi compiti opzionali)</span>
                      </label>
                      <span className="text-xs text-slate-400">
                        {excludedTaskCodes.length > 0 ? `${excludedTaskCodes.length} esclusi` : 'Tutti inclusi'}
                      </span>
                    </div>

                    <div className="space-y-3 pt-1">
                      {definition.phases.map((phase: any) => {
                        const phaseTasks = definition.tasks?.filter((t: any) => t.phaseId === phase.id) || [];
                        if (phaseTasks.length === 0) return null;

                        return (
                          <div key={phase.id} className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800 space-y-1.5">
                            <span className="text-xs font-semibold text-slate-300 block">{phase.name}</span>
                            <div className="grid grid-cols-1 gap-1">
                              {phaseTasks.map((task: any) => {
                                const isExcluded = excludedTaskCodes.includes(task.id);
                                return (
                                  <label
                                    key={task.id}
                                    className="flex items-center justify-between p-1.5 rounded hover:bg-slate-800/60 cursor-pointer text-xs"
                                  >
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="checkbox"
                                        checked={!isExcluded}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setExcludedTaskCodes(excludedTaskCodes.filter((id) => id !== task.id));
                                          } else {
                                            setExcludedTaskCodes([...excludedTaskCodes, task.id]);
                                          }
                                        }}
                                        className="rounded bg-slate-800 border-slate-700"
                                      />
                                      <span className={isExcluded ? 'line-through text-slate-400' : 'text-slate-200'}>
                                        {task.title}
                                      </span>
                                    </div>
                                    <span className="text-xs font-mono text-slate-400">
                                      {task.estimatedWorkDays} gg ({task.estimatedHours}h)
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Actions Step 1 */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsApplyTemplateModalOpen(false)}
                  className="border-slate-800"
                >
                  Annulla
                </Button>
                <Button
                  type="button"
                  onClick={handleGeneratePreview}
                  disabled={isPreviewLoading || !selectedTemplateId}
                  className="bg-blue-600 hover:bg-blue-500 font-semibold gap-1.5"
                >
                  {isPreviewLoading ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Calcolo Cronoprogramma...</span>
                    </>
                  ) : (
                    <>
                      <span>Genera Anteprima Calendario</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* STEP 2: PREVIEW & DUPLICATE CHECKS */}
          {applyModalStep === 'preview' && templatePreviewData && (
            <div className="space-y-4 max-h-[68vh] overflow-y-auto pr-1">
              {/* Preview KPI Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <span className="text-xs text-slate-400 block">Attività da Creare</span>
                  <span className="text-base font-bold text-white">{templatePreviewData.schedule?.tasks?.length || 0}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <span className="text-xs text-slate-400 block">Milestone da Creare</span>
                  <span className="text-base font-bold text-emerald-400">{templatePreviewData.schedule?.milestones?.length || 0}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <span className="text-xs text-slate-400 block">Durata Lavorativa</span>
                  <span className="text-base font-bold text-amber-400">~{templatePreviewData.schedule?.totalWorkDays || 0} gg lav.</span>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <span className="text-xs text-slate-400 block">Target Consegna</span>
                  <span className="text-xs font-mono font-bold text-blue-400 pt-0.5 block">{templatePreviewData.schedule?.targetEndDate || 'N/D'}</span>
                </div>
              </div>

              {/* Duplicate Warnings Alert */}
              {templatePreviewData.duplicateWarnings && templatePreviewData.duplicateWarnings.length > 0 && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1.5 text-xs">
                  <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>Controllo Duplicati: Rilevate possibili attività già presenti ({templatePreviewData.duplicateWarnings.length})</span>
                  </div>
                  <div className="space-y-1 text-amber-200/90 pl-5">
                    {templatePreviewData.duplicateWarnings.map((w: any, idx: number) => (
                      <div key={idx}>
                        • &ldquo;{w.templateTaskTitle}&rdquo; è simile a &ldquo;{w.existingTaskTitle}&rdquo; (Stato: {w.existingTaskStatus})
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Scheduled Tasks List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-blue-400" />
                  <span>Dettaglio Calendario & Assegnatari Calcolati</span>
                </h4>

                <div className="divide-y divide-slate-800 rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  {templatePreviewData.schedule?.tasks?.map((st: any) => {
                    const assignedUser = usersList.find((u) => u.id === st.assignedUserId);
                    return (
                      <div key={st.id} className="p-3 space-y-1 hover:bg-slate-900/40 transition-colors">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-200 text-xs">{st.title}</span>
                            <span className="text-xs text-slate-400 font-mono">({st.estimatedWorkDays}gg / {st.estimatedHours}h)</span>
                          </div>
                          <div className="flex items-center gap-2 font-mono text-xs">
                            <span className="text-blue-400">{st.plannedStartDate} &rarr; {st.plannedEndDate}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 pt-0.5">
                          <span>Assegnatario: <strong className="text-slate-300">{assignedUser?.name || 'Non assegnato'}</strong></span>
                          {st.predecessors && st.predecessors.length > 0 && (
                            <span>• Dipende da: <strong className="text-amber-400 font-mono">{st.predecessors.join(', ')}</strong></span>
                          )}
                          {st.checklist && st.checklist.length > 0 && (
                            <span>• Checklist: {st.checklist.length} elementi</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Actions Step 2 */}
              <div className="flex items-center justify-between pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setApplyModalStep('config')}
                  className="border-slate-800 text-xs"
                >
                  &larr; Modifica Parametri
                </Button>

                <Button
                  type="button"
                  onClick={handleExecuteApplyTemplate}
                  disabled={isApplyingTemplate}
                  className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 font-semibold gap-1.5 shadow-md shadow-blue-500/20 text-xs"
                >
                  {isApplyingTemplate ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Generazione Attività in corso...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Conferma e Applica al Progetto</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

