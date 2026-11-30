import katex from 'katex';
import type { MathSolution } from './mathSolver';
import { C } from './theme';

export const lessonCss = [
  '.qh-lesson { width:100%; min-width:0; color:' + C.ink + '; font-family:system-ui,sans-serif; font-size:16px; line-height:1.6; overflow-wrap:anywhere; }',
  '.qh-lesson p { margin:0 0 8px; }',
  '.qh-lesson section { padding:14px 0; border-bottom:1px solid ' + C.line + '; }',
  '.qh-lesson section:last-child { padding-bottom:0; border-bottom:0; }',
  '.qh-lesson h3 { font-size:16px; margin:0 0 8px; }',
  '.qh-lesson .qh-equation { min-width:0; position:relative; overflow-x:auto; padding:5px 0; }',
  '.qh-lesson .qh-equation math { width:max-content; text-align:left; margin:0; }',
  '.qh-lesson .qh-fit-equation .qh-math { position:absolute; visibility:hidden; }',
  '.qh-lesson .qh-fit-equation .qh-math-fallback { display:inline; }',
  '.qh-lesson .qh-math-fallback { display:none; }',
  '@supports not (math-style:normal) { .qh-lesson .qh-math { display:none; } .qh-lesson .qh-math-fallback { display:inline; } }',
  '.qh-lesson .qh-answer { background:' + C.primarySoft + '; border:0; border-radius:12px; padding:12px 14px; }',
  '.qh-lesson ul { padding-left:22px; margin:0; }',
].join('\n');

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function notation(latex: string, displayMode: boolean) {
  const fallback = '<code>' + escapeHtml(latex) + '</code>';
  try {
    const math = katex.renderToString(latex, {
      output: 'mathml', trust: false, maxSize: 10, maxExpand: 100, displayMode, strict: 'ignore',
    });
    return '<span class="qh-math">' + math + '</span><span class="qh-math-fallback">' + fallback + '</span>';
  } catch {
    return fallback;
  }
}

const prose = (text: string) => text.split(/\\\(([\s\S]*?)\\\)/g)
  .map((part, index) => index % 2 ? notation(part, false) : escapeHtml(part).replace(/\n/g, '<br>'))
  .join('');

const equation = (latex: string) => latex
  ? '<div class="qh-equation">' + notation(latex, true) + '</div>' : '';

export function renderLesson(solution: MathSolution) {
  return [
    '<section class="qh-answer"><h3>Answer</h3>' + (solution.answer ? '<p>' + prose(solution.answer) + '</p>' : '')
      + equation(solution.answerLatex) + '</section>',
    solution.assumptions.length ? '<section><h3>Assumptions</h3><ul>'
      + solution.assumptions.map((s) => '<li>' + prose(s) + '</li>').join('') + '</ul></section>' : '',
    ...solution.steps.map((step, i) => '<section><h3>' + (i + 1) + '. ' + prose(step.title) + '</h3><p>'
      + prose(step.explanation) + '</p>' + equation(step.latex) + '</section>'),
  ].join('');
}
