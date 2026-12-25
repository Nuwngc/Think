/**
 * Game booth S.I.S Cần Thơ: phát trang game và ghi thông tin khách vào Google Sheet.
 * Đọc cột theo TÊN tiêu đề, nên có thể thêm cột mới vào Sheet; đừng đổi tên các cột đang có.
 */
var SHEET_ID = 'ID_GOOGLE_SHEET';
var TAB_KHACH = 'KhachHang', TAB_SUKIEN = 'SuKien', TAB_CHUNG = 'CaiDatChung', TAB_TK = 'TaiKhoan', TAB_QUA = 'QuaTang';
var NHOM = { 'Cộng đồng': 'congdong', 'Doanh nhân': 'doanhnhan', 'Học sinh, sinh viên': 'hssv', 'Hội nghị y tế': 'yte' };
var GAME = { 'Cả hai': 'cahai', 'Đặt stent cứu não': 'stent', 'Bắt dấu hiệu đột quỵ': 'bat' };
var HOI = { 'Bắt buộc': 2, 'Không bắt buộc': 1, 'Không hỏi': 0 };
var QUA = { 'Ai chơi cũng có': 0, 'Từ 1 sao': 1, 'Từ 2 sao': 2, 'Đủ 3 sao': 3 };
var TRUONG = { ten: 'Họ và tên', nam: 'Năm sinh', sdt: 'Số điện thoại', mail: 'Email', dc: 'Địa chỉ', cty: 'Công ty / đơn vị' };
var DAI = { ten: 60, nam: 4, sdt: 15, mail: 80, dc: 120, cty: 80 };
/** CTA (lời mời sau khi chơi, dùng chung cho cả hai game): một câu hỏi tư vấn và tối đa hai nút mở link hoặc gọi điện. Để trống thì không hiện. */
var COT_CTA = ['Câu hỏi tư vấn', 'Nút 1: chữ', 'Nút 1: link', 'Nút 2: chữ', 'Nút 2: link'];
var CTA_MAU = ['Bạn có muốn được tư vấn khám, tầm soát không?', 'Tìm hiểu về bệnh viện', 'https://sisvietnam.vn', '', ''];
var COT_TK = ['Tài khoản', 'Mật khẩu', 'Đang dùng', 'Đăng nhập gần nhất', 'Ghi chú'];
/** Nhiều loại quà: mỗi dòng một loại. Số lượng trống = không giới hạn; tỷ lệ trống = quà cho phần còn lại (ai không trúng món nào khác). */
var COT_QUA = ['Mã sự kiện', 'Tên quà', 'Số lượng', 'Tỷ lệ %', 'Từ mấy sao'], QUA_TOI_DA = 8;
var BAN = '3', PHIEN_GIAY = 21600, SAI_TOI_DA = 5, SAI_CHUNG = 40;
var DIEM_TOI_DA = 9999, MOI_PHUT = 90;

/* ---------- Trang web ---------- */
function doGet(e) {
  var q = (e && e.parameter) || {};
  caiDat_(); ghiLinkGoc_();
  var quanTri = q.man === 'quantri', c = quanTri ? { quanTri: true } : cauHinh_(String(q.sk || ''));
  c.may = q.may === 'tablet' ? 'tablet' : 'dienthoai';
  c.manLon = q.man === 'lon';
  var json = JSON.stringify(c).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
  var html = dien_(HtmlService.createHtmlOutputFromFile('Index').getContent(), json);
  return HtmlService.createHtmlOutput(html).setTitle(quanTri ? 'Quản trị game - S.I.S Cần Thơ' : 'Game sức khỏe - S.I.S Cần Thơ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** Điền cấu hình vào trang. Không thấy chỗ điền thì báo lỗi ngay, để trang không âm thầm chạy như bản thử. */
function dien_(html, json) {
  var moi = html.replace(/(['"])__CAU_HINH__\1/, function () { return json; });
  if (moi === html) throw new Error('File Index chưa đúng bản. Bạn dán lại Index.html mới nhé.');
  return moi;
}
/** Chạy một lần sau mỗi bản mới: thêm cột, tab còn thiếu. Không xóa, không sửa dữ liệu đang có. */
function caiDat_() {
  var ps = PropertiesService.getScriptProperties();
  if (ps.getProperty('ban') === BAN) return;
  var khoa = LockService.getScriptLock(); if (!khoa.tryLock(8000)) return;
  try {
    themCot_(tab_(TAB_KHACH), ['Muốn được tư vấn', 'Quà']);
    var sk = tab_(TAB_SUKIEN), moi = themCot_(sk, COT_CTA), h = tieuDe_(sk), n = sk.getLastRow();
    if (moi.length === COT_CTA.length && n > 1) {
      var ma = sk.getRange(2, h['Mã sự kiện'] + 1, n - 1, 1).getDisplayValues();
      for (var i = 0; i < ma.length; i++) if (ma[i][0].trim()) sk.getRange(i + 2, h[COT_CTA[0]] + 1, 1, COT_CTA.length).setValues([CTA_MAU]);
    }
    var bang = SpreadsheetApp.openById(SHEET_ID);
    if (!bang.getSheetByName(TAB_TK)) {
      var tk = bang.insertSheet(TAB_TK);
      tk.getRange(1, 1, 1, COT_TK.length).setValues([COT_TK]).setFontWeight('bold'); tk.setFrozenRows(1);
      tk.getRange(2, 1, 50, 2).setNumberFormat('@');
      tk.getRange(2, 5).setValue('Mỗi admin một dòng: gõ tài khoản, mật khẩu từ 8 ký tự, cột Đang dùng gõ Có. Mật khẩu tự đổi thành chuỗi mã hóa sau lần đăng nhập đầu. Quên thì gõ mật khẩu mới đè lên. Muốn khóa thì đổi thành Không.');
      tk.setColumnWidth(5, 420);
    }
    if (!bang.getSheetByName(TAB_QUA)) {
      var qt = bang.insertSheet(TAB_QUA);
      qt.getRange(1, 1, 1, COT_QUA.length).setValues([COT_QUA]).setFontWeight('bold'); qt.setFrozenRows(1); qt.getRange(2, 1, 200, 2).setNumberFormat('@');
    }
    ps.setProperty('ban', BAN);
  } catch (loi) { console.error(loi); } finally { khoa.releaseLock(); }
}
/** Thêm các cột chưa có vào cuối bảng, trả danh sách cột vừa thêm. */
function themCot_(sh, ds) {
  var h = tieuDe_(sh), moi = ds.filter(function (t) { return h[t] === undefined; }), cuoi = sh.getLastColumn();
  if (!moi.length) return moi;
  var thieu = cuoi + moi.length - sh.getMaxColumns(); if (thieu > 0) sh.insertColumnsAfter(sh.getMaxColumns(), thieu);
  sh.getRange(1, cuoi + 1, 1, moi.length).setValues([moi]).setFontWeight('bold');
  return moi;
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
  c = chung_();
  if (!dong || dong[h['Đang mở']] !== 'Có') c.dong = true;
  else { var s = docSuKien_(h, dong); for (var x in s) if (x !== 'mo') c[x] = s[x]; c.link = c.goc + '?sk=' + encodeURIComponent(c.ma);
    var kq = docQua_(c.ma); if (kq.length) { c.kieuQua = 1; c.dieuKien = Math.min.apply(null, kq.map(function (q) { return q.sao; })); } } // không gửi số lượng, tỷ lệ về máy khách
  delete c.goc;
  kho.put(k, JSON.stringify(c), 60);
  return c;
}

function chung_() {
  var chung = {}; tab_(TAB_CHUNG).getDataRange().getDisplayValues().forEach(function (r) { chung[r[0].trim()] = r[1].trim(); });
  var c = { goc: chung['Link gốc'] || '', slogan: chung['Slogan'] || '', hotline: chung['Hotline'] || '', zalo: chung['Link Zalo OA'] || '', fanpage: chung['Link Fanpage'] || '' };
  if (/^#[0-9a-f]{6}$/i.test(chung['Màu chủ đạo'] || '')) c.mau = chung['Màu chủ đạo'];
  return c;
}
/** Đổi một dòng của tab SuKien thành cấu hình cho trang. */
function docSuKien_(h, dong) {
  var o = function (t) { return h[t] === undefined ? '' : dong[h[t]].trim(); }, c = { ma: o('Mã sự kiện'), suKien: o('Tên sự kiện'), mo: o('Đang mở') === 'Có' };
  c.nhom = NHOM[o('Nhóm khách')] || 'congdong'; c.game = GAME[o('Game')] || 'cahai';
  c.truong = {}; for (var t in TRUONG) { var v = HOI[o('Hỏi ' + TRUONG[t])]; c.truong[t] = v === undefined ? 0 : v; }
  c.truong.ten = 2;
  c.qua = o('Tên quà') || 'Quà tặng tại quầy'; c.dieuKien = QUA[o('Ai được nhận quà')]; if (c.dieuKien === undefined) c.dieuKien = 1;
  c.theo = o('Mời Zalo, Fanpage') === 'Không' ? 0 : 1;
  c.hoiTV = o(COT_CTA[0]); c.nut1 = o(COT_CTA[1]); c.link1 = o(COT_CTA[2]); c.nut2 = o(COT_CTA[3]); c.link2 = o(COT_CTA[4]);
  return c;
}

/** Các loại quà của một sự kiện. so, tiLe là '' khi để trống. */
function docQua_(ma) {
  var bang = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB_QUA); if (!bang) return [];
  var h = tieuDe_(bang), ds = [];
  bang.getDataRange().getDisplayValues().slice(1).forEach(function (r) {
    var ten = r[h[COT_QUA[1]]].trim(); if (!ten || r[h[COT_QUA[0]]].trim().toLowerCase() !== ma.toLowerCase()) return;
    ds.push({ ten: ten, so: soQua_(r[h[COT_QUA[2]]]), tiLe: soQua_(r[h[COT_QUA[3]]]), sao: Math.min(3, soQua_(r[h[COT_QUA[4]]]) || 0) });
  });
  return ds;
}
/** '' khi trống; gõ sai chữ thì coi là 0 để không phát nhầm. Hiểu cả 12,5 lẫn 12.5 và 50%. */
function soQua_(v) { v = String(v === undefined || v === null ? '' : v).replace('%', '').replace(',', '.').trim(); if (!v) return ''; v = Number(v); return v >= 0 && isFinite(v) ? v : 0; }
/** Bốc theo tỷ lệ. Trúng món đã hết hoặc chưa đủ sao, hay không trúng món nào, thì nhận món "phần còn lại" còn hàng; không có thì ''. */
function bocQua_(ds, daPhat, sao) {
  var con = function (q) { return sao >= q.sao && (q.so === '' || (daPhat[q.ten] || 0) < q.so); }, so = Math.random() * 100, dong = 0, i;
  for (i = 0; i < ds.length; i++) if (ds[i].tiLe !== '') { dong += ds[i].tiLe; if (so < dong) { if (con(ds[i])) return ds[i].ten; break; } }
  for (i = 0; i < ds.length; i++) if (ds[i].tiLe === '' && con(ds[i])) return ds[i].ten;
  return '';
}

/* ---------- Ghi khách ---------- */
/** Trang gửi lên { id, sk, ma, d: {ten, nam, sdt, mail, dc, cty}, quan: [], tuVan: 1 | 0 | '', game, diem, sao, dongY }. Trả { ok, ma, qua } hoặc { loi, thuLai, trung }.
 *  Mỗi số điện thoại chỉ được ghi một lần trong một sự kiện. Sự kiện không hỏi số thì không giới hạn. */
function guiKhach(p) {
  try { return ghiKhach_(p); }
  catch (loi) { // Sheet lỗi: máy khách giữ lại và tự gửi lại, trang quản trị hiện lỗi
    console.error(loi);
    try { PropertiesService.getScriptProperties().setProperty('loiGhi', new Date().toISOString() + '|' + chu_(loi && loi.message, 200)); } catch (e) {}
    return { loi: 'Chưa ghi được vào Google Sheet.', thuLai: true };
  }
}
function ghiKhach_(p) {
  p = p || {};
  var c = cauHinh_(chu_(p.sk, 40)), id = chu_(p.id, 40), d = {}, t;
  if (!/^[\w-]{8,40}$/.test(id)) return { loi: 'Dữ liệu gửi lên chưa đúng. Bạn tải lại trang giúp mình.' };
  if (c.dong && !p.cho) return { loi: 'Sự kiện này đã đóng.' };
  if (p.dongY !== true) return { loi: 'Bạn cần đánh dấu đồng ý để gửi.' };
  var truong = c.truong || {}, muon = (c.hoiTV || c.dong) && (p.tuVan === 1 || p.tuVan === 0) ? (p.tuVan ? 'Có' : 'Không') : '';
  if (muon === 'Có' && !c.dong) { var tr = {}; for (t in truong) tr[t] = truong[t]; tr.sdt = 2; truong = tr; } // muốn gọi tư vấn thì phải có số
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
    var ds = cuoi > 1 ? sh.getRange(2, 1, cuoi - 1, sh.getLastColumn()).getDisplayValues() : [], dung = {}, phat = {};
    for (var i = 0; i < ds.length; i++) {
      var r = ds[i];
      if (r[h['Mã gửi']] === id) return { ok: true, ma: r[h['Mã quà']], qua: r[h['Quà']] || '' };
      if (r[h['Sự kiện']] !== ten) continue;
      if (r[h['Mã quà']]) dung[r[h['Mã quà']]] = 1;
      if (r[h['Quà']]) phat[r[h['Quà']]] = (phat[r[h['Quà']]] || 0) + 1;
      if (d.sdt && soGon_(r[h[TRUONG.sdt]]) === soGon_(d.sdt)) return { trung: true, loi: 'Số này đã tham gia. Mỗi số điện thoại chỉ tính một lần trong sự kiện.' };
    }
    var ma = '', qua = duoc ? (c.kieuQua ? bocQua_(docQua_(c.ma), phat, sao) : c.qua || '') : '';
    if (c.kieuQua && !qua) duoc = false;
    if (duoc) { ma = /^[A-Z0-9]{4}$/.test(p.ma || '') ? p.ma : maMoi_(); if (!p.cho) while (dung[ma]) ma = maMoi_(); }
    var moi = {
      'Thời gian': new Date(so_(p.luc, 1e14) > 1.7e12 && so_(p.luc, 1e14) <= Date.now() ? +p.luc : Date.now()), 'Sự kiện': ten, 'Nhóm khách': tenNhom_(c.nhom),
      'Nội dung quan tâm': (Array.isArray(p.quan) ? p.quan : []).slice(0, 6).map(function (x) { return chu_(x, 40); }).join(', '),
      'Game': tenGame_(p.game), 'Điểm': diem, 'Mã quà': ma, 'Đã nhận quà': false, 'Mã gửi': id, 'Muốn được tư vấn': muon, 'Quà': qua };
    for (t in TRUONG) moi[TRUONG[t]] = d[t];
    var dong = []; for (var j = 0; j < sh.getLastColumn(); j++) dong.push('');
    for (t in moi) if (h[t] !== undefined) dong[h[t]] = typeof moi[t] === 'string' ? anToan_(moi[t]) : moi[t];
    if (cuoi >= sh.getMaxRows()) sh.insertRowsAfter(cuoi, 500);
    var o = sh.getRange(cuoi + 1, 1, 1, dong.length);
    [TRUONG.sdt, TRUONG.nam, TRUONG.ten, TRUONG.dc, 'Mã quà', 'Mã gửi'].forEach(function (x) { if (h[x] !== undefined) sh.getRange(cuoi + 1, h[x] + 1).setNumberFormat('@'); });
    o.setValues([dong]);
    if (h['Đã nhận quà'] !== undefined) sh.getRange(cuoi + 1, h['Đã nhận quà'] + 1).insertCheckboxes();
    SpreadsheetApp.flush();
    return { ok: true, ma: ma, qua: qua };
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

/* ---------- Trang quản trị: link /exec?man=quantri ---------- */
/** Trả { ok, phien, ten } hoặc { loi }. Sai quá SAI_TOI_DA lần thì tài khoản đó phải chờ 10 phút. */
function dangNhap(tk, mk) {
  tk = chu_(tk, 40).toLowerCase(); mk = typeof mk === 'string' ? mk.slice(0, 100) : '';
  var kho = CacheService.getScriptCache(), k = 'sai_' + tk, sai = +(kho.get(k) || 0), chung = +(kho.get('sai*') || 0);
  if (sai >= SAI_TOI_DA || chung >= SAI_CHUNG) return { loi: 'Sai nhiều lần quá. Bạn chờ 10 phút rồi thử lại.' };
  var khoa = LockService.getScriptLock(); if (!khoa.tryLock(8000)) return { loi: 'Máy chủ đang bận, bạn thử lại nhé.' };
  try {
    maHoaMatKhau_();
    var o = timTK_(tk);
    if (!tk || !mk || !o || !dungMK_(mk, o.mk)) {
      kho.put(k, String(sai + 1), 600); kho.put('sai*', String(chung + 1), 600);
      return { loi: o && o.mk && o.mk.indexOf('ma$') !== 0 ? 'Mật khẩu đặt trong Sheet cần từ 8 ký tự. Bạn nhờ chủ Sheet đặt lại.' : 'Tài khoản hoặc mật khẩu chưa đúng.' };
    }
    kho.remove(k);
    var phien = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    kho.put('ph_' + phien, JSON.stringify({ tk: tk, dau: o.mk.slice(-16) }), PHIEN_GIAY);
    if (o.h[COT_TK[3]] !== undefined) o.sh.getRange(o.dong, o.h[COT_TK[3]] + 1).setValue(new Date());
    return { ok: true, phien: phien, ten: o.ten };
  } finally { khoa.releaseLock(); }
}
function thoatQuanTri(phien) { CacheService.getScriptCache().remove('ph_' + chu_(phien, 80)); return { ok: true }; }
/** Đổi mật khẩu gõ tay trong tab TaiKhoan thành chuỗi mã hóa (không đọc ngược lại được). */
function maHoaMatKhau_() {
  var sh = tab_(TAB_TK), h = tieuDe_(sh), n = sh.getLastRow(); if (n < 2) return;
  var ds = sh.getRange(2, h['Mật khẩu'] + 1, n - 1, 1).getDisplayValues();
  for (var i = 0; i < ds.length; i++) { var v = ds[i][0]; if (v.length >= 8 && v.indexOf('ma$') !== 0) { var muoi = Utilities.getUuid().replace(/-/g, ''); sh.getRange(i + 2, h['Mật khẩu'] + 1).setValue('ma$' + muoi + '$' + bam_(v, muoi)); } }
}
function bam_(mk, muoi) {
  var v = muoi + mk;
  for (var i = 0; i < 300; i++) v = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, muoi + v, Utilities.Charset.UTF_8));
  return v;
}
function dungMK_(mk, luu) { var a = luu.split('$'); return a.length === 3 && a[0] === 'ma' && bam_(mk, a[1]) === a[2]; }
function timTK_(tk) {
  var sh = tab_(TAB_TK), h = tieuDe_(sh), ds = sh.getDataRange().getDisplayValues();
  for (var i = 1; i < ds.length; i++) if (ds[i][h['Tài khoản']].trim().toLowerCase() === tk && ds[i][h['Đang dùng']].trim().toLowerCase() === 'có') return { sh: sh, h: h, dong: i + 1, ten: ds[i][h['Tài khoản']].trim(), mk: ds[i][h['Mật khẩu']] };
  return null;
}
/** Phiên còn hạn, tài khoản vẫn đang dùng và chưa đổi mật khẩu. */
function dungPhien_(phien) {
  phien = chu_(phien, 80); var v = /^[0-9a-f]{64}$/.test(phien) && CacheService.getScriptCache().get('ph_' + phien); if (!v) return null;
  v = JSON.parse(v); var o = timTK_(v.tk); return o && o.mk.slice(-16) === v.dau ? o : null;
}
var HET_PHIEN = { hetPhien: true, loi: 'Hết phiên đăng nhập. Bạn đăng nhập lại nhé.' };
/** Danh sách sự kiện, cài đặt chung và tình trạng ghi Sheet. Không trả thông tin cá nhân của khách. */
function taiQuanTri(phien) {
  if (!dungPhien_(phien)) return HET_PHIEN;
  var sh = tab_(TAB_SUKIEN), h = tieuDe_(sh), dem = demKhach_(), c = chung_(), ds = [];
  sh.getDataRange().getDisplayValues().slice(1).forEach(function (r) { if (!r[h['Mã sự kiện']].trim()) return; var s = docSuKien_(h, r), d = dem[s.suKien] || [0, '']; s.soKhach = d[0]; s.ganNhat = d[1]; s.quaDS = docQua_(s.ma).map(function (q) { q.daPhat = (d[2] || {})[q.ten] || 0; return q; }); s.kieuQua = s.quaDS.length ? 1 : 0; ds.push(s); });
  var l = String(PropertiesService.getScriptProperties().getProperty('loiGhi') || '').split('|');
  return { ok: true, chung: c, suKien: ds, ctaMau: CTA_MAU, loiGhi: l[1] ? { luc: l[0], loi: l.slice(1).join('|') } : null };
}
function demKhach_() {
  var sh = tab_(TAB_KHACH), h = tieuDe_(sh), n = sh.getLastRow(), dem = {}; if (n < 2) return dem;
  sh.getRange(2, 1, n - 1, sh.getLastColumn()).getDisplayValues().forEach(function (r) { var t = r[h['Sự kiện']]; if (!t) return; if (!dem[t]) dem[t] = [0, '', {}]; if (r[h['Quà']]) dem[t][2][r[h['Quà']]] = (dem[t][2][r[h['Quà']]] || 0) + 1; dem[t][0]++; dem[t][1] = r[h['Thời gian']]; });
  return dem;
}
/** Lưu một sự kiện và cài đặt chung. moi = true: thêm sự kiện mới. */
function luuQuanTri(phien, p) {
  if (!dungPhien_(phien)) return HET_PHIEN;
  p = p || {}; var s = p.suKien || {}, g = p.chung || {}, t, ma = chu_(s.ma, 30), ten = chu_(s.suKien, 60), loi = '';
  var nguoc = function (o, v) { for (var x in o) if (o[x] === v) return x; return null; };
  if (!/^[a-z0-9_-]{2,30}$/i.test(ma)) loi = 'Mã sự kiện viết liền không dấu, từ 2 đến 30 ký tự, ví dụ hoinghi0301.';
  else if (!ten) loi = 'Bạn chưa nhập tên sự kiện.';
  var link = function (v, goiDuoc) { v = chu_(v, 300); if (!v) return ''; if (/^https:\/\/[^\s"<>]+$/i.test(v)) return v; if (goiDuoc && /^[\d\s.+]{4,16}$/.test(v)) return v; loi = loi || 'Link "' + v.slice(0, 40) + '" chưa đúng. Link cần bắt đầu bằng https://' + (goiDuoc ? ', hoặc nhập số điện thoại.' : '.'); return ''; };
  var o = { 'Mã sự kiện': ma, 'Tên sự kiện': ten, 'Đang mở': s.mo ? 'Có' : 'Không', 'Nhóm khách': nguoc(NHOM, s.nhom), 'Game': nguoc(GAME, s.game), 'Tên quà': chu_(s.qua, 60), 'Ai được nhận quà': nguoc(QUA, s.dieuKien), 'Mời Zalo, Fanpage': s.theo ? 'Có' : 'Không' };
  for (t in TRUONG) o['Hỏi ' + TRUONG[t]] = t === 'ten' ? 'Bắt buộc' : nguoc(HOI, (s.truong || {})[t]);
  o[COT_CTA[0]] = chu_(s.hoiTV, 100); o[COT_CTA[1]] = chu_(s.nut1, 40); o[COT_CTA[2]] = link(s.link1, true); o[COT_CTA[3]] = chu_(s.nut2, 40); o[COT_CTA[4]] = link(s.link2, true);
  if (!loi) for (t = 1; t < 5; t += 2) if (Boolean(o[COT_CTA[t]]) !== Boolean(o[COT_CTA[t + 1]])) loi = 'Nút ' + (t + 1) / 2 + ' cần đủ cả chữ và link, hoặc để trống cả hai.';
  for (t in o) if (o[t] === null) loi = loi || 'Mục "' + t + '" chưa đúng.';
  var ds = [], tong = 0, daCo = {};
  if (s.kieuQua) {
    (Array.isArray(s.quaDS) ? s.quaDS : []).slice(0, QUA_TOI_DA).forEach(function (q) {
      q = q || {}; var tenQ = chu_(q.ten, 60), so = soQua_(q.so), tl = soQua_(q.tiLe), sao = Number(q.sao); if (!tenQ) return;
      if (daCo[tenQ]) loi = loi || 'Quà "' + tenQ + '" bị nhập hai lần.'; daCo[tenQ] = 1;
      if (so !== '' && so !== Math.floor(so)) loi = loi || 'Số lượng quà "' + tenQ + '" cần là số nguyên.';
      if (!(sao >= 0 && sao <= 3 && sao === Math.floor(sao))) loi = loi || 'Số sao của quà "' + tenQ + '" chưa đúng.';
      tong += tl || 0; ds.push([ma, tenQ, so, tl, sao]);
    });
    if (!ds.length) loi = loi || 'Bạn chưa nhập loại quà nào.';
    if (tong > 100.0001) loi = loi || 'Tổng tỷ lệ quà đang là ' + Math.round(tong * 100) / 100 + '%, cần từ 100% trở xuống.';
  }
  var chung = { 'Slogan': chu_(g.slogan, 60), 'Hotline': chu_(g.hotline, 20), 'Link Zalo OA': link(g.zalo), 'Link Fanpage': link(g.fanpage), 'Màu chủ đạo': chu_(g.mau, 7) };
  if (!/^#[0-9a-f]{6}$/i.test(chung['Màu chủ đạo'])) loi = loi || 'Màu chủ đạo chưa đúng.';
  if (loi) return { loi: loi };
  var khoa = LockService.getScriptLock(); if (!khoa.tryLock(8000)) return { loi: 'Máy chủ đang bận, bạn bấm Lưu lại nhé.' };
  try {
    var qua = ds, sh = tab_(TAB_SUKIEN), h = tieuDe_(sh); ds = sh.getDataRange().getDisplayValues(); var dong = 0, trong = 0, i;
    for (i = 1; i < ds.length; i++) {
      var m = ds[i][h['Mã sự kiện']].trim().toLowerCase(), n = ds[i][h['Tên sự kiện']].trim();
      if (!m && !n) { trong = trong || i + 1; continue; }
      if (m === ma.toLowerCase()) { if (p.moi) return { loi: 'Mã "' + ma + '" đã có. Bạn đặt mã khác nhé.' }; dong = i + 1; if (n !== ten && demKhach_()[n]) return { loi: 'Sự kiện "' + n + '" đã có khách nên không đổi tên được. Bạn thêm sự kiện mới nhé.' }; }
      else if (n === ten) return { loi: 'Đã có sự kiện khác tên này. Bạn đặt tên khác nhé.' };
    }
    if (!p.moi && !dong) return { loi: 'Không thấy sự kiện này trong Sheet nữa. Bạn tải lại trang nhé.' };
    if (!dong) { dong = trong || ds.length + 1; if (dong > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 20); }
    if (!p.moi) delete o['Mã sự kiện'];
    for (t in o) if (h[t] !== undefined) sh.getRange(dong, h[t] + 1).setValue(giuChu_(o[t]));
    luuQua_(ma, qua);
    var sc = tab_(TAB_CHUNG), v = sc.getDataRange().getDisplayValues();
    for (i = 0; i < v.length; i++) { t = v[i][0].trim(); if (chung[t] === undefined) continue; if (v[i][1] !== chung[t]) sc.getRange(i + 1, 2).setValue(giuChu_(chung[t])); delete chung[t]; }
    for (t in chung) { i = sc.getLastRow() + 1; sc.getRange(i, 1).setValue(t); sc.getRange(i, 2).setValue(giuChu_(chung[t])); } // dòng cài đặt bị thiếu thì thêm lại
    SpreadsheetApp.flush();
    CacheService.getScriptCache().removeAll(['ch_', 'ch_' + ma]);
  } finally { khoa.releaseLock(); }
  return taiQuanTri(phien);
}

/** Quầy tra mã quà theo mã 4 ký tự hoặc số điện thoại của khách. phat = mã gửi của lượt vừa trao quà thì đánh dấu đã nhận. Tên khách trả về dạng rút gọn. */
function traQua(phien, tim, phat) {
  if (!dungPhien_(phien)) return HET_PHIEN;
  tim = chu_(tim, 20).toUpperCase(); var so = soGon_(tim), theoMa = /^[A-Z0-9]{4}$/.test(tim);
  if (!theoMa && so.length < 9) return { loi: 'Nhập mã 4 ký tự hoặc đủ số điện thoại của khách.' };
  phat = chu_(phat, 40);
  var khoa = LockService.getScriptLock(); if (!khoa.tryLock(8000)) return { loi: 'Máy chủ đang bận, bạn thử lại nhé.' };
  try {
    var sh = tab_(TAB_KHACH), h = tieuDe_(sh), v = sh.getDataRange().getDisplayValues(), ds = [], i;
    for (i = v.length - 1; i > 0 && ds.length < 5; i--) {
      var r = v[i]; if (theoMa ? r[h['Mã quà']].toUpperCase() !== tim : soGon_(r[h[TRUONG.sdt]]) !== so) continue;
      var da = /^(true|có|đúng)$/i.test(r[h['Đã nhận quà']].trim()), o = { id: r[h['Mã gửi']], ten: tenGon_(r[h[TRUONG.ten]]), suKien: r[h['Sự kiện']], ma: r[h['Mã quà']], qua: r[h['Quà']] || '', luc: r[h['Thời gian']], daNhan: da };
      if (phat && phat === o.id && o.ma && !da) { sh.getRange(i + 1, h['Đã nhận quà'] + 1).setValue(true); SpreadsheetApp.flush(); o.daNhan = o.vuaTrao = true; }
      ds.push(o);
    }
    return { ok: true, ds: ds };
  } finally { khoa.releaseLock(); }
}
/** Ghi danh sách quà của một sự kiện: dùng lại các dòng cũ của nó, thừa thì để trống, không đụng sự kiện khác. */
function luuQua_(ma, qua) {
  var sh = tab_(TAB_QUA), h = tieuDe_(sh), v = sh.getDataRange().getDisplayValues(), cho = [], i, j;
  for (i = 1; i < v.length; i++) { var m = v[i][h[COT_QUA[0]]].trim().toLowerCase(); if (m === ma.toLowerCase()) cho.push(i + 1); }
  for (i = 1; i < v.length; i++) if (!v[i].join('').trim()) cho.push(i + 1);
  while (cho.length < qua.length) cho.push(Math.max(v.length, cho.length ? cho[cho.length - 1] : 0) + 1);
  if (qua.length && Math.max.apply(null, cho) > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 50);
  for (i = 0; i < cho.length; i++) for (j = 0; j < COT_QUA.length; j++) { var x = qua[i] ? qua[i][j] : ''; if (qua[i] || (v[cho[i] - 1] || [])[h[COT_QUA[j]]]) sh.getRange(cho[i], h[COT_QUA[j]] + 1).setValue(typeof x === 'string' ? giuChu_(x) : x); }
}

/* ---------- Tiện ích ---------- */
function chu_(v, dai) { return String(v === undefined || v === null || typeof v === 'object' ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, dai); }
function so_(v, max) { v = Math.round(Number(v)); return v > 0 ? Math.min(v, max) : 0; }
/** Chữ bắt đầu bằng = + - @ bị Sheet hiểu là công thức: thêm dấu ' để luôn là chữ. */
function anToan_(v) { return /^[=+\-@']/.test(v) ? "'" + v : v; }
/** Như trên, thêm cả chữ bắt đầu bằng số (mã 0301, số điện thoại) để Sheet không bỏ mất số 0 đầu. */
function giuChu_(v) { return /^\d/.test(v) ? "'" + v : anToan_(v); }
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
