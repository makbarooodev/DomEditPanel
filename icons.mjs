import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const BIRD = `<path fill="#fff" d="M24 60C24 46 36 38 50 40C60 41 67 47 68 55C68 68 55 77 41 75C31 73 24 68 24 60Z"/><path fill="#fff" d="M50 38C50 28 58 21 67 23C75 25 77 33 73 39C69 45 58 46 50 38Z"/><path fill="#fff" d="M74 29L91 34L75 38Z"/><path fill="#fff" d="M28 62L3 52L9 62L1 68L11 68L29 70Z"/><path fill="#fff" d="M60 24C60 17 65 13 71 14C67 16 66 19 66 24Z"/><path fill="#9a9aa4" d="M28 58C34 44 54 42 66 50C62 62 46 70 33 66Z"/><path fill="#6c6c76" d="M33 58C39 50 51 49 59 53C54 60 44 64 36 62Z"/><path fill="#6c6c76" d="M44 76L42 84L47 84L48 76Z"/><circle cx="66" cy="31" r="2.6" fill="#111"/>`;
const R = 'android/app/src/main/res';
const svg = (n, inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}">${inner}</svg>`);
const grad = '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3a42"/><stop offset="1" stop-color="#09090b"/></linearGradient></defs>';
const bird = (s, x, y) => `<g transform="translate(${x} ${y}) scale(${s})">${BIRD}</g>`;
const full = svg(100, grad + '<rect width="100" height="100" rx="22" fill="url(#g)"/>' + bird(0.76, 15, 13));
const round = svg(100, grad + '<circle cx="50" cy="50" r="50" fill="url(#g)"/>' + bird(0.66, 19, 18));
const fg = svg(108, bird(0.54, 29, 28));
const png = (buf, n) => sharp(buf, { density: 400 }).resize(n, n).png();

const SIZES = { mdpi: [48, 108], hdpi: [72, 162], xhdpi: [96, 216], xxhdpi: [144, 324], xxxhdpi: [192, 432] };
for (const [d, [a, b]] of Object.entries(SIZES)) {
  const dir = `${R}/mipmap-${d}`;
  fs.mkdirSync(dir, { recursive: true });
  await png(full, a).toFile(`${dir}/ic_launcher.png`);
  await png(round, a).toFile(`${dir}/ic_launcher_round.png`);
  await png(fg, b).toFile(`${dir}/ic_launcher_foreground.png`);
}

const adaptive = '<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n';
fs.mkdirSync(`${R}/mipmap-anydpi-v26`, { recursive: true });
fs.writeFileSync(`${R}/mipmap-anydpi-v26/ic_launcher.xml`, adaptive);
fs.writeFileSync(`${R}/mipmap-anydpi-v26/ic_launcher_round.xml`, adaptive);

// warna latar ikon: ubah yang sudah ada, kalau belum ada baru dibuat
let patched = false;
const re = /(<color name="ic_launcher_background">)[^<]*(<\/color>)/;
for (const f of fs.readdirSync(`${R}/values`)) {
  const p = `${R}/values/${f}`;
  if (!f.endsWith('.xml')) continue;
  const s = fs.readFileSync(p, 'utf8');
  if (re.test(s)) { fs.writeFileSync(p, s.replace(re, '$1#111114$2')); patched = true; }
}
if (!patched) fs.writeFileSync(`${R}/values/ic_launcher_background.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#111114</color>\n</resources>\n');

// splash: ganti logo bawaan Capacitor
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of walk(R).filter((x) => path.basename(x) === 'splash.png')) {
  try {
    const { width: w, height: h } = await sharp(f).metadata();
    const s = Math.round(Math.min(w, h) * 0.34);
    const b = await png(full, s).toBuffer();
    await sharp({ create: { width: w, height: h, channels: 4, background: '#0b0b0d' } }).composite([{ input: b, gravity: 'centre' }]).png().toFile(f + '.tmp');
    fs.renameSync(f + '.tmp', f);
  } catch (e) { console.log('splash dilewati:', f, e.message); }
}
console.log('Ikon dan splash selesai.');
