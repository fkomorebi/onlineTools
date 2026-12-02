/* ============================================
   XLSX 解析核心
   —— 解析 xl/workbook.xml + worksheets + sharedStrings，输出二维表格数据
   —— 纯计算，无 DOM 依赖
   ============================================ */
(function (global) {
  'use strict';

  const Z = global.ZipCore;

  /** 本地名 */
  function ln(node) { return Z.localName(node.name); }

  /** 直接子节点查找 */
  function child(node, name) {
    if (!node) return null;
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) {
      if (ln(kids[i]) === name) return kids[i];
    }
    return null;
  }

  /** 直接子节点批量查找 */
  function children(node, name) {
    if (!node) return [];
    const kids = node.children || [];
    const out = [];
    for (let i = 0; i < kids.length; i++) {
      if (ln(kids[i]) === name) out.push(kids[i]);
    }
    return out;
  }

  /** 深度查找 */
  function descendants(node, name) {
    const out = [];
    if (!node) return out;
    const stack = (node.children || []).slice();
    while (stack.length) {
      const cur = stack.pop();
      if (ln(cur) === name) out.push(cur);
      const kids = cur.children || [];
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
    return out;
  }

  /** 属性（忽略命名空间前缀） */
  function attr2(node, name) {
    if (!node || !node.attrs) return null;
    const keys = Object.keys(node.attrs);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === name || Z.localName(k) === name) return node.attrs[k];
    }
    return null;
  }

  /**
   * 解析 sharedStrings.xml → 字符串数组。
   */
  function parseSharedStrings(xml) {
    const out = [];
    if (!xml) return out;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return out;
    }
    descendants(root, 'si').forEach(function (si) {
      // 直接 t 子节点 → 纯文本；否则拼接 r/t（富文本）
      const direct = children(si, 't');
      if (direct.length) {
        out.push(direct.map(function (t) { return t.text || ''; }).join(''));
        return;
      }
      const runs = descendants(si, 't');
      out.push(runs.map(function (t) { return t.text || ''; }).join(''));
    });
    return out;
  }

  /**
   * 列索引 → 列名（0 → A, 26 → AA）。
   */
  function colName(index) {
    let n = index;
    let s = '';
    do {
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return s;
  }

  /**
   * "BC12" → { col: 54, row: 11 }（0 基）
   */
  function parseRef(ref) {
    if (!ref) return null;
    const m = /^([A-Z]+)(\d+)$/.exec(String(ref).toUpperCase());
    if (!m) return null;
    let col = 0;
    const letters = m[1];
    for (let i = 0; i < letters.length; i++) {
      col = col * 26 + (letters.charCodeAt(i) - 64);
    }
    return { col: col - 1, row: parseInt(m[2], 10) - 1 };
  }

  /**
   * 数字格式 → 格式化函数。
   * 从 xl/styles.xml 的 numFmts + cellXfs 取出。
   */
  function parseNumberFormats(stylesXml) {
    const custom = Object.create(null);
    const builtin = {
      0: 'general', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00',
      9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
      14: 'mm-dd-yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
      18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss',
      22: 'm/d/yy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)',
      39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
      45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@'
    };

    if (!stylesXml) return { custom: custom, builtin: builtin, xf: [] };
    let root;
    try {
      root = Z.parseXml(stylesXml);
    } catch (e) {
      return { custom: custom, builtin: builtin, xf: [] };
    }

    descendants(root, 'numFmt').forEach(function (nf) {
      const id = parseInt(attr2(nf, 'numFmtId'), 10);
      if (!isNaN(id)) custom[id] = attr2(nf, 'formatCode') || 'general';
    });

    // cellXfs → 每个 xf 的 numFmtId
    const cellXfs = descendants(root, 'cellXfs')[0];
    const xf = [];
    if (cellXfs) {
      children(cellXfs, 'xf').forEach(function (x) {
        xf.push(parseInt(attr2(x, 'numFmtId') || '0', 10));
      });
    }

    return { custom: custom, builtin: builtin, xf: xf };
  }

  /**
   * 用 Excel 数字格式格式化数值。
   * 支持常见格式：#,##0 / 0.00 / 百分比 / 日期 / 货币。
   */
  function formatNumber(value, numFmtId, fmts) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value !== 'number') return String(value);

    let code = fmts.custom[numFmtId];
    if (!code) code = fmts.builtin[numFmtId];
    if (!code || code === 'general' || code === '@') return String(value);

    // 日期：检测是否包含 y/m/d 且不含大量数字占位
    const isDate = /[yY]|[mM]/g.test(code) && !/^[\d.,#%\s-]*$/.test(code.replace(/\\./g, ''));
    if (isDate) {
      const d = excelSerialToDate(value);
      if (d) {
        const hasTime = /h|H|s|S/.test(code);
        const hasAmPm = /AM\/PM|am\/pm/i.test(code);
        const hasY = /[yY]/.test(code);
        const hasM = /[mM]/.test(code);
        const hasD = /[dD]/.test(code);
        let out = '';
        if (hasY) out += d.getFullYear() + '年';
        if (hasM) out += (hasD ? '' : '') + (d.getMonth() + 1) + '月';
        if (hasD) out += d.getDate() + '日';
        if (hasTime) {
          let hh = d.getHours();
          const mm = String(d.getMinutes()).padStart(2, '0');
          const ss = String(d.getSeconds()).padStart(2, '0');
          if (hasAmPm) {
            const ampm = hh >= 12 ? '下午' : '上午';
            hh = hh % 12 || 12;
            out += ' ' + ammm + ' ' + hh + ':' + mm + (/:S/.test(code) ? ':' + ss : '');
          } else {
            out += ' ' + String(hh).padStart(2, '0') + ':' + mm + (/:S/.test(code) ? ':' + ss : '');
          }
        }
        return out;
      }
    }

    // 百分比
    if (code.indexOf('%') >= 0) {
      const dec = countDecimals(code);
      return (value * 100).toFixed(dec) + '%';
    }

    // 千分位 + 小数位
    const percentMatch = /[#0]+(?:,[#0]+)*\.(0+)/.exec(code);
    let decimals = 0;
    if (percentMatch) decimals = percentMatch[1].length;

    let s = value.toFixed(decimals);
    const parts = s.split('.');
    let intPart = parts[0] || '0';
    const frac = parts[1] || '';
    const useComma = code.indexOf('#,##') >= 0 || code.indexOf(',#') >= 0 || code.indexOf(',') >= 0;
    if (useComma) {
      intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }
    // 负数括号
    if (value < 0 && code.indexOf('(') >= 0) {
      return '(' + intPart + (frac ? '.' + frac : '') + ')';
    }
    // 前缀货币符号
    const cur = /"([^"]*)"|([$¥￥€£])/.exec(code);
    let prefix = '';
    if (cur) prefix = cur[1] || cur[2] || '';
    return prefix + intPart + (frac ? '.' + frac : '');
  }

  /** 小数位数 */
  function countDecimals(code) {
    const m = /\.(0+)/.exec(code);
    return m ? m[1].length : 0;
  }

  /** Excel 序列日期 → Date */
  function excelSerialToDate(serial) {
    if (typeof serial !== 'number' || serial < 0) return null;
    // Excel 1900 闰年 bug：1900-02-29 不存在，序列 60 对应 1900-02-29
    const days = Math.floor(serial);
    const frac = serial - days;
    const ms = Date.UTC(1899, 11, 30) + days * 86400000;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    if (frac > 0) d.setMilliseconds(Math.round(frac * 86400000));
    return d;
  }

  /**
   * 解析单元格 c 节点。
   */
  function parseCell(c, shared, fmts, rels) {
    const t = attr2(c, 't') || 'n';
    const sIdx = parseInt(attr2(c, 's') || '-1', 10);
    const numFmtId = sIdx >= 0 && fmts.xf[sIdx] !== undefined ? fmts.xf[sIdx] : 0;

    let value = null;
    let display = '';
    let formula = null;

    const f = child(c, 'f');
    if (f) formula = f.text || '';

    const v = child(c, 'v');
    const is = child(c, 'is');
    const inlineStr = child(c, 'is') ? descendants(c, 't').map(function (x) { return x.text || ''; }).join('') : '';

    switch (t) {
      case 's': {
        const idx = v ? parseInt(v.text, 10) : -1;
        const s = idx >= 0 && shared[idx] !== undefined ? shared[idx] : '';
        value = s;
        display = s;
        break;
      }
      case 'inlineStr': {
        value = inlineStr;
        display = inlineStr;
        break;
      }
      case 'str': {
        value = v ? (v.text || '') : '';
        display = value;
        break;
      }
      case 'b': {
        value = v ? (v.text === '1') : false;
        display = value ? 'TRUE' : 'FALSE';
        break;
      }
      case 'e': {
        value = v ? (v.text || '') : '';
        display = '#ERROR:' + value;
        break;
      }
      case 'd': {
        value = v ? (v.text || '') : '';
        display = value;
        break;
      }
      default: {
        if (v) {
          const num = parseFloat(v.text);
          if (!isNaN(num)) {
            value = num;
            display = formatNumber(num, numFmtId, fmts);
          } else {
            value = v.text || '';
            display = value;
          }
        }
        break;
      }
    }

    return {
      value: value,
      display: display,
      formula: formula,
      type: t,
      numFmtId: numFmtId
    };
  }

  /**
   * 解析工作表 XML。
   */
  function parseSheet(xml, shared, fmts, rels) {
    const root = Z.parseXml(xml);
    const sheetData = descendants(root, 'sheetData')[0];
    const rows = [];
    if (!sheetData) return { rows: rows, maxCol: 0, merges: [], cols: [], rowHeights: {} };

    // 列宽
    const cols = [];
    const colsEl = descendants(root, 'cols')[0];
    if (colsEl) {
      children(colsEl, 'col').forEach(function (c) {
        const min = parseInt(attr2(c, 'min') || '1', 10) - 1;
        const max = parseInt(attr2(c, 'max') || '1', 10) - 1;
        const width = parseFloat(attr2(c, 'width') || '0');
        const custom = attr2(c, 'customWidth');
        if (width > 0 && custom !== '0') {
          for (let i = min; i <= max && i - min < 256; i++) {
            cols[i] = { width: width };
          }
        }
      });
    }

    // 行高
    const rowHeights = {};
    children(sheetData, 'row').forEach(function (row) {
      const r = parseInt(attr2(row, 'r') || '0', 10) - 1;
      if (r < 0) return;
      const ht = attr2(row, 'ht');
      const custom = attr2(row, 'customHeight');
      if (ht && custom !== '0') rowHeights[r] = parseFloat(ht);

      const cells = [];
      let cursor = -1;
      children(row, 'c').forEach(function (c) {
        const ref = parseRef(attr2(c, 'r'));
        let col;
        if (ref) col = ref.col;
        else { cursor++; col = cursor; }
        cursor = col;
        cells.push({ col: col, cell: parseCell(c, shared, fmts, rels) });
      });

      rows[r] = { index: r, cells: cells };
    });

    // 合并单元格
    const merges = [];
    descendants(root, 'mergeCell').forEach(function (mc) {
      const ref = attr2(mc, 'ref');
      if (!ref) return;
      const parts = ref.split(':');
      const a = parseRef(parts[0]);
      const b = parseRef(parts[1] || parts[0]);
      if (a && b) merges.push({ r1: a.row, c1: a.col, r2: b.row, c2: b.col });
    });

    // 计算最大列数
    let maxCol = 0;
    rows.forEach(function (row) {
      if (!row) return;
      row.cells.forEach(function (c) {
        if (c.col + 1 > maxCol) maxCol = c.col + 1;
      });
    });
    merges.forEach(function (m) {
      if (m.c2 + 1 > maxCol) maxCol = m.c2 + 1;
    });

    return {
      rows: rows,
      maxCol: maxCol,
      merges: merges,
      cols: cols,
      rowHeights: rowHeights
    };
  }

  /**
   * 解析 workbook.xml：工作表清单。
   */
  function parseWorkbook(xml) {
    const sheets = [];
    if (!xml) return sheets;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return sheets;
    }
    descendants(root, 'sheet').forEach(function (sh) {
      sheets.push({
        name: attr2(sh, 'name') || 'Sheet',
        sheetId: attr2(sh, 'sheetId'),
        state: attr2(sh, 'state') || 'visible',
        rid: attr2(sh, 'id') // r:id
      });
    });
    return sheets;
  }

  /**
   * 解析 xl/_rels/workbook.xml.rels：rId → 工作表路径。
   */
  function parseWorkbookRels(xml) {
    const rels = Object.create(null);
    if (!xml) return rels;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return rels;
    }
    descendants(root, 'Relationship').forEach(function (r) {
      const id = attr2(r, 'Id');
      const target = attr2(r, 'Target');
      if (id && target) rels[id] = target;
    });
    return rels;
  }

  /**
   * 解析 XLSX 字节流。
   */
  function parseXlsx(bytes) {
    const zip = Z.openZip(bytes);

    const workbookXml = zip.readText('xl/workbook.xml');
    if (!workbookXml) {
      throw new Error('不是有效的 XLSX 文件：缺少 xl/workbook.xml');
    }

    const shared = parseSharedStrings(zip.readTextOr('xl/sharedStrings.xml'));
    const fmts = parseNumberFormats(zip.readTextOr('xl/styles.xml'));
    const wbRels = parseWorkbookRels(zip.readTextOr('xl/_rels/workbook.xml.rels'));
    const sheetDefs = parseWorkbook(workbookXml);

    const sheets = [];
    sheetDefs.forEach(function (def, i) {
      let path = null;
      if (def.rid && wbRels[def.rid]) {
        path = wbRels[def.rid];
        if (path.indexOf('/') !== 0) path = 'xl/' + path;
        else path = path.replace(/^\//, '');
      } else {
        path = 'xl/worksheets/sheet' + (i + 1) + '.xml';
      }
      const xml = zip.readText(path);
      if (!xml) return;
      const parsed = parseSheet(xml, shared, fmts, {});
      parsed.name = def.name;
      parsed.state = def.state;
      parsed.path = path;
      sheets.push(parsed);
    });

    return {
      sheets: sheets,
      shared: shared,
      formats: fmts
    };
  }

  global.XlsxCore = {
    parseXlsx: parseXlsx,
    parseSharedStrings: parseSharedStrings,
    parseSheet: parseSheet,
    parseWorkbook: parseWorkbook,
    parseNumberFormats: parseNumberFormats,
    formatNumber: formatNumber,
    excelSerialToDate: excelSerialToDate,
    colName: colName,
    parseRef: parseRef
  };
})(typeof window !== 'undefined' ? window : globalThis);
