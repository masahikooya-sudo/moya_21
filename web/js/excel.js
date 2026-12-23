// Excel(.xlsx / .xlsm)から、文字・図形・画像を位置付きで取り出す
var SL = globalThis.SL || (globalThis.SL = {});
{
  const kids = (el, name) => (el ? [...el.children].filter(c => !name || c.localName === name) : []);
  const kid = (el, ...path) => path.reduce((e, n) => e && kids(e, n)[0], el);
  const all = (el, name) => (el ? [...el.getElementsByTagNameNS('*', name)] : []);
  const attr = (el, name) => el?.getAttribute(name) ?? el?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', name.replace('r:', '')) ?? null;
  const colName = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  const colNum = s => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const addr = (r, c) => colName(c) + (r + 1);
  const fail = msg => { throw Object.assign(new Error(msg), { user: true }); };
  // ふりがな(rPh)を除いた文字
  const richText = el => all(el, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

  SL.readExcel = async file => {
    if (file.size > 50 * 1024 * 1024) fail('ファイルが50MBを超えています。画像を圧縮するか、シートを分けて保存してください。');
    const buf = await file.arrayBuffer(), sig = new Uint8Array(buf.slice(0, 4));
    if (sig[0] === 0xd0 && sig[1] === 0xcf) fail('古い形式(.xls)か、パスワード付きのファイルです。Excelで開き、パスワードを外して「Excelブック(.xlsx)」形式で保存し直してください。');
    if (sig[0] !== 0x50 || sig[1] !== 0x4b) fail('Excelファイル(.xlsx / .xlsm)ではないようです。');
    let zip;
    try { zip = await JSZip.loadAsync(buf); } catch { fail('ファイルが壊れているため開けません。Excelで開いて保存し直してください。'); }
    if (Object.values(zip.files).reduce((a, f) => a + (f._data?.uncompressedSize || 0), 0) > 500 * 1024 * 1024) fail('ファイルの中身が大きすぎます。シートを分けて保存してください。');

    const cache = new Map();
    const xml = async path => {
      if (cache.has(path)) return cache.get(path);
      const f = zip.file(path), doc = f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null;
      const ok = doc && !doc.getElementsByTagName('parsererror').length ? doc.documentElement : null;
      cache.set(path, ok);
      return ok;
    };
    const resolve = (base, target) => {
      if (target.startsWith('/')) return target.slice(1);
      const parts = base.split('/').slice(0, -1);
      for (const p of target.split('/')) p === '..' ? parts.pop() : p !== '.' && parts.push(p);
      return parts.join('/');
    };
    const rels = async path => {
      const i = path.lastIndexOf('/'), x = await xml(`${path.slice(0, i + 1)}_rels/${path.slice(i + 1)}.rels`);
      return kids(x).filter(r => r.getAttribute('TargetMode') !== 'External').map(r => ({ id: r.getAttribute('Id'), type: r.getAttribute('Type').split('/').pop(), path: resolve(path, r.getAttribute('Target')) }));
    };

    const wbPath = (await rels('')).find(r => r.type === 'officeDocument')?.path || 'xl/workbook.xml';
    const wb = await xml(wbPath);
    if (!wb) fail('Excelファイルとして読めませんでした。「Excelブック(.xlsx)」形式で保存し直してください。');
    const wbRels = await rels(wbPath), part = t => wbRels.find(r => r.type === t)?.path;
    const strings = kids(await xml(part('sharedStrings') || '-'), 'si').map(richText);
    const isDate = await dateStyles(await xml(part('styles') || '-'));
    const date1904 = /^(1|true)$/.test(kid(wb, 'workbookPr')?.getAttribute('date1904') || '');
    const cellImages = await inCellImages(xml, rels, zip);

    const book = { name: file.name.replace(/\.[^.]+$/, ''), sheets: [], hidden: [], images: [], unread: [] };
    for (const s of kids(kid(wb, 'sheets'))) {
      const name = s.getAttribute('name');
      if ((s.getAttribute('state') || 'visible') !== 'visible') { book.hidden.push(name); continue; }
      const path = wbRels.find(r => r.id === attr(s, 'r:id'))?.path, x = path && await xml(path);
      if (!x || x.localName !== 'worksheet') continue;
      const sheet = { name, items: [] };
      const grid = metrics(x);
      readCells(x, sheet, { strings, isDate, date1904, cellImages });
      for (const r of await rels(path)) {
        if (r.type === 'comments') for (const c of all(await xml(r.path), 'comment')) {
          const text = richText(c).replace(/^\[Threaded comment\][\s\S]*?Comment:\s*/, '').trim(), p = parseRef(c.getAttribute('ref'));
          if (text) sheet.items.push({ kind: 'comment', text, r: p.r, c: p.c, ref: c.getAttribute('ref') });
        }
        if (r.type === 'drawing') await readDrawing(r.path, sheet, grid);
      }
      // 画像を取り出す。同じ画像の使い回しでも位置ごとに番号を付ける
      sheet.items.sort((a, b) => a.r - b.r || a.c - b.c);
      for (const it of sheet.items) if (it.kind === 'image') {
        const ext = it.path.split('.').pop().toLowerCase(), f = zip.file(it.path);
        if (!MIME[ext] || !f) { it.kind = 'unread'; book.unread.push(`シート「${name}」${it.ref} の画像(${ext.toUpperCase()}形式)`); continue; }
        it.no = book.images.length + 1;
        it.blob = new Blob([await f.async('arraybuffer')], { type: MIME[ext] });
        book.images.push({ no: it.no, sheet: name, ref: it.ref, blob: it.blob });
      }
      frames(sheet);
      if (sheet.items.length) book.sheets.push(sheet);
    }
    if (!book.sheets.length) fail('文字や画像のある表示シートが見つかりませんでした。');
    return book;

    async function readDrawing(path, sheet, grid) {
      const x = await xml(path), rl = await rels(path);
      for (const a of kids(x)) {
        const from = kid(a, 'from'), to = kid(a, 'to');
        const num = (el, n) => +(kid(el, n)?.textContent || 0);
        let p0, p1;
        if (from) p0 = grid.at(num(from, 'col'), num(from, 'colOff'), num(from, 'row'), num(from, 'rowOff'));
        else { const pos = kid(a, 'pos'); if (!pos) continue; p0 = [+pos.getAttribute('x'), +pos.getAttribute('y')]; }
        if (to) p1 = grid.at(num(to, 'col'), num(to, 'colOff'), num(to, 'row'), num(to, 'rowOff'));
        else { const e = kid(a, 'ext'); p1 = [p0[0] + +(e?.getAttribute('cx') || 0), p0[1] + +(e?.getAttribute('cy') || 0)]; }
        walk(a, [p0[0], p0[1], p1[0], p1[1]], null);
      }
      function walk(el, box, map) {
        for (let n of kids(el)) {
          // 互換用の二重定義は、読めるほうを1つだけ使う
          if (n.localName === 'AlternateContent') { walk(kid(n, 'Choice') || kid(n, 'Fallback'), box, map); continue; }
          if (!['pic', 'sp', 'cxnSp', 'grpSp', 'graphicFrame'].includes(n.localName)) continue;
          const xf = kid(n, 'spPr', 'xfrm') || kid(n, 'grpSpPr', 'xfrm'), g = (e, k) => +(e?.getAttribute(k) || 0);
          const off = kid(xf, 'off'), ext = kid(xf, 'ext');
          const b = map && off ? [map(0, g(off, 'x')), map(1, g(off, 'y')), map(0, g(off, 'x') + g(ext, 'cx')), map(1, g(off, 'y') + g(ext, 'cy'))] : box;
          const [r, c] = grid.cell(b[0], b[1]), [r2, c2] = grid.cell(b[2], b[3]);
          const base = { r, c, box: b, ref: addr(r, c) + (r2 > r || c2 > c ? ':' + addr(r2, c2) : '') };
          if (n.localName === 'grpSp') {
            const co = kid(xf, 'chOff'), ce = kid(xf, 'chExt');
            const m = ce && g(ce, 'cx') && g(ce, 'cy') ? (i, v) => b[i] + ((v - g(co, i ? 'y' : 'x')) / g(ce, i ? 'cy' : 'cx')) * (b[i + 2] - b[i]) : null;
            walk(n, b, m);
          } else if (n.localName === 'pic') {
            const id = attr(kid(n, 'blipFill', 'blip'), 'r:embed') || attr(kid(n, 'blipFill', 'blip'), 'r:link'), t = rl.find(q => q.id === id);
            if (t) sheet.items.push({ kind: 'image', path: t.path, ...base });
          } else if (n.localName === 'sp') {
            const text = all(kid(n, 'txBody'), 'p').map(p => all(p, 't').map(t => t.textContent).join('')).filter(Boolean).join('\n').trim();
            const geo = kid(n, 'spPr', 'prstGeom')?.getAttribute('prst') || '';
            if (text) sheet.items.push({ kind: 'shape', callout: /callout/i.test(geo), text, ...base });
            else sheet.items.push({ kind: 'frame', ...base });
          } else if (n.localName === 'graphicFrame') {
            const text = all(n, 't').map(t => t.textContent).join(' ').trim();
            if (text) sheet.items.push({ kind: 'shape', text, ...base });
          }
        }
      }
    }
  };

  const parseRef = ref => { const m = ref.match(/^([A-Z]+)(\d+)/); return { c: colNum(m[1]), r: +m[2] - 1 }; };

  // 行の高さと列の幅から、位置(EMU)とセルを相互に変換する
  function metrics(x) {
    const f = kid(x, 'sheetFormatPr'), dw = +(f?.getAttribute('defaultColWidth') || 8.43), dh = +(f?.getAttribute('defaultRowHeight') || 15);
    const W = new Map(), H = new Map();
    for (const c of kids(kid(x, 'cols'))) for (let i = +c.getAttribute('min') - 1; i < Math.min(+c.getAttribute('max'), 1000); i++) W.set(i, c.getAttribute('hidden') === '1' ? 0 : +(c.getAttribute('width') || dw));
    for (const r of kids(kid(x, 'sheetData'))) if (r.getAttribute('hidden') === '1') H.set(+r.getAttribute('r') - 1, 0); else if (r.getAttribute('ht')) H.set(+r.getAttribute('r') - 1, +r.getAttribute('ht'));
    const cw = i => (W.get(i) ?? dw) * 7.5 * 9525, rh = i => (H.get(i) ?? dh) * 12700;
    const sum = (fn, n) => { let s = 0; for (let i = 0; i < n; i++) s += fn(i); return s; };
    const find = (fn, v, max) => { let i = 0, s = 0; while (i < max && s + fn(i) <= v + 1) s += fn(i++); return i; };
    return { at: (c, co, r, ro) => [sum(cw, c) + co, sum(rh, r) + ro], cell: (px, py) => [find(rh, py, 1048575), find(cw, px, 16383)] };
  }

  function readCells(x, sheet, o) {
    const merged = new Map();
    for (const m of kids(kid(x, 'mergeCells'))) { const [a, b] = m.getAttribute('ref').split(':'); if (b) merged.set(a, { ref: a + ':' + b, end: parseRef(b) }); }
    let r = -1;
    for (const row of kids(kid(x, 'sheetData'), 'row')) {
      r = row.getAttribute('r') ? +row.getAttribute('r') - 1 : r + 1;
      let c = -1;
      for (const el of kids(row, 'c')) {
        const ref = el.getAttribute('r');
        c = ref ? parseRef(ref).c : c + 1;
        const a = addr(r, c), v = kid(el, 'v')?.textContent ?? '', t = el.getAttribute('t'), vm = el.getAttribute('vm');
        if (vm && o.cellImages[vm]) { sheet.items.push({ kind: 'image', path: o.cellImages[vm], r, c, ref: a }); continue; }
        let text = t === 's' ? strings(o, v) : t === 'inlineStr' ? richText(kid(el, 'is')) : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
        if ((!t || t === 'n') && v !== '') {
          const s = +el.getAttribute('s');
          if (o.isDate(s)) text = toDate(+v, o.date1904);
          else if (/\.\d{6,}|e/i.test(v)) text = String(+(+v).toPrecision(12));
        }
        text = text.replace(/_x000D_/g, '').replace(/\r\n?/g, '\n').trim();
        const m = merged.get(a);
        if (text) sheet.items.push({ kind: 'cell', text, r, c, r2: m?.end.r ?? r, c2: m?.end.c ?? c, ref: m?.ref || a });
      }
    }
  }
  const strings = (o, v) => o.strings[+v] ?? '';

  async function dateStyles(x) {
    const custom = new Map(kids(kid(x, 'numFmts')).map(f => [+f.getAttribute('numFmtId'), f.getAttribute('formatCode')]));
    const ids = kids(kid(x, 'cellXfs')).map(f => +f.getAttribute('numFmtId'));
    return s => {
      const id = ids[s] ?? 0;
      if (custom.has(id)) return /[ymdhs]/i.test(custom.get(id).replace(/"[^"]*"|\[(?!h|m|s)[^\]]*\]|\\./gi, '').replace(/General/gi, ''));
      return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
    };
  }
  function toDate(v, d1904) {
    const d = new Date(Math.round((v + (d1904 ? 1462 : 0) - 25569) * 864e5)), p = n => String(n).padStart(2, '0');
    const time = `${d.getUTCHours()}:${p(d.getUTCMinutes())}`, day = `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    return v < 1 ? time : v % 1 ? `${day} ${time}` : day;
  }

  // 「セル内に配置」された画像(新しいExcel)
  async function inCellImages(xml, rels, zip) {
    const meta = await xml('xl/metadata.xml'), rv = await xml('xl/richData/rdrichvalue.xml'), rel = await xml('xl/richData/richValueRel.xml');
    if (!meta || !rv || !rel) return {};
    const targets = await rels('xl/richData/richValueRel.xml'), out = {};
    const list = kids(rel).map(r => targets.find(t => t.id === attr(r, 'r:id'))?.path);
    const fut = kids(meta, 'futureMetadata').find(f => f.getAttribute('name') === 'XLRICHVALUE');
    const idx = kids(fut, 'bk').map(b => +all(b, 'rvb')[0]?.getAttribute('i'));
    kids(kid(meta, 'valueMetadata'), 'bk').forEach((b, i) => {
      const v = kids(rv, 'rv')[idx[+kid(b, 'rc')?.getAttribute('v')]], path = list[+kid(v, 'v')?.textContent];
      if (path && zip.file(path)) out[i + 1] = path;
    });
    return out;
  }

  // 画像の上に重ねた枠・吹き出しに、「画像3の右上」のような位置を付ける
  function frames(sheet) {
    const imgs = sheet.items.filter(i => i.kind === 'image' && i.box);
    for (const it of sheet.items) {
      if (it.kind !== 'frame' && it.kind !== 'shape') continue;
      const cx = (it.box[0] + it.box[2]) / 2, cy = (it.box[1] + it.box[3]) / 2;
      const m = imgs.find(g => cx >= g.box[0] && cx <= g.box[2] && cy >= g.box[1] && cy <= g.box[3]);
      if (!m) continue;
      const h = Math.min(2, Math.floor(((cx - m.box[0]) / (m.box[2] - m.box[0])) * 3)), v = Math.min(2, Math.floor(((cy - m.box[1]) / (m.box[3] - m.box[1])) * 3));
      it.on = `画像${m.no}の${h === 1 && v === 1 ? '中央' : ['左', '中央', '右'][h] + ['上', '', '下'][v]}`;
    }
    sheet.items = sheet.items.filter(i => i.kind !== 'frame' || i.on);
  }

  // AIに渡す文章。行ごとにまとめ、元の並び順を保つ
  SL.excelText = (book, names) => {
    const out = [];
    for (const s of book.sheets.filter(s => !names || names.includes(s.name))) {
      out.push(`===== シート「${s.name}」 =====`);
      let row = [], at = -1;
      const flush = () => { if (row.length) out.push(row.join(' | ')); row = []; };
      for (const it of s.items) {
        const text = (it.text || '').replace(/\n/g, ' / ');
        if (it.kind === 'cell') { if (it.r !== at) flush(); at = it.r; row.push(`${it.ref}: ${text}`); continue; }
        flush();
        const on = it.on ? ` ${it.on}` : '';
        out.push({ comment: `[コメント ${it.ref}] ${text}`, shape: `[${it.callout ? '吹き出し' : 'テキストボックス・図形'} ${it.ref}${on}] ${text}`, frame: `[強調の枠 ${it.ref}${on}]`, image: `[画像${it.no} ${it.ref}]`, unread: `[読み取れない画像 ${it.ref}]` }[it.kind]);
      }
      flush();
      out.push('');
    }
    return out.join('\n');
  };
}
