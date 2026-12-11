import { useQuery } from '@tanstack/react-query';

import { formatDateTime } from '../../lib/dateFormat';
import { fetchMailjetUsage } from '../../lib/mailUsage';
import type { SiteLocale } from '../../lib/siteLocale';
import { formatCount, usageMeter, type UsageLevel } from './mailjetUsage';

const copyByLocale = {
  pt: {
    title: 'Uso do Mailjet',
    subtitle: 'Quantos emails do portal o Mailjet já enviou, diante da cota do plano.',
    today: 'Hoje',
    last30Days: 'Últimos 30 dias',
    dailyLimit: 'cota diária',
    monthlyLimit: 'cota mensal',
    ofLimit: (used: string, limit: string) => `${used} de ${limit}`,
    level: { high: 'Perto do limite', full: 'Limite atingido' },
    note: 'Os dias seguem o horário UTC, como nas estatísticas do Mailjet. O mês do Mailjet recomeça na data de renovação da conta; os últimos 30 dias nunca contam menos que ele.',
    updated: (at: string) => `Atualizado ${at}`,
    refresh: 'Atualizar',
    loading: 'Carregando…',
    error: 'Não foi possível ler as estatísticas do Mailjet agora.'
  },
  en: {
    title: 'Mailjet usage',
    subtitle: "How many portal emails Mailjet has sent, against the plan's allowance.",
    today: 'Today',
    last30Days: 'Last 30 days',
    dailyLimit: 'daily allowance',
    monthlyLimit: 'monthly allowance',
    ofLimit: (used: string, limit: string) => `${used} of ${limit}`,
    level: { high: 'Close to the limit', full: 'Limit reached' },
    note: "Days follow UTC time, as in Mailjet's statistics. Mailjet's month restarts on the account's renewal date; the last 30 days never count less than it does.",
    updated: (at: string) => `Updated ${at}`,
    refresh: 'Refresh',
    loading: 'Loading…',
    error: "Could not read Mailjet's statistics right now."
  },
  es: {
    title: 'Uso de Mailjet',
    subtitle: 'Cuántos emails del portal ha enviado Mailjet, frente a la cuota del plan.',
    today: 'Hoy',
    last30Days: 'Últimos 30 días',
    dailyLimit: 'cuota diaria',
    monthlyLimit: 'cuota mensual',
    ofLimit: (used: string, limit: string) => `${used} de ${limit}`,
    level: { high: 'Cerca del límite', full: 'Límite alcanzado' },
    note: 'Los días siguen la hora UTC, como en las estadísticas de Mailjet. El mes de Mailjet se reinicia en la fecha de renovación de la cuenta; los últimos 30 días nunca cuentan menos que él.',
    updated: (at: string) => `Actualizado ${at}`,
    refresh: 'Actualizar',
    loading: 'Cargando…',
    error: 'No se pudieron leer las estadísticas de Mailjet ahora.'
  },
  it: {
    title: 'Utilizzo di Mailjet',
    subtitle: 'Quante email del portale ha inviato Mailjet, rispetto alla quota del piano.',
    today: 'Oggi',
    last30Days: 'Ultimi 30 giorni',
    dailyLimit: 'quota giornaliera',
    monthlyLimit: 'quota mensile',
    ofLimit: (used: string, limit: string) => `${used} su ${limit}`,
    level: { high: 'Vicino al limite', full: 'Limite raggiunto' },
    note: "I giorni seguono l'ora UTC, come nelle statistiche di Mailjet. Il mese di Mailjet riparte dalla data di rinnovo dell'account; gli ultimi 30 giorni non contano mai meno di esso.",
    updated: (at: string) => `Aggiornato ${at}`,
    refresh: 'Aggiorna',
    loading: 'Caricamento…',
    error: 'Impossibile leggere ora le statistiche di Mailjet.'
  }
} satisfies Record<SiteLocale, unknown>;

const barClass: Record<UsageLevel, string> = {
  ok: 'bg-emerald-500',
  high: 'bg-amber-500',
  full: 'bg-red-500'
};

const levelBadgeClass: Record<Exclude<UsageLevel, 'ok'>, string> = {
  high: 'bg-amber-100 text-amber-900',
  full: 'bg-red-100 text-red-800'
};

type Copy = (typeof copyByLocale)[SiteLocale];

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

/** Today's and the last 30 days' Mailjet messages against the plan's allowance. */
export function MailjetUsagePanel({ locale }: { locale: SiteLocale }) {
  const copy = copyByLocale[locale];
  const usageQuery = useQuery({
    queryKey: ['mailjetUsage'],
    queryFn: fetchMailjetUsage,
    staleTime: 60_000,
    retry: 1
  });
  const usage = usageQuery.data;

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{copy.title}</h2>
          <p className="text-sm text-slate-600">{copy.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void usageQuery.refetch()}
          disabled={usageQuery.isFetching}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {copy.refresh}
        </button>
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
          <p className="text-xs text-slate-500">{copy.note}</p>
          <p className="text-xs text-slate-500">
            {copy.updated(formatDateTime(usage.fetchedAt, locale))}
            {usageQuery.isError ? <span className="ml-2 text-red-700">{copy.error}</span> : null}
          </p>
        </div>
      ) : null}
    </section>
  );
}
