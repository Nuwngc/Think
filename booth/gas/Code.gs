/**
 * Game booth S.I.S Cần Thơ: phát trang game và ghi thông tin khách vào Google Sheet.
 * Đọc cột theo TÊN tiêu đề, nên có thể thêm cột mới vào Sheet; đừng đổi tên các cột đang có.
 */
var SHEET_ID = 'ID_GOOGLE_SHEET';
var TAB_KHACH = 'KhachHang', TAB_SUKIEN = 'SuKien', TAB_CHUNG = 'CaiDatChung';
var NHOM = { 'Cộng đồng': 'congdong', 'Doanh nhân': 'doanhnhan', 'Học sinh, sinh viên': 'hssv', 'Hội nghị y tế': 'yte' };
var GAME = { 'Cả hai': 'cahai', 'Đặt stent cứu não': 'stent', 'Bắt dấu hiệu đột quỵ': 'bat' };
var HOI = { 'Bắt buộc': 2, 'Không bắt buộc': 1, 'Không hỏi': 0 };
var QUA = { 'Ai chơi cũng có': 0, 'Từ 1 sao': 1, 'Từ 2 sao': 2, 'Đủ 3 sao': 3 };
var TRUONG = { ten: 'Họ và tên', nam: 'Năm sinh', sdt: 'Số điện thoại', mail: 'Email', dc: 'Địa chỉ', cty: 'Công ty / đơn vị' };
var DAI = { ten: 60, nam: 4, sdt: 15, mail: 80, dc: 120, cty: 80 };
var DIEM_TOI_DA = 9999, MOI_PHUT = 90;

/* ---------- Trang web ---------- */
function doGet(e) {
  var q = (e && e.parameter) || {};
  ghiLinkGoc_();
  var c = cauHinh_(String(q.sk || ''));
  c.may = q.may === 'tablet' ? 'tablet' : 'dienthoai';
  c.manLon = q.man === 'lon';
  var json = JSON.stringify(c).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  var html = HtmlService.createHtmlOutputFromFile('Index').getContent().replace('/*CAU_HINH*/null', function () { return json; });
  return HtmlService.createHtmlOutput(html).setTitle('Game sức khỏe - S.I.S Cần Thơ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** Lần đầu mở trang: tự ghi link gốc vào CaiDatChung để cột link trong SuKien hiện ra. */
function ghiLinkGoc_() {
  try {
    var url = ScriptApp.getService().getUrl(), kho = CacheService.getScriptCache();
    if (!/\/exec$/.test(url) || kho.get('goc') === url) return;
    var sh = tab_(TAB_CHUNG), v = sh.getDataRange().getValues();
    for (var i = 0; i < v.length; i++) if (v[i][0] === 'Link gốc' && v[i][1] !== url) sh.getRange(i + 1, 2).setValue(url);
    kho.put('goc', url, 21600);
  } catch (loi) { console.error(loi); }
}

/* ---------- Đọc cấu hình ---------- */
function tab_(ten) {
  var s = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ten);
  if (!s) throw new Error('Thiếu tab ' + ten);
  return s;
}
function tieuDe_(sh) {
  var o = {}; sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].forEach(function (t, i) { if (String(t).trim()) o[String(t).trim()] = i; });
  return o;
}
function cauHinh_(ma) {
  var kho = CacheService.getScriptCache(), k = 'ch_' + ma.slice(0, 40), nho = kho.get(k);
  if (nho) return JSON.parse(nho);
  var sh = tab_(TAB_SUKIEN), h = tieuDe_(sh), ds = sh.getDataRange().getDisplayValues().slice(1), dong = null, c;
  for (var i = 0; i < ds.length && !dong; i++) {
    var m = ds[i][h['Mã sự kiện']].trim();
    if (m && (ma ? m.toLowerCase() === ma.trim().toLowerCase() : ds[i][h['Đang mở']] === 'Có')) dong = ds[i];
  }
  var chung = {}; tab_(TAB_CHUNG).getDataRange().getDisplayValues().forEach(function (r) { chung[r[0].trim()] = r[1].trim(); });
  c = { slogan: chung['Slogan'] || '', hotline: chung['Hotline'] || '', zalo: chung['Link Zalo OA'] || '', fanpage: chung['Link Fanpage'] || '' };
  if (/^#[0-9a-f]{6}$/i.test(chung['Màu chủ đạo'] || '')) c.mau = chung['Màu chủ đạo'];
  if (!dong || dong[h['Đang mở']] !== 'Có') c.dong = true;
  else {
    var o = function (t) { return dong[h[t]].trim(); };
    c.ma = o('Mã sự kiện'); c.suKien = o('Tên sự kiện'); c.nhom = NHOM[o('Nhóm khách')] || 'congdong'; c.game = GAME[o('Game')] || 'cahai';
    c.truong = {}; for (var t in TRUONG) { var v = HOI[o('Hỏi ' + TRUONG[t])]; c.truong[t] = v === undefined ? 0 : v; }
    c.truong.ten = 2;
    c.qua = o('Tên quà') || 'Quà tặng tại quầy'; c.dieuKien = QUA[o('Ai được nhận quà')]; if (c.dieuKien === undefined) c.dieuKien = 1;
    c.theo = o('Mời Zalo, Fanpage') === 'Không' ? 0 : 1;
    c.link = (chung['Link gốc'] || '') + '?sk=' + encodeURIComponent(c.ma);
  }
  kho.put(k, JSON.stringify(c), 60);
  return c;
}

/* ---------- Ghi khách ---------- */
/** Trang gửi lên { id, sk, ma, d: {ten, nam, sdt, mail, dc, cty}, quan: [], game, diem, sao, dongY }. Trả { ok, ma } hoặc { loi, thuLai, trung }.
 *  Mỗi số điện thoại chỉ được ghi một lần trong một sự kiện. Sự kiện không hỏi số thì không giới hạn. */
function guiKhach(p) {
  p = p || {};
  var c = cauHinh_(chu_(p.sk, 40)), id = chu_(p.id, 40), d = {}, t;
  if (!/^[\w-]{8,40}$/.test(id)) return { loi: 'Dữ liệu gửi lên chưa đúng. Bạn tải lại trang giúp mình.' };
  if (c.dong && !p.cho) return { loi: 'Sự kiện này đã đóng.' };
  if (p.dongY !== true) return { loi: 'Bạn cần đánh dấu đồng ý để gửi.' };
  var truong = c.truong || {};
  for (t in TRUONG) {
    d[t] = c.dong || truong[t] ? chu_((p.d || {})[t], DAI[t]) : '';
    if (truong[t] === 2 && !d[t]) return { loi: 'Bạn chưa nhập ' + TRUONG[t].toLowerCase() + '.' };
  }
  d.sdt = d.sdt.replace(/[^\d+]/g, '').replace(/^\+?84(?=\d{9}$)/, '0');
  if (d.sdt && !/^0\d{9}$/.test(d.sdt)) return { loi: 'Số điện thoại cần đủ 10 số.' };
  if (d.nam && !(+d.nam >= 1920 && +d.nam <= new Date().getFullYear())) return { loi: 'Nhập năm sinh đủ 4 số, ví dụ 1985.' };
  if (d.mail && !/^\S+@\S+\.\S+$/.test(d.mail)) return { loi: 'Email chưa đúng, ví dụ ten@gmail.com.' };
  var sao = so_(p.sao, 3), diem = so_(p.diem, DIEM_TOI_DA), duoc = !c.dong && sao >= c.dieuKien;
  if (c.dong) duoc = /^[A-Z0-9]{4}$/.test(p.ma || ''); // gửi bù sau khi sự kiện đóng: giữ mã đã đưa khách

  var khoa = LockService.getScriptLock();
  if (!khoa.tryLock(8000)) return { loi: 'Đang đông khách.', thuLai: true };
  try {
    if (quaNhanh_()) return { loi: 'Đang đông khách.', thuLai: true };
    var sh = tab_(TAB_KHACH), h = tieuDe_(sh), cuoi = sh.getLastRow(), ten = c.suKien || chu_(p.suKien, 60);
    var ds = cuoi > 1 ? sh.getRange(2, 1, cuoi - 1, sh.getLastColumn()).getDisplayValues() : [], dung = {};
    for (var i = 0; i < ds.length; i++) {
      var r = ds[i];
      if (r[h['Mã gửi']] === id) return { ok: true, ma: r[h['Mã quà']] };
      if (r[h['Sự kiện']] !== ten) continue;
      if (r[h['Mã quà']]) dung[r[h['Mã quà']]] = 1;
      if (d.sdt && soGon_(r[h[TRUONG.sdt]]) === soGon_(d.sdt)) return { trung: true, loi: 'Số này đã tham gia. Mỗi số điện thoại chỉ tính một lần trong sự kiện.' };
    }
    var ma = '';
    if (duoc) { ma = /^[A-Z0-9]{4}$/.test(p.ma || '') ? p.ma : maMoi_(); if (!p.cho) while (dung[ma]) ma = maMoi_(); }
    var moi = {
      'Thời gian': new Date(so_(p.luc, 1e14) > 1.7e12 && so_(p.luc, 1e14) <= Date.now() ? +p.luc : Date.now()), 'Sự kiện': ten, 'Nhóm khách': tenNhom_(c.nhom),
      'Nội dung quan tâm': (Array.isArray(p.quan) ? p.quan : []).slice(0, 6).map(function (x) { return chu_(x, 40); }).join(', '),
      'Game': tenGame_(p.game), 'Điểm': diem, 'Mã quà': ma, 'Đã nhận quà': false, 'Mã gửi': id };
    for (t in TRUONG) moi[TRUONG[t]] = d[t];
    var dong = []; for (var j = 0; j < sh.getLastColumn(); j++) dong.push('');
    for (t in moi) if (h[t] !== undefined) dong[h[t]] = typeof moi[t] === 'string' ? anToan_(moi[t]) : moi[t];
    if (cuoi >= sh.getMaxRows()) sh.insertRowsAfter(cuoi, 500);
    var o = sh.getRange(cuoi + 1, 1, 1, dong.length);
    [TRUONG.sdt, TRUONG.nam, TRUONG.ten, TRUONG.dc, 'Mã quà', 'Mã gửi'].forEach(function (x) { if (h[x] !== undefined) sh.getRange(cuoi + 1, h[x] + 1).setNumberFormat('@'); });
    o.setValues([dong]);
    if (h['Đã nhận quà'] !== undefined) sh.getRange(cuoi + 1, h['Đã nhận quà'] + 1).insertCheckboxes();
    SpreadsheetApp.flush();
    return { ok: true, ma: ma };
  } finally { khoa.releaseLock(); }
}

/** Tám người điểm cao nhất, tên rút gọn (Nguyễn Văn Ngọc thành "Ngọc N."), cho màn hình lớn. */
function bangXepHang(sk) {
  var c = cauHinh_(chu_(sk, 40)); if (c.dong) return [];
  var kho = CacheService.getScriptCache(), k = 'xh_' + c.ma, nho = kho.get(k); if (nho) return JSON.parse(nho);
  var sh = tab_(TAB_KHACH), h = tieuDe_(sh), n = sh.getLastRow();
  var ds = n > 1 ? sh.getRange(2, 1, n - 1, sh.getLastColumn()).getDisplayValues() : [];
  ds = ds.filter(function (r) { return r[h['Sự kiện']] === c.suKien && +r[h['Điểm']] > 0; }).map(function (r) { return [tenGon_(r[h[TRUONG.ten]]), +r[h['Điểm']]]; })
    .sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
  kho.put(k, JSON.stringify(ds), 10);
  return ds;
}

/* ---------- Tiện ích ---------- */
function chu_(v, dai) { return String(v === undefined || v === null || typeof v === 'object' ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, dai); }
function so_(v, max) { v = Math.round(Number(v)); return v > 0 ? Math.min(v, max) : 0; }
/** Chữ bắt đầu bằng = + - @ bị Sheet hiểu là công thức: thêm dấu ' để luôn là chữ. */
function anToan_(v) { return /^[=+\-@']/.test(v) ? "'" + v : v; }
/** So 9 số cuối, để 0901..., +84901... hay số bị Sheet bỏ mất số 0 đầu vẫn là một. */
function soGon_(s) { return String(s).replace(/\D/g, '').slice(-9); }
function tenGon_(s) { var a = String(s).trim().split(/\s+/); return a.length > 1 ? a[a.length - 1].slice(0, 12) + ' ' + a[0].charAt(0).toUpperCase() + '.' : a[0].slice(0, 12); }
function tenNhom_(k) { for (var t in NHOM) if (NHOM[t] === k) return t; return ''; }
function tenGame_(g) { return g === 'stent' ? 'Đặt stent cứu não' : 'Bắt dấu hiệu đột quỵ'; }
function maMoi_() { var s = 'ACEHKMNPRTUXY3479', m = ''; for (var i = 0; i < 4; i++) m += s.charAt(Math.floor(Math.random() * s.length)); return m; }
function ghiO_(sh, dong, cot, v) { sh.getRange(dong, cot + 1).setValue(v); }
/** Chặn gửi dồn dập (phá hoại): quá MOI_PHUT lượt một phút thì hẹn máy khách gửi lại sau. */
function quaNhanh_() {
  var kho = CacheService.getScriptCache(), k = 'dem_' + Math.floor(Date.now() / 60000), n = +(kho.get(k) || 0) + 1;
  kho.put(k, String(n), 120); return n > MOI_PHUT;
}
