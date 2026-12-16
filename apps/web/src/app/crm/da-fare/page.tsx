import { TodayView } from '@/components/crm/TodayView';

export const dynamic = 'force-dynamic';

/** Task: l'elenco completo delle cose da fare, con i filtri. */
export default function TaskPage() {
  return <TodayView mode="task" />;
}
