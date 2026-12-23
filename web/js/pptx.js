// 配置結果 → PowerPoint(.pptx)。図形と、図形に接続されたコネクタだけで作る。
var SL = globalThis.SL || (globalThis.SL = {});
{
  const E = n => Math.round(n * 914400);
  const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = list => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([t, target], i) => `<Relationship Id="rId${i + 1}" Type="${t.startsWith('http') ? t : REL + '/' + t}" Target="${target}"/>`).join('')}</Relationships>`;
  const FONT = '<a:latin typeface="Meiryo UI"/><a:ea typeface="Meiryo UI"/><a:cs typeface="Meiryo UI"/>';
  const GEO = { rect: 'rect', round: 'flowChartTerminator', diamond: 'flowChartDecision', hexagon: 'flowChartPreparation', circle: 'roundRect' };
  // 接続点の番号(どの図形も 上・左・下・右 の4か所)。円は、接続点が同じになるよう角丸四角で作る
  const SITE = { T: 0, L: 1, B: 2, R: 3 };

  const para = (runs, algn) => `<a:p><a:pPr algn="${algn}"/>${runs.map(([t, pt, color, b]) => {
    const pr = `<a:rPr lang="ja-JP" altLang="en-US" sz="${Math.round(pt * 100)}"${b ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${FONT}</a:rPr>`;
    return [t].flat().map(l => `<a:r>${pr}<a:t>${x(l)}</a:t></a:r>`).join(`<a:br>${pr}</a:br>`);
  }).join('')}</a:p>`;
  const sp = (id, name, geo, b, o) => {
    const ins = (o.ins || [0, 0, 0, 0]).map(E);
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${x(name)}"${o.descr ? ` descr="${x(o.descr)}"` : ''}/><p:cNvSpPr${o.box ? ' txBox="1"' : ''}/><p:nvPr>${o.ph ? `<p:ph type="${o.ph}"/>` : ''}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${E(b.x)}" y="${E(b.y)}"/><a:ext cx="${E(b.w)}" cy="${E(b.h)}"/></a:xfrm><a:prstGeom prst="${geo}">${geo === 'roundRect' ? '<a:avLst><a:gd name="adj" fmla="val 50000"/></a:avLst>' : '<a:avLst/>'}</a:prstGeom>${o.fill ? `<a:solidFill><a:srgbClr val="${o.fill}"/></a:solidFill>` : '<a:noFill/>'}${o.line ? `<a:ln w="${o.lw || 12700}"><a:solidFill><a:srgbClr val="${o.line}"/></a:solidFill>${o.dash ? '<a:prstDash val="dash"/>' : ''}</a:ln>` : '<a:ln><a:noFill/></a:ln>'}</p:spPr><p:txBody><a:bodyPr wrap="${o.nowrap ? 'none' : 'square'}" lIns="${ins[0]}" tIns="${ins[1]}" rIns="${ins[2]}" bIns="${ins[3]}" anchor="${o.anchor || 'ctr'}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${(o.paras || []).join('') || '<a:p><a:endParaRPr lang="ja-JP" sz="1000"/></a:p>'}</p:txBody></p:sp>`;
  };

  // 折れ線の経路 → コネクタの種類・回転・反転・調整値
  SL.connector = pts => {
    const [s, t] = [pts[0], pts.at(-1)], dx = t[0] - s[0], dy = t[1] - s[1];
    const min = 1 / 72; // 高さや幅が0だと調整値を表せないため、1ptを下限にする
    if (pts.length === 2) return { prst: 'straightConnector1', x: Math.min(s[0], t[0]), y: Math.min(s[1], t[1]), w: Math.abs(dx), h: Math.abs(dy), rot: 0, flipH: dx < 0, flipV: dy < 0, adj: [] };
    const horiz = Math.abs(pts[1][1] - s[1]) < 1e-6; // 最初の線分が横向きか
    // main: 最初の線分の向きの成分、cross: それと直角の成分
    const M = horiz ? 0 : 1, X = 1 - M, d = [dx, dy];
    const main = Math.abs(d[M]) < min ? (d[M] < 0 ? -min : min) : d[M], cross = Math.abs(d[X]) < min ? (d[X] < 0 ? -min : min) : d[X];
    const adj = [];
    for (let i = 1; i < pts.length - 2; i++) adj.push(i % 2 ? (pts[i][M] - s[M]) / main : (pts[i][X] - s[X]) / cross);
    const w = Math.abs(main), h = Math.abs(cross), cx = (s[0] + t[0]) / 2, cy = (s[1] + t[1]) / 2;
    return {
      prst: 'bentConnector' + (pts.length - 1), x: cx - w / 2, y: cy - h / 2, w, h, adj,
      // 縦に出る線は90度回転で表す(回転後、図形の+yは画面の-xになる)
      rot: horiz ? 0 : 5400000, flipH: main < 0, flipV: horiz ? cross < 0 : cross > 0,
    };
  };

  const cxn = (id, name, e, ids, color) => {
    const c = SL.connector(e.pts);
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${x(name)}"/><p:cNvCxnSpPr><a:stCxn id="${ids.get(e.a)}" idx="${SITE[e.exit]}"/><a:endCxn id="${ids.get(e.b)}" idx="${SITE[e.enter]}"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${c.rot ? ` rot="${c.rot}"` : ''}${c.flipH ? ' flipH="1"' : ''}${c.flipV ? ' flipV="1"' : ''}><a:off x="${E(c.x)}" y="${E(c.y)}"/><a:ext cx="${E(c.w)}" cy="${E(c.h)}"/></a:xfrm><a:prstGeom prst="${c.prst}"><a:avLst>${c.adj.map((v, i) => `<a:gd name="adj${i + 1}" fmla="val ${Math.round(v * 100000)}"/>`).join('')}</a:avLst></a:prstGeom><a:ln w="15875"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:round/><a:tailEnd type="triangle" w="med" len="med"/></a:ln></p:spPr></p:cxnSp>`;
  };

  const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

  function slide(lay, pg) {
    const C = SL.colors, ids = new Map(), out = [];
    let id = 2;
    out.push(sp(id++, 'タイトル', 'rect', { x: 0.35, y: 0.25, w: 10.8, h: 0.5 }, { ph: 'title', paras: [para([[lay.title, 20, C.ink, 1]], 'l')] }));
    if (pg.of > 1) out.push(sp(id++, 'ページ', 'rect', { x: 11.4, y: 0.32, w: 1.58, h: 0.36 }, { box: 1, paras: [para([[`${pg.no} / ${pg.of}枚目`, 12, C.sub]], 'r')] }));
    for (const l of pg.lanes) {
      out.push(sp(id++, `レーン ${l.name}`, 'rect', { x: l.x + l.w, y: l.y, w: lay.width - l.x * 2 - l.w, h: l.h }, { fill: C[l.kind].body, line: C.frame, lw: 9525 }));
      out.push(sp(id++, `見出し ${l.name}`, 'rect', l, { fill: C[l.kind].head, line: 'FFFFFF', lw: 9525, ins: [0.06, 0, 0.06, 0], paras: [para([[l.text.lines, l.text.pt, 'FFFFFF', 1]], 'ctr'), para([[l.kind, 8, 'FFFFFF']], 'ctr')] }));
    }
    // 接続先の図形番号を先に決め、線を図形の背面に置く
    pg.nodes.forEach(n => ids.set(n, id++));
    for (const e of pg.edges) out.push(cxn(id++, `線 ${e.a.key}→${e.b.key}`, e, ids, C.line));
    for (const n of pg.nodes) {
      if (n.shape === 'circle') {
        out.push(sp(ids.get(n), `結合子 ${n.mark}`, GEO.circle, n, { fill: 'FFFFFF', line: C.line, paras: [para([[n.mark, 13, C.ink, 1]], 'ctr')] }));
        out.push(sp(id++, `結合子の説明 ${n.mark}`, 'rect', { x: n.x - 0.23, y: n.y + n.h + 0.01, w: 0.8, h: 0.17 }, { box: 1, nowrap: 1, paras: [para([[n.caption, 8, C.sub]], 'ctr')] }));
        continue;
      }
      const s = n.step, inner = n.shape === 'diamond' || n.shape === 'hexagon';
      const o = { fill: C[s.type], line: s.confirm ? C.note : C.line, lw: s.confirm ? 19050 : 12700, dash: s.confirm, descr: `${s.type} ${s.id} ${s.name}` };
      if (inner) {
        // ひし形の文字枠は狭いので、折り返しをせずあらかじめ分けた行のまま中央に重ねる
        o.nowrap = 1;
        o.paras = [para([[n.text.lines, n.text.pt, C.ink]], 'ctr')];
      } else {
        o.ins = n.shape === 'round' ? [0.0, 0, 0.0, 0] : [0.05, 0, 0.05, 0];
        o.paras = [para([[s.id, 8, C.sub]], 'ctr'), para([[n.text.lines, n.text.pt, C.ink]], 'ctr')];
      }
      out.push(sp(ids.get(n), `${s.id} ${s.name}`, GEO[n.shape], n, o));
      if (inner) out.push(sp(id++, `番号 ${s.id}`, 'rect', { x: n.x - (n.shape === 'hexagon' ? 0.16 : 0.02), y: n.y - 0.02, w: 0.4, h: 0.16 }, { box: 1, nowrap: 1, paras: [para([[s.id, 8, C.sub]], 'l')] }));
    }
    for (const e of pg.edges) if (e.text) out.push(sp(id++, `条件 ${e.label}`, 'rect', e.text, { box: 1, nowrap: 1, anchor: 't', paras: e.text.lines.map(l => para([[l, 9, C.note, 1]], 'l')) }));
    for (const [kind, type, name, dash, lx, ly] of SL.legendAt(lay)) {
      out.push(sp(id++, `凡例 ${name}`, GEO[kind], { x: lx, y: ly, w: 0.3, h: 0.17 }, { fill: C[type], line: dash ? C.note : C.line, dash }));
      out.push(sp(id++, `凡例の文字 ${name}`, 'rect', { x: lx + 0.35, y: ly - 0.02, w: 0.5, h: 0.21 }, { box: 1, nowrap: 1, paras: [para([[name, 9, C.sub]], 'l')] }));
    }
    return `${XML}<p:sld ${NS}><p:cSld><p:spTree>${TREE}${out.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }

  const noteText = (model, pg) => {
    const t = [];
    if (pg.no === 1 && model.summary) t.push('【概要】' + model.summary, '');
    for (const s of pg.steps) {
      t.push(`■ ${s.id} ${s.name}(${s.actor})`);
      if (s.systems.length) t.push('使用システム: ' + s.systems.join('、'));
      s.details.forEach(d => t.push('・' + d));
      if (s.source) t.push('出典: ' + s.source);
      if (s.confirm) t.push('※要確認');
      t.push('');
    }
    if (pg.no === pg.of && model.notes.length) t.push('【要確認事項】', ...model.notes.map(n => '・' + n));
    return t;
  };
  const notes = lines => `${XML}<p:notes ${NS}><p:cSld><p:spTree>${TREE}<p:sp><p:nvSpPr><p:cNvPr id="2" name="スライド イメージ"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="ノート"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${lines.map(l => (l ? `<a:p><a:r><a:rPr lang="ja-JP" altLang="en-US"/><a:t>${x(l)}</a:t></a:r></a:p>` : '<a:p><a:endParaRPr lang="ja-JP"/></a:p>')).join('')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;

  const theme = () => {
    const c = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`, fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', ln = w => `<a:ln w="${w}">${fill}<a:prstDash val="solid"/></a:ln>`, ef = '<a:effectStyle><a:effectLst/></a:effectStyle>';
    const font = '<a:latin typeface="Meiryo UI"/><a:ea typeface="Meiryo UI"/><a:cs typeface=""/>';
    return `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="スイムレーン"><a:themeElements><a:clrScheme name="スイムレーン">${c('dk1', '1F2933')}${c('lt1', 'FFFFFF')}${c('dk2', '3D4B5C')}${c('lt2', 'F2F8FC')}${c('accent1', '0B5C8E')}${c('accent2', '4A4F8C')}${c('accent3', '8A5A00')}${c('accent4', 'FFE9A8')}${c('accent5', 'D9F0E3')}${c('accent6', 'B42318')}${c('hlink', '0B5C8E')}${c('folHlink', '4A4F8C')}</a:clrScheme><a:fontScheme name="スイムレーン"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="スイムレーン"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${ln(6350)}${ln(12700)}${ln(19050)}</a:lnStyleLst><a:effectStyleLst>${ef.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  };
  const BG = '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
  const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const ph = (id, name, type, b, t) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${type === 'body' ? ' idx="1"' : ''}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${E(b[0])}" y="${E(b[1])}"/><a:ext cx="${E(b[2])}" cy="${E(b[3])}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${t ? `<p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr lang="ja-JP"/><a:t>${t}</a:t></a:r></a:p></p:txBody>` : ''}</p:sp>`;
  const lvl = (sz, b) => `<a:lvl1pPr algn="l"><a:defRPr sz="${sz}"${b ? ' b="1"' : ''}><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr>`;
  const TITLE = ph(2, 'タイトル', 'title', [0.35, 0.25, 10.8, 0.5], 'タイトル');

  SL.pptx = async (model, lay) => {
    const zip = new JSZip(), z = { file: (f, d) => zip.file(f, d, { createFolders: false }) }, n = lay.pages.length, seq = Array.from({ length: n }, (_, i) => i + 1);
    const ct = 'application/vnd.openxmlformats-officedocument.presentationml.';
    z.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[
      ['ppt/presentation', ct + 'presentation.main+xml'], ['ppt/slideMasters/slideMaster1', ct + 'slideMaster+xml'], ['ppt/slideLayouts/slideLayout1', ct + 'slideLayout+xml'], ['ppt/notesMasters/notesMaster1', ct + 'notesMaster+xml'],
      ['ppt/theme/theme1', 'application/vnd.openxmlformats-officedocument.theme+xml'], ['ppt/theme/theme2', 'application/vnd.openxmlformats-officedocument.theme+xml'],
      ...seq.flatMap(i => [[`ppt/slides/slide${i}`, ct + 'slide+xml'], [`ppt/notesSlides/notesSlide${i}`, ct + 'notesSlide+xml']]),
      ['docProps/core', 'application/vnd.openxmlformats-package.core-properties+xml'], ['docProps/app', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'],
    ].map(([p, t]) => `<Override PartName="/${p}.xml" ContentType="${t}"/>`).join('')}</Types>`);
    z.file('_rels/.rels', rels([['officeDocument', 'ppt/presentation.xml'], ['http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['extended-properties', 'docProps/app.xml']]));
    const now = new Date().toISOString().replace(/\.\d+/, '');
    z.file('docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(lay.title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
    z.file('docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><Slides>${n}</Slides></Properties>`);
    z.file('ppt/presentation.xml', `${XML}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst><p:sldIdLst>${seq.map(i => `<p:sldId id="${255 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
    z.file('ppt/_rels/presentation.xml.rels', rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ['notesMaster', 'notesMasters/notesMaster1.xml'], ['theme', 'theme/theme1.xml'], ...seq.map(i => ['slide', `slides/slide${i}.xml`])]));
    z.file('ppt/theme/theme1.xml', theme()); z.file('ppt/theme/theme2.xml', theme());
    z.file('ppt/slideMasters/slideMaster1.xml', `${XML}<p:sldMaster ${NS}><p:cSld>${BG}<p:spTree>${TREE}${TITLE}</p:spTree></p:cSld>${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvl(2000, 1)}</p:titleStyle><p:bodyStyle>${lvl(1400)}</p:bodyStyle><p:otherStyle>${lvl(1000)}</p:otherStyle></p:txStyles></p:sldMaster>`);
    z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]));
    z.file('ppt/slideLayouts/slideLayout1.xml', `${XML}<p:sldLayout ${NS} type="titleOnly" preserve="1"><p:cSld name="スイムレーン図"><p:spTree>${TREE}${TITLE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
    z.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['slideMaster', '../slideMasters/slideMaster1.xml']]));
    z.file('ppt/notesMasters/notesMaster1.xml', `${XML}<p:notesMaster ${NS}><p:cSld>${BG}<p:spTree>${TREE}${ph(2, 'スライド イメージ', 'sldImg', [0.75, 1, 6, 3.375])}${ph(3, 'ノート', 'body', [0.75, 4.75, 6, 4.5], 'ノート')}</p:spTree></p:cSld>${MAP}<p:notesStyle>${lvl(1100)}</p:notesStyle></p:notesMaster>`);
    z.file('ppt/notesMasters/_rels/notesMaster1.xml.rels', rels([['theme', '../theme/theme2.xml']]));
    lay.pages.forEach((pg, i) => {
      const k = i + 1;
      z.file(`ppt/slides/slide${k}.xml`, slide(lay, pg));
      z.file(`ppt/slides/_rels/slide${k}.xml.rels`, rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['notesSlide', `../notesSlides/notesSlide${k}.xml`]]));
      z.file(`ppt/notesSlides/notesSlide${k}.xml`, notes(noteText(model, pg)));
      z.file(`ppt/notesSlides/_rels/notesSlide${k}.xml.rels`, rels([['notesMaster', '../notesMasters/notesMaster1.xml'], ['slide', `../slides/slide${k}.xml`]]));
    });
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  };
}
