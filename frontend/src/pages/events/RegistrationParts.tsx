import { useState } from 'react';

import { InfoTooltip } from '../../components/InfoTooltip';
import type { EventLocale, EventRecord } from '../../lib/events';
import { calculateEventCautionDeposit, type EventContributionBreakdown, type EventRegistrationRecord } from '../../lib/eventRegistrations';
import type { RegistrationCopy } from './registrationCopy';
import { formatCurrency, interviewNote, localized, registrationOutcome, type RegistrationOutcome } from './registrationSummary';

// The parts an event's page shows both with the form and without it (SentRegistration).

const good = 'border-emerald-200 bg-emerald-50 text-emerald-900';
const waiting = 'border-amber-200 bg-amber-50 text-amber-900';
const bad = 'border-rose-200 bg-rose-50 text-rose-900';

/** Where the registration stands, with what the leader wrote about the interview. */
export function OutcomeBanner({ registration, copy }: { registration: EventRegistrationRecord; copy: RegistrationCopy }) {
  const outcome = registrationOutcome(registration);
  const note = interviewNote(registration);
  if (!outcome) return null;
  const banner: Record<RegistrationOutcome, { text: string; className: string }> = {
    confirmed: { text: copy.outcomeFullyApproved, className: good },
    rejected: { text: copy.outcomeRejected, className: bad },
    interview: { text: copy.outcomeInterview, className: waiting },
    awaitingPayment: { text: copy.outcomeAwaitingPayment, className: waiting },
    awaitingLeader: { text: copy.outcomeAwaitingLeader, className: waiting }
  };
  return (
    <div className={`rounded-2xl border px-4 py-3 text-sm leading-6 ${banner[outcome].className}`}>
      <div className="font-semibold">{copy.outcomeStatusTitle}</div>
      <p className="mt-1">{banner[outcome].text}</p>
      {note ? (
        <div className="mt-3 border-t border-amber-200 pt-3">
          <div className="font-semibold">{copy.interviewNoteTitle}</div>
          <p className="mt-1 whitespace-pre-line break-words">{note}</p>
        </div>
      ) : null}
    </div>
  );
}

const resourceClass = 'rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 transition hover:border-amber-300 hover:bg-amber-50';

/** The programme, the directions and the bank details. */
export function EventResourcesCard({ event, locale, copy }: { event: EventRecord; locale: EventLocale; copy: RegistrationCopy }) {
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  return (
    <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">{copy.resourcesTitle}</h2>
      <div className="mt-4 grid gap-2">
        {event.resources?.programUrl ? (
          <a className={resourceClass} href={localized(event.resources.programUrl, locale)} target="_blank" rel="noreferrer">{copy.generalProgram}</a>
        ) : null}
        {event.resources?.directionsUrl ? (
          <a className={resourceClass} href={localized(event.resources.directionsUrl, locale)} target="_blank" rel="noreferrer">{copy.directions}</a>
        ) : null}
        <div className="flex items-center gap-2">
          <button type="button" className={`flex-1 text-left ${resourceClass}`} onClick={() => setIsPaymentModalOpen(true)}>{copy.paymentInfoButton}</button>
          <InfoTooltip body={copy.paymentTooltip} title={copy.paymentInfoButton} />
        </div>
      </div>

      {isPaymentModalOpen ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/50 px-4 py-6" role="dialog" aria-modal="true" aria-label={copy.paymentInfoButton}>
          <div className="flex min-h-full items-center justify-center">
            <div className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-2xl">
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-xl font-semibold text-slate-900">{copy.paymentInfoButton}</h2>
                <button type="button" onClick={() => setIsPaymentModalOpen(false)} className="rounded-full border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600">{copy.close}</button>
              </div>
              <dl className="mt-5 grid gap-3 text-sm">
                {event.payment.beneficiary ? <div className="rounded-2xl bg-slate-50 px-4 py-3"><dt className="text-xs font-medium text-slate-500">{copy.paymentBeneficiary}</dt><dd className="mt-1 font-semibold text-slate-900">{event.payment.beneficiary}</dd></div> : null}
                {event.payment.causale ? <div className="rounded-2xl bg-slate-50 px-4 py-3"><dt className="text-xs font-medium text-slate-500">{copy.paymentCausale}</dt><dd className="mt-1 font-semibold text-slate-900">{event.payment.causale}</dd></div> : null}
                {event.payment.iban ? <div className="rounded-2xl bg-slate-50 px-4 py-3"><dt className="text-xs font-medium text-slate-500">IBAN</dt><dd className="mt-1 font-mono font-semibold tracking-wide text-slate-900">{event.payment.iban}</dd></div> : null}
                {event.payment.swift ? <div className="rounded-2xl bg-slate-50 px-4 py-3"><dt className="text-xs font-medium text-slate-500">SWIFT</dt><dd className="mt-1 font-mono font-semibold tracking-wide text-slate-900">{event.payment.swift}</dd></div> : null}
              </dl>
              <p className="mt-4 text-xs leading-5 text-slate-500">{copy.paymentNote}</p>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** The contribution, line by line, with the total and the deposit. */
export function ContributionCard({ event, contribution, copy }: { event: EventRecord; contribution: EventContributionBreakdown; copy: RegistrationCopy }) {
  return (
    <section className="rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">{copy.contributionTitle}</h2>
      <dl className="mt-4 grid gap-3 text-sm">
        {[
          [copy.nights, String(contribution.nights)],
          [contribution.meals !== undefined ? copy.lodgingOnly : copy.lodging, formatCurrency(contribution.lodging)],
          ...(contribution.meals !== undefined ? [[copy.meals, formatCurrency(contribution.meals)]] : []),
          [copy.spiritualWorks, formatCurrency(contribution.spiritualWorks)],
          [copy.extras, formatCurrency(contribution.extras)]
        ].map(([k, v]) => (
          <div key={k} className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
            <dt className="text-slate-600">{k}</dt>
            <dd className="font-semibold text-slate-900">{v}</dd>
          </div>
        ))}
        <div className="flex items-center justify-between rounded-2xl bg-slate-950 px-4 py-4 text-white">
          <dt className="font-medium">{copy.total}</dt>
          <dd className="text-xl font-semibold text-amber-300">{formatCurrency(contribution.total)}</dd>
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <dt className="flex items-center gap-2 text-slate-600">
            <span>{copy.cautionDeposit} ({Math.round(event.cautionDepositRate * 100)}%)</span>
            <InfoTooltip compact body={copy.paymentTooltip} title={copy.cautionDeposit} />
          </dt>
          <dd className="font-semibold text-slate-900">{formatCurrency(calculateEventCautionDeposit(event, contribution.total))}</dd>
        </div>
      </dl>
    </section>
  );
}
