import { basename, resolve } from 'node:path';

import { loadConfigFromFile } from 'vite';
import { expect, it } from 'vitest';

// Vite looks for vite.config.js before vite.config.ts: a compiled copy beside the .ts, which the
// build used to write, hides every later edit from `make serve`.
it('Vite reads its configuration from vite.config.ts', async () => {
  const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, undefined, resolve(import.meta.dirname, '..'));
  expect(basename(loaded?.path ?? '')).toBe('vite.config.ts');
});
