// WeChat-style chat features: pin / mute / mark unread / clear, read receipts, delete for me, @mentions, group owner
// and notice, history search, paging.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createServer } from '../server/app.js';
import { createChatFileStore } from '../server/chatfiles.js';
import { createBlobStore } from '../server/blobs.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let server, base;
before(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-'));
  server = createServer(openDb(':memory:'), { chatFiles: createChatFileStore({ dir: path.join(root, 'chat'), blobs: createBlobStore({ dir: path.join(root, 'blobs') }) }) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}
const reg = async (n) => (await api('POST', '/api/register', { body: { username: n, password: 'password1' } })).data;
async function friends(a, b) {
  await api('POST', '/api/friends/requests', { token: a.token, body: { username: b.user.username } });
  await api('POST', `/api/friends/${a.user.id}/accept`, { token: b.token });
}

test('read receipts, delete for me, pin, mute, mark unread, clear', async () => {
  const a = await reg('wx_a'), b = await reg('wx_b');
  await friends(a, b);
  const m = (await api('POST', `/api/messages/${b.user.id}`, { token: a.token, body: { body: 'hello there' } })).data.message;
  let mine = (await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data.messages;
  assert.equal(mine[0].read, false);
  await api('GET', `/api/messages/${a.user.id}?peek=1`, { token: b.token }); // b's phone keeps a copy: not read
  assert.equal((await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data.messages[0].read, false);
  await api('GET', `/api/messages/${a.user.id}`, { token: b.token }); // b reads it
  mine = (await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data.messages;
  assert.equal(mine[0].read, true);

  // b deletes it for themselves only
  assert.equal((await api('POST', `/api/dm-messages/${m.id}/hide`, { token: b.token })).status, 200);
  assert.equal((await api('GET', `/api/messages/${a.user.id}`, { token: b.token })).data.messages.length, 0);
  assert.equal((await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data.messages.length, 1);

  // pin, mute, mark unread
  const p = (await api('PUT', `/api/chat-prefs/friend/${b.user.id}`, { token: a.token, body: { pinned: true, muted: true, unread: true } })).data;
  assert.deepEqual(p, { pinned: true, muted: true, markedUnread: true });
  let chat = (await api('GET', '/api/chats', { token: a.token })).data.chats.find((x) => x.id === b.user.id);
  assert.equal(chat.pinned, true); assert.equal(chat.muted, true); assert.equal(chat.markedUnread, true);
  await api('GET', `/api/messages/${b.user.id}`, { token: a.token }); // opening it clears "unread"
  chat = (await api('GET', '/api/chats', { token: a.token })).data.chats.find((x) => x.id === b.user.id);
  assert.equal(chat.markedUnread, false);

  // clear: gone from the list until a new message
  await api('POST', `/api/chat-prefs/friend/${b.user.id}/clear`, { token: a.token });
  assert.equal((await api('GET', '/api/chats', { token: a.token })).data.chats.some((x) => x.kind === 'friend' && x.id === b.user.id), false);
  assert.equal((await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data.messages.length, 0);
  await api('POST', `/api/messages/${a.user.id}`, { token: b.token, body: { body: 'back again' } });
  const back = (await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data.messages;
  assert.deepEqual(back.map((x) => x.body), ['back again']);
  assert.ok((await api('GET', '/api/chats', { token: a.token })).data.chats.some((x) => x.kind === 'friend' && x.id === b.user.id));
  // someone else can't touch these
  const c = await reg('wx_c');
  assert.equal((await api('PUT', `/api/chat-prefs/friend/${b.user.id}`, { token: c.token, body: { pinned: true } })).status, 404);
  assert.equal((await api('POST', `/api/dm-messages/${m.id}/hide`, { token: c.token })).status, 404);
});

test('group @mentions, owner removes members, notice', async () => {
  const o = await reg('wg_o'), x = await reg('wg_x'), y = await reg('wg_y');
  await friends(o, x); await friends(o, y);
  const g = (await api('POST', '/api/groups', { token: o.token, body: { name: 'Study', members: [x.user.id, y.user.id] } })).data.group;
  assert.equal(g.ownerId, o.user.id);
  const sent = (await api('POST', `/api/groups/${g.id}/messages`, { token: o.token, body: { body: '@wg_x read this', mentions: [x.user.id, 99999, o.user.id] } })).data.message;
  assert.deepEqual(sent.mentions, [x.user.id]);
  const forX = (await api('GET', '/api/chats', { token: x.token })).data.chats.find((c) => c.kind === 'group');
  const forY = (await api('GET', '/api/chats', { token: y.token })).data.chats.find((c) => c.kind === 'group');
  assert.equal(forX.mentioned, true); assert.equal(forY.mentioned, undefined);
  await api('POST', `/api/groups/${g.id}/messages`, { token: o.token, body: { body: '@all hi', mentions: ['all'] } });
  assert.equal((await api('GET', '/api/chats', { token: y.token })).data.chats.find((c) => c.kind === 'group').mentioned, true);

  assert.equal((await api('PUT', `/api/groups/${g.id}/notice`, { token: x.token, body: { notice: 'nope' } })).status, 403);
  const n = (await api('PUT', `/api/groups/${g.id}/notice`, { token: o.token, body: { notice: 'Wednesdays 7pm' } })).data.group;
  assert.equal(n.notice, 'Wednesdays 7pm');
  assert.equal((await api('DELETE', `/api/groups/${g.id}/members/${y.user.id}`, { token: x.token })).status, 403);
  const after = (await api('DELETE', `/api/groups/${g.id}/members/${y.user.id}`, { token: o.token })).data.group;
  assert.deepEqual(after.members.map((u) => u.id).sort(), [o.user.id, x.user.id].sort());
  assert.equal((await api('GET', `/api/groups/${g.id}`, { token: y.token })).status, 404);
});

test('search history and page back through older messages', async () => {
  const a = await reg('ws_a'), b = await reg('ws_b');
  await friends(a, b);
  for (let i = 0; i < 205; i++) await api('POST', `/api/messages/${b.user.id}`, { token: a.token, body: { body: i === 3 ? 'Grace and 100% peace' : `msg ${i}` } });
  const first = (await api('GET', `/api/messages/${b.user.id}`, { token: a.token })).data;
  assert.equal(first.messages.length, 200); assert.equal(first.more, true);
  const older = (await api('GET', `/api/messages/${b.user.id}?before=${first.messages[0].id}`, { token: a.token })).data;
  assert.equal(older.messages.length, 5); assert.equal(older.more, false);
  const hits = (await api('GET', `/api/chat-search?q=${encodeURIComponent('100% peace')}`, { token: b.token })).data.results;
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].chat, { kind: 'friend', id: a.user.id, name: 'ws_a' });
  assert.equal(hits[0].message.from.username, 'ws_a');
  assert.equal((await api('GET', `/api/chat-search?q=100%25&chat=group-1`, { token: b.token })).data.results.length, 0);
  assert.equal((await api('GET', `/api/chat-search?q=${encodeURIComponent('%')}`, { token: b.token })).data.results.length, 1); // (% is literal)
});

test('profile and group photos', async () => {
  const a = await reg('av_a'), b = await reg('av_b');
  await friends(a, b);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const up = await fetch(`${base}/api/chat-files?name=me.png&type=image/png`, { method: 'POST', headers: { Authorization: `Bearer ${a.token}` }, body: png });
  const file = (await up.json()).file;
  assert.equal(file.kind, 'image');
  const me = (await api('PUT', '/api/me/avatar', { token: a.token, body: { file: { id: file.id } } })).data.user;
  assert.equal(me.avatar, file.id);
  // friends see it on me
  assert.equal((await api('GET', '/api/friends', { token: b.token })).data.friends.find((u) => u.id === a.user.id).avatar, file.id);
  // b can't use a's file
  assert.equal((await api('PUT', '/api/me/avatar', { token: b.token, body: { file: { id: file.id } } })).status, 400);
  const g = (await api('POST', '/api/groups', { token: a.token, body: { name: 'G', members: [b.user.id] } })).data.group;
  let chat = (await api('GET', '/api/chats', { token: b.token })).data.chats.find((x) => x.kind === 'group');
  assert.ok(chat.faces.some((f) => f.avatar === file.id)); assert.equal(chat.avatar, undefined);
  assert.equal((await api('PUT', `/api/groups/${g.id}/avatar`, { token: b.token, body: { file: { id: file.id } } })).status, 403);
  assert.equal((await api('PUT', `/api/groups/${g.id}/avatar`, { token: a.token, body: { file: { id: file.id } } })).data.group.avatar, file.id);
  chat = (await api('GET', '/api/chats', { token: b.token })).data.chats.find((x) => x.kind === 'group');
  assert.equal(chat.avatar, file.id);
  assert.equal((await api('PUT', '/api/me/avatar', { token: a.token, body: { file: null } })).data.user.avatar, undefined);
});
