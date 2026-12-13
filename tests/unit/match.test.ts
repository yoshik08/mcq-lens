import { describe, expect, it } from 'vitest';
import { matchAnswer } from '@/utils/match';

const opts = ['Berlin', 'Paris', 'Rome', 'Madrid'];

describe('matchAnswer', () => {
  it.each([
    ['B) Paris \nVedantu\n +1', [1]], // real AI Mode output, 2026-12-13
    ['B', [1]],
    ['(B)', [1]],
    ['B. Paris', [1]],
    ['The correct answer is C) Rome.', [2]],
    ['Answer: D', [3]],
    ['Option A', [0]],
    ['Paris', [1]],
    ['**Paris** is the capital of France.', [1]],
    ['It is Madrid, not Paris.', [3]],
  ])('%j -> %j', (resp, want) => {
    expect(matchAnswer(resp, opts).indices).toEqual(want);
  });

  it('does not read the article "A" as option A', () => {
    expect(matchAnswer('A city called Rome', opts).indices).toEqual([2]);
  });

  it('prefers the longer option at the same spot', () => {
    expect(matchAnswer('Paris, Texas', ['Paris', 'Paris, Texas', 'Rome']).indices).toEqual([1]);
  });

  it('multi-select letters', () => {
    expect(matchAnswer('A, C', ['2', '4', '7', '9'], true).indices).toEqual([0, 2]);
    expect(matchAnswer('A) 2, C) 7', ['2', '4', '7', '9'], true).indices).toEqual([0, 2]);
    expect(matchAnswer('A and C', ['2', '4', '7', '9'], true).indices).toEqual([0, 2]);
    expect(matchAnswer('A, C', ['2', '4', '7', '9'], false).indices).toEqual([0]);
  });

  it('numbers as options', () => {
    expect(matchAnswer('C) 144', ['124', '132', '144', '154']).indices).toEqual([2]);
    expect(matchAnswer('144', ['124', '132', '144', '154']).indices).toEqual([2]);
  });

  it('letters beyond the option count are ignored', () => {
    expect(matchAnswer('E', opts).indices).toEqual([]);
  });

  it('no match', () => {
    expect(matchAnswer('I am not sure.', opts)).toEqual({ indices: [], via: 'none' });
    expect(matchAnswer('', opts).indices).toEqual([]);
  });
});
