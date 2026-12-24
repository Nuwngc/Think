/* Đua lắc / chạm cho sự kiện: phần dùng chung của máy chủ (src/dua.js) và trang web (dua.js).
   Không dùng DOM, để kiểm thử được bằng node (test/dua.test.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DuaCore = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const MODES = ['shake', 'tap'];
  /** Số bước để về đích. Người chơi trung bình được khoảng 6 bước mỗi giây. */
  const GOALS = { short: 100, medium: 180, long: 300 };
  /** Số bước tối đa mỗi giây máy chủ chấp nhận: đủ cho hai ngón cái / lắc hết sức, chặn máy tự bấm */
  const MAX_RATE = { shake: 12, tap: 15 };
  const NAME_MAX = 20;
  const TITLE_MAX = 60;

  /** Bỏ ký tự điều khiển, ký tự tàng hình, gộp khoảng trắng, cắt theo ký tự (không cắt đôi emoji) */
  function cleanText(value, max) {
    const s = String(value == null ? '' : value)
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return [...s].slice(0, max).join('').trim();
  }

  /** Xếp hạng: ai về đích trước đứng trước; chưa về đích thì ai đi xa hơn, bằng nhau thì ai tới chỗ đó trước */
  function compare(a, b) {
    if (a.doneAt && b.doneAt) return a.doneAt - b.doneAt || a.doneSeq - b.doneSeq;
    if (a.doneAt || b.doneAt) return a.doneAt ? -1 : 1;
    return b.steps - a.steps || a.stepAt - b.stepAt || a.num - b.num;
  }

  /** Đếm số lần lắc từ cảm biến gia tốc. Lắc qua lại một vòng = 2 lần (gia tốc mạnh nhất ở hai đầu).
      push(gia tốc không trọng lực | null, gia tốc có trọng lực | null, thời gian ms) → true nếu vừa thêm một lần. */
  function shakeCounter({ high = 11, low = 6, gap = 80 } = {}) {
    let armed = true;
    let last = -Infinity;
    let gravity = null;
    const ok = (v) => v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
    return {
      push(acc, withGravity, t) {
        let v = ok(acc) ? acc : null;
        if (!v && ok(withGravity)) {
          // Máy không có con quay hồi chuyển: tự lọc trọng lực (phần thay đổi chậm)
          const g = withGravity;
          if (!gravity) gravity = { x: g.x, y: g.y, z: g.z };
          for (const k of ['x', 'y', 'z']) gravity[k] += (g[k] - gravity[k]) * 0.05;
          v = { x: g.x - gravity.x, y: g.y - gravity.y, z: g.z - gravity.z };
        }
        if (!v) return false;
        const size = Math.hypot(v.x, v.y, v.z);
        if (size < low) armed = true;
        if (!armed || size < high || t - last < gap) return false;
        armed = false;
        last = t;
        return true;
      },
    };
  }

  return { MODES, GOALS, MAX_RATE, NAME_MAX, TITLE_MAX, cleanText, compare, shakeCounter };
});
