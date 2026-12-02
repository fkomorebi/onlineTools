/* ============================================
   ZIP / DEFLATE 核心 —— 纯 JS 实现
   ----------------------------------------------------------
   DOCX / XLSX / PPTX 本质上都是 ZIP 容器，
   本模块提供读取它们所需的最小能力：

   - inflate：原始 DEFLATE（RFC 1951）解压
   - unzip ：按中央目录读取 ZIP 里的条目
   - XML  ：轻量 XML 解析（够用即可，不追求完整规范）

   全部手写实现，不依赖任何第三方库 ——
   站点是纯静态的，不能引入 CDN 或构建步骤。
   ============================================ */
(function (global) {
  'use strict';

  /* ----------------------------------------------------------
     DEFLATE 解压（RFC 1951）
     ---------------------------------------------------------- */

  /**
   * 霍夫曼树（规范形式：码长按符号序排列）
   * @param {number[]} lengths 每个符号的码长
   * @returns {object} { codes, symbols } 查表结构
   */
  function buildHuffman(lengths) {
    const MAX_BITS = 15;
    const blCount = new Array(MAX_BITS + 1).fill(0);
    for (let i = 0; i < lengths.length; i++) {
      if (lengths[i] > 0) blCount[lengths[i]]++;
    }
    // 累计每个码长的起始码值（规范霍夫曼码）
    const nextCode = new Array(MAX_BITS + 2).fill(0);
    let code = 0;
    for (let bits = 1; bits <= MAX_BITS; bits++) {
      code = (code + blCount[bits - 1]) << 1;
      nextCode[bits] = code;
    }

    // 按码长升序、同码长按符号序排列 —— 这就是规范顺序
    const symbols = [];
    for (let len = 1; len <= MAX_BITS; len++) {
      for (let sym = 0; sym < lengths.length; sym++) {
        if (lengths[sym] === len) symbols.push(sym);
      }
    }

    // 每个码长记录：起始码值 firstCode 与该码长下的符号表
    const codes = new Array(MAX_BITS + 1);
    for (let len = 1; len <= MAX_BITS; len++) {
      if (!blCount[len]) continue;
      codes[len] = { firstCode: nextCode[len], symbols: [] };
    }
    for (let i = 0; i < symbols.length; i++) {
      const len = lengths[symbols[i]];
      codes[len].symbols.push(symbols[i]);
    }

    return { codes: codes, symbols: symbols };
  }

  /** 从位流中读出 n 个位（LSB 优先） */
  function readBits(br, n) {
    let val = 0;
    for (let i = 0; i < n; i++) {
      val |= br.readBit() << i;
    }
    return val;
  }

  /**
   * 按霍夫曼表解码一个符号
   * @returns {number} 符号值
   */
  function decodeSymbol(br, tree) {
    let code = 0;
    for (let len = 1; len <= 15; len++) {
      code = (code << 1) | br.readBit();
      const entry = tree.codes[len];
      if (!entry) continue;
      // 规范码：同一码长内的码值连续，符号按符号序排列
      const idx = code - entry.firstCode;
      if (idx >= 0 && idx < entry.symbols.length) {
        return entry.symbols[idx];
      }
    }
    throw new Error('DEFLATE 数据损坏：无效的霍夫曼编码');
  }

  /** 固定长度与距离表（RFC 1951 §3.2.6） */
  const LENGTH_BASE = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258
  ];
  const LENGTH_EXTRA = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0
  ];
  const DIST_BASE = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
    8193, 12289, 16385, 24577
  ];
  const DIST_EXTRA = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13
  ];
  const CLCIDX = [
    16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15
  ];

  /** 固定霍夫曼表（RFC 1951 §3.2.6 的固定码） */
  function fixedTrees() {
    const litLengths = new Array(288);
    for (let i = 0; i < 144; i++) litLengths[i] = 8;
    for (let i = 144; i < 256; i++) litLengths[i] = 9;
    for (let i = 256; i < 280; i++) litLengths[i] = 7;
    for (let i = 280; i < 288; i++) litLengths[i] = 8;
    const distLengths = new Array(30).fill(5);
    return {
      lit: buildHuffman(litLengths),
      dist: buildHuffman(distLengths)
    };
  }

  /** 位流读取器（LSB 优先） */
  function BitReader(bytes, offset) {
    this.bytes = bytes;
    this.pos = offset || 0;
    this.bitBuf = 0;
    this.bitCount = 0;
  }
  BitReader.prototype.readBit = function () {
    if (this.bitCount === 0) {
      if (this.pos >= this.bytes.length) throw new Error('DEFLATE 数据意外结束');
      this.bitBuf = this.bytes[this.pos++];
      this.bitCount = 8;
    }
    const bit = this.bitBuf & 1;
    this.bitBuf >>= 1;
    this.bitCount--;
    return bit;
  };
  BitReader.prototype.alignToByte = function () {
    this.bitCount = 0;
    this.bitBuf = 0;
  };

  /**
   * 解压原始 DEFLATE 数据
   * @param {Uint8Array} bytes
   * @param {number} [offset]
   * @returns {Uint8Array}
   */
  function inflateRaw(bytes, offset) {
    const br = new BitReader(bytes, offset || 0);
    const out = [];
    let fixed = null;

    for (;;) {
      const isFinal = br.readBit();
      const type = readBits(br, 2);

      if (type === 0) {
        // 存储块：对齐到字节边界后直接拷贝
        br.alignToByte();
        if (br.pos + 4 > bytes.length) throw new Error('DEFLATE 数据损坏：存储块头不完整');
        const len = bytes[br.pos] | (bytes[br.pos + 1] << 8);
        const nlen = bytes[br.pos + 2] | (bytes[br.pos + 3] << 8);
        br.pos += 4;
        if ((len ^ 0xffff) !== nlen) throw new Error('DEFLATE 数据损坏：存储块长度校验失败');
        if (br.pos + len > bytes.length) throw new Error('DEFLATE 数据损坏：存储块数据不完整');
        for (let i = 0; i < len; i++) out.push(bytes[br.pos + i]);
        br.pos += len;
      } else if (type === 1) {
        // 固定霍夫曼码
        if (!fixed) fixed = fixedTrees();
        inflateBlock(br, out, fixed.lit, fixed.dist);
      } else if (type === 2) {
        // 动态霍夫曼码
        const hlit = readBits(br, 5) + 257;
        const hdist = readBits(br, 5) + 1;
        const hclen = readBits(br, 4) + 4;
        const clLengths = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) clLengths[CLCIDX[i]] = readBits(br, 3);
        const clTree = buildHuffman(clLengths);

        const lengths = new Array(hlit + hdist).fill(0);
        let i = 0;
        while (i < lengths.length) {
          const sym = decodeSymbol(br, clTree);
          if (sym < 16) {
            lengths[i++] = sym;
          } else if (sym === 16) {
            if (i === 0) throw new Error('DEFLATE 数据损坏：重复码无前值');
            const prev = lengths[i - 1];
            let repeat = 3 + readBits(br, 2);
            while (repeat-- > 0 && i < lengths.length) lengths[i++] = prev;
          } else if (sym === 17) {
            let repeat = 3 + readBits(br, 3);
            while (repeat-- > 0 && i < lengths.length) lengths[i++] = 0;
          } else {
            let repeat = 11 + readBits(br, 7);
            while (repeat-- > 0 && i < lengths.length) lengths[i++] = 0;
          }
        }
        const litTree = buildHuffman(lengths.slice(0, hlit));
        const distTree = buildHuffman(lengths.slice(hlit));
        inflateBlock(br, out, litTree, distTree);
      } else {
        throw new Error('DEFLATE 数据损坏：保留块类型 3 不被支持');
      }

      if (isFinal) break;
    }

    return new Uint8Array(out);
  }

  /** 解压一个 DEFLMAN 块（压缩数据） */
  function inflateBlock(br, out, litTree, distTree) {
    for (;;) {
      const sym = decodeSymbol(br, litTree);
      if (sym === 256) return; // 块结束
      if (sym < 256) {
        out.push(sym);
      } else {
        const lenIdx = sym - 257;
        if (lenIdx >= LENGTH_BASE.length) throw new Error('DEFLATE 数据损坏：长度码越界');
        const len = LENGTH_BASE[lenIdx] + readBits(br, LENGTH_EXTRA[lenIdx]);
        const distSym = decodeSymbol(br, distTree);
        if (distSym >= DIST_BASE.length) throw new Error('DEFLATE 数据损坏：距离码越界');
        const dist = DIST_BASE[distSym] + readBits(br, DIST_EXTRA[distSym]);
        if (dist > out.length) throw new Error('DEFLATE 数据损坏：回溯距离超出已解压数据');
        const start = out.length - dist;
        for (let i = 0; i < len; i++) out.push(out[start + i]);
      }
    }
  }

  /**
   * 解压 gzip 数据（RFC 1952）
   * @param {Uint8Array} bytes
   * @returns {Uint8Array}
   */
  function gunzip(bytes) {
    if (bytes.length < 18) throw new Error('gzip 数据太短');
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('不是合法的 gzip 数据');
    if (bytes[2] !== 8) throw new Error('gzip 数据使用了不支持的压缩方法');
    const flags = bytes[3];
    let pos = 10;

    // FEXTRA
    if (flags & 0x04) {
      const xlen = bytes[pos] | (bytes[pos + 1] << 8);
      pos += 2 + xlen;
    }
    // FNAME
    if (flags & 0x08) {
      while (pos < bytes.length && bytes[pos] !== 0) pos++;
      pos++;
    }
    // FCOMMENT
    if (flags & 0x10) {
      while (pos < bytes.length && bytes[pos] !== 0) pos++;
      pos++;
    }
    // FHCRC
    if (flags & 0x02) pos += 2;

    const out = inflateRaw(bytes, pos);
    return out;
  }

  /* ----------------------------------------------------------
     UTF-8 解码
     ---------------------------------------------------------- */
  function utf8Decode(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    let s = '';
    for (let i = 0; i < bytes.length;) {
      const b = bytes[i++];
      if (b < 0x80) { s += String.fromCharCode(b); continue; }
      let cp;
      if (b >= 0xf0) { cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f); }
      else if (b >= 0xe0) { cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f); }
      else { cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f); }
      s += String.fromCodePoint(cp);
    }
    return s;
  }

  /* ----------------------------------------------------------
     ZIP 读取
     ---------------------------------------------------------- */

  /**
   * 读取 ZIP 中央目录，列出所有条目
   * @param {Uint8Array} bytes
   * @returns {Array} [{ name, method, compressedSize, size, offset, isDirectory }]
   */
  function readZipEntries(bytes) {
    // 找 EOCD（End of Central Directory）
    let eocd = -1;
    const maxBack = Math.min(bytes.length, 0xffff + 22);
    for (let i = bytes.length - 22; i >= bytes.length - maxBack; i--) {
      if (i < 0) break;
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('不是合法的 ZIP 文件（找不到中央目录）');

    const count = readU16(bytes, eocd + 10);
    const cdOffset = readU32(bytes, eocd + 16);

    const entries = [];
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
      if (p + 46 > bytes.length) break;
      const sig = readU32(bytes, p);
      if (sig !== 0x02014b50) break; // 中央目录文件头签名

      const method = readU16(bytes, p + 10);
      const compressedSize = readU32(bytes, p + 20);
      const size = readU32(bytes, p + 24);
      const nameLen = readU16(bytes, p + 28);
      const extraLen = readU16(bytes, p + 30);
      const commentLen = readU16(bytes, p + 32);
      const localOffset = readU32(bytes, p + 42);
      const nameBytes = bytes.subarray(p + 46, p + 46 + nameLen);
      const name = utf8Decode(nameBytes);

      entries.push({
        name: name,
        method: method,
        compressedSize: compressedSize,
        size: size,
        offset: localOffset,
        isDirectory: name.charAt(name.length - 1) === '/'
      });

      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  function readU16(bytes, p) {
    return bytes[p] | (bytes[p + 1] << 8);
  }
  function readU32(bytes, p) {
    return (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) >>> 0;
  }

  /**
   * 从 ZIP 中解压出一个条目的内容
   * @param {Uint8Array} bytes 整个 ZIP
   * @param {object} entry readZipEntries 得到的条目
   * @returns {Uint8Array}
   */
  function unzipEntry(bytes, entry) {
    const p = entry.offset;
    if (p + 30 > bytes.length) throw new Error('ZIP 数据损坏：本地文件头不完整');
    if (readU32(bytes, p) !== 0x04034b50) throw new Error('ZIP 数据损坏：本地文件头签名不正确');

    const nameLen = readU16(bytes, p + 26);
    const extraLen = readU16(bytes, p + 28);
    const dataStart = p + 30 + nameLen + extraLen;

    if (entry.method === 0) {
      // 存储（不压缩）
      return bytes.subarray(dataStart, dataStart + entry.compressedSize);
    }
    if (entry.method === 8) {
      // DEFLATE
      return inflateRaw(bytes, dataStart);
    }
    throw new Error('不支持的 ZIP 压缩方式：' + entry.method);
  }

  /**
   * 打开 ZIP，返回一个按路径取内容的容器
   * @param {Uint8Array} bytes
   * @returns {object} { entries, has(name), read(name), readText(name), list(prefix) }
   */
  function openZip(bytes) {
    const entries = readZipEntries(bytes);
    const map = {};
    entries.forEach(function (e) { map[e.name] = e; });

    const cache = {};

    function read(name) {
      if (cache[name]) return cache[name];
      const entry = map[name];
      if (!entry) throw new Error('ZIP 中找不到条目：' + name);
      const data = unzipEntry(bytes, entry);
      cache[name] = data;
      return data;
    }

    return {
      entries: entries,
      has: function (name) { return !!map[name]; },
      read: read,
      readText: function (name) { return utf8Decode(read(name)); },
      /** 读取可选条目：不存在时返回 null（不抛错） */
      readTextOr: function (name) { return map[name] ? utf8Decode(read(name)) : null; },
      /** 读取可选二进制条目：不存在时返回 null（不抛错） */
      readOr: function (name) { return map[name] ? read(name) : null; },
      /** 列出某个前缀下的条目名（已排序） */
      list: function (prefix) {
        return entries
          .filter(function (e) { return !prefix || e.name.indexOf(prefix) === 0; })
          .map(function (e) { return e.name; })
          .sort();
      },
      /** 按「目录/文件名」匹配（忽略路径前缀），用于容忍不同生成器的命名差异 */
      find: function (suffix) {
        const hit = entries.filter(function (e) {
          return e.name === suffix || e.name.endsWith('/' + suffix);
        });
        return hit.length ? hit[0] : null;
      }
    };
  }

  /* ----------------------------------------------------------
     轻量 XML 解析
     ----------------------------------------------------------
     只需支持 OOXML 里出现的特性：
       - 元素、属性、文本
       - 命名空间前缀（保留原文，用时按本地名匹配）
       - 自闭合标签、注释、CDATA、XML 声明
     ---------------------------------------------------------- */

  /**
   * 解析 XML 为节点树
   * @param {string} xml
   * @returns {object} 根节点
   */
  function parseXml(xml) {
    const text = String(xml == null ? '' : xml);
    let pos = 0;

    function skipWs() {
      while (pos < text.length && /\s/.test(text.charAt(pos))) pos++;
    }

    /** 解析标签，返回 { name, attrs, children, text } */
    function parseElement() {
      // 跳过 '<'
      pos++;
      const name = readName();
      const attrs = {};

      for (;;) {
        skipWs();
        if (pos >= text.length) break;
        const ch = text.charAt(pos);

        if (ch === '>') { pos++; break; }
        if (ch === '/') {
          // 自闭合
          pos++;
          skipWs();
          if (text.charAt(pos) === '>') pos++;
          return { name: name, attrs: attrs, children: [], text: '' };
        }
        const attrName = readName();
        skipWs();
        if (text.charAt(pos) === '=') {
          pos++;
          skipWs();
          attrs[attrName] = readAttrValue();
        } else {
          attrs[attrName] = '';
        }
      }

      const node = { name: name, attrs: attrs, children: [], text: '' };
      const textParts = [];

      for (;;) {
        if (pos >= text.length) break;

        if (text.charAt(pos) === '<') {
          if (text.startsWith('</', pos)) {
            // 结束标签
            pos += 2;
            readName();
            skipWs();
            if (text.charAt(pos) === '>') pos++;
            break;
          }
          if (text.startsWith('<!--', pos)) {
            const end = text.indexOf('-->', pos);
            pos = end < 0 ? text.length : end + 3;
            continue;
          }
          if (text.startsWith('<![CDATA[', pos)) {
            const end = text.indexOf(']]>', pos);
            const body = end < 0 ? text.slice(pos + 9) : text.slice(pos + 9, end);
            textParts.push(body);
            pos = end < 0 ? text.length : end + 3;
            continue;
          }
          if (text.startsWith('<?', pos)) {
            const end = text.indexOf('?>', pos);
            pos = end < 0 ? text.length : end + 2;
            continue;
          }
          if (text.startsWith('<!', pos)) {
            const end = text.indexOf('>', pos);
            pos = end < 0 ? text.length : end + 1;
            continue;
          }
          node.children.push(parseElement());
          continue;
        }

        const next = text.indexOf('<', pos);
        const chunk = next < 0 ? text.slice(pos) : text.slice(pos, next);
        textParts.push(decodeEntities(chunk));
        pos = next < 0 ? text.length : next;
      }

      node.text = textParts.join('');
      return node;
    }

    function readName() {
      const start = pos;
      while (pos < text.length && /[^\s/>=]/.test(text.charAt(pos))) pos++;
      return text.slice(start, pos);
    }

    function readAttrValue() {
      const q = text.charAt(pos);
      if (q !== '"' && q !== "'") {
        const start = pos;
        while (pos < text.length && !/[\s/>]/.test(text.charAt(pos))) pos++;
        return decodeEntities(text.slice(start, pos));
      }
      pos++;
      const end = text.indexOf(q, pos);
      const raw = end < 0 ? text.slice(pos) : text.slice(pos, end);
      pos = end < 0 ? text.length : end + 1;
      return decodeEntities(raw);
    }

    // 跳过 prolog / 注释，找到根元素
    for (;;) {
      skipWs();
      if (pos >= text.length) throw new Error('XML 内容为空');
      if (text.charAt(pos) === '<') {
        if (text.startsWith('<?', pos)) {
          const end = text.indexOf('?>', pos);
          pos = end < 0 ? text.length : end + 2;
          continue;
        }
        if (text.startsWith('<!--', pos)) {
          const end = text.indexOf('-->', pos);
          pos = end < 0 ? text.length : end + 3;
          continue;
        }
        if (text.startsWith('<!', pos)) {
          const end = text.indexOf('>', pos);
          pos = end < 0 ? text.length : end + 1;
          continue;
        }
        break;
      }
      // 根元素前不该有别的内容，跳过
      pos++;
    }

    return parseElement();
  }

  /** HTML/XML 实体解码 */
  function decodeEntities(s) {
    if (s.indexOf('&') === -1) return s;
    return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (m, ent) {
      if (ent.charAt(0) === '#') {
        const code = ent.charAt(1) === 'x' || ent.charAt(1) === 'X'
          ? parseInt(ent.slice(2), 16)
          : parseInt(ent.slice(1), 10);
        if (isFinite(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return m;
      }
      switch (ent) {
        case 'amp': return '&';
        case 'lt': return '<';
        case 'gt': return '>';
        case 'quot': return '"';
        case 'apos': return "'";
        case 'nbsp': return ' ';
        default: return m;
      }
    });
  }

  /* ----------------------------------------------------------
     节点遍历辅助
     ---------------------------------------------------------- */

  /** 取元素的本地名（去掉命名空间前缀） */
  function localName(name) {
    const i = String(name || '').indexOf(':');
    return i < 0 ? String(name || '') : String(name).slice(i + 1);
  }

  /**
   * 深度优先查找所有本地名匹配的子节点
   * @param {object} node
   * @param {string|string[]} names
   * @returns {Array}
   */
  function findAll(node, names) {
    const list = Array.isArray(names) ? names : [names];
    const out = [];
    (function walk(n) {
      if (!n || !n.children) return;
      for (let i = 0; i < n.children.length; i++) {
        const c = n.children[i];
        if (list.indexOf(localName(c.name)) !== -1) out.push(c);
        walk(c);
      }
    })(node);
    return out;
  }

  /**
   * 深度优先查找第一个匹配的子节点
   * @param {object} node
   * @param {string|string[]} names
   * @returns {object|null}
   */
  function find(node, names) {
    const list = Array.isArray(names) ? names : [names];
    for (let i = 0; i < list.length; i++) {
      const hits = findAll(node, list[i]);
      if (hits.length) return hits[0];
    }
    return null;
  }

  /**
   * 取子节点的所有直接子元素中第一个匹配的
   */
  function child(node, name) {
    if (!node || !node.children) return null;
    for (let i = 0; i < node.children.length; i++) {
      if (localName(node.children[i].name) === name) return node.children[i];
    }
    return null;
  }

  /**
   * 取所有直接子元素中匹配的
   */
  function children(node, name) {
    if (!node || !node.children) return [];
    return node.children.filter(function (c) { return localName(c.name) === name; });
  }

  global.ZipCore = {
    inflateRaw: inflateRaw,
    gunzip: gunzip,
    utf8Decode: utf8Decode,
    openZip: openZip,
    readZipEntries: readZipEntries,
    unzipEntry: unzipEntry,
    parseXml: parseXml,
    localName: localName,
    findAll: findAll,
    find: find,
    child: child,
    children: children,
    decodeEntities: decodeEntities
  };
})(typeof window !== 'undefined' ? window : globalThis);
