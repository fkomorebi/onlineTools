/* ============================================
   Office 文档转 PDF（页面）
   —— 拖入 .docx / .xlsx / .pptx → 本地解析 → 预览 → 浏览器「另存为 PDF」
   —— 全程本地完成，文档不会上传
   ============================================ */
(function (global) {
  'use strict';

  const { el, formatBytes, escapeHtml } = global.U;
  const Core = global.OfficeCore;

  /** 当前预览的文件 */
  let current = null;

  /** 打印用的 iframe（承载打印样式，避免污染页面样式） */
  let printFrame = null;

  function $(sel) { return document.querySelector(sel); }

  /**
   * 设置状态条文案。
   */
  function setStatus(msg, kind) {
    const elStatus = $('.status');
    if (!elStatus) return;
    elStatus.className = 'status' + (kind ? ' ' + kind : '');
    if (kind) {
      elStatus.classList.add('show');
      elStatus.textContent = msg;
    } else {
      elStatus.classList.remove('show');
      elStatus.textContent = '';
    }
  }

  /**
   * 渲染工具页。
   */
  function render(root) {
    root.innerHTML = '';

    // ---------- 标题 ----------
    const head = el('div', { class: 'page-head' });
    head.appendChild(el('h1', { text: '📄 Office 文档转 PDF' }));
    head.appendChild(el('p', {
      text: '把 Word / Excel / PowerPoint 文档转成 PDF：保留排版、字体与中文，' +
        '导出后文字仍然可选可搜索 —— 全部在浏览器里完成，文档不会上传。'
    }));
    root.appendChild(head);

    // ---------- 拖放区 ----------
    const dz = el('div', { class: 'dropzone' });
    dz.appendChild(el('div', { class: 'dropzone-icon', text: '📑' }));
    dz.appendChild(el('div', { class: 'dropzone-title', text: '把 Office 文档拖到这里' }));
    dz.appendChild(el('div', {
      class: 'dropzone-hint',
      html: '或 <span class="kbd">点击选择</span> 文件 · 支持 .docx / .xlsx / .pptx · 每次一个'
    }));
    root.appendChild(dz);

    const fileInput = el('input', {
      type: 'file',
      accept: '.docx,.xlsx,.pptx,.docm,.xlsm,.pptm',
      style: 'display:none',
      onchange: function (e) {
        if (e.target.files && e.target.files[0]) handleFile(e.target.files[0]);
        fileInput.value = '';
      }
    });
    root.appendChild(fileInput);

    // ---------- 工具栏 ----------
    const toolbar = el('div', { class: 'toolbar' });
    toolbar.appendChild(el('button', {
      class: 'btn btn-primary',
      id: 'of-export-btn',
      text: '导出 PDF',
      disabled: 'disabled',
      onclick: exportPdf
    }));
    toolbar.appendChild(el('button', {
      class: 'btn',
      id: 'of-copy-btn',
      text: '复制 HTML',
      disabled: 'disabled',
      onclick: copyHtml
    }));
    toolbar.appendChild(el('button', {
      class: 'btn btn-danger',
      text: '关闭预览',
      onclick: closePreview
    }));
    toolbar.appendChild(el('span', { class: 'spacer' }));
    toolbar.appendChild(el('div', { class: 'status' }));
    root.appendChild(toolbar);

    // ---------- 预览区 ----------
    const previewCard = el('div', { class: 'card', id: 'of-preview-card', style: 'display:none' });
    previewCard.appendChild(el('div', { class: 'card-title', text: '预览' }));

    const stats = el('div', { class: 'stats', id: 'of-summary' });
    previewCard.appendChild(stats);

    const frameWrap = el('div', { class: 'of-frame-wrap', id: 'of-frame-wrap' });
    const frame = el('iframe', {
      class: 'of-frame',
      id: 'of-frame',
      title: '文档预览'
    });
    frameWrap.appendChild(frame);
    previewCard.appendChild(frameWrap);
    root.appendChild(previewCard);

    // ---------- 使用说明 ----------
    const tipCard = el('div', { class: 'card' });
    tipCard.appendChild(el('div', { class: 'card-title', text: '导出说明' }));
    const body = el('div', { class: 'prose' });
    body.appendChild(el('p', {
      text: '点击「导出 PDF」后会打开浏览器打印窗口，在目标位置选择「另存为 PDF」即可。' +
        '这样导出的 PDF 是矢量文字，可以选中、搜索和复制，中文也不会乱码。'
    }));
    body.appendChild(el('p', {
      text: '提示：若想只导出部分页面，可在打印窗口里调整「页码范围」；' +
        'Excel 默认按横向排版，打印时建议关闭「页眉和页脚」以免出现多余内容。'
    }));
    const warn = el('p', { class: 'hint' });
    warn.appendChild(el('span', { text: '注意：旧版 .doc / .xls / .ppt 是二进制格式，无法直接解析，' }));
    warn.appendChild(el('span', { text: '请先用 Office 或 WPS 另存为 .docx / .xlsx / .pptx。' }));
    body.appendChild(warn);
    tipCard.appendChild(body);
    root.appendChild(tipCard);

    // ---------- 事件 ----------
    dz.addEventListener('click', function () { fileInput.click(); });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) {
        e.preventDefault();
        dz.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) {
        e.preventDefault();
        dz.classList.remove('dragover');
      });
    });
    dz.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFile(e.dataTransfer.files[0]);
      }
    });

    // 离开页面时清理打印 iframe
    window.addEventListener('beforeunload', disposeFrame);
  }

  /**
   * 处理选中的文件。
   */
  async function handleFile(file) {
    setStatus('正在解析…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = Core.parse(bytes, file.name);
      const html = Core.toHtml(parsed, { title: file.name.replace(/\.[^.]+$/, '') });

      current = {
        name: file.name,
        size: file.size,
        kind: parsed.kind,
        typeName: parsed.typeName,
        parsed: parsed,
        html: html
      };

      showPreview();
      setStatus('解析完成，可以导出 PDF', 'ok');
    } catch (err) {
      current = null;
      closePreview();
      setStatus('解析失败：' + (err && err.message ? err.message : String(err)), 'err');
    }
  }

  /**
   * 显示预览。
   */
  function showPreview() {
    const card = document.getElementById('of-preview-card');
    const frame = document.getElementById('of-frame');
    if (!card || !frame) return;

    card.style.display = '';
    frame.srcdoc = current.html;

    // 统计信息
    const stats = document.getElementById('of-summary');
    if (stats) {
      stats.innerHTML = '';
      stats.appendChild(stat('文件名', current.name));
      stats.appendChild(stat('类型', current.typeName));
      stats.appendChild(stat('大小', formatBytes(current.size)));
      stats.appendChild(stat('内容', describeContent(current.parsed)));
    }

    document.getElementById('of-export-btn').removeAttribute('disabled');
    document.getElementById('of-copy-btn').removeAttribute('disabled');
  }

  /**
   * 关闭预览。
   */
  function closePreview() {
    const card = document.getElementById('of-preview-card');
    if (card) card.style.display = 'none';
    const frame = document.getElementById('of-frame');
    if (frame) frame.srcdoc = '';
    const btn = document.getElementById('of-export-btn');
    if (btn) btn.setAttribute('disabled', 'disabled');
    const btn2 = document.getElementById('of-copy-btn');
    if (btn2) btn2.setAttribute('disabled', 'disabled');
    current = null;
  }

  /**
   * 统计卡片里的一项。
   */
  function stat(label, value) {
    const box = el('div', { class: 'stat' });
    box.appendChild(el('div', { class: 'stat-value', text: String(value) }));
    box.appendChild(el('div', { class: 'stat-label', text: label }));
    return box;
  }

  /**
   * 描述文档内容（页数 / 幻灯片数等）。
   */
  function describeContent(parsed) {
    if (parsed.kind === 'docx') {
      const blocks = parsed.doc.blocks || [];
      let paras = 0;
      let tables = 0;
      blocks.forEach(function (b) {
        if (b.kind === 'table') tables++;
        else paras++;
      });
      const imgs = (parsed.doc.media || []).length;
      const bits = [paras + ' 段落'];
      if (tables) bits.push(tables + ' 个表格');
      if (imgs) bits.push(imgs + ' 张图片');
      return bits.join(' · ');
    }
    if (parsed.kind === 'xlsx') {
      const sheets = parsed.doc.sheets || [];
      const cells = sheets.reduce(function (n, s) {
        return n + (s.rows || []).reduce(function (m, r) {
          return m + (r ? r.cells.length : 0);
        }, 0);
      }, 0);
      return sheets.length + ' 个工作表 · ' + cells + ' 个单元格';
    }
    const slides = (parsed.doc.slides || []).length;
    return slides + ' 张幻灯片';
  }

  /**
   * 导出 PDF：把生成的 HTML 放进隐藏 iframe，然后调用打印。
   */
  function exportPdf() {
    if (!current) {
      setStatus('请先选择一个文档', 'err');
      return;
    }

    // 打印时隐藏预览 iframe，避免重复内容
    const previewFrame = document.getElementById('of-frame');
    if (previewFrame) previewFrame.style.display = 'none';

    const frame = ensureFrame();
    frame.srcdoc = current.html;

    const cleanup = function () {
      if (previewFrame) previewFrame.style.display = '';
      setStatus('已打开打印窗口，选择「另存为 PDF」', 'ok');
    };

    // 等 iframe 加载完成再打印
    frame.onload = function () {
      // 给浏览器一点时间排版
      setTimeout(function () {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch (e) {
          setStatus('无法唤起打印窗口，请允许弹出窗口后重试', 'err');
        }
        cleanup();
      }, 300);
    };
  }

  /**
   * 获取（必要时创建）打印用 iframe。
   */
  function ensureFrame() {
    if (printFrame && printFrame.isConnected) return printFrame;

    printFrame = document.createElement('iframe');
    printFrame.className = 'of-print-frame';
    printFrame.setAttribute('aria-hidden', 'true');
    document.body.appendChild(printFrame);
    return printFrame;
  }

  /**
   * 清理打印 iframe。
   */
  function disposeFrame() {
    if (printFrame && printFrame.isConnected) {
      printFrame.remove();
    }
    printFrame = null;
  }

  /**
   * 复制生成的 HTML。
   */
  async function copyHtml() {
    if (!current) {
      setStatus('请先选择一个文档', 'err');
      return;
    }
    try {
      await navigator.clipboard.writeText(current.html);
      setStatus('HTML 已复制到剪贴板', 'ok');
    } catch (e) {
      setStatus('复制失败：' + (e && e.message ? e.message : String(e)), 'err');
    }
  }

  global.OfficeDocTool = {
    render: render
  };
})(typeof window !== 'undefined' ? window : globalThis);
