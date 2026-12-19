import { sqliteTable, text, integer, real, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['admin', 'operator'] }).notNull().default('operator'),
  status: text('status', { enum: ['active', 'inactive'] }).notNull().default('active'),
  avatar: text('avatar'),
  invitedBy: text('invited_by'),
  activatedAt: text('activated_at'),
  calendarSyncToken: text('calendar_sync_token').unique(),
  // 1 = vede solo le schede e i progetti a cui è assegnato (niente importi)
  limitedAccess: integer('limited_access', { mode: 'boolean' }).notNull().default(false),
  // Impronta (SHA-256) del codice personale con cui il telefono invia le chiamate al CRM
  phoneSyncTokenHash: text('phone_sync_token_hash'),
  // Ultimo segnale ricevuto dal telefono (per mostrare che il collegamento funziona)
  phoneSyncLastAt: text('phone_sync_last_at'),
  phoneSyncLastInfo: text('phone_sync_last_info'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at'),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  token: text('token').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
});

export const leads = sqliteTable('leads', {
  id: text('id').primaryKey(),
  companyName: text('company_name').notNull(),
  website: text('website'),
  source: text('source', { enum: ['sito', 'maps', 'directory', 'referral'] }).notNull().default('sito'),
  sector: text('sector', { 
    enum: ['studi_legali', 'commercialisti', 'horeca_ristoranti', 'horeca_hotel', 'ecommerce', 'local_services'] 
  }).notNull().default('local_services'),
  score: integer('score').notNull().default(0),
  status: text('status', { 
    enum: ['nuovo', 'arricchito', 'in_contatto', 'qualificato', 'proposta', 'convertito', 'perso'] 
  }).notNull().default('nuovo'),
  contactName: text('contact_name'),
  contactRole: text('contact_role'),
  nextAction: text('next_action'),
  nextActionDate: text('next_action_date'),
  estimatedValue: integer('estimated_value'), // in centesimi
  ownerId: text('owner_id'),
  lostReason: text('lost_reason'),
  lastContactAt: text('last_contact_at'),
  // 'partner' = chi ci porta clienti (agenzie, consulenti): non è una vendita da chiudere
  leadType: text('lead_type', { enum: ['prospect', 'partner', 'professionista'] }).notNull().default('prospect'),
  // Prospect segnalato da un partner (o da un altro lead)
  referredByLeadId: text('referred_by_lead_id'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  city: text('city'),
  notes: text('notes'),
  marketingConsentStatus: text('marketing_consent_status', {
    enum: ['pending', 'granted', 'revoked', 'not_applicable'],
  })
    .notNull()
    .default('pending'),
  optedOutChannelsJson: text('opted_out_channels_json'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const companies = sqliteTable('companies', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  legalName: text('legal_name'),
  vatId: text('vat_id'),
  fiscalCode: text('fiscal_code'),
  rea: text('rea'),
  sector: text('sector').notNull(),
  ateco: text('ateco'),
  legalAddress: text('legal_address'),
  operatingAddress: text('operating_address'),
  estimatedRevenue: text('estimated_revenue'),
  employeeCount: text('employee_count'),
  techStackJson: text('tech_stack_json'),
  address: text('address'),
  city: text('city'),
  province: text('province'),
  phone: text('phone'),
  email: text('email'),
  pec: text('pec'),
  website: text('website'),
  rating: real('rating'),
  reviewCount: integer('review_count'),
  notes: text('notes'),
  source: text('source'),
  sourceUrl: text('source_url'),
  providerPlaceId: text('provider_place_id'),
  confidence: text('confidence'),
  rawSourceData: text('raw_source_data'),
  fieldSourcesJson: text('field_sources_json'),
  marketingConsentStatus: text('marketing_consent_status', {
    enum: ['pending', 'granted', 'revoked', 'not_applicable'],
  })
    .notNull()
    .default('pending'),
  optedOutChannelsJson: text('opted_out_channels_json'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const demoRequests = sqliteTable('demo_requests', {
  id: text('id').primaryKey(),
  leadId: text('lead_id').references(() => leads.id),
  contactName: text('contact_name').notNull(),
  contactEmail: text('contact_email').notNull(),
  contactPhone: text('contact_phone'),
  sector: text('sector'),
  companySize: text('company_size'),
  preferredDate: text('preferred_date'),
  notes: text('notes'),
  status: text('status', { enum: ['pending', 'confirmed', 'completed', 'cancelled'] }).notNull().default('pending'),
  createdAt: text('created_at').notNull(),
});

export const enrichmentData = sqliteTable('enrichment_data', {
  id: text('id').primaryKey(),
  companyId: text('company_id').references(() => companies.id),
  leadId: text('lead_id').references(() => leads.id),
  source: text('source').notNull(),
  dataJson: text('data_json').notNull(),
  enrichedAt: text('enriched_at').notNull(),
});

export const chatMessages = sqliteTable('chat_messages', {
  id: text('id').primaryKey(),
  leadId: text('lead_id').references(() => leads.id),
  sessionId: text('session_id').notNull(),
  role: text('role', { enum: ['user', 'assistant', 'system'] }).notNull(),
  content: text('content').notNull(),
  createdAt: text('created_at').notNull(),
});

// ---------------------------------------------------------------------------
// Nuove Tabelle Dedicate per il Sistema Reale di Lead Enrichment
// ---------------------------------------------------------------------------

export const enrichmentRuns = sqliteTable(
  'enrichment_runs',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    status: text('status', { enum: ['running', 'completed', 'partial', 'failed'] }).notNull().default('running'),
    startedAt: text('started_at').notNull(),
    completedAt: text('completed_at'),
    overallConfidence: real('overall_confidence').notNull().default(0),
    commercialScore: integer('commercial_score').notNull().default(0),
    reliabilityScore: integer('reliability_score').notNull().default(0),
    summaryJson: text('summary_json'),
  },
  (table) => ({
    leadIdIdx: index('enrichment_runs_lead_id_idx').on(table.leadId),
    startedAtIdx: index('enrichment_runs_started_at_idx').on(table.startedAt),
  })
);

export const websiteAnalysis = sqliteTable(
  'website_analysis',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').notNull().references(() => enrichmentRuns.id),
    url: text('url').notNull(),
    isReachable: integer('is_reachable', { mode: 'boolean' }).notNull().default(false),
    isHttps: integer('is_https', { mode: 'boolean' }).notNull().default(false),
    httpStatus: integer('http_status'),
    title: text('title'),
    metaDescription: text('meta_description'),
    cms: text('cms'),
    isEcommerce: integer('is_ecommerce', { mode: 'boolean' }).notNull().default(false),
    hasChatbot: integer('has_chatbot', { mode: 'boolean' }).notNull().default(false),
    hasWhatsapp: integer('has_whatsapp', { mode: 'boolean' }).notNull().default(false),
    hasBooking: integer('has_booking', { mode: 'boolean' }).notNull().default(false),
    hasContactForm: integer('has_contact_form', { mode: 'boolean' }).notNull().default(false),
    hasAnalytics: integer('has_analytics', { mode: 'boolean' }).notNull().default(false),
    hasPixel: integer('has_pixel', { mode: 'boolean' }).notNull().default(false),
    hasNewsletter: integer('has_newsletter', { mode: 'boolean' }).notNull().default(false),
    isMultilingual: integer('is_multilingual', { mode: 'boolean' }).notNull().default(false),
    detectedTechJson: text('detected_tech_json'),
    subpagesScannedJson: text('subpages_scanned_json'),
    analyzedAt: text('analyzed_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('website_analysis_lead_id_idx').on(table.leadId),
    runIdIdx: index('website_analysis_run_id_idx').on(table.runId),
  })
);

export const publicContacts = sqliteTable(
  'public_contacts',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').notNull().references(() => enrichmentRuns.id),
    type: text('type', { 
      enum: ['generic_email', 'pec', 'named_email', 'phone', 'whatsapp', 'social'] 
    }).notNull(),
    value: text('value').notNull(),
    sourceUrl: text('source_url'),
    confidence: real('confidence').notNull().default(0.5),
    isVerified: integer('is_verified', { mode: 'boolean' }).notNull().default(false),
    collectedAt: text('collected_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('public_contacts_lead_id_idx').on(table.leadId),
    runIdIdx: index('public_contacts_run_id_idx').on(table.runId),
    collectedAtIdx: index('public_contacts_collected_at_idx').on(table.collectedAt),
  })
);

export const financialIndicators = sqliteTable(
  'financial_indicators',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').notNull().references(() => enrichmentRuns.id),
    vatId: text('vat_id'),
    taxCode: text('tax_code'),
    legalForm: text('legal_form'),
    atecoCode: text('ateco_code'),
    revenueType: text('revenue_type', { enum: ['official', 'estimated', 'unavailable'] }).notNull().default('unavailable'),
    revenueMin: integer('revenue_min'),
    revenueMax: integer('revenue_max'),
    revenueOfficial: integer('revenue_official'),
    profitOfficial: integer('profit_official'),
    employeesMin: integer('employees_min'),
    employeesMax: integer('employees_max'),
    employeesOfficial: integer('employees_official'),
    sourceName: text('source_name').notNull(),
    sourceUrl: text('source_url'),
    sourceYear: integer('source_year'),
    confidence: real('confidence').notNull().default(0.3),
    notes: text('notes'),
    collectedAt: text('collected_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('financial_indicators_lead_id_idx').on(table.leadId),
    runIdIdx: index('financial_indicators_run_id_idx').on(table.runId),
  })
);

export const reviewsSignals = sqliteTable(
  'reviews_signals',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').notNull().references(() => enrichmentRuns.id),
    sourceName: text('source_name').notNull(),
    sourceUrl: text('source_url'),
    hasPublicRating: integer('has_public_rating', { mode: 'boolean' }).notNull().default(false),
    ratingValue: real('rating_value'),
    reviewCount: integer('review_count'),
    signalsJson: text('signals_json'),
    collectedAt: text('collected_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('reviews_signals_lead_id_idx').on(table.leadId),
    runIdIdx: index('reviews_signals_run_id_idx').on(table.runId),
  })
);

export const growthSignals = sqliteTable(
  'growth_signals',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').notNull().references(() => enrichmentRuns.id),
    growthLevel: text('growth_level', { enum: ['low', 'medium', 'high', 'unknown'] }).notNull().default('unknown'),
    confidence: real('confidence').notNull().default(0),
    signalsJson: text('signals_json'),
    sourceUrlsJson: text('source_urls_json'),
    observedAt: text('observed_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('growth_signals_lead_id_idx').on(table.leadId),
    runIdIdx: index('growth_signals_run_id_idx').on(table.runId),
  })
);

export const enrichmentSources = sqliteTable(
  'enrichment_sources',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').notNull().references(() => enrichmentRuns.id),
    adapterName: text('adapter_name').notNull(),
    status: text('status', { enum: ['success', 'partial', 'failed', 'skipped'] }).notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    itemsCount: integer('items_count').notNull().default(0),
    errorMessage: text('error_message'),
    executedAt: text('executed_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('enrichment_sources_lead_id_idx').on(table.leadId),
    runIdIdx: index('enrichment_sources_run_id_idx').on(table.runId),
  })
);

export const decisionMakers = sqliteTable(
  'decision_makers',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').notNull().references(() => leads.id),
    runId: text('run_id').references(() => enrichmentRuns.id),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(),
    department: text('department', {
      enum: ['management', 'marketing', 'medical', 'legal', 'sales', 'operations', 'tech', 'other']
    }).notNull().default('management'),
    seniority: text('seniority', {
      enum: ['c_level', 'owner', 'director', 'manager', 'specialist']
    }).notNull().default('owner'),
    email: text('email'),
    phone: text('phone'),
    linkedinUrl: text('linkedin_url'),
    avatarUrl: text('avatar_url'),
    confidence: real('confidence').notNull().default(0.7),
    source: text('source').notNull().default('team_page'),
    sourceUrl: text('source_url'),
    rawData: text('raw_data'),
    extractedAt: text('extracted_at').notNull(),
    lastVerifiedAt: text('last_verified_at'),
    verificationMethod: text('verification_method', {
      enum: ['website_published', 'pattern_inferred', 'manual_verified', 'unverified']
    }).notNull().default('website_published'),
    isVerified: integer('is_verified', { mode: 'boolean' }).notNull().default(false),
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('decision_makers_lead_id_idx').on(table.leadId),
  })
);

// ---------------------------------------------------------------------------
// FASE 1: Ciclo Operativo Agenzia (Preventivi, Approvazioni, Commesse, Progetti, Compiti, Documenti, Gantt)
// ---------------------------------------------------------------------------

export const quotes = sqliteTable(
  'quotes',
  {
    id: text('id').primaryKey(),
    quoteNumber: text('quote_number').notNull().unique(),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    projectId: text('project_id'),
    title: text('title').notNull(),
    status: text('status', {
      enum: ['bozza', 'in_approvazione_interna', 'approvato_internamente', 'inviato', 'accettato', 'rifiutato', 'scaduto']
    }).notNull().default('bozza'),
    currentVersionNumber: integer('current_version_number').notNull().default(1),
    subtotal: integer('subtotal').notNull().default(0), // in centesimi di euro per evitare errori di arrotondamento float
    discountTotal: integer('discount_total').notNull().default(0),
    taxRate: real('tax_rate').notNull().default(22.0),
    taxTotal: integer('tax_total').notNull().default(0),
    totalAmount: integer('total_amount').notNull().default(0),
    currency: text('currency').notNull().default('EUR'),
    validUntil: text('valid_until'),
    paymentTerms: text('payment_terms'),
    deliveryTerms: text('delivery_terms'),
    notes: text('notes'),
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    leadIdIdx: index('quotes_lead_id_idx').on(table.leadId),
    statusIdx: index('quotes_status_idx').on(table.status),
    quoteNumberIdx: index('quotes_quote_number_idx').on(table.quoteNumber),
  })
);

export const quoteVersions = sqliteTable(
  'quote_versions',
  {
    id: text('id').primaryKey(),
    quoteId: text('quote_id').notNull().references(() => quotes.id),
    versionNumber: integer('version_number').notNull(),
    status: text('status', {
      enum: ['bozza', 'in_approvazione_interna', 'approvato_internamente', 'inviato', 'accettato', 'rifiutato', 'scaduto']
    }).notNull(),
    subtotal: integer('subtotal').notNull().default(0),
    discountTotal: integer('discount_total').notNull().default(0),
    taxRate: real('tax_rate').notNull().default(22.0),
    taxTotal: integer('tax_total').notNull().default(0),
    totalAmount: integer('total_amount').notNull().default(0),
    validUntil: text('valid_until'),
    paymentTerms: text('payment_terms'),
    deliveryTerms: text('delivery_terms'),
    notes: text('notes'),
    snapshotItemsJson: text('snapshot_items_json').notNull(), // Snapshot immutabile righe
    senderSnapshotJson: text('sender_snapshot_json'), // Snapshot immutabile mittente (dati fiscali, brand, logo, footer)
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    quoteIdIdx: index('quote_versions_quote_id_idx').on(table.quoteId),
    versionNumberIdx: index('quote_versions_number_idx').on(table.quoteId, table.versionNumber),
  })
);

export const quoteItems = sqliteTable(
  'quote_items',
  {
    id: text('id').primaryKey(),
    quoteId: text('quote_id').notNull().references(() => quotes.id),
    versionNumber: integer('version_number').notNull().default(1),
    description: text('description').notNull(),
    quantity: real('quantity').notNull().default(1),
    unitPrice: integer('unit_price').notNull().default(0), // in centesimi di euro
    discountPercent: real('discount_percent').notNull().default(0),
    taxRate: real('tax_rate').notNull().default(22.0),
    costType: text('cost_type', {
      enum: ['one_time', 'recurring_monthly', 'recurring_yearly']
    }).notNull().default('one_time'),
    sortOrder: integer('sort_order').notNull().default(0),
    lineTotal: integer('line_total').notNull().default(0), // in centesimi di euro
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    quoteIdIdx: index('quote_items_quote_id_idx').on(table.quoteId),
  })
);

export const approvals = sqliteTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type', {
      enum: ['quote', 'quote_version', 'order', 'project']
    }).notNull(),
    entityId: text('entity_id').notNull(),
    approvalType: text('approval_type', {
      enum: ['internal', 'client']
    }).notNull(),
    status: text('status', {
      enum: ['richiesta', 'approvata', 'rifiutata']
    }).notNull().default('richiesta'),
    requestedBy: text('requested_by').notNull().references(() => users.id),
    requestedAt: text('requested_at').notNull(),
    decidedBy: text('decided_by'), // ID utente interno o nome referente cliente
    decidedAt: text('decided_at'),
    comment: text('comment'),
    method: text('method', {
      enum: ['email_confirmation', 'signed_document', 'verbal_with_notes', 'portal_action', 'internal_review']
    }),
    evidenceDocumentId: text('evidence_document_id'),
    evidenceNotes: text('evidence_notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    entityIdx: index('approvals_entity_idx').on(table.entityType, table.entityId),
    statusIdx: index('approvals_status_idx').on(table.status),
  })
);

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(), // e.g. COM-2026-0001
    title: text('title').notNull(),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    quoteId: text('quote_id').references(() => quotes.id),
    quoteVersionId: text('quote_version_id').references(() => quoteVersions.id),
    agreedValue: integer('agreed_value').notNull().default(0), // in centesimi
    currency: text('currency').notNull().default('EUR'),
    status: text('status', {
      enum: ['da_avviare', 'attiva', 'sospesa', 'completata', 'annullata']
    }).notNull().default('da_avviare'),
    managerId: text('manager_id').references(() => users.id),
    startDate: text('start_date'),
    dueDate: text('due_date'),
    completedAt: text('completed_at'),
    deliverablesSnapshotJson: text('deliverables_snapshot_json'), // snapshot prestazioni concordate
    notes: text('notes'),
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    codeIdx: index('orders_code_idx').on(table.code),
    leadIdIdx: index('orders_lead_id_idx').on(table.leadId),
    quoteIdIdx: index('orders_quote_id_idx').on(table.quoteId),
    statusIdx: index('orders_status_idx').on(table.status),
    managerIdIdx: index('orders_manager_id_idx').on(table.managerId),
  })
);

export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    projectType: text('project_type', {
      enum: ['internal', 'presales', 'client']
    }).notNull().default('client'),
    orderId: text('order_id').references(() => orders.id), // Nullable for internal & presales
    leadId: text('lead_id').references(() => leads.id), // Optional for presales
    companyId: text('company_id').references(() => companies.id), // Required for client
    code: text('code').notNull(), // e.g. PRJ-2026-0001
    title: text('title').notNull(),
    description: text('description'),
    status: text('status', {
      enum: ['pianificato', 'in_corso', 'in_pausa', 'completato', 'annullato']
    }).notNull().default('pianificato'),
    managerId: text('manager_id').references(() => users.id),
    startDate: text('start_date'),
    dueDate: text('due_date'),
    completedAt: text('completed_at'),
    progressPercent: integer('progress_percent').notNull().default(0),
    budgetHours: real('budget_hours').default(0),
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    projectTypeIdx: index('projects_project_type_idx').on(table.projectType),
    orderIdIdx: index('projects_order_id_idx').on(table.orderId),
    leadIdIdx: index('projects_lead_id_idx').on(table.leadId),
    companyIdIdx: index('projects_company_id_idx').on(table.companyId),
    statusIdx: index('projects_status_idx').on(table.status),
    managerIdIdx: index('projects_manager_id_idx').on(table.managerId),
  })
);


export const projectMilestones = sqliteTable(
  'project_milestones',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id),
    title: text('title').notNull(),
    description: text('description'),
    dueDate: text('due_date').notNull(),
    actualDate: text('actual_date'),
    status: text('status', {
      enum: ['in_programma', 'raggiunta', 'in_ritardo', 'annullata']
    }).notNull().default('in_programma'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    projectIdIdx: index('project_milestones_project_id_idx').on(table.projectId),
    statusIdx: index('project_milestones_status_idx').on(table.status),
  })
);

export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id),
    milestoneId: text('milestone_id').references(() => projectMilestones.id),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status', {
      enum: ['da_fare', 'in_corso', 'in_revisione', 'bloccato', 'completato']
    }).notNull().default('da_fare'),
    priority: text('priority', {
      enum: ['bassa', 'media', 'alta', 'urgente']
    }).notNull().default('media'),
    plannedStartDate: text('planned_start_date'),
    plannedEndDate: text('planned_end_date'),
    actualStartDate: text('actual_start_date'),
    actualEndDate: text('actual_end_date'),
    estimatedHours: real('estimated_hours').default(0),
    actualHours: real('actual_hours').default(0),
    progressPercent: integer('progress_percent').notNull().default(0),
    checklistJson: text('checklist_json').default('[]'), // array di { id, text, completed }
    // Persona a cui si riferisce il compito (es. "Chiamare Vincenzo"): facoltativa
    leadId: text('lead_id'),
    companyId: text('company_id'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    projectIdIdx: index('tasks_project_id_idx').on(table.projectId),
    statusIdx: index('tasks_status_idx').on(table.status),
    priorityIdx: index('tasks_priority_idx').on(table.priority),
  })
);

export const taskAssignments = sqliteTable(
  'task_assignments',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id').notNull().references(() => tasks.id),
    userId: text('user_id').notNull().references(() => users.id),
    role: text('role', {
      enum: ['lead', 'contributor', 'reviewer']
    }).notNull().default('contributor'),
    assignedAt: text('assigned_at').notNull(),
  },
  (table) => ({
    taskIdIdx: index('task_assignments_task_id_idx').on(table.taskId),
    userIdIdx: index('task_assignments_user_id_idx').on(table.userId),
  })
);

export const taskDependencies = sqliteTable(
  'task_dependencies',
  {
    id: text('id').primaryKey(),
    predecessorTaskId: text('predecessor_task_id').notNull().references(() => tasks.id),
    successorTaskId: text('successor_task_id').notNull().references(() => tasks.id),
    dependencyType: text('dependency_type', {
      enum: ['finish_to_start']
    }).notNull().default('finish_to_start'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    predecessorIdx: index('task_dep_predecessor_idx').on(table.predecessorTaskId),
    successorIdx: index('task_dep_successor_idx').on(table.successorTaskId),
  })
);

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey(),
    originalName: text('original_name').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    storageProvider: text('storage_provider').notNull().default('local'),
    entityType: text('entity_type', {
      enum: ['lead', 'company', 'quote', 'approval', 'order', 'project', 'task', 'client_request', 'general']
    }).notNull(),
    entityId: text('entity_id').notNull(),
    version: integer('version').notNull().default(1),
    visibility: text('visibility', {
      enum: ['internal', 'client']
    }).notNull().default('internal'),
    uploadedBy: text('uploaded_by').notNull().references(() => users.id),
    notes: text('notes'),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    entityIdx: index('documents_entity_idx').on(table.entityType, table.entityId),
    uploadedByIdx: index('documents_uploaded_by_idx').on(table.uploadedBy),
  })
);

/** Google Drive del team: un solo collegamento (riga 'org'), fatto da un amministratore. */
export const googleDriveConnection = sqliteTable('google_drive_connection', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  googleEmail: text('google_email').notNull(),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  accessTokenEnc: text('access_token_enc'),
  accessTokenExpiresAt: text('access_token_expires_at'),
  scope: text('scope'),
  status: text('status').notNull().default('active'),
  lastError: text('last_error'),
  rootFolderId: text('root_folder_id'),
  projectsFolderId: text('projects_folder_id'),
  contactsFolderId: text('contacts_folder_id'),
  connectedAt: text('connected_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
export type GoogleDriveConnection = typeof googleDriveConnection.$inferSelect;

/** Cartella Drive di un progetto, prospect/partner o cliente. */
export const driveFolders = sqliteTable(
  'drive_folders',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    folderId: text('folder_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    entityIdx: uniqueIndex('drive_folders_entity_idx').on(table.entityType, table.entityId),
  })
);

export const activityLog = sqliteTable(
  'activity_log',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    performedBy: text('performed_by').notNull().references(() => users.id),
    detailsJson: text('details_json'),
    beforeJson: text('before_json'),
    afterJson: text('after_json'),
    ipAddress: text('ip_address'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    entityIdx: index('activity_log_entity_idx').on(table.entityType, table.entityId),
    performedByIdx: index('activity_log_performed_by_idx').on(table.performedBy),
    createdAtIdx: index('activity_log_created_at_idx').on(table.createdAt),
  })
);

// ---------------------------------------------------------------------------
// Modelli di Processo (Process Templates, Versioni Immutabili e Modelli Applicati)
// ---------------------------------------------------------------------------

export const processTemplates = sqliteTable(
  'process_templates',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    code: text('code').notNull().unique(), // e.g. WEBSITE_CREATION, SEO_LAUNCH
    category: text('category', {
      enum: ['website', 'seo', 'google_ads', 'meta_ads', 'marketing']
    }).notNull().default('website'),
    description: text('description'),
    status: text('status', {
      enum: ['draft', 'active', 'archived']
    }).notNull().default('draft'),
    currentVersionNumber: integer('current_version_number').notNull().default(1),
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    codeIdx: index('process_templates_code_idx').on(table.code),
    categoryIdx: index('process_templates_category_idx').on(table.category),
    statusIdx: index('process_templates_status_idx').on(table.status),
  })
);

export const processTemplateVersions = sqliteTable(
  'process_template_versions',
  {
    id: text('id').primaryKey(),
    templateId: text('template_id').notNull().references(() => processTemplates.id),
    versionNumber: integer('version_number').notNull(),
    status: text('status', {
      enum: ['draft', 'published', 'archived']
    }).notNull().default('draft'),
    changelog: text('changelog'),
    definitionJson: text('definition_json').notNull(), // Snapshot immutabile di fasi, milestone, task, durate, ruoli, checklist, dipendenze
    createdBy: text('created_by').notNull().references(() => users.id),
    publishedAt: text('published_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    templateIdIdx: index('process_template_versions_template_id_idx').on(table.templateId),
    versionNumberIdx: index('process_template_versions_number_idx').on(table.templateId, table.versionNumber),
    statusIdx: index('process_template_versions_status_idx').on(table.status),
  })
);

export const projectAppliedTemplates = sqliteTable(
  'project_applied_templates',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id),
    templateId: text('template_id').notNull().references(() => processTemplates.id),
    templateVersionId: text('template_version_id').notNull().references(() => processTemplateVersions.id),
    templateVersionNumber: integer('template_version_number').notNull(),
    appliedBy: text('applied_by').notNull().references(() => users.id),
    appliedAt: text('applied_at').notNull(),
    idempotencyKey: text('idempotency_key'),
    taskMappingJson: text('task_mapping_json').notNull(), // mappa templateTaskId -> realTaskId, templateMilestoneId -> realMilestoneId
    notes: text('notes'),
  },
  (table) => ({
    projectIdIdx: index('proj_applied_templates_project_id_idx').on(table.projectId),
    templateIdIdx: index('proj_applied_templates_template_id_idx').on(table.templateId),
    idempotencyKeyIdx: index('proj_applied_templates_idempotency_idx').on(table.idempotencyKey),
  })
);

// ---------------------------------------------------------------------------
// Raccolta Materiali, Informazioni e Accessi del Cliente (Client Requests)
// ---------------------------------------------------------------------------

export const clientRequests = sqliteTable(
  'client_requests',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').notNull().references(() => projects.id),
    orderId: text('order_id').references(() => orders.id),
    companyId: text('company_id').references(() => companies.id),
    title: text('title').notNull(),
    description: text('description'),
    category: text('category', {
      enum: ['brand', 'content', 'assets', 'accesses', 'strategy', 'technical', 'general']
    }).notNull().default('general'),
    status: text('status', {
      enum: ['requested', 'partially_received', 'received', 'under_review', 'approved', 'rejected', 'cancelled']
    }).notNull().default('requested'),
    priority: text('priority', {
      enum: ['low', 'medium', 'high', 'urgent']
    }).notNull().default('medium'),
    dueDate: text('due_date'),
    requestedByUserId: text('requested_by_user_id').notNull().references(() => users.id),
    assignedToUserId: text('assigned_to_user_id').references(() => users.id),
    clientVisible: integer('client_visible', { mode: 'boolean' }).notNull().default(true),
    blocksTaskCompletion: integer('blocks_task_completion', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    receivedAt: text('received_at'),
    approvedAt: text('approved_at'),
    approvedByUserId: text('approved_by_user_id').references(() => users.id),
    rejectionReason: text('rejection_reason'),
    templateCode: text('template_code'),
    templateVersion: integer('template_version'),
    idempotencyKey: text('idempotency_key'),
  },
  (table) => ({
    projectIdIdx: index('client_requests_project_id_idx').on(table.projectId),
    orderIdIdx: index('client_requests_order_id_idx').on(table.orderId),
    companyIdIdx: index('client_requests_company_id_idx').on(table.companyId),
    statusIdx: index('client_requests_status_idx').on(table.status),
    categoryIdx: index('client_requests_category_idx').on(table.category),
    priorityIdx: index('client_requests_priority_idx').on(table.priority),
    idempotencyIdx: index('client_requests_idempotency_idx').on(table.idempotencyKey),
  })
);

export const clientRequestItems = sqliteTable(
  'client_request_items',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id').notNull().references(() => clientRequests.id),
    label: text('label').notNull(),
    description: text('description'),
    itemType: text('item_type', {
      enum: ['file', 'text', 'url', 'access_confirmation', 'selection']
    }).notNull().default('text'),
    required: integer('required', { mode: 'boolean' }).notNull().default(true),
    status: text('status', {
      enum: ['missing', 'received', 'approved', 'rejected']
    }).notNull().default('missing'),
    valueText: text('value_text'),
    valueUrl: text('value_url'),
    documentId: text('document_id').references(() => documents.id),
    sourceUrl: text('source_url'),
    notes: text('notes'),
    accessConfigJson: text('access_config_json'), // Per access_confirmation
    selectionOptionsJson: text('selection_options_json'), // Per selection
    sortOrder: integer('sort_order').notNull().default(0),
    receivedAt: text('received_at'),
    approvedAt: text('approved_at'),
  },
  (table) => ({
    requestIdIdx: index('client_request_items_request_id_idx').on(table.requestId),
    statusIdx: index('client_request_items_status_idx').on(table.status),
    itemTypeIdx: index('client_request_items_type_idx').on(table.itemType),
  })
);

export const clientRequestTaskLinks = sqliteTable(
  'client_request_task_links',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id').notNull().references(() => clientRequests.id),
    taskId: text('task_id').notNull().references(() => tasks.id),
    relationType: text('relation_type', {
      enum: ['blocks', 'supports']
    }).notNull().default('blocks'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    requestIdIdx: index('client_req_task_links_request_id_idx').on(table.requestId),
    taskIdIdx: index('client_req_task_links_task_id_idx').on(table.taskId),
  })
);

export const requestComments = sqliteTable(
  'request_comments',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id').notNull().references(() => clientRequests.id),
    authorUserId: text('author_user_id').notNull().references(() => users.id),
    content: text('content').notNull(),
    visibility: text('visibility', {
      enum: ['internal', 'client']
    }).notNull().default('internal'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    requestIdIdx: index('request_comments_request_id_idx').on(table.requestId),
    authorUserIdIdx: index('request_comments_author_idx').on(table.authorUserId),
  })
);

// ---------------------------------------------------------------------------
// Team & Permessi (Project Members & User Invitations)
// ---------------------------------------------------------------------------

export const projectMembers = sqliteTable(
  'project_members',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    projectRole: text('project_role', {
      enum: ['manager', 'editor', 'contributor', 'viewer'],
    })
      .notNull()
      .default('contributor'),
    status: text('status', { enum: ['active', 'inactive'] })
      .notNull()
      .default('active'),
    joinedAt: text('joined_at').notNull(),
    addedBy: text('added_by').references(() => users.id),
  },
  (table) => ({
    projectIdIdx: index('project_members_project_id_idx').on(table.projectId),
    userIdIdx: index('project_members_user_id_idx').on(table.userId),
    projectUserIdx: index('project_members_proj_user_idx').on(table.projectId, table.userId),
  })
);

export const userInvitations = sqliteTable(
  'user_invitations',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    role: text('role', { enum: ['admin', 'operator'] })
      .notNull()
      .default('operator'),
    token: text('token').notNull().unique(),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    tokenIdx: index('user_invitations_token_idx').on(table.token),
    emailIdx: index('user_invitations_email_idx').on(table.email),
  })
);

// ---------------------------------------------------------------------------
// Area Admin - Impostazioni Attività, Brand e Preventivi (Organization Settings)
// ---------------------------------------------------------------------------

export const organizationSettings = sqliteTable(
  'organization_settings',
  {
    id: text('id').primaryKey(),
    brandKey: text('brand_key').notNull().unique().default('default'),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(true),

    // 1. Legal / Business Identity
    legalName: text('legal_name'),
    legalForm: text('legal_form'),
    vatId: text('vat_id'),
    fiscalCode: text('fiscal_code'),
    legalAddress: text('legal_address'),
    postalCode: text('postal_code'),
    city: text('city'),
    province: text('province'),
    country: text('country').default('Italia'),
    adminEmail: text('admin_email'),
    phone: text('phone'),
    pec: text('pec'),
    sdiCode: text('sdi_code'),

    // 2. Public Brand
    brandName: text('brand_name'),
    tagline: text('tagline'),
    description: text('description'),
    logoDocumentId: text('logo_document_id').references(() => documents.id),
    logoDarkDocumentId: text('logo_dark_document_id').references(() => documents.id),
    faviconDocumentId: text('favicon_document_id').references(() => documents.id),
    primaryColor: text('primary_color'),
    secondaryColor: text('secondary_color'),
    accentColor: text('accent_color'),

    // 3. Quote Settings
    quoteHeaderNotes: text('quote_header_notes'),
    quoteFooterText: text('quote_footer_text'),
    quoteDefaultValidityDays: integer('quote_default_validity_days').default(30),
    quoteDefaultTerms: text('quote_default_terms'),
    quotePaymentInstructions: text('quote_payment_instructions'),
    quoteContactBlockJson: text('quote_contact_block_json'),
    quoteLogoChoice: text('quote_logo_choice', { enum: ['primary', 'dark', 'none'] }).default('primary'),

    // Metadata & Audit
    updatedBy: text('updated_by').references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    brandKeyIdx: index('org_settings_brand_key_idx').on(table.brandKey),
  })
);

// ===========================================================================
// Registro Account e Deleghe Digitali (Client Digital Assets & Access Vault)
// ===========================================================================

export const clientPlatformAccounts = sqliteTable(
  'client_platform_accounts',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),

    platformType: text('platform_type', {
      enum: [
        'dns_registrar',
        'hosting_server',
        'cms_wordpress',
        'google_analytics_4',
        'google_search_console',
        'google_tag_manager',
        'google_ads_account',
        'google_business_profile',
        'meta_business_manager',
        'meta_pixel_dataset',
        'meta_facebook_page',
        'meta_instagram_business',
        'booking_engine_tour',
        'other_custom',
      ],
    }).notNull(),

    accountName: text('account_name').notNull(),
    externalId: text('external_id'), // Non-secret public identifier (e.g. CID, Measurement ID, Property URL)
    externalUrl: text('external_url'),

    accessMethod: text('access_method', {
      enum: [
        'agency_mcc_partner',
        'delegated_agency_email',
        'service_account_readonly',
        'partner_business_manager',
        'manual_shared_access',
        'other',
      ],
    })
      .notNull()
      .default('agency_mcc_partner'),

    accessLevel: text('access_level', {
      enum: ['admin', 'standard_edit', 'read_only_analytics', 'finance_only'],
    })
      .notNull()
      .default('standard_edit'),

    delegatedToIdentifier: text('delegated_to_identifier'), // e.g. "mcc@ai-agency.it"

    status: text('status', {
      enum: [
        'not_requested',
        'requested',
        'declared_by_client',
        'verified_active',
        'revoked',
        'expired',
      ],
    })
      .notNull()
      .default('not_requested'),

    originClientRequestId: text('origin_client_request_id').references(() => clientRequests.id),
    originClientRequestItemId: text('origin_client_request_item_id').references(
      () => clientRequestItems.id
    ),

    evidenceDocumentId: text('evidence_document_id').references(() => documents.id),

    verificationType: text('verification_type', {
      enum: ['manual_operator', 'api_integration'],
    })
      .notNull()
      .default('manual_operator'),
    verificationMethod: text('verification_method'),
    verificationNotes: text('verification_notes'),
    verifiedByUserId: text('verified_by_user_id').references(() => users.id),
    verifiedAt: text('verified_at'),

    revokedAt: text('revoked_at'),
    revokedByUserId: text('revoked_by_user_id').references(() => users.id),
    revocationReason: text('revocation_reason'),

    notes: text('notes'),

    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdx: index('client_plat_acc_company_idx').on(table.companyId),
    platformTypeIdx: index('client_plat_acc_type_idx').on(table.platformType),
    statusIdx: index('client_plat_acc_status_idx').on(table.status),
  })
);

export const projectPlatformAccountLinks = sqliteTable(
  'project_platform_account_links',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    accountId: text('account_id')
      .notNull()
      .references(() => clientPlatformAccounts.id),
    linkedByUserId: text('linked_by_user_id')
      .notNull()
      .references(() => users.id),
    linkedAt: text('linked_at').notNull(),
    notes: text('notes'),
  },
  (table) => ({
    projectIdx: index('proj_plat_link_project_idx').on(table.projectId),
    accountIdx: index('proj_plat_link_account_idx').on(table.accountId),
  })
);

// ---------------------------------------------------------------------------
// FASE MARKETING HUB: Segmenti Dinamici, Campagne & Destinatari
// ---------------------------------------------------------------------------

export const marketingSegments = sqliteTable(
  'marketing_segments',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    targetType: text('target_type', { enum: ['leads', 'companies'] })
      .notNull()
      .default('leads'),
    rulesJson: text('rules_json').notNull(),
    naturalLanguageSummary: text('natural_language_summary'),
    estimatedCount: integer('estimated_count').notNull().default(0),
    createdBy: text('created_by').references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    targetTypeIdx: index('mktg_segments_target_type_idx').on(table.targetType),
    createdByIdx: index('mktg_segments_created_by_idx').on(table.createdBy),
  })
);

export const marketingCampaigns = sqliteTable(
  'marketing_campaigns',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(), // e.g. CAMP-2026-0001
    name: text('name').notNull(),
    objective: text('objective', {
      enum: [
        'lead_generation',
        'nurturing',
        'upselling',
        'reengagement',
        'event_invitation',
        'other',
      ],
    })
      .notNull()
      .default('lead_generation'),
    channel: text('channel', {
      enum: ['email', 'whatsapp', 'phone_outreach', 'mixed', 'manual_task'],
    })
      .notNull()
      .default('email'),
    status: text('status', {
      enum: [
        'draft',
        'in_review',
        'approved',
        'scheduled',
        'active',
        'paused',
        'completed',
        'archived',
      ],
    })
      .notNull()
      .default('draft'),
    segmentId: text('segment_id').references(() => marketingSegments.id),
    contentSubject: text('content_subject'),
    contentBody: text('content_body'),
    dynamicVariablesJson: text('dynamic_variables_json'),
    scheduledStartAt: text('scheduled_start_at'),
    scheduledEndAt: text('scheduled_end_at'),
    ownerUserId: text('owner_user_id').references(() => users.id),
    approvedByUserId: text('approved_by_user_id').references(() => users.id),
    approvedAt: text('approved_at'),
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    codeIdx: index('mktg_campaigns_code_idx').on(table.code),
    statusIdx: index('mktg_campaigns_status_idx').on(table.status),
    segmentIdx: index('mktg_campaigns_segment_idx').on(table.segmentId),
    ownerIdx: index('mktg_campaigns_owner_idx').on(table.ownerUserId),
  })
);

export const campaignRecipients = sqliteTable(
  'campaign_recipients',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => marketingCampaigns.id),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    recipientEmail: text('recipient_email'),
    recipientPhone: text('recipient_phone'),
    contactPersonName: text('contact_person_name'),
    status: text('status', {
      enum: [
        'pending',
        'excluded_no_consent',
        'excluded_missing_contact',
        'contacted',
        'replied',
        'interested',
        'not_interested',
        'converted',
        'bounced',
      ],
    })
      .notNull()
      .default('pending'),
    exclusionReason: text('exclusion_reason'),
    customVariablesSnapshotJson: text('custom_variables_snapshot_json'),
    lastContactedAt: text('last_contacted_at'),
    outcomeNotes: text('outcome_notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    campaignIdx: index('mktg_recipients_campaign_idx').on(table.campaignId),
    leadIdx: index('mktg_recipients_lead_idx').on(table.leadId),
    companyIdx: index('mktg_recipients_company_idx').on(table.companyId),
    statusIdx: index('mktg_recipients_status_idx').on(table.status),
    uniqueCampaignLeadIdx: uniqueIndex('mktg_recipients_camp_lead_uidx').on(table.campaignId, table.leadId),
    uniqueCampaignCompIdx: uniqueIndex('mktg_recipients_camp_comp_uidx').on(table.campaignId, table.companyId),
  })
);

// ---------------------------------------------------------------------------
// Client Marketing & Ads Hub (Fase 2: Campagne Sponsorizzate Clienti)
// ---------------------------------------------------------------------------

export const clientCampaigns = sqliteTable(
  'client_campaigns',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    orderId: text('order_id').references(() => orders.id),
    platformAccountId: text('platform_account_id').references(() => clientPlatformAccounts.id),
    name: text('name').notNull(),
    channel: text('channel', {
      enum: [
        'google_search',
        'google_performance_max',
        'google_display_remarketing',
        'meta_ads_lead_generation',
        'meta_ads_conversions',
        'meta_ads_brand_awareness',
        'local_seo_google_maps',
        'email_marketing_retention',
        'other_channel',
      ],
    }).notNull(),
    objective: text('objective').notNull(),
    monthlyBudgetCents: integer('monthly_budget_cents').notNull().default(0),
    currency: text('currency').notNull().default('EUR'),
    startDate: text('start_date'),
    endDate: text('end_date'),
    status: text('status', {
      enum: [
        'draft',
        'in_planning',
        'pending_client_approval',
        'active',
        'paused',
        'completed',
        'cancelled',
      ],
    })
      .notNull()
      .default('draft'),
    targetGeography: text('target_geography'),
    targetLanguages: text('target_languages'),
    targetKeywordsJson: text('target_keywords_json'),
    assignedOperatorId: text('assigned_operator_id').references(() => users.id),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    projectIdx: index('client_camp_project_idx').on(table.projectId),
    channelIdx: index('client_camp_channel_idx').on(table.channel),
    statusIdx: index('client_camp_status_idx').on(table.status),
    orderIdx: index('client_camp_order_idx').on(table.orderId),
    platformAccountIdx: index('client_camp_platform_acc_idx').on(table.platformAccountId),
  })
);

export const campaignCreatives = sqliteTable(
  'campaign_creatives',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => clientCampaigns.id),
    variantName: text('variant_name').notNull(),
    format: text('format', {
      enum: [
        'search_responsive_ad',
        'meta_single_image',
        'meta_carousel',
        'meta_video_reel',
        'display_responsive_banner',
      ],
    })
      .notNull()
      .default('search_responsive_ad'),
    headlinesJson: text('headlines_json').notNull().default('[]'),
    descriptionsJson: text('descriptions_json').notNull().default('[]'),
    primaryBodyCopy: text('primary_body_copy'),
    callToAction: text('call_to_action').default('Richiedi Disponibilità'),
    destinationUrl: text('destination_url').notNull(),
    trackedUrl: text('tracked_url'),
    mediaDocumentId: text('media_document_id').references(() => documents.id),
    approvalStatus: text('approval_status', {
      enum: [
        'draft',
        'internal_review',
        'client_approval_requested',
        'approved',
        'changes_requested',
      ],
    })
      .notNull()
      .default('draft'),
    feedbackNotes: text('feedback_notes'),
    approvedByUserId: text('approved_by_user_id').references(() => users.id),
    approvedAt: text('approved_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    campaignIdx: index('camp_creat_campaign_idx').on(table.campaignId),
    approvalIdx: index('camp_creat_approval_idx').on(table.approvalStatus),
  })
);

export const campaignKpiReports = sqliteTable(
  'campaign_kpi_reports',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => clientCampaigns.id),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    periodMonth: text('period_month').notNull(),
    spendCents: integer('spend_cents').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    conversionsCount: integer('conversions_count').notNull().default(0),
    conversionValueCents: integer('conversion_value_cents').default(0),
    cpcAverageEuro: real('cpc_average_euro'),
    ctrPercentage: real('ctr_percentage'),
    cpaEuro: real('cpa_euro'),
    roasRatio: real('roas_ratio'),
    sourceType: text('source_type', {
      enum: ['manual_entry', 'csv_import', 'readonly_api_sync'],
    })
      .notNull()
      .default('manual_entry'),
    executiveSummary: text('executive_summary'),
    optimizationsPlanned: text('optimizations_planned'),
    recordedByUserId: text('recorded_by_user_id')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    campaignPeriodIdx: index('camp_kpi_camp_period_idx').on(table.campaignId, table.periodMonth),
    projectIdx: index('camp_kpi_project_idx').on(table.projectId),
  })
);

// ---------------------------------------------------------------------------
// SALES ACTIVITIES & CALENDAR HUB: Chiamate, Appuntamenti e Richiamate
// ---------------------------------------------------------------------------

export const crmCalls = sqliteTable(
  'crm_calls',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    projectId: text('project_id'),
    callerUserId: text('caller_user_id')
      .notNull()
      .references(() => users.id),
    direction: text('direction', {
      enum: ['outbound', 'inbound'],
    })
      .notNull()
      .default('outbound'),
    phoneNumber: text('phone_number'),
    callOutcome: text('call_outcome', {
      enum: [
        'answered_interested',
        'answered_not_interested',
        'no_answer',
        'busy',
        'voicemail',
        'wrong_number',
        'callback_requested',
        'talked',
        'pending',
      ],
    }).notNull(),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    notes: text('notes'),
    // manual = registrata a mano nel CRM; phone = arrivata in automatico dal telefono;
    // both = le due cose unite in una sola chiamata (non si abbina più a nient'altro)
    source: text('source', { enum: ['manual', 'phone', 'both'] }).notNull().default('manual'),
    calledAt: text('called_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    leadIdx: index('crm_calls_lead_idx').on(table.leadId),
    companyIdx: index('crm_calls_company_idx').on(table.companyId),
    callerIdx: index('crm_calls_caller_idx').on(table.callerUserId),
    calledAtIdx: index('crm_calls_called_at_idx').on(table.calledAt),
    outcomeIdx: index('crm_calls_outcome_idx').on(table.callOutcome),
  })
);

export const crmAppointments = sqliteTable(
  'crm_appointments',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    orderId: text('order_id').references(() => orders.id),
    projectId: text('project_id').references(() => projects.id),
    title: text('title').notNull(),
    description: text('description'),
    appointmentType: text('appointment_type', {
      enum: [
        'discovery_call',
        'demo_presentation',
        'quote_review',
        'kickoff_meeting',
        'in_person_meeting',
        'other',
      ],
    })
      .notNull()
      .default('discovery_call'),
    status: text('status', {
      enum: [
        'scheduled',
        'confirmed',
        'completed',
        'cancelled',
        'rescheduled',
        'no_show',
      ],
    })
      .notNull()
      .default('scheduled'),
    scheduledStartTime: text('scheduled_start_time').notNull(),
    scheduledEndTime: text('scheduled_end_time').notNull(),
    locationType: text('location_type', {
      enum: ['video_call', 'client_office', 'our_office', 'phone_call', 'other'],
    })
      .notNull()
      .default('video_call'),
    meetingUrl: text('meeting_url'),
    meetingAddress: text('meeting_address'),
    organizerUserId: text('organizer_user_id')
      .notNull()
      .references(() => users.id),
    attendeesJson: text('attendees_json').notNull().default('[]'),
    outcomeNotes: text('outcome_notes'),
    googleEventId: text('google_event_id'),
    googleSyncStatus: text('google_sync_status'),
    googleSyncError: text('google_sync_error'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    leadIdx: index('crm_appts_lead_idx').on(table.leadId),
    companyIdx: index('crm_appts_company_idx').on(table.companyId),
    organizerIdx: index('crm_appts_organizer_idx').on(table.organizerUserId),
    startTimeIdx: index('crm_appts_start_time_idx').on(table.scheduledStartTime),
    statusIdx: index('crm_appts_status_idx').on(table.status),
  })
);

// Google Calendar connection per CRM user (OAuth refresh token, encrypted at rest).
export const googleCalendarConnections = sqliteTable('google_calendar_connections', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  googleEmail: text('google_email').notNull(),
  calendarId: text('calendar_id').notNull().default('primary'),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  accessTokenEnc: text('access_token_enc'),
  accessTokenExpiresAt: text('access_token_expires_at'),
  scope: text('scope'),
  status: text('status', { enum: ['active', 'revoked'] }).notNull().default('active'),
  lastError: text('last_error'),
  connectedAt: text('connected_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type GoogleCalendarConnection = typeof googleCalendarConnections.$inferSelect;

// Google Contatti per utente CRM (refresh token cifrato, come per Google Calendar).
export const googleContactsConnections = sqliteTable('google_contacts_connections', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  googleEmail: text('google_email').notNull(),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  accessTokenEnc: text('access_token_enc'),
  accessTokenExpiresAt: text('access_token_expires_at'),
  scope: text('scope'),
  contactGroupResourceName: text('contact_group_resource_name'),
  status: text('status', { enum: ['active', 'revoked'] }).notNull().default('active'),
  lastError: text('last_error'),
  lastSyncAt: text('last_sync_at'),
  lastSyncSummary: text('last_sync_summary'),
  connectedAt: text('connected_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type GoogleContactsConnection = typeof googleContactsConnections.$inferSelect;

// Legame tra un prospect/cliente del CRM e il contatto nella rubrica Google di un utente.
/** Persone con accesso a una scheda prospect/partner ("lead") o cliente ("company"). */
export const entityCollaborators = sqliteTable(
  'entity_collaborators',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    entityType: text('entity_type', { enum: ['lead', 'company'] }).notNull(),
    entityId: text('entity_id').notNull(),
    addedBy: text('added_by'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    uniqueIdx: uniqueIndex('entity_collaborators_unique_idx').on(table.userId, table.entityType, table.entityId),
    entityIdx: index('entity_collaborators_entity_idx').on(table.entityType, table.entityId),
  })
);

export const googleContactLinks = sqliteTable(
  'google_contact_links',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    entityType: text('entity_type', { enum: ['lead', 'company'] }).notNull(),
    entityId: text('entity_id').notNull(),
    resourceName: text('resource_name').notNull(),
    etag: text('etag'),
    syncedHash: text('synced_hash'),
    syncedPhone: text('synced_phone'),
    syncedEmail: text('synced_email'),
    // 1 = contatto creato dal CRM (nome gestito dal CRM); 0 = contatto che era già in rubrica (nome non toccato)
    createdByCrm: integer('created_by_crm').notNull().default(1),
    syncedAt: text('synced_at').notNull(),
  },
  (table) => ({
    entityIdx: uniqueIndex('google_contact_links_entity_idx').on(table.userId, table.entityType, table.entityId),
    resourceIdx: index('google_contact_links_resource_idx').on(table.userId, table.resourceName),
  })
);

export type GoogleContactLink = typeof googleContactLinks.$inferSelect;

export const crmCallbacks = sqliteTable(
  'crm_callbacks',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    projectId: text('project_id'),
    callId: text('call_id').references(() => crmCalls.id),
    assignedUserId: text('assigned_user_id')
      .notNull()
      .references(() => users.id),
    scheduledAt: text('scheduled_at').notNull(),
    status: text('status', {
      enum: ['pending', 'completed', 'cancelled', 'overdue'],
    })
      .notNull()
      .default('pending'),
    priority: text('priority', {
      enum: ['low', 'medium', 'high', 'urgent'],
    })
      .notNull()
      .default('medium'),
    reason: text('reason').notNull(),
    completedAt: text('completed_at'),
    completedNotes: text('completed_notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    leadIdx: index('crm_callbacks_lead_idx').on(table.leadId),
    companyIdx: index('crm_callbacks_company_idx').on(table.companyId),
    assignedUserIdx: index('crm_callbacks_user_idx').on(table.assignedUserId),
    scheduledAtIdx: index('crm_callbacks_sched_idx').on(table.scheduledAt),
    statusIdx: index('crm_callbacks_status_idx').on(table.status),
  })
);

/** Persone e aziende coinvolte in un progetto, ognuna col suo ruolo (avvocato, commercialista…). */
export const projectContacts = sqliteTable(
  'project_contacts',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    role: text('role'),
    addedBy: text('added_by'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    projectIdx: index('project_contacts_project_idx').on(table.projectId),
    leadIdx: index('project_contacts_lead_idx').on(table.leadId),
    companyIdx: index('project_contacts_company_idx').on(table.companyId),
  })
);
export type ProjectContact = typeof projectContacts.$inferSelect;

/**
 * Creditori di un progetto (es. liquidazione): importo alla data di partenza e oggi,
 * stato della posizione, privilegio, procedure e note di verifica. Importi in centesimi.
 */
export const projectCreditors = sqliteTable(
  'project_creditors',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    name: text('name').notNull(),
    category: text('category'),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    amountStartCents: integer('amount_start_cents'),
    amountCurrentCents: integer('amount_current_cents'),
    amountDate: text('amount_date'),
    state: text('state').notNull().default('aperto'),
    privilege: text('privilege'),
    procedureNotes: text('procedure_notes'),
    changeReason: text('change_reason'),
    source: text('source'),
    reliability: text('reliability'),
    toVerify: text('to_verify'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdBy: text('created_by'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    projectIdx: index('project_creditors_project_idx').on(table.projectId),
  })
);
export type ProjectCreditor = typeof projectCreditors.$inferSelect;

/** Note datate di una scheda contatto (prospect o cliente): compaiono nella cronologia. */
export const contactNotes = sqliteTable(
  'contact_notes',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    body: text('body').notNull(),
    createdBy: text('created_by').notNull().references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => ({
    leadIdx: index('contact_notes_lead_idx').on(t.leadId),
    companyIdx: index('contact_notes_company_idx').on(t.companyId),
  })
);
export type ContactNote = typeof contactNotes.$inferSelect;

/** Etichette libere da dare ai contatti (es. "Gommisti", "INSS"), condivise da tutto il team. */
export const contactTags = sqliteTable('contact_tags', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('blue'),
  createdBy: text('created_by').references(() => users.id),
  createdAt: text('created_at').notNull(),
});
export type ContactTag = typeof contactTags.$inferSelect;

/** Quale etichetta ha quale scheda. Niente indice unico: l'unione dei doppioni sposta le righe senza controlli. */
export const contactTagLinks = sqliteTable(
  'contact_tag_links',
  {
    id: text('id').primaryKey(),
    tagId: text('tag_id').notNull().references(() => contactTags.id),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({
    tagIdx: index('contact_tag_links_tag_idx').on(t.tagId),
    leadIdx: index('contact_tag_links_lead_idx').on(t.leadId),
    companyIdx: index('contact_tag_links_company_idx').on(t.companyId),
  })
);

/** Viste salvate di un utente (filtri della Rubrica con un nome). */
export const savedViews = sqliteTable(
  'saved_views',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    page: text('page').notNull(),
    name: text('name').notNull(),
    stateJson: text('state_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => ({ userPageIdx: index('saved_views_user_page_idx').on(t.userId, t.page) })
);
export type SavedView = typeof savedViews.$inferSelect;

export const crmReminders = sqliteTable(
  'crm_reminders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    title: text('title').notNull(),
    description: text('description'),
    dueDateTime: text('due_date_time'),
    isCompleted: integer('is_completed', { mode: 'boolean' }).notNull().default(false),
    completedAt: text('completed_at'),
    priority: text('priority', {
      enum: ['low', 'medium', 'high', 'urgent'],
    })
      .notNull()
      .default('medium'),
    category: text('category', {
      enum: ['general', 'admin', 'call', 'finance', 'idea', 'followup'],
    })
      .notNull()
      .default('general'),
    leadId: text('lead_id').references(() => leads.id),
    companyId: text('company_id').references(() => companies.id),
    projectId: text('project_id'),
    color: text('color').default('slate'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    userIdIdx: index('crm_reminders_user_idx').on(table.userId),
    dueDateTimeIdx: index('crm_reminders_due_idx').on(table.dueDateTime),
    isCompletedIdx: index('crm_reminders_completed_idx').on(table.isCompleted),
  })
);

export const localSocialPosts = sqliteTable(
  'local_social_posts',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id').references(() => companies.id),
    projectId: text('project_id').references(() => projects.id),
    channel: text('channel', {
      enum: ['instagram', 'facebook', 'linkedin', 'google_business', 'tiktok'],
    })
      .notNull()
      .default('instagram'),
    postType: text('post_type', {
      enum: ['post', 'reel', 'story', 'carousel', 'update'],
    })
      .notNull()
      .default('post'),
    publishStatus: text('publish_status', {
      enum: ['bozza', 'in_revisione', 'approvato', 'programmato', 'pubblicato', 'archiviato'],
    })
      .notNull()
      .default('bozza'),
    scheduledAt: text('scheduled_at'),
    topic: text('topic'),
    title: text('title').notNull(),
    hook: text('hook'),
    caption: text('caption').notNull(),
    callToAction: text('call_to_action'),
    hashtagsJson: text('hashtags_json').default('[]'),
    visualPrompt: text('visual_prompt'),
    mediaUrlsJson: text('media_urls_json').default('[]'),
    createdById: text('created_by_id').references(() => users.id),
    approvedById: text('approved_by_id').references(() => users.id),
    approvedAt: text('approved_at'),
    publishedAt: text('published_at'),
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_social_posts_company_idx').on(table.companyId),
    publishStatusIdx: index('local_social_posts_status_idx').on(table.publishStatus),
    scheduledAtIdx: index('local_social_posts_scheduled_idx').on(table.scheduledAt),
    channelIdx: index('local_social_posts_channel_idx').on(table.channel),
  })
);

export const localGbpReviews = sqliteTable(
  'local_gbp_reviews',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),
    reviewerName: text('reviewer_name').notNull(),
    reviewerPhotoUrl: text('reviewer_photo_url'),
    rating: integer('rating').notNull(), // 1 - 5
    comment: text('comment'),
    reviewDate: text('review_date').notNull(),
    sentiment: text('sentiment', {
      enum: ['positivo', 'neutro', 'critico'],
    })
      .notNull()
      .default('positivo'),
    replyText: text('reply_text'),
    suggestedReplyAi: text('suggested_reply_ai'),
    replyStatus: text('reply_status', {
      enum: ['da_rispondere', 'bozza_ai', 'risposta_pubblicata'],
    })
      .notNull()
      .default('da_rispondere'),
    repliedAt: text('replied_at'),
    repliedById: text('replied_by_id').references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_gbp_reviews_company_idx').on(table.companyId),
    replyStatusIdx: index('local_gbp_reviews_status_idx').on(table.replyStatus),
    ratingIdx: index('local_gbp_reviews_rating_idx').on(table.rating),
    reviewDateIdx: index('local_gbp_reviews_date_idx').on(table.reviewDate),
  })
);

export const localGbpPosts = sqliteTable(
  'local_gbp_posts',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),
    postType: text('post_type', {
      enum: ['standard', 'offerta', 'evento'],
    })
      .notNull()
      .default('standard'),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    ctaType: text('cta_type', {
      enum: ['PRENOTA', 'CHIAMA', 'SCOPRI', 'ACQUISTA', 'NESSUNA'],
    })
      .notNull()
      .default('SCOPRI'),
    ctaUrl: text('cta_url'),
    couponCode: text('coupon_code'),
    termsConditions: text('terms_conditions'),
    startDate: text('start_date'),
    endDate: text('end_date'),
    status: text('status', {
      enum: ['bozza', 'programmato', 'pubblicato', 'scaduto'],
    })
      .notNull()
      .default('bozza'),
    publishedAt: text('published_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_gbp_posts_company_idx').on(table.companyId),
    statusIdx: index('local_gbp_posts_status_idx').on(table.status),
    startDateIdx: index('local_gbp_posts_start_date_idx').on(table.startDate),
  })
);

// ---------------------------------------------------------------------------
// FASE 3: Agente WhatsApp AI 24/7 per Attività Locali
// ---------------------------------------------------------------------------

export const localWhatsappAgents = sqliteTable(
  'local_whatsapp_agents',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),
    agentName: text('agent_name').notNull(),
    whatsappPhone: text('whatsapp_phone'),
    status: text('status', {
      enum: ['attivo', 'pausa', 'configurazione'],
    })
      .notNull()
      .default('attivo'),
    welcomeMessage: text('welcome_message').notNull(),
    businessHours: text('business_hours'),
    addressInfo: text('address_info'),
    pricingMenuInfo: text('pricing_menu_info'),
    faqJson: text('faq_json').default('[]'),
    bookingEnabled: integer('booking_enabled', { mode: 'boolean' }).notNull().default(true),
    leadCaptureEnabled: integer('lead_capture_enabled', { mode: 'boolean' }).notNull().default(true),
    escalationPhone: text('escalation_phone'),
    toneOfVoice: text('tone_of_voice', {
      enum: ['cordiale_locale', 'formale_professionale', 'rapido_diretto'],
    })
      .notNull()
      .default('cordiale_locale'),
    webhookVerifyToken: text('webhook_verify_token'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_wa_agents_company_idx').on(table.companyId),
    statusIdx: index('local_wa_agents_status_idx').on(table.status),
  })
);

export const localWhatsappConversations = sqliteTable(
  'local_whatsapp_conversations',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id').references(() => localWhatsappAgents.id),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),
    customerPhone: text('customer_phone').notNull(),
    customerName: text('customer_name').notNull(),
    intentDetected: text('intent_detected', {
      enum: [
        'info_orari_indirizzo',
        'preventivo_listino',
        'prenotazione_appuntamento',
        'assistenza_reclamo',
        'altro',
      ],
    })
      .notNull()
      .default('info_orari_indirizzo'),
    status: text('status', {
      enum: ['risolta_ai', 'in_corso', 'richiede_operatore', 'prenotazione_confermata'],
    })
      .notNull()
      .default('in_corso'),
    messagesJson: text('messages_json').notNull().default('[]'),
    linkedLeadId: text('linked_lead_id').references(() => leads.id),
    linkedAppointmentId: text('linked_appointment_id').references(() => crmAppointments.id),
    lastMessageAt: text('last_message_at').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_wa_conv_company_idx').on(table.companyId),
    agentIdIdx: index('local_wa_conv_agent_idx').on(table.agentId),
    statusIdx: index('local_wa_conv_status_idx').on(table.status),
    lastMessageIdx: index('local_wa_conv_last_msg_idx').on(table.lastMessageAt),
  })
);

// ---------------------------------------------------------------------------
// FASE 4: Sito Vetrina & Blog SEO Locale Automatizzato
// ---------------------------------------------------------------------------

export const localSeoWebsites = sqliteTable(
  'local_seo_websites',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),
    domainUrl: text('domain_url'),
    heroTitle: text('hero_title').notNull(),
    heroSubtitle: text('hero_subtitle').notNull(),
    primaryCtaText: text('primary_cta_text').notNull().default('Prenota Ora su WhatsApp'),
    targetCity: text('target_city').notNull().default('Milano'),
    targetKeywordsJson: text('target_keywords_json').default('[]'),
    servicesShowcaseJson: text('services_showcase_json').default('[]'),
    schemaMarkupJson: text('schema_markup_json'),
    seoHealthScore: integer('seo_health_score').notNull().default(92),
    status: text('status', {
      enum: ['bozza', 'online', 'in_aggiornamento'],
    })
      .notNull()
      .default('online'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_seo_web_company_idx').on(table.companyId),
    statusIdx: index('local_seo_web_status_idx').on(table.status),
  })
);

export const localSeoArticles = sqliteTable(
  'local_seo_articles',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => companies.id),
    websiteId: text('website_id').references(() => localSeoWebsites.id),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    targetKeyword: text('target_keyword').notNull(),
    targetCity: text('target_city').notNull(),
    metaTitle: text('meta_title').notNull(),
    metaDescription: text('meta_description').notNull(),
    excerpt: text('excerpt').notNull(),
    contentHtml: text('content_html').notNull(),
    readingTimeMinutes: integer('reading_time_minutes').notNull().default(4),
    seoScore: integer('seo_score').notNull().default(95),
    publishStatus: text('publish_status', {
      enum: ['bozza', 'approvato', 'pubblicato', 'indicizzato'],
    })
      .notNull()
      .default('pubblicato'),
    publishedAt: text('published_at'),
    createdById: text('created_by_id').references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    companyIdIdx: index('local_seo_art_company_idx').on(table.companyId),
    websiteIdIdx: index('local_seo_art_website_idx').on(table.websiteId),
    statusIdx: index('local_seo_art_status_idx').on(table.publishStatus),
    slugIdx: index('local_seo_art_slug_idx').on(table.slug),
  })
);

// ---------------------------------------------------------------------------
// Type Exports
// ---------------------------------------------------------------------------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type OrganizationSettings = typeof organizationSettings.$inferSelect;
export type NewOrganizationSettings = typeof organizationSettings.$inferInsert;

export type ProjectMember = typeof projectMembers.$inferSelect;
export type NewProjectMember = typeof projectMembers.$inferInsert;

export type UserInvitation = typeof userInvitations.$inferSelect;
export type NewUserInvitation = typeof userInvitations.$inferInsert;

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;

export type Company = typeof companies.$inferSelect;
export type NewCompany = typeof companies.$inferInsert;

export type DemoRequest = typeof demoRequests.$inferSelect;
export type NewDemoRequest = typeof demoRequests.$inferInsert;

export type EnrichmentDataRecord = typeof enrichmentData.$inferSelect;
export type NewEnrichmentDataRecord = typeof enrichmentData.$inferInsert;

export type ChatMessageRecord = typeof chatMessages.$inferSelect;
export type NewChatMessageRecord = typeof chatMessages.$inferInsert;

export type EnrichmentRun = typeof enrichmentRuns.$inferSelect;
export type NewEnrichmentRun = typeof enrichmentRuns.$inferInsert;

export type WebsiteAnalysisRecord = typeof websiteAnalysis.$inferSelect;
export type NewWebsiteAnalysisRecord = typeof websiteAnalysis.$inferInsert;

export type PublicContactRecord = typeof publicContacts.$inferSelect;
export type NewPublicContactRecord = typeof publicContacts.$inferInsert;

export type FinancialIndicatorRecord = typeof financialIndicators.$inferSelect;
export type NewFinancialIndicatorRecord = typeof financialIndicators.$inferInsert;

export type ReviewSignalRecord = typeof reviewsSignals.$inferSelect;
export type NewReviewSignalRecord = typeof reviewsSignals.$inferInsert;

export type GrowthSignalRecord = typeof growthSignals.$inferSelect;
export type NewGrowthSignalRecord = typeof growthSignals.$inferInsert;

export type EnrichmentSourceRecord = typeof enrichmentSources.$inferSelect;
export type NewEnrichmentSourceRecord = typeof enrichmentSources.$inferInsert;

export type DecisionMaker = typeof decisionMakers.$inferSelect;
export type NewDecisionMaker = typeof decisionMakers.$inferInsert;

export type Quote = typeof quotes.$inferSelect;
export type NewQuote = typeof quotes.$inferInsert;

export type QuoteVersion = typeof quoteVersions.$inferSelect;
export type NewQuoteVersion = typeof quoteVersions.$inferInsert;

export type QuoteItem = typeof quoteItems.$inferSelect;
export type NewQuoteItem = typeof quoteItems.$inferInsert;

export type Approval = typeof approvals.$inferSelect;
export type NewApproval = typeof approvals.$inferInsert;

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;

export type ProjectMilestone = typeof projectMilestones.$inferSelect;
export type NewProjectMilestone = typeof projectMilestones.$inferInsert;

export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;

export type TaskAssignment = typeof taskAssignments.$inferSelect;
export type NewTaskAssignment = typeof taskAssignments.$inferInsert;

export type TaskDependency = typeof taskDependencies.$inferSelect;
export type NewTaskDependency = typeof taskDependencies.$inferInsert;

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;

export type ActivityLogRecord = typeof activityLog.$inferSelect;
export type NewActivityLogRecord = typeof activityLog.$inferInsert;

export type ProcessTemplate = typeof processTemplates.$inferSelect;
export type NewProcessTemplate = typeof processTemplates.$inferInsert;

export type ProcessTemplateVersion = typeof processTemplateVersions.$inferSelect;
export type NewProcessTemplateVersion = typeof processTemplateVersions.$inferInsert;

export type ProjectAppliedTemplate = typeof projectAppliedTemplates.$inferSelect;
export type NewProjectAppliedTemplate = typeof projectAppliedTemplates.$inferInsert;

export type ClientRequest = typeof clientRequests.$inferSelect;
export type NewClientRequest = typeof clientRequests.$inferInsert;

export type ClientRequestItem = typeof clientRequestItems.$inferSelect;
export type NewClientRequestItem = typeof clientRequestItems.$inferInsert;

export type ClientRequestTaskLink = typeof clientRequestTaskLinks.$inferSelect;
export type NewClientRequestTaskLink = typeof clientRequestTaskLinks.$inferInsert;

export type RequestComment = typeof requestComments.$inferSelect;
export type NewRequestComment = typeof requestComments.$inferInsert;

export type ClientPlatformAccount = typeof clientPlatformAccounts.$inferSelect;
export type NewClientPlatformAccount = typeof clientPlatformAccounts.$inferInsert;

export type ProjectPlatformAccountLink = typeof projectPlatformAccountLinks.$inferSelect;
export type NewProjectPlatformAccountLink = typeof projectPlatformAccountLinks.$inferInsert;

export type MarketingSegment = typeof marketingSegments.$inferSelect;
export type NewMarketingSegment = typeof marketingSegments.$inferInsert;

export type MarketingCampaign = typeof marketingCampaigns.$inferSelect;
export type NewMarketingCampaign = typeof marketingCampaigns.$inferInsert;

export type CampaignRecipient = typeof campaignRecipients.$inferSelect;
export type NewCampaignRecipient = typeof campaignRecipients.$inferInsert;

export type ClientCampaign = typeof clientCampaigns.$inferSelect;
export type NewClientCampaign = typeof clientCampaigns.$inferInsert;

export type CampaignCreative = typeof campaignCreatives.$inferSelect;
export type NewCampaignCreative = typeof campaignCreatives.$inferInsert;

export type CampaignKpiReport = typeof campaignKpiReports.$inferSelect;
export type NewCampaignKpiReport = typeof campaignKpiReports.$inferInsert;

export type CrmCall = typeof crmCalls.$inferSelect;
export type NewCrmCall = typeof crmCalls.$inferInsert;

export type CrmAppointment = typeof crmAppointments.$inferSelect;
export type NewCrmAppointment = typeof crmAppointments.$inferInsert;

export type CrmCallback = typeof crmCallbacks.$inferSelect;
export type NewCrmCallback = typeof crmCallbacks.$inferInsert;

export type CrmReminder = typeof crmReminders.$inferSelect;
export type NewCrmReminder = typeof crmReminders.$inferInsert;

export type LocalSocialPost = typeof localSocialPosts.$inferSelect;
export type NewLocalSocialPost = typeof localSocialPosts.$inferInsert;

export type LocalGbpReview = typeof localGbpReviews.$inferSelect;
export type NewLocalGbpReview = typeof localGbpReviews.$inferInsert;

export type LocalGbpPost = typeof localGbpPosts.$inferSelect;
export type NewLocalGbpPost = typeof localGbpPosts.$inferInsert;

export type LocalWhatsappAgent = typeof localWhatsappAgents.$inferSelect;
export type NewLocalWhatsappAgent = typeof localWhatsappAgents.$inferInsert;

export type LocalWhatsappConversation = typeof localWhatsappConversations.$inferSelect;
export type NewLocalWhatsappConversation = typeof localWhatsappConversations.$inferInsert;

export type LocalSeoWebsite = typeof localSeoWebsites.$inferSelect;
export type NewLocalSeoWebsite = typeof localSeoWebsites.$inferInsert;

export type LocalSeoArticle = typeof localSeoArticles.$inferSelect;
export type NewLocalSeoArticle = typeof localSeoArticles.$inferInsert;


/** Inizio di una chiamata segnalato dal telefono, in attesa della fine (per calcolare la durata). */
export const phoneCallEvents = sqliteTable(
  'phone_call_events',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id),
    numberDigits: text('number_digits'),
    direction: text('direction', { enum: ['outbound', 'inbound'] }).notNull(),
    startedAt: text('started_at').notNull(),
  },
  (table) => ({
    userIdx: index('phone_call_events_user_idx').on(table.userId),
  })
);
