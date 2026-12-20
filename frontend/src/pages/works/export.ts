import { formatIsoDatesInText } from '../../lib/dateFormat';
import type { SiteLocale } from '../../lib/siteLocale';
import type { Work } from '../../lib/works';
import type { XlsxCell } from '../../lib/xlsx';
import { numberLocaleBySite, type WorksCopy } from './copy';
import { todayDateValue, workQuota, workTypeDisplay } from './form';

/** The quantity as Excel would show it: two decimals, with the unit. */
function quantityText(quantity: number, unit: string, numberLocale: string) {
  return `${new Intl.NumberFormat(numberLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(quantity)} ${unit}`;
}

/** The day a record was approved definitively, as a spreadsheet date. */
export function dayOf(timestamp: Work['finalizedAt']): XlsxCell {
  return timestamp ? { date: todayDateValue(timestamp.toDate()) } : null;
}

/**
 * The selected records as spreadsheet rows ("Esporta in Excel", requester's note of
 * 2026-12-17), headed in the page's language. Amounts are numbers, so they add up in Excel;
 * the dates inside a batch's label are written as the page shows them.
 */
export function workExportRows(works: readonly Work[], copy: WorksCopy, locale: SiteLocale): XlsxCell[][] {
  const numberLocale = numberLocaleBySite[locale];
  const header = [
    copy.date,
    copy.church,
    copy.workType,
    copy.exportCalendar,
    copy.venue,
    copy.hymnal,
    copy.totalAttendees,
    copy.initiatedMixed,
    copy.whiteAttendees,
    copy.freePlaces,
    copy.sacramentItem,
    copy.contributionsCollected,
    copy.shareAmount,
    copy.minimumQuota,
    copy.quotaDue,
    copy.exportStatus,
    copy.finalized
  ];
  const rows = works.map((work): XlsxCell[] => {
    const quota = workQuota(work);
    const daime = work.externalSacrament
      ? copy.externalSacrament
      : work.sacraments.map(entry => [quantityText(entry.quantity, entry.unit, numberLocale), formatIsoDatesInText(entry.itemLabel, locale)].filter(Boolean).join(' · ')).join(' + ');
    return [
      { date: work.date },
      work.churchName || work.churchId,
      workTypeDisplay(work),
      work.officialCalendar ? copy.officialCalendar : copy.offCalendar,
      work.venueText,
      work.hymnalText,
      work.attendees.total,
      work.attendees.initiated,
      Math.max(0, work.attendees.total - work.attendees.initiated),
      quota?.freePlaces ? quota.freePlaces.applied : null,
      daime,
      work.externalSacrament ? null : { money: work.contributions.collected },
      quota ? { money: quota.share } : null,
      quota ? { money: quota.minimum } : null,
      quota ? { money: quota.owed } : null,
      work.reviewStatus === 'reviewed' ? copy.reviewed : copy.preApproved,
      dayOf(work.finalizedAt)
    ];
  });
  return [header, ...rows];
}
