import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isImeComposing } from '../src/ime.ts';

test('isImeComposing detects native isComposing and Chromium keyCode 229 reliably', () => {
  assert.equal(isImeComposing({ isComposing: true, keyCode: 13 }), true);
  assert.equal(isImeComposing({ isComposing: false, keyCode: 229 }), true);
  assert.equal(isImeComposing({ isComposing: false, keyCode: 13 }), false);

  assert.equal(
    isImeComposing({ keyCode: 13, nativeEvent: { isComposing: true, keyCode: 13 } }),
    true,
  );
  assert.equal(
    isImeComposing({ keyCode: 13, nativeEvent: { isComposing: false, keyCode: 229 } }),
    true,
  );
  assert.equal(
    isImeComposing({ keyCode: 229, nativeEvent: { isComposing: false, keyCode: 13 } }),
    true,
  );
  assert.equal(
    isImeComposing({ keyCode: 13, nativeEvent: { isComposing: false, keyCode: 13 } }),
    false,
  );
});
