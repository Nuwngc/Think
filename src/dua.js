'use strict';
// Đua lắc / chạm cho sự kiện (2.17.0): màn hình lớn mở /dua, khách quét mã QR vào /dua/<mã phòng>.
// Không cần tài khoản Think: dùng kênh Socket.IO riêng "/dua", không đụng tới database.
// Phòng chỉ nằm trong bộ nhớ: máy chủ khởi động lại là mất phòng.
//
// Màn hình lớn gửi (đều có ack { ok, error? }):
//   host:create { title, mode, goal } → { code, key }   host:resume { code, key }   host:settings { title, mode, goal }
//   host:start   host:stop (dừng, tính kết quả luôn)   host:lobby   host:kick { id }   host:close
// Điện thoại gửi: play:peek { code }, play:join { code, name, key? } → { key }, play:go n (số bước mới, không ack)
// Máy chủ gửi: host:state (cả phòng), host:race { ms, racers: [[id, steps, doneMs]] }, play:state (của riêng từng người),
//   play:out { reason: 'kicked' | 'closed' | 'replaced' }
const crypto = require('node:crypto');
const Core = require('../public/dua-core.js');

const DEFAULTS = {
  maxRooms: 50,
  maxPlayers: 300,
  countdownMs: 3000,
  tickMs: 200, // cập nhật màn hình lớn
  rankMs: 1000, // cập nhật hạng trên điện thoại
  graceMs: 8000, // đã đủ 3 người về đích: chờ thêm rồi kết thúc
  raceMs: 120_000, // một lượt lâu nhất
  offlineStartMs: 15_000, // vừa rớt mạng lúc bấm bắt đầu thì vẫn được đua
  offlineKeepMs: 5 * 60_000, // rời quá lâu thì bỏ khỏi phòng
  roomIdleMs: 30 * 60_000, // màn hình lớn tắt quá lâu thì đóng phòng
};
const PODIUM = 3;

const secret = () => crypto.randomBytes(16).toString('base64url');
function sameKey(given, key) {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given); // so theo số byte: chữ có dấu dài hơn số ký tự, timingSafeEqual sẽ báo lỗi
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function setupDua(io, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const nsp = io.of('/dua');
  const rooms = new Map();

  const hostRoom = (room) => `host:${room.code}`;
  const online = (p) => Boolean(p.socket);
  const racers = (room) => [...room.players.values()].filter((p) => p.racing);
  const ranking = (room) => racers(room).sort(Core.compare);

  function readSettings(data, old = { title: '', mode: 'shake', goal: 'medium' }) {
    const d = data && typeof data === 'object' ? data : {};
    return {
      title: d.title === undefined ? old.title : Core.cleanText(d.title, Core.TITLE_MAX),
      mode: Core.MODES.includes(d.mode) ? d.mode : old.mode,
      goal: Object.hasOwn(Core.GOALS, d.goal) ? d.goal : old.goal,
    };
  }

  /* ---------------- Gửi trạng thái ---------------- */

  function hostState(room) {
    const ranked = room.phase === 'result' ? ranking(room) : [];
    return {
      code: room.code,
      phase: room.phase,
      ...room.settings,
      steps: room.steps,
      countdown: Math.max(0, room.startAt - Date.now()),
      players: [...room.players.values()].map((p) => ({ id: p.id, num: p.num, name: p.name, online: online(p), racing: p.racing })),
      ranking: ranked.map((p) => ({ id: p.id, num: p.num, name: p.name, steps: p.steps, ms: p.doneAt ? p.doneAt - room.startAt : null })),
    };
  }
  function sendHost(room) {
    clearTimeout(room.hostTimer);
    room.hostTimer = null;
    nsp.to(hostRoom(room)).emit('host:state', hostState(room));
  }
  /** Nhiều người vào cùng lúc: gom lại, tối đa 5 lần mỗi giây */
  function queueHost(room) {
    if (!room.hostTimer) room.hostTimer = setTimeout(() => sendHost(room), 200);
  }
  function sendRace(room) {
    nsp.to(hostRoom(room)).emit('host:race', {
      ms: Date.now() - room.startAt,
      racers: racers(room).map((p) => [p.id, p.steps, p.doneAt ? p.doneAt - room.startAt : 0]),
    });
  }

  function sendPlayer(room, p, rank) {
    if (!p.socket) return;
    p.socket.emit('play:state', {
      phase: room.phase,
      title: room.settings.title,
      mode: room.settings.mode,
      goal: room.steps,
      countdown: Math.max(0, room.startAt - Date.now()),
      num: p.num,
      name: p.name,
      racing: p.racing,
      steps: p.steps,
      ms: p.doneAt ? p.doneAt - room.startAt : null,
      rank,
      total: room.racerCount,
    });
  }
  function sendPlayers(room) {
    const rank = new Map(room.phase === 'race' || room.phase === 'result' ? ranking(room).map((p, i) => [p.id, i + 1]) : []);
    for (const p of room.players.values()) sendPlayer(room, p, rank.get(p.id) || null);
  }
  function sendOne(room, p) {
    const i = p.racing && room.phase !== 'countdown' ? ranking(room).indexOf(p) : -1;
    sendPlayer(room, p, i < 0 ? null : i + 1);
  }

  /* ---------------- Một lượt đua ---------------- */

  function stopTimers(room) {
    clearTimeout(room.phaseTimer);
    clearTimeout(room.graceTimer);
    clearInterval(room.tickTimer);
    room.phaseTimer = room.graceTimer = room.tickTimer = null;
  }

  function setPhase(room, phase) {
    room.phase = phase;
    sendHost(room);
    sendPlayers(room);
  }

  function startRace(room) {
    const now = Date.now();
    const list = [...room.players.values()].filter((p) => online(p) || now - p.offAt < opt.offlineStartMs);
    if (!list.length) return 'Chưa có ai trong phòng.';
    stopTimers(room);
    for (const p of room.players.values()) Object.assign(p, { racing: false, steps: 0, stepAt: 0, doneAt: 0, doneSeq: 0 });
    for (const p of list) p.racing = true;
    room.racerCount = list.length;
    room.doneCount = 0;
    room.steps = Core.GOALS[room.settings.goal];
    room.startAt = now + opt.countdownMs;
    setPhase(room, 'countdown');
    room.phaseTimer = setTimeout(() => {
      room.startAt = Date.now();
      for (const p of list) Object.assign(p, { budget: 3, budgetAt: room.startAt, stepAt: room.startAt });
      setPhase(room, 'race');
      room.phaseTimer = setTimeout(() => endRace(room), opt.raceMs);
      let lastRank = Date.now();
      room.tickTimer = setInterval(() => {
        sendRace(room);
        if (Date.now() - lastRank < opt.rankMs) return;
        lastRank = Date.now();
        sendPlayers(room);
      }, opt.tickMs);
    }, opt.countdownMs);
    return null;
  }

  function endRace(room) {
    if (room.phase !== 'race') return;
    stopTimers(room);
    sendRace(room);
    setPhase(room, 'result');
  }

  /** Mọi người còn kết nối đã về đích thì kết thúc ngay; đủ 3 người thì chờ thêm một chút cho người sau */
  function checkEnd(room) {
    if (room.phase !== 'race' || !room.doneCount) return;
    if (racers(room).every((p) => p.doneAt || !online(p))) return endRace(room);
    if (room.doneCount >= PODIUM && !room.graceTimer) room.graceTimer = setTimeout(() => endRace(room), opt.graceMs);
  }

  function addSteps(room, p, n) {
    if (room.phase !== 'race' || !p.racing || p.doneAt || !Number.isInteger(n) || n <= 0) return;
    const now = Date.now();
    const rate = Core.MAX_RATE[room.settings.mode];
    p.budget = Math.min(rate * 2, p.budget + ((now - p.budgetAt) / 1000) * rate);
    p.budgetAt = now;
    const add = Math.min(n, Math.floor(p.budget));
    if (add <= 0) return;
    p.budget -= add;
    p.steps = Math.min(room.steps, p.steps + add);
    p.stepAt = now;
    if (p.steps < room.steps) return;
    p.doneAt = now;
    p.doneSeq = ++room.doneCount;
    sendOne(room, p);
    checkEnd(room);
  }

  /* ---------------- Phòng, người chơi ---------------- */

  function newCode() {
    for (let i = 0; i < 200; i++) {
      const code = String(crypto.randomInt(1000, 10000));
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  function closeRoom(room) {
    stopTimers(room);
    clearTimeout(room.hostTimer);
    rooms.delete(room.code);
    nsp.to(hostRoom(room)).emit('host:closed');
    nsp.in(hostRoom(room)).socketsLeave(hostRoom(room));
    for (const p of room.players.values()) dropPlayer(room, p, 'closed');
  }

  function dropPlayer(room, p, reason) {
    room.players.delete(p.id);
    if (!p.socket) return;
    p.socket.emit('play:out', { reason });
    p.socket.data.player = null;
    p.socket = null;
  }

  function leavePlayer(socket) {
    const cur = socket.data.player;
    socket.data.player = null;
    if (!cur || cur.p.socket !== socket) return;
    cur.p.socket = null;
    cur.p.offAt = Date.now();
    if (rooms.get(cur.room.code) !== cur.room) return;
    queueHost(cur.room);
    checkEnd(cur.room);
  }

  function leaveHost(socket) {
    const room = socket.data.host;
    socket.data.host = null;
    if (!room) return;
    room.hosts.delete(socket);
    room.hostOffAt = Date.now();
    socket.leave(hostRoom(room));
  }

  function enterHost(socket, room) {
    leaveHost(socket);
    socket.data.host = room;
    room.hosts.add(socket);
    socket.join(hostRoom(room));
  }

  function uniqueName(room, name, self) {
    const taken = new Set([...room.players.values()].filter((p) => p !== self).map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const next = `${name} ${i}`;
      if (!taken.has(next.toLowerCase())) return next;
    }
  }

  function sweep(now = Date.now()) {
    for (const room of rooms.values()) {
      if (!room.hosts.size && now - room.hostOffAt > opt.roomIdleMs) {
        closeRoom(room);
        continue;
      }
      if (room.phase === 'countdown' || room.phase === 'race') continue;
      let changed = false;
      for (const p of room.players.values()) {
        // Còn trong bảng kết quả đang hiện thì giữ lại tới lượt sau
        if (online(p) || now - p.offAt <= opt.offlineKeepMs || (room.phase === 'result' && p.racing)) continue;
        room.players.delete(p.id);
        changed = true;
      }
      if (changed) queueHost(room);
    }
  }
  setInterval(sweep, 60_000).unref();

  /* ---------------- Kết nối ---------------- */

  nsp.on('connection', (socket) => {
    /** Nghe một sự kiện có ack; hàm xử lý trả về chuỗi = lỗi, object = dữ liệu kèm theo */
    const on = (event, handler) =>
      socket.on(event, (data, ack) => {
        const reply = typeof data === 'function' ? data : ack;
        const result = handler(data && typeof data === 'object' ? data : {});
        if (typeof reply === 'function') reply(typeof result === 'string' ? { ok: false, error: result } : { ok: true, ...result });
      });
    const onHost = (event, handler) =>
      on(event, (data) => (socket.data.host ? handler(socket.data.host, data) : 'Phòng này đã đóng. Tạo phòng mới nhé.'));

    on('host:create', (data) => {
      if (rooms.size >= opt.maxRooms) {
        const idle = [...rooms.values()].filter((r) => !r.hosts.size).sort((a, b) => a.hostOffAt - b.hostOffAt)[0];
        if (!idle) return 'Đang có quá nhiều phòng. Thử lại sau ít phút.';
        closeRoom(idle);
      }
      const code = newCode();
      if (!code) return 'Chưa tạo được phòng. Thử lại nhé.';
      const settings = readSettings(data);
      const room = {
        code,
        key: secret(),
        settings,
        steps: Core.GOALS[settings.goal],
        phase: 'lobby',
        players: new Map(),
        hosts: new Set(),
        hostOffAt: Date.now(),
        nextNum: 1,
        racerCount: 0,
        doneCount: 0,
        startAt: 0,
      };
      rooms.set(code, room);
      enterHost(socket, room);
      sendHost(room);
      return { code, key: room.key };
    });

    on('host:resume', (data) => {
      const room = rooms.get(String(data.code));
      if (!room || !sameKey(data.key, room.key)) return 'Phòng này đã đóng. Tạo phòng mới nhé.';
      enterHost(socket, room);
      socket.emit('host:state', hostState(room));
    });

    onHost('host:settings', (room, data) => {
      if (room.phase === 'countdown' || room.phase === 'race') return 'Đang đua, đợi hết lượt rồi đổi.';
      room.settings = readSettings(data, room.settings);
      if (room.phase === 'lobby') room.steps = Core.GOALS[room.settings.goal];
      sendHost(room);
      sendPlayers(room);
    });

    onHost('host:start', (room) => {
      if (room.phase === 'countdown' || room.phase === 'race') return 'Đang đua rồi.';
      return startRace(room) || {};
    });
    onHost('host:stop', (room) => {
      if (room.phase === 'race') return endRace(room);
      if (room.phase === 'countdown') {
        stopTimers(room);
        setPhase(room, 'lobby');
      }
    });
    onHost('host:lobby', (room) => {
      if (room.phase !== 'result') return;
      room.steps = Core.GOALS[room.settings.goal];
      setPhase(room, 'lobby');
    });
    onHost('host:kick', (room, data) => {
      const p = room.players.get(data.id);
      if (!p) return;
      if (p.racing) room.racerCount -= 1;
      if (p.racing && p.doneAt) room.doneCount -= 1;
      dropPlayer(room, p, 'kicked');
      sendHost(room);
      checkEnd(room);
    });
    onHost('host:close', (room) => closeRoom(room));

    on('play:peek', (data) => {
      const room = rooms.get(String(data.code));
      if (!room) return 'Không có phòng này. Xem lại mã trên màn hình lớn.';
      return { title: room.settings.title, mode: room.settings.mode };
    });

    on('play:join', (data) => {
      const room = rooms.get(String(data.code));
      if (!room) return 'Không có phòng này. Xem lại mã trên màn hình lớn.';
      const name = Core.cleanText(data.name, Core.NAME_MAX);
      let p = [...room.players.values()].find((x) => sameKey(data.key, x.key));
      if (!p && !name) return 'Nhập tên của bạn.';
      if (!p && room.players.size >= opt.maxPlayers) return `Phòng đã đủ ${opt.maxPlayers} người.`;
      if (socket.data.player && socket.data.player.p !== p) leavePlayer(socket);
      if (!p) {
        const num = room.nextNum++;
        p = { id: `p${num}`, num, key: secret(), name: uniqueName(room, name), socket: null, offAt: 0, racing: false, steps: 0, stepAt: 0, doneAt: 0, doneSeq: 0 };
        room.players.set(p.id, p);
      }
      if (p.socket && p.socket !== socket) {
        // Mở lại bằng tab khác trên cùng máy: tab cũ nghỉ
        p.socket.data.player = null;
        p.socket.emit('play:out', { reason: 'replaced' });
      }
      p.socket = socket;
      socket.data.player = { room, p };
      queueHost(room);
      sendOne(room, p);
      return { key: p.key };
    });

    socket.on('play:go', (n) => {
      const cur = socket.data.player;
      if (cur) addSteps(cur.room, cur.p, n);
    });

    socket.on('disconnect', () => {
      leavePlayer(socket);
      leaveHost(socket);
    });
  });

  return { rooms, sweep };
}

module.exports = { setupDua };
