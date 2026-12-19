'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { GoogleLinkBox } from '@/components/crm/GoogleLinkBox';
import { MeetingOutcomeDialog } from '@/components/crm/MeetingOutcomeDialog';
import { ContactPicker, type PickedContact } from '@/components/crm/ContactPicker';
import {
  Calendar as CalendarIcon,
  Clock,
  Phone,
  PhoneCall,
  Video,
  MapPin,
  CheckCircle,
  AlertCircle,
  Plus,
  ChevronLeft,
  ChevronRight,
  Filter,
  Download,
  Users,
  ExternalLink,
  X,
  FileText,
  AlertTriangle,
  RotateCcw,
  Radio,
  Copy,
  RefreshCw,
  Check,
  Link2,
  Repeat,
} from 'lucide-react';

const STATUS_IT = { scheduled: 'Programmato', confirmed: 'Confermato', completed: 'Svolto', cancelled: 'Annullato', no_show: 'Non presentato', rescheduled: 'Spostato', pending: 'In attesa', overdue: 'In ritardo' };

interface CalendarEvent {
  id: string;
  outcomeNotes?: string | null;
  eventType: 'appointment' | 'callback' | 'call' | 'google';
  title: string;
  startTime: string;
  endTime: string;
  status: string;
  priority?: string;
  locationType?: string;
  meetingUrl?: string | null;
  targetName?: string;
  leadId?: string | null;
  companyId?: string | null;
  userName?: string;
  googleSyncStatus?: string | null;
  googleSyncError?: string | null;
  htmlLink?: string | null;
  allDay?: boolean;
  location?: string | null;
  recurring?: boolean;
}

type TypeFilter = 'all' | 'appointment' | 'callback' | 'google';
type ViewMode = 'month' | 'week' | 'day' | 'agenda';

/** Calendar day of a date in the browser's time zone (YYYY-MM-DD). */
function localDayKey(value: Date | string): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** All-day events first, then by start time. */
function compareEvents(a: CalendarEvent, b: CalendarEvent): number {
  if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1;
  return new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
}

function formatEventTime(evt: CalendarEvent): string {
  return evt.allDay
    ? 'tutto il giorno'
    : new Date(evt.startTime).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

/**
 * One line in a month cell. CRM appointments and callbacks are solid chips;
 * Google events are plain text, so personal and repeating items stay in the background.
 */
function MonthEventChip({ evt, onClick }: { evt: CalendarEvent; onClick: () => void }) {
  const timeStr = evt.allDay ? '' : formatEventTime(evt);
  return (
    <button
      onClick={onClick}
      title={`${evt.title}${timeStr ? ` · ${timeStr}` : ''}${evt.eventType === 'google' ? ' (Google Calendar)' : ''}`}
      className={`w-full text-left px-1.5 py-0.5 rounded text-xs leading-4 flex items-center gap-1 transition-colors ${weekEventClasses(evt)}`}
    >
      {timeStr && <span className="tabular-nums opacity-90 flex-shrink-0">{timeStr}</span>}
      <span className="truncate font-semibold">{evt.title}</span>
      {evt.recurring && <Repeat className="h-3 w-3 flex-shrink-0 opacity-80" aria-label="ricorrente" />}
    </button>
  );
}

const WEEK_MIN_HOUR_HEIGHT = 44; // px per hour in the week grid
const WEEK_MAX_HOUR_HEIGHT = 80;
const CALENDAR_BOTTOM_GAP = 26; // main padding + border

/**
 * Height from the element's top to the bottom of the window, so the grid
 * fits the screen instead of making the whole page scroll.
 */
function useFillHeight<T extends HTMLElement>(min: number): [(el: T | null) => void, number, T | null] {
  // Callback ref: the grid can mount later (switching view), and the height is measured then.
  const [element, setElement] = useState<T | null>(null);
  const [height, setHeight] = useState(min);
  useEffect(() => {
    if (!element) return;
    const update = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(min, Math.floor(window.innerHeight - top - CALENDAR_BOTTOM_GAP)));
    };
    update();
    window.addEventListener('resize', update);
    // Notices above the grid can appear or disappear and move it.
    const observer = new ResizeObserver(update);
    if (element.parentElement?.parentElement) observer.observe(element.parentElement.parentElement);
    return () => {
      window.removeEventListener('resize', update);
      observer.disconnect();
    };
  }, [element, min]);
  return [setElement, height, element];
}
const WEEK_DEFAULT_START_HOUR = 7;
const WEEK_DEFAULT_END_HOUR = 21;
const WEEK_MIN_EVENT_MINUTES = 30;
const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

/** Monday 00:00 of the week containing `date` (browser time zone). */
function startOfWeek(date: Date): Date {
  const monday = new Date(date);
  const day = monday.getDay();
  monday.setDate(monday.getDate() + ((day === 0 ? -6 : 1) - day));
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

interface PositionedEvent {
  evt: CalendarEvent;
  startMin: number;
  endMin: number;
  column: number;
  columns: number;
}

/**
 * Places the timed events of one day side by side when they overlap:
 * each group of overlapping events shares the column width.
 */
function layoutDayEvents(dayEvents: CalendarEvent[]): PositionedEvent[] {
  const items = dayEvents
    .map((evt) => {
      const start = new Date(evt.startTime);
      const end = new Date(evt.endTime || evt.startTime);
      const startMin = minutesOfDay(start);
      // Events that end on a later day are cut at midnight.
      let endMin = localDayKey(end) === localDayKey(start) ? minutesOfDay(end) : 24 * 60;
      endMin = Math.max(endMin, startMin + WEEK_MIN_EVENT_MINUTES);
      return { evt, startMin, endMin: Math.min(endMin, 24 * 60), column: 0, columns: 1 };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  const result: PositionedEvent[] = [];
  let group: PositionedEvent[] = [];
  let columnEnds: number[] = [];
  let groupEnd = -1;
  const flush = () => {
    for (const item of group) item.columns = columnEnds.length;
    result.push(...group);
    group = [];
    columnEnds = [];
  };
  for (const item of items) {
    if (item.startMin >= groupEnd) flush();
    let column = columnEnds.findIndex((end) => end <= item.startMin);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(item.endMin);
    } else {
      columnEnds[column] = item.endMin;
    }
    item.column = column;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.endMin);
  }
  flush();
  return result;
}

/** Solid fill with high-contrast text, so titles read like in Google Calendar. */
function weekEventClasses(evt: CalendarEvent): string {
  if (evt.eventType === 'google') return 'bg-sky-600 hover:bg-sky-500 text-white';
  if (evt.eventType === 'appointment') return 'bg-indigo-600 hover:bg-indigo-500 text-white';
  if (evt.status === 'overdue') return 'bg-rose-600 hover:bg-rose-500 text-white';
  return 'bg-amber-400 hover:bg-amber-300 text-amber-950';
}

function formatTimeOfDay(value: string): string {
  return new Date(value).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}

/** Hour grid like Google Calendar: seven columns (week) or a single wide one (day). */
function WeekView({
  weekStart,
  dayCount = 7,
  eventsByDay,
  onSelectEvent,
  onSelectSlot,
  onSelectDay,
}: {
  weekStart: Date;
  dayCount?: 1 | 7;
  eventsByDay: Map<string, CalendarEvent[]>;
  onSelectEvent: (evt: CalendarEvent) => void;
  onSelectSlot: (dayKey: string, time: string) => void;
  onSelectDay?: (date: Date) => void;
}) {
  const isDay = dayCount === 1;
  const gridCols = isDay ? 'grid-cols-[3.5rem_minmax(0,1fr)]' : 'grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]';
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const days = useMemo(
    () =>
      Array.from({ length: dayCount }, (_, i) => {
        const date = new Date(weekStart);
        date.setDate(weekStart.getDate() + i);
        const key = localDayKey(date);
        const all = eventsByDay.get(key) || [];
        return {
          date,
          key,
          allDay: all.filter((e) => e.allDay),
          timed: layoutDayEvents(all.filter((e) => !e.allDay)),
        };
      }),
    [weekStart, eventsByDay, dayCount]
  );

  // Office hours by default, widened when an event falls outside them.
  const { startHour, endHour } = useMemo(() => {
    let first = WEEK_DEFAULT_START_HOUR;
    let last = WEEK_DEFAULT_END_HOUR;
    for (const day of days) {
      for (const item of day.timed) {
        first = Math.min(first, Math.floor(item.startMin / 60));
        last = Math.max(last, Math.ceil(item.endMin / 60));
      }
    }
    return { startHour: first, endHour: Math.min(last, 24) };
  }, [days]);

  const [scrollRef, availableHeight, scrollEl] = useFillHeight<HTMLDivElement>(360);
  // Office hours fill the visible area; longer days scroll.
  const hourHeight = Math.min(
    WEEK_MAX_HOUR_HEIGHT,
    Math.max(WEEK_MIN_HOUR_HEIGHT, Math.floor(availableHeight / (WEEK_DEFAULT_END_HOUR - WEEK_DEFAULT_START_HOUR)))
  );

  // Days that start earlier than office hours open scrolled to 7:00.
  useEffect(() => {
    if (scrollEl) scrollEl.scrollTop = Math.max(0, WEEK_DEFAULT_START_HOUR - startHour) * hourHeight;
  }, [weekStart, startHour, hourHeight, scrollEl]);

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const gridHeight = hours.length * hourHeight;
  const todayKey = localDayKey(now);
  const hasAllDay = days.some((d) => d.allDay.length > 0);
  const toPx = (minutes: number) => ((minutes - startHour * 60) / 60) * hourHeight;

  const handleColumnClick = (dayKey: string, e: React.MouseEvent<HTMLDivElement>) => {
    const offsetY = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const minutes = startHour * 60 + Math.floor(((offsetY / hourHeight) * 60) / 30) * 30;
    const clamped = Math.min(Math.max(minutes, 0), 23 * 60 + 30);
    const time = `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
    onSelectSlot(dayKey, time);
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
      {/* Day headers (vista Giorno sul telefono: il giorno è già scritto sopra) */}
      <div className={`${isDay ? 'hidden md:grid' : 'grid'} ${gridCols} bg-slate-950/60 border-b border-slate-800`}>
        <div />
        {days.map((day, i) => {
          const isToday = day.key === todayKey;
          const HeaderTag = onSelectDay && !isDay ? 'button' : 'div';
          return (
            <HeaderTag
              key={day.key}
              {...(HeaderTag === 'button'
                ? {
                    type: 'button' as const,
                    onClick: () => onSelectDay?.(day.date),
                    title: 'Apri questo giorno',
                    'aria-label': `Apri ${day.date.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}`,
                  }
                : {})}
              className={`py-1.5 flex flex-col border-l border-slate-800 ${
                HeaderTag === 'button' ? 'hover:bg-slate-800/40 transition-colors' : ''
              } ${isDay ? 'items-start pl-3' : 'items-center'}`}
            >
              <span className={`text-[11px] font-semibold uppercase tracking-wider ${isToday ? 'text-blue-400' : 'text-slate-400'}`}>
                {isDay ? day.date.toLocaleDateString('it-IT', { weekday: 'long' }) : WEEKDAY_LABELS[i]}
              </span>
              <span
                className={`mt-0.5 w-9 h-9 rounded-full flex items-center justify-center text-xl font-medium ${
                  isToday ? 'bg-blue-600 text-white' : 'text-slate-100'
                }`}
              >
                {day.date.getDate()}
              </span>
            </HeaderTag>
          );
        })}
      </div>

      {/* All-day events */}
      {hasAllDay && (
        <div className={`grid ${gridCols} border-b border-slate-800 bg-slate-950/30`}>
          <div className="text-[10px] text-slate-500 text-right pr-2 pt-1.5">giorno</div>
          {days.map((day) => (
            <div key={day.key} className="p-1 space-y-0.5 border-l border-slate-800/60 min-w-0">
              {day.allDay.map((evt) => (
                <MonthEventChip key={evt.id} evt={evt} onClick={() => onSelectEvent(evt)} />
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Hour grid */}
      <div ref={scrollRef} className="overflow-y-auto" style={{ maxHeight: availableHeight }}>
        <div className={`grid ${gridCols}`} style={{ height: gridHeight }}>
          <div className="relative">
            {hours.map((h, i) => (
              <div
                key={h}
                className="absolute right-2 -translate-y-1/2 text-[11px] text-slate-400 tabular-nums"
                style={{ top: i * hourHeight }}
              >
                {i === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
              </div>
            ))}
          </div>

          {days.map((day) => {
            const isToday = day.key === todayKey;
            const nowMin = minutesOfDay(now);
            return (
              <div
                key={day.key}
                onClick={(e) => handleColumnClick(day.key, e)}
                title="Clicca per creare un appuntamento"
                className={`relative border-l border-slate-800 cursor-pointer hover:bg-slate-800/20 ${isToday ? 'bg-blue-950/20' : ''}`}
              >
                {hours.map((h, i) => (
                  <div
                    key={h}
                    className="absolute inset-x-0 border-t border-slate-700/50"
                    style={{ top: i * hourHeight }}
                  />
                ))}

                {day.timed.map((item) => {
                  const top = toPx(item.startMin);
                  const height = Math.max(toPx(item.endMin) - top - 2, 18);
                  const width = 100 / item.columns;
                  const compact = height < 38;
                  // Title wraps over the lines the block has room for, then the time range.
                  const titleLines = Math.max(1, Math.floor((height - 24) / 16));
                  const timeRange = `${formatTimeOfDay(item.evt.startTime)} – ${formatTimeOfDay(item.evt.endTime || item.evt.startTime)}`;
                  return (
                    <button
                      key={item.evt.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEvent(item.evt);
                      }}
                      title={`${item.evt.title}\n${timeRange}${item.evt.targetName ? `\n${item.evt.targetName}` : ''}`}
                      className={`absolute flex flex-col justify-start rounded-md px-2 text-left overflow-hidden shadow-sm ring-1 ring-slate-950/60 transition-colors ${
                        compact ? 'py-0.5' : 'py-1'
                      } ${weekEventClasses(item.evt)}`}
                      style={{
                        top: top + 1,
                        height,
                        left: `calc(${item.column * width}% + 2px)`,
                        width: `calc(${width}% - 4px)`,
                      }}
                    >
                      {compact ? (
                        <div className="text-xs leading-tight truncate">
                          <span className="font-semibold">{item.evt.title}</span>
                          <span className="opacity-90">, {formatTimeOfDay(item.evt.startTime)}</span>
                        </div>
                      ) : (
                        <>
                          <div
                            className="shrink-0 text-xs font-semibold leading-4 break-words"
                            style={{ display: '-webkit-box', WebkitLineClamp: titleLines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                          >
                            {item.evt.title}
                          </div>
                          <div className="shrink-0 text-[11px] leading-4 opacity-90 tabular-nums truncate">{timeRange}</div>
                          {item.evt.targetName && (isDay ? height >= 54 : height >= 72) && (
                            <div className="shrink-0 text-[11px] leading-4 opacity-85 truncate">{item.evt.targetName}</div>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}

                {isToday && nowMin >= startHour * 60 && nowMin <= endHour * 60 && (
                  <div className="absolute inset-x-0 z-10 pointer-events-none" style={{ top: toPx(nowMin) }}>
                    <div className="relative border-t-2 border-rose-500">
                      <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full bg-rose-500" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  needsReconnect: boolean;
  googleEmail: string | null;
}

const GOOGLE_RESULT_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: 'Google Calendar collegato: gli appuntamenti del CRM andranno sul tuo calendario.' },
  cancelled: { ok: false, text: 'Collegamento a Google annullato.' },
  scope: { ok: false, text: "Serve il permesso di gestire gli eventi del calendario: riprova e lascia selezionata l'opzione Calendar." },
  session: { ok: false, text: 'Sessione cambiata durante il collegamento: accedi di nuovo e riprova.' },
  state: { ok: false, text: 'Collegamento scaduto o non valido: riprova.' },
  failed: { ok: false, text: 'Google non ha completato il collegamento: riprova tra qualche minuto.' },
  not_configured: { ok: false, text: "L'accesso Google non è configurato sul server." },
};

/** Splits "a@x.it, Mario <b@y.it>; c@z.it" into attendee objects. */
function parseAttendeeEmails(raw: string): Array<{ name: string; email: string }> {
  const seen = new Set<string>();
  const result: Array<{ name: string; email: string }> = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const match = part.match(/[^\s<>"',;]+@[^\s<>"',;]+\.[^\s<>"',;]+/);
    if (!match) continue;
    const email = match[0].toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    const name = part.replace(match[0], '').replace(/[<>"]/g, '').trim();
    result.push({ name: name || email, email });
  }
  return result;
}

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  // Sul telefono sette colonne sono strette: si parte dal giorno
  useEffect(() => {
    if (window.matchMedia('(max-width: 639px)').matches) setViewMode('day');
  }, []);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);

  // Modals state
  const [isNewApptModalOpen, setIsNewApptModalOpen] = useState(false);
  const [isNewCallbackModalOpen, setIsNewCallbackModalOpen] = useState(false);
  const [isLogCallModalOpen, setIsLogCallModalOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncData, setSyncData] = useState<{
    httpFeedUrl: string;
    webcalFeedUrl: string;
    token: string;
  } | null>(null);
  const [loadingSync, setLoadingSync] = useState(false);
  const [copiedFeed, setCopiedFeed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleCalendarStatus | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<any | null>(null);
  const [googleNotice, setGoogleNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [googleLoadError, setGoogleLoadError] = useState<string | null>(null);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);

  // Form states for modals
  const [newApptForm, setNewApptForm] = useState({
    title: '',
    description: '',
    appointmentType: 'discovery_call',
    locationType: 'video_call',
    meetingUrl: '',
    meetingAddress: '',
    startDate: localIsoDay(),
    startTime: '10:00',
    durationMinutes: 45,
    leadId: '',
    companyId: '',
    attendeesRaw: '',
    createMeet: true,
    notifyAttendees: true,
  });

  const [newCallbackForm, setNewCallbackForm] = useState({
    reason: '',
    priority: 'medium',
    date: localIsoDay(),
    time: '11:00',
    leadId: '',
    companyId: '',
  });

  const [logCallForm, setLogCallForm] = useState({
    direction: 'outbound',
    callOutcome: 'answered_interested',
    phoneNumber: '',
    durationSeconds: 120,
    notes: '',
    scheduleFollowup: false,
    followupDate: localIsoDay(1),
    followupTime: '10:00',
    followupReason: '',
    leadId: '',
    companyId: '',
  });

  // Calculate current range based on currentDate and viewMode
  const { startIso, endIso } = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    if (viewMode === 'month') {
      // First day of month (or padding from previous month) to last day
      const start = new Date(year, month - 1, 20);
      const end = new Date(year, month + 2, 10);
      return { startIso: start.toISOString(), endIso: end.toISOString() };
    } else if (viewMode === 'week') {
      const monday = startOfWeek(currentDate);

      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);

      return { startIso: monday.toISOString(), endIso: sunday.toISOString() };
    } else if (viewMode === 'day') {
      const start = new Date(currentDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(currentDate);
      end.setHours(23, 59, 59, 999);
      return { startIso: start.toISOString(), endIso: end.toISOString() };
    } else {
      // Agenda: 30 days window
      const start = new Date(currentDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(currentDate);
      end.setDate(currentDate.getDate() + 30);
      return { startIso: start.toISOString(), endIso: end.toISOString() };
    }
  }, [currentDate, viewMode]);

  const loadSeq = React.useRef(0);
  const loadEvents = async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/activities/calendar?startDate=${encodeURIComponent(startIso)}&endDate=${encodeURIComponent(endIso)}`
      );
      const data = await res.json();
      // Una risposta vecchia (es. il mese caricato prima di passare al giorno) non deve sovrascrivere quella giusta
      if (seq !== loadSeq.current) return;
      if (data.success && Array.isArray(data.events)) {
        setEvents(data.events);
        setGoogleLoadError(data.google?.error || null);
      }
    } catch (err) {
      console.error('Errore caricamento calendario:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEvents();
  }, [startIso, endIso]);

  const loadGoogleStatus = async () => {
    try {
      const res = await fetch('/api/integrations/google-calendar');
      const data = await res.json();
      if (data.success) setGoogleStatus(data);
    } catch (err) {
      console.error('Stato Google Calendar non disponibile:', err);
    }
  };

  useEffect(() => {
    loadGoogleStatus();
    // Result of the Google linking flow (?google=connected|cancelled|...)
    const params = new URLSearchParams(window.location.search);
    const nuovo = params.get('nuovo');
    const openNuovo = (v: string | null) => {
      if (v === 'appuntamento') setIsNewApptModalOpen(true);
      if (v === 'chiamata') setIsLogCallModalOpen(true);
      if (v === 'richiamata') setIsNewCallbackModalOpen(true);
    };
    openNuovo(nuovo);
    const onNuovo = (e: Event) => openNuovo((e as CustomEvent).detail);
    window.addEventListener('crm:nuovo', onNuovo);
    if (nuovo) {
      params.delete('nuovo');
      const q = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}`);
    }
    const result = params.get('google');
    if (result) {
      setGoogleNotice(GOOGLE_RESULT_MESSAGES[result] || { ok: false, text: 'Collegamento a Google non riuscito.' });
      params.delete('google');
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
    return () => window.removeEventListener('crm:nuovo', onNuovo);
  }, []);

  const handleDisconnectGoogle = async () => {
    if (!confirm('Scollegare Google Calendar? Gli appuntamenti già creati su Google restano lì, ma le modifiche future non verranno più inviate.')) {
      return;
    }
    setDisconnectingGoogle(true);
    try {
      const res = await fetch('/api/integrations/google-calendar', { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setGoogleStatus(data);
        setGoogleNotice({ ok: true, text: 'Google Calendar scollegato.' });
        await loadEvents();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setDisconnectingGoogle(false);
    }
  };

  // Filter events
  // Month view loads the whole 6-week grid: counters only consider the month on screen.
  const periodEvents = useMemo(() => {
    if (viewMode === 'month') {
      const monthPrefix = localDayKey(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)).slice(0, 7);
      return events.filter((e) => localDayKey(e.startTime).startsWith(monthPrefix));
    }
    const from = new Date(startIso).getTime();
    const to = new Date(endIso).getTime();
    return events.filter((e) => {
      const t = new Date(e.startTime).getTime();
      return t >= from && t <= to;
    });
  }, [events, viewMode, currentDate, startIso, endIso]);

  const typeCounts = useMemo(() => {
    const counts = { all: periodEvents.length, appointment: 0, callback: 0, google: 0 };
    for (const e of periodEvents) {
      if (e.eventType === 'appointment' || e.eventType === 'callback' || e.eventType === 'google') counts[e.eventType]++;
    }
    return counts;
  }, [periodEvents]);

  const filteredEvents = useMemo(() => {
    const list = typeFilter === 'all' ? events : events.filter((e) => e.eventType === typeFilter);
    return [...list].sort(compareEvents);
  }, [events, typeFilter]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of filteredEvents) {
      const key = localDayKey(e.startTime);
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    }
    return map;
  }, [filteredEvents]);

  // Statistics KPIs
  const stats = useMemo(() => {
    const appts = periodEvents.filter((e) => e.eventType === 'appointment');
    const callbacks = periodEvents.filter((e) => e.eventType === 'callback');
    const overdueCallbacks = callbacks.filter((c) => c.status === 'overdue');
    const pendingCallbacks = callbacks.filter((c) => c.status === 'pending');

    return {
      totalAppts: appts.length,
      pendingCallbacks: pendingCallbacks.length,
      overdueCallbacks: overdueCallbacks.length,
    };
  }, [periodEvents]);

  // Navigation handlers
  const handlePrev = () => {
    if (viewMode === 'month') {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
    } else if (viewMode === 'week') {
      const d = new Date(currentDate);
      d.setDate(d.getDate() - 7);
      setCurrentDate(d);
    } else {
      const d = new Date(currentDate);
      d.setDate(d.getDate() - 1);
      setCurrentDate(d);
    }
  };

  const handleNext = () => {
    if (viewMode === 'month') {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
    } else if (viewMode === 'week') {
      const d = new Date(currentDate);
      d.setDate(d.getDate() + 7);
      setCurrentDate(d);
    } else {
      const d = new Date(currentDate);
      d.setDate(d.getDate() + 1);
      setCurrentDate(d);
    }
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Sul telefono: il calendario segue il dito; oltre una certa distanza scivola via e arriva il periodo dopo
  const swipeRef = React.useRef<{ x: number; y: number; t: number; dir: 'h' | 'v' | null } | null>(null);
  const swipeBox = React.useRef<HTMLDivElement>(null);
  const [dragX, setDragX] = useState(0);
  const [dragAnim, setDragAnim] = useState(false);
  const onSwipeStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || dragAnim) {
      swipeRef.current = null;
      return;
    }
    swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dir: null };
  };
  const onSwipeMove = (e: React.TouchEvent) => {
    const s = swipeRef.current;
    if (!s) return;
    const dx = e.touches[0].clientX - s.x;
    const dy = e.touches[0].clientY - s.y;
    if (!s.dir) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      s.dir = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
    }
    if (s.dir === 'h') setDragX(dx);
  };
  const onSwipeEnd = (e: React.TouchEvent) => {
    const s = swipeRef.current;
    swipeRef.current = null;
    if (!s || s.dir !== 'h') return;
    const dx = e.changedTouches[0].clientX - s.x;
    const width = swipeBox.current?.offsetWidth || window.innerWidth;
    const fast = Math.abs(dx) > 40 && Date.now() - s.t < 250;
    setDragAnim(true);
    if (Math.abs(dx) < width * 0.25 && !fast) {
      // Non abbastanza: torna al suo posto
      setDragX(0);
      window.setTimeout(() => setDragAnim(false), 200);
      return;
    }
    const goNext = dx < 0;
    setDragX(goNext ? -width : width);
    window.setTimeout(() => {
      if (goNext) handleNext();
      else handlePrev();
      // Il nuovo periodo entra dal lato opposto
      setDragAnim(false);
      setDragX(goNext ? width : -width);
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() => {
          setDragAnim(true);
          setDragX(0);
          window.setTimeout(() => setDragAnim(false), 220);
        })
      );
    }, 180);
  };
  const onSwipeCancel = () => {
    swipeRef.current = null;
    setDragAnim(true);
    setDragX(0);
    window.setTimeout(() => setDragAnim(false), 200);
  };

  // Submit handlers for modals
  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const startIso = new Date(`${newApptForm.startDate}T${newApptForm.startTime}`).toISOString();
      const endIso = new Date(
        new Date(`${newApptForm.startDate}T${newApptForm.startTime}`).getTime() +
          newApptForm.durationMinutes * 60 * 1000
      ).toISOString();

      const res = await fetch('/api/activities/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newApptForm.title,
          description: newApptForm.description || undefined,
          appointmentType: newApptForm.appointmentType,
          locationType: newApptForm.locationType,
          meetingUrl: newApptForm.meetingUrl || undefined,
          meetingAddress: newApptForm.meetingAddress || undefined,
          scheduledStartTime: startIso,
          scheduledEndTime: endIso,
          leadId: newApptForm.leadId || undefined,
          companyId: newApptForm.companyId || undefined,
          attendees: parseAttendeeEmails(newApptForm.attendeesRaw),
          google: {
            createMeet: newApptForm.createMeet,
            notifyAttendees: newApptForm.notifyAttendees,
          },
        }),
      });

      const data = await res.json();
      if (data.success) {
        setIsNewApptModalOpen(false);
        setNewApptForm({
          title: '',
          description: '',
          appointmentType: 'discovery_call',
          locationType: 'video_call',
          meetingUrl: '',
          meetingAddress: '',
          startDate: localIsoDay(),
          startTime: '10:00',
          durationMinutes: 45,
          leadId: '',
          companyId: '',
          attendeesRaw: '',
          createMeet: true,
          notifyAttendees: true,
        });
        const sync = data.appointment?.googleSync as { status: string; meetingUrl?: string | null; error?: string } | undefined;
        if (sync?.status === 'error') {
          setGoogleNotice({ ok: false, text: `Appuntamento salvato nel CRM, ma Google Calendar ha dato errore: ${sync.error}` });
        } else if (sync?.status === 'synced') {
          setActionSuccessMessage(
            sync.meetingUrl?.includes('meet.google.com')
              ? 'Appuntamento creato su Google Calendar con link Meet!'
              : 'Appuntamento creato anche su Google Calendar!'
          );
        } else {
          setActionSuccessMessage('Appuntamento pianificato con successo!');
        }
        setTimeout(() => setActionSuccessMessage(null), 4000);
        await loadEvents();
      } else {
        alert(data.error || 'Errore nella creazione');
      }
    } catch (err: any) {
      alert(err.message || 'Errore di rete');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCallback = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const scheduledAtIso = new Date(`${newCallbackForm.date}T${newCallbackForm.time}`).toISOString();
      const res = await fetch('/api/activities/callbacks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: newCallbackForm.reason,
          priority: newCallbackForm.priority,
          scheduledAt: scheduledAtIso,
          leadId: newCallbackForm.leadId || undefined,
          companyId: newCallbackForm.companyId || undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setIsNewCallbackModalOpen(false);
        setNewCallbackForm({
          reason: '',
          priority: 'medium',
          date: localIsoDay(),
          time: '11:00',
          leadId: '',
          companyId: '',
        });
        setActionSuccessMessage('Richiamata pianificata con successo!');
        setTimeout(() => setActionSuccessMessage(null), 4000);
        await loadEvents();
      } else {
        alert(data.error || 'Errore nella creazione');
      }
    } catch (err: any) {
      alert(err.message || 'Errore di rete');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogCall = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload: any = {
        direction: logCallForm.direction,
        callOutcome: logCallForm.callOutcome,
        phoneNumber: logCallForm.phoneNumber || undefined,
        durationSeconds: Number(logCallForm.durationSeconds),
        notes: logCallForm.notes || undefined,
        leadId: logCallForm.leadId || undefined,
        companyId: logCallForm.companyId || undefined,
      };

      if (logCallForm.scheduleFollowup && logCallForm.followupReason) {
        payload.scheduleCallback = {
          scheduledAt: new Date(`${logCallForm.followupDate}T${logCallForm.followupTime}`).toISOString(),
          reason: logCallForm.followupReason,
          priority: 'high',
        };
      }

      const res = await fetch('/api/activities/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (data.success) {
        setIsLogCallModalOpen(false);
        setLogCallForm({
          direction: 'outbound',
          callOutcome: 'answered_interested',
          phoneNumber: '',
          durationSeconds: 120,
          notes: '',
          scheduleFollowup: false,
          followupDate: localIsoDay(1),
          followupTime: '10:00',
          followupReason: '',
          leadId: '',
          companyId: '',
        });
        setActionSuccessMessage('Chiamata registrata con successo!');
        setTimeout(() => setActionSuccessMessage(null), 4000);
        await loadEvents();
      } else {
        alert(data.error || 'Errore nella registrazione');
      }
    } catch (err: any) {
      alert(err.message || 'Errore di rete');
    } finally {
      setSubmitting(false);
    }
  };

  // Update Status in detail modal
  const handleUpdateStatus = async (status: string) => {
    if (!selectedEvent) return;
    setSubmitting(true);
    try {
      if (selectedEvent.eventType === 'appointment') {
        // Cancelling an appointment that is on Google: ask whether to email the attendees.
        let notifyAttendees = false;
        if (status === 'cancelled' && selectedEvent.googleSyncStatus === 'synced') {
          notifyAttendees = confirm(
            "L'appuntamento verrà tolto anche da Google Calendar.\n\nVuoi avvisare via email i partecipanti invitati? (OK = avvisa, Annulla = non avvisare)"
          );
        }
        const res = await fetch(`/api/activities/appointments/${selectedEvent.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status, google: { notifyAttendees } }),
        });
        if (res.ok) {
          setSelectedEvent({ ...selectedEvent, status });
          await loadEvents();
        }
      } else if (selectedEvent.eventType === 'callback') {
        const res = await fetch(`/api/activities/callbacks/${selectedEvent.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        if (res.ok) {
          setSelectedEvent({ ...selectedEvent, status });
          await loadEvents();
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenSyncModal = async () => {
    setIsSyncModalOpen(true);
    setLoadingSync(true);
    try {
      const res = await fetch('/api/activities/calendar/sync-token');
      const data = await res.json();
      if (data.success) {
        setSyncData({
          httpFeedUrl: data.httpFeedUrl,
          webcalFeedUrl: data.webcalFeedUrl,
          token: data.token,
        });
      }
    } catch (err) {
      console.error('Failed to load sync token', err);
    } finally {
      setLoadingSync(false);
    }
  };

  const handleRegenerateSyncToken = async () => {
    if (!confirm('Sei sicuro di voler rigenerare il token? I calendari precedentemente collegati smetteranno di sincronizzarsi finché non aggiorni il link.')) {
      return;
    }
    setLoadingSync(true);
    try {
      const res = await fetch('/api/activities/calendar/sync-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerate: true }),
      });
      const data = await res.json();
      if (data.success) {
        setSyncData({
          httpFeedUrl: data.httpFeedUrl,
          webcalFeedUrl: data.webcalFeedUrl,
          token: data.token,
        });
        setActionSuccessMessage('Nuovo link feed generato con successo!');
        setTimeout(() => setActionSuccessMessage(null), 4000);
      }
    } catch (err) {
      console.error('Failed to regenerate sync token', err);
    } finally {
      setLoadingSync(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedFeed(true);
    setTimeout(() => setCopiedFeed(false), 2500);
  };

  // Month grid generator
  const monthDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    // Monday is 1, Sunday is 0 -> adjust so Monday is first day (0)
    let startDayOfWeek = firstDay.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const days = [];

    // Previous month padding
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      days.push({ date: d, isCurrentMonth: false });
    }

    // Current month days
    for (let i = 1; i <= lastDay.getDate(); i++) {
      const d = new Date(year, month, i);
      days.push({ date: d, isCurrentMonth: true });
    }

    // Next month padding to complete 35 or 42 cells
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(year, month + 1, i);
      days.push({ date: d, isCurrentMonth: false });
    }

    return days;
  }, [currentDate]);

  const weekStart = useMemo(() => startOfWeek(currentDate), [currentDate]);
  const dayStart = useMemo(
    () => new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate()),
    [currentDate]
  );

  // Month grid: rows share the height left on screen; taller cells show more events.
  const [monthGridRef, monthGridHeight] = useFillHeight<HTMLDivElement>(480);
  const monthRows = Math.max(1, Math.ceil(monthDays.length / 7));
  const monthCellHeight = Math.max(96, Math.floor(monthGridHeight / monthRows));
  const maxEventsPerDay = Math.max(2, Math.floor((monthCellHeight - 34) / 24));

  const periodTitle = useMemo(() => {
    if (viewMode === 'day') {
      return currentDate.toLocaleDateString('it-IT', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        ...(currentDate.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
      });
    }
    if (viewMode !== 'week') return currentDate.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
    const end = new Date(weekStart);
    end.setDate(weekStart.getDate() + 6);
    const sameMonth = end.getMonth() === weekStart.getMonth();
    const sameYear = end.getFullYear() === weekStart.getFullYear();
    const startLabel = weekStart.toLocaleDateString('it-IT', {
      day: 'numeric',
      ...(sameMonth ? {} : { month: 'short' }),
      ...(sameYear ? {} : { year: 'numeric' }),
    });
    const endLabel = end.toLocaleDateString('it-IT', { day: 'numeric', month: sameMonth ? 'long' : 'short', year: 'numeric' });
    return `${startLabel} – ${endLabel}`;
  }, [viewMode, currentDate, weekStart]);

  // "Oggi / Domani / Ieri" sopra la data; il pulsante Oggi serve solo se si è altrove
  const { isCurrentPeriod, relativeLabel } = useMemo(() => {
    const now = new Date();
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (viewMode === 'week') {
      const cur = startOfWeek(now).getTime() === weekStart.getTime();
      return { isCurrentPeriod: cur, relativeLabel: cur ? 'Questa settimana' : '' };
    }
    if (viewMode === 'day') {
      const diff = Math.round((dayStart.getTime() - t0) / 86400000);
      const label = diff === 0 ? 'Oggi' : diff === 1 ? 'Domani' : diff === -1 ? 'Ieri' : '';
      return { isCurrentPeriod: diff === 0, relativeLabel: label };
    }
    const cur = currentDate.getFullYear() === now.getFullYear() && currentDate.getMonth() === now.getMonth();
    return { isCurrentPeriod: cur, relativeLabel: cur ? 'Questo mese' : '' };
  }, [viewMode, currentDate, weekStart, dayStart]);

  const changeView = (mode: ViewMode) => {
    // Opening the week or the day from the current month shows today, not the first of the month.
    if ((mode === 'week' || mode === 'day') && viewMode === 'month') {
      const today = new Date();
      if (today.getFullYear() === currentDate.getFullYear() && today.getMonth() === currentDate.getMonth()) {
        setCurrentDate(today);
      }
    }
    setViewMode(mode);
  };

  const openDay = (date: Date) => {
    setCurrentDate(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12));
    setViewMode('day');
  };

  const openNewAppointmentAt = (dayKey: string, time: string) => {
    setNewApptForm((prev) => ({ ...prev, startDate: dayKey, startTime: time }));
    setIsNewApptModalOpen(true);
  };

  return (
    <div className="space-y-3">
      {/* Toast notification */}
      {actionSuccessMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-xl shadow-emerald-950/40 border border-emerald-500 animate-in fade-in slide-in-from-bottom-3">
          <CheckCircle className="h-5 w-5 flex-shrink-0" />
          <span className="text-sm font-medium">{actionSuccessMessage}</span>
        </div>
      )}

      {googleNotice && (
        <div
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
            googleNotice.ok
              ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
              : 'bg-rose-950/40 border-rose-800/60 text-rose-200'
          }`}
        >
          <span>{googleNotice.text}</span>
          <button onClick={() => setGoogleNotice(null)} className="opacity-70 hover:opacity-100" aria-label="Chiudi">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {googleLoadError && (
        <div className="px-4 py-3 rounded-xl border bg-amber-950/30 border-amber-800/50 text-amber-200 text-sm">
          Eventi di Google Calendar non caricati: {googleLoadError}
        </div>
      )}

      {/* Header: title, counters for the period and actions on one row */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-white tracking-tight">
            <CalendarIcon className="h-5 w-5 text-blue-400" />
            Calendario<span className="hidden md:inline"> & Chiamate</span>
          </h1>
          <div className="hidden md:flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20"
              title="Appuntamenti nel periodo mostrato"
            >
              <Video className="h-3.5 w-3.5" />
              <strong className="font-semibold text-blue-100">{stats.totalAppts}</strong>
              {stats.totalAppts === 1 ? 'appuntamento' : 'appuntamenti'}
            </span>
            <span
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-500/10 text-amber-300 border border-amber-500/20"
              title="Richiamate da fare nel periodo mostrato"
            >
              <Clock className="h-3.5 w-3.5" />
              <strong className="font-semibold text-amber-100">{stats.pendingCallbacks}</strong>
              {stats.pendingCallbacks === 1 ? 'richiamata in sospeso' : 'richiamate in sospeso'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border ${
                stats.overdueCallbacks > 0
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  : 'bg-slate-800/60 text-slate-400 border-slate-700/60'
              }`}
              title="Richiamate scadute nel periodo mostrato"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <strong className="font-semibold">{stats.overdueCallbacks}</strong>
              {stats.overdueCallbacks === 1 ? 'scaduta' : 'scadute'}
            </span>
          </div>
        </div>

        {/* Telefono: solo lo stato di Google; il resto si crea dal "+" in alto */}
        <button
          type="button"
          onClick={handleOpenSyncModal}
          className="md:hidden inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-slate-300 hover:text-white"
          aria-label={googleStatus?.connected ? 'Google Calendar collegato' : 'Collega Google Calendar'}
        >
          {googleStatus?.connected ? (
            <>
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Google
            </>
          ) : (
            <>
              <Link2 className="h-3.5 w-3.5 text-indigo-400" /> Collega Google
            </>
          )}
        </button>

        <div className="hidden md:flex flex-wrap items-center gap-2">
          <button
            onClick={handleOpenSyncModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950/70 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-700/50 text-xs font-medium transition-all"
            title="Collega il tuo Google Calendar o usa il link iCal per Apple Calendar e Outlook"
          >
            {googleStatus?.connected ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Google collegato</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5 text-indigo-400" />
                <span>Collega Google Calendar</span>
              </>
            )}
          </button>
          <button
            onClick={() => setIsLogCallModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition-all"
          >
            <Phone className="h-3.5 w-3.5 text-emerald-400" />
            <span>Registra chiamata</span>
          </button>
          <button
            onClick={() => setIsNewCallbackModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition-all"
          >
            <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
            <span>Nuova richiamata</span>
          </button>
          <button
            onClick={() => setIsNewApptModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/25 transition-all"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nuovo appuntamento</span>
          </button>
        </div>
      </div>

      {/* Toolbar: Navigation & View Selectors */}
      <div className="md:bg-slate-900/90 md:border md:border-slate-800 md:px-3 md:py-2 md:rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-2">
        {/* Navigation Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={handlePrev}
            aria-label="Precedente"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 text-center md:w-64 md:flex-none" aria-live="polite">
            <div className={`h-3.5 text-[10px] font-semibold uppercase leading-none tracking-wider ${isCurrentPeriod ? 'text-blue-300' : 'text-slate-500'}`}>
              {relativeLabel}
            </div>
            <div className="truncate text-base font-semibold text-white first-letter:uppercase">{periodTitle}</div>
          </div>
          <button
            onClick={handleNext}
            aria-label="Successivo"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <button
            onClick={handleToday}
            disabled={isCurrentPeriod}
            className="ml-1 shrink-0 rounded-full border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:invisible"
          >
            Oggi
          </button>
        </div>

        {/* Filters & View Switchers */}
        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2 md:gap-3">
          {/* Type Filter */}
          <div className="order-2 md:order-none -mx-1 md:mx-0 flex items-center gap-1 overflow-x-auto px-1 md:px-1 md:py-1 md:bg-slate-950 md:rounded-xl md:border md:border-slate-800 text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:shrink-0 [&>button]:whitespace-nowrap">
            <button
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                typeFilter === 'all' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tutti ({typeCounts.all})
            </button>
            <button
              onClick={() => setTypeFilter('appointment')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                typeFilter === 'appointment' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Appuntamenti ({typeCounts.appointment})
            </button>
            <button
              onClick={() => setTypeFilter('callback')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                typeFilter === 'callback' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Richiamate ({typeCounts.callback})
            </button>
            {(googleStatus?.connected || typeCounts.google > 0) && (
              <button
                onClick={() => setTypeFilter('google')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                  typeFilter === 'google' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Google ({typeCounts.google})
              </button>
            )}
          </div>

          {/* View Mode */}
          <div className="order-1 md:order-none grid grid-cols-4 md:flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
            <button
              onClick={() => changeView('month')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                viewMode === 'month' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Mese
            </button>
            <button
              onClick={() => changeView('day')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                viewMode === 'day' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Giorno
            </button>
            <button
              onClick={() => changeView('week')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                viewMode === 'week' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Settimana
            </button>
            <button
              onClick={() => changeView('agenda')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
                viewMode === 'agenda' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Agenda
            </button>
          </div>
        </div>
      </div>

      {/* Main Calendar View Area */}
      <div className="overflow-x-hidden">
      <div
        ref={swipeBox}
        onTouchStart={onSwipeStart}
        onTouchMove={onSwipeMove}
        onTouchEnd={onSwipeEnd}
        onTouchCancel={onSwipeCancel}
        style={{
          transform: dragX ? `translateX(${dragX}px)` : undefined,
          transition: dragAnim ? 'transform 200ms ease-out, opacity 200ms ease-out' : 'none',
          opacity: dragX ? Math.max(0.4, 1 - Math.abs(dragX) / 600) : 1,
          touchAction: 'pan-y',
        }}
      >
      {viewMode === 'month' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
          {/* Day of Week Headers */}
          <div className="grid grid-cols-7 bg-slate-950/60 border-b border-slate-800 text-center py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <div>Lun</div>
            <div>Mar</div>
            <div>Mer</div>
            <div>Gio</div>
            <div>Ven</div>
            <div>Sab</div>
            <div>Dom</div>
          </div>

          {/* Month Day Grid */}
          <div
            ref={monthGridRef}
            className="grid grid-cols-7 divide-x divide-y divide-slate-800/60"
            style={{ gridTemplateRows: `repeat(${monthRows}, ${monthCellHeight}px)` }}
          >
            {monthDays.map((cell, idx) => {
              const dayKey = localDayKey(cell.date);
              const isToday = localDayKey(new Date()) === dayKey;

              // Events for this day (local calendar day), CRM items before Google ones
              const dayEvents = eventsByDay.get(dayKey) || [];
              const ordered = [
                ...dayEvents.filter((e) => e.eventType !== 'google'),
                ...dayEvents.filter((e) => e.eventType === 'google'),
              ];
              const shown =
                ordered.length > maxEventsPerDay ? ordered.slice(0, maxEventsPerDay - 1) : ordered;
              const hiddenCount = ordered.length - shown.length;

              return (
                <div
                  key={idx}
                  className={`min-h-0 overflow-hidden p-1.5 flex flex-col transition-colors ${
                    cell.isCurrentMonth ? 'bg-slate-900/50 hover:bg-slate-800/30' : 'bg-slate-950/40 text-slate-600'
                  } ${isToday ? 'ring-2 ring-inset ring-blue-500/50 bg-blue-950/15' : ''}`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <button
                      type="button"
                      onClick={() => openDay(cell.date)}
                      title="Apri questo giorno"
                      aria-label={`Apri ${cell.date.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}`}
                      className={`text-xs font-semibold rounded-full w-6 h-6 flex items-center justify-center hover:ring-1 hover:ring-blue-400 ${
                        isToday
                          ? 'bg-blue-600 text-white shadow-sm'
                          : cell.isCurrentMonth
                          ? 'text-slate-300'
                          : 'text-slate-600'
                      }`}
                    >
                      {cell.date.getDate()}
                    </button>
                  </div>

                  {/* Day Events Stack */}
                  <div className="space-y-0.5">
                    {shown.map((evt) => (
                      <MonthEventChip key={evt.id} evt={evt} onClick={() => setSelectedEvent(evt)} />
                    ))}
                    {hiddenCount > 0 && (
                      <button
                        onClick={() => setSelectedDay(dayKey)}
                        className="w-full text-left px-1.5 py-0.5 text-[11px] font-medium text-blue-400 hover:text-blue-300 hover:underline"
                      >
                        +{hiddenCount} {hiddenCount === 1 ? 'altro' : 'altri'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'week' ? (
        <WeekView
          weekStart={weekStart}
          eventsByDay={eventsByDay}
          onSelectEvent={setSelectedEvent}
          onSelectSlot={openNewAppointmentAt}
          onSelectDay={openDay}
        />
      ) : viewMode === 'day' ? (
        <WeekView
          weekStart={dayStart}
          dayCount={1}
          eventsByDay={eventsByDay}
          onSelectEvent={setSelectedEvent}
          onSelectSlot={openNewAppointmentAt}
        />
      ) : (
        /* Agenda View */
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 md:p-6">
          <h2 className="hidden md:block text-lg font-semibold text-white mb-4">Prossime Attività in Agenda</h2>
          {filteredEvents.length === 0 ? (
            <div className="text-center py-12 text-slate-500">
              Nessuna attività programmata nel periodo selezionato.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEvents.map((evt) => {
                const isAppt = evt.eventType === 'appointment';
                const isGoogle = evt.eventType === 'google';
                const isOverdue = evt.status === 'overdue';
                const startDt = new Date(evt.startTime);

                return (
                  <div
                    key={evt.id}
                    onClick={() => setSelectedEvent(evt)}
                    className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-slate-700 transition-all cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`p-2.5 rounded-xl flex-shrink-0 ${
                          isGoogle
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : isAppt
                            ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                            : isOverdue
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                            : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        }`}
                      >
                        {isGoogle ? (
                          <CalendarIcon className="h-5 w-5" />
                        ) : isAppt ? (
                          <Video className="h-5 w-5" />
                        ) : (
                          <Clock className="h-5 w-5" />
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white text-base">{evt.title}</span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                              evt.status === 'completed'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                : evt.status === 'overdue'
                                ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {isGoogle ? (evt.recurring ? 'Google · ricorrente' : 'Google Calendar') : evt.status}
                          </span>
                        </div>
                        {evt.targetName && (
                          <div className="text-sm text-slate-400 mt-0.5">
                            Target: <span className="text-slate-200">{evt.targetName}</span>
                          </div>
                        )}
                        {evt.meetingUrl && (
                          <a
                            href={evt.meetingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 mt-1"
                          >
                            <ExternalLink className="h-3 w-3" />
                            {evt.meetingUrl}
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="text-right flex md:flex-col items-center md:items-end justify-between gap-1 text-xs text-slate-400">
                      <div className="font-medium text-slate-200">
                        {startDt.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}
                      </div>
                      <div className="font-mono">
                        {evt.allDay ? 'tutto il giorno' : startDt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      </div>
      </div>

      {/* EVENT DETAIL MODAL */}
      {selectedDay && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 flex items-center justify-center p-4"
          onClick={() => setSelectedDay(null)}
        >
          <div
            className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-5 shadow-2xl max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-white capitalize">
                {new Date(`${selectedDay}T12:00:00`).toLocaleDateString('it-IT', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </h3>
              <button onClick={() => setSelectedDay(null)} className="text-slate-400 hover:text-white" aria-label="Chiudi">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1">
              {(eventsByDay.get(selectedDay) || []).map((evt) => (
                <MonthEventChip
                  key={evt.id}
                  evt={evt}
                  onClick={() => {
                    setSelectedDay(null);
                    setSelectedEvent(evt);
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs px-2.5 py-1 rounded-lg font-semibold uppercase tracking-wider ${
                    selectedEvent.eventType === 'google'
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : selectedEvent.eventType === 'appointment'
                      ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                      : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                  }`}
                >
                  {selectedEvent.eventType === 'google'
                    ? 'Google Calendar'
                    : selectedEvent.eventType === 'appointment'
                    ? 'Appuntamento'
                    : 'Richiamata'}
                </span>
                {selectedEvent.eventType !== 'google' && (
                  <span className="text-xs text-slate-400 uppercase font-mono">{(STATUS_IT as Record<string, string>)[selectedEvent.status] || selectedEvent.status}</span>
                )}
              </div>
              <button
                onClick={() => setSelectedEvent(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <h3 className="text-xl font-bold text-white">{selectedEvent.title}</h3>
                {selectedEvent.targetName &&
                  (selectedEvent.leadId || selectedEvent.companyId ? (
                    <Link
                      href={selectedEvent.leadId ? `/crm/leads/${selectedEvent.leadId}` : `/crm/companies/${selectedEvent.companyId}`}
                      className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-blue-700/50 bg-blue-950/30 px-3 py-2.5 text-sm text-blue-100 hover:bg-blue-900/40"
                    >
                      <span className="min-w-0">
                        <span className="block text-[11px] uppercase tracking-wider text-blue-300">Apri la scheda</span>
                        <span className="block truncate font-semibold text-white">{selectedEvent.targetName}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0" />
                    </Link>
                  ) : (
                    <p className="text-sm text-slate-400 mt-1">
                      Associato a: <span className="text-white font-medium">{selectedEvent.targetName}</span>
                    </p>
                  ))}
              </div>

              {selectedEvent.eventType === 'appointment' && selectedEvent.outcomeNotes && (
                <div className="rounded-xl border border-emerald-700/40 bg-emerald-950/20 px-3.5 py-2.5 text-sm">
                  <span className="mb-0.5 block text-[11px] uppercase tracking-wider text-emerald-300">Esito</span>
                  <p className="whitespace-pre-wrap text-slate-100">{selectedEvent.outcomeNotes}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs">
                <div>
                  <span className="text-slate-500 block mb-0.5">Orario Inizio</span>
                  <span className="text-slate-200 font-mono">
                    {new Date(selectedEvent.startTime).toLocaleString('it-IT')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block mb-0.5">Orario Fine</span>
                  <span className="text-slate-200 font-mono">
                    {new Date(selectedEvent.endTime).toLocaleString('it-IT')}
                  </span>
                </div>
                {selectedEvent.userName && (
                  <div className="col-span-2">
                    <span className="text-slate-500 block mb-0.5">Operatore</span>
                    <span className="text-slate-200 font-medium">{selectedEvent.userName}</span>
                  </div>
                )}
              </div>

              {selectedEvent.location && (
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> {selectedEvent.location}
                </p>
              )}

              {selectedEvent.eventType === 'appointment' && selectedEvent.googleSyncStatus === 'synced' && (
                <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5" /> Presente anche sul tuo Google Calendar
                </p>
              )}
              {selectedEvent.eventType === 'appointment' && selectedEvent.googleSyncStatus === 'error' && (
                <p className="text-xs text-rose-300 flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                  Non inviato a Google Calendar: {selectedEvent.googleSyncError || 'errore sconosciuto'}
                </p>
              )}

              {selectedEvent.meetingUrl && (
                <div className="p-3.5 rounded-xl bg-blue-950/20 border border-blue-800/40 flex items-center justify-between">
                  <div className="truncate mr-3">
                    <span className="text-xs text-blue-400 block mb-0.5">Link Riunione</span>
                    <span className="text-xs text-blue-200 font-mono truncate block">
                      {selectedEvent.meetingUrl}
                    </span>
                  </div>
                  <a
                    href={selectedEvent.meetingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-shrink-0 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-all"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Partecipa
                  </a>
                </div>
              )}

              {selectedEvent.eventType === 'google' ? (
                <div className="pt-2 border-t border-slate-800 space-y-3">
                <GoogleLinkBox
                  googleEventId={selectedEvent.id}
                  onLinked={() => {
                    setSelectedEvent(null);
                    loadEvents();
                  }}
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">Evento del tuo Google Calendar: si modifica da Google.</span>
                  {selectedEvent.htmlLink && (
                    <a
                      href={selectedEvent.htmlLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 border border-slate-700 transition-all flex-shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Apri in Google Calendar
                    </a>
                  )}
                </div>
                </div>
              ) : (
              /* Status Update Actions */
              <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {selectedEvent.eventType === 'appointment' && (
                    <a
                      href={`/api/activities/appointments/${selectedEvent.id}/ics`}
                      download
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1.5 border border-slate-700 transition-all"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Esporta .ics
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {selectedEvent.status !== 'completed' && (
                    <button
                      disabled={submitting}
                      onClick={() =>
                        selectedEvent.eventType === 'appointment' ? setOutcomeFor(selectedEvent) : handleUpdateStatus('completed')
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 transition-all shadow-sm"
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      Segna Completato
                    </button>
                  )}
                  {selectedEvent.status !== 'cancelled' && selectedEvent.status !== 'completed' && (
                    <button
                      disabled={submitting}
                      onClick={() => handleUpdateStatus('cancelled')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 text-xs font-medium transition-all"
                    >
                      Annulla
                    </button>
                  )}
                </div>
              </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* NEW APPOINTMENT MODAL */}
      {isNewApptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Video className="h-5 w-5 text-blue-400" />
                Pianifica Nuovo Appuntamento
              </h3>
              <button
                onClick={() => setIsNewApptModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAppointment} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">
                  Titolo Appuntamento *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Es. Demo Piattaforma AI & CRM"
                  value={newApptForm.title}
                  onChange={(e) => setNewApptForm({ ...newApptForm, title: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <ForWhom onChange={(leadId, companyId) => setNewApptForm((f) => ({ ...f, leadId, companyId }))} />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Tipo</label>
                  <select
                    value={newApptForm.appointmentType}
                    onChange={(e) => setNewApptForm({ ...newApptForm, appointmentType: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="discovery_call">Discovery Call</option>
                    <option value="demo_presentation">Demo / Presentazione</option>
                    <option value="quote_review">Revisione Preventivo</option>
                    <option value="kickoff_meeting">Kickoff Commessa</option>
                    <option value="in_person_meeting">Incontro Di Persona</option>
                    <option value="other">Altro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Modalità</label>
                  <select
                    value={newApptForm.locationType}
                    onChange={(e) => setNewApptForm({ ...newApptForm, locationType: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="video_call">Videochiamata (Meet/Zoom)</option>
                    <option value="client_office">Presso Sede Cliente</option>
                    <option value="our_office">Nostra Sede</option>
                    <option value="phone_call">Telefonica</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={newApptForm.startDate}
                    onChange={(e) => setNewApptForm({ ...newApptForm, startDate: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Ora Inizio *</label>
                  <input
                    type="time"
                    required
                    value={newApptForm.startTime}
                    onChange={(e) => setNewApptForm({ ...newApptForm, startTime: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Durata (min)</label>
                  <input
                    type="number"
                    min="15"
                    step="15"
                    value={newApptForm.durationMinutes}
                    onChange={(e) => setNewApptForm({ ...newApptForm, durationMinutes: parseInt(e.target.value) || 45 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {newApptForm.locationType === 'video_call' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">
                    Link Riunione (Google Meet, Zoom, Teams){googleStatus?.connected ? ' – lascia vuoto per creare un Meet' : ''}
                  </label>
                  <input
                    type="url"
                    placeholder="https://meet.google.com/..."
                    value={newApptForm.meetingUrl}
                    onChange={(e) => setNewApptForm({ ...newApptForm, meetingUrl: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">
                    Indirizzo Luogo Incontro
                  </label>
                  <input
                    type="text"
                    placeholder="Via Roma 1, Milano"
                    value={newApptForm.meetingAddress}
                    onChange={(e) => setNewApptForm({ ...newApptForm, meetingAddress: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">
                  Partecipanti (email)
                </label>
                <input
                  type="text"
                  placeholder="mario.rossi@azienda.it, anna@studio.it"
                  value={newApptForm.attendeesRaw}
                  onChange={(e) => setNewApptForm({ ...newApptForm, attendeesRaw: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              {googleStatus?.connected ? (
                <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-800/40 space-y-2 text-xs">
                  <div className="text-emerald-300 font-semibold flex items-center gap-1.5">
                    <CalendarIcon className="h-3.5 w-3.5" /> Verrà aggiunto al tuo Google Calendar ({googleStatus.googleEmail})
                  </div>
                  {newApptForm.locationType === 'video_call' && !newApptForm.meetingUrl && (
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newApptForm.createMeet}
                        onChange={(e) => setNewApptForm({ ...newApptForm, createMeet: e.target.checked })}
                        className="accent-emerald-500"
                      />
                      Crea il link Google Meet
                    </label>
                  )}
                  {parseAttendeeEmails(newApptForm.attendeesRaw).length > 0 && (
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newApptForm.notifyAttendees}
                        onChange={(e) => setNewApptForm({ ...newApptForm, notifyAttendees: e.target.checked })}
                        className="accent-emerald-500"
                      />
                      Invia l&apos;invito via email ai partecipanti
                    </label>
                  )}
                </div>
              ) : (
                googleStatus?.configured && (
                  <p className="text-xs text-slate-500">
                    Collega Google Calendar (pulsante in alto) per creare il link Meet e inviare gli inviti in automatico.
                  </p>
                )
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Note / Obiettivi</label>
                <textarea
                  rows={2}
                  placeholder="Obiettivi dell'incontro, argomenti da toccare..."
                  value={newApptForm.description}
                  onChange={(e) => setNewApptForm({ ...newApptForm, description: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsNewApptModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 text-sm font-medium"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-md shadow-blue-600/30 transition-all disabled:opacity-50"
                >
                  {submitting ? 'Pianificazione...' : 'Salva Appuntamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW CALLBACK MODAL */}
      {outcomeFor && (
        <MeetingOutcomeDialog
          meeting={outcomeFor}
          onClose={() => setOutcomeFor(null)}
          onSaved={(outcomeNotes) => {
            if (selectedEvent?.id === outcomeFor.id) setSelectedEvent({ ...selectedEvent, status: 'completed', outcomeNotes } as any);
            setActionSuccessMessage('Riunione completata. I prossimi passi sono nei Task.');
            setTimeout(() => setActionSuccessMessage(null), 4000);
            loadEvents();
          }}
        />
      )}

      {isNewCallbackModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <RotateCcw className="h-5 w-5 text-amber-400" />
                Pianifica Nuova Richiamata
              </h3>
              <button
                onClick={() => setIsNewCallbackModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCallback} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">
                  Motivo Richiamata *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Es. Follow-up preventivo inviato ieri"
                  value={newCallbackForm.reason}
                  onChange={(e) => setNewCallbackForm({ ...newCallbackForm, reason: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <ForWhom label="Chi richiamare" onChange={(leadId, companyId) => setNewCallbackForm((f) => ({ ...f, leadId, companyId }))} />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={newCallbackForm.date}
                    onChange={(e) => setNewCallbackForm({ ...newCallbackForm, date: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Ora *</label>
                  <input
                    type="time"
                    required
                    value={newCallbackForm.time}
                    onChange={(e) => setNewCallbackForm({ ...newCallbackForm, time: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Priorità</label>
                <select
                  value={newCallbackForm.priority}
                  onChange={(e) => setNewCallbackForm({ ...newCallbackForm, priority: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="low">Bassa</option>
                  <option value="medium">Media</option>
                  <option value="high">Alta</option>
                  <option value="urgent">Urgente</option>
                </select>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsNewCallbackModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 text-sm font-medium"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold shadow-md shadow-amber-600/30 transition-all disabled:opacity-50"
                >
                  {submitting ? 'Salvataggio...' : 'Pianifica Richiamata'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LOG CALL MODAL */}
      {isLogCallModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Phone className="h-5 w-5 text-emerald-400" />
                Registra Chiamata Telefonica
              </h3>
              <button
                onClick={() => setIsLogCallModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleLogCall} className="p-6 space-y-4">
              <ForWhom label="Con chi" onChange={(leadId, companyId) => setLogCallForm((f) => ({ ...f, leadId, companyId }))} />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Direzione</label>
                  <select
                    value={logCallForm.direction}
                    onChange={(e) => setLogCallForm({ ...logCallForm, direction: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="outbound">Uscente (Outbound)</option>
                    <option value="inbound">Entrante (Inbound)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Esito Chiamata *</label>
                  <select
                    value={logCallForm.callOutcome}
                    onChange={(e) => setLogCallForm({ ...logCallForm, callOutcome: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="answered_interested">Risposto - Interessato</option>
                    <option value="callback_requested">Richiesta Richiamata</option>
                    <option value="answered_not_interested">Risposto - Non Interessato</option>
                    <option value="no_answer">Nessuna Risposta</option>
                    <option value="busy">Occupato</option>
                    <option value="voicemail">Segreteria Telefonica</option>
                    <option value="wrong_number">Numero Errato</option>
                    <option value="talked">Ci siamo sentiti</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Numero Telefonico</label>
                  <input
                    type="tel"
                    placeholder="+39 333 1234567"
                    value={logCallForm.phoneNumber}
                    onChange={(e) => setLogCallForm({ ...logCallForm, phoneNumber: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Durata (secondi)</label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    value={logCallForm.durationSeconds}
                    onChange={(e) => setLogCallForm({ ...logCallForm, durationSeconds: parseInt(e.target.value) || 0 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">Note Chiamata</label>
                <textarea
                  rows={2}
                  placeholder="Dettagli discussi, obiezioni, prossimi passi..."
                  value={logCallForm.notes}
                  onChange={(e) => setLogCallForm({ ...logCallForm, notes: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Checkbox follow-up callback */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800/80 space-y-3">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-200">
                  <input
                    type="checkbox"
                    checked={logCallForm.scheduleFollowup}
                    onChange={(e) => setLogCallForm({ ...logCallForm, scheduleFollowup: e.target.checked })}
                    className="rounded border-slate-700 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Pianifica automaticamente una Richiamata di Follow-up</span>
                </label>

                {logCallForm.scheduleFollowup && (
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-800">
                    <div className="col-span-2">
                      <input
                        type="text"
                        placeholder="Motivo (es. Chiamare dopo invio brochure)"
                        value={logCallForm.followupReason}
                        onChange={(e) => setLogCallForm({ ...logCallForm, followupReason: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <input
                        type="date"
                        value={logCallForm.followupDate}
                        onChange={(e) => setLogCallForm({ ...logCallForm, followupDate: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <input
                        type="time"
                        value={logCallForm.followupTime}
                        onChange={(e) => setLogCallForm({ ...logCallForm, followupTime: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsLogCallModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 text-sm font-medium"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-md shadow-emerald-600/30 transition-all disabled:opacity-50"
                >
                  {submitting ? 'Salvataggio...' : 'Registra Chiamata'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sincronizza con Google Calendar Modal */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 w-full max-w-xl rounded-2xl p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsSyncModalOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-3 mb-5">
              <div className="p-3 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                <Radio className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Google Calendar e altri calendari</h3>
                <p className="text-xs text-slate-400">
                  Collegamento diretto con il tuo account Google, oppure link iCal in sola lettura
                </p>
              </div>
            </div>

            {/* Direct Google Calendar link (OAuth) */}
            <div className="mb-6 p-4 rounded-xl bg-emerald-950/20 border border-emerald-800/40 space-y-3 text-sm">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold text-xs uppercase tracking-wider">
                <Link2 className="h-4 w-4" /> Collegamento diretto con Google (consigliato)
              </div>
              {googleStatus?.connected ? (
                <>
                  <p className="text-xs text-emerald-100/80 leading-relaxed">
                    Collegato a <strong>{googleStatus.googleEmail}</strong>. Gli appuntamenti che crei qui vanno subito sul tuo
                    Google Calendar, con link Meet e inviti ai partecipanti se li chiedi; i tuoi impegni di Google compaiono in
                    verde in questo calendario. Se usavi anche il link iCal qui sotto puoi toglierlo da Google, per non vedere
                    gli appuntamenti due volte.
                  </p>
                  <button
                    onClick={handleDisconnectGoogle}
                    disabled={disconnectingGoogle}
                    className="text-xs text-rose-400 hover:text-rose-300 font-medium disabled:opacity-50"
                  >
                    {disconnectingGoogle ? 'Scollegamento...' : 'Scollega Google Calendar'}
                  </button>
                </>
              ) : googleStatus && !googleStatus.configured ? (
                <p className="text-xs text-slate-400">L&apos;accesso Google non è configurato sul server.</p>
              ) : (
                <>
                  <p className="text-xs text-emerald-100/80 leading-relaxed">
                    {googleStatus?.needsReconnect
                      ? 'Il collegamento con Google è scaduto o è stato revocato: ricollegalo per riprendere la sincronizzazione.'
                      : 'Accedi con il tuo account Google e autorizza il CRM a gestire gli eventi del tuo calendario: appuntamenti sincronizzati in tempo reale nei due sensi, link Meet e inviti automatici.'}
                  </p>
                  <a
                    href="/api/auth/google/calendar"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition-all"
                  >
                    <Link2 className="h-4 w-4" />
                    {googleStatus?.needsReconnect ? 'Ricollega Google Calendar' : 'Collega con Google'}
                  </a>
                </>
              )}
            </div>

            <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-3">
              In alternativa: link iCal (sola lettura, per Apple Calendar e Outlook)
            </h4>

            {loadingSync ? (
              <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-3">
                <RefreshCw className="h-6 w-6 animate-spin text-indigo-400" />
                <span className="text-sm">Caricamento credenziali feed in corso...</span>
              </div>
            ) : syncData ? (
              <div className="space-y-5 text-sm">
                <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-800/50 space-y-2">
                  <div className="flex items-center gap-2 text-indigo-300 font-semibold text-xs uppercase tracking-wider">
                    <Radio className="h-4 w-4" /> Notifiche Push & Allarmi Inclusi
                  </div>
                  <p className="text-xs text-indigo-200/80 leading-relaxed">
                    Questo feed include <strong>allarmi preimpostati (VALARM)</strong> 15 minuti e 1 ora prima di appuntamenti, video call, richiamate e scadenze attività. Google Calendar e Apple Calendar mostreranno notifiche native sul tuo smartphone e computer.
                  </p>
                </div>

                {/* Feed URL box */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300">
                    URL di Sottoscrizione Calendario (iCal Feed)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={syncData.httpFeedUrl}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-300 select-all focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      onClick={() => copyToClipboard(syncData.httpFeedUrl)}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-md shadow-indigo-600/30 flex-shrink-0"
                    >
                      {copiedFeed ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-300" />
                          <span>Copiato!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          <span>Copia URL</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Direct 1-click webcal link */}
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-xs">
                    <span className="font-semibold text-slate-200 block">Hai Mac, iPhone o Outlook?</span>
                    <span className="text-slate-400">Puoi iscriverti direttamente con 1 click tramite protocollo webcal.</span>
                  </div>
                  <a
                    href={syncData.webcalFeedUrl}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-colors flex-shrink-0 ml-3"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Apri webcal://</span>
                  </a>
                </div>

                {/* Step by step Google Calendar guide */}
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                    Come aggiungerlo a Google Calendar in 30 secondi:
                  </h4>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-400 pl-1">
                    <li>Apri <strong className="text-slate-300">Google Calendar</strong> sul computer.</li>
                    <li>Sulla sinistra, accanto ad <em>"Altri calendari"</em>, clicca su <strong className="text-slate-300">+</strong> e seleziona <strong className="text-slate-300">"Da URL"</strong>.</li>
                    <li>Incolla l'URL copiato sopra e clicca su <strong className="text-indigo-400">"Aggiungi calendario"</strong>.</li>
                    <li>Fatto! Gli eventi e le scadenze del CRM si sincronizzeranno automaticamente.</li>
                  </ol>
                </div>

                {/* Security and token regeneration */}
                <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">
                    Token privato e sicuro. Non condividere il link con terzi.
                  </span>
                  <button
                    onClick={handleRegenerateSyncToken}
                    className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 font-medium transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Rigenera Token</span>
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-6 pt-4 border-t border-slate-800 flex justify-end">
              <button
                onClick={() => setIsSyncModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Giorno di oggi (o tra N giorni) sull'ora del telefono, non di Londra. */
function localIsoDay(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Per chi?": persona o azienda del CRM (o da Google, importata al volo). */
function ForWhom({ label = 'Per chi', onChange }: { label?: string; onChange: (leadId: string, companyId: string) => void }) {
  const [picked, setPicked] = useState<PickedContact | null>(null);
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-300 uppercase mb-1">{label}</label>
      {picked ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm">
          <span className="min-w-0 truncate text-white">
            {picked.name}
            {picked.company && picked.company !== picked.name && <span className="text-slate-400"> · {picked.company}</span>}
          </span>
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              onChange('', '');
            }}
            aria-label="Togli"
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <ContactPicker
          placeholder="Cerca persona o azienda (CRM e Google)…"
          onPick={(c) => {
            setPicked(c);
            onChange(c.leadId || '', c.leadId ? '' : c.companyId || '');
          }}
        />
      )}
    </div>
  );
}
