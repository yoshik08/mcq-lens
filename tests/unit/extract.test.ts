// @vitest-environment jsdom
import { describe, expect, it, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { extractMcqs } from '@/utils/extract';

const page = (name: string) => {
  const html = fs.readFileSync(path.resolve(import.meta.dirname, '../../test-pages', name), 'utf8');
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
  return extractMcqs(document);
};

beforeAll(() => {
  // jsdom has no CSS.escape
  (globalThis as any).CSS ??= { escape: (s: string) => s.replace(/["\\]/g, '\\$&') };
});

describe('extractMcqs', () => {
  it('radio form: legend, label[for], wrapper text', () => {
    const m = page('radio-form.html');
    expect(m.map((x) => x.question)).toEqual([
      '1. What is the capital of France?',
      '2. Which planet is known as the Red Planet?',
      '3. What is the largest ocean on Earth?',
    ]);
    expect(m[0].options).toEqual(['Berlin', 'Paris', 'Rome', 'Madrid']);
    expect(m[1].options).toEqual(['Venus', 'Mars', 'Jupiter', 'Saturn']);
    expect(m[2].options).toEqual(['Atlantic Ocean', 'Indian Ocean', 'Pacific Ocean', 'Arctic Ocean']);
    expect((m[1].optionEls[1] as Element).tagName).toBe('LABEL');
  });

  it('plain text options and lists after a question', () => {
    const m = page('text-list.html');
    expect(m).toHaveLength(3);
    expect(m[0]).toMatchObject({ question: 'Q1. What is the chemical symbol for gold?', options: ['Ag', 'Au', 'Gd', 'Go'] });
    expect(m[1]).toMatchObject({ question: 'Q2. How many protons does a carbon atom have?', options: ['4', '6', '8', '12'] });
    expect(m[2].options).toEqual(['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Helium']);
  });

  it('quiz app: aria radiogroup and checkboxes', () => {
    const m = page('quiz-app.html');
    const aria = m.find((x) => x.question.includes('web browsers'))!;
    expect(aria.options).toEqual(['Python', 'JavaScript', 'C++', 'Rust']);
    const multi = m.find((x) => x.multi)!;
    expect(multi.question).toBe('Select all prime numbers:');
    expect(multi.options).toEqual(['2', '4', '7', '9']);
  });

  it('button options rendered by script', () => {
    document.body.innerHTML = `<div id="app"><h2>Question 1: What is 12 multiplied by 12?</h2>
      <div class="opts"><button>124</button><button>132</button><button>144</button><button>154</button></div></div>`;
    const m = extractMcqs(document);
    expect(m).toHaveLength(1);
    expect(m[0].question).toBe('Question 1: What is 12 multiplied by 12?');
    expect(m[0].options).toEqual(['124', '132', '144', '154']);
  });

  it('redacts personal data and skips nothing else', () => {
    const m = page('sensitive.html');
    expect(m).toHaveLength(1);
    expect(m[0].question).not.toMatch(/jane|4111/);
    expect(m[0].question).toContain('which organ pumps blood');
  });

  it('ignores ordinary lists and navigation', () => {
    document.body.innerHTML = `<nav><ul><li>Home</li><li>About</li></ul></nav><p>Welcome.</p><ul><li>Milk</li><li>Eggs</li></ul>`;
    expect(extractMcqs(document)).toEqual([]);
  });

  it('changing the question changes the key', () => {
    document.body.innerHTML = `<fieldset><legend>What is 2+2?</legend><label><input type=radio name=a>3</label><label><input type=radio name=a>4</label></fieldset>`;
    const a = extractMcqs(document)[0].key;
    document.querySelector('legend')!.textContent = 'What is 2+3?';
    expect(extractMcqs(document)[0].key).not.toBe(a);
  });
});
