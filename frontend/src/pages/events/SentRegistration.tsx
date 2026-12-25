import type { EventLocale, EventRecord } from '../../lib/events';
import type { EventRegistrationRecord } from '../../lib/eventRegistrations';
import type { RegistrationCopy } from './registrationCopy';
import { ContributionCard, EventResourcesCard, OutcomeBanner } from './RegistrationParts';
import { localized, registrationOutcome, registrationSummary, type SummaryRow } from './registrationSummary';

const headingClass = 'text-sm font-semibold uppercase tracking-[0.2em] text-slate-500';

function SummaryList({ title, rows }: { title: string; rows: SummaryRow[] }) {
  return (
    <div className="space-y-4">
      <h2 className={headingClass}>{title}</h2>
      <dl className="grid grid-cols-1 gap-2 text-sm">
        {rows.map(({ label, value }) => (
          <div key={label} className="flex items-start justify-between gap-4 rounded-2xl bg-slate-50 px-4 py-3">
            <dt className="text-slate-600">{label}</dt>
            <dd className="min-w-0 break-words text-right font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * The event's page for someone who can no longer change their registration, because the event is
 * closed or an event admin settled it: what they sent and where it stands, with the programme,
 * the directions and the bank details. The contribution is the one saved.
 */
export function SentRegistration({ event, registration, intro, documentUrls, locale, copy }: {
  event: EventRecord;
  registration: EventRegistrationRecord;
  intro: string;
  documentUrls: { paymentProof?: string; consentDocument?: string };
  locale: EventLocale;
  copy: RegistrationCopy;
}) {
  const { participation, works, personal } = registrationSummary(event, registration, copy, locale);
  const outcome = registrationOutcome(registration);
  const documents = [
    { label: copy.paymentProof, name: registration.paymentProofName, url: documentUrls.paymentProof },
    { label: copy.consentDocument, name: registration.consentDocumentName, url: documentUrls.consentDocument }
  ].filter(document => document.name);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">{localized(event.title, locale)}</h1>
        <p className="text-sm text-slate-600">{intro}</p>
      </header>

      {outcome ? <OutcomeBanner outcome={outcome} copy={copy} /> : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr),minmax(0,0.9fr)]">
        <section className="space-y-8 rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <SummaryList title={copy.participationTitle} rows={participation} />
          <div className="space-y-4">
            <h2 className={headingClass}>{copy.worksTitle}</h2>
            <ul className="grid grid-cols-1 gap-2 text-sm">
              {works.map(work => (
                <li key={work.id} className="rounded-2xl bg-slate-50 px-4 py-3 font-semibold text-slate-900">
                  {work.label}
                  {work.when ? <span className="block text-xs font-normal text-slate-600">{work.when}</span> : null}
                </li>
              ))}
            </ul>
          </div>
          <SummaryList title={copy.personalTitle} rows={personal} />
        </section>

        <aside className="space-y-6">
          <EventResourcesCard event={event} locale={locale} copy={copy} />
          {documents.length ? (
            <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-lg font-semibold text-slate-900">{copy.documentsTitle}</h2>
              <ul className="mt-4 grid grid-cols-1 gap-2 text-sm">
                {documents.map(({ label, name, url }) => (
                  <li key={label} className="rounded-2xl bg-slate-50 px-4 py-3">
                    <span className="block text-slate-600">{label}</span>
                    {url ? (
                      <a className="break-words font-semibold text-blue-600 underline underline-offset-2 hover:text-blue-800" href={url} target="_blank" rel="noreferrer">{name}</a>
                    ) : (
                      <span className="break-words font-semibold text-slate-900">{name}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <ContributionCard event={event} contribution={registration.contribution} copy={copy} />
          <p className="text-center text-xs text-slate-500">{copy.contactInfo}</p>
        </aside>
      </div>
    </div>
  );
}
