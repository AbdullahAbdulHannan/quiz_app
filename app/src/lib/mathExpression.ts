type Evaluate = (x: number) => number;

const functions: Record<string, Evaluate> = {
  sin: Math.sin, cos: Math.cos,
  tan: (x) => Math.abs(Math.cos(x)) < 1e-12 ? NaN : Math.tan(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt,
  abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log, log10: Math.log10,
};

// Compile a bounded math grammar to operations on numbers.
export function compileMathExpression(expression: string): Evaluate | null {
  if (expression.length > 180) return null;
  const tokens = expression.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z][a-z0-9]*|\S/gi) ?? [];
  let index = 0;
  const peek = () => tokens[index];
  const take = (token: string) => tokens[index++] === token;

  function atom(): Evaluate {
    const token = tokens[index++];
    if (token === '(') {
      const value = sum();
      if (!take(')')) throw new Error('Missing closing parenthesis');
      return value;
    }
    if (token === 'x') return (x) => x;
    if (token === 'pi') return () => Math.PI;
    if (token === 'e') return () => Math.E;
    if (/^(?:\d|\.\d)/.test(token) && Number.isFinite(Number(token))) {
      const value = Number(token);
      return () => value;
    }
    if (Object.hasOwn(functions, token) && take('(')) {
      const fn = functions[token];
      const value = sum();
      if (!take(')')) throw new Error('Missing closing parenthesis');
      return (x) => fn(value(x));
    }
    throw new Error('Invalid math expression');
  }

  function unary(): Evaluate {
    if (peek() === '+' || peek() === '-') {
      const sign = take('-') ? -1 : 1;
      const value = unary();
      return (x) => sign * value(x);
    }
    const base = atom();
    if (peek() !== '^') return base;
    index++;
    const exponent = unary();
    return (x) => base(x) ** exponent(x);
  }

  function product(): Evaluate {
    let left = unary();
    while (peek() === '*' || peek() === '/') {
      const multiply = take('*');
      const prior = left;
      const right = unary();
      left = multiply ? (x) => prior(x) * right(x) : (x) => prior(x) / right(x);
    }
    return left;
  }

  function sum(): Evaluate {
    let left = product();
    while (peek() === '+' || peek() === '-') {
      const add = take('+');
      const prior = left;
      const right = product();
      left = add ? (x) => prior(x) + right(x) : (x) => prior(x) - right(x);
    }
    return left;
  }

  try {
    const result = sum();
    return index === tokens.length ? result : null;
  } catch {
    return null;
  }
}

export function sampleCurve(expression: string, start: number, end: number, ySpan: number, breaks: number[]) {
  const evaluate = compileMathExpression(expression);
  if (!evaluate) return null;
  const segments: { x: number; y: number }[][] = [];
  let segment: { x: number; y: number }[] = [];
  const split = () => {
    if (segment.length > 1) segments.push(segment);
    segment = [];
  };
  const samples = 480;
  for (let i = 0; i <= samples; i++) {
    const x = start + (i / samples) * (end - start);
    const y = evaluate(x);
    const prior = segment[segment.length - 1];
    if (prior && breaks.some((b) => b > prior.x && b <= x)) split();
    if (!Number.isFinite(y) || breaks.some((b) => Math.abs(b - x) <= Number.EPSILON * Math.max(1, Math.abs(x)))) {
      split();
    } else {
      // Probe sharp jumps so a narrow pole does not connect branches, while steep straight lines still draw.
      if (prior && segment.length && Math.abs(y - prior.y) > ySpan * 1.5) {
        const middle = evaluate((x + prior.x) / 2);
        if (!Number.isFinite(middle) || Math.abs(middle - (y + prior.y) / 2) > Math.abs(y - prior.y) / 4) split();
      }
      segment.push({ x, y });
    }
  }
  split();
  return segments;
}
