import { useId } from 'react';

import { InfoTooltip } from '../../components/InfoTooltip';
import { STOCK_SCOPES, type StockScope } from '../../lib/sacrament';
import type { Copy } from './copy';
import { stockScopeLabel } from './form';

/**
 * Local or European, nothing else (local by default): a transfer from a European stock to a
 * local one carries a transport refund and emails the local church's leader.
 */
export function StockScopeField({
  copy,
  value,
  onChange,
}: {
  copy: Copy;
  value: StockScope;
  onChange: (scope: StockScope) => void;
}) {
  // Each form gets its own radio group, so two open forms never share a selection.
  const name = useId();
  return (
    <div>
      <div className="mb-0.5 flex items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">{copy.stockScope}</span>
        <InfoTooltip compact title={copy.stockScope} body={copy.stockScopeInfo} />
      </div>
      <div role="radiogroup" aria-label={copy.stockScope} className="flex flex-wrap gap-x-4 gap-y-1 py-1.5 text-sm text-slate-700">
        {STOCK_SCOPES.map(scope => (
          <label key={scope} className="inline-flex items-center gap-2">
            <input
              type="radio"
              name={name}
              className="h-4 w-4 border-slate-300 text-slate-900"
              checked={value === scope}
              onChange={() => onChange(scope)}
            />
            {stockScopeLabel(copy, scope)}
          </label>
        ))}
      </div>
    </div>
  );
}
