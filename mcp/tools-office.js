/* ============================================
   MCP 工具层 —— Office 文档类
   ----------------------------------------------------------
   直接复用网站 `assets/js/office-core.js`：
   ZIP 解包 → OOXML 解析 → 打印用 HTML 渲染。

   注意：网站端导出 PDF 走浏览器原生打印（矢量、可选中文）；
   MCP 侧没有浏览器，产出的是同源的「打印用 HTML」，
   需要真正的 PDF 时可用系统浏览器 / wkhtmltopdf 打印该 HTML。
   ============================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { core } = require('./core-loader');

function fail(error) {
  return { ok: false, error: String(error == null ? '未知错误' : error) };
}

/** 读出文件的绝对路径 */
function resolvePath(p) {
  if (!p) throw new Error('缺少 path 参数');
  return path.resolve(String(p));
}

/** 生成一个默认的输出路径 */
function defaultOutput(inputPath, ext) {
  const dir = path.join(os.tmpdir(), 'online-tools-mcp');
  const base = path.basename(inputPath, path.extname(inputPath));
  return path.join(dir, base + '.' + ext);
}

/**
 * 解析 Office 文档 → 结构化数据 + 打印用 HTML。
 * @param {string} filePath  .docx / .xlsx / .pptx 路径
 * @param {boolean} wantHtml 是否同时返回 HTML
 */
function parseOffice(filePath, wantHtml) {
  const OfficeCore = core('OfficeCore');
  if (!OfficeCore) return { error: 'Office 核心模块不可用' };

  const bytes = fs.readFileSync(filePath);
  let parsed;
  try {
    parsed = OfficeCore.parse(new Uint8Array(bytes), path.basename(filePath));
  } catch (e) {
    return { error: e.message };
  }
  if (!parsed || !parsed.doc) return { error: '无法解析该文档' };

  const result = {
    kind: parsed.kind,
    typeName: parsed.typeName
  };

  if (parsed.kind === 'docx') {
    const doc = parsed.doc;
    const blocks = doc.blocks || [];
    result.paragraphs = blocks.filter(function (b) { return b.kind === 'paragraph'; }).length;
    result.tables = blocks.filter(function (b) { return b.kind === 'table'; }).length;
    result.images = (doc.media || []).length;
    result.title = (doc.meta && doc.meta.title) || '';
    result.author = (doc.meta && doc.meta.creator) || '';
  } else if (parsed.kind === 'xlsx') {
    const sheets = parsed.doc.sheets || [];
    result.sheets = sheets.map(function (s) {
      return {
        name: s.name,
        rows: s.rows ? s.rows.length : 0,
        cols: s.maxCol
      };
    });
    result.sheetCount = sheets.length;
  } else if (parsed.kind === 'pptx') {
    const slides = parsed.doc.slides || [];
    result.slides = slides.map(function (s) {
      return {
        index: s.index,
        shapes: s.shapes ? s.shapes.length : 0,
        text: (s.shapes || [])
          .map(function (sh) { return sh.text || ''; })
          .filter(Boolean)
          .join(' / ')
      };
    });
    result.slideCount = slides.length;
  }

  if (wantHtml) {
    result.html = OfficeCore.toHtml(parsed);
  }

  return { result: result };
}

/**
 * 工具：解析 Office 文档内容（提取结构化数据）。
 */
function officeInspect(input) {
  try {
    const file = resolvePath(input.path);
    if (!fs.existsSync(file)) return fail('文件不存在：' + file);

    const out = parseOffice(file, false);
    if (out.error) return fail(out.error);

    return {
      ok: true,
      inputPath: file,
      bytes: fs.statSync(file).size,
      kind: out.result.kind,
      typeName: out.result.typeName,
      paragraphs: out.result.paragraphs,
      tables: out.result.tables,
      images: out.result.images,
      title: out.result.title,
      author: out.result.author,
      sheets: out.result.sheets,
      sheetCount: out.result.sheetCount,
      slides: out.result.slides,
      slideCount: out.result.slideCount
    };
  } catch (e) {
    return fail(e.message);
  }
}

/**
 * 工具：Office 文档 → 打印用 HTML（可再打印为 PDF）。
 */
function officeToHtml(input) {
  try {
    const file = resolvePath(input.path);
    if (!fs.existsSync(file)) return fail('文件不存在：' + file);

    const out = parseOffice(file, true);
    if (out.error) return fail(out.error);

    const html = out.result.html;

    // 落盘
    let outputPath = null;
    if (input.outputPath) {
      outputPath = resolvePath(input.outputPath);
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, html, 'utf8');
    }

    return {
      ok: true,
      inputPath: file,
      outputPath: outputPath,
      kind: out.result.kind,
      typeName: out.result.typeName,
      bytes: Buffer.byteLength(html, 'utf8'),
      summary: {
        paragraphs: out.result.paragraphs,
        tables: out.result.tables,
        images: out.result.images,
        sheets: out.result.sheets,
        slides: out.result.slides
      },
      html: input.includeHtml === false ? undefined : html
    };
  } catch (e) {
    return fail(e.message);
  }
}

/**
 * 工具：把打印用 HTML 交给系统默认浏览器打开，由浏览器打印对话框
 * 输出「另存为 PDF」。网站端网页版用的是同一条路径。
 */
function officeOpenPrint(input) {
  try {
    const file = resolvePath(input.path);
    if (!fs.existsSync(file)) return fail('文件不存在：' + file);

    const out = parseOffice(file, true);
    if (out.error) return fail(out.error);

    const outFile = input.outputPath
      ? resolvePath(input.outputPath)
      : defaultOutput(file, 'print.html');
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, out.result.html, 'utf8');

    // Node 侧没有 GUI 环境时只返回路径，由调用方决定如何打印
    let opened = false;
    if (!input.openPrintDialog) {
      opened = true;
    }

    return {
      ok: true,
      inputPath: file,
      outputPath: outFile,
      opened: opened,
      hint:
        '打开该 HTML 后使用浏览器的「打印 → 另存为 PDF」，' +
        '即可得到保留中文与可选文字的 PDF。'
    };
  } catch (e) {
    return fail(e.message);
  }
}

module.exports = {
  officeInspect,
  officeToHtml,
  officeOpenPrint
};
