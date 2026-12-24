// Gộp ban-thu.html + qrcode.js thành gas/Index.html cho Apps Script.
// node booth/build.js                        -> gas/Index.html
// node booth/build.js <ID Sheet> <file.json>  -> thêm gói dự án Apps Script (không đưa vào git vì có ID Sheet)
const fs = require('fs'), path = require('path');
const doc = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
let html = doc('ban-thu.html');
const thay = (a, b) => { if (html.split(a).length !== 2) throw new Error('Không thấy đúng một chỗ: ' + a); html = html.replace(a, () => b); };
thay('<script src="qrcode.js" defer></script>', '<script>\n' + doc('qrcode.js').replace(/<\/script/gi, '<\\/script') + '\n</script>');
html = html.replace(/<meta name="claude:search"[^>]*>\n/, '');
if (html.split('/*CAU_HINH*/null').length !== 2) throw new Error('Thiếu chỗ điền cấu hình');
fs.writeFileSync(path.join(__dirname, 'gas/Index.html'), html);
const [, , id, ra] = process.argv;
if (id && ra) {
  const code = doc('gas/Code.gs').replace("'ID_GOOGLE_SHEET'", JSON.stringify(id));
  fs.writeFileSync(ra, JSON.stringify({ files: [
    { name: 'appsscript', type: 'json', source: doc('gas/appsscript.json') },
    { name: 'Code', type: 'server_js', source: code },
    { name: 'Index', type: 'html', source: html } ] }));
}
