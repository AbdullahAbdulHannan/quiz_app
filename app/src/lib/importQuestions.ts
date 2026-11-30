// Turns a text / Markdown / CSV / JSON file (or text extracted from a Word file) into contest questions.
// Pure functions with no imports, so they are unit-tested in Node (supabase/test/import.test.mjs).

export interface ImportedQuestion {
  text: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}
export interface ImportResult {
  questions: ImportedQuestion[];
  warnings: string[];
}

const LETTERS = 'ABCDEF';
const QSTART = /^\s*(?:q(?:uestion)?\s*)?(\d{1,3})\s*[.):\-]\s*(.+)$/i;
const QPREFIX = /^\s*q(?:uestion)?\s*[:\-]\s*(.+)$/i;
const OPTION = /^\s*([*✓✔]\s*)?\(?([A-Fa-f])[.):\-]\s*(.+?)\s*$/;
const ANSWER = /^\s*(?:correct\s*answer|correct\s*option|answer|ans|correct)\s*[:\-=]\s*\(?\s*([A-Fa-f1-6])\s*\)?(?:[.)\s].*)?$/i;
const EXPLAIN = /^\s*(?:explanation|reason|why|note)\s*[:\-]\s*(.*)$/i;
const CORRECT_TAG = /\s*[(\[]\s*(?:correct|right|answer|ans)\s*[)\]]\s*$/i;

function letterIndex(c: string): number {
  if (/\d/.test(c)) return Number(c) - 1;
  return LETTERS.indexOf(c.toUpperCase());
}

export function parseText(raw: string): ImportResult {
  const warnings: string[] = [];
  const out: ImportedQuestion[] = [];
  type Cur = { text: string; options: string[]; correct: number; explanation: string; field: 'text' | 'option' | 'explanation'; answered: boolean };
  let cur: Cur | null = null;
  const fresh = (text: string): Cur => ({ text, options: [], correct: -1, explanation: '', field: 'text', answered: false });

  const finish = () => {
    if (!cur) return;
    const n = out.length + 1;
    const q = cur;
    cur = null;
    const label = `Question ${n}${q.text ? ` ("${q.text.slice(0, 30)}${q.text.length > 30 ? '…' : ''}")` : ''}`;
    if (!q.text.trim()) return void warnings.push(`${label} skipped: no question text.`);
    if (q.options.length < 2) return void warnings.push(`${label} skipped: needs at least 2 options (A, B, ...).`);
    if (q.options.length > 6) return void warnings.push(`${label} skipped: more than 6 options.`);
    if (q.correct < 0 || q.correct >= q.options.length) return void warnings.push(`${label} skipped: no correct answer found (add "Answer: B").`);
    out.push({ text: q.text.trim(), options: q.options, correctIndex: q.correct, explanation: q.explanation.trim() });
  };

  for (const line0 of raw.replace(/\r/g, '').split('\n')) {
    const line = line0.replace(/ /g, ' ').trimEnd();
    if (!line.trim()) continue;
    const ans = line.match(ANSWER);
    if (ans && cur) {
      cur.correct = letterIndex(ans[1]);
      cur.answered = true;
      cur.field = 'explanation';
      continue;
    }
    const exp = line.match(EXPLAIN);
    if (exp && cur) {
      cur.explanation = exp[1];
      cur.field = 'explanation';
      continue;
    }
    const opt = line.match(OPTION);
    if (opt && cur && !(cur.field === 'explanation' && cur.answered && cur.options.length === 0)) {
      // an option letter must continue the sequence: A, then B, ...
      if (letterIndex(opt[2]) === cur.options.length) {
        let text = opt[3];
        let star = !!opt[1];
        if (CORRECT_TAG.test(text)) {
          text = text.replace(CORRECT_TAG, '');
          star = true;
        }
        if (/\*$/.test(text) && !/\*\*/.test(text)) {
          text = text.replace(/\s*\*$/, '');
          star = true;
        }
        cur.options.push(text.trim());
        if (star) cur.correct = cur.options.length - 1;
        cur.field = 'option';
        continue;
      }
    }
    const qs = line.match(QSTART) ?? line.match(QPREFIX);
    if (qs && (!cur || cur.options.length > 0 || cur.answered)) {
      finish();
      cur = fresh((qs[2] ?? qs[1]).trim());
      continue;
    }
    // a plain line: continue the current field, or start a new question after a finished one
    if (cur && cur.answered && cur.options.length >= 2 && cur.field !== 'explanation') {
      finish();
      cur = fresh(line.trim());
    } else if (cur && cur.field === 'explanation' && cur.answered) {
      if (cur.explanation) cur.explanation += ' ' + line.trim();
      else {
        finish();
        cur = fresh(line.trim());
      }
    } else if (cur) {
      if (cur.field === 'option' && cur.options.length) cur.options[cur.options.length - 1] += ' ' + line.trim();
      else if (cur.field === 'explanation') cur.explanation += ' ' + line.trim();
      else cur.text += ' ' + line.trim();
    } else {
      cur = fresh(line.trim());
    }
  }
  finish();
  return { questions: out, warnings };
}

// RFC-4180 style CSV: quoted fields, doubled quotes, commas or semicolons or tabs.
export function parseCsvRows(raw: string): string[][] {
  const text = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = text.split('\n', 1)[0];
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { f += '"'; i++; }
      else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

function pickCorrect(value: unknown, options: string[]): number {
  if (typeof value === 'number') return value >= 1 && value <= options.length ? value - 1 : -1;
  const v = String(value ?? '').trim();
  if (!v) return -1;
  if (/^[A-Fa-f1-6]$/.test(v)) return letterIndex(v);
  const byText = options.findIndex((o) => o.trim().toLowerCase() === v.toLowerCase());
  return byText;
}

function build(rows: { text: string; options: string[]; correct: unknown; explanation: string }[]): ImportResult {
  const questions: ImportedQuestion[] = [];
  const warnings: string[] = [];
  rows.forEach((r, i) => {
    const options = r.options.map((o) => String(o).trim()).filter(Boolean);
    const correctIndex = pickCorrect(r.correct, options);
    if (!r.text.trim()) return void warnings.push(`Row ${i + 1} skipped: no question text.`);
    if (options.length < 2 || options.length > 6) return void warnings.push(`Row ${i + 1} skipped: needs 2 to 6 options.`);
    if (correctIndex < 0 || correctIndex >= options.length) return void warnings.push(`Row ${i + 1} skipped: correct answer is missing or does not match an option.`);
    questions.push({ text: r.text.trim(), options, correctIndex, explanation: r.explanation.trim() });
  });
  return { questions, warnings };
}

export function parseCsv(raw: string): ImportResult {
  const rows = parseCsvRows(raw);
  if (rows.length < 2) return { questions: [], warnings: ['The file needs a header row and at least one question.'] };
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const find = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const qi = find('question', 'text', 'questiontext', 'q');
  const ci = find('correct', 'answer', 'correctanswer', 'correctoption', 'ans');
  const ei = find('explanation', 'reason', 'note');
  const opt: number[] = [];
  for (let k = 0; k < 6; k++) {
    const idx = find(`option${LETTERS[k].toLowerCase()}`, `${LETTERS[k].toLowerCase()}`, `option${k + 1}`, `choice${k + 1}`, `choice${LETTERS[k].toLowerCase()}`, `opt${k + 1}`);
    if (idx >= 0) opt.push(idx);
  }
  if (qi < 0 || ci < 0 || opt.length < 2) {
    return { questions: [], warnings: ['Could not find the columns. Use: question, optionA, optionB, optionC, optionD, correct, explanation.'] };
  }
  return build(rows.slice(1).map((r) => ({
    text: r[qi] ?? '',
    options: opt.map((i) => r[i] ?? ''),
    correct: r[ci] ?? '',
    explanation: ei >= 0 ? r[ei] ?? '' : '',
  })));
}

export function parseJson(raw: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { questions: [], warnings: ['This is not valid JSON.'] };
  }
  const list = Array.isArray(data) ? data : (data as { questions?: unknown })?.questions;
  if (!Array.isArray(list)) return { questions: [], warnings: ['Expected a list of questions.'] };
  return build(list.map((x: any) => {
    const options: string[] = Array.isArray(x.options) ? x.options : Array.isArray(x.choices) ? x.choices : [];
    let correct = x.correct ?? x.answer ?? x.correctAnswer;
    if (correct === undefined && typeof x.correctIndex === 'number') correct = x.correctIndex + 1;
    return { text: String(x.question ?? x.text ?? ''), options: options.map(String), correct, explanation: String(x.explanation ?? '') };
  }));
}

export function parseQuestionFile(name: string, content: string): ImportResult {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'csv' || ext === 'tsv') return parseCsv(content);
  if (ext === 'json') return parseJson(content);
  const trimmed = content.trimStart();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const j = parseJson(content);
    if (j.questions.length) return j;
  }
  return parseText(content);
}
