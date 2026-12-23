// 業務手順テキストの読み書きと検査
var SL = globalThis.SL || (globalThis.SL = {});
{
  const nfkc = s => s.normalize('NFKC');
  const KINDS = ['社外', '担当者', 'システム'];
  const TYPES = ['開始', '処理', '判断', '終了'];

  // 手順番号: 全角・小文字・桁数の違いをそろえる(s1 → S01)
  const stepId = raw => {
    const m = nfkc(raw).trim().toUpperCase().match(/^([A-Z]*)\s*0*(\d+)((?:-\d+)*)$/);
    return m ? (m[1] || 'S') + m[2].padStart(2, '0') + m[3] : null;
  };

  // バイト列 → 文字列(UTF-8 / UTF-16 / Shift_JIS)
  SL.decode = buf => {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch { return new TextDecoder('shift_jis').decode(b); }
  };

  // 決まった形式のテキストかどうか
  SL.isFormatted = text => /^\s*[#\uff03]{3}\s*\S/m.test(text) && /^\s*[-・\uff0d]?\s*担当\s*[:\uff1a]/m.test(text);

  SL.parse = text => {
    const model = { name: '', summary: '', actors: [], steps: [], notes: [] };
    const issues = [];
    const add = (level, line, msg) => issues.push({ level, line, msg });
    let section = '', step = null;

    text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).forEach((raw, i) => {
      const line = i + 1, t = raw.trim();
      if (!t) return;
      const head = t.match(/^([#\uff03]{1,3})\s*(.*)$/);
      if (head) {
        const body = head[2].trim();
        if (head[1].length === 1) {
          model.name = body.replace(/^(業務名|タイトル)\s*[:\uff1a]\s*/, '');
          section = 'top';
        } else if (head[1].length === 2) {
          const s = nfkc(body);
          section = /登場|担当|レーン/.test(s) ? 'actors' : /確認|備考|メモ/.test(s) ? 'notes' : /手順|フロー|流れ/.test(s) ? 'steps' : 'other';
          step = null;
        } else {
          const m = body.match(/^([A-Za-z\uff21-\uff3a\uff41-\uff5a]*\s*[\d\uff10-\uff19]+(?:[-ー\uff0d][\d\uff10-\uff19]+)*)[\s:\uff1a.\uff0e、]*(.*)$/);
          const id = m && stepId(m[1].replace(/[ー\uff0d]/g, '-'));
          section = 'steps';
          if (!id) {
            add('error', line, `手順の見出しに番号がありません。「### S01 手順名」の形で書いてください。`);
            step = null;
            return;
          }
          step = { id, name: m[2].trim() || '(名称なし)', actor: '', type: '', systems: [], details: [], source: '', confirm: false, next: [], line };
          const dup = model.steps.find(s => s.id === id);
          if (dup) add('error', line, `手順番号「${id}」が${dup.line}行目と重複しています。別の番号にしてください。`);
          model.steps.push(step);
        }
        return;
      }
      const body = t.replace(/^[-・*•\uff0d]\s*/, '');
      if (section === 'actors') {
        const m = body.match(/^[\[\uff3b【](.+?)[\]\uff3d】]\s*(.+)$/);
        const kind = m ? KINDS.find(k => m[1].includes(k)) || (/社外|顧客|取引先/.test(m[1]) ? '社外' : /system/i.test(nfkc(m[1])) ? 'システム' : '担当者') : '担当者';
        const name = (m ? m[2] : body).trim();
        if (!model.actors.some(a => a.name === name)) model.actors.push({ kind, name, line });
        return;
      }
      if (section === 'notes') { model.notes.push(body); return; }
      const kv = body.match(/^([^:\uff1a]{1,30}?)\s*[:\uff1a]\s*(.*)$/);
      if (section !== 'steps' || !step) {
        if (kv && /概要|目的/.test(kv[1])) model.summary = kv[2].trim();
        else if (kv && /業務名|タイトル/.test(kv[1])) model.name = kv[2].trim();
        return;
      }
      if (!kv) { step.details.push(body); return; }
      const key = nfkc(kv[1]).trim(), val = kv[2].trim();
      const nx = key.match(/^次(?:の手順)?\s*(?:\((.*)\))?$/);
      if (nx) {
        for (const part of val.split(/[,、\uff0c]/).map(s => s.trim()).filter(Boolean)) {
          // 「はい → S04」の書き方も受け付ける
          const a = part.match(/^(.*?)\s*(?:→|->|⇒)\s*(.+)$/);
          const to = stepId(a ? a[2] : part);
          if (!to) add('error', line, `「${part}」は手順番号として読めません。「次: S02」の形で書いてください。`);
          else step.next.push({ label: (nx[1] || (a ? a[1] : '')).trim(), to, line });
        }
      } else if (/^(担当|担当者|実施者)$/.test(key)) step.actor = val;
      else if (key === '種別') {
        step.type = TYPES.find(x => val.includes(x)) || (/分岐|条件/.test(val) ? '判断' : '');
        if (!step.type) add('warn', line, `種別「${val}」は使えないため「処理」として扱います。使えるのは 開始・処理・判断・終了 です。`);
      } else if (/^(使用)?システム$/.test(key)) step.systems.push(...val.split(/[、,\uff0c]/).map(s => s.trim()).filter(Boolean));
      else if (key === '詳細') { if (val) step.details.push(val); }
      else if (key === '出典') step.source = val;
      else if (key === '要確認') step.confirm = !/^(いいえ|なし|no|false)?$/i.test(nfkc(val));
      else step.details.push(body);
    });

    check(model, add);
    issues.sort((a, b) => (a.level === b.level ? a.line - b.line : a.level === 'error' ? -1 : 1));
    return { model, issues };
  };

  function check(model, add) {
    const steps = model.steps, byId = new Map(steps.map(s => [s.id, s]));
    if (!steps.length) { add('error', 1, '手順が見つかりません。「### S01 手順名」の形で手順を書いてください。'); return; }
    if (!model.name) model.name = '業務フロー';
    steps.forEach((s, i) => {
      if (!s.actor) {
        s.actor = i ? steps[i - 1].actor : model.actors[0]?.name || '担当者';
        add('warn', s.line, `${s.id} に担当がないため「${s.actor}」として扱います。`);
      }
      if (!model.actors.some(a => a.name === s.actor)) {
        add('warn', s.line, `${s.id} の担当「${s.actor}」が登場者の一覧にないため、レーンを追加しました。`);
        model.actors.push({ kind: /システム|サーバ/.test(s.actor) ? 'システム' : '担当者', name: s.actor, line: s.line });
      }
      if (!s.type) s.type = s.next.length > 1 && s.next.some(n => n.label) ? '判断' : '処理';
      const seen = new Set();
      s.next = s.next.filter(n => {
        if (!byId.has(n.to)) { add('error', n.line, `${s.id} の行き先「${n.to}」という手順はありません。番号を直してください。`); return false; }
        if (n.to === s.id) { add('error', n.line, `${s.id} の行き先が自分自身になっています。`); return false; }
        if (seen.has(n.to)) { // 同じ行き先は1本の線にまとめる
          const first = s.next.find(x => x.to === n.to);
          first.label = [first.label, n.label].filter(Boolean).join('・');
          return false;
        }
        seen.add(n.to);
        return true;
      });
      if (s.type === '判断') {
        if (!s.next.length) add('error', s.line, `判断 ${s.id} に行き先がありません。「次(はい): S05」のように書いてください。`);
        else if (s.next.length < 2) add('warn', s.line, `判断 ${s.id} の行き先が1つだけです。`);
        else if (s.next.some(n => !n.label)) add('warn', s.line, `判断 ${s.id} に条件名のない行き先があります。`);
      } else if (s.type !== '終了' && !s.next.length) {
        if (steps[i + 1]) {
          s.next.push({ label: '', to: steps[i + 1].id, line: s.line });
          add('warn', s.line, `${s.id} に「次」がないため、${steps[i + 1].id} へ進むものとして扱います。`);
        } else add('warn', s.line, `${s.id} に「次」がありません。最後の手順なら種別を「終了」にしてください。`);
      }
    });
    const incoming = new Set(steps.flatMap(s => s.next.map(n => n.to)));
    let roots = steps.filter(s => s.type === '開始');
    if (!roots.length) roots = steps.filter(s => !incoming.has(s.id));
    if (!roots.length) roots = [steps[0]];
    const reach = new Set(), stack = [...roots];
    while (stack.length) {
      const s = stack.pop();
      if (reach.has(s.id)) continue;
      reach.add(s.id);
      s.next.forEach(n => stack.push(byId.get(n.to)));
    }
    steps.filter(s => !reach.has(s.id)).forEach(s => add('warn', s.line, `${s.id}「${s.name}」には、どの手順からもたどり着けません。`));
  }

  SL.serialize = m => {
    const one = s => String(s ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
    const out = [`# 業務名: ${one(m.name)}`];
    if (m.summary) out.push(`概要: ${one(m.summary)}`);
    out.push('', '## 登場者', ...m.actors.map(a => `- [${a.kind}] ${one(a.name)}`), '', '## 手順');
    for (const s of m.steps) {
      out.push('', `### ${s.id} ${one(s.name)}`, `- 担当: ${one(s.actor)}`, `- 種別: ${s.type}`);
      if (s.systems.length) out.push(`- 使用システム: ${s.systems.map(one).join('、')}`);
      s.details.forEach(d => out.push(`- 詳細: ${one(d)}`));
      if (s.confirm) out.push('- 要確認: はい');
      if (s.source) out.push(`- 出典: ${one(s.source)}`);
      s.next.forEach(n => out.push(n.label ? `- 次(${one(n.label)}): ${n.to}` : `- 次: ${n.to}`));
    }
    if (m.notes.length) out.push('', '## 要確認事項', ...m.notes.map(n => `- ${one(n)}`));
    return out.join('\n') + '\n';
  };

  // AIや簡易読み取りの結果を、形式どおりのモデルに整える
  SL.normalize = d => {
    const str = v => (v == null ? '' : String(v).trim());
    const arr = v => (Array.isArray(v) ? v : v ? [v] : []);
    const steps = arr(d.steps), ids = new Map();
    steps.forEach((s, i) => { const id = 'S' + String(i + 1).padStart(2, '0'); if (!ids.has(str(s.id))) ids.set(str(s.id), id); s._id = id; });
    return {
      name: str(d.name) || '業務フロー', summary: str(d.summary),
      actors: arr(d.actors).map(a => ({ kind: KINDS.includes(a.kind) ? a.kind : '担当者', name: str(a.name) })).filter(a => a.name),
      steps: steps.map(s => ({
        id: s._id, name: str(s.name) || '(名称なし)', actor: str(s.actor),
        type: TYPES.includes(s.type) ? s.type : '処理',
        systems: arr(s.systems).map(str).filter(Boolean), details: arr(s.details).map(str).filter(Boolean),
        source: str(s.source), confirm: s.confirm === true,
        next: arr(s.next).map(n => ({ label: str(n.label), to: ids.get(str(n.to)) || str(n.to) })).filter(n => n.to),
      })),
      // 番号を振り直したので、要確認事項の中の番号も合わせる
      notes: arr(d.notes).map(n => str(n).replace(/S\d+/g, x => ids.get(x) || x)).filter(Boolean),
    };
  };
}
