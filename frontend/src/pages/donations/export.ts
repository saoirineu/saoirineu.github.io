import type { Donation } from '../../lib/donations';
import type { SacramentTransaction } from '../../lib/sacrament';
import type { SiteLocale } from '../../lib/siteLocale';
import type { XlsxCell } from '../../lib/xlsx';
import { dayOf } from '../works/export';
import type { DonationsCopy } from './copy';
import { describeTransfer } from './form';

/**
 * The selected donations as spreadsheet rows ("Esporta in Excel", requester's note of
 * 2026-12-17), headed in the page's language. Amounts are numbers, so they add up in Excel.
 */
export function donationExportRows(
  donations: readonly Donation[],
  args: {
    copy: DonationsCopy;
    locale: SiteLocale;
    numberLocale: string;
    transfersById: ReadonlyMap<string, SacramentTransaction>;
  }
): XlsxCell[][] {
  const { copy, locale, numberLocale, transfersById } = args;
  const header = [
    copy.date,
    copy.church,
    copy.amount,
    copy.reason,
    copy.referenceYear,
    copy.refunds,
    copy.recipient,
    copy.method,
    copy.exportReceipt,
    copy.exportStatus,
    copy.sentToTreasurer
  ];
  const rows = donations.map((donation): XlsxCell[] => [
    { date: donation.date },
    donation.churchName || donation.churchId,
    { money: donation.amount },
    copy.reasons[donation.reason],
    donation.reason === 'amazon' ? donation.referenceYear ?? null : null,
    donation.reason === 'transport'
      ? (donation.transportMovementIds ?? [])
        .map(id => {
          const transfer = transfersById.get(id);
          return transfer ? describeTransfer(transfer, locale, numberLocale) : id;
        })
        .join('; ')
      : null,
    donation.recipient,
    copy.methods[donation.method],
    donation.receiptName,
    donation.reviewStatus === 'reviewed' ? copy.reviewed : copy.preApproved,
    dayOf(donation.finalizedAt)
  ]);
  return [header, ...rows];
}
