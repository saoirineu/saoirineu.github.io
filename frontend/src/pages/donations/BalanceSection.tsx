import { useSiteLocale } from '../../providers/useSiteLocale';
import { formatEuro } from '../works/form';
import type { ChurchBalance } from './balance';
import type { DonationsCopy } from './copy';
import { describeTransfer } from './form';

/** What each church still owes: transport to refund, transfer by transfer, and its works' share for two years. */
export function BalanceSection({
  copy,
  numberLocale,
  balances,
  showChurchNames,
  loading,
  error,
}: {
  copy: DonationsCopy;
  numberLocale: string;
  balances: ChurchBalance[];
  showChurchNames: boolean;
  loading: boolean;
  error: boolean;
}) {
  const { locale } = useSiteLocale();
  const euro = (value: number) => formatEuro(value, numberLocale);

  return (
    <section className="space-y-3 rounded-xl border border-[color:var(--brand-sand)] bg-[rgba(247,244,234,0.6)] p-4 shadow-sm">
      <div>
        <h2 className="text-base font-semibold text-[color:var(--brand-ink)]">{copy.balanceTitle}</h2>
        <p className="text-xs text-slate-500">{copy.balanceIntro}</p>
      </div>

      {loading ? (
        <p className="text-sm text-slate-400">{copy.loading}</p>
      ) : error ? (
        <p className="text-sm text-red-600">{copy.balanceLoadError}</p>
      ) : balances.length === 0 ? (
        <p className="text-sm text-slate-500">{copy.noBalance}</p>
      ) : (
        <ul className="divide-y divide-[color:var(--brand-sand)]">
          {balances.map(balance => (
            <li key={balance.churchId} className="py-3 first:pt-0 last:pb-0">
              {showChurchNames ? <h3 className="mb-2 text-sm font-semibold text-slate-900">{balance.churchName}</h3> : null}
              <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-slate-400">{copy.transportOutstanding}</div>
                  <div className={`text-lg font-semibold ${balance.transportOutstanding > 0 ? 'text-amber-800' : 'text-slate-800'}`}>
                    {euro(balance.transportOutstanding)}
                  </div>
                  {balance.transfers.length > 0 ? (
                    <details className="group mt-1">
                      <summary className="cursor-pointer text-xs text-[color:var(--brand-blue-deep)] hover:underline">
                        <span className="group-open:hidden">{copy.showTransfers}</span>
                        <span className="hidden group-open:inline">{copy.hideTransfers}</span>
                        {' '}({balance.transfers.length})
                      </summary>
                      <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                        {balance.transfers.map(transfer => (
                          <li key={transfer.id}>{describeTransfer(transfer, locale, numberLocale)}</li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-slate-400">{copy.worksOutstanding}</div>
                  <dl className="space-y-0.5">
                    {balance.years.map(year => (
                      <div key={year.year} className="flex flex-wrap items-baseline gap-x-2">
                        <dt className="w-12 text-slate-500">{year.year}</dt>
                        <dd className="font-medium text-slate-800">{euro(year.outstanding)}</dd>
                        <dd className="text-xs text-slate-500">
                          ({copy.due} {euro(year.due)} · {copy.paid} {euro(year.paid)})
                        </dd>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-baseline gap-x-2 border-t border-slate-200 pt-0.5">
                      <dt className="text-slate-500">{copy.twoYearTotal}</dt>
                      <dd className={`font-semibold ${balance.worksOutstanding > 0 ? 'text-amber-800' : 'text-slate-800'}`}>
                        {euro(balance.worksOutstanding)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
