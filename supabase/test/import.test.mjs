import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseText, parseCsv, parseJson, parseQuestionFile } from '../../app/src/lib/importQuestions.ts';

const sample = (n) => readFileSync(new URL(`../../samples/${n}`, import.meta.url), 'utf8');

test('txt sample: answer line, star marker and (correct) tag', () => {
  const r = parseText(sample('questions.txt'));
  assert.equal(r.warnings.length, 0);
  assert.equal(r.questions.length, 3);
  assert.deepEqual(r.questions.map((q) => q.correctIndex), [1, 2, 1]);
  assert.equal(r.questions[1].options[2], '144');
  assert.match(r.questions[0].explanation, /Paris/);
  assert.equal(r.questions[2].options[1], 'Mars');
});
test('csv sample: letter and option text as the answer', () => {
  const r = parseCsv(sample('questions.csv'));
  assert.equal(r.warnings.length, 0);
  assert.deepEqual(r.questions.map((q) => q.correctIndex), [2, 1]);
});
test('json sample', () => {
  const r = parseJson(sample('questions.json'));
  assert.equal(r.questions[0].correctIndex, 2);
});
test('extension routing and bad rows produce warnings, not crashes', () => {
  assert.equal(parseQuestionFile('x.csv', sample('questions.csv')).questions.length, 2);
  const r = parseText('1. No answer here\nA. x\nB. y\n\n2. Fine\nA. a\nB. b\nAnswer: A\n\n3. One option\nA. only\nAnswer: A');
  assert.equal(r.questions.length, 1);
  assert.equal(r.warnings.length, 2);
});
test('multi-line question and lowercase letters, no numbering', () => {
  const r = parseText('Q: Which of these\nis a prime number?\na) 4\nb) 9\nc) 7\nd) 8\nans: c');
  assert.equal(r.questions.length, 1);
  assert.equal(r.questions[0].text, 'Which of these is a prime number?');
  assert.equal(r.questions[0].correctIndex, 2);
});
test('csv with semicolons and quoted commas', () => {
  const r = parseCsv('question;a;b;correct\n"Pick, one";x;y;B');
  assert.equal(r.questions[0].text, 'Pick, one');
  assert.equal(r.questions[0].correctIndex, 1);
});
