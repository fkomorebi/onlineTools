/* 在真实浏览器中验证 Office 转 PDF：选入真实 docx/xlsx/pptx → 预览排版 → 触发打印 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.CDP_PORT || 9350;
const SITE = process.env.SITE || 'http://127.0.0.1:8080';
const FIX = path.join(__dirname, 'fixtures');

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
  console.log('\n=== 真实浏览器 Office 转 PDF 验证 ===');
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

  // 用 CDP 的 DOM.setFileInputFiles 真实选中文件
  async function selectFile(fileName) {
    const filePath = path.join(FIX, fileName);
    if (!fs.existsSync(filePath)) throw new Error('缺少夹具：' + filePath);
    const doc = await S('DOM.getDocument');
    const node = await S('DOM.querySelector', {
      nodeId: doc.root.nodeId, selector: '#app input[type=file]'
    });
    await S('DOM.setFileInputFiles', { files: [filePath], nodeId: node.nodeId });
    await sleep(1200);
  }

  await S('Page.navigate', { url: SITE + '/#/office-doc' });
  await sleep(2000);

  check('Office 页加载', await evaluate(`!!document.getElementById('of-export-btn')`));
  check('导出按钮初始禁用', await evaluate(
    `document.getElementById('of-export-btn').hasAttribute('disabled')`));

  // ---------- DOCX ----------
  await selectFile('sample.docx');
  let status = await evaluate(`document.querySelector('#app .status').textContent`);
  check('DOCX 解析成功', status.includes('解析完成'), status);
  check('预览卡片已显示', await evaluate(
    `document.getElementById('of-preview-card').style.display !== 'none'`));
  check('导出按钮已启用', await evaluate(
    `!document.getElementById('of-export-btn').hasAttribute('disabled')`));

  const docHtml = await evaluate(`document.getElementById('of-frame').srcdoc`);
  check('预览 HTML 含中文标题', docHtml.includes('测试文档标题'));
  check('预览 HTML 含表格', docHtml.includes('<table'));
  check('预览 HTML 含 @page 页面设置', docHtml.includes('@page'));

  // 读取 iframe 内的真实排版结果
  const docBody = await evaluate(`(() => {
    const f = document.getElementById('of-frame');
    const d = f.contentDocument;
    if (!d) return null;
    return {
      h1: (d.querySelector('h1') || {}).textContent || '',
      tables: d.querySelectorAll('table').length,
      rows: d.querySelectorAll('table tr').length,
      cells: d.querySelectorAll('table td, table th').length,
      text: d.body ? d.body.innerText : ''
    };
  })()`);
  check('iframe 内标题渲染正确', docBody && docBody.h1.includes('测试文档标题'),
    docBody ? docBody.h1 : 'null');
  check('iframe 内表格已渲染', docBody && docBody.tables === 1 && docBody.rows === 2,
    docBody ? `tables=${docBody.tables} rows=${docBody.rows}` : 'null');
  check('iframe 内中文正文可读', docBody && docBody.text.includes('普通段落'),
    docBody ? docBody.text.slice(0, 40).replace(/\s+/g, ' ') : 'null');

  const summary = await evaluate(`document.getElementById('of-summary').textContent`);
  check('统计显示文件名', summary.includes('sample.docx'), summary.replace(/\s+/g, ' '));
  check('统计显示段落与表格', /段落/.test(summary) && /表格/.test(summary),
    summary.replace(/\s+/g, ' '));

  // ---------- 导出 PDF：拦截 print() 调用，验证打印用 iframe ----------
  const printInfo = await evaluate(`(async () => {
    const btn = document.getElementById('of-export-btn');
    btn.click();
    await new Promise(r => setTimeout(r, 900));
    const frames = [...document.querySelectorAll('iframe.of-print-frame')];
    if (!frames.length) return { ok: false, reason: '未创建打印 iframe' };
    const f = frames[0];
    const d = f.contentDocument;
    return {
      ok: true,
      hidden: f.getAttribute('aria-hidden'),
      hasHtml: !!(d && d.body && d.body.innerHTML.length > 100),
      text: d && d.body ? d.body.innerText.slice(0, 40) : '',
      html: f.srcdoc ? f.srcdoc.length : 0
    };
  })()`);
  check('导出时创建了打印用 iframe', printInfo.ok, printInfo.reason || '');
  check('打印 iframe 对辅助技术隐藏', printInfo.hidden === 'true', printInfo.hidden);
  check('打印 iframe 内含排版内容', printInfo.hasHtml,
    `srcdoc=${printInfo.html}B text=${(printInfo.text || '').replace(/\s+/g, ' ')}`);

  // ---------- XLSX ----------
  await selectFile('sample.xlsx');
  status = await evaluate(`document.querySelector('#app .status').textContent`);
  check('XLSX 解析成功', status.includes('解析完成'), status);
  const xlsxBody = await evaluate(`(() => {
    const d = document.getElementById('of-frame').contentDocument;
    if (!d) return null;
    return {
      tables: d.querySelectorAll('table').length,
      headings: [...d.querySelectorAll('h2')].map(h => h.textContent),
      firstRow: [...d.querySelectorAll('table tr')[0].querySelectorAll('td,th')].map(c => c.textContent)
    };
  })()`);
  check('XLSX 渲染出两个工作表', xlsxBody && xlsxBody.tables === 2,
    xlsxBody ? `tables=${xlsxBody.tables}` : 'null');
  check('XLSX 工作表名正确', xlsxBody && xlsxBody.headings.join(',') === '数据表,第二页',
    xlsxBody ? xlsxBody.headings.join(',') : 'null');
  check('XLSX 表头内容正确', xlsxBody && xlsxBody.firstRow.join('|') === '名称|数量|价格',
    xlsxBody ? xlsxBody.firstRow.join('|') : 'null');

  // ---------- PPTX ----------
  await selectFile('sample.pptx');
  status = await evaluate(`document.querySelector('#app .status').textContent`);
  check('PPTX 解析成功', status.includes('解析完成'), status);
  const pptBody = await evaluate(`(() => {
    const d = document.getElementById('of-frame').contentDocument;
    if (!d) return null;
    return {
      slides: d.querySelectorAll('.slide').length,
      text: d.body ? d.body.innerText : ''
    };
  })()`);
  check('PPTX 渲染出两页幻灯片', pptBody && pptBody.slides === 2,
    pptBody ? `slides=${pptBody.slides}` : 'null');
  check('PPTX 幻灯片文本可读', pptBody && pptBody.text.includes('幻灯片标题'),
    pptBody ? pptBody.text.slice(0, 40).replace(/\s+/g, ' ') : 'null');

  // ---------- 非 Office 文件报错 ----------
  const badPath = path.join(__dirname, 'output', 'bad.txt');
  fs.mkdirSync(path.dirname(badPath), { recursive: true });
  fs.writeFileSync(badPath, 'this is not an office document');
  const doc = await S('DOM.getDocument');
  const node = await S('DOM.querySelector', {
    nodeId: doc.root.nodeId, selector: '#app input[type=file]'
  });
  await S('DOM.setFileInputFiles', { files: [badPath], nodeId: node.nodeId });
  await sleep(800);
  status = await evaluate(`document.querySelector('#app .status').textContent`);
  check('非法文件给出中文错误', status.includes('解析失败') && status.includes('无法识别'),
    status);
  check('非法文件后导出按钮禁用', await evaluate(
    `document.getElementById('of-export-btn').hasAttribute('disabled')`));

  check('全程无 JS 异常', errors.length === 0, errors.join(' | '));

  const failed = results.filter(r => !r.ok);
  console.log('\n=========================');
  console.log(`总计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`);
  failed.forEach(f => console.log('  - ' + f.name + (f.detail ? ' -> ' + f.detail : '')));
  console.log('=========================\n');
  ws.close();
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('异常:', e); process.exit(1); });
