const string = { type: 'string' };
const number = { type: 'number' };
const array = (items: object) => ({ type: 'array', items });
const record = (properties: Record<string, object>) => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const choice = (...values: string[]) => ({ type: 'string', enum: values });
const visual = { title: string, description: string };
const point = record({ x: number, y: number, label: string });
const xy = record({ x: number, y: number });
const bounds = { xMin: number, xMax: number, yMin: number, yMax: number };
const tones = ['ink', 'violet', 'blue', 'green', 'orange', 'red', 'gray'];
const tone = choice(...tones);
const boolean = { type: 'boolean' };
const shape = { tone };
const shapeSchemas = [
  record({ ...shape, kind: choice('line', 'arrow'), from: xy, to: xy, dashed: boolean }),
  record({ ...shape, kind: choice('polyline'), points: array(xy), dashed: boolean }),
  record({ ...shape, kind: choice('polygon'), points: array(xy), filled: boolean }),
  record({ ...shape, kind: choice('circle', 'ellipse'), center: xy, rx: number, ry: number, filled: boolean }),
  record({ ...shape, kind: choice('arc'), center: xy, radius: number, start: number, sweep: number }),
  record({ ...shape, kind: choice('bezier'), from: xy, control1: xy, control2: xy, to: xy, dashed: boolean }),
  record({ ...shape, kind: choice('point'), at: xy, open: boolean }),
  record({ ...shape, kind: choice('label'), at: xy, text: string, align: choice('start', 'middle', 'end') }),
];

export const transcriptionSchema = record({ question: string, uncertainty: string });
export const solutionSchema = record({
  status: choice('solved', 'clarify'),
  interpretation: string,
  assumptions: array(string),
  steps: array(record({ title: string, explanation: string, latex: string })),
  answer: string,
  answerLatex: string,
  visuals: array({ anyOf: [
    record({
      ...visual, ...bounds, kind: choice('plot'),
      curves: array(record({ expression: string, label: string, breaks: array(number) })),
      points: array(point),
    }),
    record({ ...visual, kind: choice('triangle'), vertices: array(point) }),
    record({ ...visual, kind: choice('unitCircle'), angleDegrees: number }),
    record({
      ...visual, kind: choice('categoryChart'), layout: choice('grouped', 'stacked', 'pie', 'donut'),
      categories: array(string), valueLabel: string, series: array(record({ label: string, values: array(number) })),
    }),
    record({
      ...visual, kind: choice('dataChart'), xLabel: string, yLabel: string,
      series: array(record({ label: string, mark: choice('line', 'scatter', 'area', 'step'), points: array(xy) })),
    }),
    record({ ...visual, kind: choice('histogram'), xLabel: string, edges: array(number), values: array(number), counts: array(number) }),
    record({ ...visual, ...bounds, kind: choice('diagram'), shapes: array({ anyOf: shapeSchemas }) }),
  ] }),
});

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e9;
const list = (value: unknown, max: number, check: (item: unknown) => boolean) =>
  Array.isArray(value) && value.length <= max && value.every(check);
const isXY = (p: unknown): p is { x: number; y: number } => isRecord(p) && isNumber(p.x) && isNumber(p.y);
const isPoint = (p: unknown) => isRecord(p) && isText(p.label, 80) && isXY(p);
const positive = (v: unknown) => isNumber(v) && v > 0;
const nonemptyList = (value: unknown, max: number, check: (item: unknown) => boolean) =>
  Array.isArray(value) && value.length > 0 && list(value, max, check);
const label = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 80;
const different = (a: unknown, b: unknown) => isXY(a) && isXY(b) && (a.x !== b.x || a.y !== b.y);
const validBounds = (v: Record<string, unknown>) => isNumber(v.xMin) && isNumber(v.xMax) && v.xMax - v.xMin >= 1e-9
  && isNumber(v.yMin) && isNumber(v.yMax) && v.yMax - v.yMin >= 1e-9;

function validShape(s: unknown) {
  if (!isRecord(s) || typeof s.tone !== 'string' || !tones.includes(s.tone)) return false;
  switch (s.kind) {
    case 'line':
    case 'arrow':
      return different(s.from, s.to) && typeof s.dashed === 'boolean';
    case 'polyline':
      return Array.isArray(s.points) && s.points.length >= 2 && list(s.points, 64, isXY) && typeof s.dashed === 'boolean';
    case 'polygon':
      return Array.isArray(s.points) && s.points.length >= 3 && list(s.points, 64, isXY) && typeof s.filled === 'boolean';
    case 'circle':
    case 'ellipse':
      return isXY(s.center) && positive(s.rx) && positive(s.ry) && typeof s.filled === 'boolean'
        && (s.kind === 'ellipse' || s.rx === s.ry);
    case 'arc':
      return isXY(s.center) && positive(s.radius) && isNumber(s.start) && isNumber(s.sweep) && Math.abs(s.sweep) > 0 && Math.abs(s.sweep) < 360;
    case 'bezier':
      return [s.from, s.control1, s.control2, s.to].every(isXY) && typeof s.dashed === 'boolean';
    case 'point':
      return isXY(s.at) && typeof s.open === 'boolean';
    case 'label':
      return isXY(s.at) && label(s.text) && (s.align === 'start' || s.align === 'middle' || s.align === 'end');
    default:
      return false;
  }
}

function validCategoryChart(v: Record<string, unknown>) {
  if (!Array.isArray(v.categories) || !nonemptyList(v.categories, 16, label) || !isText(v.valueLabel, 80)) return false;
  if (new Set(v.categories).size !== v.categories.length) return false;
  if (v.layout !== 'grouped' && v.layout !== 'stacked' && v.layout !== 'pie' && v.layout !== 'donut') return false;
  const parts = v.layout === 'pie' || v.layout === 'donut';
  const categoryCount = v.categories.length;
  if (parts && (!Array.isArray(v.series) || v.series.length !== 1)) return false;
  return nonemptyList(v.series, 6, (s) => {
    if (!isRecord(s) || !isText(s.label, 80) || !Array.isArray(s.values) || s.values.length !== categoryCount || !s.values.every(isNumber)) return false;
    return !parts || (s.values.every((n: number) => n >= 0) && s.values.some((n: number) => n > 0));
  });
}

function validDataChart(v: Record<string, unknown>) {
  return isText(v.xLabel, 80) && isText(v.yLabel, 80) && nonemptyList(v.series, 5, (s) => {
    if (!isRecord(s) || !isText(s.label, 80) || !Array.isArray(s.points) || !nonemptyList(s.points, 120, isXY)) return false;
    if (s.mark === 'scatter') return true;
    return (s.mark === 'line' || s.mark === 'area' || s.mark === 'step') && s.points.length >= 2;
  });
}

function validHistogram(v: Record<string, unknown>) {
  if (!isText(v.xLabel, 80) || !Array.isArray(v.edges) || !Array.isArray(v.values) || !Array.isArray(v.counts)) return false;
  const { edges, values, counts } = v;
  if (edges.length < 2 || !list(edges, 25, isNumber) || edges.some((edge, i) => i > 0 && edge - edges[i - 1] < 1e-9)) return false;
  if (values.length > 0) {
    return counts.length === 0 && list(values, 240, (n) => isNumber(n) && n >= edges[0] && n <= edges[edges.length - 1]);
  }
  return counts.length === edges.length - 1
    && counts.every((n) => isNumber(n) && Number.isInteger(n) && n >= 0)
    && counts.some((n) => n > 0);
}

function validVisual(v: unknown) {
  if (!isRecord(v) || !isText(v.title, 100) || !isText(v.description, 500)) return false;
  if (v.kind === 'unitCircle') return isNumber(v.angleDegrees);
  if (v.kind === 'triangle') return Array.isArray(v.vertices) && v.vertices.length === 3 && v.vertices.every(isPoint);
  if (v.kind === 'categoryChart') return validCategoryChart(v);
  if (v.kind === 'dataChart') return validDataChart(v);
  if (v.kind === 'histogram') return validHistogram(v);
  if (v.kind === 'diagram') return validBounds(v) && nonemptyList(v.shapes, 48, validShape);
  if (v.kind !== 'plot') return false;
  return validBounds(v)
    && Array.isArray(v.curves) && v.curves.length > 0
    && list(v.curves, 4, (c) => isRecord(c) && isText(c.expression, 180) && isText(c.label, 100) && list(c.breaks, 20, isNumber))
    && list(v.points, 12, isPoint);
}

export function validTranscription(value: unknown) {
  return isRecord(value) && isText(value.question, 4000) && isText(value.uncertainty, 600)
    && Boolean(value.question || value.uncertainty);
}

export function readSolution(value: unknown) {
  if (!isRecord(value) || (value.status !== 'solved' && value.status !== 'clarify')
      || !isText(value.interpretation, 1000) || !isText(value.answer, 2000)
      || !isText(value.answerLatex, 1400)
      || !list(value.assumptions, 6, (s) => isText(s, 400))
      || !Array.isArray(value.steps)
      || !list(value.steps, 14, (s) => isRecord(s) && isText(s.title, 120) && isText(s.explanation, 1600) && isText(s.latex, 1400))
      || (value.status === 'solved' && !(value.answer || value.answerLatex))
      || (value.status === 'clarify' && !value.answer)) return null;
  // Keep the worked solution when an optional visual fails validation.
  const visuals = Array.isArray(value.visuals) ? value.visuals.slice(0, 3).filter(validVisual) : [];
  if (value.status === 'solved' && !value.steps.length && (!visuals.length || !value.answer.trim())) return null;
  return {
    status: value.status,
    interpretation: value.interpretation,
    assumptions: value.assumptions,
    steps: value.steps,
    answer: value.answer,
    answerLatex: value.answerLatex,
    visuals,
  };
}
