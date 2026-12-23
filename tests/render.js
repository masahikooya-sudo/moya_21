// 使い方: node tests/render.js 出力先フォルダ  (samples/*.txt を .pptx と .svg にする)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = process.argv[2] || path.join(root, 'out');
globalThis.JSZip = require(path.join(root, 'web/vendor/jszip.min.js'));
for (const f of ['format', 'layout', 'draw', 'pptx']) (0, eval)(fs.readFileSync(path.join(root, 'web/js', f + '.js'), 'utf8'));
(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(path.join(root, 'samples')).filter(f => f.endsWith('.txt'))) {
    const { model, issues } = SL.parse(SL.decode(fs.readFileSync(path.join(root, 'samples', f))));
    const lay = SL.layout(model), base = path.join(out, f.replace(/\.txt$/, ''));
    fs.writeFileSync(base + '.pptx', Buffer.from(await (await SL.pptx(model, lay)).arrayBuffer()));
    lay.pages.forEach(p => fs.writeFileSync(`${base}_${p.no}.svg`, SL.svg(lay, p)));
    console.log(f, `${lay.pages.length}枚`, issues, lay.warnings);
  }
})();
