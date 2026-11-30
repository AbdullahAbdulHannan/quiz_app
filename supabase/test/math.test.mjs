import assert from 'node:assert/strict';
import test from 'node:test';
import { handle } from '../functions/math-solve/index.ts';
import { readSolution } from '../functions/math-solve/contract.ts';
import { compileMathExpression, sampleCurve } from '../../app/src/lib/mathExpression.ts';
import { categoryBars, histogramBins, pieParts } from '../../app/src/lib/mathVisuals.ts';
import { addUser, makeDb, rpc } from './harness.mjs';

const image = {
  mime: 'image/png',
  base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==',
};
const env = {
  SUPABASE_URL: 'https://supabase.invalid',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  GROQ_API_KEY: 'test',
};
const user = 'c0a80101-0000-4000-8000-000000000001';
const solution = {
  status: 'solved', interpretation: 'Solve x + 2 = 4', assumptions: [],
  steps: [{ title: 'Subtract 2', explanation: 'Do the same to both sides.', latex: 'x=4-2' }],
  answer: 'Two', answerLatex: 'x=2',
  visuals: [{ kind: 'unitCircle', title: 'Unit circle', description: 'Angle', angleDegrees: 30 }],
};
const pie = {
  kind: 'categoryChart', layout: 'pie', title: 'Red and blue', description: 'Counts by color',
  categories: ['Red', 'Blue'], valueLabel: 'Count', series: [{ label: 'Counters', values: [12, 8] }],
};
const histogram = {
  kind: 'histogram', title: 'Grouped observations', description: '', xLabel: 'Value',
  edges: [0, 1, 3], values: [0, 0.5, 1, 2, 3], counts: [],
};
const vectors = {
  kind: 'diagram', title: 'Vector sum', description: 'Tip-to-tail addition',
  xMin: -1, xMax: 6, yMin: -1, yMax: 5,
  shapes: [
    { kind: 'arrow', tone: 'blue', from: { x: 0, y: 0 }, to: { x: 3, y: 0 }, dashed: false },
    { kind: 'arrow', tone: 'green', from: { x: 3, y: 0 }, to: { x: 3, y: 4 }, dashed: false },
    { kind: 'arrow', tone: 'violet', from: { x: 0, y: 0 }, to: { x: 3, y: 4 }, dashed: true },
    { kind: 'label', tone: 'ink', at: { x: 3.4, y: 4.3 }, text: 'Resultant', align: 'start' },
  ],
};

function request(action, token = 'user') {
  return new Request('https://supabase.invalid/functions/v1/math-solve', {
    method: 'POST',
    headers: token ? { authorization: 'Bearer ' + token } : {},
    body: JSON.stringify(action),
  });
}

function fakeGroq(result, inspect = () => {}, {
  allow = true, finish = 'stop', modernKeys = false, review = { status: 'keep', solution: null }, reviewHttpStatus = 200,
  context, saved, checkSave = () => {}, checkReview = () => {}, rejectStrict = false,
} = {}) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.endsWith('/get_my_profile')) {
      assert.equal(options.headers.apikey, modernKeys ? 'sb_publishable_test' : 'anon');
      return options.headers.authorization === 'Bearer user'
        ? Response.json({ id: user }) : Response.json({}, { status: 401 });
    }
    if (url.endsWith('/claim_math_request')) {
      assert.equal(options.headers.apikey, modernKeys ? 'sb_secret_test' : 'service');
      assert.equal(options.headers.authorization, modernKeys ? undefined : 'Bearer service');
      assert.equal(body.p_user, user);
      return Response.json(allow);
    }
    if (url.endsWith('/math_thread_context')) {
      assert.equal(body.p_user, user);
      return Response.json(context);
    }
    if (url.endsWith('/math_save_turn')) {
      checkSave(body);
      return Response.json(saved);
    }
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    if (body.response_format.type === 'json_object' && !/\bJSON\b/i.test(body.messages[0].content)) {
      return Response.json({ error: { message: 'JSON mode requires explicit JSON instructions' } }, { status: 400 });
    }
    if (rejectStrict && body.response_format.type === 'json_schema') {
      return Response.json({ error: { message: 'Expanded schema rejected' } }, { status: 400 });
    }
    if (body.messages.at(-1).content.startsWith?.('Draft solution to review:')) {
      checkReview(body);
      assert.equal(body.response_format.type, 'json_object');
      assert.match(body.messages.at(-1).content, /Draft solution to review/);
      if (reviewHttpStatus !== 200) return Response.json({}, { status: reviewHttpStatus });
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(review) } }] });
    }
    inspect(body);
    return Response.json({ choices: [{ finish_reason: finish, message: { content: JSON.stringify(result) } }] });
  };
}

test('typed problems use the text model and return worked steps', async () => {
  const response = await handle(request({ action: 'solve', question: ' Solve x + 2 = 4 ' }), env, fakeGroq(solution, (body) => {
    assert.equal(body.model, 'openai/gpt-oss-120b');
    assert.equal(body.messages[1].content, 'Solve x + 2 = 4');
    assert.equal(body.response_format.type, 'json_object');
    assert.match(body.messages[0].content, /Return only JSON matching:/);
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...solution, reviewStatus: 'reviewed' });
});

test('hosted Supabase keys authenticate the user and usage RPCs with the correct headers', async () => {
  const modernEnv = {
    ...env,
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_test' }),
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_test' }),
  };
  const response = await handle(
    request({ action: 'solve', question: 'Solve x + 2 = 4' }),
    modernEnv,
    fakeGroq(solution, undefined, { modernKeys: true }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...solution, reviewStatus: 'reviewed' });
});

test('photo and Inkpad images are transcribed through Qwen', async () => {
  const transcription = { question: 'Solve x^2=9', uncertainty: 'Check the exponent.' };
  const response = await handle(request({ action: 'transcribe', image }), env, fakeGroq(transcription, (body) => {
    assert.equal(body.model, 'qwen/qwen3.8-27b');
    assert.equal(body.response_format.type, 'json_object');
    assert.equal(body.messages[1].content[1].image_url.url, 'data:image/png;base64,' + image.base64);
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), transcription);
});

test('optional diagram context accompanies the student’s confirmed question', async () => {
  const response = await handle(request({ action: 'solve', question: 'Corrected question', image }), env, fakeGroq(solution, (body) => {
    assert.equal(body.model, 'qwen/qwen3.8-27b');
    assert.deepEqual(body.messages[1].content[0], { type: 'text', text: 'Corrected question' });
  }));
  assert.equal(response.status, 200);
});

test('the review can correct an extraneous root before the answer is returned', async () => {
  const question = 'Solve sqrt(x+2)=x';
  const draft = { ...solution, answer: 'Two roots', answerLatex: 'x=-1,2' };
  const corrected = {
    ...draft,
    interpretation: question,
    steps: [{ title: 'Check candidates', explanation: 'The radical is nonnegative, so discard the negative candidate.', latex: 'x=2' }],
    answer: 'Only 2 satisfies the original equation.',
    answerLatex: 'x=2',
  };
  const response = await handle(request({ action: 'solve', question }), env,
    fakeGroq(draft, undefined, { review: { status: 'replace', solution: corrected } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...corrected, reviewStatus: 'reviewed' });
});

test('a direct chart request can return a short takeaway and chart without filler steps', async () => {
  const fruitChart = {
    kind: 'categoryChart', layout: 'grouped', title: 'Fruit preferences', description: '',
    categories: ['Apples', 'Bananas', 'Grapes'], valueLabel: 'People', series: [{ label: 'People', values: [35, 40, 6] }],
  };
  const chartSolution = {
    ...solution, interpretation: 'Plot the fruit counts', steps: [], answerLatex: '',
    answer: 'Bananas have the tallest bar at 40 people. Grapes have the shortest bar at 6 people.', visuals: [fruitChart],
  };
  const action = { action: 'solve', question: 'Plot these fruit counts: apples 35, bananas 40, grapes 6.' };
  const response = await handle(request(action), env, fakeGroq(chartSolution, (body) => {
    assert.match(body.messages[0].content, /short takeaway and the visual/);
  }, { checkReview: (body) => assert.match(body.messages[0].content, /student-facing explanation/) }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...chartSolution, reviewStatus: 'reviewed' });
  assert.equal(readSolution({ ...chartSolution, visuals: [{ ...fruitChart, categories: [] }] }), null);
});

test('a failed review is recorded and a flagged draft with no valid correction is withheld', async () => {
  const action = { action: 'solve', question: 'Solve x + 2 = 4' };
  const unavailable = await handle(request(action), env, fakeGroq(solution, undefined, { reviewHttpStatus: 429 }));
  assert.equal(unavailable.status, 200);
  assert.equal((await unavailable.json()).reviewStatus, 'unavailable');
  const invalid = await handle(request(action), env, fakeGroq(solution, undefined, { review: { status: 'replace', solution: null } }));
  assert.equal(invalid.status, 502);
});

test('a follow-up provides the saved conversation to both Groq calls and stores the answer in the same thread', async () => {
  const threadId = 'c0a80101-0000-4000-8000-000000000002';
  const requestId = 'math-followup-123456789';
  const question = 'Why did you subtract 2?';
  const history = [{ question: 'Solve x + 2 = 4', answer: 'x = 2' }];
  const saved = { thread: { id: threadId, revision: 2 }, turn: { position: 2, requestId, question, solution } };
  const checkContext = (body) => {
    assert.match(body.messages[1].content, /Solve x \+ 2 = 4/);
    assert.equal(body.messages[2].content, question);
  };
  const response = await handle(request({ action: 'solve', question, threadId, threadRevision: 1, requestId }), env,
    fakeGroq(solution, checkContext, {
      context: { revision: 1, context: history }, saved, checkReview: checkContext,
      checkSave: (body) => {
        assert.equal(body.p_thread, threadId);
        assert.equal(body.p_request, requestId);
        assert.equal(body.p_revision, 1);
        assert.equal(body.p_solution.reviewStatus, 'reviewed');
      },
    }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), saved);
});

test('thread retries return the saved answer and an unavailable thread cannot be sent to Groq', async () => {
  const action = {
    action: 'solve', question: 'Follow-up', threadId: 'c0a80101-0000-4000-8000-000000000003', threadRevision: 0, requestId: 'math-followup-123456789',
  };
  const saved = { thread: { id: action.threadId }, turn: { question: action.question } };
  const noGroq = () => assert.fail('Groq should not be called');
  assert.equal((await handle(request(action), env, fakeGroq(null, noGroq, { context: null }))).status, 404);
  assert.equal((await handle(request(action), env, fakeGroq(null, noGroq, { context: { revision: 1, context: [] } }))).status, 409);
  const response = await handle(request(action), env, fakeGroq(null, noGroq, { context: { saved } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), saved);
});

test('missing authorization, invalid images, and quota rejection stop the request', async () => {
  const action = { action: 'solve', question: '2 + 2' };
  const noFetch = () => assert.fail('Unexpected network call');
  assert.equal((await handle(request(action, null), env, noFetch)).status, 401);
  assert.equal((await handle(request({ action: 'transcribe', image: { ...image, mime: 'image/jpeg' } }), env, noFetch)).status, 400);
  assert.equal((await handle(request(action, 'bad'), env, fakeGroq(null))).status, 401);
  assert.equal((await handle(request(action), env, fakeGroq(null, () => assert.fail('Quota must block Groq'), { allow: false }))).status, 429);
});

test('incomplete model output fails cleanly and invalid optional figures are discarded', async () => {
  const action = { action: 'solve', question: '2 + 2' };
  assert.equal((await handle(request(action), env, fakeGroq({ answer: 'partial' }))).status, 502);
  assert.equal((await handle(request(action), env, fakeGroq(solution, undefined, { finish: 'length' }))).status, 502);
  const result = await handle(request(action), env, fakeGroq({ ...solution, visuals: [{ kind: 'triangle', vertices: [] }] }));
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).visuals, []);
});

test('new charts and composite diagrams survive the worked-solution pipeline', async () => {
  const dataChart = {
    kind: 'dataChart', title: 'Sample and fit', description: '', xLabel: 'x', yLabel: 'y',
    series: [
      { label: 'Samples', mark: 'scatter', points: [{ x: 1, y: 3 }, { x: 2, y: 5 }] },
      { label: 'Trend', mark: 'line', points: [{ x: 0, y: 1 }, { x: 3, y: 7 }] },
    ],
  };
  const answer = { ...solution, visuals: [pie, vectors, dataChart] };
  const response = await handle(request({ action: 'solve', question: 'Draw a chart and a vector diagram' }), env, fakeGroq(answer, (body) => {
    const schema = JSON.parse(body.messages[0].content.split('\nReturn only JSON matching: ')[1]);
    const variants = schema.properties.visuals.items.anyOf;
    assert.ok(variants.some((schema) => schema.properties.kind.enum.includes('diagram')));
    assert.match(body.messages[0].content, /student asks for one/);
  }, { rejectStrict: true }));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).visuals, answer.visuals);
  assert.deepEqual(readSolution({ ...solution, visuals: [histogram, ...solution.visuals] }).visuals, [histogram, ...solution.visuals]);
});

test('invalid visual data is discarded without hiding the worked answer', () => {
  const invalid = [
    { ...pie, series: [{ label: 'Bad pie', values: [-1, 2] }] },
    { ...pie, series: [{ label: 'Missing category', values: [10] }] },
    { ...histogram, values: [4] },
    { ...histogram, edges: [0, 1, 1] },
    { ...histogram, counts: [2, 3] },
    { ...vectors, shapes: [{ kind: 'svg', tone: 'ink', markup: '<svg />' }] },
    { ...vectors, shapes: [{ ...vectors.shapes[0], tone: 'url(example)' }] },
    { ...vectors, shapes: [{ kind: 'arc', tone: 'blue', center: { x: 0, y: 0 }, radius: 2, start: 0, sweep: 0 }] },
  ];
  for (const visual of invalid) {
    const result = readSolution({ ...solution, visuals: [visual] });
    assert.equal(result.answer, solution.answer);
    assert.deepEqual(result.visuals, []);
  }
});

test('pie fractions, signed stacks and histogram bin heights come from the data', () => {
  assert.deepEqual(pieParts([12, 8]).map(({ percent }) => percent), [60, 40]);
  assert.deepEqual(pieParts([0, 9]).map(({ sweep }) => sweep), [0, 360]);
  const stacked = {
    ...pie, layout: 'stacked', categories: ['A'],
    series: [4, -2, 3, -1].map((n) => ({ label: String(n), values: [n] })),
  };
  assert.deepEqual(categoryBars(stacked)[0], [
    { start: 0, end: 4 }, { start: 0, end: -2 }, { start: 4, end: 7 }, { start: -2, end: -3 },
  ]);
  assert.deepEqual(histogramBins(histogram), {
    density: true, bins: [
      { low: 0, high: 1, count: 2, height: 2 },
      { low: 1, high: 3, count: 3, height: 1.5 },
    ],
  });
  assert.equal(histogramBins({ ...histogram, edges: [0, 1, 2], values: [], counts: [1, 3] }).density, false);
});

test('plot evaluator follows math precedence and splits at discontinuities', () => {
  assert.equal(compileMathExpression('-x^2')(3), -9);
  assert.equal(compileMathExpression('(-x)^2')(3), 9);
  assert.equal(compileMathExpression('2^3^2')(0), 512);
  assert.equal(compileMathExpression('1+8/4*2-1')(0), 4);
  assert.equal(compileMathExpression('2^-2')(0), 0.25);
  assert.equal(compileMathExpression('sin(pi/2)')(0), 1);
  assert.equal(compileMathExpression('x.constructor()'), null);
  assert.equal(compileMathExpression('constructor(4)'), null);
  const segments = sampleCurve('1/(x-0.13)', -2, 2, 10, [0.13]);
  assert.ok(segments.some((segment) => segment.every((p) => p.x < 0.13)));
  assert.ok(segments.some((segment) => segment.every((p) => p.x > 0.13)));
  assert.ok(segments.every((segment) => segment[0].x > 0.13 || segment.at(-1).x < 0.13));
  assert.equal(sampleCurve('1e6*x', -2, 2, 10, []).length, 1);
});

test('database claims are private, per account, capped and reset daily', async () => {
  const db = await makeDb();
  try {
    const first = await addUser(db, 'math-first@example.test', 'First');
    const second = await addUser(db, 'math-second@example.test', 'Second');
    const claim = (who, id) => rpc(db, who, 'claim_math_request', { p_user: id });
    await assert.rejects(claim(first, first), /permission denied/);
    await assert.rejects(claim('anon', first), /permission denied/);
    for (let i = 0; i < 30; i++) assert.equal(await claim('service', first), true);
    assert.equal(await claim('service', first), false);
    assert.equal(await claim('service', second), true);
    await db.query('update public.math_usage set usage_day = usage_day - 1 where user_id = $1', [first]);
    assert.equal(await claim('service', first), true);
    await db.query('delete from auth.users where id = $1', [first]);
    assert.equal((await db.query('select 1 from public.math_usage where user_id = $1', [first])).rows.length, 0);
  } finally {
    await db.close();
  }
});

test('math threads are private, retain history, and save concurrent turns safely', async () => {
  const db = await makeDb();
  try {
    const owner = await addUser(db, 'math-owner@example.test', 'Owner');
    const other = await addUser(db, 'math-other@example.test', 'Other');
    const save = (thread, revision, requestId, question = 'Solve x + 2 = 4') =>
      rpc(db, 'service', 'math_save_turn', {
        p_user: owner, p_thread: thread, p_revision: revision, p_request: requestId, p_question: question, p_solution: solution,
      });
    await assert.rejects(rpc(db, 'anon', 'math_list_threads'), /permission denied/);
    await assert.rejects(rpc(db, owner, 'math_thread_context', { p_user: owner, p_thread: null, p_request: 'math-request-000001' }), /permission denied/);
    const first = await save(null, 0, 'math-request-000001');
    const id = first.thread.id;
    assert.deepEqual(await save(null, 0, 'math-request-000001'), first);
    assert.deepEqual(await rpc(db, owner, 'math_list_threads'), [first.thread]);
    assert.deepEqual(await rpc(db, other, 'math_list_threads'), []);
    assert.equal(await rpc(db, other, 'math_get_thread', { p_thread: id }), null);
    assert.equal(await rpc(db, 'service', 'math_thread_context', { p_user: other, p_thread: id, p_request: 'math-request-000001' }), null);
    await save(id, 1, 'math-request-000002', 'Why subtract 2?');
    assert.deepEqual(await save(id, 1, 'math-request-000003'), { conflict: true });
    for (let revision = 2; revision < 13; revision++) await save(id, revision, 'math-request-pos-' + revision, 'Follow-up ' + revision);
    const recent = await rpc(db, owner, 'math_get_thread', { p_thread: id });
    assert.equal(recent.turns.length, 12);
    assert.equal(recent.turns[0].position, 2);
    assert.equal(recent.turns.at(-1).position, 13);
    const earlier = await rpc(db, owner, 'math_get_thread', { p_thread: id, p_before: recent.turns[0].position });
    assert.deepEqual(earlier.turns, [first.turn]);
    const context = await rpc(db, 'service', 'math_thread_context', { p_user: owner, p_thread: id, p_request: 'math-request-new' });
    assert.equal(context.revision, 13);
    assert.equal(context.context.length, 6);
    assert.equal(context.context[0].question, first.turn.question);
    assert.equal(context.context.at(-1).question, 'Follow-up 12');
    assert.deepEqual(context.context.at(-1).visuals, solution.visuals);
    assert.equal(context.context.filter((turn) => turn.visuals).length, 1);
    await db.query('delete from auth.users where id = $1', [owner]);
    assert.equal((await db.query('select * from public.math_turns')).rows.length, 0);
  } finally {
    await db.close();
  }
});
