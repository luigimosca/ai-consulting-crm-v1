'use client';

import React from 'react';
import { Phone, PhoneIncoming, MessageCircle, Mail, StickyNote, ListTodo } from 'lucide-react';
import { CallLink, logIncomingCall } from '@/components/crm/CallTracker';

/** Chiede alla cronologia della scheda di aprire la nota o la cosa da fare. */
export const CONTACT_COMPOSE_EVENT = 'crm:contact-compose';
export type ComposeMode = 'note' | 'todo';

export function openContactComposer(mode: ComposeMode) {
  window.dispatchEvent(new CustomEvent(CONTACT_COMPOSE_EVENT, { detail: mode }));
}

/** Numero per WhatsApp: solo cifre, con il prefisso italiano se manca. */
export function whatsappNumber(phone: string | null | undefined) {
  const p = (phone || '').replace(/[^\d+]/g, '');
  if (!p) return '';
  if (p.startsWith('+')) return p.slice(1);
  if (p.startsWith('00')) return p.slice(2);
  return p.startsWith('39') && p.length > 10 ? p : `39${p}`;
}

const btn =
  'inline-flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-950/60 px-2 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800';

export function ContactQuickActions({
  leadId,
  companyId,
  name,
  phone,
  email,
}: {
  leadId?: string | null;
  companyId?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
}) {
  const wa = whatsappNumber(phone);
  return (
    <div className="grid grid-cols-3 gap-2" aria-label="Azioni rapide">
      {phone ? (
        <CallLink phone={phone} leadId={leadId} companyId={companyId} name={name} className={btn}>
          <Phone className="h-4 w-4 text-emerald-400" />
          Chiama
        </CallLink>
      ) : (
        <span className={`${btn} opacity-40`} title="Manca il telefono">
          <Phone className="h-4 w-4" />
          Chiama
        </span>
      )}
      {wa ? (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={btn}>
          <MessageCircle className="h-4 w-4 text-green-400" />
          WhatsApp
        </a>
      ) : (
        <span className={`${btn} opacity-40`} title="Manca il telefono">
          <MessageCircle className="h-4 w-4" />
          WhatsApp
        </span>
      )}
      {email ? (
        <a href={`mailto:${email}`} className={btn}>
          <Mail className="h-4 w-4 text-blue-400" />
          Email
        </a>
      ) : (
        <span className={`${btn} opacity-40`} title="Manca l'email">
          <Mail className="h-4 w-4" />
          Email
        </span>
      )}
      <button type="button" onClick={() => openContactComposer('note')} className={btn}>
        <StickyNote className="h-4 w-4 text-amber-300" />
        Nota
      </button>
      <button type="button" onClick={() => openContactComposer('todo')} className={btn}>
        <ListTodo className="h-4 w-4 text-sky-300" />
        Da fare
      </button>
      <button
        type="button"
        onClick={() => logIncomingCall({ leadId, companyId, name, phone: phone || '' })}
        className={btn}
      >
        <PhoneIncoming className="h-4 w-4 text-emerald-400" />
        <span className="text-center leading-tight">Ha chiamato</span>
      </button>
    </div>
  );
}
