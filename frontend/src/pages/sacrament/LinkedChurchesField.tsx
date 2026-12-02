import { ChurchChecklist } from '../../components/ChurchChecklist';
import { InfoTooltip } from '../../components/InfoTooltip';
import type { ChurchInfo } from '../../lib/works';
import type { Copy } from './copy';
import { churchLinkOptions, linkedChurchNames } from './form';

/**
 * The churches a stock serves, folded by default: the registry lists every church, and a
 * stock usually serves a few. Folded, it still shows how many are linked and which.
 */
export function LinkedChurchesField({
  copy,
  churches,
  selected,
  onChange,
}: {
  copy: Copy;
  churches: ChurchInfo[];
  selected: string[];
  onChange: (churchIds: string[]) => void;
}) {
  const names = linkedChurchNames(selected, churches);

  return (
    <div>
      <div className="mb-0.5 flex items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">{copy.linkedChurch}</span>
        <InfoTooltip compact title={copy.linkedChurch} body={copy.linkedChurchInfo} />
      </div>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-600">{selected.length}</span>
          <span className={`min-w-0 flex-1 truncate ${names.length ? '' : 'text-slate-400'}`}>
            {names.length ? names.join(', ') : copy.noLinkedChurch}
          </span>
          <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180">
            <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="mt-2">
          <ChurchChecklist churches={churchLinkOptions(churches)} selected={selected} onChange={onChange} />
        </div>
      </details>
    </div>
  );
}
