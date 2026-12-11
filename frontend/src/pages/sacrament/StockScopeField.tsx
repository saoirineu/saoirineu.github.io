import { InfoTooltip } from '../../components/InfoTooltip';
import { STOCK_SCOPES, type StockScope } from '../../lib/sacrament';
import type { Copy } from './copy';
import { inputCls, stockScopeLabel } from './form';

/** European or local: a transfer from a European stock to a local one carries a transport refund. */
export function StockScopeField({
  copy,
  value,
  onChange,
}: {
  copy: Copy;
  value: StockScope | '';
  onChange: (scope: StockScope | '') => void;
}) {
  return (
    <div>
      <div className="mb-0.5 flex items-center gap-1.5">
        <span className="text-xs font-medium text-slate-500">{copy.stockScope}</span>
        <InfoTooltip compact title={copy.stockScope} body={copy.stockScopeInfo} />
      </div>
      <select
        aria-label={copy.stockScope}
        className={inputCls('w-full')}
        value={value}
        onChange={e => onChange(e.target.value as StockScope | '')}
      >
        <option value="">{copy.scopeUnset}</option>
        {STOCK_SCOPES.map(scope => (
          <option key={scope} value={scope}>{stockScopeLabel(copy, scope)}</option>
        ))}
      </select>
    </div>
  );
}
