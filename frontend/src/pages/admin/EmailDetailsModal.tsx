import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { formatDateTime } from '../../lib/dateFormat';
import { fetchMailDeliveryLog, type MailQueueSummary } from '../../lib/mailUsage';
import type { SiteLocale } from '../../lib/siteLocale';
import { formatCount, mailEventLabel, mailEventReason, type MailEventLabel } from './emailHealth';

type QueueKey = Exclude<keyof MailQueueSummary, 'recipients'>;
type RouteKey = keyof MailQueueSummary['recipients'];

type Copy = {
  title: string;
  intro: string;
  close: string;
  loading: string;
  error: string;
  updated: (at: string) => string;
  queueTitle: string;
  queue: Record<QueueKey, string>;
  routesTitle: string;
  routes: Record<RouteKey, string>;
  eventsTitle: string;
  eventsEmpty: string;
  eventsNote: string;
  labels: Record<MailEventLabel, string>;
  meaning: Record<MailEventLabel, string>;
  resent: { relay: string; failed: string };
  unknownKind: string;
  kinds: Record<string, string>;
};

const copyByLocale: Record<SiteLocale, Copy> = {
  pt: {
    title: 'Emails: detalhes',
    intro: 'O que o portal fez com os emails dos últimos 30 dias e o que o Mailjet relatou.',
    close: 'Fechar',
    loading: 'Carregando…',
    error: 'Não foi possível carregar os detalhes agora.',
    updated: at => `Atualizado ${at}`,
    queueTitle: 'No portal, últimos 30 dias',
    queue: {
      emails: 'Emails postos na fila',
      sent: 'Enviados',
      waiting: 'Aguardando nova tentativa',
      failed: 'Não enviados (expiraram)',
      cancelled: 'Cancelados por não serem mais necessários'
    },
    routesTitle: 'Destinatários alcançados',
    routes: {
      mailjet: 'pelo Mailjet',
      relay: 'pelo servidor do santodaime.it',
      untracked: 'antes de 11/dez (caminho não registrado)'
    },
    eventsTitle: 'Problemas relatados pelo Mailjet',
    eventsEmpty: 'Nenhum problema relatado.',
    eventsNote: 'O Gmail não avisa quando um email vai para o spam nem quando é denunciado: esses relatos vêm do Outlook, do Yahoo e de outros provedores.',
    labels: {
      hardBounce: 'Endereço inexistente',
      softBounce: 'Devolvido (temporário)',
      blocked: 'Bloqueado pelo Mailjet',
      spam: 'Marcado como spam',
      unsub: 'Cancelou a inscrição'
    },
    meaning: {
      hardBounce: 'Corrija o endereço da pessoa: o Mailjet não escreverá mais para ele.',
      softBounce: 'Caixa cheia ou servidor inacessível: o Mailjet tentou de novo.',
      blocked: 'O Mailjet não envia para este endereço, que antes foi devolvido ou marcou spam.',
      spam: 'A pessoa clicou em «Denunciar spam».',
      unsub: 'A pessoa clicou em «Cancelar inscrição»: o Mailjet pode não escrever mais para ela.'
    },
    resent: {
      relay: 'Reenviado pelo servidor do santodaime.it.',
      failed: 'O reenvio pelo servidor do santodaime.it falhou.'
    },
    unknownKind: 'Email não identificado',
    kinds: {
      verification: 'Confirmação de email',
      'user-approved': 'Inscrição aprovada',
      'user-needs-info': 'Inscrição a revisar',
      'approval-pending': 'Nova inscrição (aviso aos admins)',
      'registration-approved': 'Inscrição no evento aprovada',
      'leader-review': 'Pedido ao dirigente',
      'leader-self-nominated': 'Inscrição sem igreja de referência',
      'applicant-outcome': 'Resultado da inscrição no evento',
      'payment-review': 'Verificação do pagamento',
      'transfer-confirmation': 'Transferência de Sacramento',
      'treasurer-approval': 'Doação ao tesoureiro'
    }
  },
  en: {
    title: 'Email: details',
    intro: 'What the portal did with the emails of the last 30 days, and what Mailjet reported.',
    close: 'Close',
    loading: 'Loading…',
    error: 'Could not load the details right now.',
    updated: at => `Updated ${at}`,
    queueTitle: 'In the portal, last 30 days',
    queue: {
      emails: 'Emails queued',
      sent: 'Sent',
      waiting: 'Waiting for another try',
      failed: 'Not sent (expired)',
      cancelled: 'Cancelled as no longer needed'
    },
    routesTitle: 'Recipients reached',
    routes: {
      mailjet: 'through Mailjet',
      relay: "through santodaime.it's server",
      untracked: 'before Dec 11 (route not recorded)'
    },
    eventsTitle: 'Problems reported by Mailjet',
    eventsEmpty: 'No problems reported.',
    eventsNote: 'Gmail does not say when an email lands in spam or is reported: these reports come from Outlook, Yahoo and other providers.',
    labels: {
      hardBounce: "Address doesn't exist",
      softBounce: 'Bounced (temporary)',
      blocked: 'Blocked by Mailjet',
      spam: 'Reported as spam',
      unsub: 'Unsubscribed'
    },
    meaning: {
      hardBounce: "Fix the person's address: Mailjet will not write to it again.",
      softBounce: 'Mailbox full or server unreachable: Mailjet tried again.',
      blocked: 'Mailjet will not send to this address, which bounced or reported spam before.',
      spam: 'The person clicked "Report spam".',
      unsub: 'The person clicked "Unsubscribe": Mailjet may stop writing to them.'
    },
    resent: {
      relay: "Sent again through santodaime.it's server.",
      failed: "Sending again through santodaime.it's server failed."
    },
    unknownKind: 'Unidentified email',
    kinds: {
      verification: 'Email confirmation',
      'user-approved': 'Membership approved',
      'user-needs-info': 'Membership needs revision',
      'approval-pending': 'New registration (admin notice)',
      'registration-approved': 'Event registration approved',
      'leader-review': 'Leader review request',
      'leader-self-nominated': 'Registration without a reference church',
      'applicant-outcome': 'Event registration outcome',
      'payment-review': 'Payment verification',
      'transfer-confirmation': 'Sacrament transfer',
      'treasurer-approval': 'Donation sent to the treasurer'
    }
  },
  es: {
    title: 'Correos: detalles',
    intro: 'Qué hizo el portal con los correos de los últimos 30 días y qué informó Mailjet.',
    close: 'Cerrar',
    loading: 'Cargando…',
    error: 'No se pudieron cargar los detalles ahora.',
    updated: at => `Actualizado ${at}`,
    queueTitle: 'En el portal, últimos 30 días',
    queue: {
      emails: 'Correos puestos en cola',
      sent: 'Enviados',
      waiting: 'Esperando otro intento',
      failed: 'No enviados (caducados)',
      cancelled: 'Cancelados por ya no ser necesarios'
    },
    routesTitle: 'Destinatarios alcanzados',
    routes: {
      mailjet: 'por Mailjet',
      relay: 'por el servidor de santodaime.it',
      untracked: 'antes del 11/dic (ruta no registrada)'
    },
    eventsTitle: 'Problemas informados por Mailjet',
    eventsEmpty: 'Ningún problema informado.',
    eventsNote: 'Gmail no avisa cuando un correo va a spam ni cuando se denuncia: estos informes vienen de Outlook, Yahoo y otros proveedores.',
    labels: {
      hardBounce: 'Dirección inexistente',
      softBounce: 'Rebote temporal',
      blocked: 'Bloqueado por Mailjet',
      spam: 'Marcado como spam',
      unsub: 'Se dio de baja'
    },
    meaning: {
      hardBounce: 'Corrige la dirección de la persona: Mailjet no volverá a escribirle.',
      softBounce: 'Buzón lleno o servidor inaccesible: Mailjet lo volvió a intentar.',
      blocked: 'Mailjet no envía a esta dirección, que antes rebotó o marcó spam.',
      spam: 'La persona hizo clic en «Denunciar spam».',
      unsub: 'La persona hizo clic en «Darse de baja»: Mailjet puede dejar de escribirle.'
    },
    resent: {
      relay: 'Reenviado por el servidor de santodaime.it.',
      failed: 'Falló el reenvío por el servidor de santodaime.it.'
    },
    unknownKind: 'Correo no identificado',
    kinds: {
      verification: 'Confirmación de correo',
      'user-approved': 'Inscripción aprobada',
      'user-needs-info': 'Inscripción por revisar',
      'approval-pending': 'Nueva inscripción (aviso a los admins)',
      'registration-approved': 'Inscripción al evento aprobada',
      'leader-review': 'Solicitud al dirigente',
      'leader-self-nominated': 'Inscripción sin iglesia de referencia',
      'applicant-outcome': 'Resultado de la inscripción al evento',
      'payment-review': 'Verificación del pago',
      'transfer-confirmation': 'Transferencia de Sacramento',
      'treasurer-approval': 'Donación enviada al tesorero'
    }
  },
  it: {
    title: 'Email: dettagli',
    intro: 'Cosa ha fatto il portale con le email degli ultimi 30 giorni e cosa ha segnalato Mailjet.',
    close: 'Chiudi',
    loading: 'Caricamento…',
    error: 'Impossibile caricare ora i dettagli.',
    updated: at => `Aggiornato ${at}`,
    queueTitle: 'Nel portale, ultimi 30 giorni',
    queue: {
      emails: 'Email messe in coda',
      sent: 'Inviate',
      waiting: 'In attesa di un nuovo tentativo',
      failed: 'Non inviate (scadute)',
      cancelled: 'Annullate perché non più necessarie'
    },
    routesTitle: 'Destinatari raggiunti',
    routes: {
      mailjet: 'tramite Mailjet',
      relay: 'tramite il server di santodaime.it',
      untracked: "prima dell'11/dic (percorso non registrato)"
    },
    eventsTitle: 'Problemi segnalati da Mailjet',
    eventsEmpty: 'Nessun problema segnalato.',
    eventsNote: "Gmail non avvisa quando un'email finisce nello spam né quando viene segnalata: queste segnalazioni arrivano da Outlook, Yahoo e altri provider.",
    labels: {
      hardBounce: 'Indirizzo inesistente',
      softBounce: 'Rimbalzo temporaneo',
      blocked: 'Bloccata da Mailjet',
      spam: 'Segnalata come spam',
      unsub: 'Disiscrizione'
    },
    meaning: {
      hardBounce: "Correggi l'indirizzo della persona: Mailjet non scriverà più a quell'indirizzo.",
      softBounce: 'Casella piena o server irraggiungibile: Mailjet ha riprovato.',
      blocked: 'Mailjet non invia a questo indirizzo, che in passato è rimbalzato o ha segnalato spam.',
      spam: 'La persona ha cliccato «Segnala spam».',
      unsub: 'La persona ha cliccato «Annulla iscrizione»: Mailjet potrebbe non scriverle più.'
    },
    resent: {
      relay: 'Reinviata tramite il server di santodaime.it.',
      failed: 'Reinvio tramite il server di santodaime.it non riuscito.'
    },
    unknownKind: 'Email non identificata',
    kinds: {
      verification: 'Conferma email',
      'user-approved': 'Iscrizione approvata',
      'user-needs-info': 'Iscrizione da rivedere',
      'approval-pending': 'Nuova iscrizione (avviso agli admin)',
      'registration-approved': "Registrazione all'evento approvata",
      'leader-review': 'Richiesta al dirigente',
      'leader-self-nominated': 'Registrazione senza chiesa di riferimento',
      'applicant-outcome': "Esito della registrazione all'evento",
      'payment-review': 'Verifica del pagamento',
      'transfer-confirmation': 'Trasferimento di Sacramento',
      'treasurer-approval': 'Donazione inviata al tesoriere'
    }
  }
};

const QUEUE_ORDER: QueueKey[] = ['emails', 'sent', 'waiting', 'failed', 'cancelled'];
const ROUTE_ORDER: RouteKey[] = ['mailjet', 'relay', 'untracked'];

const labelClass: Record<MailEventLabel, string> = {
  hardBounce: 'bg-red-100 text-red-800',
  softBounce: 'bg-amber-100 text-amber-900',
  blocked: 'bg-red-100 text-red-800',
  spam: 'bg-red-100 text-red-800',
  unsub: 'bg-slate-200 text-slate-800'
};

/** The queue's last 30 days and Mailjet's latest delivery problem reports. */
export function EmailDetailsModal({ locale, onClose }: { locale: SiteLocale; onClose: () => void }) {
  const copy = copyByLocale[locale];
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  // Captured while rendering, before focus moves into the dialog, so it can be given back.
  const [returnFocusTo] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const logQuery = useQuery({ queryKey: ['mailDeliveryLog'], queryFn: fetchMailDeliveryLog, staleTime: 30_000, retry: 1 });
  const log = logQuery.data;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      } else if (event.key === 'Tab') {
        // Close is the dialog's only control: keep keyboard focus from wandering behind it.
        event.preventDefault();
        closeRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      returnFocusTo?.focus();
    };
  }, [returnFocusTo]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-10"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-slate-900">{copy.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{copy.intro}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
          >
            {copy.close}
          </button>
        </div>

        <div className="space-y-5 px-6 py-4">
          {logQuery.isLoading ? <p className="text-sm text-slate-600">{copy.loading}</p> : null}
          {logQuery.isError ? <p className="text-sm text-red-700">{copy.error}</p> : null}

          {log ? (
            <>
              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{copy.queueTitle}</h3>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {QUEUE_ORDER.map(key => (
                    <div key={key} className="flex items-baseline justify-between gap-3">
                      <dt className="text-slate-600">{copy.queue[key]}</dt>
                      <dd className={`font-medium tabular-nums ${key === 'failed' && log.queue.failed ? 'text-red-700' : key === 'waiting' && log.queue.waiting ? 'text-amber-700' : 'text-slate-800'}`}>
                        {formatCount(log.queue[key], locale)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <h3 className="pt-2 text-xs font-medium uppercase tracking-wide text-slate-500">{copy.routesTitle}</h3>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  {ROUTE_ORDER.filter(key => key !== 'untracked' || log.queue.recipients.untracked).map(key => (
                    <div key={key} className="flex items-baseline justify-between gap-3">
                      <dt className="text-slate-600">{copy.routes[key]}</dt>
                      <dd className="font-medium tabular-nums text-slate-800">{formatCount(log.queue.recipients[key], locale)}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{copy.eventsTitle}</h3>
                {log.events.length === 0 ? <p className="text-sm text-slate-600">{copy.eventsEmpty}</p> : null}
                <ul className="space-y-2">
                  {log.events.map(event => {
                    const label = mailEventLabel(event);
                    if (!label) return null;
                    const reason = mailEventReason(event);
                    return (
                      <li key={event.id} className="space-y-1 rounded-lg border border-slate-200 p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${labelClass[label]}`}>
                            {copy.labels[label]}
                          </span>
                          <span className="break-all font-medium text-slate-900">{event.email}</span>
                          {event.at ? <span className="text-xs text-slate-500">{formatDateTime(event.at, locale)}</span> : null}
                        </div>
                        <div className="text-slate-600">{event.kind ? copy.kinds[event.kind] ?? event.kind : copy.unknownKind}</div>
                        <div className="text-slate-700">{copy.meaning[label]}</div>
                        {reason ? <div className="text-xs text-slate-500">Mailjet: {reason}</div> : null}
                        {event.resent ? (
                          <div className={`text-xs ${event.resent === 'relay' ? 'text-emerald-700' : 'text-red-700'}`}>{copy.resent[event.resent]}</div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs text-slate-500">{copy.eventsNote}</p>
              </section>

              <p className="text-xs text-slate-500">{copy.updated(formatDateTime(log.fetchedAt, locale))}</p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
