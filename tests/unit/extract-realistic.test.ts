// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { extractMcqs } from '@/utils/extract';

const load = (name: string) => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '../../test-pages/realistic', name), 'utf8');
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
  return extractMcqs(document);
};

beforeAll(() => {
  (globalThis as any).CSS ??= { escape: (s: string) => s.replace(/["\\:]/g, '\\$&') };
});

describe('real-world quiz markup', () => {
  it('Moodle: qtext as question (not the sr-only "Select one:"), "a." markers stripped', () => {
    const m = load('moodle.html');
    expect(m).toHaveLength(2);
    expect(m[0].question).toBe('What is the SI unit of force?');
    expect(m[0].options).toEqual(['Joule', 'Newton', 'Watt', 'Pascal']);
    expect(m[1].question).toBe('Which of these are noble gases?');
    expect(m[1].options).toEqual(['Neon', 'Oxygen', 'Argon']);
    expect(m[1].multi).toBe(true);
  });

  it('Google Forms: heading via aria-labelledby, required star dropped, whole label highlighted', () => {
    const m = load('google-forms.html');
    expect(m).toHaveLength(1);
    expect(m[0].question).toBe('Which layer of the atmosphere contains the ozone layer?');
    expect(m[0].options).toEqual(['Troposphere', 'Stratosphere', 'Mesosphere', 'Thermosphere']);
    expect((m[0].optionEls[1] as Element).tagName).toBe('LABEL');
  });

  it('Canvas: question_text, not "Group of answer choices"', () => {
    const m = load('canvas.html');
    expect(m).toHaveLength(1);
    expect(m[0].question).toBe('Which organelle is known as the powerhouse of the cell?');
    expect(m[0].options).toEqual(['Nucleus', 'Mitochondria', 'Ribosome', 'Golgi apparatus']);
  });

  it('hand-written: bare inputs followed by text and <br>', () => {
    const m = load('handwritten.html');
    expect(m).toHaveLength(2);
    expect(m[0].question).toBe('1. What is the square root of 81?');
    expect(m[0].options).toEqual(['7', '8', '9', '10']);
    expect(m[1].question).toBe('2. Which is a mammal?');
    expect(m[1].options).toEqual(['Shark', 'Dolphin', 'Octopus']);
  });

  it('table rows with the radio in its own cell', () => {
    const m = load('table.html');
    expect(m).toHaveLength(1);
    expect(m[0].question).toBe('1. Which metal is liquid at room temperature?');
    expect(m[0].options).toEqual(['Iron', 'Mercury', 'Copper']);
  });

  it('dropdown <select>: placeholder skipped', () => {
    const m = load('select.html');
    expect(m).toHaveLength(1);
    expect(m[0].question).toBe('How many continents are there?');
    expect(m[0].options).toEqual(['5', '6', '7', '8']);
  });

  it('dropdown: placeholder variants dropped, real answers starting with "Select" kept', () => {
    document.body.innerHTML = `
      <label for="a">Which process creates new plant varieties?</label>
      <select id="a"><option>-- Select --</option><option>Selective breeding</option><option>Pick-up sticks</option><option>Choosing</option></select>
      <label for="b">Which word means "to choose"?</label>
      <select id="b"><option value="" disabled selected>Please choose one...</option><option>Select</option><option>Ignore</option></select>`;
    const m = extractMcqs(document);
    expect(m.map((x) => x.options)).toEqual([
      ['Selective breeding', 'Pick-up sticks', 'Choosing'],
      ['Select', 'Ignore'],
    ]);
  });

  it('image-only options use alt text', () => {
    const m = load('images.html');
    expect(m).toHaveLength(1);
    expect(m[0].options).toEqual(['Kangaroo', 'Lion', 'Penguin']);
  });

  it('ordinary page furniture is not a quiz', () => {
    const m = load('not-quizzes.html');
    expect(m.map((x) => x.question)).toEqual([]);
  });
});
