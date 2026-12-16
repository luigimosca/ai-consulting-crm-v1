import { TodayView } from '@/components/crm/TodayView';

export const dynamic = 'force-dynamic';

/** Pagina iniziale del CRM: cosa c'è da fare oggi. I vecchi numeri sono in /crm/numeri. */
export default function OggiPage() {
  return <TodayView />;
}
