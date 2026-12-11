import { lazy, Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { formatDateTime } from '../../lib/dateFormat';
import { fetchMailjetUsage, type MailjetStatusCounts } from '../../lib/mailUsage';
import type { SiteLocale } from '../../lib/siteLocale';
import { deliveryProblemCount, formatCount, usageMeter, type UsageLevel } from './emailHealth';

// Loaded when first opened: most visits to /admin/users never open the details.
const EmailDetailsModal = lazy(() => import('./EmailDetailsModal').then(module => ({ default: module.EmailDetailsModal })));

type StatusKey = keyof MailjetStatusCounts;

const copyByLocale = {
  pt: {
    title: 'Emails: envios e entregas',
    subtitle: 'Cota do Mailjet e problemas de entrega dos últimos 30 dias.',
    today: 'Hoje',
    last30Days: 'Últimos 30 dias',
    dailyLimit: 'cota diária',
    monthlyLimit: 'cota mensal',
    ofLimit: (used: string, limit: string) => `${used} de ${limit}`,
    level: { high: 'Perto do limite', full: 'Limite atingido' },
    statusTitle: 'Mensagens do Mailjet nos últimos 30 dias',
    status: {
      delivered: 'Entregues',
      deferred: 'Aguardando o servidor do destinatário',
      softBounced: 'Devolvidas (temporário)',
      hardBounced: 'Devolvidas (endereço inexistente)',
      blocked: 'Bloqueadas',
      spam: 'Marcadas como spam',
      unsubscribed: 'Cancelaram a inscrição'
    },
    healthy: 'Nenhum problema de entrega nos últimos 30 dias.',
    problems: (count: number) => `${count} ${count === 1 ? 'problema' : 'problemas'} de entrega nos últimos 30 dias: veja os detalhes.`,
    details: 'Detalhes',
    note: 'Os dias seguem o horário UTC, como nas estatísticas do Mailjet. O mês do Mailjet recomeça na data de renovação da conta; os últimos 30 dias nunca contam menos que ele.',
    updated: (at: string) => `Atualizado ${at}`,
    refresh: 'Atualizar',
    loading: 'Carregando…',
    error: 'Não foi possível ler as estatísticas do Mailjet agora.'
  },
  en: {
    title: 'Email: sending and delivery',
    subtitle: "Mailjet's allowance and delivery problems over the last 30 days.",
    today: 'Today',
    last30Days: 'Last 30 days',
    dailyLimit: 'daily allowance',
    monthlyLimit: 'monthly allowance',
    ofLimit: (used: string, limit: string) => `${used} of ${limit}`,
    level: { high: 'Close to the limit', full: 'Limit reached' },
    statusTitle: "Mailjet's messages in the last 30 days",
    status: {
      delivered: 'Delivered',
      deferred: "Waiting on the recipient's server",
      softBounced: 'Bounced (temporary)',
      hardBounced: "Bounced (address doesn't exist)",
      blocked: 'Blocked',
      spam: 'Reported as spam',
      unsubscribed: 'Unsubscribed'
    },
    healthy: 'No delivery problems in the last 30 days.',
    problems: (count: number) => `${count} delivery ${count === 1 ? 'problem' : 'problems'} in the last 30 days: see the details.`,
    details: 'Details',
    note: "Days follow UTC time, as in Mailjet's statistics. Mailjet's month restarts on the account's renewal date; the last 30 days never count less than it does.",
    updated: (at: string) => `Updated ${at}`,
    refresh: 'Refresh',
    loading: 'Loading…',
    error: "Could not read Mailjet's statistics right now."
  },
  es: {
    title: 'Correos: envíos y entregas',
    subtitle: 'Cuota de Mailjet y problemas de entrega de los últimos 30 días.',
    today: 'Hoy',
    last30Days: 'Últimos 30 días',
    dailyLimit: 'cuota diaria',
    monthlyLimit: 'cuota mensual',
    ofLimit: (used: string, limit: string) => `${used} de ${limit}`,
    level: { high: 'Cerca del límite', full: 'Límite alcanzado' },
    statusTitle: 'Mensajes de Mailjet en los últimos 30 días',
    status: {
      delivered: 'Entregados',
      deferred: 'Esperando al servidor del destinatario',
      softBounced: 'Rebotados (temporal)',
      hardBounced: 'Rebotados (dirección inexistente)',
      blocked: 'Bloqueados',
      spam: 'Marcados como spam',
      unsubscribed: 'Bajas'
    },
    healthy: 'Ningún problema de entrega en los últimos 30 días.',
    problems: (count: number) => `${count} ${count === 1 ? 'problema' : 'problemas'} de entrega en los últimos 30 días: mira los detalles.`,
    details: 'Detalles',
    note: 'Los días siguen la hora UTC, como en las estadísticas de Mailjet. El mes de Mailjet se reinicia en la fecha de renovación de la cuenta; los últimos 30 días nunca cuentan menos que él.',
    updated: (at: string) => `Actualizado ${at}`,
    refresh: 'Actualizar',
    loading: 'Cargando…',
    error: 'No se pudieron leer las estadísticas de Mailjet ahora.'
  },
  it: {
    title: 'Email: invii e consegne',
    subtitle: 'Quota di Mailjet e problemi di consegna degli ultimi 30 giorni.',
    today: 'Oggi',
    last30Days: 'Ultimi 30 giorni',
    dailyLimit: 'quota giornaliera',
    monthlyLimit: 'quota mensile',
    ofLimit: (used: string, limit: string) => `${used} su ${limit}`,
    level: { high: 'Vicino al limite', full: 'Limite raggiunto' },
    statusTitle: 'Messaggi di Mailjet negli ultimi 30 giorni',
    status: {
      delivered: 'Consegnati',
      deferred: 'In attesa del server del destinatario',
      softBounced: 'Rimbalzati (temporaneo)',
      hardBounced: 'Rimbalzati (indirizzo inesistente)',
      blocked: 'Bloccati',
      spam: 'Segnalati come spam',
      unsubscribed: 'Disiscrizioni'
    },
    healthy: 'Nessun problema di consegna negli ultimi 30 giorni.',
    problems: (count: number) => `${count} ${count === 1 ? 'problema' : 'problemi'} di consegna negli ultimi 30 giorni: vedi i dettagli.`,
    details: 'Dettagli',
    note: "I giorni seguono l'ora UTC, come nelle statistiche di Mailjet. Il mese di Mailjet riparte dalla data di rinnovo dell'account; gli ultimi 30 giorni non contano mai meno di esso.",
    updated: (at: string) => `Aggiornato ${at}`,
    refresh: 'Aggiorna',
    loading: 'Caricamento…',
    error: 'Impossibile leggere ora le statistiche di Mailjet.'
  }
} satisfies Record<SiteLocale, unknown>;

type Copy = (typeof copyByLocale)[SiteLocale];

const STATUS_ORDER: StatusKey[] = ['delivered', 'deferred', 'softBounced', 'hardBounced', 'blocked', 'spam', 'unsubscribed'];

/** Colour of a count: problems in red, waiting in amber, and nothing at all in grey. */
function statusCountClass(status: StatusKey, value: number): string {
  if (!value) return 'text-slate-400';
  if (status === 'delivered') return 'text-emerald-700';
  if (status === 'deferred' || status === 'softBounced') return 'text-amber-700';
  return 'text-red-700';
}

const barClass: Record<UsageLevel, string> = {
  ok: 'bg-emerald-500',
  high: 'bg-amber-500',
  full: 'bg-red-500'
};

const levelBadgeClass: Record<Exclude<UsageLevel, 'ok'>, string> = {
  high: 'bg-amber-100 text-amber-900',
  full: 'bg-red-100 text-red-800'
};

function UsageRow({ label, limitLabel, used, limit, locale, copy }: {
  label: string;
  limitLabel: string;
  used: number;
  limit: number;
  locale: SiteLocale;
  copy: Copy;
}) {
  const meter = usageMeter(used, limit);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-slate-800">{label}</span>
        <span className="text-slate-700">
          {copy.ofLimit(formatCount(used, locale), formatCount(limit, locale))}{' '}
          <span className="text-xs text-slate-500">({limitLabel})</span>
          {meter.level !== 'ok' ? (
            <span className={`ml-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${levelBadgeClass[meter.level]}`}>
              {copy.level[meter.level]}
            </span>
          ) : null}
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
      >
        <div className={`h-full rounded-full ${barClass[meter.level]}`} style={{ width: `${meter.percent}%` }} />
      </div>
    </div>
  );
}

/**
 * Mailjet's allowance, where its messages of the last 30 days stand, and a way into the
 * details: the queue's own record and Mailjet's bounce, block and spam reports.
 */
export function EmailHealthPanel({ locale }: { locale: SiteLocale }) {
  const copy = copyByLocale[locale];
  const [detailsOpen, setDetailsOpen] = useState(false);
  const usageQuery = useQuery({
    queryKey: ['mailjetUsage'],
    queryFn: fetchMailjetUsage,
    staleTime: 60_000,
    retry: 1
  });
  const usage = usageQuery.data;
  const problems = usage ? deliveryProblemCount(usage.last30DaysByStatus) : 0;

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{copy.title}</h2>
          <p className="text-sm text-slate-600">{copy.subtitle}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            className="rounded-md border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50"
          >
            {copy.details}
          </button>
          <button
            type="button"
            onClick={() => void usageQuery.refetch()}
            disabled={usageQuery.isFetching}
            className="rounded-md border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {copy.refresh}
          </button>
        </div>
      </div>

      {usageQuery.isLoading ? <p className="text-sm text-slate-600">{copy.loading}</p> : null}
      {usageQuery.isError && !usage ? <p className="text-sm text-red-700">{copy.error}</p> : null}

      {usage ? (
        <div className="space-y-3">
          <UsageRow label={copy.today} limitLabel={copy.dailyLimit} used={usage.today} limit={usage.dailyLimit} locale={locale} copy={copy} />
          <UsageRow
            label={copy.last30Days}
            limitLabel={copy.monthlyLimit}
            used={usage.last30Days}
            limit={usage.monthlyLimit}
            locale={locale}
            copy={copy}
          />

          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p
              className={`rounded-lg px-3 py-2 text-sm ${problems ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}
            >
              {problems ? copy.problems(problems) : copy.healthy}
            </p>
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{copy.statusTitle}</div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {STATUS_ORDER.map(status => {
                const value = usage.last30DaysByStatus[status];
                return (
                  <div key={status} className="flex items-baseline justify-between gap-3">
                    <dt className="text-slate-600">{copy.status[status]}</dt>
                    <dd className={`font-medium tabular-nums ${statusCountClass(status, value)}`}>{formatCount(value, locale)}</dd>
                  </div>
                );
              })}
            </dl>
          </div>

          <p className="text-xs text-slate-500">{copy.note}</p>
          <p className="text-xs text-slate-500">
            {copy.updated(formatDateTime(usage.fetchedAt, locale))}
            {usageQuery.isError ? <span className="ml-2 text-red-700">{copy.error}</span> : null}
          </p>
        </div>
      ) : null}

      {detailsOpen ? (
        <Suspense fallback={null}>
          <EmailDetailsModal locale={locale} onClose={() => setDetailsOpen(false)} />
        </Suspense>
      ) : null}
    </section>
  );
}
