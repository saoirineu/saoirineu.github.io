// The closing lines of every portal email, whatever route carries it.

/**
 * Asks people to add the sender to their contacts and to rescue the email from spam:
 * for Gmail, those are the strongest signals that the portal's mail is wanted. One
 * line per language, in the same order as the email bodies (it, pt, es, en).
 */
export const DELIVERY_FOOTER = [
  '────────────────────────────────',
  'Per ricevere sempre le nostre email, aggiungi info@santodaime.it ai tuoi contatti. Se questa email è finita nello spam, segnalala come «Non è spam».',
  'Para receber sempre os nossos e-mails, adicione info@santodaime.it aos seus contactos. Se este e-mail foi parar ao spam, marque-o como «Não é spam».',
  'Para recibir siempre nuestros correos, añade info@santodaime.it a tus contactos. Si este correo llegó a la carpeta de spam, márcalo como «No es spam».',
  'To make sure you receive our emails, add info@santodaime.it to your contacts. If this email landed in spam, mark it as "Not spam".',
].join('\n');

/** The body with the footer after it, added once even if the body already carries it. */
export function withDeliveryFooter(text: string): string {
  if (text.includes(DELIVERY_FOOTER)) return text;
  return `${text.replace(/\s+$/, '')}\n\n${DELIVERY_FOOTER}\n`;
}
