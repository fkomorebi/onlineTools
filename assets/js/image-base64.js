/* ============================================
   图片 ⇄ Base64 转换工具 —— 页面
   ============================================ */
(function (global) {
  'use strict';

  const { el, formatBytes, downloadBlob, copyText, readFileAsArrayBuffer, naturalSort } = global.U;
  const Core = global.ImageBase64Core;

  function render(root) {
    root.innerHTML = '';

    const head = el('div', { class: 'page-head' });
    head.appendChild(el('h1', { text: '图片 ⇄ Base64' }));
    head.appendChild(el('p', { text: '把图片转成 Base64 / Data URL 字符串，或把 Base64 还原成图片文件。全部在本机处理，图片不会上传。' }));
    root.appendChild(head);

    /* ================= 标签页 ================= */
    const tabs = el('div', { class: 'tabs', id: 'b64-tabs' });
    const tabTo = el('button', { class: 'tab active', text: '图片 → Base64', onclick: function () { switchTab('to'); } });
    const tabFrom = el('button', { class: 'tab', text: 'Base64 → 图片', onclick: function () { switchTab('from'); } });
    tabs.appendChild(tabTo);
    tabs.appendChild(tabFrom);
    root.appendChild(tabs);

    /* ================= 图片 → Base64 ================= */
    const toPanel = el('div', { id: 'b64-panel-to' });

    const dz = el('div', { class: 'dropzone', id: 'b64-drop' }, [
      el('div', { class: 'dropzone-icon', text: '🖼️' }),
      el('div', { class: 'dropzone-title', text: '点击选择图片，或将文件拖到这里' }),
      el('div', { class: 'dropzone-hint', html: '支持 PNG / JPG / WebP / GIF / BMP / AVIF / SVG · <b>可多选</b>' })
    ]);
    const fileInput = el('input', {
      type: 'file', accept: 'image/*', multiple: 'multiple',
      style: 'display:none', id: 'b64-file',
      onchange: function (e) { addFiles(e.target.files); }
    });
    toPanel.appendChild(dz);
    toPanel.appendChild(fileInput);

    const toCard = el('div', { class: 'card' });
    toCard.appendChild(el('div', { class: 'card-title', text: '输出格式' }));
    const toGrid = el('div', { class: 'grid-2' });

    const fmtField = el('div', { class: 'field' });
    fmtField.appendChild(el('label', { class: 'field-label', text: '输出内容' }));
    const fmtSel = el('select', { id: 'b64-format' });
    fmtSel.appendChild(el('option', { value: 'dataurl', text: '完整 Data URL（推荐）' }));
    fmtSel.appendChild(el('option', { value: 'base64', text: '仅 Base64（不含前缀）' }));
    fmtSel.appendChild(el('option', { value: 'css', text: 'CSS background 片段' }));
    fmtSel.appendChild(el('option', { value: 'html', text: 'HTML <img> 片段' }));
    fmtField.appendChild(fmtSel);
    toGrid.appendChild(fmtField);

    const nameField = el('div', { class: 'field' });
    nameField.appendChild(el('label', { class: 'field-label', text: '文件名（生成 CSS / HTML 片段时使用）' }));
    const nameInput = el('input', { type: 'text', id: 'b64-filename', placeholder: '图片.png', style: 'max-width:260px' });
    nameField.appendChild(nameInput);
    nameField.appendChild(el('p', { class: 'hint', text: '留空则使用列表中的原始文件名。' }));
    toGrid.appendChild(nameField);

    toCard.appendChild(toGrid);
    toPanel.appendChild(toCard);

    const toActions = el('div', { class: 'toolbar' });
    const btnEncode = el('button', { class: 'btn btn-primary', text: '转换为 Base64', onclick: encodeAll });
    const btnCopyAll = el('button', { class: 'btn', text: '复制全部', onclick: copyAll, disabled: 'disabled' });
    const btnClear = el('button', { class: 'btn btn-danger', text: '清空列表', onclick: clearAll });
    toActions.appendChild(btnEncode);
    toActions.appendChild(btnCopyAll);
    toActions.appendChild(btnClear);
    toActions.appendChild(el('span', { class: 'spacer' }));
    const toStatus = el('div', { class: 'status' });
    toActions.appendChild(toStatus);
    toPanel.appendChild(toActions);

    const toListCard = el('div', { class: 'card', id: 'b64-list-card' });
    toListCard.style.display = 'none';
    toListCard.appendChild(el('div', { class: 'card-title', text: '转换结果' }));
    const toStats = el('div', { class: 'stats', id: 'b64-stats' });
    toListCard.appendChild(toStats);
    const toList = el('div', { class: 'file-list', id: 'b64-list' });
    toListCard.appendChild(toList);
    toPanel.appendChild(toListCard);

    root.appendChild(toPanel);

    /* ================= Base64 → 图片 ================= */
    const fromPanel = el('div', { id: 'b64-panel-from', style: 'display:none' });

    const fromCard = el('div', { class: 'card' });
    fromCard.appendChild(el('div', { class: 'card-title', text: 'Base64 内容' }));
    const fromInput = el('textarea', {
      class: 'editor', id: 'b64-input', spellcheck: 'false',
      placeholder: 'data:image/png;base64,iVBORw0KGgo... 或直接粘贴 iVBORw0KGgo...'
    });
    fromCard.appendChild(fromInput);
    fromCard.appendChild(el('p', { class: 'hint', text: '支持完整 Data URL、纯 Base64 字符串；换行与空格会被自动忽略。' }));

    const fromToolbar = el('div', { class: 'toolbar', style: 'margin-top:12px' });
    const btnDecode = el('button', { class: 'btn btn-primary', text: '解码为图片', onclick: decodeOne });
    fromToolbar.appendChild(btnDecode);
    fromToolbar.appendChild(el('button', { class: 'btn btn-sm', text: '载入示例', onclick: loadSample }));
    fromToolbar.appendChild(el('button', { class: 'btn btn-sm', text: '清空', onclick: function () { fromInput.value = ''; setFromStatus('', null); } }));
    fromToolbar.appendChild(el('span', { class: 'spacer' }));
    const fromStatus = el('div', { class: 'status' });
    fromToolbar.appendChild(fromStatus);
    fromCard.appendChild(fromToolbar);
    fromPanel.appendChild(fromCard);

    const previewCard = el('div', { class: 'card', id: 'b64-preview-card', style: 'display:none' });
    previewCard.appendChild(el('div', { class: 'card-title', text: '预览' }));
    const previewStats = el('div', { class: 'stats', id: 'b64-preview-stats' });
    previewCard.appendChild(previewStats);
    const previewBox = el('div', { style: 'display:flex;gap:18px;align-items:flex-start;flex-wrap:wrap' });
    const previewImg = el('img', {
      id: 'b64-preview-img',
      alt: '预览图片',
      style: 'max-width:100%;max-height:320px;border:1px solid var(--border);border-radius:8px;background:#fff'
    });
    const previewInfo = el('div', { class: 'file-info', style: 'flex:1;min-width:200px' });
    previewBox.appendChild(previewImg);
    previewBox.appendChild(previewInfo);
    previewCard.appendChild(previewBox);

    const previewToolbar = el('div', { class: 'toolbar', style: 'margin-top:12px' });
    previewToolbar.appendChild(el('button', { class: 'btn btn-success', text: '下载图片', onclick: downloadDecoded }));
    previewToolbar.appendChild(el('button', { class: 'btn', text: '复制 Data URL', onclick: copyDecoded }));
    previewCard.appendChild(previewToolbar);
    fromPanel.appendChild(previewCard);

    root.appendChild(fromPanel);

    /* --- 状态数据 --- */
    let items = [];   // { id, file, name, size, mime, base64, dataUrl, outText }
    let decoded = null; // { bytes, mime, size, dataUrl, name }

    /* --- 标签切换 --- */
    function switchTab(which) {
      tabTo.classList.toggle('active', which === 'to');
      tabFrom.classList.toggle('active', which === 'from');
      toPanel.style.display = which === 'to' ? '' : 'none';
      fromPanel.style.display = which === 'from' ? '' : 'none';
    }

    /* --- 图片 → Base64：拖放 --- */
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('dragover'); });
    });
    dz.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });
    dz.addEventListener('click', function () { fileInput.click(); });

    function setToStatus(msg, kind) {
      toStatus.className = 'status' + (kind ? ' ' + kind : '');
      if (kind) { toStatus.classList.add('show'); toStatus.textContent = msg; }
      else { toStatus.classList.remove('show'); toStatus.textContent = ''; }
    }

    function setFromStatus(msg, kind) {
      fromStatus.className = 'status' + (kind ? ' ' + kind : '');
      if (kind) { fromStatus.classList.add('show'); fromStatus.textContent = msg; }
      else { fromStatus.classList.remove('show'); fromStatus.textContent = ''; }
    }

    /* --- 添加文件 --- */
    function addFiles(fileList) {
      const files = Array.prototype.slice.call(fileList || []);
      const valid = files.filter(function (f) { return f.type.indexOf('image/') === 0; });
      if (!valid.length) {
        setToStatus('✗ 请选择图片文件', 'err');
        fileInput.value = '';
        return;
      }
      valid.forEach(function (f) {
        const id = 'b' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        items.push({
          id: id,
          file: f,
          name: f.name,
          size: f.size,
          mime: f.type || '',
          base64: '',
          dataUrl: '',
          outText: ''
        });
      });
      fileInput.value = '';
      renderList();
      setToStatus('✓ 已添加 ' + valid.length + ' 张图片，点击「转换为 Base64」', 'ok');
    }

    function renderList() {
      toList.innerHTML = '';
      toStats.innerHTML = '';
      if (!items.length) { toListCard.style.display = 'none'; btnCopyAll.disabled = true; return; }
      toListCard.style.display = '';

      const total = items.reduce(function (s, i) { return s + i.size; }, 0);
      const done = items.filter(function (i) { return i.base64; });
      const totalBase64 = done.reduce(function (s, i) { return s + i.base64.length; }, 0);

      [['图片数', String(items.length)],
       ['原始体积', formatBytes(total)],
       ['已转换', done.length + ' / ' + items.length],
       ['Base64 长度', done.length ? totalBase64.toLocaleString('zh-CN') : '—']
      ].forEach(function (it) {
        toStats.appendChild(el('div', { class: 'stat' }, [
          el('span', { class: 'stat-value', text: it[1] }),
          el('span', { class: 'stat-label', text: it[0] })
        ]));
      });

      items.slice().sort(function (a, b) { return naturalSort(a.name, b.name); }).forEach(function (it) {
        const row = el('div', { class: 'file-item' });

        const thumb = el('img', { class: 'file-thumb', alt: '' });
        const url = URL.createObjectURL(it.file);
        thumb.src = url;
        thumb.addEventListener('load', function () { URL.revokeObjectURL(url); });

        const info = el('div', { class: 'file-info' });
        info.appendChild(el('div', { class: 'file-name', text: it.name, title: it.name }));
        const meta = el('div', { class: 'file-meta' });
        meta.appendChild(el('span', { text: formatBytes(it.size) }));
        meta.appendChild(el('span', { text: it.mime || '未知类型' }));
        if (it.base64) {
          meta.appendChild(el('span', { class: 'save', text: 'Base64 ' + it.base64.length.toLocaleString('zh-CN') + ' 字符' }));
        } else {
          meta.appendChild(el('span', { text: '待转换', style: 'color:var(--text-faint)' }));
        }
        info.appendChild(meta);

        const right = el('div', { class: 'btn-group' });
        if (it.outText) {
          right.appendChild(el('button', {
            class: 'btn btn-sm', text: '复制',
            onclick: function () { doCopy(it.outText, it.name); }
          }));
          right.appendChild(el('button', {
            class: 'btn btn-sm btn-success', text: '下载 .txt',
            onclick: function () {
              const blob = new Blob([it.outText], { type: 'text/plain;charset=utf-8' });
              downloadBlob(blob, it.name.replace(/\.[^.]+$/, '') + '.base64.txt');
            }
          }));
        }
        right.appendChild(el('button', {
          class: 'file-remove', text: '✕', title: '移除',
          onclick: function () {
            items = items.filter(function (x) { return x.id !== it.id; });
            renderList();
          }
        }));

        row.appendChild(thumb);
        row.appendChild(info);
        row.appendChild(right);
        toList.appendChild(row);
      });

      btnCopyAll.disabled = !items.some(function (i) { return i.outText; });
    }

    function clearAll() {
      items = [];
      renderList();
      setToStatus('', null);
    }

    /* --- 编码 --- */
    function encodeAll() {
      if (!items.length) { setToStatus('✗ 请先添加图片', 'err'); return; }
      const mode = fmtSel.value;
      btnEncode.disabled = true;
      setToStatus('正在转换 0 / ' + items.length + ' …', 'info');

      let done = 0;
      const chain = items.reduce(function (p, it) {
        return p.then(function () {
          return readFileAsArrayBuffer(it.file).then(function (buf) {
            const bytes = new Uint8Array(buf);
            const res = Core.encodeImage(bytes, { mime: it.mime });
            if (!res.ok) throw new Error(res.error);
            it.base64 = res.base64;
            it.dataUrl = res.dataUrl;
            it.mime = res.mime;
            it.outText = composeOutput(it, mode);
            done++;
            setToStatus('正在转换 ' + done + ' / ' + items.length + ' …', 'info');
            renderList();
          }).catch(function (e) {
            done++;
            it.base64 = '';
            it.outText = '';
            setToStatus('✗ ' + it.name + '：' + (e && e.message ? e.message : '转换失败'), 'err');
            renderList();
          });
        });
      }, Promise.resolve());

      chain.then(function () {
        btnEncode.disabled = false;
        const okCount = items.filter(function (i) { return i.base64; }).length;
        if (okCount) setToStatus('✓ 完成：已转换 ' + okCount + ' / ' + items.length + ' 张图片', 'ok');
        renderList();
      });
    }

    function composeOutput(it, mode) {
      if (mode === 'base64') return it.base64;
      if (mode === 'css') {
        const name = (nameInput.value || it.name).replace(/['")]/g, '');
        return 'background-image: url("data:' + it.mime + ';base64,' + it.base64 + '");';
      }
      if (mode === 'html') {
        const name = (nameInput.value || it.name).replace(/['")]/g, '');
        return '<img src="data:' + it.mime + ';base64,' + it.base64 + '" alt="' + name + '">';
      }
      return it.dataUrl;
    }

    function copyAll() {
      const texts = items.filter(function (i) { return i.outText; }).map(function (i) { return i.outText; });
      if (!texts.length) { setToStatus('✗ 还没有可复制的内容', 'err'); return; }
      doCopy(texts.join('\n\n'), '结果');
    }

    function doCopy(text, label) {
      copyText(text).then(function () {
        setToStatus('✓ 已复制' + (label ? ' ' + label : '') + ' 到剪贴板', 'ok');
      }).catch(function () {
        setToStatus('✗ 复制失败，请手动选择文本复制', 'err');
      });
    }

    /* --- 解码 --- */
    function decodeOne() {
      const input = fromInput.value;
      if (!input.trim()) { setFromStatus('✗ 请先粘贴 Base64 内容', 'err'); return; }
      const res = Core.decodeImage(input);
      if (!res.ok) { setFromStatus('✗ ' + res.error, 'err'); return; }

      decoded = {
        bytes: res.bytes,
        mime: res.mime,
        size: res.size,
        dataUrl: Core.toDataUrl(res.bytes, res.mime),
        name: Core.buildFilename('image', res.mime)
      };

      previewImg.src = decoded.dataUrl;
      previewInfo.innerHTML = '';
      previewInfo.appendChild(el('div', { class: 'file-name', text: decoded.name }));
      const meta = el('div', { class: 'file-meta' });
      meta.appendChild(el('span', { text: Core.labelOf(decoded.mime) }));
      meta.appendChild(el('span', { text: decoded.mime }));
      meta.appendChild(el('span', { text: formatBytes(decoded.size) }));
      meta.appendChild(el('span', { text: 'Base64 ' + input.replace(/\s+/g, '').length.toLocaleString('zh-CN') + ' 字符' }));
      previewInfo.appendChild(meta);

      previewStats.innerHTML = '';
      [['类型', Core.labelOf(decoded.mime)],
       ['MIME', decoded.mime],
       ['图片体积', formatBytes(decoded.size)],
       ['扩展名', Core.extOf(decoded.mime)]
      ].forEach(function (it) {
        previewStats.appendChild(el('div', { class: 'stat' }, [
          el('span', { class: 'stat-value', text: it[1] }),
          el('span', { class: 'stat-label', text: it[0] })
        ]));
      });

      previewCard.style.display = '';
      setFromStatus('✓ 解码成功：' + decoded.name + '（' + formatBytes(decoded.size) + '）', 'ok');
    }

    function downloadDecoded() {
      if (!decoded) { setFromStatus('✗ 请先解码', 'err'); return; }
      const blob = new Blob([decoded.bytes], { type: decoded.mime });
      downloadBlob(blob, decoded.name);
    }

    function copyDecoded() {
      if (!decoded) { setFromStatus('✗ 请先解码', 'err'); return; }
      copyText(decoded.dataUrl).then(function () {
        setFromStatus('✓ 已复制 Data URL 到剪贴板', 'ok');
      }).catch(function () {
        setFromStatus('✗ 复制失败，请手动复制', 'err');
      });
    }

    function loadSample() {
      // 1×1 透明 PNG
      const sample = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      fromInput.value = sample;
      setFromStatus('已载入示例（1×1 透明 PNG）', 'info');
    }
  }

  global.ImageBase64Tool = { render: render };
})(window);
