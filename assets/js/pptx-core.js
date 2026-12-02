/* ============================================
   PPTX 解析核心
   —— 解析 ppt/slides/*.xml，输出每页幻灯片的文本框与图片
   —— 纯计算，无 DOM 依赖
   ============================================ */
(function (global) {
  'use strict';

  const Z = global.ZipCore;

  function ln(node) { return Z.localName(node.name); }

  function child(node, name) {
    if (!node) return null;
    const kids = node.children || [];
    for (let i = 0; i < kids.length; i++) {
      if (ln(kids[i]) === name) return kids[i];
    }
    return null;
  }

  function children(node, name) {
    if (!node) return [];
    const kids = node.children || [];
    const out = [];
    for (let i = 0; i < kids.length; i++) {
      if (ln(kids[i]) === name) out.push(kids[i]);
    }
    return out;
  }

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

  function attr(node, name) {
    if (!node || !node.attrs) return null;
    const keys = Object.keys(node.attrs);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === name || Z.localName(k) === name) return node.attrs[k];
    }
    return null;
  }

  /** EMU → px */
  function emuToPx(v) {
    if (v === null || v === undefined) return null;
    return v / 9525;
  }

  /** EMU → pt */
  function emuToPt(v) {
    if (v === null || v === undefined) return null;
    return v / 12700;
  }

  /**
   * 解析 a:rPr（run 属性）。
   */
  function parseRPr(rPr) {
    const fmt = {};
    if (!rPr) return fmt;
    const kids = rPr.children || [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const l = ln(k);
      if (l === 'b') fmt.bold = attr(k, 'val') !== '0';
      else if (l === 'i') fmt.italic = attr(k, 'val') !== '0';
      else if (l === 'u') fmt.underline = attr(k, 'val') && attr(k, 'val') !== 'none';
      else if (l === 'strike') fmt.strike = attr(k, 'val') !== '0';
      else if (l === 'sz') fmt.size = parseInt(attr(k, 'val') || '1800', 10) / 100;
      else if (l === 'spc') fmt.spacing = parseInt(attr(k, 'val') || '0', 10) / 100;
      else if (l === 'baseline') fmt.baseline = parseInt(attr(k, 'val') || '0', 10) / 1000;
      else if (l === 'solidFill') {
        const srgb = child(k, 'srgbClr');
        if (srgb) {
          const v = attr(srgb, 'val');
          if (v) fmt.color = '#' + String(v).replace(/^#/, '');
        } else {
          const scheme = child(k, 'schemeClr');
          if (scheme) fmt.schemeColor = attr(scheme, 'val');
        }
      }
    }
    return fmt;
  }

  /**
   * 解析 a:pPr（段落属性）。
   */
  function parsePPr(pPr) {
    const fmt = {};
    if (!pPr) return fmt;
    const kids = pPr.children || [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const l = ln(k);
      if (l === 'algn') fmt.align = attr(k, 'val');
      else if (l === 'lvl') fmt.level = parseInt(attr(k, 'val') || '0', 10);
      else if (l === 'marL') fmt.marginLeft = emuToPt(parseInt(attr(k, 'val') || '0', 10));
      else if (l === 'indent') fmt.indent = emuToPt(parseInt(attr(k, 'val') || '0', 10));
      else if (l === 'buNone') fmt.noBullet = true;
      else if (l === 'buChar') {
        fmt.bullet = attr(k, 'char') || '•';
        const bf = child(k, 'buFont');
        if (bf) fmt.bulletFont = attr(bf, 'typeface');
      }
      else if (l === 'buAutoNum') fmt.bullet = attr(k, 'type') || 'arabicPeriod';
    }
    return fmt;
  }

  /**
   * 解析关系表里的 Target → 包内绝对路径。
   * 目标可能是 "slideLayouts/slideLayout1.xml"（相对 ppt/）或 "../slideLayouts/…"（相对当前部件目录）。
   * @param {string} target 原始 Target
   * @param {string} baseDir 当前部件所在目录，如 'ppt/slides'
   */
  function resolveTarget(target, baseDir) {
    if (!target) return null;
    if (/^[a-z]+:\/\//i.test(target)) return null; // 外部链接
    const absolute = String(target).charAt(0) === '/';
    const segs = (absolute ? [] : (baseDir || '').split('/')).filter(Boolean);
    const parts = String(target).replace(/^\//, '').split('/');
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      if (seg === '.' || seg === '') continue;
      if (seg === '..') { segs.pop(); continue; }
      segs.push(seg);
    }
    return segs.join('/');
  }

  /**
   * 占位符类型别名 → 统一类型。
   * ctrTitle/subTitle 与 title/body 在版式里可能命名不同，统一归一化。
   */
  const PH_ALIAS = {
    ctrtitle: 'title',
    subtitle: 'subTitle',
    title: 'title',
    body: 'body',
    obj: 'body',
    text: 'body',
    pic: 'picture',
    chart: 'chart',
    tbl: 'table',
    dt: 'dt',
    ftr: 'ftr',
    sldnum: 'sldNum'
  };

  /** 归一化占位符类型 */
  function normPhType(type) {
    if (!type) return null;
    return PH_ALIAS[String(type).toLowerCase()] || type;
  }

  /**
   * 解析 slideLayout：占位符 → 位置/尺寸。
   * 占位符在幻灯片里通常没有自己的 xfrm，位置继承自版式。
   * @returns {object} key: ph type + idx（如 'title'、'body1'）→ {x,y,w,h,idx,type}
   */
  function parseLayout(xml) {
    const map = Object.create(null);
    if (!xml) return map;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return map;
    }
    const spTree = descendants(root, 'spTree')[0];
    if (!spTree) return map;

    children(spTree, 'sp').forEach(function (n) {
      const nvPr = descendants(n, 'nvSpPr')[0];
      const nv = nvPr ? descendants(nvPr, 'cNvPr')[0] : null;
      const ph = nvPr ? descendants(nvPr, 'ph')[0] : null;
      const rawType = ph ? (attr(ph, 'type') || 'body') : null;
      if (!rawType) return;
      const type = normPhType(rawType);
      const idx = ph ? (attr(ph, 'idx') || '0') : '0';

      const entry = { type: type, rawType: rawType, idx: idx };
      const xfrm = descendants(n, 'xfrm')[0];
      if (xfrm) {
        const off = child(xfrm, 'off');
        const ext = child(xfrm, 'ext');
        if (off) {
          entry.x = emuToPx(parseInt(attr(off, 'x') || '0', 10));
          entry.y = emuToPx(parseInt(attr(off, 'y') || '0', 10));
        }
        if (ext) {
          entry.w = emuToPx(parseInt(attr(ext, 'cx') || '0', 10));
          entry.h = emuToPx(parseInt(attr(ext, 'cy') || '0', 10));
        }
      }
      map[type] = entry;
      map[type + idx] = entry;
      if (nv && attr(nv, 'name')) entry.name = attr(nv, 'name');
    });

    return map;
  }

  /**
   * 解析 shape 里的占位符信息。
   */
  function placeholderOf(node) {
    const nvPr = descendants(node, 'nvSpPr')[0];
    if (!nvPr) return null;
    const ph = descendants(nvPr, 'ph')[0];
    if (!ph) return null;
    const rawType = attr(ph, 'type') || 'body';
    return {
      type: normPhType(rawType),
      rawType: rawType,
      idx: attr(ph, 'idx') || '0'
    };
  }

  /**
   * 解析 a:p（文本段落）→ { runs, text, fmt, bullet }。
   */
  function parseParagraph(p) {
    const pPr = child(p, 'pPr');
    const fmt = parsePPr(pPr);
    const runs = [];
    let text = '';
    const kids = p.children || [];

    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const l = ln(k);
      if (l === 'r') {
        const rPr = child(k, 'rPr');
        const t = child(k, 't');
        const s = t ? (t.text || '') : '';
        if (s) {
          text += s;
          runs.push({ text: s, fmt: parseRPr(rPr) });
        }
      } else if (l === 'br') {
        text += '\n';
        runs.push({ text: '\n', fmt: {} });
      } else if (l === 'fld') {
        const t = child(k, 't');
        const s = t ? (t.text || '') : '';
        if (s) {
          text += s;
          runs.push({ text: s, fmt: {} });
        }
      }
    }

    return { runs: runs, text: text, fmt: fmt };
  }

  /**
   * 解析 spTree 里的一个形状（sp / pic / graphicFrame）。
   */
  function parseShape(node, ctx) {
    const shape = {
      type: 'shape',
      name: '',
      text: '',
      paragraphs: [],
      x: null, y: null, w: null, h: null,
      fill: null,
      line: null,
      images: []
    };

    // 位置：xfrm（a:off x,y + a:ext cx,cy）
    const xfrm = descendants(node, 'xfrm')[0];
    if (xfrm) {
      const off = child(xfrm, 'off');
      const ext = child(xfrm, 'ext');
      if (off) {
        shape.x = emuToPx(parseInt(attr(off, 'x') || '0', 10));
        shape.y = emuToPx(parseInt(attr(off, 'y') || '0', 10));
      }
      if (ext) {
        shape.w = emuToPx(parseInt(attr(ext, 'cx') || '0', 10));
        shape.h = emuToPx(parseInt(attr(ext, 'cy') || '0', 10));
      }
    }

    // 占位符：位置可能继承自版式，版式又可能继承自母版
    const ph = placeholderOf(node);
    if (ph) {
      shape.placeholder = ph;
      shape.phType = ph.type;
      shape.phIdx = ph.idx;
      if (ctx.layout) {
        const inherited = ctx.layout[ph.type + ph.idx] || ctx.layout[ph.type];
        if (inherited) {
          if (shape.x === null || shape.x === undefined) shape.x = inherited.x;
          if (shape.y === null || shape.y === undefined) shape.y = inherited.y;
          if (shape.w === null || shape.w === undefined) shape.w = inherited.w;
          if (shape.h === null || shape.h === undefined) shape.h = inherited.h;
        }
      }
    }

    // 名称
    const nv = descendants(node, 'cNvPr')[0];
    if (nv) shape.name = attr(nv, 'name') || '';

    // 几何类型
    const prst = descendants(node, 'prstGeom')[0];
    if (prst) shape.geom = attr(prst, 'prst') || '';

    // 填充色
    const spPr = descendants(node, 'spPr')[0] || descendants(node, 'grpSpPr')[0];
    if (spPr) {
      const fill = child(spPr, 'solidFill');
      if (fill) {
        const srgb = child(fill, 'srgbClr');
        if (srgb) shape.fill = '#' + String(attr(srgb, 'val') || '').replace(/^#/, '');
        else {
          const scheme = child(fill, 'schemeClr');
          if (scheme) shape.schemeFill = attr(scheme, 'val');
        }
      }
      const noFill = child(spPr, 'noFill');
      if (noFill) shape.noFill = true;
      const lnEl = child(spPr, 'ln');
      if (lnEl) {
        const lnFill = child(lnEl, 'solidFill');
        if (lnFill) {
          const srgb = child(lnFill, 'srgbClr');
          if (srgb) shape.line = '#' + String(attr(srgb, 'val') || '').replace(/^#/, '');
        }
        const w = attr(lnEl, 'w');
        if (w) shape.lineWidth = emuToPt(parseInt(w, 10));
      }
    }

    // 文本
    const txBody = descendants(node, 'txBody')[0];
    if (txBody) {
      const bodyPr = child(txBody, 'bodyPr');
      if (bodyPr) {
        shape.anchor = attr(bodyPr, 'anchor');
        const ins = {
          l: attr(bodyPr, 'lIns'), t: attr(bodyPr, 'tIns'),
          r: attr(bodyPr, 'rIns'), b: attr(bodyPr, 'bIns')
        };
        if (ins.l || ins.t || ins.r || ins.b) shape.inset = ins;
      }
      children(txBody, 'p').forEach(function (p) {
        const para = parseParagraph(p);
        shape.paragraphs.push(para);
        shape.text += (shape.text ? '\n' : '') + para.text;
      });
    }

    // 图片（pic）
    const blip = descendants(node, 'blip')[0];
    if (blip) {
      const rid = attr(blip, 'embed') || attr(blip, 'link');
      if (rid) {
        shape.type = 'picture';
        shape.images.push({ relId: rid });
        const img = descendants(node, 'blipFill')[0];
        if (img) {
          const stretch = child(img, 'stretch');
          if (stretch) shape.stretch = true;
          const srcRect = child(img, 'srcRect');
          if (srcRect) shape.crop = attr(srcRect, 'l') || attr(srcRect, 't') || attr(srcRect, 'r') || attr(srcRect, 'b');
        }
      }
    }

    // 表格（graphicFrame → a:tbl）
    const tbl = descendants(node, 'tbl')[0];
    if (tbl) {
      shape.type = 'table';
      shape.table = parseGraphicTable(tbl);
    }

    // 图表占位（不渲染）
    const chart = descendants(node, 'chart')[0];
    if (chart) shape.type = 'chart';

    return shape;
  }

  /**
   * 解析 graphicFrame 里的表格。
   */
  function parseGraphicTable(tbl) {
    const grid = [];
    const gridCols = descendants(tbl, 'gridCol');
    gridCols.forEach(function (gc) {
      const w = parseInt(attr(gc, 'w') || '0', 10);
      grid.push(emuToPx(w));
    });

    const rows = [];
    descendants(tbl, 'tr').forEach(function (tr) {
      const cells = [];
      children(tr, 'tc').forEach(function (tc) {
        const paras = [];
        descendants(tc, 'p').forEach(function (p) {
          paras.push(parseParagraph(p));
        });
        cells.push({ paragraphs: paras, text: paras.map(function (p) { return p.text; }).join('\n') });
      });
      rows.push({ cells: cells });
    });

    return { grid: grid, rows: rows };
  }

  /**
   * 解析 ppt/_rels/slideN.xml.rels：rId → 图片路径。
   */
  function parseSlideRels(xml) {
    const rels = Object.create(null);
    if (!xml) return rels;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return rels;
    }
    descendants(root, 'Relationship').forEach(function (r) {
      const id = attr(r, 'Id');
      const target = attr(r, 'Target');
      if (id && target) rels[id] = target;
    });
    return rels;
  }

  /**
   * 解析 presentation.xml：幻灯片尺寸与顺序。
   */
  function parsePresentation(xml) {
    const out = { width: null, height: null, slideIds: [] };
    if (!xml) return out;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return out;
    }
    const sz = descendants(root, 'sldSz')[0];
    if (sz) {
      out.width = emuToPx(parseInt(attr(sz, 'cx') || '0', 10));
      out.height = emuToPx(parseInt(attr(sz, 'cy') || '0', 10));
    }
    descendants(root, 'sldId').forEach(function (sld) {
      const rid = attr(sld, 'id');
      if (rid) out.slideIds.push(rid);
    });
    return out;
  }

  /**
   * 解析 presentation.xml.rels：rId → slide 路径。
   */
  function parsePresentationRels(xml) {
    const rels = Object.create(null);
    if (!xml) return rels;
    let root;
    try {
      root = Z.parseXml(xml);
    } catch (e) {
      return rels;
    }
    descendants(root, 'Relationship').forEach(function (r) {
      const id = attr(r, 'Id');
      const target = attr(r, 'Target');
      if (id && target) rels[id] = target;
    });
    return rels;
  }

  /**
   * 解析 PPTX 字节流。
   */
  function parsePptx(bytes) {
    const zip = Z.openZip(bytes);

    const presXml = zip.readTextOr('ppt/presentation.xml');
    if (!presXml) {
      throw new Error('不是有效的 PPTX 文件：缺少 ppt/presentation.xml');
    }

    const pres = parsePresentation(presXml);
    const presRels = parsePresentationRels(zip.readTextOr('ppt/_rels/presentation.xml.rels'));

    // 幻灯片路径列表（按 presentation.xml 中的顺序）
    let paths = [];
    pres.slideIds.forEach(function (rid) {
      const target = presRels[rid];
      if (!target) return;
      const p = resolveTarget(target, 'ppt');
      if (p) paths.push(p);
    });
    if (!paths.length) {
      paths = zip.list('ppt/slides/slide').filter(function (p) { return /\.xml$/.test(p); })
        .sort(function (a, b) {
          const na = parseInt(/slide(\d+)\.xml/.exec(a)[1], 10);
          const nb = parseInt(/slide(\d+)\.xml/.exec(b)[1], 10);
          return na - nb;
        });
    }

    const slides = [];
    paths.forEach(function (path, i) {
      const xml = zip.readTextOr(path);
      if (!xml) return;
      const root = Z.parseXml(xml);

      // 该页自己的关系表
      const relPath = path.replace(/([^/]+)$/, '_rels/$1.rels');
      const rels = parseSlideRels(zip.readTextOr(relPath));

      // 版式（占位符几何的来源）；版式缺坐标时再回落到母版
      let layout = null;
      for (let rid in rels) {
        if (!/slideLayout/i.test(rels[rid])) continue;
        const lp = resolveTarget(rels[rid], 'ppt/slides');
        if (!lp) continue;
        layout = parseLayout(zip.readTextOr(lp));

        // 母版
        let master = null;
        const layoutRelPath = lp.replace(/([^/]+)$/, '_rels/$1.rels');
        const layoutRels = parseSlideRels(zip.readTextOr(layoutRelPath));
        for (let lrid in layoutRels) {
          if (!/slideMaster/i.test(layoutRels[lrid])) continue;
          const mp = resolveTarget(layoutRels[lrid], lp.replace(/\/[^/]+$/, ''));
          if (!mp) continue;
          master = parseLayout(zip.readTextOr(mp));
          break;
        }
        if (master) {
          // 母版补齐版式中缺失的坐标
          for (let k in layout) {
            const entry = layout[k];
            const mEntry = master[entry.type + entry.idx] || master[entry.type];
            if (!mEntry) continue;
            if (entry.x === undefined || entry.x === null) entry.x = mEntry.x;
            if (entry.y === undefined || entry.y === null) entry.y = mEntry.y;
            if (entry.w === undefined || entry.w === null) entry.w = mEntry.w;
            if (entry.h === undefined || entry.h === null) entry.h = mEntry.h;
          }
        }
        break;
      }

      const ctx = { rels: rels, layout: layout };
      const spTree = descendants(root, 'spTree')[0];
      const shapes = [];
      if (spTree) {
        children(spTree, 'sp').forEach(function (n) { shapes.push(parseShape(n, ctx)); });
        children(spTree, 'pic').forEach(function (n) { shapes.push(parseShape(n, ctx)); });
        children(spTree, 'graphicFrame').forEach(function (n) { shapes.push(parseShape(n, ctx)); });
        children(spTree, 'grpSp').forEach(function (n) {
          const g = parseShape(n, ctx);
          // 组内子形状
          descendants(n, 'sp').forEach(function (s) { shapes.push(parseShape(s, ctx)); });
          descendants(n, 'pic').forEach(function (s) { shapes.push(parseShape(s, ctx)); });
          if (!g.text && g.images.length === 0) shapes.push(g);
        });
      }

      slides.push({
        index: i,
        path: path,
        shapes: shapes,
        rels: rels
      });
    });

    // 主题色
    const theme = Object.create(null);
    const themeXml = zip.readTextOr('ppt/theme/theme1.xml');
    if (themeXml) {
      try {
        const troot = Z.parseXml(themeXml);
        const scheme = descendants(troot, 'clrScheme')[0];
        if (scheme) {
          const order = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3',
            'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
          const elems = children(scheme);
          order.forEach(function (name, idx) {
            const el = elems[idx];
            if (!el) return;
            const srgb = child(el, 'srgbClr');
            if (srgb) theme[name] = '#' + String(attr(srgb, 'val') || '').replace(/^#/, '');
          });
        }
      } catch (e) { /* 忽略主题解析失败 */ }
    }

    return {
      slides: slides,
      width: pres.width || 960,
      height: pres.height || 540,
      theme: theme
    };
  }

  global.PptxCore = {
    parsePptx: parsePptx,
    parseShape: parseShape,
    parseParagraph: parseParagraph,
    parsePresentation: parsePresentation,
    parseLayout: parseLayout,
    emuToPx: emuToPx,
    emuToPt: emuToPt
  };
})(typeof window !== 'undefined' ? window : globalThis);
