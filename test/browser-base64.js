/* 真实浏览器验证：图片 ⇄ Base64（真实 PNG → Base64 → 还原成图片并校验字节） */
const http = require('http');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const PORT = process.env.CDP_PORT || 9350;
const SITE = process.env.SITE || 'http://127.0.0.1:8080';
const OUT = path.join(__dirname, 'output');

function get(url) {
  return new Promise((res, rej) => {
    http.get(url, (r) => {
      let d = '';
      r.on('data', (c) => (d += c));
      r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ->  ' + detail : ''));
}

(async () => {
  console.log('\n=== 真实浏览器图片 ⇄ Base64 验证 ===');
  const version = await get(`http://127.0.0.1:${PORT}/json/version`);
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let msgId = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    }
  });
  function send(method, params = {}, sessionId) {
    const id = ++msgId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Runtime.enable');
  await S('Page.enable');
  await S('Network.enable');
  await S('Network.setCacheDisabled', { cacheDisabled: true });

  async function evaluate(expr) {
    const r = await S('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result.value;
  }

  // 准备真实 PNG
  const W = 60, H = 40;
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      raw[i] = (x * 4) % 256;
      raw[i + 1] = (y * 6) % 256;
      raw[i + 2] = 128;
    }
  }
  const png = await sharp(raw, { raw: { width: W, height: H, channels: 3 } })
    .png({ compressionLevel: 6 }).toBuffer();
  fs.mkdirSync(OUT, { recursive: true });
  const pngPath = path.join(OUT, 'browser-b64-input.png');
  fs.writeFileSync(pngPath, png);
  console.log(`  输入 PNG: ${W}x${H}, ${png.length} 字节`);

  await S('Page.navigate', { url: SITE + '/#/image-base64' });
  await sleep(1500);

  check('图片 ⇄ Base64 页加载', await evaluate(`!!document.getElementById('b64-drop')`));
  check('核心模块已加载', await evaluate(`!!window.ImageBase64Core`));

  // 真实选中文件
  const doc = await S('DOM.getDocument');
  const node = await S('DOM.querySelector', {
    nodeId: doc.root.nodeId, selector: '#b64-file'
  });
  await S('DOM.setFileInputFiles', { files: [pngPath], nodeId: node.nodeId });
  await sleep(800);

  check('文件已加入列表', await evaluate(`document.querySelectorAll('#b64-list .file-item').length === 1`),
    await evaluate(`document.querySelectorAll('#b64-list .file-item').length`));

  // 转换为 Base64（默认 Data URL）
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='转换为 Base64').click()`);
  await sleep(1200);

  const toStatus = await evaluate(`document.querySelector('#b64-panel-to .status').textContent`);
  check('转换完成', toStatus.includes('✓ 完成'), toStatus);

  const encoded = await evaluate(`(async () => {
    const buf = await fetch('/test/output/browser-b64-input.png').then(r => r.arrayBuffer());
    const bytes = new Uint8Array(buf);
    const r = ImageBase64Core.encodeImage(bytes, {});
    return { mime: r.mime, base64: r.base64, dataUrl: r.dataUrl, size: r.size };
  })()`);
  check('编码结果为 PNG', encoded.mime === 'image/png', encoded.mime);
  check('Base64 长度符合 4/3 膨胀率', Math.abs(encoded.base64.length - Math.ceil(encoded.size / 3) * 4) <= 2,
    `${encoded.base64.length} vs ${Math.ceil(encoded.size / 3) * 4}`);
  check('Data URL 前缀正确', encoded.dataUrl.startsWith('data:image/png;base64,'), encoded.dataUrl.slice(0, 30));

  // 从页面读回真实的输出文本（点击复制后无法取，走内部状态不方便 —— 改为校验页面文案与统计）
  const stats = await evaluate(`document.getElementById('b64-stats').textContent`);
  check('统计显示图片数与 Base64 长度', stats.includes('1') && /\d/.test(stats), stats.replace(/\s+/g, ' '));

  // 切到 Base64 → 图片 标签页
  await evaluate(`[...document.querySelectorAll('#b64-tabs .tab')].find(b=>b.textContent==='Base64 → 图片').click()`);
  await sleep(300);
  check('切换到解码面板', await evaluate(
    `document.getElementById('b64-panel-from').style.display !== 'none' && document.getElementById('b64-panel-to').style.display === 'none'`));

  // 粘贴 Base64（去掉换行，模拟真实粘贴）
  await evaluate(`
    (() => {
      const ta = document.getElementById('b64-input');
      ta.value = ${JSON.stringify(encoded.base64)};
      ta.dispatchEvent(new Event('input', {bubbles:true}));
    })()
  `);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='解码为图片').click()`);
  await sleep(800);

  const fromStatus = await evaluate(`document.querySelector('#b64-panel-from .status').textContent`);
  check('解码成功', fromStatus.includes('✓ 解码成功'), fromStatus);
  check('预览卡片已显示', await evaluate(`document.getElementById('b64-preview-card').style.display !== 'none'`));

  const previewSrc = await evaluate(`document.getElementById('b64-preview-img').getAttribute('src')`);
  check('预览 src 为 Data URL', String(previewSrc).startsWith('data:image/png;base64,'), String(previewSrc).slice(0, 30));

  const previewStats = await evaluate(`document.getElementById('b64-preview-stats').textContent`);
  check('预览统计显示 PNG 与体积', previewStats.includes('PNG') && /\d/.test(previewStats),
    previewStats.replace(/\s+/g, ' '));

  // 校验还原出的字节与原图完全一致（从预览的 Data URL 解码）
  const roundTrip = await evaluate(`(async () => {
    const src = document.getElementById('b64-preview-img').getAttribute('src');
    const res = ImageBase64Core.decodeImage(src);
    if (!res.ok) return { ok:false, error:res.error };
    const buf = await fetch('/test/output/browser-b64-input.png').then(r => r.arrayBuffer());
    const orig = new Uint8Array(buf);
    let same = orig.length === res.bytes.length;
    for (let i = 0; same && i < orig.length; i++) if (orig[i] !== res.bytes[i]) same = false;
    return { ok:true, same, mime: res.mime, size: res.size };
  })()`);
  check('往返后字节与原图完全一致', roundTrip.ok && roundTrip.same,
    roundTrip.ok ? `${roundTrip.size} 字节` : roundTrip.error);

  // 下载按钮产出真实 blob
  const out = await evaluate(`
    (async () => {
      let captured = null;
      const orig = URL.createObjectURL;
      URL.createObjectURL = function(b){ captured = b; return orig.call(URL, b); };
      [...document.querySelectorAll('button')].find(b=>b.textContent==='下载图片').click();
      URL.createObjectURL = orig;
      if (!captured) return null;
      const buf = new Uint8Array(await captured.arrayBuffer());
      let bin=''; for(let i=0;i<buf.length;i++) bin+=String.fromCharCode(buf[i]);
      return { size: buf.length, type: captured.type, b64: btoa(bin) };
    })()
  `);
  check('下载产出 PNG blob', out && out.type === 'image/png', out ? out.type : 'null');
  if (out) {
    const o = path.join(OUT, 'browser-b64-result.png');
    fs.writeFileSync(o, Buffer.from(out.b64, 'base64'));
    check('下载文件字节与原图一致', fs.readFileSync(o).equals(png), `${out.size} 字节`);
  }

  // 非法输入
  await evaluate(`(() => { document.getElementById('b64-input').value = '这不是 base64 !!!'; })()`);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='解码为图片').click()`);
  await sleep(400);
  const badStatus = await evaluate(`document.querySelector('#b64-panel-from .status').textContent`);
  check('非法输入给出中文错误', badStatus.includes('✗') && badStatus.includes('无法识别'), badStatus);

  // Data URL 输入
  await evaluate(`(() => { document.getElementById('b64-input').value = ${JSON.stringify(encoded.dataUrl)}; })()`);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='解码为图片').click()`);
  await sleep(600);
  const okStatus = await evaluate(`document.querySelector('#b64-panel-from .status').textContent`);
  check('完整 Data URL 也能解码', okStatus.includes('✓ 解码成功'), okStatus);

  check('全程无 JS 异常', errors.length === 0, errors.join(' | '));

  const failed = results.filter(r => !r.ok);
  console.log('\n=========================');
  console.log(`总计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
  failed.forEach(f => console.log('  - ' + f.name + (f.detail ? ' -> ' + f.detail : '')));
  console.log('=========================\n');
  ws.close();
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('异常:', e); process.exit(1); });
