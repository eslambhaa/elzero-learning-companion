import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseOptionText } from './release-option';

test('isolates mixed-language release labels and dates in native options', () => {
  assert.equal(
    releaseOptionText('الإصدار First', '22‏/11‏/2026'),
    '\u2068الإصدار First\u2069 · \u206822‏/11‏/2026\u2069',
  );
  assert.equal(
    releaseOptionText('First', 'Nov 22, 2026'),
    '\u2068First\u2069 · \u2068Nov 22, 2026\u2069',
  );
});
