import test from 'node:test';
import assert from 'node:assert/strict';

import { validateCreateMaterial } from '../src/materialValidation.js';

test('body null menghasilkan VALIDATION_ERROR 422', () => {
  assert.throws(
    () => validateCreateMaterial(null),
    (err) => {
      assert.equal(err.status, 422);
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.ok(err.fields?.title);
      return true;
    },
  );
});

test('body array menghasilkan VALIDATION_ERROR 422', () => {
  assert.throws(
    () => validateCreateMaterial([]),
    (err) => {
      assert.equal(err.status, 422);
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.ok(err.fields?.title);
      return true;
    },
  );
});

test('elemen link null menghasilkan VALIDATION_ERROR 422', () => {
  assert.throws(
    () => validateCreateMaterial({
      title: 'Materi valid',
      links: [null],
    }),
    (err) => {
      assert.equal(err.status, 422);
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.ok(err.fields?.links);
      return true;
    },
  );
});
