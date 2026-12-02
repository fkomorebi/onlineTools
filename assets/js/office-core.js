/* ============================================
   Office 文档 → PDF 核心
   —— 统一识别 docx / xlsx / pptx，解析成结构化模型
   —— 再渲染成「可直接打印」的 HTML（浏览器原生「另存为 PDF」）
   —— 全部在浏览器本地完成，文件不会上传
   ============================================ */
(function (global) {
  'use strict';

  const Z = global.ZipCore;
  const Docx = global.DocxCore;
  const Xlsx = global.XlsxCore;
  const Pptx = global.PptxCore;

  /** 支持的扩展名 */
  const EXTENSIONS = ['.docx', '.xlsx', '.pptx', '.docm', '.xlsm', '.pptm'];

  /** 文件名 → 扩展名 */
  function extOf(name) {
    const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ''));
    return m ? '.' + m[1].toLowerCase() : '';
  }

  /**
   * 根据文件内容判断文档类型（不信任扩展名）。
   * 读 ZIP 里的关键部件来判定。
   */
  function detectType(bytes) {
    if (!bytes || bytes.length < 4) return null;
    // ZIP 魔数
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      // 可能是老的二进制 .doc（OLE2 复合文档）
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return 'doc';
      return null;
    }

    let zip;
    try {
      zip = Z.openZip(bytes);
    } catch (e) {
      return null;
    }

    if (zip.has('word/document.xml')) return 'docx';
    if (zip.has('xl/workbook.xml')) return 'xlsx';
    if (zip.has('ppt/presentation.xml')) return 'pptx';

    // OLE2 嵌入（老 .doc/.xls/.ppt 或带嵌入对象的文件）
    return 'unknown';
  }

  /**
   * 解析任意受支持的 Office 文档。
   * @param {Uint8Array} bytes
   * @param {string} [name] 文件名，用于类型回退
   * @returns {{kind, doc, typeName, meta}}
   */
  function parse(bytes, name) {
    const type = detectType(bytes);
    let kind = type;

    // 内容判定失败时，用扩展名兜底
    if (!kind || kind === 'unknown') {
      const ext = extOf(name);
      if (ext === '.docx' || ext === '.docm') kind = 'docx';
      else if (ext === '.xlsx' || ext === '.xlsm') kind = 'xlsx';
      else if (ext === '.pptx' || ext === '.pptm') kind = 'pptx';
    }

    if (kind === 'doc') {
      throw new Error('暂不支持旧版 .doc 二进制格式，请先在 Word/WPS 中另存为 .docx 后再试');
    }
    if (kind === 'docx') {
      return { kind: 'docx', doc: Docx.parseDocx(bytes), typeName: 'Word 文档' };
    }
    if (kind === 'xlsx') {
      return { kind: 'xlsx', doc: Xlsx.parseXlsx(bytes), typeName: 'Excel 表格' };
    }
    if (kind === 'pptx') {
      return { kind: 'pptx', doc: Pptx.parsePptx(bytes), typeName: 'PowerPoint 演示' };
    }

    throw new Error('无法识别的文件格式，仅支持 .docx / .xlsx / .pptx（.doc/.xls/.ppt 需先另存为新版格式）');
  }

  /* ==========================================
     HTML 转义
     ========================================== */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ==========================================
     行内格式 → CSS
     ========================================== */

  /**
   * 把行内格式对象转成 style 字符串。
   */
  function runStyle(fmt) {
    if (!fmt) return '';
    const parts = [];
    if (fmt.bold) parts.push('font-weight:700');
    if (fmt.italic) parts.push('font-style:italic');
    if (fmt.underline) parts.push('text-decoration:underline');
    if (fmt.strike) parts.push('text-decoration:line-through');
    if (fmt.doubleStrike) parts.push('text-decoration:line-through double');
    if (fmt.caps) parts.push('text-transform:uppercase');
    if (fmt.smallCaps) parts.push('font-variant:small-caps');
    if (fmt.size) parts.push('font-size:' + fmt.size + 'pt');
    if (fmt.color) parts.push('color:' + fmt.color);
    if (fmt.highlight && fmt.highlight !== 'none') parts.push('background-color:' + fmt.highlight);
    if (fmt.background) parts.push('background-color:' + fmt.background);
    if (fmt.font) parts.push('font-family:' + quoteFont(fmt.font));
    if (fmt.vertAlign === 'super') parts.push('vertical-align:super;font-size:smaller');
    if (fmt.vertAlign === 'sub') parts.push('vertical-align:sub;font-size:smaller');
    if (fmt.position) parts.push('position:relative;top:' + (-fmt.position) + 'pt');
    return parts.join(';');
  }

  /** 字体名加引号（含空格时） */
  function quoteFont(name) {
    return /[\s,"']/.test(name) ? '"' + String(name).replace(/"/g, '\\"') + '"' : name;
  }

  /**
   * 把段落格式对象转成 style 字符串。
   */
  function paraStyle(fmt) {
    if (!fmt) return '';
    const parts = [];
    if (fmt.align) parts.push('text-align:' + fmt.align);
    if (fmt.marginLeft) parts.push('margin-left:' + fmt.marginLeft + 'pt');
    if (fmt.marginRight) parts.push('margin-right:' + fmt.marginRight + 'pt');
    if (fmt.textIndent) parts.push('text-indent:' + fmt.textIndent + 'pt');
    if (fmt.spaceBefore) parts.push('margin-top:' + fmt.spaceBefore + 'pt');
    if (fmt.spaceAfter) parts.push('margin-bottom:' + fmt.spaceAfter + 'pt');
    if (fmt.lineHeight) parts.push('line-height:' + fmt.lineHeight);
    if (fmt.background) parts.push('background-color:' + fmt.background);
    if (fmt.borderBottom) parts.push('border-bottom:' + fmt.borderBottom);
    if (fmt.rtl) parts.push('direction:rtl');
    if (fmt.keepNext) parts.push('break-after:avoid');
    return parts.join(';');
  }

  /* ==========================================
     DOCX 渲染
     ========================================== */

  /**
   * 渲染 DOCX 块为 HTML。
   */
  function renderDocx(doc, ctx) {
    const out = [];
    doc.blocks.forEach(function (block) {
      if (block.kind === 'table') {
        out.push(renderDocxTable(block, ctx));
        return;
      }
      out.push(renderDocxParagraph(block, ctx));
    });
    return out.join('\n');
  }

  /**
   * 渲染 DOCX 段落。
   */
  function renderDocxParagraph(para, ctx) {
    const tag = para.tag || 'p';
    const style = paraStyle(para.fmt);
    const attrs = [];
    if (style) attrs.push('style="' + style + '"');
    if (para.pageBreakBefore) attrs.push('class="page-break-before"');

    // 列表
    if (para.list) {
      const listStyle = [];
      if (para.fmt && para.fmt.marginLeft) listStyle.push('margin-left:' + para.fmt.marginLeft + 'pt');
      if (para.fmt && para.fmt.textIndent) listStyle.push('text-indent:' + para.fmt.textIndent + 'pt');
      const marker = esc(para.list.marker);
      const body = renderRuns(para.runs, ctx);
      const cls = para.list.ordered ? 'ol-list' : 'ul-list';
      return '<div class="' + cls + '"' +
        (listStyle.length ? ' style="' + listStyle.join(';') + '"' : '') + '>' +
        '<span class="list-marker">' + marker + '</span>' +
        '<span class="list-body">' + body + '</span>' +
        '</div>';
    }

    const inner = renderRuns(para.runs, ctx);
    const text = inner.replace(/\n/g, '<br>');

    if (!inner.trim() && tag === 'p') {
      return '<p' + (attrs.length ? ' ' + attrs.join(' ') : '') + '>&nbsp;</p>';
    }

    return '<' + tag + (attrs.length ? ' ' + attrs.join(' ') : '') + '>' + text + '</' + tag + '>';
  }

  /**
   * 渲染行内 run 列表。
   */
  function renderRuns(runs, ctx) {
    if (!runs || !runs.length) return '';
    return runs.map(function (run) {
      if (run.image) return renderImage(run.image, ctx);
      const style = runStyle(run.fmt);
      let text = esc(run.text);
      if (run.fmt && run.fmt.underline && run.fmt.strike) {
        text = '<u><s>' + text + '</s></u>';
      } else if (run.fmt && run.fmt.underline) {
        text = '<u>' + text + '</u>';
      } else if (run.fmt && run.fmt.strike) {
        text = '<s>' + text + '</s>';
      }
      if (run.link && run.link.href && run.link.href !== '#') {
        text = '<a href="' + esc(run.link.href) + '">' + text + '</a>';
      }
      if (style) return '<span style="' + style + '">' + text + '</span>';
      return text;
    }).join('');
  }

  /**
   * 渲染图片（转成 data URI 内嵌）。
   */
  function renderImage(img, ctx) {
    const media = ctx.media && ctx.media[img.relId];
    if (!media) return '';
    const mime = 'image/' + (img.ext === 'jpg' || img.ext === 'jpeg' ? 'jpeg' : img.ext);
    const b64 = bytesToBase64(media.bytes);
    const dims = [];
    if (img.widthPx) dims.push('width:' + img.widthPx + 'px');
    if (img.heightPx) dims.push('height:' + img.heightPx + 'px');
    return '<img src="data:' + mime + ';base64,' + b64 + '"' +
      (dims.length ? ' style="' + dims.join(';') + '"' : '') +
      ' alt="' + esc(img.name || '图片') + '">';
  }

  /**
   * 渲染 DOCX 表格。
   */
  function renderDocxTable(tbl, ctx) {
    const out = [];
    const style = [];
    if (tbl.fmt && tbl.fmt.borders) style.push('border-collapse:collapse');
    if (tbl.fmt && tbl.fmt.width) style.push('width:' + tbl.fmt.width);
    if (tbl.fmt && tbl.fmt.align) style.push('margin-left:auto;margin-right:auto');
    if (tbl.fmt && tbl.fmt.layout) style.push('table-layout:' + tbl.fmt.layout);

    out.push('<table class="doc-table"' + (style.length ? ' style="' + style.join(';') + '"' : '') + '>');

    if (tbl.grid && tbl.grid.length) {
      out.push('<colgroup>' + tbl.grid.map(function (w) {
        return '<col' + (w ? ' style="width:' + w + 'pt"' : '') + '>';
      }).join('') + '</colgroup>');
    }

    tbl.rows.forEach(function (row, ri) {
      const rowAttrs = [];
      if (row.fmt && row.fmt.header) rowAttrs.push('class="thead-row"');
      if (row.fmt && row.fmt.height) rowAttrs.push('style="height:' + row.fmt.height + '"');
      out.push('<tr' + (rowAttrs.length ? ' ' + rowAttrs.join(' ') : '') + '>');

      row.cells.forEach(function (cell) {
        const cf = cell.fmt || {};
        const cs = [];
        if (cf.width) cs.push('width:' + cf.width);
        if (cf.background) cs.push('background-color:' + cf.background);
        if (cf.valign) cs.push('vertical-align:' + cf.valign);
        if (cf.padding) cs.push('padding:' + cf.padding);
        if (cf.borders) cs.push(cf.borders);
        if (cf.vertical) cs.push('writing-mode:vertical-rl');
        if (cell.colspan > 1) cs.push('grid-column:span ' + cell.colspan);

        const inner = cell.blocks.map(function (b) {
          if (b.kind === 'table') return renderDocxTable(b, ctx);
          return renderDocxParagraph(b, ctx);
        }).join('\n');

        out.push('<td' + (cs.length ? ' style="' + cs.join(';') + '"' : '') + '>' + inner + '</td>');
      });

      out.push('</tr>');
    });

    out.push('</table>');
    return out.join('\n');
  }

  /* ==========================================
     XLSX 渲染
     ========================================== */

  /**
   * 渲染 XLSX → HTML。
   */
  function renderXlsx(doc, ctx) {
    const out = [];
    doc.sheets.forEach(function (sheet, si) {
      if (doc.sheets.length > 1) {
        out.push('<h2 class="sheet-title">' + esc(sheet.name) + '</h2>');
      }
      out.push(renderXlsxSheet(sheet, ctx));
      if (si < doc.sheets.length - 1) {
        out.push('<div class="sheet-break"></div>');
      }
    });
    return out.join('\n');
  }

  /**
   * 渲染单个工作表。
   */
  function renderXlsxSheet(sheet, ctx) {
    const out = [];
    const colCount = sheet.maxCol || 0;
    if (!colCount) {
      return '<div class="sheet-empty">（空工作表）</div>';
    }

    // 合并单元格映射：起始格 → {rowspan, colspan}；被覆盖格 → skip
    const mergeMap = Object.create(null);
    const skip = Object.create(null);
    (sheet.merges || []).forEach(function (m) {
      mergeMap[m.r1 + ':' + m.c1] = { rowspan: m.r2 - m.r1 + 1, colspan: m.c2 - m.c1 + 1 };
      for (let r = m.r1; r <= m.r2; r++) {
        for (let c = m.c1; c <= m.c2; c++) {
          if (r === m.r1 && c === m.c1) continue;
          skip[r + ':' + c] = true;
        }
      }
    });

    out.push('<table class="sheet-table">');

    // 列宽
    if (sheet.cols && sheet.cols.length) {
      out.push('<colgroup>');
      for (let c = 0; c < colCount; c++) {
        const col = sheet.cols[c];
        const w = col && col.width ? Math.round(col.width * 7) + 'px' : '';
        out.push('<col' + (w ? ' style="width:' + w + '"' : '') + '>');
      }
      out.push('</colgroup>');
    }

    // 行
    const totalRows = sheet.rows.length;
    for (let r = 0; r < totalRows; r++) {
      const row = sheet.rows[r];
      if (!row) continue;
      const rh = sheet.rowHeights && sheet.rowHeights[r];
      out.push('<tr' + (rh ? ' style="height:' + Math.round(rh * 1.34) + 'px"' : '') + '>');

      for (let c = 0; c < colCount; c++) {
        if (skip[r + ':' + c]) continue;
        const hit = row.cells.filter(function (x) { return x.col === c; })[0];
        const cell = hit ? hit.cell : null;
        const display = cell ? cell.display : '';

        const mg = mergeMap[r + ':' + c];
        const attrs = [];
        if (mg) {
          if (mg.rowspan > 1) attrs.push('rowspan="' + mg.rowspan + '"');
          if (mg.colspan > 1) attrs.push('colspan="' + mg.colspan + '"');
        }
        // 数字右对齐（与 Excel 一致）
        let align = '';
        if (cell && cell.type === 'n' && display !== '' && /^[-+]?[\d,.]+%?$/.test(display)) align = 'text-align:right';

        out.push('<td' + (attrs.length ? ' ' + attrs.join(' ') : '') +
          (align ? ' style="' + align + '"' : '') + '>' + esc(display) + '</td>');
      }

      out.push('</tr>');
    }

    out.push('</table>');
    return out.join('\n');
  }

  /* ==========================================
     PPTX 渲染
     ========================================== */

  /**
   * 渲染 PPTX → HTML（每页一个固定尺寸的幻灯片块）。
   */
  function renderPptx(doc, ctx) {
    const out = [];
    const W = doc.width || 960;
    const H = doc.height || 540;

    doc.slides.forEach(function (slide, si) {
      out.push('<section class="slide" data-index="' + (si + 1) + '" style="width:' + W + 'px;height:' + H + 'px">');

      // 背景
      const bg = slideBackground(slide);
      if (bg) out.push('<div class="slide-bg" style="' + bg + '"></div>');

      // 形状（按 z 顺序）
      slide.shapes.forEach(function (shape) {
        out.push(renderPptxShape(shape, ctx, W, H));
      });

      // 页码
      out.push('<div class="slide-no">' + (si + 1) + '</div>');
      out.push('</section>');
    });

    return out.join('\n');
  }

  /**
   * 幻灯片背景色（优先找全屏矩形填充）。
   */
  function slideBackground(slide) {
    for (let i = 0; i < slide.shapes.length; i++) {
      const sh = slide.shapes[i];
      if (sh.fill && sh.w && sh.h && sh.w > 300 && sh.h > 200) {
        return 'background-color:' + sh.fill;
      }
    }
    return null;
  }

  /**
   * 数字转 CSS 像素值（保留最多 2 位小数，去掉浮点噪声）。
   */
  function px(v) {
    if (v === null || v === undefined || !isFinite(v)) return '0px';
    const r = Math.round(v * 100) / 100;
    return r + 'px';
  }

  /**
   * 渲染单个幻灯片形状。
   */
  function renderPptxShape(shape, ctx, slideW, slideH) {
    if (shape.type === 'picture') {
      const img = shape.images && shape.images[0];
      if (!img) return '';
      const media = ctx.media && ctx.media[img.relId];
      if (!media) return '';
      const mime = 'image/' + (img.ext === 'jpg' || img.ext === 'jpeg' ? 'jpeg' : (img.ext || 'png'));
      const style = [
        'left:' + px(shape.x),
        'top:' + px(shape.y)
      ];
      if (shape.w) style.push('width:' + px(shape.w));
      if (shape.h) style.push('height:' + px(shape.h));
      return '<img class="slide-img" src="data:' + mime + ';base64,' + bytesToBase64(media.bytes) +
        '" style="' + style.join(';') + '" alt="' + esc(shape.name) + '">';
    }

    if (shape.type === 'table' && shape.table) {
      const style = [
        'left:' + px(shape.x),
        'top:' + px(shape.y)
      ];
      if (shape.w) style.push('width:' + px(shape.w));
      const rows = shape.table.rows.map(function (row) {
        return '<tr>' + row.cells.map(function (c) {
          return '<td>' + c.paragraphs.map(function (p) {
            return '<p>' + esc(p.text) + '</p>';
          }).join('') + '</td>';
        }).join('') + '</tr>';
      }).join('');
      return '<table class="slide-table" style="' + style.join(';') + '">' + rows + '</table>';
    }

    if (shape.type === 'chart') {
      return '<div class="slide-placeholder" style="left:' + px(shape.x) + 'px;top:' + px(shape.y) +
        'px;width:' + px(shape.w) + ';height:' + px(shape.h) + '">[图表]</div>';
    }

    // 普通形状（含文本框、占位符）
    const style = [
      'left:' + px(shape.x),
      'top:' + px(shape.y)
    ];
    if (shape.w) style.push('width:' + px(shape.w));
    if (shape.h) style.push('height:' + px(shape.h));
    if (shape.fill) style.push('background-color:' + shape.fill);
    if (shape.line) style.push('border:' + (shape.lineWidth || 1) + 'pt solid ' + shape.line);

    const isTitle = shape.phType === 'title' || shape.phType === 'subTitle';
    const cls = 'slide-shape' + (isTitle ? ' slide-title' : '');

    const paras = (shape.paragraphs || []).map(function (para) {
      const ps = [];
      const pf = para.fmt || {};
      if (pf.align === 'ctr') ps.push('text-align:center');
      else if (pf.align === 'r') ps.push('text-align:right');
      else if (pf.align === 'just') ps.push('text-align:justify');
      if (pf.level) ps.push('margin-left:' + (pf.level * 18) + 'px');

      const runs = (para.runs || []).map(function (run) {
        const style2 = runStyle(run.fmt);
        const t = esc(run.text).replace(/\n/g, '<br>');
        return style2 ? '<span style="' + style2 + '">' + t + '</span>' : t;
      }).join('');

      // 项目符号
      const bullet = pf.bullet && pf.bullet !== 'none'
        ? '<span class="slide-bullet">' + (pf.bullet === 'arabicPeriod' ? '•' : esc(pf.bullet)) + '</span>'
        : '';

      return '<p' + (ps.length ? ' style="' + ps.join(';') + '"' : '') + '>' + bullet + runs + '</p>';
    }).join('');

    // 完全空的形状不渲染
    if (!paras.replace(/<p[^>]*><\/p>/g, '').trim()) return '';

    return '<div class="' + cls + '" style="' + style.join(';') + '">' + paras + '</div>';
  }

  /* ==========================================
     页面尺寸
     ========================================== */

  /**
   * 依据文档内容推断打印页面设置。
   */
  function pageSetup(parsed) {
    if (parsed.kind === 'docx') {
      const p = parsed.doc.page || {};
      return {
        width: p.widthPt || 595,
        height: p.heightPt || 842,
        marginTop: p.marginTopPt || 72,
        marginBottom: p.marginBottomPt || 72,
        marginLeft: p.marginLeftPt || 90,
        marginRight: p.marginRightPt || 90,
        landscape: !!p.landscape
      };
    }
    if (parsed.kind === 'xlsx') {
      return { width: 595, height: 842, marginTop: 48, marginBottom: 48, marginLeft: 36, marginRight: 36, landscape: true };
    }
    if (parsed.kind === 'pptx') {
      const W = parsed.doc.width || 960;
      const H = parsed.doc.height || 540;
      // 幻灯片是横向的，按 16:9 / 4:3 换算成纸张宽度
      const landscape = W >= H;
      return {
        width: landscape ? 842 : 595,
        height: landscape ? 595 : 842,
        marginTop: 28, marginBottom: 28, marginLeft: 28, marginRight: 28,
        landscape: landscape
      };
    }
    return { width: 595, height: 842, marginTop: 72, marginBottom: 72, marginLeft: 72, marginRight: 72 };
  }

  /* ==========================================
     完整文档 HTML
     ========================================== */

  /**
   * 生成可打印的完整 HTML 文档。
   * @param {object} parsed parse() 的结果
   * @param {object} [options] { title, includeStyles }
   * @returns {string}
   */
  function toHtml(parsed, options) {
    const opts = options || {};
    const page = pageSetup(parsed);
    const ctx = { media: buildMediaMap(parsed) };
    const title = opts.title || documentTitle(parsed);

    let body;
    if (parsed.kind === 'docx') body = renderDocx(parsed.doc, ctx);
    else if (parsed.kind === 'xlsx') body = renderXlsx(parsed.doc, ctx);
    else body = renderPptx(parsed.doc, ctx);

    const pageCss = [
      '@page { size: ' + (page.landscape ? 'landscape ' : '') + page.width + 'pt ' + page.height + 'pt;',
      'margin: ' + page.marginTop + 'pt ' + page.marginRight + 'pt ' + page.marginBottom + 'pt ' + page.marginLeft + 'pt; }'
    ].join('\n');

    const style = opts.includeStyles === false ? '' : PRINT_CSS + '\n' + pageCss;

    return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
      '<title>' + esc(title) + '</title>\n' +
      '<style>' + style + '</style>\n</head>\n' +
      '<body class="office-print ' + parsed.kind + '">\n' +
      body + '\n</body>\n</html>';
  }

  /**
   * 文档标题（取自元数据或文件名）。
   */
  function documentTitle(parsed) {
    if (parsed.kind === 'docx') {
      const m = parsed.doc.meta || {};
      if (m.title) return m.title;
      if (m.creator) return m.creator + ' 的文档';
      return 'Word 文档';
    }
    if (parsed.kind === 'xlsx') return 'Excel 表格';
    return 'PowerPoint 演示';
  }

  /**
   * 建立 relId → 二进制数据 的映射（图片等）。
   */
  function buildMediaMap(parsed) {
    const map = Object.create(null);
    if (parsed.kind !== 'docx') return map;

    const zip = parsed.doc.zip;
    const rels = parsed.doc.rels;

    Object.keys(rels).forEach(function (rid) {
      if (rid.indexOf('__external') >= 0) return;
      const target = rels[rid];
      if (!target) return;
      // 处理 ../media/image1.png → word/media/image1.png
      let path = target.replace(/^\.\.\//, '');
      if (path.indexOf('word/') !== 0) path = 'word/' + path;
      if (zip.has(path)) {
        map[rid] = { bytes: zip.read(path), ext: extOf(path).replace('.', '') };
      }
    });

    return map;
  }

  /* ==========================================
     工具
     ========================================== */

  /**
   * Uint8Array → base64（分块避免栈溢出）。
   */
  function bytesToBase64(bytes) {
    if (!bytes || !bytes.length) return '';
    const chunk = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      const end = Math.min(i + chunk, bytes.length);
      binary += String.fromCharCode.apply(null, bytes.subarray(i, end));
    }
    if (typeof global.btoa === 'function') return global.btoa(binary);
    // Node 环境
    if (typeof Buffer !== 'undefined') return Buffer.from(binary, 'binary').toString('base64');
    return '';
  }

  /**
   * 打印样式（内嵌到生成的 HTML 里，保证导出内容自洽）。
   */
  const PRINT_CSS = [
    '* { box-sizing: border-box; }',
    'html, body { margin: 0; padding: 0; }',
    'body {',
    '  font-family: "Segoe UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", sans-serif;',
    '  font-size: 11pt; line-height: 1.6; color: #111;',
    '  -webkit-print-color-adjust: exact; print-color-adjust: exact;',
    '}',
    'p { margin: 0 0 6pt 0; }',
    'h1 { font-size: 20pt; margin: 0 0 10pt 0; font-weight: 700; }',
    'h2 { font-size: 16pt; margin: 14pt 0 8pt 0; font-weight: 700; }',
    'h3 { font-size: 13.5pt; margin: 12pt 0 6pt 0; font-weight: 700; }',
    'h4, h5, h6 { font-size: 11.5pt; margin: 10pt 0 5pt 0; font-weight: 700; }',
    'blockquote { margin: 8pt 0; padding: 4pt 10pt; border-left: 3pt solid #ccc; color: #444; }',
    'code { font-family: Consolas, "Courier New", monospace; background: #f4f4f4; padding: 0 3px; }',
    'a { color: #1a5fb4; }',
    'img { max-width: 100%; height: auto; }',
    'table { border-collapse: collapse; }',
    'td, th { border: 0.5pt solid #999; padding: 3pt 5pt; vertical-align: top; }',
    '',
    '/* ---- 列表 ---- */',
    '.ul-list, .ol-list { display: flex; margin: 0 0 4pt 0; }',
    '.list-marker { flex: 0 0 auto; white-space: pre; margin-right: 6pt; }',
    '.list-body { flex: 1 1 auto; }',
    '',
    '/* ---- 文档表格 ---- */',
    '.doc-table { width: 100%; margin: 8pt 0; }',
    '.doc-table td { border: 0.5pt solid #999; }',
    '.doc-table .thead-row td { background: #f0f0f0; font-weight: 700; }',
    '',
    '/* ---- Excel ---- */',
    '.sheet-title { margin: 0 0 8pt 0; font-size: 14pt; border-bottom: 1pt solid #ddd; padding-bottom: 4pt; }',
    '.sheet-table { width: 100%; border-collapse: collapse; font-size: 9pt; }',
    '.sheet-table td { border: 0.5pt solid #bbb; padding: 2pt 4pt; }',
    '.sheet-table tr:nth-child(even) td { background: #fafafa; }',
    '.sheet-empty { color: #999; font-style: italic; }',
    '.sheet-break { page-break-after: always; break-after: page; }',
    '',
    '/* ---- PowerPoint ---- */',
    '.slide { position: relative; overflow: hidden; page-break-after: always; break-after: page;',
    '  margin: 0 auto 16pt auto; background: #fff; box-shadow: none; }',
    '.slide:last-child { page-break-after: auto; break-after: auto; }',
    '.slide-bg { position: absolute; inset: 0; }',
    '.slide-shape { position: absolute; padding: 4px; overflow: hidden; }',
    '.slide-shape p { margin: 0 0 3pt 0; }',
    '.slide-title { font-weight: 700; }',
    '.slide-bullet { display: inline-block; width: 14px; }',
    '.slide-img { position: absolute; object-fit: contain; }',
    '.slide-table { position: absolute; border-collapse: collapse; font-size: 10pt; }',
    '.slide-table td { border: 0.5pt solid #888; padding: 3pt 5pt; }',
    '.slide-placeholder { position: absolute; display: flex; align-items: center; justify-content: center;',
    '  border: 1px dashed #bbb; color: #999; font-size: 10pt; }',
    '.slide-no { position: absolute; right: 8px; bottom: 6px; font-size: 8pt; color: #999; }',
    '',
    '/* ---- 分页 ---- */',
    '.page-break-before { page-break-before: always; break-before: page; }'
  ].join('\n');

  global.OfficeCore = {
    EXTENSIONS: EXTENSIONS,
    parse: parse,
    detectType: detectType,
    toHtml: toHtml,
    pageSetup: pageSetup,
    renderDocx: renderDocx,
    renderXlsx: renderXlsx,
    renderPptx: renderPptx,
    bytesToBase64: bytesToBase64,
    extOf: extOf,
    PRINT_CSS: PRINT_CSS
  };
})(typeof window !== 'undefined' ? window : globalThis);
