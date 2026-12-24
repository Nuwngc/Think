/* Đua lắc / chạm cho sự kiện. Một trang cho cả hai phía:
   /dua          màn hình lớn (tạo phòng, mã QR, đường đua, bục trao giải) và ô nhập mã phòng
   /dua/<mã>     điện thoại người chơi
   Luật và kết quả tính trên máy chủ (src/dua.js); trang này chỉ gửi số bước và hiển thị. */
(() => {
  'use strict';

  const Core = window.DuaCore;
  const root = document.getElementById('app');
  const COLORS = ['#1f6fd1', '#e0a100', '#1f8a5b', '#d6336c', '#6741d9', '#e8590c', '#0c8599', '#5c6b1e'];
  const LANES = 8;

  /* ---------------- Tiện ích ---------------- */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') for (const [name, value] of Object.entries(v)) el.style.setProperty(name, value);
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }
  const show = (...nodes) => root.replaceChildren(...nodes);
  const bib = (num, name) => h('div', { class: 'bib', style: { '--c': COLORS[(num - 1) % COLORS.length] } }, h('b', {}, String(num)), name ? h('span', {}, name) : null);
  const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} giây`;

  const store = {
    get(key) {
      try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    set(key, value) {
      try {
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
      } catch { /* chế độ ẩn danh: không lưu được thì thôi */ }
    },
  };

  /** Giữ màn hình sáng trong lúc chơi (trình duyệt cũ không có thì bỏ qua) */
  let wantAwake = false;
  async function keepAwake() {
    wantAwake = true;
    try { await navigator.wakeLock.request('screen'); } catch { /* bỏ qua */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (wantAwake && document.visibilityState === 'visible') keepAwake();
  });

  let audio = null;
  function unlockAudio() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
    } catch { /* máy không có âm thanh */ }
  }
  function beep(freq, length = 0.15, delay = 0) {
    if (!audio || audio.state !== 'running') return;
    const t = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.35, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + length);
  }

  /* ---------------- Kết nối ---------------- */

  const socket = io('/dua');
  const offline = document.getElementById('offline');
  socket.on('connect', () => { offline.hidden = true; });
  socket.on('disconnect', () => { offline.hidden = false; });
  socket.on('connect_error', () => { offline.hidden = false; });
  /** Gửi và chờ trả lời; mạng yếu quá 10 giây thì báo lỗi thay vì treo */
  const ask = (event, data) =>
    new Promise((resolve) => {
      socket.timeout(10_000).emit(event, data || {}, (err, res) => resolve(err ? { ok: false, error: 'Mạng đang yếu. Thử lại nhé.' } : res));
    });

  const pathCode = (location.pathname.match(/^\/dua\/(\d{4})\/?$/) || [])[1];
  if (pathCode) player(pathCode);
  else host();

  /* ================= MÀN HÌNH LỚN ================= */

  function host() {
    let room = store.get('dua:host'); // { code, key }
    let state = null;
    let view = null; // { phase, update(state) }
    let countTimer = null;

    socket.on('connect', async () => {
      if (!room) return;
      const res = await ask('host:resume', room);
      if (!res.ok && /đã đóng/.test(res.error)) leave(state ? 'Phòng cũ đã đóng vì máy chủ khởi động lại. Tạo phòng mới nhé.' : '');
    });
    socket.on('host:state', render);
    socket.on('host:race', (data) => { if (view && view.race) view.race(data); });
    socket.on('host:closed', () => leave(''));
    // Máy chủ gói miễn phí ngủ khi 15 phút không ai truy cập: màn hình lớn còn mở thì gọi 5 phút một lần
    setInterval(() => { if (state) fetch('/api/config').catch(() => {}); }, 5 * 60_000);
    // Trình duyệt chỉ cho phát tiếng sau khi người dùng bấm vào trang (vd vừa tải lại trang)
    document.addEventListener('pointerdown', unlockAudio);

    if (!room) home('');

    function leave(message) {
      clearInterval(countTimer);
      store.set('dua:host', null);
      room = state = view = null;
      home(message);
    }

    function home(message) {
      document.title = 'Đường đua';
      const error = h('p', { class: 'error', role: 'alert' }, message);
      const title = h('input', { id: 'title', maxlength: Core.TITLE_MAX, placeholder: 'Ví dụ: Tiệc cuối năm 2026', autocomplete: 'off' });
      const code = h('input', { id: 'code', inputmode: 'numeric', maxlength: 4, placeholder: '4 số', autocomplete: 'off', 'aria-label': 'Mã phòng' });
      const create = h('button', { class: 'btn' }, 'Tạo phòng đua');
      show(h('div', { class: 'start' },
        h('h1', {}, 'Ai về đích trước?'),
        h('p', {}, 'Mở trang này trên màn hình lớn. Khách quét mã QR rồi lắc hoặc chạm điện thoại để chạy, không cần cài gì.'),
        h('form', {
          onsubmit: async (e) => {
            e.preventDefault();
            unlockAudio();
            create.disabled = true;
            const res = await ask('host:create', { title: title.value });
            create.disabled = false;
            if (!res.ok) return void (error.textContent = res.error);
            room = { code: res.code, key: res.key };
            store.set('dua:host', room);
            keepAwake();
          },
        }, h('label', { for: 'title' }, 'Tên sự kiện (không bắt buộc)'), title, create, error),
        h('form', {
          class: 'second',
          onsubmit: (e) => {
            e.preventDefault();
            if (/^\d{4}$/.test(code.value.trim())) location.href = `/dua/${code.value.trim()}`;
            else code.focus();
          },
        }, h('label', { for: 'code' }, 'Bạn là người chơi? Nhập mã phòng'), h('div', { class: 'row' }, code, h('button', { class: 'btn plain' }, 'Vào chơi')))));
    }

    function render(next) {
      state = next;
      if (!room) room = { code: next.code }; // trạng thái đến trước câu trả lời của host:create
      document.title = next.title || 'Đường đua';
      if (!view || view.phase !== next.phase) {
        clearInterval(countTimer);
        if (next.phase === 'race' && view) { beep(880, 0.6); }
        if (next.phase === 'result' && view) [523, 659, 784, 1047].forEach((f, i) => beep(f, i === 3 ? 0.7 : 0.18, i * 0.15));
        view = { lobby, countdown, race, result }[next.phase]();
        view.phase = next.phase;
        keepAwake();
      }
      view.update(next);
    }

    /** Khung chung: tên sự kiện + dòng bên phải, nội dung, hàng nút */
    function frame(side, body, ...buttons) {
      show(h('div', { class: 'host' }, h('header', {}, h('h1', {}, state.title || 'Ai về đích trước?'), side), body, h('footer', {}, buttons)));
    }
    const button = (label, event, cls = 'btn') =>
      h('button', {
        class: cls,
        onclick: async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          const res = await ask(event);
          b.disabled = false;
          if (!res.ok) alert(res.error);
        },
      }, label);
    function closeButton() {
      return h('button', { class: 'btn plain', onclick: () => { if (confirm('Đóng phòng? Mọi người chơi sẽ bị thoát ra.')) ask('host:close').then(() => leave('')); } }, 'Đóng phòng');
    }
    function fullscreenButton() {
      if (!document.documentElement.requestFullscreen) return null;
      return h('button', {
        class: 'btn plain wide',
        onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
      }, 'Toàn màn hình');
    }
    function choice(label, name, options) {
      const buttons = options.map(([value, text]) => h('button', { type: 'button', 'data-v': value, onclick: () => ask('host:settings', { [name]: value }) }, text));
      const el = h('fieldset', { class: 'seg' }, h('legend', {}, label), h('div', {}, buttons));
      return { el, set: (value) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === value))) };
    }

    function lobby() {
      const link = `${location.origin}/dua/${state.code}`;
      const count = h('p', {});
      const wall = h('div', { class: 'wall' });
      const mode = choice('Cách chạy', 'mode', [['shake', 'Lắc'], ['tap', 'Chạm']]);
      const goal = choice('Quãng đường', 'goal', [['short', 'Ngắn'], ['medium', 'Vừa'], ['long', 'Dài']]);
      const start = button('Bắt đầu đua', 'host:start');
      frame(count,
        h('div', { class: 'lobby' },
          h('div', { class: 'invite' }, h('p', {}, 'Quét mã để vào đua'), qrSvg(link), h('strong', {}, state.code), h('small', {}, `hoặc mở ${location.host}/dua và nhập mã`)),
          wall),
        mode.el, goal.el, h('span', { class: 'gap' }), closeButton(), fullscreenButton(), start);
      return {
        update(s) {
          const here = s.players.filter((p) => p.online).length;
          count.textContent = here ? `${here} người đã vào` : '';
          start.disabled = !here;
          mode.set(s.mode);
          goal.set(s.goal);
          wall.classList.toggle('many', s.players.length > 24);
          wall.replaceChildren(...(s.players.length
            ? s.players.map((p) => h('button', {
                class: p.online ? '' : 'off',
                title: 'Bấm để mời ra khỏi phòng',
                onclick: () => { if (confirm(`Mời "${p.name}" ra khỏi phòng?`)) ask('host:kick', { id: p.id }); },
              }, bib(p.num, p.name)))
            : [h('p', {}, 'Chưa có ai. Tên người vào sẽ hiện ở đây.')]));
        },
      };
    }

    function countdown() {
      const number = h('div', { class: 'count', role: 'timer' });
      frame(null, number, h('span', { class: 'gap' }), button('Dừng', 'host:stop', 'btn plain'));
      const end = performance.now() + state.countdown;
      let last = null;
      const tick = () => {
        const n = Math.max(1, Math.ceil((end - performance.now()) / 1000));
        if (n === last) return;
        last = n;
        number.textContent = String(n);
        beep(440, 0.2);
      };
      tick();
      countTimer = setInterval(tick, 50);
      return { update() {} };
    }

    function race() {
      const info = h('p', {});
      const track = h('div', { class: 'track' });
      const names = new Map();
      const lanes = []; // mỗi làn: { id, el, runner }
      let built = false;
      frame(info, track, h('span', { class: 'gap' }), button('Dừng, xem kết quả', 'host:stop', 'btn plain'));

      function put(lane, id) {
        const p = names.get(id);
        lane.id = id;
        lane.runner = h('div', { class: 'runner', style: { '--p': 0 } }, p ? bib(p.num) : null, h('em', {}, p ? p.name : ''));
        lane.run.replaceChildren(lane.runner);
      }
      function draw(list, ms) {
        const order = [...list].sort((a, b) => Boolean(b[2]) - Boolean(a[2]) || (a[2] && b[2] ? a[2] - b[2] : b[1] - a[1]));
        const top = order.slice(0, LANES).map((r) => r[0]);
        if (!built) {
          built = true;
          for (const id of [...top].sort((a, b) => names.get(a).num - names.get(b).num)) {
            const lane = { run: h('div', { class: 'run' }) };
            put(lane, id);
            lanes.push(lane);
            track.append(h('div', { class: 'lane' }, h('i', {}, String(lanes.length)), lane.run, h('div', { class: 'finish' })));
          }
        }
        // Đông hơn số làn: chỉ hiện nhóm dẫn đầu. Ai còn trong nhóm thì giữ nguyên làn, chỉ thay người rơi khỏi nhóm.
        const waiting = top.filter((id) => !lanes.some((l) => l.id === id));
        for (const lane of lanes) if (!top.includes(lane.id) && waiting.length) put(lane, waiting.shift());
        const byId = new Map(list.map((r) => [r[0], r]));
        for (const lane of lanes) {
          const r = byId.get(lane.id);
          const p = r ? r[1] / state.steps : 0;
          lane.runner.style.setProperty('--p', p);
          lane.runner.classList.toggle('far', p > 0.5);
        }
        const more = list.length - lanes.length;
        info.textContent = `${more > 0 ? `${more} người đang bám sau · ` : ''}${seconds(ms)}`;
      }
      return {
        update(s) {
          for (const p of s.players) names.set(p.id, p);
          if (!built) draw(s.players.filter((p) => p.racing).map((p) => [p.id, 0, 0]), 0);
        },
        race: (data) => draw(data.racers.filter((r) => names.has(r[0])), data.ms),
      };
    }

    function result() {
      const box = h('div', { class: 'result' });
      const score = (p) => (p.ms == null ? `${Math.floor((p.steps / state.steps) * 100)}% đường` : seconds(p.ms));
      frame(h('p', {}, `${state.ranking.length} người đua`), box,
        closeButton(), fullscreenButton(), h('span', { class: 'gap' }),
        button('Về phòng chờ', 'host:lobby', 'btn plain'), button('Đua lượt nữa', 'host:start'));
      return {
        update(s) {
          box.replaceChildren(
            h('div', { class: 'podium' }, s.ranking.slice(0, 3).map((p, i) =>
              h('div', { class: `r${i + 1}` }, bib(p.num), h('strong', {}, p.name), h('div', { class: 'step' }, h('b', {}, String(i + 1)), score(p))))),
            h('ol', { class: 'rest' }, s.ranking.slice(3).map((p, i) => h('li', {}, h('b', {}, String(i + 4)), h('span', {}, p.name), h('span', {}, score(p))))));
        },
      };
    }

    function qrSvg(text) {
      const qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      const path = document.createElementNS(NS, 'path');
      svg.setAttribute('viewBox', `-2 -2 ${n + 4} ${n + 4}`);
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', `Mã QR vào phòng: ${text}`);
      path.setAttribute('d', d);
      svg.append(path);
      return svg;
    }
  }

  /* ================= ĐIỆN THOẠI ================= */

  function player(code) {
    const saved = store.get(`dua:${code}`); // { key, name }
    let me = saved;
    let joined = false;
    let state = null;
    let steps = 0; // số bước hiện trên máy (máy chủ là số chính thức)
    let pending = 0; // chưa gửi
    let ui = null;
    let countTimer = null;
    const sensor = { live: false, asked: false, blocked: false, count: 0 };
    const counter = Core.shakeCounter();

    /* ----- Cảm biến lắc ----- */

    const hasSensor = window.isSecureContext && 'DeviceMotionEvent' in window;
    const needsPermission = hasSensor && typeof DeviceMotionEvent.requestPermission === 'function'; // iPhone, Chrome mới
    function onMotion(e) {
      const a = e.accelerationIncludingGravity || e.acceleration;
      if (!a || a.x == null) return;
      if (!sensor.live) {
        sensor.live = true;
        paint();
      }
      if (!counter.push(e.acceleration, e.accelerationIncludingGravity, performance.now())) return;
      if (!state || state.mode !== 'shake') return;
      if (state.phase === 'race') step();
      else if (state.phase === 'lobby') {
        sensor.count += 1;
        paint();
      }
    }
    /** Phải gọi ngay trong lúc người dùng bấm (iPhone mới cho hỏi quyền) */
    function startSensor() {
      if (sensor.asked) return;
      sensor.asked = true;
      const listen = () => {
        window.addEventListener('devicemotion', onMotion);
        setTimeout(() => {
          if (!sensor.live) sensor.blocked = true;
          paint();
        }, 2000);
      };
      if (!hasSensor) sensor.blocked = true;
      else if (!needsPermission) listen();
      else {
        // Từ chối thì cũng cứ nghe: có trình duyệt trả lời "denied" mà vẫn gửi số đo; không có số đo thì chuyển sang chạm
        DeviceMotionEvent.requestPermission()
          .then(listen)
          .catch(() => { sensor.asked = false; }) // chưa bấm vào trang: để nút "Bật cảm biến lắc" hỏi lại
          .finally(paint);
      }
    }
    /** Chạm được tính khi chơi kiểu chạm, hoặc máy không lắc được */
    const tapping = () => state.mode === 'tap' || !sensor.live;

    /* ----- Kết nối ----- */

    socket.on('connect', async () => {
      if (me) {
        startSensor(); // tải lại trang: máy nào không cần hỏi quyền thì lắc được luôn
        return join();
      }
      const res = await ask('play:peek', { code });
      if (!joined) form(res.ok ? res : null, res.ok ? '' : res.error);
    });
    socket.on('play:state', (next) => {
      if (!joined) return;
      receive(next);
    });
    socket.on('play:out', ({ reason }) => {
      joined = false;
      state = ui = null;
      clearInterval(countTimer);
      if (reason === 'kicked') {
        me = null;
        store.set(`dua:${code}`, null);
        form({}, 'Người dẫn đã mời bạn ra. Bạn có thể đổi tên rồi vào lại.');
      } else if (reason === 'closed') {
        me = null;
        store.set(`dua:${code}`, null);
        message('Phòng đã đóng', 'Cảm ơn bạn đã chơi!');
      } else {
        message('Đã mở ở tab khác', 'Bạn đang chơi bằng một tab khác trên máy này.', h('button', { class: 'btn', onclick: join }, 'Chơi ở đây'));
      }
    });
    setInterval(flush, 250);

    async function join() {
      const early = [];
      const hold = (s) => early.push(s); // trạng thái đến trước câu trả lời
      socket.on('play:state', hold);
      const res = await ask('play:join', { code, name: me.name, key: me.key });
      socket.off('play:state', hold);
      if (!res.ok) {
        if (joined) return;
        form({}, res.error);
        return;
      }
      me.key = res.key;
      store.set(`dua:${code}`, me);
      joined = true;
      keepAwake();
      if (early.length) receive(early.at(-1));
    }

    function form(info, error) {
      ui = null;
      const name = h('input', { id: 'name', maxlength: Core.NAME_MAX, required: true, autocomplete: 'given-name', enterkeyhint: 'go', placeholder: 'Tên hiện trên màn hình lớn' });
      if (me || saved) name.value = (me || saved).name || '';
      const go = h('button', { class: 'btn' }, 'Vào đua');
      show(h('div', { class: 'start' },
        h('h1', {}, (info && info.title) || 'Ai về đích trước?'),
        info
          ? h('form', {
              onsubmit: async (e) => {
                e.preventDefault();
                const value = Core.cleanText(name.value, Core.NAME_MAX);
                if (!value) return;
                name.blur();
                startSensor();
                go.disabled = true;
                me = { ...(me || {}), name: value };
                await join();
                go.disabled = false;
              },
            }, h('label', { for: 'name' }, 'Tên của bạn'), name, go, h('p', { class: 'error', role: 'alert' }, error))
          : h('form', { onsubmit: (e) => { e.preventDefault(); location.href = '/dua'; } }, h('p', { class: 'error', role: 'alert' }, error), h('button', { class: 'btn' }, 'Nhập mã khác'))));
    }
    function message(title, text, action) {
      show(h('div', { class: 'start' }, h('h1', {}, title), h('p', {}, text), action));
    }

    /* ----- Chạy ----- */

    function step() {
      if (!state || state.phase !== 'race' || !state.racing || state.ms != null) return;
      steps += 1;
      pending += 1;
      if (steps >= state.goal) flush();
      paint();
    }
    function flush() {
      if (!pending || !socket.connected || !joined) return;
      socket.emit('play:go', pending);
      pending = 0;
    }

    function receive(next) {
      const before = state && state.phase;
      state = next;
      if (next.phase !== 'race') pending = 0;
      if (next.phase !== before && next.phase !== 'result') steps = 0;
      // Máy chủ là số đúng; cho hiện nhanh hơn một chút vì số bước vừa gửi chưa kịp tính
      steps = Math.max(next.steps, Math.min(steps, next.steps + 20));
      if (next.phase !== before) {
        clearInterval(countTimer);
        if (next.phase === 'lobby') sensor.count = 0;
        if (next.phase === 'countdown') {
          const end = performance.now() + next.countdown;
          countTimer = setInterval(() => { state.countdown = Math.max(0, end - performance.now()); paint(); }, 100);
        }
        if (next.phase === 'race' && next.racing && before && navigator.vibrate) navigator.vibrate(200);
      }
      paint();
    }

    function build() {
      const u = {
        fill: h('div', { class: 'fill', style: { '--p': 0 } }),
        top: h('p', { class: 'top' }),
        bib: bib(state.num, state.name),
        num: state.num,
        big: h('p', { class: 'big' }),
        say: h('p', { class: 'say', role: 'status' }),
        note: h('p', {}),
        enable: h('button', { class: 'btn', onclick: startSensor }, 'Bật cảm biến lắc'),
      };
      const area = h('div', {
        class: 'play',
        onpointerdown: (e) => {
          if (e.target === u.enable || !state || !tapping()) return;
          e.preventDefault();
          step();
        },
        oncontextmenu: (e) => e.preventDefault(),
      }, u.fill, u.top, h('div', { class: 'mid' }, u.bib, u.big, u.say), h('div', { class: 'low' }, u.note, u.enable));
      show(area);
      return u;
    }
    // Chơi bằng bàn phím (phím cách) khi mở trên máy tính
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || e.repeat || !state || !ui || !tapping() || e.target === ui.enable) return;
      e.preventDefault();
      step();
    });

    const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    function paint() {
      if (!state || !joined) return;
      if (!ui || ui.num !== state.num) ui = build();
      const s = state;
      const shake = s.mode === 'shake';
      const active = s.racing && (s.phase === 'race' || s.phase === 'result');
      const place = s.rank ? `Hạng ${s.rank} / ${s.total}` : '';
      let big = '';
      let say = '';
      let note = '';
      if (s.phase === 'lobby' || (!s.racing && s.phase !== 'result')) {
        say = s.phase === 'lobby' ? 'Bạn đã vào! Đợi người dẫn bắt đầu.' : 'Đang có lượt đua. Lượt sau bạn vào nhé.';
        if (!shake) note = 'Lượt này: chạm màn hình thật nhanh';
        else if (sensor.live) note = sensor.count ? `Lắc thử: ${sensor.count}. Máy bạn chạy tốt!` : 'Lượt này: lắc điện thoại. Lắc thử xem nào';
        else if (sensor.blocked) note = 'Máy này không dùng được cảm biến lắc, bạn chạm màn hình thay nhé';
        else note = 'Lượt này: lắc điện thoại';
      } else if (s.phase === 'countdown') {
        big = String(Math.max(1, Math.ceil(s.countdown / 1000)));
        say = tapping() ? 'Chuẩn bị chạm' : 'Cầm chắc máy, chuẩn bị lắc';
      } else if (s.phase === 'race') {
        big = s.ms != null ? 'Về đích!' : tapping() ? 'Chạm!' : 'Lắc!';
        say = s.ms != null ? `${place} · ${seconds(s.ms)}` : place;
      } else {
        big = s.racing ? `Hạng ${s.rank}` : '';
        say = !s.racing ? 'Lượt sau bạn vào nhé.' : s.ms != null ? `Về đích sau ${seconds(s.ms)}, trong ${s.total} người` : `Bạn chạy được ${Math.floor((s.steps / s.goal) * 100)}% đường, trong ${s.total} người`;
        note = 'Đợi người dẫn mở lượt mới';
      }
      set(ui.top, s.title || 'Ai về đích trước?');
      set(ui.big, big);
      set(ui.say, say);
      set(ui.note, note);
      ui.big.hidden = !big;
      ui.enable.hidden = !(shake && s.phase !== 'race' && hasSensor && !sensor.asked);
      ui.fill.style.setProperty('--p', active ? Math.min(1, steps / s.goal) : 0);
      ui.fill.hidden = !active;
    }
  }
})();
