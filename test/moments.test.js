// Plan tab (reading plans) and Moments (posts, likes, comments, friends' activity).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createServer } from '../server/app.js';

let server, base;
before(async () => {
  server = createServer(openDb(':memory:'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}
const reg = async (n) => (await api('POST', '/api/register', { body: { username: n, password: 'password1' } })).data;
async function friends(a, b) {
  await api('POST', '/api/friends/requests', { token: a.token, body: { username: b.user.username } });
  await api('POST', `/api/friends/${a.user.id}/accept`, { token: b.token });
}

test('reading plans: ready-made and own, ticking off, finishing', async () => {
  const a = await reg('pl_a');
  const r = await api('POST', '/api/plans', { token: a.token, body: { template: 'gospels-30', title: 'Gospels in 30 days', startDay: '2026-11-01', total: 2 } });
  assert.equal(r.status, 201);
  const id = r.data.plan.id;
  let p = (await api('PUT', `/api/plans/${id}`, { token: a.token, body: { done: ['0'] } })).data.plan;
  assert.deepEqual(p.done, ['0']); assert.equal(p.finishedAt, null);
  p = (await api('PUT', `/api/plans/${id}`, { token: a.token, body: { done: ['0', '1'] } })).data.plan;
  assert.ok(p.finishedAt);
  const own = await api('POST', '/api/plans', { token: a.token, body: { title: 'Romans slowly', items: [{ id: 'x', text: 'Romans 1', ref: { book: 'romans', chapter: 1 }, date: '2026-11-20' }, { text: '' }] } });
  assert.equal(own.data.plan.total, 1);
  assert.equal((await api('POST', '/api/plans', { token: a.token, body: { title: 'Empty', items: [] } })).status, 400);
  assert.equal((await api('GET', '/api/plans', { token: a.token })).data.plans.length, 2);
  const b = await reg('pl_b');
  assert.equal((await api('PUT', `/api/plans/${id}`, { token: b.token, body: { done: [] } })).status, 404);
  assert.equal((await api('DELETE', `/api/plans/${id}`, { token: a.token })).status, 200);
});

test('moments: friends see posts, likes and comments from friends only, activity, news', async () => {
  const a = await reg('mo_a'), b = await reg('mo_b'), c = await reg('mo_c'), stranger = await reg('mo_s');
  await friends(a, b); await friends(a, c); // (b and c aren't friends)
  const post = (await api('POST', '/api/moments', { token: a.token, body: { body: 'Grace to you' } })).data.post;
  assert.equal(post.mine, true);
  assert.equal((await api('POST', '/api/moments', { token: a.token, body: { body: '  ' } })).status, 400);
  // b and c see it; a stranger doesn't
  assert.ok((await api('GET', '/api/moments', { token: b.token })).data.items.some((x) => x.id === post.id));
  assert.ok(!(await api('GET', '/api/moments', { token: stranger.token })).data.items.some((x) => x.kind === 'post'));
  assert.equal((await api('PUT', `/api/moments/${post.id}/like`, { token: stranger.token, body: {} })).status, 404);
  await api('PUT', `/api/moments/${post.id}/like`, { token: b.token, body: { on: true } });
  await api('POST', `/api/moments/${post.id}/comments`, { token: b.token, body: { body: 'Amen' } });
  await api('POST', `/api/moments/${post.id}/comments`, { token: c.token, body: { body: 'Thanks', replyTo: a.user.id } });
  // a sees both; b doesn't see c's comment (not friends), c doesn't see b's like
  const forA = (await api('GET', '/api/moments', { token: a.token })).data.items.find((x) => x.id === post.id);
  assert.equal(forA.comments.length, 2); assert.equal(forA.likes.length, 1);
  const forB = (await api('GET', '/api/moments', { token: b.token })).data.items.find((x) => x.id === post.id);
  assert.deepEqual(forB.comments.map((x) => x.body), ['Amen']); assert.equal(forB.liked, true);
  const forC = (await api('GET', '/api/moments', { token: c.token })).data.items.find((x) => x.id === post.id);
  assert.deepEqual(forC.comments.map((x) => x.body), ['Thanks']); assert.equal(forC.likes.length, 0);
  assert.deepEqual((await api('GET', '/api/moments/news?since=0', { token: a.token })).data, { posts: 0, replies: 3 });
  assert.equal((await api('GET', '/api/moments/news?since=0', { token: b.token })).data.posts, 1);
  // a deletes c's comment on their own post
  const cid = forA.comments.find((x) => x.body === 'Thanks').id;
  assert.equal((await api('DELETE', `/api/moment-comments/${cid}`, { token: b.token })).status, 404);
  assert.equal((await api('DELETE', `/api/moment-comments/${cid}`, { token: a.token })).data.post.comments.length, 1);

  // activity: plan progress shows to friends; turned off, it doesn't
  const plan = (await api('POST', '/api/plans', { token: a.token, body: { template: 'nt-90', title: 'NT in 90 days', total: 90 } })).data.plan;
  await api('PUT', `/api/plans/${plan.id}`, { token: a.token, body: { done: ['0'] } });
  await api('PUT', `/api/plans/${plan.id}`, { token: a.token, body: { done: ['0', '1'] } }); // (same day: one line)
  let acts = (await api('GET', '/api/moments', { token: b.token })).data.items.filter((x) => x.kind === 'plan_day');
  assert.equal(acts.length, 1); assert.equal(acts[0].data.done, 2);
  assert.equal((await api('PUT', '/api/moments/settings', { token: a.token, body: { activity: false } })).data.activity, false);
  acts = (await api('GET', '/api/moments', { token: b.token })).data.items.filter((x) => x.kind === 'plan_day');
  assert.equal(acts.length, 0);
  // deleting a post
  assert.equal((await api('DELETE', `/api/moments/${post.id}`, { token: b.token })).status, 404);
  await api('DELETE', `/api/moments/${post.id}`, { token: a.token });
  assert.ok(!(await api('GET', '/api/moments', { token: b.token })).data.items.some((x) => x.id === post.id));
});

test('moments: post first, pictures after (friends see it once they are in)', async () => {
  const a = await reg('mp_a'), b = await reg('mp_b');
  await friends(a, b);
  const post = (await api('POST', '/api/moments', { token: a.token, body: { body: 'Look', pending: 2 } })).data.post;
  assert.equal(post.pending, 2);
  assert.ok((await api('GET', '/api/moments', { token: a.token })).data.items.some((x) => x.id === post.id));
  assert.ok(!(await api('GET', '/api/moments', { token: b.token })).data.items.some((x) => x.id === post.id));
  assert.equal((await api('GET', '/api/moments/news?since=0', { token: b.token })).data.posts, 0);
  assert.equal((await api('PUT', `/api/moments/${post.id}/like`, { token: b.token, body: {} })).status, 404);
  assert.equal((await api('PUT', `/api/moments/${post.id}/files`, { token: b.token, body: { pending: 0 } })).status, 404);
  // the pictures failed: posted without them
  const done = (await api('PUT', `/api/moments/${post.id}/files`, { token: a.token, body: { files: [], pending: 0 } })).data.post;
  assert.equal(done.pending, undefined);
  assert.ok((await api('GET', '/api/moments', { token: b.token })).data.items.some((x) => x.id === post.id));
  // pictures only, none came: the post goes
  const empty = (await api('POST', '/api/moments', { token: a.token, body: { body: '', pending: 1 } })).data.post;
  assert.equal((await api('PUT', `/api/moments/${empty.id}/files`, { token: a.token, body: { pending: 0 } })).data.post, null);
  assert.ok(!(await api('GET', '/api/moments', { token: a.token })).data.items.some((x) => x.id === empty.id));
});

test('moments: activity lines can be liked and commented on too', async () => {
  const a = await reg('mi_a'), b = await reg('mi_b'), s = await reg('mi_s');
  await friends(a, b);
  const plan = (await api('POST', '/api/plans', { token: a.token, body: { template: 'gospels-30', title: 'Gospels', total: 30 } })).data.plan;
  await api('PUT', `/api/plans/${plan.id}`, { token: a.token, body: { done: ['0'] } });
  const act = (await api('GET', '/api/moments', { token: b.token })).data.items.find((x) => x.kind === 'plan_day');
  assert.deepEqual([act.likes, act.comments, act.liked], [[], [], false]);
  let r = (await api('PUT', `/api/moment-items/${act.id}/like`, { token: b.token, body: { on: true } })).data;
  assert.equal(r.liked, true);
  r = (await api('POST', `/api/moment-items/${act.id}/comments`, { token: b.token, body: { body: 'Keep going!' } })).data;
  assert.deepEqual(r.comments.map((c) => c.body), ['Keep going!']);
  assert.equal((await api('PUT', `/api/moment-items/${act.id}/like`, { token: s.token, body: {} })).status, 404);
  const forA = (await api('GET', '/api/moments', { token: a.token })).data.items.find((x) => x.id === act.id);
  assert.equal(forA.likes.length, 1); assert.equal(forA.comments.length, 1);
  assert.equal((await api('GET', '/api/moments/news?since=0', { token: a.token })).data.replies, 2);
  // the owner deletes the comment; a stranger can't
  const cid = forA.comments[0].id;
  assert.equal((await api('DELETE', `/api/moment-item-comments/${cid}`, { token: s.token })).status, 404);
  assert.equal((await api('DELETE', `/api/moment-item-comments/${cid}`, { token: a.token })).data.comments.length, 0);
});

test('moments: a shared note can be liked and commented on; not by someone it is not shared with', async () => {
  const a = await reg('mn_a'), b = await reg('mn_b'), c = await reg('mn_c');
  await friends(a, b); await friends(a, c);
  await api('PUT', `/api/friends/${b.user.id}/sharing`, { token: a.token, body: { enabled: true } }); // (shared with b only)
  const note = { book: 'john', chapter: 1, start: { verse: 1, word: 0 }, end: { verse: 1, word: 3 }, color: 'yellow', quote: 'In the beginning was', body: 'Creation echo' };
  assert.equal((await api('PUT', '/api/notes/note-mn-a-1', { token: a.token, body: note })).status, 200);
  const it = (await api('GET', '/api/moments', { token: b.token })).data.items.find((x) => x.kind === 'note');
  assert.equal(it.id, 'nnote-mn-a-1');
  assert.equal((await api('PUT', `/api/moment-items/${it.id}/like`, { token: b.token, body: { on: true } })).data.liked, true);
  assert.equal((await api('PUT', `/api/moment-items/${it.id}/like`, { token: c.token, body: { on: true } })).status, 404);
  assert.equal((await api('POST', `/api/moment-items/${it.id}/comments`, { token: c.token, body: { body: 'hi' } })).status, 404);
});
