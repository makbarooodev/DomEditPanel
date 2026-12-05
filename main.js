import {EditorState, Compartment, EditorSelection} from '@codemirror/state';
import {EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, highlightSpecialChars} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, indentMore, indentLess, selectAll, copyLineDown, deleteLine, selectLine, selectParentSyntax, undo, redo, cursorCharLeft, cursorCharRight, cursorLineUp, cursorLineDown, selectCharLeft, selectCharRight, selectLineUp, selectLineDown} from '@codemirror/commands';
import {syntaxHighlighting, HighlightStyle, indentUnit, bracketMatching, StreamLanguage} from '@codemirror/language';
import {searchKeymap, openSearchPanel} from '@codemirror/search';
import {tags as t} from '@lezer/highlight';
import {javascript} from '@codemirror/lang-javascript';
import {json} from '@codemirror/lang-json';
import {html} from '@codemirror/lang-html';
import {css} from '@codemirror/lang-css';
import {markdown} from '@codemirror/lang-markdown';
import {python} from '@codemirror/lang-python';
import {yaml} from '@codemirror/lang-yaml';
import {shell} from '@codemirror/legacy-modes/mode/shell';

const $ = s => document.querySelector(s);
const D = {theme: 'auto', ctheme: 'auto', font: 'Montserrat', size: 14, lh: 1.7, ln: 'on', tab: 2, wrap: true, hl: true};
const C = {...D};
const S = {url: '', key: '', kid: '', jar: {}, user: '', srv: null, file: null, dirty: false, ct: null, pin: true, dir: '/'};
let view, fonts = [];
try { Object.assign(C, JSON.parse(localStorage.getItem('pe_cfg') || '{}')); } catch (e) {}
try { Object.assign(S, JSON.parse(localStorage.getItem('pe_s') || '{}')); } catch (e) {}
const saveC = () => { try { localStorage.setItem('pe_cfg', JSON.stringify(C)); } catch (e) {} };
const saveS = () => { try { localStorage.setItem('pe_s', JSON.stringify({url: S.url, key: S.key, kid: S.kid, jar: S.jar, user: S.user})); } catch (e) {} };
const show = id => document.querySelectorAll('.scr').forEach(x => x.classList.toggle('on', x.id === id));
function toast(m) { const e = $('#toast'); e.textContent = m; e.className = 'g on'; clearTimeout(toast.h); toast.h = setTimeout(() => e.className = 'g', 2400); }
const isDark = () => C.theme === 'dark' || (C.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
const uiTheme = () => { document.documentElement.dataset.theme = isDark() ? 'dark' : 'light'; };
uiTheme();

/* ---------- HTTP: lewat CapacitorHttp (native), cookie dikelola manual ---------- */
function eat(h) {
  const k = Object.keys(h || {}).find(x => x.toLowerCase() === 'set-cookie');
  if (!k) return;
  String(h[k]).split(/,(?=\s*[\w.-]+=)/).forEach(c => {
    const kv = c.split(';')[0], i = kv.indexOf('=');
    if (i < 1) return;
    const n = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
    (v === '' || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) ? delete S.jar[n] : S.jar[n] = v;
  });
}
async function syncCookies() {
  try {
    const ck = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.CapacitorCookies;
    if (!ck) return;
    const r = await ck.getCookies({url: S.url});
    const a = Array.isArray(r) ? r : (r && Array.isArray(r.cookies) ? r.cookies : null);
    if (a) a.forEach(c => { const n = c.key || c.name; if (n) S.jar[n] = c.value; });
  } catch (e) {}
}
function msg(r) {
  const e = r.data && r.data.errors && r.data.errors[0], d = (e && e.detail) || '';
  if (/credentials|do not match/i.test(d)) return 'Username/email atau password salah.';
  if (/captcha/i.test(d)) return 'Panel memakai captcha. Masuk lewat tab API key.';
  if (r.status === 429) return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
  if (r.status === 419) return 'Sesi kedaluwarsa (419). Coba masuk lagi.';
  if (r.status === 401 || r.status === 403) return d || 'Akses ditolak. Cek akun atau API key.';
  return d || 'Permintaan gagal (kode ' + r.status + ').';
}
async function req(method, path, o = {}) {
  const h = {Accept: o.accept || 'application/json', 'X-Requested-With': 'XMLHttpRequest'};
  let data;
  if (o.json !== undefined) { h['Content-Type'] = 'application/json'; data = o.json; }
  else if (o.body !== undefined) { h['Content-Type'] = 'text/plain'; data = o.body; }
  if (S.key) h.Authorization = 'Bearer ' + S.key;
  const c = Object.entries(S.jar).map(([k, v]) => k + '=' + v).join('; ');
  if (c) h.Cookie = c;
  if (S.jar['XSRF-TOKEN']) h['X-XSRF-TOKEN'] = decodeURIComponent(S.jar['XSRF-TOKEN']);
  const N = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.CapacitorHttp;
  let r;
  if (N) {
    r = await N.request({url: S.url + path, method, headers: h, data, responseType: o.text ? 'text' : 'json'});
    eat(r.headers);
  } else {
    const f = await fetch(S.url + path, {method, headers: h, body: o.json !== undefined ? JSON.stringify(o.json) : data});
    r = {status: f.status, data: o.text ? await f.text() : await f.json().catch(() => null)};
  }
  if (r.status >= 400) throw new Error(msg(r));
  return r;
}
const A = p => '/api/client/servers/' + S.srv + p;

/* ---------- Login ---------- */
function err(m, info) {
  const e = $('#e1'); e.textContent = m; e.className = 'err' + (info ? ' in' : '');
  if (m && !info) { const bx = $('#go').closest('.box'); bx.classList.remove('shake'); void bx.offsetWidth; bx.classList.add('shake'); }
}
$('#mode').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  [...$('#mode').children].forEach(x => x.classList.toggle('on', x === b));
  $('#fpw').classList.toggle('no', b.dataset.m === 'key');
  $('#fk').classList.toggle('no', b.dataset.m !== 'key');
  $('#hint').classList.toggle('no', b.dataset.m === 'key');
  err('');
};
$('#eye').onclick = () => { const p = $('#pw'); const show = p.type === 'password'; p.type = show ? 'text' : 'password'; $('#eye').textContent = show ? 'Sembunyi' : 'Lihat'; };

async function mkKey() {
  try {
    const r = await req('POST', '/api/client/account/api-keys', {json: {description: 'DomEditPanel', allowed_ips: []}});
    const k = r.data && r.data.meta && r.data.meta.secret_key;
    if (k) { S.key = k; S.kid = (r.data.attributes && r.data.attributes.identifier) || ''; }
  } catch (e) {}
}
$('#go').onclick = async () => {
  const btn = $('#go'), isKey = $('#mode .on').dataset.m === 'key';
  let u = $('#url').value.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//.test(u)) u = 'https://' + u;
  err('');
  if (!u) return err('Isi link panel.');
  if (u !== S.url) S.ct = null;
  S.url = u;
  btn.classList.add('ld');
  try {
    if (isKey) {
      S.key = $('#key').value.trim(); S.kid = ''; S.jar = {};
      if (!S.key) throw new Error('Isi API key.');
      await req('GET', '/api/client');
    } else if (S.ct) {
      const r = await req('POST', '/auth/login/checkpoint', {json: {confirmation_token: S.ct, authentication_code: $('#code').value.trim(), recovery_token: ''}});
      if (!(r.data && r.data.data && r.data.data.complete)) throw new Error('Kode salah. Coba lagi.');
      S.ct = null; await syncCookies(); await mkKey();
    } else {
      const user = $('#usr').value.trim(), pw = $('#pw').value;
      if (!user || !pw) throw new Error('Isi username/email dan password.');
      S.key = ''; S.kid = ''; S.jar = {}; S.user = user;
      try { await req('GET', '/sanctum/csrf-cookie'); } catch (e) { await req('GET', '/auth/login', {accept: 'text/html', text: true}); }
      await syncCookies();
      const r = await req('POST', '/auth/login', {json: {user, password: pw}});
      const d = r.data && r.data.data;
      if (!d) throw new Error('Respons panel tidak dikenali. Cek link panel.');
      if (!d.complete) { S.ct = d.confirmation_token; $('#f2').classList.remove('no'); err('Masukkan kode 2FA lalu ketuk Masuk lagi.', 1); return; }
      await syncCookies(); await mkKey();
    }
    $('#pw').value = ''; $('#code').value = ''; saveS();
    await servers();
  } catch (e) { err(/Failed|network|timeout|CONNECTION/i.test(e.message) ? 'Tidak bisa terhubung ke panel. Cek link dan internet.' : e.message); }
  finally { btn.classList.remove('ld'); }
};
async function servers() {
  const j = (await req('GET', '/api/client')).data, box = $('#srvs');
  box.innerHTML = '';
  if (!j.data.length) box.textContent = 'Akun ini belum punya server.';
  j.data.forEach((d, i) => {
    const a = d.attributes, b = document.createElement('button');
    b.className = 'srv'; b.style.setProperty('--i', i); b.innerHTML = '<b></b><small></small>';
    b.firstChild.textContent = a.name; b.lastChild.textContent = a.identifier;
    b.onclick = () => openServer(a); box.appendChild(b);
  });
  show('s-pick');
}
$('#out').onclick = async () => {
  const b = $('#out'); b.classList.add('ld');
  if (S.key && S.kid) { try { await req('DELETE', '/api/client/account/api-keys/' + S.kid); } catch (e) {} }
  S.jar = {}; S.key = ''; S.kid = ''; S.ct = null;
  try { localStorage.removeItem('pe_s'); } catch (e) {}
  $('#key').value = ''; b.classList.remove('ld'); show('s-login');
};
$('#url').value = S.url || ''; $('#usr').value = S.user || '';
if (S.url && (S.key || Object.keys(S.jar).length)) servers().catch(() => show('s-login'));

/* ---------- Tema kode ---------- */
const PL = {d: 0, b: 1, bg: 'transparent', fg: '#1b1b1f', sel: '#1b1b1f2e', cur: '#000', gut: '#8d8d96', line: '#0000000d', kw: '#000', str: '#5a5a64', num: '#2f2f38', cm: '#9a9aa4', fn: '#1b1b1f', ty: '#3a3a44'};
const PD = {d: 1, b: 1, bg: 'transparent', fg: '#ececf0', sel: '#ffffff30', cur: '#fff', gut: '#7d7d87', line: '#ffffff10', kw: '#fff', str: '#b4b4bd', num: '#d6d6dd', cm: '#74747e', fn: '#fff', ty: '#cfcfd6'};
const TH = {
  'github-light': {d: 0, bg: '#ffffff', fg: '#24292f', sel: '#0969da33', cur: '#24292f', gut: '#8c959f', line: '#0000000a', kw: '#cf222e', str: '#0a3069', num: '#0550ae', cm: '#6e7781', fn: '#8250df', ty: '#953800'},
  monokai: {d: 1, bg: '#272822', fg: '#f8f8f2', sel: '#49483e', cur: '#f8f8f0', gut: '#90908a', line: '#3e3d32', kw: '#f92672', str: '#e6db74', num: '#ae81ff', cm: '#75715e', fn: '#a6e22e', ty: '#66d9ef'},
  dracula: {d: 1, bg: '#282a36', fg: '#f8f8f2', sel: '#44475a', cur: '#f8f8f2', gut: '#6272a4', line: '#44475a55', kw: '#ff79c6', str: '#f1fa8c', num: '#bd93f9', cm: '#6272a4', fn: '#50fa7b', ty: '#8be9fd'},
  nord: {d: 1, bg: '#2e3440', fg: '#d8dee9', sel: '#434c5e', cur: '#d8dee9', gut: '#616e88', line: '#3b4252', kw: '#81a1c1', str: '#a3be8c', num: '#b48ead', cm: '#616e88', fn: '#88c0d0', ty: '#8fbcbb'},
  'hc-black': {d: 1, bg: '#000000', fg: '#ffffff', sel: '#ffffff40', cur: '#ffff00', gut: '#ffffff', line: '#ffffff1f', kw: '#ffff00', str: '#00ff9c', num: '#7dd3ff', cm: '#b0b0b0', fn: '#ffffff', ty: '#ff9cf0'}
};
const mk = c => [
  EditorView.theme({
    '&': {color: c.fg, backgroundColor: c.bg},
    '.cm-content': {caretColor: c.cur},
    '.cm-cursor': {borderLeftColor: c.cur, borderLeftWidth: '2px'},
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {backgroundColor: c.sel + ' !important'},
    '.cm-gutters': {backgroundColor: 'transparent', color: c.gut, border: 'none'},
    '.cm-activeLine': {backgroundColor: c.line},
    '.cm-activeLineGutter': {backgroundColor: 'transparent', color: c.fg}
  }, {dark: !!c.d}),
  syntaxHighlighting(HighlightStyle.define([
    {tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: c.kw, fontWeight: c.b ? '700' : undefined},
    {tag: [t.string, t.special(t.string), t.regexp], color: c.str},
    {tag: [t.number, t.bool, t.null, t.atom], color: c.num},
    {tag: [t.comment, t.lineComment, t.blockComment], color: c.cm, fontStyle: 'italic'},
    {tag: [t.function(t.variableName), t.propertyName, t.definition(t.variableName)], color: c.fn},
    {tag: [t.typeName, t.className, t.tagName, t.attributeName], color: c.ty},
    {tag: t.heading, fontWeight: '700', color: c.kw}
  ]))
];
const theme = () => mk(C.ctheme === 'auto' ? (isDark() ? PD : PL) : (TH[C.ctheme] || PL));
const base = EditorView.theme({
  '&': {height: '100%'}, '.cm-scroller': {overflow: 'auto'}, '.cm-content': {padding: '10px 0 84px'},
  '.cm-panels': {background: 'var(--gl)', color: 'var(--tx)', borderColor: 'var(--ln)'},
  '.cm-panel input, .cm-panel button': {background: 'var(--in)', color: 'var(--tx)', border: '1px solid var(--ln)', borderRadius: '8px', padding: '6px 8px'}
});

/* ---------- Editor ---------- */
const cLang = new Compartment(), cTheme = new Compartment(), cFont = new Compartment(), cLn = new Compartment(), cWrap = new Compartment(), cHl = new Compartment(), cTab = new Compartment();
const LG = {};
[['js mjs cjs', () => javascript()], ['jsx', () => javascript({jsx: true})], ['ts', () => javascript({typescript: true})], ['tsx', () => javascript({jsx: true, typescript: true})],
 ['json', () => json()], ['html htm', () => html()], ['css', () => css()], ['md', () => markdown()], ['py', () => python()], ['yml yaml', () => yaml()],
 ['sh bash', () => StreamLanguage.define(shell)]].forEach(([k, f]) => k.split(' ').forEach(e => LG[e] = f));
const lang = p => { const f = LG[(p.split('.').pop() || '').toLowerCase()]; return f ? f() : []; };
const fam = () => C.font === 'monospace' ? 'monospace' : "'" + C.font + "', monospace";
const fontExt = () => EditorView.theme({'.cm-content, .cm-gutters': {fontFamily: fam(), fontSize: C.size + 'px', lineHeight: String(C.lh)}});
const lnExt = () => C.ln === 'on' ? lineNumbers() : [];
const hlExt = () => C.hl ? [highlightActiveLine(), highlightActiveLineGutter()] : [];
const tabExt = () => [EditorState.tabSize.of(+C.tab), indentUnit.of(' '.repeat(+C.tab))];
const exts = p => [
  base, cLang.of(lang(p)), cTheme.of(theme()), cFont.of(fontExt()), cLn.of(lnExt()), cWrap.of(C.wrap ? EditorView.lineWrapping : []), cHl.of(hlExt()), cTab.of(tabExt()),
  history(), drawSelection(), bracketMatching(), highlightSpecialChars(),
  keymap.of([{key: 'Mod-s', run: () => { save(); return true; }}, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
  EditorView.updateListener.of(u => { if (u.docChanged && !S.dirty && S.file) { S.dirty = true; $('#fname').textContent = '● ' + S.file.split('/').pop(); } })
];
view = new EditorView({parent: $('#ed'), state: EditorState.create({doc: '', extensions: exts('')})});
function apply() {
  uiTheme();
  view.dispatch({effects: [cTheme.reconfigure(theme()), cFont.reconfigure(fontExt()), cLn.reconfigure(lnExt()), cWrap.reconfigure(C.wrap ? EditorView.lineWrapping : []), cHl.reconfigure(hlExt()), cTab.reconfigure(tabExt())]});
  document.fonts.load('14px ' + (C.font === 'monospace' ? 'monospace' : '"' + C.font + '"')).finally(() => view.requestMeasure());
}

async function openServer(a) {
  S.srv = a.identifier; S.file = null; S.dirty = false;
  $('#sname').textContent = a.name; $('#fname').textContent = 'Belum ada file'; $('#empty').style.display = 'flex';
  view.setState(EditorState.create({doc: '', extensions: exts('')}));
  tbShow(); show('s-edit'); $('#side').classList.add('open');
  await loadDir('/');
}
async function loadDir(d) {
  try {
    const j = (await req('GET', A('/files/list?directory=' + encodeURIComponent(d)))).data;
    S.dir = d; $('#path').textContent = d;
    const it = j.data.map(x => x.attributes).sort((a, b) => (a.is_file - b.is_file) || a.name.localeCompare(b.name));
    $('#list').innerHTML = '';
    let i = 0;
    if (d !== '/') row(i++, '↑', '..', '', () => loadDir(d.replace(/\/[^/]+\/?$/, '') || '/'));
    it.forEach(f => {
      const p = (d === '/' ? '' : d) + '/' + f.name;
      f.is_file ? row(i++, '▤', f.name, kb(f.size), () => openFile(p)) : row(i++, '▸', f.name, '', () => loadDir(p));
    });
  } catch (e) { toast(e.message); }
}
const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function row(i, ic, name, meta, fn) {
  const b = document.createElement('button'); b.className = 'row'; b.style.setProperty('--i', i);
  b.innerHTML = '<i></i><span></span><small></small>';
  b.children[0].textContent = ic; b.children[1].textContent = name; b.children[2].textContent = meta;
  b.onclick = fn; $('#list').appendChild(b);
}
const guard = () => !S.dirty || confirm('Ada perubahan yang belum disimpan. Buang perubahan?');
async function openFile(p) {
  if (!guard()) return;
  try {
    const r = await req('GET', A('/files/contents?file=' + encodeURIComponent(p)), {text: true});
    const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data, null, 2);
    S.file = p; S.dirty = false;
    view.setState(EditorState.create({doc: text, extensions: exts(p)}));
    $('#fname').textContent = p.split('/').pop(); $('#empty').style.display = 'none'; $('#side').classList.remove('open'); tbShow();
  } catch (e) { toast(e.message); }
}
async function save() {
  if (!S.file) return toast('Belum ada file yang dibuka.');
  const b = $('#save'); b.classList.add('ld');
  try {
    await req('POST', A('/files/write?file=' + encodeURIComponent(S.file)), {body: view.state.doc.toString()});
    S.dirty = false; $('#fname').textContent = S.file.split('/').pop(); toast('Tersimpan');
  } catch (e) { toast(e.message); }
  finally { b.classList.remove('ld'); }
}
$('#save').onclick = save;
$('#menu').onclick = () => $('#side').classList.toggle('open');
$('#back').onclick = () => { if (guard()) servers().catch(e => toast(e.message)); };
$('#rst').onclick = async () => {
  if (!confirm('Restart server sekarang?')) return;
  const b = $('#rst'); b.classList.add('ld');
  try { await req('POST', A('/power'), {json: {signal: 'restart'}}); toast('Server di-restart'); } catch (e) { toast(e.message); }
  finally { b.classList.remove('ld'); }
};

/* ---------- Alat bantu seleksi ---------- */
const run = c => () => { if (S.file) c(view); };
const sel = () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
const cp = s => navigator.clipboard.writeText(s).catch(() => toast('Izin clipboard ditolak'));
const cs = f => () => { if (S.file) view.dispatch(view.state.changeByRange(r => { const s = f(view.state.sliceDoc(r.from, r.to)); return {changes: {from: r.from, to: r.to, insert: s}, range: EditorSelection.range(r.from, r.from + s.length)}; })); };
const AC = [
  ['↶', run(undo)], ['↷', run(redo)],
  ['Kata', () => { const r = S.file && view.state.wordAt(view.state.selection.main.head); if (r) view.dispatch({selection: r}); }],
  ['Baris', run(selectLine)], ['Perluas', run(selectParentSyntax)],
  ['◀', run(cursorCharLeft)], ['▶', run(cursorCharRight)], ['▲', run(cursorLineUp)], ['▼', run(cursorLineDown)],
  ['Pilih ◀', run(selectCharLeft)], ['Pilih ▶', run(selectCharRight)], ['Pilih ▲', run(selectLineUp)], ['Pilih ▼', run(selectLineDown)],
  ['Salin', () => S.file && cp(sel()).then(() => toast('Disalin'))],
  ['Potong', () => S.file && cp(sel()).then(() => view.dispatch(view.state.replaceSelection('')))],
  ['Tempel', () => S.file && navigator.clipboard.readText().then(s => view.dispatch(view.state.replaceSelection(s))).catch(() => toast('Izin clipboard ditolak'))],
  ['Semua', run(selectAll)], ['Komentar', run(toggleComment)], ['Indent +', run(indentMore)], ['Indent −', run(indentLess)],
  ['ABC', cs(s => s.toUpperCase())], ['abc', cs(s => s.toLowerCase())],
  ['Duplikat', run(copyLineDown)], ['Hapus baris', run(deleteLine)], ['Cari', run(openSearchPanel)]
];
AC.forEach(([n, fn]) => { const b = document.createElement('button'); b.textContent = n; b.onpointerdown = e => e.preventDefault(); b.onclick = fn; $('#tb').appendChild(b); });
function tbShow() { $('#tb').classList.toggle('on', S.pin && !!S.file); }
$('#pin').onclick = () => { S.pin = !S.pin; $('#pin').classList.toggle('o', !S.pin); tbShow(); };

/* ---------- Pengaturan ---------- */
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('pe', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = no; });
async function fput(k, v) { try { const d = await idb(); return new Promise(ok => { const x = d.transaction('f', 'readwrite'); x.objectStore('f').put(v, k); x.oncomplete = ok; }); } catch (e) {} }
async function fall() {
  try {
    const d = await idb(), s = d.transaction('f').objectStore('f');
    return await new Promise(ok => { const ks = s.getAllKeys(); ks.onsuccess = () => { const vs = s.getAll(); vs.onsuccess = () => ok(ks.result.map((k, i) => [k, vs.result[i]])); }; });
  } catch (e) { return []; }
}
const reg = (n, b) => new FontFace(n, b).load().then(f => { document.fonts.add(f); if (!fonts.includes(n)) fonts.push(n); }).catch(() => {});
fall().then(l => Promise.all(l.map(([n, b]) => reg(n, b)))).then(apply);
const F = [
  ['theme', 'Tema aplikasi', 'seg', [['light', 'Terang'], ['dark', 'Gelap'], ['auto', 'Sistem']]],
  ['ctheme', 'Tema tulisan kode', 'sel', [['auto', 'Otomatis (ikut tema)'], ['github-light', 'GitHub Terang'], ['monokai', 'Monokai'], ['dracula', 'Dracula'], ['nord', 'Nord'], ['hc-black', 'Kontras tinggi']]],
  ['font', 'Font kode', 'font'],
  ['size', 'Ukuran font', 'rng', 10, 24, 1],
  ['lh', 'Tinggi baris', 'rng', 1.2, 2.4, 0.1],
  ['ln', 'Nomor baris', 'seg', [['on', 'Tampil'], ['off', 'Sembunyi']]],
  ['tab', 'Ukuran tab', 'seg', [['2', '2'], ['4', '4']]],
  ['wrap', 'Bungkus baris panjang', 'sw'],
  ['hl', 'Sorot baris aktif', 'sw']
];
function sheet() {
  let h = '';
  F.forEach(([k, lb, ty, a, b, st]) => {
    if (ty === 'seg') h += `<div class="fld"><div>${lb}</div><div class="seg" data-k="${k}">${a.map(([v, n]) => `<button data-v="${v}" class="${String(C[k]) === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
    else if (ty === 'sel' || ty === 'font') {
      const op = ty === 'font' ? [['Montserrat', 'Montserrat (bawaan)'], ['monospace', 'Monospace sistem'], ...fonts.map(f => [f, f + ' (impor)'])] : a;
      h += `<div class="fld"><div>${lb}</div><select data-k="${k}">${op.map(([v, n]) => `<option value="${v}" ${C[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
      if (ty === 'font') h += '<button class="btn o full" id="imp" style="margin-top:10px">Impor font (.ttf .otf .woff)</button>';
    } else if (ty === 'rng') h += `<div class="fld"><div>${lb}<span>${C[k]}</span></div><input type="range" data-k="${k}" min="${a}" max="${b}" step="${st}" value="${C[k]}"></div>`;
    else h += `<label class="sw">${lb}<input type="checkbox" data-k="${k}" ${C[k] ? 'checked' : ''}></label>`;
  });
  $('#sbody').innerHTML = h;
}
const put = (k, v) => { C[k] = v; saveC(); apply(); };
$('#sbody').onclick = e => {
  const b = e.target.closest('.seg button');
  if (b) { put(b.parentNode.dataset.k, b.dataset.v); sheet(); }
  if (e.target.id === 'imp') $('#ff').click();
};
$('#sbody').oninput = e => {
  const k = e.target.dataset.k; if (!k) return;
  if (e.target.type === 'checkbox') put(k, e.target.checked);
  else if (e.target.type === 'range') { put(k, +e.target.value); e.target.parentNode.firstChild.lastChild.textContent = e.target.value; }
  else put(k, e.target.value);
};
$('#ff').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const n = f.name.replace(/\.[^.]+$/, '').replace(/[^\w ]/g, ' ').trim() || 'Font Saya', b = await f.arrayBuffer();
  await reg(n, b.slice(0)); await fput(n, b); put('font', n); sheet(); toast('Font diimpor: ' + n); e.target.value = '';
};
const openSheet = v => { if (v) sheet(); $('#sheet').classList.toggle('open', v); $('#ov').classList.toggle('on', v); };
$('#cfg').onclick = () => openSheet(true);
$('#done').onclick = $('#ov').onclick = () => openSheet(false);
matchMedia('(prefers-color-scheme: dark)').onchange = apply;
