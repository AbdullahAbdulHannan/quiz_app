// Tests the Supabase migrations on a real Postgres. Run: npm test (from supabase/test)
import { makeDb, rpc, addUser } from './harness.mjs';

const db = await makeDb();
let fails = 0;
let count = 0;
const ok = (c, m) => {
  count++;
  if (!c) {
    fails++;
    console.log('FAIL', m);
  } else console.log('ok  ', m);
};
// expect an error whose message matches
async function bad(who, fn, args, re, m) {
  try {
    await rpc(db, who, fn, args);
    ok(false, `${m} (no error)`);
  } catch (e) {
    ok(re.test(e.message), `${m} [${e.message.slice(0, 70)}]`);
  }
}
const R = (who, fn, args) => rpc(db, who, fn, args);
const sql = (q, p) => db.query(q, p);

await db.query('update settings set lobby_minutes = 0'); // the older checks assume questions start right at the start time
const admin = await addUser(db, 'admin@test.dev', 'Admin Hannan');
const ali = await addUser(db, 'ali@test.dev', 'Ali');
const sara = await addUser(db, 'sara@test.dev', 'Sara');
const omar = await addUser(db, 'omar@test.dev', 'Omar');
const temp = await addUser(db, 'temp@test.dev', 'Temp');
await sql(`update profiles set role='admin' where id=$1`, [admin]);
ok((await sql('select count(*)::int n from profiles')).rows[0].n === 5, 'sign-up trigger creates a profile for every user');
ok((await sql(`select name from profiles where id=$1`, [ali])).rows[0].name === 'Ali', 'profile name comes from sign-up metadata');

// ------------------------------------------------------------ permissions
await bad('anon', 'list_contests', {}, /permission denied/, 'signed-out users cannot call the API');
await bad('anon', 'get_app_config', {}, /permission denied/, 'signed-out users cannot read config');
try {
  await db.exec('set role authenticated');
  await db.exec('select * from public.questions');
  ok(false, 'direct table read blocked');
} catch (e) {
  ok(/permission denied/.test(e.message), 'players cannot read tables directly (questions hold the answers)');
} finally {
  await db.exec('reset role');
}
for (const t of ['orders', 'profiles', 'answers', 'tutor_sessions', 'outbox', 'settings']) {
  try {
    await db.exec('set role authenticated');
    await db.exec(`select * from public.${t}`);
    ok(false, `${t} readable`);
  } catch (e) {
    ok(/permission denied/.test(e.message), `table ${t} is not readable by players`);
  } finally {
    await db.exec('reset role');
  }
}
await bad(ali, 'mark_order_paid', { p_order_id: 1 }, /permission denied/, 'players cannot call the webhook function');
await bad(ali, 'claim_outbox', {}, /permission denied/, 'players cannot read the email outbox');
await bad(ali, '_mark_paid', { p_order_id: 1 }, /permission denied/, 'internal helpers are not callable');
await bad(ali, 'admin_stats', {}, /Admins only/, 'players cannot call admin functions');
await bad(ali, 'admin_approve_order', { p_id: 1 }, /Admins only/, 'players cannot approve payments');
await bad(null, 'list_contests', {}, /Sign in required/, 'no login means no data');
await bad('service', 'list_contests', {}, /Sign in required/, 'the service role is not a player (no login, no player data)');

// ------------------------------------------------------------ contests
const hour = 3600 * 1000;
const mkQs = () => [0, 1, 2].map((i) => ({ text: `Q${i + 1}?`, options: ['a', 'b', 'c'], correctIndex: i, explanation: `Because ${i}` }));
const create = (who, over = {}) =>
  R(who, 'admin_save_contest', { p_id: null, p: { title: 'Free Cup', description: 'd', category: 'Science', startAt: Date.now() + hour, perQuestionSeconds: 10, questions: mkQs(), ...over } });

await bad(admin, 'admin_save_contest', { p_id: null, p: { title: '', startAt: Date.now(), perQuestionSeconds: 10, questions: mkQs() } }, /Title is required/, 'contest needs a title');
await bad(admin, 'admin_save_contest', { p_id: null, p: { title: 'x', startAt: Date.now(), perQuestionSeconds: 2, questions: mkQs() } }, /5 to 120/, 'seconds per question range enforced');
await bad(admin, 'admin_save_contest', { p_id: null, p: { title: 'x', startAt: Date.now(), perQuestionSeconds: 10, questions: [{ text: 'q', options: ['a', 'b'], correctIndex: 5 }] } }, /pick the correct option/, 'correct option must exist');
await bad(admin, 'admin_save_contest', { p_id: null, p: { title: 'x', startAt: Date.now(), perQuestionSeconds: 10, questions: [{ text: 'q', options: ['a', ''], correctIndex: 0 }] } }, /option is empty/, 'empty options rejected');
await bad(ali, 'admin_save_contest', { p_id: null, p: {} }, /Admins only/, 'players cannot create contests');

const cid = await create(admin);
const draft = await create(admin, { title: 'Hidden draft', status: 'draft' });
let list = await R(ali, 'list_contests');
ok(list.length === 1 && list[0].title === 'Free Cup', 'players see published contests only');
ok(list[0].phase === 'upcoming' && list[0].joined === false && list[0].questionCount === 3, 'upcoming contest summary');
await bad(ali, 'contest_state', { p_id: draft }, /Contest not found/, 'drafts are invisible');
await bad(ali, 'join_contest', { p_id: draft }, /Contest not found/, 'cannot join a draft');

ok((await R(ali, 'join_contest', { p_id: cid })).joined === true, 'joining is free (no payment anywhere)');
await R(ali, 'join_contest', { p_id: cid }); // idempotent
ok((await R(ali, 'list_contests'))[0].players === 1, 'joining twice counts once');
let st = await R(ali, 'contest_state', { p_id: cid });
ok(st.phase === 'upcoming' && st.startsInMs > 0 && !st.question, 'upcoming state has a countdown and no question');
await bad(ali, 'submit_answer', { p_contest: cid, p_question: 1, p_choice: 0 }, /No question is live/, 'cannot answer before the start');
await bad(ali, 'get_certificate', { p_id: cid }, /after the contest ends/, 'no certificate before the contest ends');

// go live: question 1 (index 0)
const setStart = (secsAgo) => sql(`update contests set start_at = now() - make_interval(secs => $1) where id = $2`, [secsAgo, cid]);
await setStart(2);
st = await R(ali, 'contest_state', { p_id: cid });
ok(st.phase === 'live' && st.index === 0 && st.question.text === 'Q1?', 'live on question 1');
ok(!/correctIndex|correct_index|explanation/i.test(JSON.stringify(st)), 'the correct answer and explanation are never sent while a question is live');
const q1 = st.question.id;
await bad(ali, 'submit_answer', { p_contest: cid, p_question: q1 + 99, p_choice: 0 }, /closed/, 'only the live question accepts answers');
await bad(temp, 'submit_answer', { p_contest: cid, p_question: q1, p_choice: 0 }, /Join the contest first/, 'only joined players can answer');
await bad(ali, 'submit_answer', { p_contest: cid, p_question: q1, p_choice: 9 }, /Invalid choice/, 'invalid choice rejected');
await R(ali, 'submit_answer', { p_contest: cid, p_question: q1, p_choice: 0 }); // correct
await bad(ali, 'submit_answer', { p_contest: cid, p_question: q1, p_choice: 1 }, /Already answered/, 'double answer blocked');
const p1 = (await sql(`select points from answers where user_id=$1 and question_id=$2`, [ali, q1])).rows[0].points;
ok(p1 >= 170 && p1 <= 200, `fast correct answer earns speed bonus (${p1} pts)`);
await R(sara, 'join_contest', { p_id: cid }); // joining a live contest is allowed
await R(omar, 'join_contest', { p_id: cid });
await R(sara, 'submit_answer', { p_contest: cid, p_question: q1, p_choice: 2 }); // wrong
ok((await sql(`select points from answers where user_id=$1 and question_id=$2`, [sara, q1])).rows[0].points === 0, 'wrong answer scores 0');
st = await R(ali, 'contest_state', { p_id: cid });
ok(st.myChoice === 0 && st.leaderboard[0].name === 'Ali', 'live state shows my choice and a top-5 board');

// question 2 (index 1)
await setStart(12);
st = await R(sara, 'contest_state', { p_id: cid });
ok(st.index === 1 && st.myChoice === null, 'question 2 is live and unanswered');
const q2 = st.question.id;
await bad(ali, 'submit_answer', { p_contest: cid, p_question: q1, p_choice: 0 }, /closed/, 'previous question has closed');
await R(ali, 'submit_answer', { p_contest: cid, p_question: q2, p_choice: 1 });
await R(sara, 'submit_answer', { p_contest: cid, p_question: q2, p_choice: 1 });
// question 3 (index 2): Ali answers wrong, Sara skips, Omar never answers anything
await setStart(22);
const q3 = (await R(ali, 'contest_state', { p_id: cid })).question.id;
await R(ali, 'submit_answer', { p_contest: cid, p_question: q3, p_choice: 0 });

// ---- finished: standings, percentages, review
await setStart(3600);
st = await R(ali, 'contest_state', { p_id: cid });
ok(st.phase === 'finished' && st.leaderboard.length === 3, 'finished contest shows full standings');
const by = Object.fromEntries(st.leaderboard.map((r) => [r.name, r]));
ok(by.Ali.rank === 1 && by.Sara.rank === 2 && by.Omar.rank === 3, 'ranks follow points');
ok(by.Ali.percent === 67 && by.Sara.percent === 33 && by.Omar.percent === 0, 'percentage = correct answers / questions');
ok(st.myRank === 1 && st.completed === true && st.participants === 3, 'my rank, completion and participant count');
ok(st.review.length === 3 && st.review[0].correctIndex === 0 && st.review[0].explanation === 'Because 0', 'review shows correct answers after the contest');
ok(st.review[2].myChoice === 0 && st.review[1].points >= 100, 'review shows my choices and points');
const sSara = await R(sara, 'contest_state', { p_id: cid });
ok(sSara.completed === true && sSara.myRank === 2, 'answering half the questions counts as completed');
const sOmar = await R(omar, 'contest_state', { p_id: cid });
ok(sOmar.completed === false && sOmar.myRank === 3, 'joining without answering is not completed');
const sTemp = await R(temp, 'contest_state', { p_id: cid });
ok(sTemp.leaderboard.length === 3 && sTemp.review.length === 0 && sTemp.myRank === null, 'anyone signed in can read a finished contest leaderboard, but only players get the review');
await bad(temp, 'join_contest', { p_id: cid }, /finished/, 'cannot join a finished contest');
list = await R(ali, 'list_contests');
const fin = list.find((x) => x.id === cid);
ok(fin.phase === 'finished' && fin.myRank === 1 && fin.myPercent === 67 && fin.completed === true, 'past contest list carries my rank and percentage');

// ---- certificates
const cert = await R(ali, 'get_certificate', { p_id: cid });
ok(cert.rank === 1 && cert.participants === 3 && cert.correct === 2 && cert.total === 3 && cert.percent === 67, 'certificate data: rank, participants, correct, percent');
ok(cert.name === 'Ali' && cert.contestTitle === 'Free Cup' && cert.topPercent === 34, 'certificate name, title and top percent');
ok(/^QH-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(cert.certNo), `certificate number format (${cert.certNo})`);
ok((await R(ali, 'get_certificate', { p_id: cid })).certNo === cert.certNo, 'certificate number is stable');
ok((await R(sara, 'get_certificate', { p_id: cid })).certNo !== cert.certNo, 'certificate numbers differ per player');
await bad(omar, 'get_certificate', { p_id: cid }, /completed the contest/, 'no certificate without completing');
await bad(temp, 'get_certificate', { p_id: cid }, /did not take part/, 'no certificate without taking part');

// ---- screenshot reports
ok((await R(ali, 'report_screenshot', { p_contest: cid })) === 1, 'first screenshot report counted');
ok((await R(ali, 'report_screenshot', { p_contest: cid })) === 2, 'second screenshot report counted');
ok((await R(temp, 'report_screenshot', { p_contest: cid })) === 0, 'non-players cannot create reports');
const adm = await R(admin, 'admin_get_contest', { p_id: cid });
ok(adm.leaderboard.find((r) => r.name === 'Ali').flags === 2 && adm.questions[0].correctIndex === 0, 'admin sees screenshot flags and the answers');
await bad(admin, 'admin_save_contest', { p_id: cid, p: { title: 'x', startAt: Date.now() + hour, perQuestionSeconds: 10, questions: mkQs() } }, /cannot be edited/, 'started contests are locked');

// ---- home summary
const nextCup = await create(admin, { title: 'Next Cup', startAt: Date.now() + 2 * hour });
let home = await R(ali, 'home_summary');
ok(home.name === 'Ali' && home.stats.played === 1 && home.stats.completed === 1 && home.stats.bestRank === 1, 'home stats: played, completed, best rank');
ok(home.stats.avgPercent === 67 && home.stats.podiums === 1 && home.stats.totalPoints > 300, 'home stats: average, podiums, points');
ok(home.active.length === 1 && home.active[0].id === nextCup && home.recent.length === 1 && home.nextSession === null, 'home lists upcoming contests, recent results, no session yet');
home = await R(temp, 'home_summary');
ok(home.stats.played === 0 && home.stats.bestRank === null && home.stats.avgPercent === 0, 'new player has empty stats');
const results = await R(ali, 'my_results');
ok(results.length === 1 && results[0].rank === 1 && results[0].completed === true, 'my_results lists finished contests');

// ---- ties share a rank
const c2 = await create(admin, { title: 'Tie Cup', questions: [mkQs()[0]] });
await sql(`update contests set start_at = now() - interval '2 seconds' where id = $1`, [c2]);
const tq = (await R(ali, 'join_contest', { p_id: c2 })) && (await R(ali, 'contest_state', { p_id: c2 })).question.id;
await R(sara, 'join_contest', { p_id: c2 });
await R(omar, 'join_contest', { p_id: c2 });
await R(ali, 'submit_answer', { p_contest: c2, p_question: tq, p_choice: 0 });
await R(sara, 'submit_answer', { p_contest: c2, p_question: tq, p_choice: 0 });
await sql(`update answers set points = 150 where question_id = $1`, [tq]); // identical scores
await sql(`update contests set start_at = now() - interval '1 hour' where id = $1`, [c2]);
const tie = (await R(ali, 'contest_state', { p_id: c2 })).leaderboard.map((r) => r.rank);
ok(JSON.stringify(tie) === '[1,1,3]', `equal scores share a rank (${tie})`);

// ---- profile
await bad(ali, 'update_my_name', { p_name: 'A' }, /Enter your name/, 'name too short');
await R(ali, 'update_my_name', { p_name: '  Ali Khan ' });
const prof = await R(ali, 'get_my_profile');
ok(prof.name === 'Ali Khan' && prof.email === 'ali@test.dev' && prof.role === 'user', 'profile reads back');
ok((await R(admin, 'get_my_profile')).role === 'admin', 'admin role comes from the profiles table only');

// ------------------------------------------------------------ tutoring
const cfg = await R(ali, 'get_app_config');
ok(cfg.sessionTypes.length === 2 && cfg.sessionTypes[0].pricePkr === 1000 && cfg.cardEnabled === false, 'app config: session prices and card flag');
await bad(ali, 'session_slots', { p_minutes: 45, p_days: 7 }, /Pick a session length/, 'unknown session length rejected');
let slots = await R(ali, 'session_slots', { p_minutes: 30, p_days: 10 });
const localOf = (ms) => new Date(ms + 300 * 60000);
ok(slots.length > 20, `slots are offered (${slots.length})`);
ok(slots.every((ms) => ms >= Date.now() + 55 * 60000), 'every slot respects the minimum lead time');
ok(slots.every((ms) => { const l = localOf(ms); const h = l.getUTCHours() + l.getUTCMinutes() / 60; return l.getUTCDay() >= 1 && l.getUTCDay() <= 6 && h >= 16 && h <= 21.5; }), 'slots fall inside tutor hours (Mon-Sat, 4-10 pm Karachi)');
const hourSlots = await R(ali, 'session_slots', { p_minutes: 60, p_days: 10 });
ok(hourSlots.every((ms) => { const l = localOf(ms); return l.getUTCHours() + l.getUTCMinutes() / 60 <= 21; }), '60-minute slots end by 10 pm');

await bad(ali, 'book_session', { p_topic: 'ab', p_notes: '', p_minutes: 30, p_start_ms: slots[0] }, /what you need help with/, 'topic required');
await bad(ali, 'book_session', { p_topic: 'Limits', p_notes: '', p_minutes: 30, p_start_ms: Date.now() + 5 * 60000 }, /at least 60 minutes ahead/, 'lead time enforced');
await bad(ali, 'book_session', { p_topic: 'Limits', p_notes: '', p_minutes: 30, p_start_ms: slots[0] + 6.5 * hour }, /outside the tutor/, 'outside hours rejected');
const b1 = await R(ali, 'book_session', { p_topic: 'Limits in calculus', p_notes: 'stuck on epsilon-delta', p_minutes: 30, p_start_ms: slots[0] });
ok(b1.status === 'unpaid' && b1.durationMin === 30 && b1.startAt === slots[0], 'booking created unpaid');
await bad(sara, 'book_session', { p_topic: 'Same slot', p_notes: '', p_minutes: 30, p_start_ms: slots[0] }, /just taken/, 'double booking blocked');
await bad(sara, 'book_session', { p_topic: 'Overlap', p_notes: '', p_minutes: 60, p_start_ms: slots[0] - 30 * 60000 }, /./, 'overlapping longer session blocked or invalid');
ok(!(await R(sara, 'session_slots', { p_minutes: 30, p_days: 10 })).includes(slots[0]), 'held slot disappears from the list');
ok((await R(sara, 'my_sessions')).length === 0 && (await R(ali, 'my_sessions')).length === 1, 'players see only their own bookings');

await bad(ali, 'submit_manual_payment', { p_session_id: b1.id, p_reference: 'ab' }, /transaction ID/, 'short transaction id rejected');
await bad(sara, 'submit_manual_payment', { p_session_id: b1.id, p_reference: 'JC123456' }, /Booking not found/, 'cannot pay for someone else');
const pay1 = await R(ali, 'submit_manual_payment', { p_session_id: b1.id, p_reference: 'JC123456' });
ok(pay1.status === 'pending', 'manual payment submitted');
const mails = async (to) => (await sql(`select * from outbox where to_email = $1 order by id`, [to])).rows;
ok((await mails('admin@test.dev')).some((m) => m.subject.includes('payment to review') && m.body.includes('JC123456')), 'admin is emailed about the new payment');
await bad(ali, 'submit_manual_payment', { p_session_id: b1.id, p_reference: 'JC999999' }, /not awaiting payment/, 'cannot pay twice for one booking');
const b2 = await R(sara, 'book_session', { p_topic: 'Integration', p_notes: '', p_minutes: 30, p_start_ms: slots[2] });
await bad(sara, 'submit_manual_payment', { p_session_id: b2.id, p_reference: 'jc123456' }, /already been used/, 'a transaction id cannot be reused (case-insensitive)');

await bad(sara, 'admin_approve_order', { p_id: 1 }, /Admins only/, 'players cannot approve');
const ord1 = (await R(admin, 'admin_orders', { p_status: 'pending' }))[0];
ok(ord1.userEmail === 'ali@test.dev' && ord1.amountPkr === 1000 && ord1.payerReference === 'JC123456', 'admin sees pending payments with payer details');
await sql(`update settings set meeting_url = 'https://meet.google.com/tutor-room'`);
await R(admin, 'admin_approve_order', { p_id: ord1.id });
let mine = await R(ali, 'my_sessions');
ok(mine[0].status === 'confirmed', 'approval confirms the booking');
ok((await sql(`select meeting_link l from tutor_sessions where id=$1`, [b1.id])).rows[0].l === 'https://meet.google.com/tutor-room', 'approval attaches the tutor Google Meet link from settings');
ok(mine[0].meetingLink === '' && mine[0].hasLink === true && mine[0].canJoin === false, 'the link is hidden from the player until the join window opens');
ok(mine[0].joinOpensAt === mine[0].startAt - 10 * 60000, 'join window opens 10 minutes before the start');
ok((await mails('ali@test.dev')).some((m) => m.subject.includes('session is confirmed') && !m.body.includes('meet.google.com') && m.body.includes('unlocks 10 minutes')), 'confirmation email explains the join window without exposing the link');
ok((await R(admin, 'admin_approve_order', { p_id: ord1.id })).already === true, 'approving twice is harmless');
await bad(ali, 'cancel_session', { p_id: b1.id }, /Only unpaid/, 'paid bookings cannot be cancelled by the player');
home = await R(ali, 'home_summary');
ok(home.nextSession && home.nextSession.id === b1.id && home.nextSession.status === 'confirmed', 'home shows the next session');

// reminders
await sql(`update tutor_sessions set start_at = now() + interval '30 minutes' where id = $1`, [b1.id]);
ok((await R('service', 'queue_session_reminders')) === 1, 'reminder queued for a session starting within the hour');
ok((await R('service', 'queue_session_reminders')) === 0, 'reminder is queued only once');
ok((await mails('ali@test.dev')).some((m) => m.subject.includes('starts soon')), 'reminder email is in the outbox');
await bad(ali, 'queue_session_reminders', {}, /permission denied/, 'players cannot trigger reminders');

// outbox claiming (what the send-notifications function does)
const claimed = await R('service', 'claim_outbox', { p_limit: 50 });
ok(claimed.length >= 3 && claimed.every((m) => m.to && m.subject && m.body), `outbox rows are claimed (${claimed.length})`);
await R('service', 'finish_outbox', { p_id: claimed[0].id, p_ok: true });
await R('service', 'finish_outbox', { p_id: claimed[1].id, p_ok: false, p_error: 'boom' });
const again = await R('service', 'claim_outbox', { p_limit: 50 });
ok(!again.some((m) => m.id === claimed[0].id) && again.some((m) => m.id === claimed[1].id), 'sent mail is not claimed again, failed mail is retried');

// complete + rate
await bad(ali, 'rate_session', { p_id: b1.id, p_rating: 5 }, /after the session is completed/, 'cannot rate before completion');
await R(admin, 'admin_set_session_status', { p_id: b1.id, p_status: 'completed' });
await bad(ali, 'rate_session', { p_id: b1.id, p_rating: 9 }, /1 to 5/, 'rating range enforced');
await R(ali, 'rate_session', { p_id: b1.id, p_rating: 5, p_review: 'great' });
ok((await R(ali, 'my_sessions'))[0].rating === 5, 'rating saved');

// cancel an unpaid booking frees the slot
slots = await R(ali, 'session_slots', { p_minutes: 30, p_days: 10 });
const tb = await R(temp, 'book_session', { p_topic: 'Cancel me', p_notes: '', p_minutes: 30, p_start_ms: slots[0] });
ok(!(await R(ali, 'session_slots', { p_minutes: 30, p_days: 10 })).includes(slots[0]), 'new booking holds its slot');
await R(temp, 'cancel_session', { p_id: tb.id });
ok((await R(ali, 'session_slots', { p_minutes: 30, p_days: 10 })).includes(slots[0]), 'cancelling frees the slot');

// ------------------------------------------------------------ card payments
const s2 = await R(sara, 'book_session', { p_topic: 'Card session', p_notes: '', p_minutes: 30, p_start_ms: slots[0] });
await bad(sara, 'create_card_order', { p_session_id: s2.id }, /not set up yet/, 'card checkout is off until enabled');
await sql(`update settings set card_enabled = true`);
await bad(sara, 'create_card_order', { p_session_id: s2.id }, /not set up for this session length/, 'card checkout needs a Creem product id');
await sql(`update session_types set creem_product_id = 'prod_s30' where minutes = 30`);
ok((await R(sara, 'get_app_config')).sessionTypes[0].cardReady === true, 'config says card is ready for 30 minutes');
await bad(ali, 'create_card_order', { p_session_id: s2.id }, /Booking not found/, 'cannot start checkout for someone else');
const card = await R(sara, 'create_card_order', { p_session_id: s2.id });
ok(card.productId === 'prod_s30' && card.usd === 6 && card.email === 'sara@test.dev', 'card order returns product, price and email');
ok((await R('service', 'mark_order_paid', { p_order_id: card.orderId, p_product_id: 'prod_other' })).ignored === 'product mismatch', 'webhook for a different product is ignored');
ok((await R('service', 'mark_order_paid', { p_order_id: 99999, p_product_id: 'prod_s30' })).ignored === 'unknown order', 'webhook for an unknown order is ignored');
ok((await sql(`select status from orders where id=$1`, [card.orderId])).rows[0].status === 'awaiting', 'ignored webhook leaves the order awaiting');
ok((await R('service', 'mark_order_paid', { p_order_id: card.orderId, p_product_id: 'prod_s30' })).ok === true, 'matching webhook marks it paid');
const sc = (await R(sara, 'my_sessions')).find((x) => x.id === s2.id);
ok(sc.status === 'confirmed' && sc.hasLink === true, 'card payment confirms the booking and attaches the meeting link');
ok((await R('service', 'mark_order_paid', { p_order_id: card.orderId, p_product_id: 'prod_s30' })).already === true, 'replayed webhook does nothing');

// abandoned checkout can be cancelled
const s3 = await R(sara, 'book_session', { p_topic: 'Abandon', p_notes: '', p_minutes: 30, p_start_ms: slots[1] });
const ab = await R(sara, 'create_card_order', { p_session_id: s3.id });
await R(sara, 'cancel_card_order', { p_order_id: ab.orderId });
ok((await sql(`select status from orders where id=$1`, [ab.orderId])).rows[0].status === 'rejected', 'abandoned card order can be cancelled');

// clash: Sara's card payment lands after her hold lapsed and Ali took the slot
const slotsB = await R(ali, 'session_slots', { p_minutes: 30, p_days: 10 });
const S = slotsB[3];
const sc1 = await R(sara, 'book_session', { p_topic: 'Sara holds it', p_notes: '', p_minutes: 30, p_start_ms: S });
const cardB = await R(sara, 'create_card_order', { p_session_id: sc1.id });
await sql(`update tutor_sessions set hold_until = now() - interval '1 hour' where id = $1`, [sc1.id]);
const sc2 = await R(ali, 'book_session', { p_topic: 'Ali takes it', p_notes: '', p_minutes: 30, p_start_ms: S });
ok(sc2.status === 'unpaid', 'a slot can be booked once an unpaid hold has lapsed');
await R(ali, 'submit_manual_payment', { p_session_id: sc2.id, p_reference: 'JC-CLASH-1' });
await R(admin, 'admin_approve_order', { p_id: (await R(admin, 'admin_orders', { p_status: 'pending' })).find((o) => o.payerReference === 'JC-CLASH-1').id });
const clash = await R('service', 'mark_order_paid', { p_order_id: cardB.orderId, p_product_id: 'prod_s30' });
ok(clash.clash === true, 'late payment on a taken slot is flagged as a clash');
ok((await R(sara, 'my_sessions')).find((x) => x.id === sc1.id).status === 'pending', 'clashing booking stays pending, not confirmed');
ok((await sql(`select count(*)::int n from tutor_sessions where start_at = to_timestamp($1/1000.0) and status = 'confirmed'`, [S])).rows[0].n === 1, 'only one confirmed booking per slot');
ok((await mails('admin@test.dev')).some((m) => m.subject.includes('Payment clash')), 'admin is emailed about the clash');
const adminSessions = await R(admin, 'admin_sessions');
ok(adminSessions.find((x) => x.id === sc1.id).paid === 1, 'admin list shows the clashing booking as paid');
await R(admin, 'admin_set_session_status', { p_id: sc1.id, p_status: 'cancelled' });
ok((await mails('sara@test.dev')).some((m) => m.subject.includes('was cancelled')), 'cancelled player is emailed');

// manual payment after the hold lapsed and the slot went elsewhere
const slotsC = await R(ali, 'session_slots', { p_minutes: 30, p_days: 10 });
const X = slotsC[5];
const sx = await R(sara, 'book_session', { p_topic: 'Slow payer', p_notes: '', p_minutes: 30, p_start_ms: X });
await sql(`update tutor_sessions set hold_until = now() - interval '1 hour' where id = $1`, [sx.id]);
const ox = await R(omar, 'book_session', { p_topic: 'Quick payer', p_notes: '', p_minutes: 30, p_start_ms: X });
await bad(sara, 'submit_manual_payment', { p_session_id: sx.id, p_reference: 'SLOW-0001' }, /slot was taken/, 'paying for a slot someone else took is refused');

// rejection and retry
await R(omar, 'submit_manual_payment', { p_session_id: ox.id, p_reference: 'REJ-1234' });
const rej = (await R(admin, 'admin_orders', { p_status: 'pending' })).find((o) => o.payerReference === 'REJ-1234');
await R(admin, 'admin_reject_order', { p_id: rej.id });
ok((await R(omar, 'my_sessions'))[0].status === 'unpaid', 'rejected payment puts the booking back to unpaid');
ok((await mails('omar@test.dev')).some((m) => m.subject.includes('could not confirm')), 'rejected player is emailed');
await R(omar, 'submit_manual_payment', { p_session_id: ox.id, p_reference: 'REJ-1234' });
ok(true, 'a rejected transaction id can be tried again');
await bad(admin, 'admin_reject_order', { p_id: rej.id }, /waiting for review/, 'only pending payments can be rejected');

// admin link override + settings
await bad(admin, 'admin_set_session_link', { p_id: b1.id, p_link: 'not a link' }, /full meeting link/, 'meeting link must be a URL');
await R(admin, 'admin_set_session_link', { p_id: b1.id, p_link: 'https://meet.google.com/abc-defg-hij' });
ok((await R(admin, 'admin_sessions')).find((x) => x.id === b1.id).meetingLink === 'https://meet.google.com/abc-defg-hij', 'admin can replace the meeting link and sees it');
// join window: link released only from 10 minutes before the start until 15 minutes after the end
const win = async (offsetMin) => {
  await sql(`update tutor_sessions set start_at = now() + make_interval(mins => $2), status = 'confirmed' where id = $1`, [b1.id, offsetMin]);
  return (await R(ali, 'my_sessions')).find((x) => x.id === b1.id);
};
let w = await win(30);
ok(w.meetingLink === '' && !w.canJoin, '30 min before: no link, cannot join');
w = await win(9);
ok(w.meetingLink === 'https://meet.google.com/abc-defg-hij' && w.canJoin, '9 min before: link released');
w = await win(-10);
ok(w.canJoin, 'during the session: can join');
w = await win(-30 - 20);
ok(!w.canJoin && w.meetingLink === '', '20 min after the end: link withdrawn');
await sql(`update tutor_sessions set status = 'cancelled' where id = $1`, [b1.id]);
await sql(`update tutor_sessions set start_at = now() + make_interval(mins => 5), status = 'confirmed' where id = $1`, [b1.id]);
await sql(`update tutor_sessions set status = 'cancelled' where id = $1`, [b1.id]);
ok(!(await R(ali, 'my_sessions')).find((x) => x.id === b1.id).canJoin, 'cancelled sessions cannot be joined');
await sql(`update tutor_sessions set start_at = now() + interval '2 days', status = 'confirmed' where id = $1`, [b1.id]);

// ------------------------------------------------------------ admin numbers
const stats = await R(admin, 'admin_stats');
ok(stats.users === 5, 'stats: users');
ok(stats.revenuePkr === 2000, `stats: manual revenue (${stats.revenuePkr})`);
ok(stats.revenueUsd === 12, `stats: card revenue (${stats.revenueUsd})`);
ok(stats.pendingPayments === 1, 'stats: pending payments');
const adminList = await R(admin, 'admin_list_contests');
ok(adminList.length >= 4 && adminList.some((c) => c.status === 'draft'), 'admin sees drafts too');
await R(admin, 'admin_delete_contest', { p_id: draft });
ok((await R(admin, 'admin_list_contests')).every((c) => c.id !== draft), 'admin can delete a contest');


// ------------------------------------------------------------ lobby
await sql(`update settings set lobby_minutes = 5`);
const mkContest = async (title, startSql, n = 3, per = 20) => {
  const id = (await sql(`insert into contests (title, start_at, per_question_seconds, announced) values ($1, ${startSql}, $2, true) returning id`, [title, per])).rows[0].id;
  for (let i = 0; i < n; i++) await sql(`insert into questions (contest_id, position, text, options, correct_index) values ($1,$2,$3,'["a","b","c"]',1)`, [id, i, `Q${i + 1}`]);
  return id;
};
const lob = await mkContest('Lobby Cup', `now() - interval '2 minutes'`);
let ls = await R(sara, 'contest_state', { p_id: lob });
ok(ls.phase === 'lobby' && ls.contest.phase === 'lobby', 'two minutes after the start time the contest is in the lobby');
ok(ls.lobbyEndsAt > Date.now() + 2.5 * 60000 && ls.lobbyEndsAt < Date.now() + 3.5 * 60000, 'lobby ends 5 minutes after the start time');
ok(ls.question === undefined, 'no question is sent during the lobby');
await R(sara, 'join_contest', { p_id: lob });
await R(omar, 'join_contest', { p_id: lob });
ok((await R(sara, 'contest_state', { p_id: lob })).registered === 2 && (await R(sara, 'contest_state', { p_id: lob })).present === 0, 'registered counts joiners, present starts at 0');
ls = await R(sara, 'contest_ping', { p_id: lob });
ok(ls.present === 1 && ls.registered === 2, 'ping marks the player as present');
await R(omar, 'contest_ping', { p_id: lob });
ok((await R(sara, 'contest_ping', { p_id: lob })).present === 2, 'present grows as players arrive');
await R(temp, 'contest_ping', { p_id: lob });
ok((await R(sara, 'contest_state', { p_id: lob })).present === 2, 'someone who has not joined is not counted as present');
await sql(`update contest_presence set seen_at = now() - interval '60 seconds' where user_id = $1`, [omar]);
ok((await R(sara, 'contest_state', { p_id: lob })).present === 1, 'players who stop pinging drop out of the present count');
await bad(sara, 'submit_answer', { p_contest: lob, p_question: 1, p_choice: 1 }, /No question is live/, 'answers are refused during the lobby');
await R(temp, 'join_contest', { p_id: lob });
ok(true, 'joining is still allowed during the lobby');
await sql(`update contests set start_at = now() - interval '5 minutes 5 seconds' where id = $1`, [lob]);
ls = await R(sara, 'contest_state', { p_id: lob });
ok(ls.phase === 'live' && ls.index === 0 && ls.question.text === 'Q1', 'when the lobby ends question 1 opens');
const up = await mkContest('Later Cup', `now() + interval '1 hour'`);
ls = await R(sara, 'contest_state', { p_id: up });
ok(ls.phase === 'upcoming' && ls.registered === 0 && ls.startsInMs > 3500000, 'before the start time: upcoming with a registered count');
await sql(`update contests set start_at = now() - interval '5 minutes' - interval '20 seconds' * 3 - interval '1 second' where id = $1`, [up]);
ok((await R(sara, 'contest_state', { p_id: up })).phase === 'finished', 'finish time includes the lobby (start + 5 min + questions)');
const hs = await R(sara, 'home_summary');
ok(hs.active.some((c) => c.id === lob), 'a contest in its live phase stays on Home');

// ------------------------------------------------------------ notifications
await bad('anon', 'register_push_token', { p_token: 'ExponentPushToken[x]' }, /permission denied/, 'signed-out users cannot register tokens');
await bad(sara, 'register_push_token', { p_token: 'garbage' }, /Invalid push token/, 'malformed token refused');
await R(sara, 'register_push_token', { p_token: 'ExponentPushToken[sara-phone]', p_platform: 'android' });
await R(omar, 'register_push_token', { p_token: 'ExponentPushToken[omar-phone]', p_platform: 'ios' });
await R(admin, 'register_push_token', { p_token: 'ExponentPushToken[admin-phone]', p_platform: 'android' });
await R(sara, 'register_push_token', { p_token: 'ExponentPushToken[sara-phone]', p_platform: 'android' });
ok((await sql(`select count(*)::int n from push_tokens`)).rows[0].n === 3, 'registering the same token twice keeps one row');
await R(omar, 'register_push_token', { p_token: 'ExponentPushToken[sara-phone]', p_platform: 'ios' });
ok((await sql(`select user_id from push_tokens where token = 'ExponentPushToken[sara-phone]'`)).rows[0].user_id === omar, 'a device that signs in as someone else moves to that account');
await R(sara, 'register_push_token', { p_token: 'ExponentPushToken[sara-phone]', p_platform: 'android' });
const prefs0 = await R(sara, 'get_notification_prefs');
ok(['contests', 'sessions', 'daily', 'news'].every((k) => prefs0[k] === true) && Object.keys(prefs0).length === 4, 'all notification types are on by default');
await R(sara, 'set_notification_prefs', { p: { daily: false } });
ok((await R(sara, 'get_notification_prefs')).daily === false && (await R(sara, 'get_notification_prefs')).contests === true, 'players can turn one type off');

// admin broadcasts
await sql(`delete from push_outbox`);
await bad(sara, 'admin_send_broadcast', { p_title: 'Hi', p_body: 'x', p_audience: 'all' }, /Admins only/, 'players cannot broadcast');
await bad(admin, 'admin_send_broadcast', { p_title: '', p_body: 'x', p_audience: 'all' }, /Title/, 'broadcast needs a title');
await bad(admin, 'admin_send_broadcast', { p_title: 'x'.repeat(61), p_body: 'x', p_audience: 'all' }, /Title/, 'broadcast title length limit');
await bad(admin, 'admin_send_broadcast', { p_title: 'Hi', p_body: 'x'.repeat(179), p_audience: 'all' }, /Message/, 'broadcast message length limit');
await bad(admin, 'admin_send_broadcast', { p_title: 'Hi', p_body: 'x', p_audience: 'weird' }, /audience/, 'unknown audience refused');
let br = await R(admin, 'admin_send_broadcast', { p_title: 'Weekend contest', p_body: 'Play tonight at 9', p_audience: 'all' });
ok(br.devices === 3, 'broadcast to everyone queues one message per device');
await sql(`delete from push_outbox`);
await R(sara, 'set_notification_prefs', { p: { news: false } });
br = await R(admin, 'admin_send_broadcast', { p_title: 'News', p_body: 'Hello', p_audience: 'all' });
ok(br.devices === 2, 'players who turned news off are skipped');
await sql(`delete from push_outbox`);
br = await R(admin, 'admin_send_broadcast', { p_title: 'Test', p_body: 'Admins only', p_audience: 'admins' });
ok(br.devices === 1 && (await sql(`select user_id from push_outbox`)).rows[0].user_id === admin, 'admin test audience reaches only admins');
await sql(`delete from push_outbox`);
await R(sara, 'set_notification_prefs', { p: { news: true } });
br = await R(admin, 'admin_send_broadcast', { p_title: 'Lobby people', p_body: 'Hi lobby', p_audience: 'contest', p_contest: lob });
ok(br.devices === 2 && JSON.parse((await sql(`select data from push_outbox limit 1`)).rows[0].data.url ? '{"ok":1}' : '{}').ok === 1, 'contest audience reaches the players who joined it');
await bad(admin, 'admin_send_broadcast', { p_title: 'x', p_body: 'x', p_audience: 'contest', p_contest: 999999 }, /Pick a contest/, 'contest audience needs a real contest');
ok((await R(admin, 'admin_broadcasts')).length === 4 && (await R(admin, 'admin_broadcasts'))[0].title === 'Lobby people', 'broadcast history lists the latest first');
await bad(sara, 'admin_broadcasts', {}, /Admins only/, 'players cannot read broadcast history');

// scheduler
await bad(sara, 'queue_push_events', {}, /permission denied/, 'players cannot run the scheduler');
await bad(admin, 'claim_push', {}, /permission denied/, 'admins cannot claim the push queue either (service role only)');
await sql(`delete from push_outbox`);
await sql(`delete from push_events`);
await sql(`insert into push_events (key) select 'cr-' || id from contests union select 'c15-' || id from contests union select 'c0-' || id from contests`); // earlier contests are not under test here
await sql(`update settings set daily_push_hour = 30`); // never matches: isolate the other events first
await sql(`update contests set announced = true`);
const fresh = (await sql(`insert into contests (title, start_at, per_question_seconds, status, announced) values ('Fresh Cup', now() + interval '5 hours', 20, 'published', false) returning id`)).rows[0].id;
await sql(`insert into questions (contest_id, position, text, options, correct_index) values ($1,0,'Q','["a","b"]',0)`, [fresh]);
let qe = await R('service', 'queue_push_events');
ok(qe['announce-' + fresh] === 3, 'a new published contest is announced to every device');
ok((await sql(`select title from push_outbox`)).rows.every((r) => r.title === 'New contest: Fresh Cup'), 'announcement text');
qe = await R('service', 'queue_push_events');
ok(Object.keys(qe).length === 0 && (await sql(`select count(*)::int n from push_outbox`)).rows[0].n === 3, 'running the scheduler again does not repeat it');
await sql(`insert into contests (title, start_at, per_question_seconds, status, announced) values ('Draft Cup', now() + interval '5 hours', 20, 'draft', false)`);
qe = await R('service', 'queue_push_events');
ok(Object.keys(qe).length === 0, 'drafts are not announced');

// 15-minute reminder: joined players vs everyone else
await sql(`delete from push_outbox`);
await sql(`update contests set start_at = now() + interval '14 minutes' where id = $1`, [fresh]);
await R(omar, 'join_contest', { p_id: fresh });
qe = await R('service', 'queue_push_events');
ok(qe['c15-' + fresh] === 3, '15 minutes before: everyone with a device is reminded');
const rows15 = (await sql(`select user_id, body from push_outbox order by id`)).rows;
ok(rows15.find((r) => r.user_id === omar).body.includes('You are in') && !rows15.find((r) => r.user_id === admin).body.includes('You are in'), 'joined players get "you are in", others get an invitation');
ok(Object.keys(await R('service', 'queue_push_events')).length === 0, '15 minute reminder is sent once');

// lobby opened
await sql(`delete from push_outbox`);
await sql(`update contests set start_at = now() - interval '30 seconds' where id = $1`, [fresh]);
qe = await R('service', 'queue_push_events');
ok(qe['c0-' + fresh] === 1 && (await sql(`select user_id from push_outbox`)).rows[0].user_id === omar, 'lobby-open notice goes to players who joined');

// results
await sql(`delete from push_outbox`);
const doneCup = await mkContest('Done Cup', `now() - interval '1 hour'`, 2, 20);
await sql(`insert into participants (contest_id, user_id) values ($1,$2),($1,$3)`, [doneCup, sara, omar]);
const qs = (await sql(`select id from questions where contest_id = $1 order by position`, [doneCup])).rows;
for (const q of qs) await sql(`insert into answers (contest_id, user_id, question_id, choice, correct, points) values ($1,$2,$3,1,true,150)`, [doneCup, sara, q.id]);
await sql(`delete from push_events where key = $1`, ['cr-' + doneCup]);
qe = await R('service', 'queue_push_events');
ok(qe['cr-' + doneCup] === 2, 'results notice goes to each player with a device');
const resRows = (await sql(`select user_id, body from push_outbox where title like 'Results%' order by id`)).rows;
ok(resRows.find((r) => r.user_id === sara).body.includes('#1') && resRows.find((r) => r.user_id === sara).body.includes('certificates are ready'), 'winner is told their rank and that certificates are ready');
ok(!resRows.find((r) => r.user_id === omar).body.includes('certificates'), 'a player who did not complete gets no certificate promise');

// sessions
await sql(`delete from push_outbox`);
const ssn = (await sql(`insert into tutor_sessions (user_id, topic, duration_min, start_at, status, hold_until, meeting_link) values ($1,'Vectors',30, now() + interval '50 minutes','confirmed', now(), 'https://meet.google.com/x') returning id`, [omar])).rows[0].id;
qe = await R('service', 'queue_push_events');
ok(qe['s60-' + ssn] === 1 && !qe['s10-' + ssn], 'one hour before a session the student is reminded');
await sql(`update tutor_sessions set start_at = now() + interval '8 minutes' where id = $1`, [ssn]);
qe = await R('service', 'queue_push_events');
ok(qe['s10-' + ssn] === 1, 'when Join unlocks the student is told');
await sql(`delete from tutor_sessions where id = $1`, [ssn]);

// daily nudge
await sql(`delete from push_outbox`);
await sql(`update settings set daily_push_hour = floor(extract(hour from (now() at time zone 'UTC') + make_interval(mins => utc_offset_minutes)))`);
await sql(`delete from push_events where key like 'daily-%'`);
qe = await R('service', 'queue_push_events');
ok(qe.daily === 2, 'daily nudge goes to devices of players who left it on (sara turned it off)');
ok(Object.keys(await R('service', 'queue_push_events')).filter((k) => k === 'daily').length === 0, 'daily nudge is sent once per day');
await sql(`update settings set daily_push_hour = 18`);

// delivery
await sql(`delete from push_outbox`);
await R(admin, 'admin_send_broadcast', { p_title: 'Delivery test', p_body: 'x', p_audience: 'all' });
const pushBatch = await R('service', 'claim_push', { p_limit: 100 });
ok(pushBatch.length === 3 && pushBatch.every((m) => m.token.startsWith('ExponentPushToken[') && m.title === 'Delivery test'), 'claim_push hands out queued messages with their device tokens');
ok((await R('service', 'claim_push', { p_limit: 100 })).length === 3, 'unsent messages are offered again (up to 3 attempts)');
await R('service', 'finish_push', { p_id: pushBatch[0].id, p_ok: true });
await R('service', 'finish_push', { p_id: pushBatch[1].id, p_ok: false, p_error: 'DeviceNotRegistered', p_drop: true });
ok((await sql(`select count(*)::int n from push_tokens where token = $1`, [pushBatch[1].token])).rows[0].n === 0, 'a device Expo no longer knows is forgotten');
ok((await R('service', 'claim_push', { p_limit: 100 })).length === 1, 'delivered and dropped messages are not sent again');
await R(sara, 'unregister_push_token', { p_token: 'ExponentPushToken[sara-phone]' });
ok((await sql(`select count(*)::int n from push_tokens where token = 'ExponentPushToken[sara-phone]'`)).rows[0].n === 0, 'signing out removes this device');
await R(admin, 'register_push_token', { p_token: 'ExponentPushToken[admin-phone-2]', p_platform: 'android' });
await R(omar, 'unregister_push_token', { p_token: 'ExponentPushToken[admin-phone-2]' });
ok((await sql(`select count(*)::int n from push_tokens where token = 'ExponentPushToken[admin-phone-2]'`)).rows[0].n === 1, 'one player cannot remove another player device');

// payment pushes
await sql(`delete from push_outbox`);
const ptest = (await sql(`insert into tutor_sessions (user_id, topic, duration_min, start_at, status, hold_until) values ($1,'Pay test',30, now() + interval '3 days','unpaid', now() + interval '1 hour') returning id`, [omar])).rows[0].id;
const po = (await sql(`insert into orders (user_id, session_id, amount_pkr, amount_usd, method, status, payer_reference) values ($1,$2,1000,6,'manual','pending','PUSH-0001') returning id`, [omar, ptest])).rows[0].id;
await sql(`update tutor_sessions set status = 'pending' where id = $1`, [ptest]);
await R(admin, 'admin_approve_order', { p_id: po });
ok((await sql(`select title from push_outbox where user_id = $1`, [omar])).rows.some((r) => r.title === 'Session confirmed'), 'approval sends a push to the student');

// ------------------------------------------------------------ account deletion
const beforeAns = (await sql(`select count(*)::int n from answers where user_id=$1`, [ali])).rows[0].n;
ok(beforeAns > 0, 'Ali has answers before deletion');
await R(ali, 'delete_my_account');
for (const [t, col] of [['auth.users', 'id'], ['profiles', 'id'], ['participants', 'user_id'], ['answers', 'user_id'], ['tutor_sessions', 'user_id'], ['orders', 'user_id']]) {
  ok((await sql(`select count(*)::int n from ${t} where ${col} = $1`, [ali])).rows[0].n === 0, `deleting an account removes ${t}`);
}
const lb = (await R(sara, 'contest_state', { p_id: cid })).leaderboard;
ok(lb.length === 2 && !lb.some((r) => r.name === 'Ali Khan'), 'deleted player leaves the old leaderboards');
await R(temp, 'delete_my_account');
ok((await sql(`select count(*)::int n from profiles`)).rows[0].n === 3, 'other accounts untouched');

console.log(fails ? `\n${fails} of ${count} FAILED` : `\nall ${count} passed`);
process.exit(fails ? 1 : 0);
