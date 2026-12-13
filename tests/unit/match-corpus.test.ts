import { describe, expect, it } from 'vitest';
import { matchAnswer } from '@/utils/match';

// Reply styles seen from, or plausible for, AI Mode when told
// "Answer only with the correct option". [reply, options, multi, expected]
const CAPITALS = ['Berlin', 'Paris', 'Rome', 'Madrid'];
const NUMS = ['124', '132', '144', '154'];
const PRIMES = ['2', '4', '7', '9'];
const TF = ['True', 'False'];
const ALL = ['Heat', 'Light', 'Sound', 'All of the above'];
const NONE = ['5', '6', '7', 'None of the above'];

const CASES: [string, string[], boolean, number[]][] = [
  // letter first
  ['B) Paris \nVedantu\n +1', CAPITALS, false, [1]],
  ['B) Paris', CAPITALS, false, [1]],
  ['**B) Paris**', CAPITALS, false, [1]],
  ['**B**', CAPITALS, false, [1]],
  ['B.', CAPITALS, false, [1]],
  ['(B) Paris', CAPITALS, false, [1]],
  ['B - Paris', CAPITALS, false, [1]],
  ['B: Paris', CAPITALS, false, [1]],
  ['b) Paris', CAPITALS, false, [1]],
  ['B) Paris\n\nParis is the capital and most populous city of France, unlike Berlin (A).', CAPITALS, false, [1]],
  // lead-in phrases
  ['The correct answer is B) Paris.', CAPITALS, false, [1]],
  ['The correct option is **B) Paris**.', CAPITALS, false, [1]],
  ['Correct option: C', CAPITALS, false, [2]],
  ['Answer: D) Madrid', CAPITALS, false, [3]],
  ['Correct answer: (C)', CAPITALS, false, [2]],
  ['The answer is option (D).', CAPITALS, false, [3]],
  ['Option B is correct.', CAPITALS, false, [1]],
  ['The answer is Paris (B).', CAPITALS, false, [1]],
  ['Paris (option B)', CAPITALS, false, [1]],
  // text only
  ['Paris', CAPITALS, false, [1]],
  ['paris', CAPITALS, false, [1]],
  ['Paris.', CAPITALS, false, [1]],
  ['**Paris** is the capital of France.', CAPITALS, false, [1]],
  ['The capital of France is Paris.', CAPITALS, false, [1]],
  // numbers
  ['C) 144', NUMS, false, [2]],
  ['144', NUMS, false, [2]],
  ['C) 144 (12 × 12 = 144)', NUMS, false, [2]],
  ['12 × 12 = 144', NUMS, false, [2]],
  // true/false
  ['True', TF, false, [0]],
  ['False. The statement is incorrect.', TF, false, [1]],
  ['B) False', TF, false, [1]],
  // all / none of the above
  ['D) All of the above', ALL, false, [3]],
  ['All of the above', ALL, false, [3]],
  ['None of the above', NONE, false, [3]],
  // multi
  ['A, C', PRIMES, true, [0, 2]],
  ['A and C', PRIMES, true, [0, 2]],
  ['A) 2, C) 7', PRIMES, true, [0, 2]],
  ['A) 2\nC) 7', PRIMES, true, [0, 2]],
  ['Options A and C are correct.', PRIMES, true, [0, 2]],
  ['**A, C**', PRIMES, true, [0, 2]],
  // must not match
  ['I am not sure.', CAPITALS, false, []],
  ['A city like Rome', CAPITALS, false, [2]], // article "A" is not option A
  ['E', CAPITALS, false, []],
  ['', CAPITALS, false, []],
];

describe('matchAnswer corpus', () => {
  it.each(CASES)('%j', (reply, options, multi, want) => {
    expect(matchAnswer(reply, options, multi).indices).toEqual(want);
  });
});
