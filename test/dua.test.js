'use strict';
// Kiểm thử đua lắc / chạm cho sự kiện (src/dua.js, public/dua-core.js) — chạy: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const Core = require('../public/dua-core.js');
const { setupDua } = require('../src/dua');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await sleep(10);
  }
  assert.fail(`Chờ quá lâu: ${what}`);
}

async function setup(t, options) {
  const server = http.createServer();
  const io = new Server(server);
  io.use((socket, next) => next(new Error('unauthorized'))); // như server.js: kênh chính cần đăng nhập
  const dua = setupDua(io, { countdownMs: 30, tickMs: 20, rankMs: 40, graceMs: 60, ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const clients = [];
  t.after(() => {
    clients.forEach((c) => c.close());
    for (const room of [...dua.rooms.values()]) room.hosts.clear();
    dua.sweep(Date.now() + 1e9); // đóng phòng, dừng đồng hồ
    io.close();
  });
  const client = () => {
    const c = connect(`http://127.0.0.1:${server.address().port}/dua`, { transports: ['websocket'], forceNew: true });
    clients.push(c);
    c.on('host:state', (s) => { c.room = s; });
    c.on('play:state', (s) => { c.me = s; });
    c.on('play:out', (o) => { c.out = o.reason; });
    c.ask = (event, data) => c.timeout(2000).emitWithAck(event, data);
    return c;
  };
  const host = client();
  const room = await host.ask('host:create', { title: 'Tiệc cuối năm', mode: 'tap', goal: 'short' });
  assert.ok(room.ok);
  const join = async (name) => {
    const c = client();
    const res = await c.ask('play:join', { code: room.code, name });
    assert.ok(res.ok, res.error);
    c.key = res.key;
    return c;
  };
  return { dua, host, room, client, join, inner: dua.rooms.get(room.code) };
}

test('tên: bỏ ký tự lạ, cắt đúng độ dài', () => {
  assert.equal(Core.cleanText('  An\u202e \n Bình ', 20), 'An Bình');
  assert.equal([...Core.cleanText('🐎'.repeat(30), 20)].length, 20);
  assert.equal(Core.cleanText(null, 20), '');
});

test('đếm lắc: mỗi chiều một lần, rung nhẹ và đứng yên không tính', () => {
  const run = (amp, hz, feed) => {
    const c = Core.shakeCounter();
    let n = 0;
    for (let t = 0; t < 2000; t += 16) if (c.push(...feed(amp * Math.sin((t / 1000) * hz * 2 * Math.PI)), t)) n += 1;
    return n;
  };
  const plain = (x) => [{ x, y: 0, z: 0 }, null];
  const gravityOnly = (x) => [null, { x, y: 9.8, z: 0 }];
  assert.ok(Math.abs(run(25, 3, plain) - 12) <= 1); // 2 giây × 3 vòng × 2 chiều
  assert.ok(Math.abs(run(25, 3, gravityOnly) - 12) <= 1);
  assert.equal(run(4, 3, plain), 0);
  assert.equal(run(0, 3, gravityOnly), 0);
  assert.equal(Core.shakeCounter().push({ x: null, y: null, z: null }, null, 0), false);
});

test('một lượt đua: đếm ngược, về đích, xếp hạng, đua lại', async (t) => {
  const { host, join, inner } = await setup(t);
  const [an, binh] = [await join('An'), await join('an')];
  await until(() => host.room?.players.length === 2, 'hai người trong phòng');
  assert.deepEqual(host.room.players.map((p) => p.name), ['An', 'an 2']); // trùng tên thì thêm số

  an.emit('play:go', 50); // chạy trước khi bắt đầu: không tính
  assert.ok((await host.ask('host:start')).ok);
  assert.equal((await host.ask('host:start')).ok, false);
  await until(() => an.me.phase === 'race', 'bắt đầu đua');
  assert.equal(an.me.steps, 0);
  const late = await join('Đến muộn');
  await until(() => late.me, 'người đến muộn');
  assert.equal(late.me.racing, false);

  const by = (name) => [...inner.players.values()].find((p) => p.name === name);
  inner.players.forEach((p) => { p.budget = 25; });
  binh.emit('play:go', 20);
  await until(() => by('an 2').steps === 20, 'bước của Bình');
  by('An').steps = 99;
  an.emit('play:go', 1);
  await until(() => an.me.ms != null, 'An về đích');
  assert.equal(an.me.rank, 1);
  assert.equal(inner.phase, 'race'); // còn Bình đang chạy
  by('an 2').steps = 99;
  binh.emit('play:go', 1);
  await until(() => host.room.phase === 'result', 'kết quả');
  assert.deepEqual(host.room.ranking.map((p) => p.name), ['An', 'an 2']);
  await until(() => binh.me.phase === 'result', 'kết quả trên điện thoại');
  assert.equal(binh.me.rank, 2);

  assert.ok((await host.ask('host:start')).ok); // lượt nữa: người đến muộn được đua
  await until(() => late.me.phase === 'race', 'lượt hai');
  assert.equal(late.me.racing, true);
  assert.equal(an.me.steps, 0);
});

test('bấm bằng máy: máy chủ chỉ nhận tới mức người thật làm được', async (t) => {
  const { host, join, inner } = await setup(t);
  const a = await join('Máy');
  await host.ask('host:start');
  await until(() => a.me.phase === 'race', 'bắt đầu đua');
  for (const bad of [1e9, 1e9, -5, 1.5, 'x', null, {}]) a.emit('play:go', bad);
  await sleep(100);
  const p = [...inner.players.values()][0];
  assert.ok(p.steps > 0 && p.steps <= 10, `nhận ${p.steps} bước`);
});

test('rớt mạng: vào lại đúng chỗ; đủ 3 người về đích thì sớm kết thúc', async (t) => {
  const { host, join, client, room, inner } = await setup(t);
  const list = [];
  for (const n of ['A', 'B', 'C', 'D']) list.push(await join(n));
  await host.ask('host:start');
  await until(() => list[3].me.phase === 'race', 'bắt đầu đua');
  const d = [...inner.players.values()][3];
  d.steps = 40;
  list[3].close();
  await until(() => !d.socket, 'D rớt mạng');
  const again = client();
  await again.ask('play:join', { code: room.code, name: 'D', key: list[3].key });
  await until(() => again.me, 'D vào lại');
  assert.deepEqual([again.me.num, again.me.steps, again.me.racing], [4, 40, true]);
  for (const p of [...inner.players.values()].slice(0, 3)) p.steps = 99;
  for (const c of list.slice(0, 3)) c.emit('play:go', 1);
  await until(() => host.room.phase === 'result', 'kết thúc sau khi đủ 3 người');
  assert.equal(host.room.ranking[3].ms, null);
});

test('phòng: khóa của người dẫn, mời ra, đóng, tự dọn', async (t) => {
  const { host, join, client, room, dua } = await setup(t);
  const a = await join('A');
  const other = client();
  assert.equal((await other.ask('host:resume', { code: room.code, key: 'sai' })).ok, false);
  assert.equal((await other.ask('host:resume', { code: room.code, key: 'ớ'.repeat(room.key.length) })).ok, false);
  assert.equal((await other.ask('host:start')).ok, false);
  assert.equal((await other.ask('host:resume', room)).ok, true); // tải lại màn hình lớn
  assert.equal((await other.ask('play:join', { code: '0000', name: 'X' })).ok, false);
  assert.equal((await other.ask('play:join', { code: room.code, name: ' ' })).ok, false);
  await host.ask('host:kick', { id: 'p1' });
  await until(() => a.out === 'kicked', 'bị mời ra');
  const b = await join('B');
  await host.ask('host:close');
  await until(() => b.out === 'closed', 'phòng đóng');
  assert.equal(dua.rooms.size, 0);

  await host.ask('host:create', {});
  host.close();
  await until(() => [...dua.rooms.values()][0].hosts.size === 0, 'màn hình lớn tắt');
  dua.sweep();
  assert.equal(dua.rooms.size, 1);
  dua.sweep(Date.now() + 31 * 60_000);
  assert.equal(dua.rooms.size, 0);
});
