// AIを使わない簡易読み取り。表や番号付きの行を、上から順に一本道の手順にする。
var SL = globalThis.SL || (globalThis.SL = {});
{
  const HEAD = {
    actor: /^(担当(者|部署|部門|課)?|実施者|作業者|主体|部署|誰が)$/,
    name: /^(作業(内容|名|手順|項目)?|手順(名|内容)?|業務(内容|名)|処理(内容|名)?|工程(名)?|内容|操作(内容)?|フロー|実施内容|ステップ|やること)$/,
    system: /^((使用|利用|対象)?(システム|ツール|アプリ|画面)(名)?)$/,
    detail: /^(詳細(手順|内容)?|説明|備考|補足|注意(点|事項)?|留意点|ポイント|コメント)$/,
    no: /^(no\.?|番号|項番|#|手順(番号|no\.?)|順番?)$/i,
  };
  const NUM = /^\s*(?:(?:手順|step|ステップ)\s*[\d]+|[\d]+(?:[-.][\d]+)*\s*[.)、:]|\([\d]+\)|[\d]+(?:[-.][\d]+)*\s+(?=\S))[\s.):、]*/i;
  const key = t => t.normalize('NFKC').replace(/\s/g, '');
  // 丸数字は「1. 」の形にそろえてから正規化する
  const plain = t => t.replace(/[①-⑳]/g, c => c.charCodeAt(0) - 0x245f + '. ').normalize('NFKC');
  const short = t => { const s = t.split(/[\n。]/)[0].trim(); return [...s].length > 24 ? [...s].slice(0, 23).join('') + '…' : s; };
  const guess = t => (/(ですか|か[??]|かどうか|場合は.*場合は|OK.*NG)/i.test(t.normalize('NFKC')) ? '判断' : '処理');

  // 「営業担当: 〜」「営業担当が〜」のように、手順の頭に書かれた担当を取り出す
  const lead = t => {
    const m = t.match(/^([^:、。]{1,14}?)\s*:\s*(.+)$/) || t.match(/^([^、。]{0,12}?(?:担当者?|部署?|課|係|者|長|様|客|先|店|銀行|システム|センター))(?:が|は)、?(.+)$/);
    return m ? { actor: m[1], name: m[2] } : { name: t };
  };

  SL.textByRules = (text, name) => {
    const items = text.split(/\r\n|\r|\n/).map((t, r) => ({ kind: 'cell', text: t.trim(), r, c: 0, r2: r, c2: 0, ref: `${r + 1}行目` })).filter(i => i.text);
    return SL.readByRules({ name: name || '業務フロー', sheets: [{ name: '', items }] });
  };

  SL.readByRules = (book, names) => {
    const steps = [], sheets = book.sheets.filter(s => !names || names.includes(s.name));
    for (const s of sheets) {
      const cells = s.items.filter(i => i.kind === 'cell'), rows = new Map();
      cells.forEach(c => rows.set(c.r, [...(rows.get(c.r) || []), c]));
      let head = null;
      for (const [r, cs] of [...rows].slice(0, 40)) {
        const map = {};
        for (const c of cs) for (const k in HEAD) if (!map[k] && HEAD[k].test(key(c.text))) { map[k] = c; break; }
        if (map.name && Object.keys(map).length >= 2) { head = { r, map }; break; }
      }
      const src = (a, b) => (!s.name ? a : `シート「${s.name}」${a}${b && b !== a ? ':' + b : ''}`);
      if (head) {
        const at = (cs, h) => h && cs.find(c => c.c <= h.c2 && c.c2 >= h.c);
        let actor = '', cur = null;
        for (const [r, cs] of rows) {
          if (r <= head.r) continue;
          const name = at(cs, head.map.name), a = at(cs, head.map.actor), sys = at(cells.filter(c => c.r <= r && c.r2 >= r), head.map.system), d = at(cs, head.map.detail);
          if (a) actor = a.text.replace(/\n/g, '・');
          if (name) {
            const t = plain(name.text).replace(NUM, '');
            cur = { name: short(t), actor, systems: sys ? sys.text.split(/[\n、,]/) : [], details: [], source: src(name.ref.split(':')[0]), type: guess(t), r };
            if (t.trim() !== cur.name) cur.details.push(...t.split('\n'));
            steps.push(cur);
          } else if (cur && sys && sys.r === r) cur.systems.push(sys.text);
          if (cur && d) cur.details.push(...d.text.split('\n'));
        }
        // 図形やコメントの説明は、すぐ上の手順の詳細に加える
        for (const it of s.items) if (it.kind !== 'cell' && it.text) steps.filter(x => x.r <= it.r && x.source.includes(`「${s.name}」`)).at(-1)?.details.push(...it.text.split('\n'));
        continue;
      }
      let cur = null, actor = '';
      for (const it of s.items) {
        if (!it.text) continue;
        for (const line of it.text.split('\n')) {
          const t = plain(line).trim(), m = t.match(NUM);
          if (!t) continue;
          const who = t.match(/^【(.{1,12})】$/) || t.match(/^(?:担当者?|実施者)\s*:\s*(.{1,15})$/);
          if (who) { actor = who[1]; if (cur && !cur.actor) cur.actor = actor; continue; }
          if (m && m[0].length < t.length) { const l = lead(t.slice(m[0].length)); steps.push(cur = { name: short(l.name), actor: l.actor || actor, details: [], systems: [], source: src(it.ref), type: guess(t) }); }
          else if (cur) cur.details.push(t);
        }
      }
    }
    if (!steps.length) throw Object.assign(new Error('番号付きの手順が見つかりませんでした。「1. 営業担当: 注文を受ける」のように番号を付けるか、Claude上でこのページを開いてAIで読み取ってください。'), { user: true });
    steps.forEach((s, i) => {
      s.id = 'x' + i;
      s.actor = s.actor || '担当者';
      s.details = s.details.map(d => d.trim()).filter(Boolean);
      s.next = i + 1 < steps.length ? [{ to: 'x' + (i + 1) }] : [];
      if (s.type === '判断') { s.type = '処理'; s.confirm = true; }
      if (!i) s.type = '開始'; else if (i === steps.length - 1) s.type = '終了';
    });
    const actors = [...new Set(steps.map(s => s.actor))].map(name => ({ name, kind: /システム|サーバ|自動/.test(name) ? 'システム' : /顧客|お客|取引先|仕入先|銀行/.test(name) ? '社外' : '担当者' }));
    return SL.normalize({ name: book.name, summary: '', actors, steps, notes: ['AIを使わない簡易読み取りの結果です。上から順に並べただけなので、分岐や差し戻しは含まれていません。', ...steps.filter(s => s.confirm).map(s => `「${s.name}」は判断の可能性があります。`)] });
  };
}
