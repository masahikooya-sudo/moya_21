// 画面の動き
{
  const $ = id => document.getElementById(id);
  const text = $('text'), history = [];
  let book = null, current = null, sample = null, saver = null, ready = Promise.resolve(), ctl = null, timer = 0, isSample = true;

  const SAMPLE = `# 業務名: 受注処理(見本)
概要: 顧客からの注文を受け付け、在庫を確認して出荷を指示する。

## 登場者
- [社外] 顧客
- [担当者] 営業担当
- [担当者] 倉庫担当
- [システム] 販売管理システム

## 手順

### S01 注文書を送付する
- 担当: 顧客
- 種別: 開始
- 次: S02

### S02 注文内容を入力する
- 担当: 営業担当
- 種別: 処理
- 使用システム: 販売管理システム
- 詳細: 「受注登録」画面を開く。
- 詳細: 顧客コード、商品、数量を入力し「登録」を押す。
- 次: S03

### S03 在庫を引き当てる
- 担当: 販売管理システム
- 種別: 処理
- 次: S04

### S04 在庫はあるか
- 担当: 営業担当
- 種別: 判断
- 次(あり): S06
- 次(なし): S05

### S05 納期を相談する
- 担当: 営業担当
- 種別: 処理
- 要確認: はい
- 次: S01

### S06 商品を出荷する
- 担当: 倉庫担当
- 種別: 処理
- 次: S07

### S07 商品を受け取る
- 担当: 顧客
- 種別: 終了

## 要確認事項
- S05: 顧客が納期に合意しない場合の流れが決まっていません。
`;

  const show = (el, msg, ok) => { el.textContent = msg || ''; el.hidden = !msg; el.classList.toggle('ok', !!ok); };
  const setText = (v, note) => {
    if (text.value) history.push(text.value);
    $('undo').disabled = !history.length;
    text.value = v;
    text.scrollTop = 0;
    isSample = false;
    $('textNote').textContent = note || '';
    render();
  };

  function render() {
    clearTimeout(timer);
    const raw = text.value, blank = !raw.trim(), free = !blank && !SL.isFormatted(raw);
    $('free').hidden = !free;
    current = null;
    let issues = [];
    if (!free && !blank) {
      const r = SL.parse(raw);
      issues = r.issues;
      if (!issues.some(i => i.level === 'error')) {
        try {
          const lay = SL.layout(r.model);
          current = { model: r.model, lay };
          issues = [...issues, ...lay.warnings.map(msg => ({ level: 'warn', msg }))];
          $('pages').innerHTML = lay.pages.map(p => `<div>${SL.svg(lay, p)}</div>`).join('');
        } catch (e) { console.error(e); issues.push({ level: 'error', line: 1, msg: '図の配置を計算できませんでした。手順のつながりを確認してください。' }); }
      }
    }
    // 読み取りで判断できなかった点は、図のすぐ上に出す
    $('notes').replaceChildren(...(isSample ? [] : current?.model.notes || []).map(n => { const li = document.createElement('li'); li.textContent = n; return li; }));
    $('pages').classList.toggle('stale', !current);
    $('saveP').disabled = !current;
    // 直す欄は画面の下にあるので、誤りがあることを図の上でも知らせる
    show($('msg3'), current || blank ? '' : free ? '文章のままでは図にできません。下の「この文章を読み取って図にする」を押してください。' : '図にできない箇所があります。下の欄に出ている赤い案内を直してください。');
    $('issues').replaceChildren(...issues.slice(0, 30).map(i => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.className = i.level;
      b.textContent = (i.line ? `${i.line}行目: ` : '') + i.msg;
      if (i.line) b.onclick = () => jump(i.line);
      li.append(b);
      return li;
    }));
  }

  function jump(line) {
    const lines = text.value.split('\n'), start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    text.scrollIntoView({ block: 'center' });
    text.focus({ preventScroll: true });
    text.setSelectionRange(start, start + (lines[line - 1] || '').length);
    text.scrollTop = Math.max(0, (line - 4) * 26.4);
  }

  const safeName = s => s.normalize('NFKC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 60).trim() || '業務フロー';
  async function save(filename, data, msg) {
    show(msg, '');
    try {
      if (saver) await saver.save({ filename, data });
      else if (window.claude) { show(msg, 'この画面ではファイルを保存できません。ブラウザでClaudeにログインして開いてください。'); return; }
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'text/plain;charset=utf-8' }));
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      show(msg, `「${filename}」を保存しました。`, true);
    } catch (e) {
      if (e?.code !== 'declined') show(msg, 'ファイルを保存できませんでした。少し待ってからもう一度お試しください。');
    }
  }

  // 時間のかかる処理。中止ボタンと進み具合を出す
  async function work(label, fn) {
    if (ctl) return;
    ctl = new AbortController();
    show($('msg1'), '');
    $('busy').hidden = false;
    const step = m => { $('busyText').textContent = m; };
    step(label);
    for (const id of ['runAI', 'runRules', 'runFree']) $(id).disabled = true;
    try { await fn(ctl.signal, step); }
    catch (e) { if (e?.code !== 'cancelled') { console.warn(e?.code || e); show($('msg1'), SL.aiMessage(e)); } }
    finally {
      ctl = null;
      $('busy').hidden = true;
      for (const id of ['runAI', 'runRules', 'runFree']) $(id).disabled = false;
    }
  }

  const picked = () => [...document.querySelectorAll('#sheets input:checked')].map(i => book.sheets[+i.value].name);
  const done = m => {
    const n = m.steps.filter(s => s.confirm).length;
    setText(SL.serialize(m), `${m.steps.length}件の手順を読み取りました。${m.notes.length || n ? '次の点を確認してください。' : '図の内容を確認してから保存してください。'}`);
  };

  async function openExcel(file) {
    if (!file || ctl) return;
    $('book').hidden = true;
    await work('Excelを開いています', async () => {
      try { book = await SL.readExcel(file); }
      catch (e) { throw e.user ? e : (console.error(e), Object.assign(new Error('Excelファイルを読み取れませんでした。Excelで開いて保存し直してください。'), { user: true })); }
      const info = [`「${file.name}」を開きました。`];
      if (book.hidden.length) info.push(`非表示のシートは対象外です: ${book.hidden.join('、')}。`);
      if (book.unread.length) info.push(`読み取れない画像があります: ${book.unread.join('、')}。`);
      $('bookInfo').textContent = info.join(' ');
      $('sheets').replaceChildren(...book.sheets.map((s, i) => {
        const l = document.createElement('label'), c = document.createElement('input'), t = document.createElement('span'), n = s.items.filter(x => x.kind === 'image').length;
        c.type = 'checkbox'; c.checked = true; c.value = i; c.id = 'sheet' + i;
        t.textContent = s.name + (n ? `(画像${n}枚)` : '');
        l.append(c, t);
        return l;
      }));
      $('book').hidden = false;
      $('excel').open = true;
      aiState();
    });
  }

  function aiState() {
    $('runAI').hidden = !sample;
    $('runRules').classList.toggle('main', !sample);
    $('imgRow').hidden = !sample || !book?.images.length;
    $('aiNote').textContent = '業務の流れが書かれていれば、書き方は自由です。' + (sample ? '内容はClaudeに送信して読み取り、あなたのClaudeの利用枠を使います。' : 'この開き方ではAIを使えないため、「1. 〜」のように番号の付いた手順だけを読み取ります。');
    $('bookNote').textContent = sample
      ? '「AIで読み取る」を押すと、選んだシートの文章と画像がClaudeに送信され、あなたのClaudeの利用枠を使います。'
      : '簡易読み取りは、担当と作業内容の列がある表か、番号付きの手順に対応しています。分岐とスクリーンショットは読み取れません。';
  }

  $('fileX').onchange = e => { openExcel(e.target.files[0]); e.target.value = ''; };
  // 文章を読み取って図にする。AIが使えないときは、番号付きの手順だけを拾う
  const readText = (raw, name) => work('内容を読み取っています', async (signal, onStep) => {
    await ready;
    done(sample ? await SL.formatByAI(sample, raw, name, { signal, onStep }) : SL.textByRules(raw, name));
  });
  const openText = async file => {
    if (!file || ctl) return;
    if (/\.xls[xm]?$/i.test(file.name)) return openExcel(file);
    show($('msg1'), '');
    show($('msg3'), '');
    if (file.size > 2 * 1024 * 1024) return show($('msg1'), 'ファイルが大きすぎます(2MBまで)。業務ごとに分けてください。');
    const buf = await file.arrayBuffer(), raw = SL.decode(buf).replace(/^\uFEFF/, '');
    if (/\.(docx?|pptx?|pdf|rtf)$/i.test(file.name) || raw.includes('\0')) return show($('msg1'), 'テキストファイルではないようです。「書式なしテキスト(.txt)」で保存し直してください。');
    if (!raw.trim()) return show($('msg1'), 'ファイルの中身が空です。');
    if (SL.isFormatted(raw)) return setText(raw, `「${file.name}」を図にしました。`);
    await readText(raw, file.name.replace(/\.[^.]+$/, ''));
  };
  $('fileT').onchange = e => { openText(e.target.files[0]); e.target.value = ''; };
  // 画面のどこに落としても、種類に合わせて開く
  addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); $('dropX').classList.add('over'); } });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('dropX').classList.remove('over'); });
  addEventListener('drop', e => { if (!e.dataTransfer?.files.length) return; e.preventDefault(); $('dropX').classList.remove('over'); openText(e.dataTransfer.files[0]); });

  $('runAI').onclick = () => {
    const names = picked();
    if (!names.length) return show($('msg1'), '読み取るシートを1つ以上選んでください。');
    work('手順書を準備しています', async (signal, onStep) => done(await SL.readByAI(sample, book, { names, withImages: $('withImages').checked && book.images.some(g => names.includes(g.sheet)), signal, onStep })));
  };
  $('runRules').onclick = () => {
    const names = picked();
    if (!names.length) return show($('msg1'), '読み取るシートを1つ以上選んでください。');
    work('読み取っています', async () => done(SL.readByRules(book, names)));
  };
  $('runFree').onclick = () => readText(text.value, '');
  $('stop').onclick = () => ctl?.abort();
  $('undo').onclick = () => { if (history.length) { text.value = history.pop(); $('undo').disabled = !history.length; $('textNote').textContent = '1つ前の内容に戻しました。'; render(); } };
  text.oninput = () => { isSample = false; $('textNote').textContent = ''; clearTimeout(timer); timer = setTimeout(render, 300); };
  $('saveT').onclick = () => { const r = SL.parse(text.value); save(`${safeName(r.model.name)}_手順.txt`, '\uFEFF' + text.value.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\r\n'), $('msg1')); };
  $('saveP').onclick = async () => { render(); if (current) save(`${safeName(current.model.name)}_スイムレーン図.pptx`, await SL.pptx(current.model, current.lay), $('msg3')); };
  $('pages').onclick = e => { const g = e.target.closest('g[data-line]'); if (g?.dataset.line) jump(+g.dataset.line); };

  // ページの更新をまたいで、編集中のテキストを残す
  const start = d => { text.value = d?.text ?? SAMPLE; isSample = d?.text == null || !!d.isSample; if (!isSample) $('textNote').textContent = ''; aiState(); render(); };
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ text: text.value, isSample }));
  hot?.ready ? hot.ready(start) : start(hot?.data);

  if (window.claude?.use) {
    ready = claude.use('sample').then(s => { sample = s; aiState(); }).catch(() => {});
    claude.use('downloads').then(d => { saver = d; });
  }
}
