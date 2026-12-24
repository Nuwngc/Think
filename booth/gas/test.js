// Chạy thử Code.gs trên Google Sheet giả lập: node booth/gas/test.js
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const COT = ['Thời gian', 'Sự kiện', 'Nhóm khách', 'Họ và tên', 'Năm sinh', 'Số điện thoại', 'Email', 'Địa chỉ', 'Công ty / đơn vị', 'Nội dung quan tâm', 'Game', 'Điểm', 'Mã quà', 'Đã nhận quà', 'Mã gửi'];
const SK = ['Mã sự kiện', 'Tên sự kiện', 'Đang mở', 'Nhóm khách', 'Game', 'Hỏi Họ và tên', 'Hỏi Năm sinh', 'Hỏi Số điện thoại', 'Hỏi Email', 'Hỏi Địa chỉ', 'Hỏi Công ty / đơn vị', 'Tên quà', 'Ai được nhận quà', 'Mời Zalo, Fanpage'];
function moi() {
  let t;
  const tab = (d) => ({ d, max: 3, getMaxRows() { return this.max; }, insertRowsAfter(_, n) { this.max += n; }, getLastRow() { return d.length; }, getLastColumn() { return Math.max(...d.map((r) => r.length)); }, getDataRange() { return this.getRange(1, 1, d.length, this.getLastColumn()); },
    getRange(r, c, nr = 1, nc = 1) { if (this === t?.KhachHang && r + nr - 1 > this.max) throw new Error('Hết dòng'); const o = { getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => d[r - 1 + i]?.[c - 1 + j] ?? '')),
      getDisplayValues: () => o.getValues().map((x) => x.map((v) => String(v))), setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { (d[r - 1 + i] ||= [])[c - 1 + j] = typeof x === 'string' && x[0] === "'" ? x.slice(1) : x; if (typeof x === 'string' && x[0] === '=') throw new Error('Lọt công thức'); })); return o; },
      setValue: (v) => o.setValues([[v]]), setNumberFormat: () => o, insertCheckboxes: () => o }; return o; } });
  t = { KhachHang: tab([[...COT]]), SuKien: tab([[...SK],
    ['thu', 'Sự kiện thử', 'Có', 'Cộng đồng', 'Cả hai', 'Bắt buộc', 'Bắt buộc', 'Bắt buộc', 'Không hỏi', 'Không bắt buộc', 'Không hỏi', 'Móc khóa', 'Từ 2 sao', 'Có'],
    ['dong', 'Đã xong', 'Không', 'Doanh nhân', 'Cả hai'], ['hs', 'Trường học', 'Có', 'Học sinh, sinh viên', 'Đặt stent cứu não', 'Bắt buộc', '', 'Không hỏi', 'Không bắt buộc', '', '', 'Bút', 'Ai chơi cũng có', 'Không']]),
    CaiDatChung: tab([['Link gốc', ''], ['Hotline', '1800 1115'], ['Màu chủ đạo', '#dc2546']]) };
  const kho = {}; let khoa = true; const run = { t, kho, khoa: (v) => { khoa = v; } };
  const ctx = vm.createContext({ console, SpreadsheetApp: { openById: () => ({ getSheetByName: (n) => t[n] || null }), flush() {} }, CacheService: { getScriptCache: () => ({ get: (k) => kho[k] ?? null, put: (k, v) => { kho[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => khoa, releaseLock() {} }) }, ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/ABC/exec' }) },
    HtmlService: { createHtmlOutputFromFile: () => ({ getContent: () => 'x=/*CAU_HINH*/null;' }), createHtmlOutput: (h) => ({ h, setTitle() { return this; }, addMetaTag() { return this; } }) } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), ctx); run.g = ctx; return run;
}
let so = 0; const gui = (o = {}) => ({ id: 'goi-thu-' + ++so, sk: 'thu', d: { ten: 'Nguyễn Văn Ngọc', nam: '1980', sdt: '0901 234 555', dc: 'Cần Thơ' }, quan: ['Cha mẹ'], game: 'stent', diem: 900, sao: 3, ma: 'ACEH', dongY: true, ...o });
const bai = { // mỗi bài một Sheet mới
  'ghi đủ một dòng, giữ số 0 đầu'(r) { const k = r.g.guiKhach(gui()); assert.equal(k.ma, 'ACEH'); const d = r.t.KhachHang.d[1]; assert.equal(d[5], '0901234555'); assert.equal(d[1], 'Sự kiện thử'); assert.equal(d[9], 'Cha mẹ'); assert.equal(d[13], false); assert.equal(d.length, COT.length); },
  'gửi lại cùng gói không thêm dòng'(r) { const p = gui(); r.g.guiKhach(p); assert.equal(r.g.guiKhach(p).ma, 'ACEH'); assert.equal(r.t.KhachHang.d.length, 2); },
  'mỗi số điện thoại một lần trong một sự kiện, dù đổi tên hay cách ghi số'(r) { r.g.guiKhach(gui()); for (const sdt of ['0901234555', '+84901234555', '0901.234.555']) { const k = r.g.guiKhach(gui({ diem: 1200, ma: 'KKKK', d: { ten: 'Tên Khác', nam: '1950', sdt } })); assert.ok(k.trung && k.loi && !k.ma); } assert.equal(r.t.KhachHang.d.length, 2); assert.equal(r.t.KhachHang.d[1][11], 900); assert.equal(r.t.KhachHang.d[1][12], 'ACEH'); },
  'số bị Sheet bỏ số 0 đầu vẫn nhận ra'(r) { r.g.guiKhach(gui()); r.t.KhachHang.d[1][5] = 901234555; assert.ok(r.g.guiKhach(gui()).trung); },
  'cùng số ở sự kiện khác thì được'(r) { r.t.SuKien.d.push([...r.t.SuKien.d[1]]); r.t.SuKien.d[4][0] = 'thu2'; r.t.SuKien.d[4][1] = 'Sự kiện hai'; r.g.guiKhach(gui()); assert.ok(r.g.guiKhach(gui({ sk: 'thu2' })).ok); assert.equal(r.t.KhachHang.d.length, 3); },
  'để trống số (không bắt buộc) thì không bị coi là trùng'(r) { r.t.SuKien.d[1][7] = 'Không bắt buộc'; for (const n of ['A', 'B']) assert.ok(r.g.guiKhach(gui({ d: { ten: n, nam: '1980' } })).ok); },
  'hết dòng trống thì tự thêm dòng'(r) { for (let i = 0; i < 6; i++) assert.ok(r.g.guiKhach(gui({ d: { ten: 'A', nam: '1980', sdt: '090000000' + i } })).ok); assert.equal(r.t.KhachHang.d.length, 7); },
  'mã quà trùng thì đổi mã khác'(r) { r.g.guiKhach(gui()); const k = r.g.guiKhach(gui({ d: { ten: 'B', nam: '1990', sdt: '0911111111' } })); assert.notEqual(k.ma, 'ACEH'); assert.match(k.ma, /^[A-Z0-9]{4}$/); },
  'chữ giống công thức vẫn là chữ'(r) { r.g.guiKhach(gui({ d: { ten: '=HYPERLINK("x")', nam: '1980', sdt: '0901234555', dc: '+1' } })); assert.equal(r.t.KhachHang.d[1][3], '=HYPERLINK("x")'); },
  'thiếu, sai thông tin thì báo lỗi, không ghi'(r) { for (const o of [{ dongY: false }, { d: { ten: '', nam: '1980', sdt: '0901234555' } }, { d: { ten: 'A', nam: '1980', sdt: '123' } }, { d: { ten: 'A', nam: '80', sdt: '0901234555' } }, { id: 'x' }, { sk: 'khongco' }, { sk: 'dong' }]) assert.ok(r.g.guiKhach(gui(o)).loi, JSON.stringify(o)); assert.ok(r.g.guiKhach().loi); assert.equal(r.t.KhachHang.d.length, 1); },
  'trường không hỏi thì không ghi dù có gửi lên'(r) { r.g.guiKhach(gui({ d: { ten: 'A', nam: '1980', sdt: '0901234555', mail: 'a@b.vn', cty: 'X' } })); assert.equal(r.t.KhachHang.d[1][6], ''); assert.equal(r.t.KhachHang.d[1][8], ''); },
  'học sinh không để số điện thoại, email: mỗi lần một dòng'(r) { const o = { sk: 'hs', d: { ten: 'Bé An' }, sao: 0 }; assert.ok(r.g.guiKhach(gui(o)).ok); assert.ok(r.g.guiKhach(gui({ ...o, ma: 'KKKK' })).ok); assert.equal(r.t.KhachHang.d.length, 3); },
  'gửi bù sau khi đóng sự kiện vẫn giữ khách và mã'(r) { r.t.SuKien.d[1][2] = 'Không'; assert.equal(r.g.guiKhach(gui({ cho: true, suKien: 'Sự kiện thử' })).ma, 'ACEH'); assert.equal(r.t.KhachHang.d[1][1], 'Sự kiện thử'); },
  'đang bận hoặc gửi dồn dập thì hẹn gửi lại'(r) { r.khoa(false); assert.equal(r.g.guiKhach(gui()).thuLai, true); r.khoa(true); let k; for (let i = 0; i < 92; i++) k = r.g.guiKhach(gui()); assert.equal(k.thuLai, true); },
  'người dùng thêm, đổi chỗ cột vẫn ghi đúng'(r) { const h = r.t.KhachHang.d[0]; h.unshift('Ghi chú'); r.g.guiKhach(gui()); const d = r.t.KhachHang.d[1]; assert.equal(d[0], ''); assert.equal(d[6], '0901234555'); },
  'bảng xếp hạng: tên rút gọn, đúng sự kiện, không lộ số'(r) { r.g.guiKhach(gui()); r.g.guiKhach(gui({ diem: 1500, d: { ten: 'Trần Bé', nam: '1950', sdt: '0911111111' } })); r.g.guiKhach(gui({ sk: 'hs', d: { ten: 'Lê An' }, diem: 3000 })); assert.equal(JSON.stringify(r.g.bangXepHang('thu')), '[["Bé T.",1500],["Ngọc N.",900]]'); assert.equal(r.g.bangXepHang('dong').length, 0); },
  'trang: đúng cấu hình, không chèn được mã lạ, tự ghi link gốc'(r) { r.t.SuKien.d[1][1] = '</script><b>$&'; const h = r.g.doGet({ parameter: { sk: 'THU', may: 'tablet' } }).h; assert.ok(!h.includes('</script>')); const c = new Function(h.replace('x=', 'return '))(); assert.equal(c.suKien, '</script><b>$&'); assert.equal(c.may, 'tablet'); assert.equal(c.dieuKien, 2); assert.equal(c.truong.mail, 0); assert.equal(c.link, 'https://script.google.com/macros/s/ABC/exec?sk=thu'); assert.equal(r.t.CaiDatChung.d[0][1], 'https://script.google.com/macros/s/ABC/exec'); },
  'không có mã thì lấy sự kiện đang mở đầu tiên; mã sai hoặc đã đóng thì báo'(r) { const c = (q) => new Function(r.g.doGet({ parameter: q }).h.replace('x=', 'return '))(); assert.equal(c({}).ma, 'thu'); assert.equal(c({ sk: 'dong' }).dong, true); assert.equal(c({ sk: 'zzz' }).dong, true); },
};
let hong = 0; for (const [t, f] of Object.entries(bai)) try { f(moi()); console.log('✔', t); } catch (e) { hong++; console.log('✘', t, '\n  ', e.message); }
console.log(hong ? hong + ' bài hỏng' : Object.keys(bai).length + ' bài đều đạt'); process.exit(hong ? 1 : 0);
