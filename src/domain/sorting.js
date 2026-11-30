import { DomainError } from './errors.js';

// Merge sort: O(n log n). Returns a new array and never changes the input.
export function mergeSort(items, compare) {
  if (!Array.isArray(items) || typeof compare !== 'function') {
    throw new DomainError('VALIDATION', 'mergeSort needs an array and a compare function');
  }
  if (items.length <= 1) return [...items];

  const middle = Math.floor(items.length / 2);
  const left = mergeSort(items.slice(0, middle), compare);
  const right = mergeSort(items.slice(middle), compare);
  return merge(left, right, compare);
}

// Combines two sorted arrays into one sorted array.
function merge(left, right, compare) {
  const result = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    // On a tie (0) we take from the left first. This makes the sort stable.
    if (compare(left[i], right[j]) <= 0) {
      result.push(left[i]);
      i += 1;
    } else {
      result.push(right[j]);
      j += 1;
    }
  }
  // One side is used up, so add whatever remains of the other.
  return result.concat(left.slice(i), right.slice(j));
}