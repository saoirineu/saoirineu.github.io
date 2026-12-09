import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

import { formatDateTime } from '../../lib/dateFormat';
import type { SiteLocale } from '../../lib/siteLocale';
import { resendConfirmationEmail, type UnverifiedSignup } from '../../lib/users';
import {
  confirmationEmailView,
  resendFeedbackFromError,
  resendFeedbackFromResult,
  type ConfirmationEmailView,
  type ResendFeedback
} from './confirmationEmail';

const copyByLocale = {
  pt: {
    none: 'Nenhum email nosso registrado',
    sending: 'Enviando…',
    sent: (at: string) => `Enviado ${at}`,
    retrying: (attempts: number) => `Ainda não enviado: nosso servidor de email recusou ${attempts}×.`,
    nextTry: (at: string) => `Próxima tentativa: ${at}.`,
    nextTrySoon: 'Próxima tentativa em poucos minutos.',
    gaveUp: (attempts: number) => `Não enviado: desistimos após ${attempts} tentativas.`,
    cancelled: 'Cancelado',
    resend: 'Reenviar email',
    resending: 'Enviando…',
    feedback: {
      sent: (email: string, at: string) => `Email de confirmação enviado para ${email} em ${at}.`,
      queued: (email: string) => `Nosso servidor de email recusou agora o envio para ${email}. Ele é repetido automaticamente após 10, 20 e 30 minutos, depois a cada hora.`,
      alreadyVerified: 'Este endereço já está confirmado.',
      rateLimited: 'Muitos emails de confirmação para esta conta na última hora. Tente mais tarde.',
      linkThrottled: 'Os links foram pedidos rápido demais. Tente de novo em alguns minutos.',
      notFound: 'Esta conta não existe mais.',
      error: (detail: string) => `Não foi possível enviar o email: ${detail}`
    }
  },
  en: {
    none: 'No email of ours on record',
    sending: 'Sending…',
    sent: (at: string) => `Sent ${at}`,
    retrying: (attempts: number) => `Not sent yet: our mail server refused it ${attempts}×.`,
    nextTry: (at: string) => `Next try: ${at}.`,
    nextTrySoon: 'Next try within minutes.',
    gaveUp: (attempts: number) => `Not sent: gave up after ${attempts} attempts.`,
    cancelled: 'Cancelled',
    resend: 'Resend email',
    resending: 'Sending…',
    feedback: {
      sent: (email: string, at: string) => `Confirmation email sent to ${email} at ${at}.`,
      queued: (email: string) => `Our mail server refused the email to ${email} just now. It is retried automatically after 10, 20 and 30 minutes, then hourly.`,
      alreadyVerified: 'This address is already confirmed.',
      rateLimited: 'Too many confirmation emails for this account in the last hour. Try again later.',
      linkThrottled: 'Links were requested too quickly. Try again in a few minutes.',
      notFound: 'This account no longer exists.',
      error: (detail: string) => `Could not send the email: ${detail}`
    }
  },
  es: {
    none: 'Ningún correo nuestro registrado',
    sending: 'Enviando…',
    sent: (at: string) => `Enviado ${at}`,
    retrying: (attempts: number) => `Aún no enviado: nuestro servidor de correo lo rechazó ${attempts}×.`,
    nextTry: (at: string) => `Próximo intento: ${at}.`,
    nextTrySoon: 'Próximo intento en pocos minutos.',
    gaveUp: (attempts: number) => `No enviado: se abandonó tras ${attempts} intentos.`,
    cancelled: 'Cancelado',
    resend: 'Reenviar correo',
    resending: 'Enviando…',
    feedback: {
      sent: (email: string, at: string) => `Correo de confirmación enviado a ${email} el ${at}.`,
      queued: (email: string) => `Nuestro servidor de correo acaba de rechazar el envío a ${email}. Se reintenta automáticamente tras 10, 20 y 30 minutos, y luego cada hora.`,
      alreadyVerified: 'Esta dirección ya está confirmada.',
      rateLimited: 'Demasiados correos de confirmación para esta cuenta en la última hora. Inténtelo más tarde.',
      linkThrottled: 'Los enlaces se pidieron demasiado rápido. Inténtelo de nuevo en unos minutos.',
      notFound: 'Esta cuenta ya no existe.',
      error: (detail: string) => `No se pudo enviar el correo: ${detail}`
    }
  },
  it: {
    none: 'Nessuna nostra email registrata',
    sending: 'Invio in corso…',
    sent: (at: string) => `Inviata ${at}`,
    retrying: (attempts: number) => `Non ancora inviata: il nostro server di posta l'ha rifiutata ${attempts}×.`,
    nextTry: (at: string) => `Prossimo tentativo: ${at}.`,
    nextTrySoon: 'Prossimo tentativo entro pochi minuti.',
    gaveUp: (attempts: number) => `Non inviata: abbandonata dopo ${attempts} tentativi.`,
    cancelled: 'Annullata',
    resend: 'Reinvia email',
    resending: 'Invio in corso…',
    feedback: {
      sent: (email: string, at: string) => `Email di conferma inviata a ${email} il ${at}.`,
      queued: (email: string) => `Il nostro server di posta ha appena rifiutato l'invio a ${email}. Viene ritentato automaticamente dopo 10, 20 e 30 minuti, poi ogni ora.`,
      alreadyVerified: 'Questo indirizzo è già confermato.',
      rateLimited: 'Troppe email di conferma per questo account nell\'ultima ora. Riprova più tardi.',
      linkThrottled: 'I link sono stati richiesti troppo in fretta. Riprova tra qualche minuto.',
      notFound: 'Questo account non esiste più.',
      error: (detail: string) => `Impossibile inviare l'email: ${detail}`
    }
  }
} as const;

type Copy = (typeof copyByLocale)[SiteLocale];

const statusTone: Record<ConfirmationEmailView['kind'], string> = {
  none: 'text-slate-500',
  sending: 'text-slate-500',
  sent: 'text-emerald-700',
  retrying: 'text-amber-800',
  'gave-up': 'text-red-700',
  cancelled: 'text-slate-500'
};

function statusText(view: ConfirmationEmailView, copy: Copy, locale: SiteLocale) {
  const moment = (value: string) => formatDateTime(value, locale);
  switch (view.kind) {
    case 'none':
      return copy.none;
    case 'sending':
      return copy.sending;
    case 'sent':
      return copy.sent(view.at ? moment(view.at) : '').trim();
    case 'retrying':
      return `${copy.retrying(view.attempts)} ${view.nextAt ? copy.nextTry(moment(view.nextAt)) : copy.nextTrySoon}`;
    case 'gave-up':
      return copy.gaveUp(view.attempts);
    case 'cancelled':
      return copy.cancelled;
  }
}

function feedbackText(feedback: ResendFeedback, copy: Copy, locale: SiteLocale) {
  switch (feedback.kind) {
    case 'sent':
      return copy.feedback.sent(feedback.email, formatDateTime(feedback.at, locale));
    case 'queued':
      return copy.feedback.queued(feedback.email);
    case 'already-verified':
      return copy.feedback.alreadyVerified;
    case 'rate-limited':
      return copy.feedback.rateLimited;
    case 'link-throttled':
      return copy.feedback.linkThrottled;
    case 'not-found':
      return copy.feedback.notFound;
    case 'error':
      return copy.feedback.error(feedback.detail);
  }
}

const feedbackTone: Record<ResendFeedback['kind'], string> = {
  sent: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  queued: 'border-amber-200 bg-amber-50 text-amber-900',
  'already-verified': 'border-emerald-200 bg-emerald-50 text-emerald-800',
  'rate-limited': 'border-amber-200 bg-amber-50 text-amber-900',
  'link-throttled': 'border-amber-200 bg-amber-50 text-amber-900',
  'not-found': 'border-red-200 bg-red-50 text-red-700',
  error: 'border-red-200 bg-red-50 text-red-700'
};

/**
 * Whether our confirmation email reached the mail server, with a button to send a fresh
 * link. `now` is when the list was fetched, so a pending email past its expiry reads as
 * given up.
 */
export function ConfirmationEmailStatus({
  account,
  locale,
  now,
  layout,
  onResent
}: {
  account: UnverifiedSignup;
  locale: SiteLocale;
  now: number;
  layout: 'card' | 'table';
  onResent: () => void;
}) {
  const copy = copyByLocale[locale];
  const [feedback, setFeedback] = useState<ResendFeedback | null>(null);

  const resendMutation = useMutation({
    mutationFn: () => resendConfirmationEmail(account.uid),
    onMutate: () => setFeedback(null),
    onSuccess: result => {
      setFeedback(resendFeedbackFromResult(result, new Date().toISOString()));
      onResent();
    },
    onError: error => setFeedback(resendFeedbackFromError(error))
  });

  const view = confirmationEmailView(account.confirmationEmail, now);
  const lastError = view.kind === 'retrying' || view.kind === 'gave-up' ? view.error : null;

  return (
    <div className="space-y-2">
      <p className={`text-xs ${statusTone[view.kind]}`} title={lastError ?? undefined}>
        {statusText(view, copy, locale)}
      </p>
      <button
        type="button"
        className={`rounded-lg border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 ${layout === 'card' ? 'px-3 py-2 text-sm' : 'px-2 py-1 text-xs'}`}
        disabled={resendMutation.isPending}
        onClick={() => resendMutation.mutate()}
      >
        {resendMutation.isPending ? copy.resending : copy.resend}
      </button>
      {feedback ? (
        <p role="status" className={`rounded-lg border px-2 py-1 text-xs ${feedbackTone[feedback.kind]}`}>
          {feedbackText(feedback, copy, locale)}
        </p>
      ) : null}
    </div>
  );
}
