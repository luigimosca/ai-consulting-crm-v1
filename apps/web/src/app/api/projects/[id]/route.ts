import { NextResponse } from 'next/server';
import { stripMoney } from '@/lib/access-scope';
import {
  db,
  projects,
  orders,
  leads,
  companies,
  projectMilestones,
  tasks,
  taskAssignments,
  taskDependencies,
  documents,
  users,
} from '@ai-crm/db';
import { eq, desc, and, inArray } from 'drizzle-orm';
import { requireAuth, checkUserProjectAccess, getUserProjectRole } from '@/lib/auth';
import { recalculateProjectProgress, isTaskBlocked } from '@/lib/task-graph';
import { logActivity } from '@/lib/activity-logger';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;

    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) {
      return NextResponse.json({ error: 'Progetto non trovato' }, { status: 404 });
    }

    if (!checkUserProjectAccess(user, id, 'viewer')) {
      return NextResponse.json({ error: 'Accesso negato al progetto' }, { status: 403 });
    }

    // Commessa (if linked)
    let order = null;
    if (project.orderId) {
      order = db.select().from(orders).where(eq(orders.id, project.orderId)).get();
    }

    // Lead (direct or via order)
    const effectiveLeadId = project.leadId || order?.leadId || null;
    let lead = null;
    if (effectiveLeadId) {
      lead = db.select().from(leads).where(eq(leads.id, effectiveLeadId)).get();
    }

    // Company (direct or via order)
    const effectiveCompanyId = project.companyId || order?.companyId || null;
    let company = null;
    if (effectiveCompanyId) {
      company = db.select().from(companies).where(eq(companies.id, effectiveCompanyId)).get();
    }

    // Manager
    let manager = null;
    if (project.managerId) {
      manager = db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, project.managerId)).get();
    }

    // Milestones
    const milestones = db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, id))
      .orderBy(projectMilestones.dueDate)
      .all();

    // Tasks with assignments and dependencies
    const projectTasks = db
      .select()
      .from(tasks)
      .where(eq(tasks.projectId, id))
      .orderBy(tasks.sortOrder, tasks.createdAt)
      .all();

    // Assignments and dependencies of this project's tasks only
    const taskIds = projectTasks.map((t) => t.id);
    const allAssignments = taskIds.length === 0 ? [] : db
      .select({
        id: taskAssignments.id,
        taskId: taskAssignments.taskId,
        userId: taskAssignments.userId,
        role: taskAssignments.role,
        userName: users.name,
        userEmail: users.email,
      })
      .from(taskAssignments)
      .leftJoin(users, eq(taskAssignments.userId, users.id))
      .where(inArray(taskAssignments.taskId, taskIds))
      .all();

    const allDependencies = taskIds.length === 0
      ? []
      : db.select().from(taskDependencies).where(inArray(taskDependencies.successorTaskId, taskIds)).all();

    const tasksEnriched = projectTasks.map((t) => {
      const assignments = allAssignments.filter((a) => a.taskId === t.id);
      const predecessors = allDependencies.filter((d) => d.successorTaskId === t.id);
      const successors = allDependencies.filter((d) => d.predecessorTaskId === t.id);
      const isBlocked = isTaskBlocked(t.id);

      let checklist: unknown[] = [];
      try {
        const parsed = JSON.parse(t.checklistJson || '[]');
        if (Array.isArray(parsed)) checklist = parsed;
      } catch {}

      return {
        ...t,
        checklist,
        assignments,
        predecessors,
        successors,
        isBlocked,
      };
    });

    // Linked documents
    const linkedDocs = db
      .select()
      .from(documents)
      .where(and(eq(documents.entityType, 'project'), eq(documents.entityId, id)))
      .orderBy(desc(documents.createdAt))
      .all();

    // Accesso limitato: niente commessa (importi) né valore del prospect
    const limited = !!user.limitedAccess;
    return NextResponse.json({
      success: true,
      project: limited ? stripMoney(project as any) : project,
      order: limited ? (order ? { id: order.id, code: order.code, title: order.title, status: order.status } : null) : order,
      lead: limited && lead ? stripMoney(lead as any) : lead,
      company,
      manager,
      milestones,
      tasks: tasksEnriched,
      documents: linkedDocs,
      currentUser: { userId: user.userId, role: getUserProjectRole(user, id) },
    });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json({ error: error?.message || 'Errore recupero progetto' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuth();
    const { id } = await params;
    const body = await request.json();

    const project = db.select().from(projects).where(eq(projects.id, id)).get();
    if (!project) {
      return NextResponse.json({ error: 'Progetto non trovato' }, { status: 404 });
    }

    if (!checkUserProjectAccess(user, id, 'editor')) {
      return NextResponse.json({ error: 'Accesso negato: permessi insufficienti per modificare il progetto' }, { status: 403 });
    }

    const now = new Date().toISOString();
    const updates: any = { updatedAt: now };
    const beforeSnapshot = { ...project };

    if (body.title !== undefined) updates.title = body.title.trim();
    if (body.description !== undefined) updates.description = body.description;
    if (body.managerId !== undefined) updates.managerId = body.managerId;
    if (body.startDate !== undefined) updates.startDate = body.startDate;
    if (body.dueDate !== undefined) updates.dueDate = body.dueDate;
    if (body.budgetHours !== undefined) updates.budgetHours = Number(body.budgetHours) || 0;
    if (body.leadId !== undefined) updates.leadId = body.leadId;
    if (body.companyId !== undefined) updates.companyId = body.companyId;

    // Conversion or project type change
    let isConversion = false;
    if (body.projectType !== undefined && body.projectType !== project.projectType) {
      if (!['internal', 'presales', 'client'].includes(body.projectType)) {
        return NextResponse.json(
          { error: 'projectType non valido. Valori ammessi: internal, presales, client' },
          { status: 400 }
        );
      }
      updates.projectType = body.projectType;
      if (project.projectType === 'presales' && body.projectType === 'client') {
        isConversion = true;
      }
    }

    // Linking to order
    if (body.orderId !== undefined && body.orderId !== project.orderId) {
      if (body.orderId) {
        const order = db.select().from(orders).where(eq(orders.id, body.orderId)).get();
        if (!order) {
          return NextResponse.json({ error: 'Commessa specificata non trovata' }, { status: 404 });
        }
        updates.orderId = order.id;
        updates.projectType = 'client';
        if (order.leadId && !updates.leadId) updates.leadId = order.leadId;
        if (order.companyId && !updates.companyId) updates.companyId = order.companyId;
        isConversion = true;
      } else {
        updates.orderId = null;
      }
    }

    if (body.status !== undefined && body.status !== project.status) {
      updates.status = body.status;
      if (body.status === 'completato') {
        updates.completedAt = now;
        updates.progressPercent = 100;
      } else if (project.status === 'completato') {
        // Reopened: no longer completed, progress follows the tasks again.
        updates.completedAt = null;
      }
    }

    db.update(projects).set(updates).where(eq(projects.id, id)).run();
    if (updates.completedAt === null) recalculateProjectProgress(id);

    // Log activity with before & after snapshots
    const action = isConversion ? 'project_converted_to_client' : 'project_updated';
    await logActivity({
      entityType: 'project',
      entityId: id,
      action,
      performedBy: user.userId,
      details: {
        isConversion,
        changedFields: Object.keys(updates),
      },
      before: beforeSnapshot,
      after: { ...project, ...updates },
    });

    return NextResponse.json({
      success: true,
      message: isConversion ? 'Progetto convertito e collegato alla commessa con successo' : 'Progetto aggiornato con successo',
      project: { ...project, ...updates },
    });
  } catch (error: any) {
    if (error?.message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 });
    }
    if (error?.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Accesso negato' }, { status: 403 });
    }
    return NextResponse.json({ error: error?.message || 'Errore aggiornamento progetto' }, { status: 500 });
  }
}

