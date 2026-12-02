/* ============================================
   Office 文档转 PDF —— 核心测试
   ----------------------------------------------------------
   覆盖：
     · ZIP 解包与 DEFLATE 解压（与 Node zlib 交叉验证）
     · XML 解析器
     · DOCX / XLSX / PPTX 解析
     · 打印用 HTML 渲染（中文不乱码、含 @page）
     · MCP 工具层（office_inspect / office_to_html）
   ============================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');

const { loadCore, core } = require('../mcp/core-loader');
const office = require('../mcp/tools-office');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ->  ' + detail : ''));
}

const FIXTURES = path.join(__dirname, 'fixtures');
const docxPath = path.join(FIXTURES, 'sample.docx');
const xlsxPath = path.join(FIXTURES, 'sample.xlsx');
const pptxPath = path.join(FIXTURES, 'sample.pptx');

loadCore();

const ZipCore = core('ZipCore');
const DocxCore = core('DocxCore');
const XlsxCore = core('XlsxCore');
const PptxCore = core('PptxCore');
const OfficeCore = core('OfficeCore');

(async function () {
  console.log('\n=== Office 文档转 PDF：核心测试 ===');

  /* ---------------- 模块加载 ---------------- */

  check('ZipCore 已加载', !!ZipCore);
  check('DocxCore 已加载', !!DocxCore);
  check('XlsxCore 已加载', !!XlsxCore);
  check('PptxCore 已加载', !!PptxCore);
  check('OfficeCore 已加载', !!OfficeCore);

  /* ---------------- ZIP / DEFLATE ---------------- */

  const sample = Buffer.from('Office 文档转换测试 —— 中文字符与 ASCII 混排。'.repeat(40), 'utf8');

  // 原始 DEFLATE（无 zlib 头）
  const rawDeflate = zlib.deflateRawSync(sample);
  const inflated = ZipCore.inflateRaw(new Uint8Array(rawDeflate), 0);
  check('inflateRaw 与 Node zlib 结果一致',
    Buffer.from(inflated).equals(sample),
    inflated.length + ' bytes');

  // gzip（带 zlib 头 + 尾部校验）
  const gz = zlib.gzipSync(sample);
  const unGz = ZipCore.gunzip(new Uint8Array(gz));
  check('gunzip 与 Node zlib 结果一致',
    Buffer.from(unGz).equals(sample),
    unGz.length + ' bytes');

  // 动态 Huffman（level 9 + 大数据）
  const big = Buffer.alloc(64 * 1024);
  for (let i = 0; i < big.length; i++) big[i] = (i * 7 + (i >> 3)) & 0xff;
  const bigDeflate = zlib.deflateRawSync(big, { level: 9 });
  check('大块动态 Huffman 解压一致',
    Buffer.from(ZipCore.inflateRaw(new Uint8Array(bigDeflate), 0)).equals(big),
    big.length + ' bytes');

  // stored（level 0）
  const stored = zlib.deflateRawSync(sample, { level: 0 });
  check('stored 块解压一致',
    Buffer.from(ZipCore.inflateRaw(new Uint8Array(stored), 0)).equals(sample));

  /* ---------------- XML 解析 ---------------- */

  const xml = ZipCore.parseXml(
    '<?xml version="1.0"?><w:body xmlns:w="urn:w"><w:p><w:r><w:t>你好</w:t></w:r></w:p>' +
    '<w:p/><!-- 注释 --><w:x><![CDATA[原样]]></w:x></w:body>'
  );
  check('parseXml 能解析命名空间前缀',
    ZipCore.localName(xml.name) === 'body', xml.name);
  const tNodes = ZipCore.findAll(xml, 't');
  check('parseXml 能找到带前缀的子元素', tNodes.length === 1, tNodes.length + ' 个');
  check('parseXml 能取到文本', tNodes[0] && tNodes[0].text === '你好',
    tNodes[0] && tNodes[0].text);
  check('parseXml 支持自闭合标签',
    ZipCore.findAll(xml, 'p').length === 2, ZipCore.findAll(xml, 'p').length + ' 个');

  /* ---------------- DOCX ---------------- */

  const docxBytes = new Uint8Array(fs.readFileSync(docxPath));
  const doc = DocxCore.parseDocx(docxBytes);

  check('DOCX 解析出 block', Array.isArray(doc.blocks) && doc.blocks.length > 0,
    doc.blocks.length + ' 个');
  check('DOCX 解析出表格',
    doc.blocks.some(function (b) { return b.kind === 'table'; }));
  check('DOCX 解析出元数据（作者）', doc.meta && doc.meta.creator === 'python-docx',
    doc.meta && doc.meta.creator);

  const allText = doc.blocks.map(function (b) {
    return b.kind === 'paragraph' ? (b.text || '') : '';
  }).join('');
  check('DOCX 保留中文文本', allText.indexOf('测试文档标题') >= 0,
    allText.slice(0, 20));
  check('DOCX 保留中英混排', allText.indexOf('English') >= 0);

  const heading = doc.blocks.filter(function (b) {
    return b.kind === 'paragraph' && b.tag === 'h1';
  })[0];
  check('DOCX 识别一级标题', !!heading && heading.text === '测试文档标题',
    heading && heading.text);

  const tbl = doc.blocks.filter(function (b) { return b.kind === 'table'; })[0];
  check('DOCX 表格为 2 行 3 列',
    tbl && tbl.rows.length === 2 && tbl.rows[0].cells.length === 3,
    tbl && tbl.rows.length + 'x' + (tbl.rows[0] ? tbl.rows[0].cells.length : 0));

  check('DOCX 页面尺寸正确',
    doc.page && doc.page.widthPt === 612 && doc.page.heightPt === 792,
    doc.page && (doc.page.widthPt + 'x' + doc.page.heightPt));

  /* ---------------- XLSX ---------------- */

  const xlsxBytes = new Uint8Array(fs.readFileSync(xlsxPath));
  const wb = XlsxCore.parseXlsx(xlsxBytes);

  check('XLSX 解析出 2 个工作表', wb.sheets.length === 2, wb.sheets.length + ' 个');
  check('XLSX 第一个表名为「数据表」', wb.sheets[0].name === '数据表', wb.sheets[0].name);
  check('XLSX 表头正确',
    wb.sheets[0].rows[0].cells.map(function (c) { return c.cell.display; }).join('|') ===
      '名称|数量|价格',
    wb.sheets[0].rows[0].cells.map(function (c) { return c.cell.display; }).join('|'));
  check('XLSX 单元格数量正确',
    wb.sheets[0].rows.length === 3 && wb.sheets[0].maxCol === 3,
    wb.sheets[0].rows.length + 'x' + wb.sheets[0].maxCol);
  check('XLSX 数字保持数值类型',
    wb.sheets[0].rows[1].cells[1].cell.value === 10,
    String(wb.sheets[0].rows[1].cells[1].cell.value));

  /* ---------------- PPTX ---------------- */

  const pptxBytes = new Uint8Array(fs.readFileSync(pptxPath));
  const deck = PptxCore.parsePptx(pptxBytes);

  check('PPTX 解析出 2 张幻灯片', deck.slides.length === 2, deck.slides.length + ' 张');
  check('PPTX 幻灯片尺寸正确', deck.width === 960 && deck.height === 720,
    deck.width + 'x' + deck.height);

  const s1Text = deck.slides[0].shapes.map(function (s) { return s.text || ''; }).join('|');
  check('PPTX 读取幻灯片文字', s1Text.indexOf('幻灯片标题') >= 0, s1Text.slice(0, 30));

  const s2Title = deck.slides[1].shapes.filter(function (s) { return s.text; })[0];
  check('PPTX 第二页标题有坐标', !!s2Title && s2Title.x > 0 && s2Title.w > 0,
    s2Title && (s2Title.x + ',' + s2Title.y + ' ' + s2Title.w + 'x' + s2Title.h));

  /* ---------------- 统一解析 ---------------- */

  const parsedDocx = OfficeCore.parse(docxBytes, 'sample.docx');
  check('OfficeCore 识别 docx', parsedDocx.kind === 'docx', parsedDocx.kind);
  check('OfficeCore 给出中文类型名', parsedDocx.typeName === 'Word 文档', parsedDocx.typeName);

  const parsedXlsx = OfficeCore.parse(xlsxBytes, 'sample.xlsx');
  check('OfficeCore 识别 xlsx', parsedXlsx.kind === 'xlsx', parsedXlsx.kind);

  const parsedPptx = OfficeCore.parse(pptxBytes, 'sample.pptx');
  check('OfficeCore 识别 pptx', parsedPptx.kind === 'pptx', parsedPptx.kind);

  // 非 Office 文件
  let detected = '';
  try {
    OfficeCore.parse(new Uint8Array(Buffer.from('hello world')), 'x.txt');
  } catch (e) {
    detected = e.message;
  }
  check('OfficeCore 对非 Office 文件报错', detected.length > 0, detected.slice(0, 40));

  /* ---------------- HTML 渲染 ---------------- */

  const htmlDocx = OfficeCore.toHtml(parsedDocx);
  check('DOCX HTML 以 <!DOCTYPE html> 开头',
    htmlDocx.slice(0, 15).toLowerCase() === '<!doctype html>');
  check('DOCX HTML 含 @page 页面设置', htmlDocx.indexOf('@page') >= 0);
  check('DOCX HTML 含中文正文', htmlDocx.indexOf('测试文档标题') >= 0);
  check('DOCX HTML 含表格', htmlDocx.indexOf('<table') >= 0);
  check('DOCX HTML 声明 UTF-8', htmlDocx.indexOf('charset="utf-8"') >= 0);

  const htmlXlsx = OfficeCore.toHtml(parsedXlsx);
  check('XLSX HTML 含工作表标题', htmlXlsx.indexOf('数据表') >= 0);
  check('XLSX HTML 含表格', htmlXlsx.indexOf('<table') >= 0);
  check('XLSX HTML 两个工作表各一张表',
    (htmlXlsx.match(/<table/g) || []).length === 2,
    (htmlXlsx.match(/<table/g) || []).length + ' 张');

  const htmlPptx = OfficeCore.toHtml(parsedPptx);
  check('PPTX HTML 含幻灯片区块',
    (htmlPptx.match(/class="slide"/g) || []).length === 2,
    (htmlPptx.match(/class="slide"/g) || []).length + ' 页');
  check('PPTX HTML 含幻灯片文字', htmlPptx.indexOf('幻灯片标题') >= 0);

  // HTML 转义：不允许出现未转义的尖括号文本
  check('HTML 正文无裸 <script',
    htmlDocx.indexOf('<script') < 0 && htmlXlsx.indexOf('<script') < 0);

  /* ---------------- MCP 工具层 ---------------- */

  const insp = office.officeInspect({ path: docxPath });
  check('office_inspect 读取 DOCX',
    insp.ok && insp.kind === 'docx' && insp.paragraphs === 4 && insp.tables === 1,
    insp.ok ? (insp.paragraphs + ' 段 / ' + insp.tables + ' 表') : insp.error);

  const inspX = office.officeInspect({ path: xlsxPath });
  check('office_inspect 读取 XLSX 工作表',
    inspX.ok && inspX.sheetCount === 2 && inspX.sheets[0].name === '数据表',
    inspX.ok ? inspX.sheetCount + ' 个表' : inspX.error);

  const inspP = office.officeInspect({ path: pptxPath });
  check('office_inspect 读取 PPTX 幻灯片',
    inspP.ok && inspP.slideCount === 2,
    inspP.ok ? inspP.slideCount + ' 张' : inspP.error);

  const bad = office.officeInspect({ path: path.join(FIXTURES, 'missing.docx') });
  check('office_inspect 对缺失文件报错', bad.ok === false, bad.error);

  const htmlOut = office.officeToHtml({ path: docxPath, includeHtml: false });
  check('office_to_html 生成 HTML',
    htmlOut.ok && htmlOut.bytes > 1000, htmlOut.ok ? htmlOut.bytes + ' bytes' : htmlOut.error);

  const htmlOutFull = office.officeToHtml({ path: docxPath });
  check('office_to_html 默认返回 HTML 正文',
    htmlOutFull.ok && typeof htmlOutFull.html === 'string' &&
    htmlOutFull.html.indexOf('测试文档标题') >= 0);

  // 落盘
  const tmpHtml = path.join(require('os').tmpdir(), 'online-tools-office-test.html');
  const htmlOutFile = office.officeToHtml({ path: xlsxPath, outputPath: tmpHtml, includeHtml: false });
  check('office_to_html 可落盘',
    htmlOutFile.ok && fs.existsSync(tmpHtml) &&
    fs.readFileSync(tmpHtml, 'utf8').indexOf('数据表') >= 0,
    htmlOutFile.ok ? tmpHtml : htmlOutFile.error);
  if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml);

  /* ---------------- 汇总 ---------------- */

  const failed = results.filter(function (r) { return !r.ok; });
  console.log('\n=========================');
  console.log('总计 ' + results.length + ' 项，通过 ' + (results.length - failed.length) +
    '，失败 ' + failed.length);
  failed.forEach(function (f) { console.log('  - ' + f.name + (f.detail ? ' -> ' + f.detail : '')); });
  console.log('=========================\n');
  process.exit(failed.length ? 1 : 0);
})().catch(function (e) {
  console.error('测试异常终止：', e);
  process.exit(2);
});
