/* ============================================
   DOCX 解析核心
   —— 解析 word/document.xml，输出结构化块（段落 / 表格 / 图片 …）
   —— 纯计算，无 DOM 依赖，可被 Node 直接加载测试
   ============================================ */
(function (global) {
  'use strict';

  const Z = global.ZipCore;

  /** 命名空间前缀 → 常用短名，便于阅读 */
  const W = 'w:';

  /** OOXML 样式 ID → 语义标签 */
  const HEADING_BY_STYLE = {
    'Heading1': 'h1', 'Heading2': 'h2', 'Heading3': 'h3',
    'Heading4': 'h4', 'Heading5': 'h5', 'Heading6': 'h6'
  };

  /** 标题样式也可能是本地化 ID，用大纲级别兜底判断 */
  const TITLE_BY_OUTLINE = { 0: 'h1', 1: 'h2', 2: 'h3', 3: 'h4', 4: 'h5', 5: 'h6' };

  /**
   * 判断节点是否为指定本地名（忽略命名空间前缀）。
   * @param {object} node XML 节点
   * @param {string} name 本地名，如 'p'、'tbl'
   */
  function is(node, name) {
    return !!node && Z.localName(node.name) === name;
  }

  /**
   * 在节点的直接子节点里按本地名查找第一个。
   */
  function child(node, name) {
    if (!node) return null;
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) {
      if (is(kids[i], name)) return kids[i];
    }
    return null;
  }

  /**
   * 在节点的直接子节点里按本地名查找全部。
   */
  function children(node, name) {
    if (!node) return [];
    const kids = node.children || [];
    const out = [];
    for (let i = 0; i < kids.length; i++) {
      if (is(kids[i], name)) out.push(kids[i]);
    }
    return out;
  }

  /**
   * 深度优先查找所有指定本名的后代节点。
   */
  function descendants(node, name) {
    const out = [];
    if (!node) return out;
    const stack = (node.children || []).slice();
    while (stack.length) {
      const cur = stack.pop();
      if (is(cur, name)) out.push(cur);
      const kids = cur.children || [];
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
    return out;
  }

  /**
   * 读取属性（忽略命名空间前缀匹配）。
   */
  function attr(node, name) {
    if (!node || !node.attrs) return null;
    const keys = Object.keys(node.attrs);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === name || Z.localName(k) === name) return node.attrs[k];
    }
    return null;
  }

  /** 布尔属性：OOXML 中 val="0"/"false" 表示关闭 */
  function boolAttr(node, name, dflt) {
    const v = attr(node, name);
    if (v === null || v === undefined || v === '') return dflt;
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
    return dflt;
  }

  /** 数值属性 */
  function intAttr(node, name, dflt) {
    const v = attr(node, name);
    if (v === null || v === undefined || v === '') return dflt;
    const n = parseInt(v, 10);
    return isNaN(n) ? dflt : n;
  }

  /** 十六进制颜色（w:color w:val="FF0000"）→ #RRGGBB */
  function hexColor(node) {
    const v = attr(node, 'val');
    if (!v || v === 'auto') return null;
    const hex = String(v).replace(/^#/, '');
    if (hex.length === 3) {
      return '#' + hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    if (hex.length === 6 || hex.length === 8) return '#' + hex.slice(0, 6);
    return null;
  }

  /* ==========================================
     样式表
     ========================================== */

  /**
   * 解析 word/styles.xml，建立 styleId → 样式定义映射。
   * 同时把 run 属性（rPr）与段落属性（pPr）抽成可继承的"格式记录"。
   */
  function parseStyles(stylesXml) {
    const map = Object.create(null);
    if (!stylesXml) return map;
    const root = Z.parseXml(stylesXml);
    const styles = descendants(root, 'style');
    styles.forEach(function (st) {
      const id = attr(st, 'styleId');
      if (!id) return;
      const type = attr(st, 'type') || 'paragraph';
      const def = child(st, 'pPr');
      const rPr = child(st, 'rPr');
      const basedOn = child(st, 'basedOn');
      map[id] = {
        id: id,
        type: type,
        name: attr(child(st, 'name'), 'val') || id,
        basedOn: basedOn ? attr(basedOn, 'val') : null,
        pPr: def || null,
        rPr: rPr || null,
        isDefault: boolAttr(st, 'default', false)
      };
    });
    return map;
  }

  /**
   * 沿 basedOn 链合并样式属性（父级在前，子级覆盖）。
   * @param {object} styles 样式表
   * @param {string} styleId 样式 ID
   * @param {string} kind 'p' 或 'r'
   */
  function resolveStyle(styles, styleId, kind) {
    const chain = [];
    let cur = styles[styleId];
    const guard = 32;
    let n = 0;
    while (cur && n++ < guard) {
      chain.unshift(cur);
      cur = cur.basedOn ? styles[cur.basedOn] : null;
    }
    const out = {};
    chain.forEach(function (s) {
      const pr = kind === 'r' ? s.rPr : s.pPr;
      if (!pr) return;
      const kids = pr.children || [];
      kids.forEach(function (k) {
        const ln = Z.localName(k.name);
        // 跳过主题/语言等与渲染无关的属性
        if (ln === 'rFonts' && kind === 'r') {
          const ascii = attr(k, 'ascii');
          if (ascii) out.font = ascii;
          return;
        }
        out[ln] = k;
      });
    });
    return out;
  }

  /* ==========================================
     编号（列表）
     ========================================== */

  /**
   * 解析 word/numbering.xml：abstractNum → level 格式，num → abstractNumId。
   */
  function parseNumbering(numberingXml) {
    const nums = Object.create(null);
    const abstracts = Object.create(null);
    if (!numberingXml) return { nums: nums, abstracts: abstracts };

    const root = Z.parseXml(numberingXml);

    descendants(root, 'abstractNum').forEach(function (an) {
      const id = attr(an, 'abstractNumId');
      if (!id) return;
      const levels = {};
      children(an, 'lvl').forEach(function (lvl) {
        const ilvl = intAttr(lvl, 'ilvl', 0);
        const fmtEl = child(lvl, 'numFmt');
        const textEl = child(lvl, 'lvlText');
        levels[ilvl] = {
          fmt: fmtEl ? attr(fmtEl, 'val') : 'decimal',
          text: textEl ? attr(textEl, 'val') : '%1.',
          start: intAttr(child(lvl, 'start'), 'val', 1),
          indent: intAttr(child(lvl, 'pPr'), 'left', null)
        };
      });
      abstracts[id] = levels;
    });

    descendants(root, 'num').forEach(function (num) {
      const id = attr(num, 'numId');
      const ref = child(num, 'abstractNumId');
      if (!id || !ref) return;
      nums[id] = attr(ref, 'val');
    });

    return { nums: nums, abstracts: abstracts };
  }

  /* ==========================================
     主题颜色
     ========================================== */

  /**
   * 从 word/theme/theme1.xml 读出主题色槽（lt1/dk1/lt2/dk2/accent1…），
   * 供 w:themeColor 引用解析。
   */
  function parseTheme(themeXml) {
    const slots = Object.create(null);
    if (!themeXml) return slots;
    let root;
    try {
      root = Z.parseXml(themeXml);
    } catch (e) {
      return slots;
    }
    const clrScheme = descendants(root, 'clrScheme')[0];
    if (!clrScheme) return slots;

    // 槽位顺序固定：dk1 lt1 dk2 lt2 accent1…accent6 hlink folHlink
    const order = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3',
      'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
    const elems = children(clrScheme);
    order.forEach(function (name, i) {
      const el = elems[i];
      if (!el) return;
      const srgb = child(el, 'srgbClr');
      const sys = child(el, 'sysClr');
      if (srgb) slots[name] = '#' + String(attr(srgb, 'val') || '').replace(/^#/, '');
      else if (sys) {
        const v = attr(sys, 'val');
        if (v) slots[name] = v === 'windowText' ? '#000000' : '#ffffff';
      }
    });
    return slots;
  }

  /* ==========================================
     尺寸单位
     ========================================== */

  /** twips → pt（1 pt = 20 twips） */
  function twipToPt(v) {
    if (v === null || v === undefined) return null;
    return v / 20;
  }

  /** 半磅 → pt */
  function halfPtToPt(v) {
    if (v === null || v === undefined) return null;
    return v / 2;
  }

  /** EMU → px（1 px = 9525 EMU @96dpi） */
  function emuToPx(v) {
    if (v === null || v === undefined) return null;
    return v / 9525;
  }

  /* ==========================================
     文档主体解析
     ========================================== */

  /**
   * 解析一次运行（w:r）的文字内容。
   * 覆盖 w:t、w:tab、w:br、w:cr、w:noBreakHyphen、w:sym、w:drawing 图片。
   */
  function parseRun(r, ctx) {
    const text = [];
    const images = [];
    const kids = r.children || [];

    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const ln = Z.localName(k.name);

      if (ln === 't') {
        text.push(k.text || '');
      } else if (ln === 'tab') {
        text.push('\t');
      } else if (ln === 'br') {
        text.push('\n');
      } else if (ln === 'cr') {
        text.push('\n');
      } else if (ln === 'noBreakHyphen') {
        text.push('-');
      } else if (ln === 'softHyphen') {
        text.push('\u00AD');
      } else if (ln === 'sym') {
        const ch = attr(k, 'char');
        if (ch) {
          const code = parseInt(ch, 16);
          if (!isNaN(code)) text.push(String.fromCharCode(code));
        }
      } else if (ln === 'drawing' || ln === 'pict' || ln === 'object') {
        const img = parseDrawing(k, ctx);
        if (img) images.push(img);
      }
    }

    return { text: text.join(''), images: images };
  }

  /**
   * 解析 w:drawing / w:pict 里的图片信息。
   * 返回 { relId, name, widthPx, heightPx, ext } 或 null。
   */
  function parseDrawing(node, ctx) {
    // 优先 DrawingML：a:blip r:embed
    const blips = descendants(node, 'blip');
    let relId = null;
    if (blips.length) {
      relId = attr(blips[0], 'embed') || attr(blips[0], 'link');
    }
    if (!relId) {
      // VML：v:imagedata r:id
      const imgData = descendants(node, 'imagedata')[0];
      if (imgData) relId = attr(imgData, 'id');
    }
    if (!relId) return null;

    let widthPx = null;
    let heightPx = null;
    let ext = null;

    // DrawingML 尺寸：wp:extent cx/cy（EMU）
    const extent = descendants(node, 'extent')[0];
    if (extent) {
      widthPx = emuToPx(intAttr(extent, 'cx', 0));
      heightPx = emuToPx(intAttr(extent, 'cy', 0));
    }

    // VML 尺寸：v:shape style="width:100pt;height:50pt"
    if (!widthPx || !heightPx) {
      const shape = descendants(node, 'shape')[0];
      const style = shape ? attr(shape, 'style') : null;
      if (style) {
        const wm = /width\s*:\s*([\d.]+)\s*(pt|px|in|cm|mm)?/.exec(style);
        const hm = /height\s*:\s*([\d.]+)\s*(pt|px|in|cm|mm)?/.exec(style);
        if (wm) widthPx = lenToPx(parseFloat(wm[1]), wm[2]);
        if (hm) heightPx = lenToPx(parseFloat(hm[1]), hm[2]);
      }
    }

    const docPr = descendants(node, 'docPr')[0];
    const name = docPr ? (attr(docPr, 'name') || attr(docPr, 'descr') || '') : '';

    // 通过关系表找扩展名
    const target = ctx.rels && ctx.rels[relId];
    if (target) {
      const m = /\.([A-Za-z0-9]+)$/.exec(target);
      if (m) ext = m[1].toLowerCase();
    }

    return {
      relId: relId,
      name: name,
      widthPx: widthPx && widthPx > 0 ? Math.round(widthPx) : null,
      heightPx: heightPx && heightPx > 0 ? Math.round(heightPx) : null,
      ext: ext || 'png'
    };
  }

  /** 长度单位 → px */
  function lenToPx(v, unit) {
    if (!isFinite(v)) return null;
    switch (unit) {
      case 'pt': return v * 96 / 72;
      case 'in': return v * 96;
      case 'cm': return v * 96 / 2.54;
      case 'mm': return v * 96 / 25.4;
      case 'px': return v;
      default: return v;
    }
  }

  /**
   * 把 w:rPr 转成行内格式对象。
   */
  function parseRunProps(rPr, ctx) {
    const fmt = {};
    if (!rPr) return fmt;

    const kids = rPr.children || [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const ln = Z.localName(k.name);

      switch (ln) {
        case 'b': fmt.bold = boolAttr(k, 'val', true); break;
        case 'i': fmt.italic = boolAttr(k, 'val', true); break;
        case 'u': {
          const v = attr(k, 'val');
          fmt.underline = v && v !== 'none' ? v : (v === 'none' ? false : 'single');
          break;
        }
        case 'strike': fmt.strike = boolAttr(k, 'val', true); break;
        case 'dstrike': fmt.doubleStrike = boolAttr(k, 'val', true); break;
        case 'caps': fmt.caps = boolAttr(k, 'val', true); break;
        case 'smallCaps': fmt.smallCaps = boolAttr(k, 'val', true); break;
        case 'vertAlign': {
          const v = attr(k, 'val');
          if (v === 'superscript') fmt.vertAlign = 'super';
          else if (v === 'subscript') fmt.vertAlign = 'sub';
          break;
        }
        case 'color': {
          let c = hexColor(k);
          if (!c) {
            const theme = attr(k, 'themeColor');
            if (theme && ctx.theme) {
              const key = theme.replace(/^(dark|light|accent)/, '').toLowerCase();
              const map = {
                text1: 'dk1', text2: 'dk2',
                background1: 'lt1', background2: 'lt2',
                accent1: 'accent1', accent2: 'accent2', accent3: 'accent3',
                accent4: 'accent4', accent5: 'accent5', accent6: 'accent6',
                hyperlink: 'hlink', followedhyperlink: 'folHlink'
              };
              const slot = map[theme.toLowerCase()] || key;
              c = ctx.theme[slot] || null;
            }
          }
          if (c) fmt.color = c;
          break;
        }
        case 'highlight': {
          const v = attr(k, 'val');
          if (v && v !== 'none') fmt.highlight = v;
          break;
        }
        case 'sz': fmt.size = halfPtToPt(intAttr(k, 'val', null)); break;
        case 'szCs': if (!fmt.size) fmt.size = halfPtToPt(intAttr(k, 'val', null)); break;
        case 'rFonts': {
          const f = attr(k, 'ascii') || attr(k, 'hAnsi') || attr(k, 'eastAsia');
          if (f) fmt.font = f;
          break;
        }
        case 'shd': {
          const fill = attr(k, 'fill');
          if (fill && fill !== 'auto') fmt.background = '#' + String(fill).replace(/^#/, '');
          break;
        }
        case 'position': {
          const v = halfPtToPt(intAttr(k, 'val', 0));
          if (v) fmt.position = v;
          break;
        }
        default: break;
      }
    }
    return fmt;
  }

  /**
   * 把 w:pPr 转成段落格式对象。
   */
  function parseParaProps(pPr, ctx) {
    const fmt = {};
    if (!pPr) return fmt;

    const kids = pPr.children || [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const ln = Z.localName(k.name);

      switch (ln) {
        case 'pStyle': {
          const id = attr(k, 'val');
          if (id) fmt.styleId = id;
          break;
        }
        case 'jc': {
          const v = attr(k, 'val');
          if (v === 'center') fmt.align = 'center';
          else if (v === 'right' || v === 'end') fmt.align = 'right';
          else if (v === 'both' || v === 'distribute') fmt.align = 'justify';
          else if (v === 'left' || v === 'start') fmt.align = 'left';
          break;
        }
        case 'ind': {
          const left = intAttr(k, 'left', null);
          const right = intAttr(k, 'right', null);
          const first = intAttr(k, 'firstLine', null);
          const hanging = intAttr(k, 'hanging', null);
          if (left !== null) fmt.marginLeft = twipToPt(left);
          if (right !== null) fmt.marginRight = twipToPt(right);
          if (hanging !== null) fmt.textIndent = -twipToPt(hanging);
          else if (first !== null) fmt.textIndent = twipToPt(first);
          break;
        }
        case 'spacing': {
          const before = intAttr(k, 'before', null);
          const after = intAttr(k, 'after', null);
          const line = intAttr(k, 'line', null);
          const rule = attr(k, 'lineRule');
          if (before !== null) fmt.spaceBefore = twipToPt(before);
          if (after !== null) fmt.spaceAfter = twipToPt(after);
          if (line !== null) {
            if (rule === 'exact') fmt.lineHeight = twipToPt(line) + 'pt';
            else if (rule === 'auto') fmt.lineHeight = (line / 240).toFixed(3);
            else fmt.lineHeight = twipToPt(line) + 'pt';
          }
          break;
        }
        case 'numPr': {
          const ilvl = child(k, 'ilvl');
          const numId = child(k, 'numId');
          fmt.numId = numId ? attr(numId, 'val') : null;
          fmt.ilvl = ilvl ? intAttr(ilvl, 'val', 0) : 0;
          break;
        }
        case 'outlineLvl': {
          const v = intAttr(k, 'val', null);
          if (v !== null && v >= 0 && v <= 9) fmt.outline = v;
          break;
        }
        case 'rPr': {
          const inner = parseRunProps(k, ctx);
          Object.assign(fmt, inner);
          break;
        }
        case 'shd': {
          const fill = attr(k, 'fill');
          if (fill && fill !== 'auto') fmt.background = '#' + String(fill).replace(/^#/, '');
          break;
        }
        case 'pageBreakBefore': fmt.pageBreakBefore = boolAttr(k, 'val', true); break;
        case 'keepNext': fmt.keepNext = boolAttr(k, 'val', true); break;
        case 'contextualSpacing': fmt.contextualSpacing = boolAttr(k, 'val', true); break;
        case 'bidi': fmt.rtl = boolAttr(k, 'val', true); break;
        case 'pBdr': {
          const b = child(k, 'bottom');
          if (b) {
            const sz = intAttr(b, 'sz', 0);
            const color = hexColor(b);
            fmt.borderBottom = (sz / 8) + 'pt solid ' + (color || '#000');
          }
          break;
        }
        default: break;
      }
    }
    return fmt;
  }

  /**
   * 解析表格属性 w:tblPr。
   */
  function parseTableProps(tblPr, ctx) {
    const fmt = {};
    if (!tblPr) return fmt;

    const borders = child(tblPr, 'tblBorders');
    if (borders) {
      const parts = [];
      ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].forEach(function (side) {
        const b = child(borders, side);
        if (!b) return;
        const val = attr(b, 'val');
        if (!val || val === 'none' || val === 'nil') return;
        const sz = intAttr(b, 'sz', 4) / 8;
        const color = hexColor(b) || '#000000';
        parts.push(side + ':' + sz + 'pt ' + color);
      });
      if (parts.length) fmt.borders = parts.join(';');
    }

    const w = child(tblPr, 'tblW');
    if (w) {
      const type = attr(w, 'type');
      const val = intAttr(w, 'w', null);
      if (type === 'dxa' && val) fmt.width = twipToPt(val) + 'pt';
      else if (type === 'pct') fmt.width = Math.round(val / 50) + '%';
    }

    const jc = child(tblPr, 'jc');
    if (jc) {
      const v = attr(jc, 'val');
      if (v === 'center') fmt.align = 'center';
      else if (v === 'right' || v === 'end') fmt.align = 'right';
    }

    const layout = child(tblPr, 'tblLayout');
    if (layout && attr(layout, 'type') === 'fixed') fmt.layout = 'fixed';

    const look = child(tblPr, 'tblLook');
    if (look) fmt.banded = boolAttr(look, 'noHBand', false) === false;

    return fmt;
  }

  /**
   * 解析单元格属性 w:tcPr。
   */
  function parseCellProps(tcPr) {
    const fmt = {};
    if (!tcPr) return fmt;

    const shd = child(tcPr, 'shd');
    if (shd) {
      const fill = attr(shd, 'fill');
      if (fill && fill !== 'auto') fmt.background = '#' + String(fill).replace(/^#/, '');
    }

    const tcW = child(tcPr, 'tcW');
    if (tcW) {
      const type = attr(tcW, 'type');
      const val = intAttr(tcW, 'w', null);
      if (type === 'dxa' && val) fmt.width = twipToPt(val) + 'pt';
      else if (type === 'pct') fmt.width = Math.round(val / 50) + '%';
    }

    const vAlign = child(tcPr, 'vAlign');
    if (vAlign) {
      const v = attr(vAlign, 'val');
      if (v === 'center') fmt.valign = 'middle';
      else if (v === 'bottom') fmt.valign = 'bottom';
      else if (v === 'top') fmt.valign = 'top';
    }

    const gridSpan = child(tcPr, 'gridSpan');
    if (gridSpan) fmt.colSpan = Math.max(1, intAttr(gridSpan, 'val', 1));

    const vMerge = child(tcPr, 'vMerge');
    if (vMerge) {
      const v = attr(vMerge, 'val');
      fmt.vMerge = (!v || v === 'continue') ? 'continue' : 'restart';
    }

    const tcMar = child(tcPr, 'tcMar');
    if (tcMar) {
      const parts = [];
      ['top', 'left', 'bottom', 'right'].forEach(function (side) {
        const m = child(tcMar, side);
        if (!m) return;
        const v = intAttr(m, 'w', null);
        if (v !== null) parts.push(side + ':' + twipToPt(v) + 'pt');
      });
      if (parts.length) fmt.padding = parts.join(' ');
    }

    const borders = child(tcPr, 'tcBorders');
    if (borders) {
      const parts = [];
      ['top', 'left', 'bottom', 'right'].forEach(function (side) {
        const b = child(borders, side);
        if (!b) return;
        const val = attr(b, 'val');
        if (!val || val === 'none' || val === 'nil') return;
        parts.push(side + ':' + (intAttr(b, 'sz', 4) / 8) + 'pt ' + (hexColor(b) || '#000'));
      });
      if (parts.length) fmt.borders = parts.join(';');
    }

    const textDirection = child(tcPr, 'textDirection');
    if (textDirection) {
      const v = attr(textDirection, 'val');
      if (v === 'tbRl' || v === 'btLr' || v === 'tbRlV') fmt.vertical = true;
    }

    return fmt;
  }

  /**
   * 解析段落：输出 { runs, text, fmt, images, breaks }。
   */
  function parseParagraph(p, ctx) {
    const pPr = child(p, 'pPr');
    const fmt = parseParaProps(pPr, ctx);

    const runs = [];
    const images = [];
    let plain = '';
    let pageBreak = false;

    // 段落属性里的 rPr 作为默认行内格式
    const defaultFmt = fmt && fmt.bold !== undefined ? fmt : {};

    const kids = p.children || [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const ln = Z.localName(k.name);

      if (ln === 'r') {
        const rPr = child(k, 'rPr');
        const runFmt = Object.assign({}, defaultFmt, parseRunProps(rPr, ctx));

        // 解析 run 内容
        const res = parseRun(k, ctx);
        if (res.text) {
          plain += res.text;
          runs.push({ text: res.text, fmt: runFmt });
        }
        res.images.forEach(function (img) {
          images.push(img);
          runs.push({ image: img, fmt: runFmt });
        });
      } else if (ln === 'hyperlink') {
        // 超链接：内部 r + 外部关系
        const rid = attr(k, 'id');
        const anchor = attr(k, 'anchor');
        let href = '#';
        if (rid && ctx.rels && ctx.rels[rid]) {
          href = ctx.rels[rid];
          if (/^Target\s*=\s*"?/i.test(href)) {
            // 关系表里存的是 Target 形式，稍后由调用方解析
          }
        }
        const inner = children(k, 'r');
        inner.forEach(function (r) {
          const rPr = child(r, 'rPr');
          const runFmt = Object.assign({}, defaultFmt, parseRunProps(rPr, ctx));
          const res = parseRun(r, ctx);
          if (res.text) {
            plain += res.text;
            runs.push({ text: res.text, fmt: runFmt, link: { href: href, anchor: anchor } });
          }
          res.images.forEach(function (img) {
            images.push(img);
            runs.push({ image: img, fmt: runFmt });
          });
        });
      } else if (ln === 'fldSimple') {
        const inner = children(k, 'r');
        inner.forEach(function (r) {
          const res = parseRun(r, ctx);
          if (res.text) {
            plain += res.text;
            runs.push({ text: res.text, fmt: Object.assign({}, defaultFmt) });
          }
        });
      } else if (ln === 'bookmarkStart') {
        const nm = attr(k, 'name');
        if (nm && !nm.startsWith('_')) fmt.bookmark = nm;
      } else if (ln === 'ins' || ln === 'smartTag' || ln === 'sdt' || ln === 'sdtContent') {
        // 修订/内容控件：递归取内部 r
        descendants(k, 'r').forEach(function (r) {
          const res = parseRun(r, ctx);
          if (res.text) {
            plain += res.text;
            runs.push({ text: res.text, fmt: Object.assign({}, defaultFmt) });
          }
        });
      }
    }

    // 分页符：w:br w:type="page"
    if (/w:br[^>]*type="page"/.test(ctx.rawParagraph || '')) pageBreak = true;

    return {
      kind: 'paragraph',
      runs: runs,
      text: plain,
      fmt: fmt,
      images: images,
      pageBreakBefore: !!fmt.pageBreakBefore
    };
  }

  /**
   * 解析表格 w:tbl。
   */
  function parseTable(tbl, ctx) {
    const tblPr = child(tbl, 'tblPr');
    const fmt = parseTableProps(tblPr, ctx);

    // 列宽（tblGrid）
    const grid = [];
    const gridEl = child(tbl, 'tblGrid');
    if (gridEl) {
      children(gridEl, 'gridCol').forEach(function (gc) {
        const w = intAttr(gc, 'w', null);
        grid.push(w !== null ? twipToPt(w) : null);
      });
    }

    const rows = [];
    children(tbl, 'tr').forEach(function (tr) {
      const trPr = child(tr, 'trPr');
      const rowFmt = {};
      if (trPr) {
        if (child(trPr, 'tblHeader')) rowFmt.header = true;
        if (child(trPr, 'cantSplit')) rowFmt.cantSplit = true;
        const h = intAttr(child(trPr, 'trHeight'), 'val', null);
        if (h !== null) rowFmt.height = twipToPt(h) + 'pt';
      }

      const cells = [];
      children(tr, 'tc').forEach(function (tc) {
        const tcPr = child(tc, 'tcPr');
        const cellFmt = parseCellProps(tcPr);
        const blocks = [];
        const kids = tc.children || [];
        for (let i = 0; i < kids.length; i++) {
          const k = kids[i];
          const ln = Z.localName(k.name);
          if (ln === 'p') blocks.push(parseParagraph(k, ctx));
          else if (ln === 'tbl') blocks.push(parseTable(k, ctx));
        }
        if (!blocks.length) {
          blocks.push({ kind: 'paragraph', runs: [], text: '', fmt: {}, images: [] });
        }
        cells.push({ blocks: blocks, fmt: cellFmt, colspan: cellFmt.colSpan || 1 });
      });

      rows.push({ cells: cells, fmt: rowFmt });
    });

    return { kind: 'table', rows: rows, grid: grid, fmt: fmt };
  }

  /**
   * 判断段落是否属于列表项，返回列表元信息。
   */
  function listInfo(para, ctx, counter) {
    const numId = para.fmt && para.fmt.numId;
    if (!numId) return null;

    const numbering = ctx.numbering;
    if (!numbering) return null;
    const abstractId = numbering.nums[numId];
    if (!abstractId) return null;
    const levels = numbering.abstracts[abstractId];
    if (!levels) return null;

    const ilvl = Math.max(0, para.fmt.ilvl || 0);
    const lvl = levels[ilvl] || levels[0] || { fmt: 'decimal', text: '%1.' };

    // 计数器：同一 numId + ilvl 递增，父级重置子级
    const key = numId + ':' + ilvl;
    counter[key] = (counter[key] || 0) + 1;
    for (let l = ilvl + 1; l < 9; l++) delete counter[numId + ':' + l];

    const text = formatListMarker(lvl, counter[key], levels, ilvl);
    return {
      level: ilvl,
      marker: text,
      ordered: isOrderedFmt(lvl.fmt),
      numFmt: lvl.fmt
    };
  }

  /** 是否是有序列表格式 */
  function isOrderedFmt(fmt) {
    return fmt && fmt !== 'bullet' && fmt !== 'none';
  }

  /**
   * 生成列表标记文本（支持 %1、%2 多级）。
   */
  function formatListMarker(lvl, value, levels, ilvl) {
    const raw = lvl.text || '%1.';
    let out = raw;
    for (let i = 1; i <= 9; i++) {
      const lv = levels[i - 1];
      const v = lv ? numToText(lv.fmt, value) : value;
      out = out.split('%' + i).join(v);
    }
    return out;
  }

  /** 数字格式 → 文本 */
  function numToText(fmt, n) {
    switch (fmt) {
      case 'decimal': return String(n);
      case 'lowerLetter': return alphaNum(n, 'abcdefghijklmnopqrstuvwxyz');
      case 'upperLetter': return alphaNum(n, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
      case 'lowerRoman': return romanNum(n).toLowerCase();
      case 'upperRoman': return romanNum(n);
      case 'decimalZero': return n < 10 ? '0' + n : String(n);
      case 'none': return '';
      default: return String(n);
    }
  }

  function alphaNum(n, letters) {
    let s = '';
    let x = n;
    while (x > 0) {
      const r = (x - 1) % letters.length;
      s = letters[r] + s;
      x = Math.floor((x - 1) / letters.length);
    }
    return s || '1';
  }

  function romanNum(n) {
    const table = [
      [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
      [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
      [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
    ];
    let out = '';
    let x = n;
    for (let i = 0; i < table.length; i++) {
      while (x >= table[i][0]) {
        out += table[i][1];
        x -= table[i][0];
      }
    }
    return out || 'I';
  }

  /**
   * 段落 → 语义标签（标题 / 引用 / 等宽 / 列表项）。
   */
  function paragraphTag(para, ctx) {
    const fmt = para.fmt || {};
    const styles = ctx.styles || {};
    const styleId = fmt.styleId;

    if (styleId) {
      const st = styles[styleId];
      if (st) {
        const name = (st.name || '').toLowerCase();
        if (HEADING_BY_STYLE[styleId]) return HEADING_BY_STYLE[styleId];
        if (/^heading\s*[1-6]$/.test(name)) return 'h' + name.replace(/\D/g, '');
        if (name === 'title') return 'h1';
        if (name === 'subtitle') return 'h2';
        if (name === 'quote' || name === 'intense quote') return 'blockquote';
        if (name === 'caption') return 'caption';
        if (name === 'code' || name === 'source code') return 'code';
      }
    }

    // 大纲级别兜底
    if (fmt.outline !== undefined && fmt.outline !== null && TITLE_BY_OUTLINE[fmt.outline]) {
      return TITLE_BY_OUTLINE[fmt.outline];
    }

    // 直接按样式名判断（本地化样式 ID）
    if (styleId && /^(标题|Heading)\s*([1-6])$/i.test(styleId)) {
      return 'h' + RegExp.$2;
    }

    return 'p';
  }

  /**
   * 读取 word/_rels/document.xml.rels，建立 rId → Target 映射。
   */
  function parseRels(relsXml) {
    const rels = Object.create(null);
    if (!relsXml) return rels;
    let root;
    try {
      root = Z.parseXml(relsXml);
    } catch (e) {
      return rels;
    }
    descendants(root, 'Relationship').forEach(function (r) {
      const id = attr(r, 'Id');
      const target = attr(r, 'Target');
      const mode = attr(r, 'TargetMode');
      if (!id || !target) return;
      rels[id] = mode === 'External' ? target : target;
      rels[id + '__external'] = mode === 'External';
    });
    return rels;
  }

  /**
   * 读取 docProps/core.xml 标题等信息。
   */
  function parseCoreProps(xml) {
    const out = {};
    if (!xml) return out;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return out;
    }
    const pick = function (name) {
      const el = descendants(root, name)[0];
      return el ? (el.text || '').trim() : '';
    };
    out.title = pick('title');
    out.creator = pick('creator');
    out.subject = pick('subject');
    out.description = pick('description');
    out.created = pick('created');
    out.modified = pick('modified');
    return out;
  }

  /**
   * 解析 DOCX 字节流，输出文档模型。
   * @param {Uint8Array} bytes
   * @returns {{blocks, meta, rels, media, styles, numbering}}
   */
  function parseDocx(bytes) {
    const zip = Z.openZip(bytes);

    const docXml = zip.readText('word/document.xml');
    if (!docXml) {
      throw new Error('不是有效的 DOCX 文件：缺少 word/document.xml');
    }

    const styles = parseStyles(zip.readTextOr('word/styles.xml'));
    const numbering = parseNumbering(zip.readTextOr('word/numbering.xml'));
    const theme = parseTheme(zip.readTextOr('word/theme/theme1.xml'));
    const rels = parseRels(zip.readTextOr('word/_rels/document.xml.rels'));
    const meta = parseCoreProps(zip.readTextOr('docProps/core.xml'));

    const ctx = { styles: styles, numbering: numbering, theme: theme, rels: rels };

    const root = Z.parseXml(docXml);
    const body = descendants(root, 'body')[0];
    if (!body) throw new Error('DOCX 内容为空或已损坏');

    const blocks = [];
    const counter = Object.create(null);
    let pendingBreak = false;

    const bodyKids = body.children || [];
    for (let i = 0; i < bodyKids.length; i++) {
      const k = bodyKids[i];
      const ln = Z.localName(k.name);

      if (ln === 'p') {
        const para = parseParagraph(k, ctx);
        const list = listInfo(para, ctx, counter);
        para.tag = paragraphTag(para, ctx);
        para.list = list;
        if (pendingBreak) {
          para.pageBreakBefore = true;
          pendingBreak = false;
        }
        blocks.push(para);
      } else if (ln === 'tbl') {
        blocks.push(parseTable(k, ctx));
      } else if (ln === 'sectPr') {
        // 节属性：记录页面尺寸与页边距
        const pgSz = child(k, 'pgSz');
        const pgMar = child(k, 'pgMar');
        const page = {};
        if (pgSz) {
          const w = intAttr(pgSz, 'w', null);
          const h = intAttr(pgSz, 'h', null);
          if (w) page.widthPt = twipToPt(w);
          if (h) page.heightPt = twipToPt(h);
          if (attr(pgSz, 'orient') === 'landscape') page.landscape = true;
        }
        if (pgMar) {
          page.marginTopPt = twipToPt(intAttr(pgMar, 'top', 1440));
          page.marginBottomPt = twipToPt(intAttr(pgMar, 'bottom', 1440));
          page.marginLeftPt = twipToPt(intAttr(pgMar, 'left', 1800));
          page.marginRightPt = twipToPt(intAttr(pgMar, 'right', 1800));
        }
        ctx.page = page;
      }
    }

    // 收集媒体文件
    const media = [];
    zip.entries.forEach(function (e) {
      if (e.name.indexOf('word/media/') !== 0) return;
      media.push({ name: e.name, bytes: zip.read(e.name) });
    });

    return {
      blocks: blocks,
      meta: meta,
      page: ctx.page || null,
      rels: rels,
      styles: styles,
      numbering: numbering,
      media: media,
      zip: zip
    };
  }

  global.DocxCore = {
    parseDocx: parseDocx,
    parseStyles: parseStyles,
    parseNumbering: parseNumbering,
    parseRels: parseRels,
    parseCoreProps: parseCoreProps,
    parseParagraph: parseParagraph,
    parseTable: parseTable,
    listInfo: listInfo,
    paragraphTag: paragraphTag,
    twipToPt: twipToPt,
    emuToPx: emuToPx,
    numToText: numToText
  };
})(typeof window !== 'undefined' ? window : globalThis);
