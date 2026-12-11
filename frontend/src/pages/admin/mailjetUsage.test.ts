import { describe, expect, it } from 'vitest';

import { formatCount, usageMeter } from './mailjetUsage';

describe('usageMeter', () => {
  it('stays ok below 80% of the allowance', () => {
    expect(usageMeter(0, 200)).toEqual({ level: 'ok', percent: 0 });
    expect(usageMeter(3, 6000)).toEqual({ level: 'ok', percent: 0.1 });
    expect(usageMeter(159, 200)).toEqual({ level: 'ok', percent: 79.5 });
  });

  it('flags 80% and above as high, and the full allowance as full', () => {
    expect(usageMeter(160, 200)).toEqual({ level: 'high', percent: 80 });
    expect(usageMeter(200, 200)).toEqual({ level: 'full', percent: 100 });
  });

  it('caps the bar at 100% when the count passes the allowance', () => {
    expect(usageMeter(260, 200)).toEqual({ level: 'full', percent: 100 });
  });

  it('treats a missing allowance as full rather than dividing by zero', () => {
    expect(usageMeter(1, 0)).toEqual({ level: 'full', percent: 100 });
  });
});

describe('formatCount', () => {
  it('uses the site language thousands separator', () => {
    expect(formatCount(6000, 'en')).toBe('6,000');
    expect(formatCount(6000, 'it')).toBe('6.000');
    expect(formatCount(6000, 'pt')).toBe('6.000');
    expect(formatCount(1234567, 'es')).toBe('1.234.567');
  });

  it('leaves small numbers alone', () => {
    expect(formatCount(0, 'en')).toBe('0');
    expect(formatCount(200, 'it')).toBe('200');
  });
});
