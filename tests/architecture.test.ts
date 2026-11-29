import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

it('keeps feature imports within the allowed layers', () => {
  const output = execFileSync(process.execPath, [resolve('scripts/check-boundaries.mjs')], {
    encoding: 'utf8',
  });
  expect(output).toContain('Architecture boundaries valid');
});
