// 配置計算。単位はインチ。結果はSVGとPowerPointの両方で使う。
// 各列の間(ガター)と各レーンの境目(チャネル)には図形を置かないので、
// 線の縦横の移動をそこで行えば、図形の上を通らない。
var SL = globalThis.SL || (globalThis.SL = {});
{
  const W = 13.333, H = 7.5, MX = 0.35, TOP = 0.95, BOTTOM = 0.55, LABEL = 1.25;
  const MAXCOL = 8, MARK = 0.8;
  const EPS = 0.001;

  // 文字幅の見積もり(全角=1、半角=0.58)
  const cw = c => (/[\u0000-\u00ff\uff61-\uff9f]/.test(c) ? 0.58 : 1);
  const textW = s => [...s].reduce((a, c) => a + cw(c), 0);
  // 単語の途中や助詞の前でなるべく改行しない。行数が同じなら各行の長さをそろえる
  const seg = globalThis.Intl?.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
  const words = (text, em) => {
    const out = [];
    for (const t of seg ? [...seg.segment(text)].map(x => x.segment) : [...text]) {
      const join = out.length && textW(out.at(-1) + t) <= em + EPS && /^([\u3041-\u309f]{1,2}|[ー、。,.)」』\uff09\uff01\uff1f]+)$/.test(t);
      if (join) out[out.length - 1] += t;
      else if (textW(t) > em) out.push(...t);
      else out.push(t);
    }
    return out;
  };
  const flow = (text, em) => {
    const lines = [];
    let cur = '';
    for (const t of words(text, em)) {
      if (cur && textW(cur + t.trimEnd()) > em + EPS) { lines.push(cur.trim()); cur = ''; }
      cur += t;
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines;
  };
  SL.wrap = (text, em) => {
    let best = flow(text, em);
    for (let e = em - 0.5; e >= 3 && best.length > 1; e -= 0.5) {
      const l = flow(text, e);
      if (l.length > best.length) break;
      if (Math.max(...l.map(textW)) < Math.max(...best.map(textW))) best = l;
    }
    return best;
  };
  // 図形に収まる文字サイズを選ぶ
  const fit = (text, w, h, sizes) => {
    for (const pt of sizes) {
      const lines = SL.wrap(text, (w * 72) / pt), max = Math.floor((h * 72) / (pt * 1.22) + EPS);
      if (lines.length <= max) return { pt, lines };
      if (pt === sizes.at(-1)) return { pt, lines: [...lines.slice(0, Math.max(1, max) - 1), (lines[Math.max(1, max) - 1] || '').slice(0, -1) + '…'], cut: true };
    }
  };

  // 手順の列を決める
  function columns(steps) {
    const byId = new Map(steps.map(s => [s.id, s])), state = new Map(), back = new Set(), post = [];
    const incoming = new Set(steps.flatMap(s => s.next.map(n => n.to)));
    const roots = [...steps.filter(s => s.type === '開始'), ...steps.filter(s => !incoming.has(s.id)), ...steps];
    for (const r of roots) {
      if (state.has(r.id)) continue;
      const stack = [[r, 0]];
      state.set(r.id, 1);
      while (stack.length) {
        const top = stack.at(-1), [s] = top;
        // 後ろに書かれた行き先から先に調べ、差し戻しを正しく見分ける
        const nx = s.next[top[1]++];
        if (!nx) { state.set(s.id, 2); post.push(s); stack.pop(); continue; }
        if (state.get(nx.to) === 1) back.add(s.id + '>' + nx.to);
        else if (!state.has(nx.to)) { state.set(nx.to, 1); stack.push([byId.get(nx.to), 0]); }
      }
    }
    const order = post.reverse(), col = new Map(), used = new Set();
    order.forEach(s => col.set(s.id, 0));
    for (const s of order) for (const n of s.next) if (!back.has(s.id + '>' + n.to)) col.set(n.to, Math.max(col.get(n.to), col.get(s.id) + 1));
    // 同じマスに重なったら右へずらす。上流から順に処理し、下流にも反映する
    const idx = new Map(steps.map((s, i) => [s.id, i])), pos = new Map(order.map((s, i) => [s.id, i]));
    const todo = new Set(order), preds = new Map(steps.map(s => [s.id, []]));
    for (const s of steps) for (const n of s.next) if (!back.has(s.id + '>' + n.to)) preds.get(n.to).push(s.id);
    while (todo.size) {
      const ready = [...todo].filter(s => preds.get(s.id).every(p => !todo.has(byId.get(p))));
      ready.sort((a, b) => col.get(a.id) - col.get(b.id) || idx.get(a.id) - idx.get(b.id) || pos.get(a.id) - pos.get(b.id));
      const s = ready[0];
      let c = Math.max(0, ...preds.get(s.id).map(p => col.get(p) + 1));
      while (used.has(s.actor + '\n' + c)) c++;
      col.set(s.id, c);
      used.add(s.actor + '\n' + c);
      todo.delete(s);
    }
    // 空いた列を詰める
    const cols = [...new Set(col.values())].sort((a, b) => a - b);
    for (const [k, v] of col) col.set(k, cols.indexOf(v));
    return col;
  }

  SL.layout = model => {
    const col = columns(model.steps);
    const total = Math.max(...col.values()) + 1;
    const warnings = [], per = total <= MAXCOL ? MAXCOL : MAXCOL - 1, count = Math.ceil(total / per);
    const size = Math.ceil(total / count); // 各ページの列数をならす
    const pageOf = id => Math.floor(col.get(id) / size);
    const byId = new Map(model.steps.map(s => [s.id, s]));

    // ページをまたぐ行き先ごとに結合子の番号を付ける
    const marks = new Map();
    for (const s of model.steps) for (const n of s.next) if (pageOf(s.id) !== pageOf(n.to) && !marks.has(n.to)) marks.set(n.to, marks.size + 1);

    const pages = Array.from({ length: count }, (_, p) => page(p));
    return { width: W, height: H, title: model.name, pages, warnings };

    function page(p) {
      const steps = model.steps.filter(s => pageOf(s.id) === p);
      const ins = [], outs = [];
      for (const s of model.steps) for (const n of s.next) {
        if (pageOf(s.id) === pageOf(n.to)) continue;
        if (pageOf(n.to) === p) { const m = ins.find(x => x.to === n.to); m ? m.from.push(s.id) : ins.push({ to: n.to, from: [s.id] }); }
        if (pageOf(s.id) === p) { const m = outs.find(x => x.to === n.to); m ? m.from.push(s) : outs.push({ to: n.to, from: [s] }); }
      }
      let actors = model.actors;
      const usedActors = new Set(steps.map(s => s.actor));
      actors = actors.filter(a => (model.actors.length > 6 ? usedActors.has(a.name) : model.steps.some(s => s.actor === a.name)));
      if (actors.length > 8) warnings.push(`${p + 1}枚目のレーンが${actors.length}本あり、図が窮屈です。登場者をまとめると見やすくなります。`);
      const laneOf = name => actors.findIndex(a => a.name === name);

      // 結合子を置く列
      const L = actors.length;
      const place = (list, laneFor) => {
        const cells = [];
        for (const m of list) {
          const want = laneFor(m);
          let c = 0, lane = -1;
          for (; lane < 0; c++) {
            const free = Array.from({ length: L }, (_, i) => i).filter(i => !cells.some(x => x.lane === i && x.c === c));
            if (free.length) { lane = free.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0]; cells.push({ lane, c }); break; }
          }
          m.lane = lane; m.c = c;
        }
        return Math.max(0, ...cells.map(x => x.c + 1));
      };
      const inCols = place(ins, m => laneOf(byId.get(m.to).actor));
      const outCols = place(outs, m => laneOf(m.from[0].actor));
      const nodeCols = count === 1 ? total : Math.min(size, total - p * size);
      const nCols = inCols + nodeCols + outCols;

      const x0 = MX + LABEL, usable = W - MX - x0;
      const pitch = Math.min(2.1, (usable - (inCols + outCols) * MARK) / (count === 1 ? Math.max(nodeCols, 5) : size));
      const widths = Array.from({ length: nCols }, (_, i) => (i < inCols || i >= inCols + nodeCols ? MARK : pitch));
      const left = [x0];
      widths.forEach((w, i) => left.push(left[i] + w));
      const laneH = Math.min(1.45, (H - TOP - BOTTOM) / L);
      const laneTop = i => TOP + i * laneH, midY = i => laneTop(i) + laneH / 2, midX = c => left[c] + widths[c] / 2;

      const boxW = pitch - Math.min(0.6, pitch * 0.36), boxH = Math.min(0.78, laneH - Math.min(0.36, laneH * 0.36));
      const nodes = [], cell = new Map();
      const put = n => { n.x = midX(n.col) - n.w / 2; n.y = midY(n.lane) - n.h / 2; nodes.push(n); cell.set(n.lane + ',' + n.col, n); return n; };
      for (const s of steps) {
        const n = { key: s.id, id: s.id, step: s, lane: laneOf(s.actor), col: inCols + col.get(s.id) - p * size, w: boxW, h: boxH };
        if (s.type === '判断') {
          n.h = Math.min(laneH - 0.2, boxH + 0.07); n.w = boxW + 0.08;
          const t = fit(s.name, n.w * 0.6, n.h * 0.45, [10, 9]);
          if (!t.cut) Object.assign(n, { shape: 'diamond', text: t });
          else Object.assign(n, { shape: 'hexagon', text: fit(s.name, n.w * 0.74, n.h - 0.06, [10, 9, 8]) });
        } else {
          n.shape = s.type === '処理' ? 'rect' : 'round';
          n.text = fit(s.name, n.w - (n.shape === 'round' ? 0.2 : 0.12), n.h - 0.2, [10, 9, 8]);
        }
        if (n.text.cut) warnings.push(`${s.id} の手順名が長いため、図では途中までの表示です(全文はノートにあります)。20文字以内がおすすめです。`);
        put(n);
      }
      for (const m of ins) put({ key: 'in' + m.to, shape: 'circle', mark: String(marks.get(m.to)), caption: m.from.length > 1 ? m.from[0] + '他から' : m.from[0] + 'から', lane: m.lane, col: inCols - 1 - m.c, w: 0.34, h: 0.34 });
      for (const m of outs) put({ key: 'out' + m.to, shape: 'circle', mark: String(marks.get(m.to)), caption: `${pageOf(m.to) + 1}枚目へ`, lane: m.lane, col: inCols + nodeCols + m.c, w: 0.34, h: 0.34 });
      const node = k => nodes.find(n => n.key === k);

      const edges = [];
      for (const m of ins) edges.push({ a: node('in' + m.to), b: node(m.to), label: '' });
      for (const s of steps) for (const n of s.next) edges.push({ a: node(s.id), b: node(pageOf(n.to) === p ? n.to : 'out' + n.to), label: n.label });
      route(edges, cell, { left, widths, laneTop, laneH, L, nCols, midX, midY });

      return {
        no: p + 1, of: count, x0, right: left[nCols],
        lanes: actors.map((a, i) => ({ ...a, x: MX, y: laneTop(i), w: LABEL, h: laneH, text: fit(a.name, LABEL - 0.16, laneH - 0.3, [11, 10, 9, 8]) })),
        nodes, edges, steps,
      };
    }
  };

  function route(edges, cell, g) {
    const free = (lane, c1, c2) => { for (let c = c1; c <= c2; c++) if (cell.has(lane + ',' + c)) return false; return true; };
    const rows = []; // レーン中央を通る横線の使用状況
    const rowOk = (lane, x1, x2, e) => !rows.some(r => r.lane === lane && r.e.a !== e.a && r.e.b !== e.b && Math.min(r.x2, x2) - Math.max(r.x1, x1) > 0.01);
    const rowAdd = (lane, x1, x2, e) => rows.push({ lane, x1, x2, e });

    // 出口の割り当て: 判断は右・下・上を使い分ける
    const groups = new Map();
    edges.forEach(e => groups.set(e.a, [...(groups.get(e.a) || []), e]));
    const exits = new Map(); // node → 使っている上下の辺
    for (const [a, es] of groups) {
      const used = new Set();
      const fwd = es.filter(e => e.b.col > a.col), multi = es.length > 1 && a.step?.type === '判断';
      const main = multi ? [...fwd].sort((p, q) => (p.b.lane !== a.lane) - (q.b.lane !== a.lane) || p.b.col - q.b.col)[0] : null;
      for (const e of es) {
        const isBack = e.b.col <= a.col;
        // 同じレーンで間に別の手順があるときは、上下から回り込む
        const jump = !isBack && e.b.lane === a.lane && !free(a.lane, a.col + 1, e.b.col - 1);
        if (!isBack && !jump && (!multi || e === main)) { e.exit = 'R'; continue; }
        const pref = a.shape === 'circle' ? 'T' : e.b.lane > a.lane ? 'B' : e.b.lane < a.lane ? 'T' : isBack ? 'B' : 'T', alt = pref === 'B' ? 'T' : 'B';
        e.exit = !used.has(pref) ? pref : !used.has(alt) ? alt : isBack || jump ? pref : 'R';
        used.add(e.exit);
      }
      exits.set(a, used);
    }

    const R = 0.35;
    const order = [...edges].sort((p, q) => (p.a.lane === p.b.lane ? 0 : 1) - (q.a.lane === q.b.lane ? 0 : 1) || Math.abs(p.b.col - p.a.col) - Math.abs(q.b.col - q.a.col));
    for (const e of order) {
      const { a, b } = e, i = a.col, j = b.col, la = a.lane, lb = b.lane, fwd = j > i;
      e.enter = 'L';
      if (e.exit === 'R') {
        if (fwd && la === lb && free(la, i + 1, j - 1) && rowOk(la, i + R, j - R, e)) { e.kind = 'I'; rowAdd(la, i + R, j - R, e); continue; }
        if (fwd && la !== lb) {
          // 行き先に近いところで曲がるのを優先する
          let done = false;
          for (let c = j - 1; c >= i && !done; c--) {
            if (free(la, i + 1, c) && free(lb, c + 1, j - 1) && rowOk(la, i + R, c + 0.5, e) && rowOk(lb, c + 0.5, j - R, e)) {
              e.kind = 'HVH'; e.g1 = c; rowAdd(la, i + R, c + 0.5, e); rowAdd(lb, c + 0.5, j - R, e); done = true;
            }
          }
          if (done) continue;
        }
        e.kind = 'HVHVH'; e.g1 = i; e.g2 = j - 1;
        e.ch = lb > la ? la + 1 : lb < la ? la : la + 1;
        continue;
      }
      const down = e.exit === 'B', step = down ? 1 : -1;
      // 真下(真上)へ出て、行き先のレーンで右に曲がる
      if (fwd && lb !== la && (lb > la) === down) {
        let clear = true;
        for (let l = la + step; l !== lb + step; l += step) if (cell.has(l + ',' + i)) clear = false;
        if (clear && free(lb, i, j - 1) && rowOk(lb, i, j - R, e)) { e.kind = 'VH'; rowAdd(lb, i, j - R, e); continue; }
      }
      e.ch = down ? la + 1 : la;
      // 境目が行き先のレーンに接していれば、行き先の上下の辺に入る
      const side = e.ch === lb ? 'T' : e.ch === lb + 1 ? 'B' : null;
      if (side && !exits.get(b)?.has(side) && i !== j) { e.kind = 'VHV'; e.enter = side; continue; }
      e.kind = 'VHVH'; e.g2 = j - 1;
    }

    // ガターとチャネルの中で、線が重ならないように位置をずらす
    const ports = e => {
      const { a, b } = e;
      return {
        s: e.exit === 'R' ? [a.x + a.w, a.y + a.h / 2] : [a.x + a.w / 2, e.exit === 'B' ? a.y + a.h : a.y],
        t: e.enter === 'L' ? [b.x, b.y + b.h / 2] : [b.x + b.w / 2, e.enter === 'B' ? b.y + b.h : b.y],
      };
    };
    const chY = c => g.laneTop(c);
    const gut = new Map(), chan = new Map();
    const push = (m, k, s) => m.set(k, [...(m.get(k) || []), s]);
    for (const e of edges) {
      const { s, t } = ports(e);
      // lo / hi: 線分の両端。before / after: 手前側・奥側で横から接続する位置
      if (e.kind === 'HVH') push(gut, e.g1, { e, set: 'x1', lo: s[1], hi: t[1], before: [s[1]], after: [t[1]] });
      if (e.kind === 'HVHVH') {
        push(gut, e.g1, { e, set: 'x1', lo: s[1], hi: chY(e.ch), before: [s[1]], [e.g2 > e.g1 ? 'after' : 'before2']: [chY(e.ch) + EPS] });
        push(gut, e.g2, { e, set: 'x2', lo: chY(e.ch), hi: t[1], after: [t[1]], [e.g2 > e.g1 ? 'before' : 'after2']: [chY(e.ch) + EPS] });
        push(chan, e.ch, { e, set: 'y', lo: g.left[e.g1 + 1], hi: g.left[e.g2 + 1], [s[1] < chY(e.ch) ? 'before' : 'after']: [g.left[e.g1 + 1]], [t[1] < chY(e.ch) ? 'before2' : 'after2']: [g.left[e.g2 + 1]] });
      }
      if (e.kind === 'VHV') push(chan, e.ch, { e, set: 'y', lo: s[0], hi: t[0], [s[1] < chY(e.ch) ? 'before' : 'after']: [s[0]], [t[1] < chY(e.ch) ? 'before2' : 'after2']: [t[0]] });
      if (e.kind === 'VHVH') {
        push(chan, e.ch, { e, set: 'y', lo: s[0], hi: g.left[e.g2 + 1], [s[1] < chY(e.ch) ? 'before' : 'after']: [s[0]], [t[1] < chY(e.ch) ? 'before2' : 'after2']: [g.left[e.g2 + 1]] });
        push(gut, e.g2, { e, set: 'x2', lo: chY(e.ch), hi: t[1], after: [t[1]], [s[0] < g.left[e.g2 + 1] ? 'before' : 'after2']: [chY(e.ch) + EPS] });
      }
    }
    for (const [c, segs] of gut) {
      const half = n => { const w = c >= 0 && c < g.nCols ? g.widths[c] : 0; const bw = Math.max(0, ...[...cell.values()].filter(x => x.col === c).map(x => x.w)); return n ? 0 : (w - bw) / 2; };
      const l = half(0), next = g.widths[c + 1] ?? 0, nb = Math.max(0, ...[...cell.values()].filter(x => x.col === c + 1).map(x => x.w)), r = (next - nb) / 2;
      const x = c < 0 ? g.left[0] : g.left[c + 1];
      assign(segs, c < 0 ? x : x - l, x + r, 0.11, 0.09);
    }
    for (const [c, segs] of chan) {
      const y = chY(c), gap = (g.laneH - Math.max(0, ...[...cell.values()].map(n => n.h))) / 2;
      assign(segs, c === 0 ? y : y - gap, c === g.L ? y : y + gap, 0.05, 0.085);
    }

    for (const e of edges) {
      const { s, t } = ports(e), { x1, x2, y } = e;
      e.pts = {
        I: () => [s, t],
        HVH: () => [s, [x1, s[1]], [x1, t[1]], t],
        HVHVH: () => [s, [x1, s[1]], [x1, y], [x2, y], [x2, t[1]], t],
        VH: () => [s, [s[0], t[1]], t],
        VHV: () => [s, [s[0], y], [t[0], y], t],
        VHVH: () => [s, [s[0], y], [x2, y], [x2, t[1]], t],
      }[e.kind]();
      if (e.label) label(e, s, t);
    }
    function label(e, s, t) {
      const right = e.exit === 'R', chan = e.y != null;
      const room = right ? (e.kind === 'I' ? t[0] : Math.max(e.x1, s[0] + 0.5)) - s[0] + 0.03 : 0.95;
      const lines = SL.wrap(e.label, Math.max(3, (room * 72) / 9)).slice(0, 3), h = lines.length * 0.15, w = (Math.max(...lines.map(textW)) * 9) / 72;
      if (right) {
        // 線が上へ曲がるとき、または線の上がふさがっているときは、線の下に置く
        const up = (e.pts[2] && e.pts[2][1] < s[1]) || e.a.labelled;
        e.a.labelled = true;
        e.text = { x: s[0] + 0.02, y: up ? s[1] + 0.03 : s[1] - h - 0.03 };
      } else if (chan) {
        // レーンの境目を通る線は、線の外側に置く
        e.text = { x: e.pts[2][0] < s[0] ? s[0] - 0.05 - w : s[0] + 0.05, y: e.exit === 'B' ? e.y + 0.01 : e.y - h - 0.01 };
      } else e.text = { x: s[0] + 0.05, y: e.exit === 'B' ? s[1] - 0.02 : s[1] - h + 0.02 };
      Object.assign(e.text, { w: w + 0.05, h, lines });
    }
  }

  // 帯[lo, hi]の中で、線の並び順を決めて位置を割り当てる
  function assign(segs, lo, hi, margin, gap) {
    // 行き先が同じ線は1本に合流させる
    const groups = [];
    for (const s of segs) {
      const G = groups.find(x => x[0].e.b === s.e.b && x[0].e.enter === s.e.enter && (s.set !== 'y' || x[0].e.kind[0] === s.e.kind[0])) || null;
      G ? G.push(s) : groups.push([s]);
    }
    const info = groups.map(gr => ({
      gr, lo: Math.min(...gr.flatMap(s => [s.lo, s.hi])), hi: Math.max(...gr.flatMap(s => [s.lo, s.hi])),
      before: gr.flatMap(s => [...(s.before || []), ...(s.before2 || [])]), after: gr.flatMap(s => [...(s.after || []), ...(s.after2 || [])]),
    }));
    // p が手前、q が奥にあるときの交差と重なりの数
    const cost = (p, q) => {
      let n = 0;
      for (const v of p.after) { if (v > q.lo + EPS * 3 && v < q.hi - EPS * 3) n++; if (q.before.some(u => Math.abs(u - v) < EPS / 2)) n += 10; }
      for (const v of q.before) if (v > p.lo + EPS * 3 && v < p.hi - EPS * 3) n++;
      return n;
    };
    const score = o => { let n = 0; for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) n += cost(o[i], o[j]); return n; };
    let best = info, bs = score(info);
    if (info.length <= 6) {
      const perm = (rest, acc) => {
        if (!rest.length) { const v = score(acc); if (v < bs) { bs = v; best = acc; } return; }
        rest.forEach((x, i) => perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x]));
      };
      perm(info, []);
    } else {
      for (let moved = true; moved;) {
        moved = false;
        for (let i = 0; i + 1 < best.length; i++) {
          const o = [...best]; [o[i], o[i + 1]] = [o[i + 1], o[i]];
          const v = score(o);
          if (v < bs) { bs = v; best = o; moved = true; }
        }
      }
    }
    const a = lo + margin, b = hi - margin, n = best.length, sp = n > 1 ? Math.min(gap, (b - a) / (n - 1)) : 0;
    // 中央に置く。横線はレーンの境界線と重ならないよう少しずらす
    let start = (a + b) / 2 - (sp * (n - 1)) / 2;
    if (segs[0].set === 'y' && n % 2 && b - a > 0.1) start -= 0.04;
    best.forEach((x, i) => x.gr.forEach(s => { s.e[s.set] = start + sp * i; }));
  }
}
