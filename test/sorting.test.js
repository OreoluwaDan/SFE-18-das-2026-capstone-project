import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSort } from '../src/domain/sorting.js';

const byNumber = (a, b) => a - b;

describe('mergeSort', () => {
  test('sorts into a new array and leaves the original unchanged', () => {
    const input = [5, 2, 9, 1, 2];
    const result = mergeSort(input, byNumber);
    assert.deepEqual(result, [1, 2, 2, 5, 9]);
    assert.deepEqual(input, [5, 2, 9, 1, 2]);
    assert.notEqual(result, input);
  });

  test('is stable: equal items keep their original order', () => {
    const input = [
      { name: 'a', score: 2 },
      { name: 'b', score: 1 },
      { name: 'c', score: 2 },
      { name: 'd', score: 1 },
    ];
    const result = mergeSort(input, (a, b) => a.score - b.score);
    assert.deepEqual(result.map((item) => item.name), ['b', 'd', 'a', 'c']);
  });

  test('handles empty and one-item lists', () => {
    const one = [1];
    assert.deepEqual(mergeSort([], byNumber), []);
    assert.deepEqual(mergeSort(one, byNumber), [1]);
    assert.notEqual(mergeSort(one, byNumber), one);
  });

  test('rejects bad arguments with VALIDATION', () => {
    assert.throws(() => mergeSort('abc', byNumber), { code: 'VALIDATION' });
    assert.throws(() => mergeSort([1, 2]), { code: 'VALIDATION' });
  });
});