// 配置結果 → 画面用のSVG
var SL = globalThis.SL || (globalThis.SL = {});
{
  SL.colors = {
    ink: '1F2933', line: '3D4B5C', sub: '5B6875', frame: 'AEB8C2', note: 'B42318',
    社外: { head: '8A5A00', body: 'FFF8E8' }, 担当者: { head: '0B5C8E', body: 'F2F8FC' }, システム: { head: '4A4F8C', body: 'F3F3FA' },
    開始: 'D9F0E3', 処理: 'FFFFFF', 判断: 'FFE9A8', 終了: 'DDE3E9',
  };
  SL.legend = [['round', '開始', '開始'], ['rect', '処理', '処理'], ['diamond', '判断', '判断'], ['round', '終了', '終了'], ['rect', '処理', '要確認', true]];
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  SL.esc = esc;

  SL.svg = (lay, pg) => {
    const k = 100, f = n => (n * k).toFixed(1), C = SL.colors;
    const pt = n => ((n / 72) * k).toFixed(2);
    const text = (lines, cx, cy, size, fill, o = '') => {
      const lh = (size * 1.22) / 72;
      return `<text text-anchor="middle" font-size="${pt(size)}" fill="#${fill}" ${o}>` + lines.map((l, i) => `<tspan x="${f(cx)}" y="${f(cy + (i - (lines.length - 1) / 2) * lh + (size * 0.36) / 72)}">${esc(l)}</tspan>`).join('') + '</text>';
    };
    const shape = (kind, x, y, w, h, fill, dash) => {
      const st = `fill="#${fill}" stroke="#${dash ? C.note : C.line}" stroke-width="${dash ? 1.8 : 1.2}"${dash ? ' stroke-dasharray="6 4"' : ''}`;
      const pg = p => `<polygon points="${p.map(q => q.map(f).join(',')).join(' ')}" ${st}/>`;
      if (kind === 'diamond') return pg([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]);
      if (kind === 'hexagon') return pg([[x + w / 5, y], [x + w * 0.8, y], [x + w, y + h / 2], [x + w * 0.8, y + h], [x + w / 5, y + h], [x, y + h / 2]]);
      if (kind === 'circle') return `<circle cx="${f(x + w / 2)}" cy="${f(y + h / 2)}" r="${f(w / 2)}" ${st}/>`;
      return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${kind === 'round' ? f(h / 2) : 2}" ${st}/>`;
    };
    let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(lay.width)} ${f(lay.height)}" font-family="'Meiryo UI','Hiragino Sans','BIZ UDPGothic','Noto Sans JP',sans-serif" role="img" aria-label="${esc(lay.title)} ${pg.no}枚目"><defs><marker id="ar${pg.no}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1L10 5L0 9z" fill="#${C.line}"/></marker></defs><rect width="100%" height="100%" fill="#fff"/>`;
    o += `<text x="35" y="58" font-size="${pt(20)}" font-weight="700" fill="#${C.ink}">${esc(lay.title)}</text>`;
    if (pg.of > 1) o += `<text x="${f(lay.width - 0.35)}" y="58" text-anchor="end" font-size="${pt(12)}" fill="#${C.sub}">${pg.no} / ${pg.of}枚目</text>`;
    for (const l of pg.lanes) {
      o += `<rect x="${f(l.x)}" y="${f(l.y)}" width="${f(lay.width - l.x * 2)}" height="${f(l.h)}" fill="#${C[l.kind].body}" stroke="#${C.frame}"/>`;
      o += `<rect x="${f(l.x)}" y="${f(l.y)}" width="${f(l.w)}" height="${f(l.h)}" fill="#${C[l.kind].head}" stroke="#fff"/>`;
      o += text(l.text.lines, l.x + l.w / 2, l.y + l.h / 2 - 0.08, l.text.pt, 'FFFFFF', 'font-weight="700"');
      o += text([l.kind], l.x + l.w / 2, l.y + l.h - 0.12, 8, 'FFFFFF');
    }
    for (const e of pg.edges) o += `<polyline points="${e.pts.map(p => p.map(f).join(',')).join(' ')}" fill="none" stroke="#${C.line}" stroke-width="1.5" stroke-linejoin="round" marker-end="url(#ar${pg.no})"/>`;
    for (const n of pg.nodes) {
      const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
      if (n.shape === 'circle') {
        o += shape('circle', n.x, n.y, n.w, n.h, 'FFFFFF') + text([n.mark], cx, cy, 13, C.ink, 'font-weight="700"') + text([n.caption], cx, n.y + n.h + 0.1, 8, C.sub);
        continue;
      }
      o += `<g data-line="${n.step.line || ''}"><title>${esc(n.id + ' ' + n.step.name + (n.step.details.length ? '\n' + n.step.details.join('\n') : ''))}</title>` + shape(n.shape, n.x, n.y, n.w, n.h, C[n.step.type], n.step.confirm);
      if (n.shape === 'diamond' || n.shape === 'hexagon') o += text(n.text.lines, cx, cy, n.text.pt, C.ink) + `<text x="${f(n.x - (n.shape === 'hexagon' ? 0.14 : 0))}" y="${f(n.y + 0.11)}" font-size="${pt(8)}" fill="#${C.sub}">${esc(n.id)}</text>`;
      else o += text([n.id], cx, n.y + 0.1, 8, C.sub) + text(n.text.lines, cx, cy + 0.07, n.text.pt, C.ink);
      o += '</g>';
    }
    for (const e of pg.edges) if (e.text) o += e.text.lines.map((l, i) => `<text x="${f(e.text.x)}" y="${f(e.text.y + 0.115 + i * 0.15)}" font-size="${pt(9)}" font-weight="700" fill="#${C.note}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(l)}</text>`).join('');
    SL.legendAt(lay).forEach(([kind, type, name, dash, x, y]) => { o += shape(kind, x, y, 0.3, 0.17, C[type], dash) + `<text x="${f(x + 0.36)}" y="${f(y + 0.125)}" font-size="${pt(9)}" fill="#${C.sub}">${name}</text>`; });
    return o + '</svg>';
  };
  SL.legendAt = lay => SL.legend.map((l, i) => [l[0], l[1], l[2], !!l[3], lay.width - 0.35 - (SL.legend.length - i) * 0.85, lay.height - 0.36]);
}
