// The confirmation emailed to a local church's leader when the custodians transfer
// Daime from a European stock to a local one (requester's note, 2026-12-11): the date,
// both stocks, the type of Sacrament, the quantity and the new batch's reference.
//
// onSacramentTransferEntry reads the documents and sends; the decisions and the text
// live here, pure, so they are testable without Firestore.

type Data = Record<string, unknown> | undefined;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0) : [];
}

/**
 * Every stock is European or local; one saved before 2026-12-11 without a scope is local,
 * as the portal (stockScopeOf in frontend/src/lib/sacrament.ts) and the rules read it.
 */
function stockScope(stock: Data): 'european' | 'local' {
  return asRecord(stock).scope === 'european' ? 'european' : 'local';
}

export type TransferConfirmationPlan =
  | { send: true; churchId: string }
  | { send: false; reason: 'not-a-transfer' | 'not-european-to-local' | 'no-church' };

/**
 * Whether a new movement is the entry of a transfer from a European stock to a local one,
 * and whose leader to tell: the church charged for the transport (the custodian picks it
 * when the stock serves several), or else the destination stock's only church.
 */
export function planTransferConfirmation(args: {
  entry: Data;
  exit: Data;
  sourceStock: Data;
  destinationStock: Data;
}): TransferConfirmationPlan {
  const entry = asRecord(args.entry);
  if (entry.type !== 'entry' || !text(entry.transferExitId)) return { send: false, reason: 'not-a-transfer' };
  // A stock without a scope is local, but a destination that no longer exists is no stock at all.
  if (stockScope(args.sourceStock) !== 'european' || !args.destinationStock || stockScope(args.destinationStock) !== 'local') {
    return { send: false, reason: 'not-european-to-local' };
  }
  const served = stringList(asRecord(args.destinationStock).churchIds);
  const charged = text(asRecord(asRecord(args.exit).reimbursement).churchId);
  const churchId = charged || (served.length === 1 ? served[0] : '');
  return churchId ? { send: true, churchId } : { send: false, reason: 'no-church' };
}

/**
 * Where the confirmation goes: the leader's email on the church's record, or else the
 * church's own email (requester's note, 2026-12-14). The transfer form
 * (transferMailRecipient in frontend/src/pages/sacrament/transfer.ts) names the same address.
 */
export function transferRecipient(church: Data): { email: string; to: 'leader' | 'church' } | null {
  const data = asRecord(church);
  const leader = text(data.leaderEmail);
  if (leader) return { email: leader, to: 'leader' };
  const own = text(data.churchEmail);
  return own ? { email: own, to: 'church' } : null;
}

// ─── the email ────────────────────────────────────────────────────────────────

type Locale = 'it' | 'pt' | 'es' | 'en';

const MONTHS: Record<Locale, string[]> = {
  it: ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'],
  pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
};

const NUMBER_LOCALE: Record<Locale, string> = { it: 'it-IT', pt: 'pt-PT', es: 'es-ES', en: 'en-GB' };

/** As the portal writes dates: 17/set/2026, or Sep/17/2026 in English. */
export function formatMailDate(value: string, locale: Locale): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  const [, year, month, day] = match;
  const name = MONTHS[locale][Number(month) - 1];
  if (!name) return value;
  return locale === 'en' ? `${name}/${day}/${year}` : `${day}/${name}/${year}`;
}

function formatQuantity(quantity: number, unit: string, locale: Locale) {
  const number = new Intl.NumberFormat(NUMBER_LOCALE[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(quantity);
  return `${number} ${unit}`;
}

function formatEuro(amount: number, locale: Locale) {
  return new Intl.NumberFormat(NUMBER_LOCALE[locale], { style: 'currency', currency: 'EUR' }).format(amount);
}

export type TransferMailDetails = {
  portalName: string;
  portalDescription: string;
  sacramentUrl: string;
  leaderName: string;
  churchName: string;
  date: string;
  sourceStockName: string;
  destinationStockName: string;
  batchId: string;
  batch: Data;
  quantity: number;
  unit: 'L' | 'kg';
  refund?: { amount: number; churchName: string };
};

/** The new batch's details, from the batch document the transfer created. */
function sacramentType(batch: Data, locale: Locale) {
  const data = asRecord(batch);
  const gel = data.form === 'gel';
  const form = gel ? 'gel' : { it: 'liquido', pt: 'líquido', es: 'líquido', en: 'liquid' }[locale];
  const degree = text(data.degree);
  const main = [degree ? `${degree}° grau` : '', gel ? '' : text(data.concentration), form].filter(Boolean).join(' · ');

  const origin = text(data.originChurchName);
  const from = text(data.feitioDate);
  const to = text(data.feitioDateEnd);
  const feitio = from ? (to && to !== from ? `${formatMailDate(from, locale)}–${formatMailDate(to, locale)}` : formatMailDate(from, locale)) : '';
  // "Casa de Feitio" and "feitio" are the Portuguese terms every language of the portal uses.
  const details = [origin ? `Casa de Feitio ${origin}` : '', feitio ? `feitio ${feitio}` : ''].filter(Boolean).join(', ');
  return details ? `${main} (${details})` : main;
}

const COPY: Record<Locale, {
  hello: string;
  intro: (stock: string, church: string) => string;
  date: string;
  source: string;
  destination: string;
  type: string;
  quantity: string;
  batch: string;
  refund: (church: string) => string;
  portal: string;
}> = {
  it: {
    hello: 'Ciao',
    intro: (stock, church) => `i custodi hanno trasferito del Sacramento alla scorta ${stock}, che serve la chiesa ${church}. Nella scorta di destinazione è stato creato questo lotto:`,
    date: 'Data',
    source: 'Scorta di partenza',
    destination: 'Scorta di destinazione',
    type: 'Tipo di Sacramento',
    quantity: 'Quantità',
    batch: 'Riferimento del nuovo lotto',
    refund: church => `Rimborso delle spese di trasporto a carico di ${church}`,
    portal: 'Nel portale, area Sacramento:'
  },
  pt: {
    hello: 'Olá',
    intro: (stock, church) => `os custódios transferiram Sacramento para o estoque ${stock}, que serve a igreja ${church}. No estoque de destino foi criado este lote:`,
    date: 'Data',
    source: 'Estoque de origem',
    destination: 'Estoque de destino',
    type: 'Tipo de Sacramento',
    quantity: 'Quantidade',
    batch: 'Referência do novo lote',
    refund: church => `Reembolso das despesas de transporte a cargo de ${church}`,
    portal: 'No portal, área Sacramento:'
  },
  es: {
    hello: 'Hola',
    intro: (stock, church) => `los custodios han transferido Sacramento al stock ${stock}, que sirve a la iglesia ${church}. En el stock de destino se ha creado este lote:`,
    date: 'Fecha',
    source: 'Stock de origen',
    destination: 'Stock de destino',
    type: 'Tipo de Sacramento',
    quantity: 'Cantidad',
    batch: 'Referencia del nuevo lote',
    refund: church => `Reembolso de los gastos de transporte a cargo de ${church}`,
    portal: 'En el portal, área Sacramento:'
  },
  en: {
    hello: 'Hello',
    intro: (stock, church) => `the custodians have transferred Sacrament to the ${stock} stock, which serves ${church}. This batch was created in the destination stock:`,
    date: 'Date',
    source: 'From stock',
    destination: 'To stock',
    type: 'Type of Sacrament',
    quantity: 'Quantity',
    batch: 'New batch reference',
    refund: church => `Transport costs refunded by ${church}`,
    portal: 'In the portal, Sacrament area:'
  }
};

function section(details: TransferMailDetails, locale: Locale): string[] {
  const copy = COPY[locale];
  const name = details.leaderName ? ` ${details.leaderName}` : '';
  return [
    `${copy.hello}${name},`,
    '',
    copy.intro(details.destinationStockName, details.churchName),
    '',
    `${copy.date}: ${formatMailDate(details.date, locale)}`,
    `${copy.source}: ${details.sourceStockName}`,
    `${copy.destination}: ${details.destinationStockName}`,
    `${copy.type}: ${sacramentType(details.batch, locale)}`,
    `${copy.quantity}: ${formatQuantity(details.quantity, details.unit, locale)}`,
    `${copy.batch}: ${details.batchId}`,
    ...(details.refund ? [`${copy.refund(details.refund.churchName)}: ${formatEuro(details.refund.amount, locale)}`] : []),
    '',
    copy.portal,
    details.sacramentUrl
  ];
}

const RULE = '────────────────────────────────';

/** Italian first, then pt, es, en: the order every multilingual portal email uses. */
export function buildTransferConfirmationMail(details: TransferMailDetails): { subject: string; text: string } {
  const lines = [details.portalName, details.portalDescription];
  for (const locale of ['it', 'pt', 'es', 'en'] as const) {
    lines.push('', RULE, ...section(details, locale));
  }
  return {
    subject: `Sacrament transfer: ${details.sourceStockName} → ${details.destinationStockName} — ${details.portalName}`,
    text: lines.join('\n')
  };
}
