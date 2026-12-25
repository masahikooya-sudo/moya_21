// 使い方: node tests/e2e.js [スクリーンショットの保存先]
// ブラウザで実際の画面を操作して確認する。AIの部分は、決まった答えを返す代役を使う。
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const root = path.join(__dirname, '..'), url = 'file://' + path.join(root, 'web/index.html'), shots = process.argv[2];
const xlsxPath = path.join(root, 'samples/備品発注手順書.xlsx');
const xlsx = { name: '備品発注手順書.xlsx', mimeType: 'application/octet-stream', buffer: fs.readFileSync(xlsxPath) };
const ok = m => console.log('OK', m);
(async () => {
  const br = await chromium.launch();
  const open = async (opt, init) => {
    const pg = await (await br.newContext({ acceptDownloads: true, ...opt })).newPage();
    pg.errors = [];
    pg.setDefaultTimeout(8000);
    pg.on('console', m => ['error', 'warning'].includes(m.type()) && !m.text().includes('ERR_FAILED') && console.log('console:', m.text()));
    pg.on('pageerror', e => pg.errors.push(String(e)));
    await pg.route(/^https?:/, r => r.abort());
    if (init) await pg.addInitScript(init);
    await pg.goto(url, { waitUntil: 'domcontentloaded' });
    return pg;
  };

  // --- 1. Claudeなし(ファイルを直接開いた場合)
  let pg = await open({ viewport: { width: 1440, height: 900 } });
  assert.equal(await pg.locator('#pages svg').count(), 1); ok('見本の図が最初から表示される');
  if (shots) await pg.screenshot({ path: shots + '/ui1.png' });
  await pg.setInputFiles('#fileT', { name: '出荷.txt', mimeType: 'text/plain', buffer: Buffer.from('出荷の流れ\r\n1. 営業担当: 注文を受ける\r\n2. 倉庫担当が商品を出荷する\r\n3. 顧客が受け取る\r\n') });
  await pg.waitForFunction(() => /担当: 倉庫担当[\s\S]*担当: 顧客/.test(document.getElementById('text').value)); ok('AIなしでも番号付きの文章から図ができる');
  await pg.setInputFiles('#fileT', { name: 'a.docx', mimeType: 'x', buffer: Buffer.from('PK\0\0') });
  await pg.waitForSelector('#msg1:not([hidden])');
  assert((await pg.innerText('#msg1')).includes('.txt')); ok('テキスト以外のファイルに対処方法を示す');
  await pg.setInputFiles('#fileX', xlsx);
  await pg.waitForSelector('#book:not([hidden])');
  const got = await pg.evaluate(async () => {
    const f = document.getElementById('sheets').innerText; return { f, info: document.getElementById('bookInfo').textContent };
  });
  assert(got.info.includes('旧手順') && got.f.includes('画像2枚')); ok('シート・画像・非表示シートを認識する');
  const b64 = xlsx.buffer.toString('base64');
  const txt = await pg.evaluate(async b => { const bk = await SL.readExcel(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'x.xlsx')); return SL.excelText(bk); }, b64);
  if (shots) console.log(txt);
  for (const s of ['納期は3営業日以上あける', '承認者が不在のときは代理者が承認する', '承認後は取り消せない', '毎月末にPDFで保管', '2026/12/1', '[画像1', '[強調の枠', '吹き出し', '画像2の']) assert(txt.includes(s), s);
  ok('セル・日付・コメント・吹き出し・グループ内の文字・枠・画像を取り出す');
  await pg.click('#runRules');
  await pg.waitForFunction(() => document.getElementById('text').value.includes('備品発注手順書'));
  const t1 = await pg.inputValue('#text');
  if (shots) console.log(t1);
  assert(/担当: 仕入先/.test(t1) && /検収データと金額/.test(t1)); ok('簡易読み取りで手順テキストができる');
  assert(await pg.locator('#pages svg').count() >= 1 && !(await pg.isDisabled('#saveP')));
  const save = async id => { const [d] = await Promise.all([pg.waitForEvent('download'), pg.click(id)]); return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) }; };
  const T = await save('#saveT'), P = await save('#saveP');
  assert(T.name.endsWith('.txt') && P.name.endsWith('.pptx') && P.data.subarray(0, 2).toString() === 'PK'); ok('テキストとPowerPointを保存できる: ' + P.name);
  await pg.setInputFiles('#fileT', { name: 'a.txt', mimeType: 'text/plain', buffer: T.data });
  await pg.waitForFunction(() => document.getElementById('textNote').textContent.includes('a.txt'));
  assert.equal((await pg.inputValue('#text')).trim(), t1.trim()); ok('保存したテキストを開き直しても内容が変わらない');
  await pg.fill('#text', t1.replace(/次: S02/, '次: S99'));
  await pg.waitForSelector('#issues .error');
  assert(/行目: .*S99/.test(await pg.innerText('#issues')) && await pg.isDisabled('#saveP')); ok('誤りを行番号つきで知らせ、保存を止める');
  await pg.fill('#text', '# <img src=x onerror=window.__x=1>\n## 手順\n### S01 <script>alert(1)</script>\n- 担当: <b>A</b>\n- 種別: 開始\n- 次: S02\n### S02 "&\'\n- 担当: B\n- 種別: 終了');
  await pg.waitForTimeout(600);
  assert(await pg.evaluate(() => !window.__x && !document.querySelector('#pages img,#pages script,#pages b'))); ok('テキスト内のHTMLは実行されない');
  await pg.setInputFiles('#fileX', { name: 'old.xls', mimeType: 'x', buffer: Buffer.from('d0cf11e0a1b11ae1', 'hex') });
  await pg.waitForSelector('#msg1:not([hidden])');
  assert((await pg.innerText('#msg1')).includes('.xls')); ok('古い形式のファイルに対処方法を示す');
  // Shift_JIS・全角記号
  const r = await pg.evaluate(() => {
    const t = '#\uff03'.slice(1) + ' 業務名\uff1aテスト\n\uff03\uff03 手順\n\uff03\uff03\uff03 \uff33\uff10\uff11 始める\n\uff0d 担当\uff1a甲\n- 次\uff08はい\uff09\uff1a\uff33\uff12\n- 次\uff08いいえ\uff09\uff1as3\n### S2 終わる\n- 担当:甲\n- 種別:終了\n### S3 やめる\n- 担当:乙\n- 種別:終了';
    const { model, issues } = SL.parse(t), a = SL.serialize(model), b = SL.serialize(SL.parse(a).model);
    return { model, issues, same: a === b, sj: SL.decode(new Uint8Array([0x8b, 0xc6, 0x96, 0xb1]).buffer) };
  });
  assert(r.model.name === 'テスト' && r.model.steps[0].type === '判断' && r.model.steps[0].next[0].label === 'はい' && r.model.steps[0].next[0].to === 'S02' && !r.issues.some(i => i.level === 'error') && r.same && r.sj === '業務', JSON.stringify(r)); ok('全角記号・番号の書き方の違い・Shift_JISを読める');
  // 線の検査: ランダムな業務で、線が図形を横切らないこと、コネクタの式が経路と一致すること
  const bad = await pg.evaluate(() => {
    let seed = 7; const R = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n, out = { cross: 0, conn: 0, off: 0, n: 0, labelHit: 0, labels: 0 };
    for (let k = 0; k < 400; k++) {
      const L = 1 + R(6), n = 2 + R(25), id = i => 'S' + String(i + 1).padStart(2, '0');
      const m = { name: 't', summary: '', notes: [], actors: Array.from({ length: L }, (_, i) => ({ kind: '担当者', name: 'a' + i })), steps: Array.from({ length: n }, (_, i) => ({ id: id(i), name: '手順を行う' + i, actor: 'a' + R(L), type: '処理', systems: [], details: [], source: '', confirm: false, next: i < n - 1 ? [{ to: id(i + 1), label: '' }] : [] })) };
      m.steps.forEach((s, i) => { if (i < n - 1 && R(3) === 0) { const c = 1 + R(2); for (let q = 0; q < c; q++) { const t = id(R(n)); if (t !== s.id && !s.next.some(x => x.to === t)) s.next.push({ to: t, label: '戻る' }); } if (R(2)) { s.type = '判断'; s.next[0].label = '進む'; } } });
      for (const p of SL.layout(m).pages) {
        for (const e of p.edges) {
          out.n++;
          for (let i = 1; i < e.pts.length; i++) {
            const [a, b] = [e.pts[i - 1], e.pts[i]], x1 = Math.min(a[0], b[0]), x2 = Math.max(a[0], b[0]), y1 = Math.min(a[1], b[1]), y2 = Math.max(a[1], b[1]);
            if (Math.abs(x1 - x2) > 1e-6 && Math.abs(y1 - y2) > 1e-6) out.cross++;
            for (const q of p.nodes) if (x2 > q.x + 0.01 && x1 < q.x + q.w - 0.01 && y2 > q.y + 0.01 && y1 < q.y + q.h - 0.01) out.cross++;
            if (x1 < 0 || x2 > 13.333 || y1 < 0.9 || y2 > 7.1) out.off++;
          }
          if (e.text) { out.labels++; for (const q of p.nodes) if (q !== e.a && e.text.x + e.text.w > q.x + 0.06 && e.text.x < q.x + q.w - 0.06 && e.text.y + e.text.h > q.y + 0.04 && e.text.y < q.y + q.h - 0.04) out.labelHit++; }
          // コネクタの回転・反転・調整値から経路を復元して比べる
          const c = SL.connector(e.pts), loc = [[0, 0]];
          if (c.prst !== 'straightConnector1') c.adj.forEach((v, i) => loc.push(i % 2 ? [loc.at(-1)[0], v * c.h] : [v * c.w, loc.at(-1)[1]]));
          if (c.prst !== 'straightConnector1') loc.push(c.adj.length % 2 ? [loc.at(-1)[0], c.h] : [c.w, loc.at(-1)[1]]);
          loc.push([c.w, c.h]);
          const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
          loc.map(([x, y]) => { let u = x - c.w / 2, v = y - c.h / 2; if (c.flipH) u = -u; if (c.flipV) v = -v; if (c.rot) [u, v] = [-v, u]; return [cx + u, cy + v]; })
            .forEach((q, i) => { if (!e.pts[i] || Math.hypot(q[0] - e.pts[i][0], q[1] - e.pts[i][1]) > 0.02) out.conn++; });
        }
      }
    }
    return out;
  });
  console.log(bad);
  assert(bad.cross === 0 && bad.conn === 0 && bad.off === 0); ok(`${bad.n}本の線が図形を横切らず、PowerPointの線の形とも一致する`);
  assert.deepEqual(pg.errors, []);

  // --- 2. Claude上で開いた場合(AIは代役)
  pg = await open({ viewport: { width: 400, height: 860 } }, () => {
    const answer = { name: '備品発注', summary: '備品を発注する。', actors: [{ kind: '担当者', name: '依頼部署' }, { kind: 'システム', name: '購買システム' }], steps: [{ id: 'S1', name: '発注を申請する', actor: '依頼部署', type: '開始', systems: [], details: ['品名を入力する'], source: 'シート「発注手順」B5', confirm: true, next: [{ to: 'S2', label: '' }] }, { id: 'S2', name: '申請を記録する', actor: '購買システム', type: '終了', next: [] }], notes: ['S1: 推測です'] };
    window.calls = [];
    const sample = async () => ({ text: '' });
    sample.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: window.maxImg || 5, maxInputBytes: 2e7, mediaTypes: ['image/png', 'image/jpeg'] } });
    sample.json = async (p, o) => { window.calls.push({ p, n: o.images?.length || 0 }); await new Promise(r => setTimeout(r, 50)); if (window.failWith) throw { code: window.failWith }; return p.includes('200文字以内') ? [{ no: 1, text: '画面の説明' }] : answer; };
    window.claude = { use: async n => (n === 'sample' ? sample : n === 'downloads' ? { save: async f => { window.saved = f.filename; } } : null) };
  });
  await pg.setInputFiles('#fileT', { name: '受注業務の説明.txt', mimeType: 'text/plain', buffer: fs.readFileSync(path.join(root, 'samples/文章/受注業務の説明.txt')) });
  await pg.waitForFunction(() => document.getElementById('text').value.includes('発注を申請する'));
  let f = await pg.evaluate(() => window.calls);
  assert(f.length === 1 && f[0].p.includes('在庫が足りない') && (await pg.innerText('#notes')).includes('推測です') && !(await pg.isDisabled('#saveP'))); ok('自由な文章をアップロードするだけで、AIが読み取って図になる');
  if (shots) await pg.screenshot({ path: shots + '/ui3.png', fullPage: true });
  await pg.evaluate(() => { window.calls = []; });
  await pg.setInputFiles('#fileX', xlsx);
  await pg.waitForSelector('#runAI:visible');
  await pg.click('#runAI');
  await pg.waitForFunction(() => document.getElementById('text').value.includes('発注を申請する'));
  let c = await pg.evaluate(() => window.calls);
  assert(c.length === 1 && c[0].n === 2 && c[0].p.includes('[画像2') && c[0].p.includes('納期は3営業日')); ok('AIに文章と画像2枚をまとめて渡す');
  assert(/## 要確認事項\n- S01: 推測です/.test(await pg.inputValue('#text'))); ok('AIの結果が手順テキストになり、要確認事項の番号もそろう');
  await pg.click('#saveP');
  await pg.waitForFunction(() => window.saved); ok('Claude上での保存: ' + await pg.evaluate(() => window.saved));
  await pg.evaluate(() => { window.maxImg = 1; window.calls = []; });
  await pg.click('#runAI');
  await pg.waitForFunction(() => window.calls.length === 3); ok('画像が多いときは分けて読み取る');
  await pg.waitForSelector('#busy', { state: 'hidden' });
  await pg.evaluate(() => { window.failWith = 'rate_limited'; });
  await pg.click('#runAI');
  await pg.waitForSelector('#msg1:not([hidden])');
  assert((await pg.innerText('#msg1')).includes('利用上限')); ok('AIの失敗を日本語で知らせる');
  await pg.fill('#text', 'まず営業が注文を受けて、次に倉庫が出荷します。');
  await pg.waitForSelector('#runFree:visible'); ok('自由な文章ならAIでの整形を案内する');
  assert(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); ok('スマートフォン幅で横にはみ出さない');
  if (shots) { await pg.click('#undo'); await pg.waitForTimeout(400); await pg.screenshot({ path: shots + '/ui2.png', fullPage: true }); }
  assert.deepEqual(pg.errors, []);
  await br.close();
})().catch(e => { console.error('NG', e); process.exit(1); });
