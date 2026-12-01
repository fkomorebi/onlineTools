/* ============================================
   图片 ⇄ Base64 核心
   ----------------------------------------------------------
   纯逻辑：字节 ↔ Base64、Data URL 解析、MIME 嗅探。
   浏览器与 Node（MCP）共用同一份实现。
   ============================================ */
(function (global) {
  'use strict';

  /** 常见图片类型 → 扩展名 */
  const MIME_EXT = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/avif': 'avif',
    'image/svg+xml': 'svg',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
    'image/tiff': 'tiff',
    'image/heic': 'heic',
    'image/heif': 'heif'
  };

  /** 常见图片类型 → 中文标签 */
  const MIME_LABEL = {
    'image/png': 'PNG',
    'image/jpeg': 'JPEG',
    'image/jpg': 'JPEG',
    'image/gif': 'GIF',
    'image/webp': 'WebP',
    'image/bmp': 'BMP',
    'image/avif': 'AVIF',
    'image/svg+xml': 'SVG',
    'image/x-icon': 'ICO',
    'image/vnd.microsoft.icon': 'ICO',
    'image/tiff': 'TIFF',
    'image/heic': 'HEIC',
    'image/heif': 'HEIF'
  };

  /**
   * 从文件头（magic number）嗅探图片类型
   * @param {Uint8Array} bytes
   * @returns {string} MIME 类型，识别不出时返回 ''
   */
  function sniffMime(bytes) {
    if (!bytes || bytes.length < 4) return '';
    const b = bytes;

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
    // JPEG: FF D8 FF
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    // GIF: "GIF87a" / "GIF89a"
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
    // BMP: "BM"
    if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
    // RIFF....WEBP
    if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
      && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    // HEIF / HEIC: ....ftypheic|heix|hevc|mif1
    if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
      const brand = String.fromCharCode(b[8], b[9], b[10], b[11]).toLowerCase();
      if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx') return 'image/heic';
      if (brand === 'mif1' || brand === 'msf1') return 'image/heif';
      if (brand === 'avif' || brand === 'avis') return 'image/avif';
    }
    // ISO-BMFF 里的 AVIF 也可能出现在 ftypavif 之外的 box 里，兜底看 'ftyp' 后的 brand
    if (b.length >= 16 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
      return 'image/avif';
    }
    // TIFF: II*\0 / MM\0*
    if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00)
      || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)) return 'image/tiff';
    // ICO: 00 00 01 00
    if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return 'image/x-icon';
    // SVG: 文本内容里找 "<svg" 或 "<?xml"
    if (b.length >= 256) {
      const head = String.fromCharCode.apply(null, b.subarray(0, 256));
      if (/<svg[\s>]/i.test(head)) return 'image/svg+xml';
    }
    return '';
  }

  /** MIME → 扩展名 */
  function extOf(mime) {
    return MIME_EXT[String(mime || '').toLowerCase()] || 'bin';
  }

  /** MIME → 中文标签 */
  function labelOf(mime) {
    const key = String(mime || '').toLowerCase();
    if (MIME_LABEL[key]) return MIME_LABEL[key];
    if (!key) return '未知类型';
    return key.replace(/^image\//, '').toUpperCase();
  }

  /** 字节 → Base64（浏览器与 Node 都可用） */
  function bytesToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof btoa === 'function') {
      let binary = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < arr.length; i += CHUNK) {
        binary += String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK));
      }
      return btoa(binary);
    }
    // Node 兜底
    return Buffer.from(arr).toString('base64');
  }

  /**
   * Base64 → 字节
   * 自动忽略空白，支持 URL-safe 变体（- /），自动补齐 padding
   * @throws {Error} 长度非法时抛出中文错误
   */
  function base64ToBytes(str) {
    let s = String(str == null ? '' : str).replace(/\s+/g, '');
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4;
    if (pad === 1) throw new Error('Base64 长度不合法（无法补齐）');
    if (pad > 0) s += '='.repeat(4 - pad);
    if (typeof atob === 'function') {
      const binary = atob(s);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
    const buf = Buffer.from(s, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  /**
   * 解析 Data URL：data:[<mime>][;charset=..][;base64],<data>
   * 同时支持不带 base64 标记的百分号编码形式
   * @returns {{ok:boolean, error:string, mime:string, bytes:Uint8Array}}
   */
  function parseDataUrl(input) {
    const s = String(input == null ? '' : input).trim();
    if (!s) return { ok: false, error: '内容为空', mime: '', bytes: null };
    if (!/^data:/i.test(s)) {
      return { ok: false, error: '不是合法的 Data URL（应以 data: 开头）', mime: '', bytes: null };
    }
    const comma = s.indexOf(',');
    if (comma === -1) {
      return { ok: false, error: 'Data URL 缺少逗号分隔符', mime: '', bytes: null };
    }
    const meta = s.slice(5, comma);
    const payload = s.slice(comma + 1);

    const parts = meta.split(';');
    const mime = (parts[0] || '').trim().toLowerCase();
    const isBase64 = parts.slice(1).some(function (p) {
      return p.trim().toLowerCase() === 'base64';
    });

    try {
      let bytes;
      if (isBase64) {
        bytes = base64ToBytes(payload);
      } else {
        bytes = new Uint8Array(decodeURIComponent(payload).split('').map(function (c) {
          return c.charCodeAt(0) & 0xff;
        }));
      }
      if (!bytes.length) return { ok: false, error: '解码后内容为空', mime: mime, bytes: null };
      return { ok: true, error: '', mime: mime, bytes: bytes };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : '解码失败', mime: mime, bytes: null };
    }
  }

  /**
   * 把用户粘贴的内容解析成图片字节
   * 兼容三种输入：完整 Data URL、裸 Base64、带 MIME 前缀的裸 Base64
   * @returns {{ok:boolean, error:string, mime:string, bytes:Uint8Array}}
   */
  function parseImageInput(input) {
    const s = String(input == null ? '' : input).trim();
    if (!s) return { ok: false, error: '内容为空', mime: '', bytes: null };

    // 1) 完整 Data URL
    if (/^data:/i.test(s)) return parseDataUrl(s);

    // 2) 裸 Base64（允许中间带空白换行）
    const compact = s.replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact) && compact.length >= 4) {
      try {
        const bytes = base64ToBytes(compact);
        if (bytes.length) {
          return { ok: true, error: '', mime: sniffMime(bytes), bytes: bytes };
        }
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : 'Base64 解码失败', mime: '', bytes: null };
      }
    }

    return { ok: false, error: '无法识别：既不是 Data URL，也不是合法的 Base64', mime: '', bytes: null };
  }

  /**
   * 图片字节 → Data URL
   * @param {Uint8Array} bytes
   * @param {string} mime
   * @returns {string}
   */
  function toDataUrl(bytes, mime) {
    return 'data:' + (mime || 'application/octet-stream') + ';base64,' + bytesToBase64(bytes);
  }

  /**
   * 把图片字节编码成 Base64 字符串
   * @returns {{ok:boolean, error:string, base64:string, mime:string, size:number, dataUrl:string}}
   */
  function encodeImage(bytes, opts) {
    opts = opts || {};
    try {
      const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      if (!arr.length) return { ok: false, error: '图片内容为空', base64: '', mime: '', size: 0, dataUrl: '' };
      const mime = opts.mime || sniffMime(arr) || 'application/octet-stream';
      const base64 = bytesToBase64(arr);
      return {
        ok: true,
        error: '',
        base64: base64,
        mime: mime,
        size: arr.length,
        dataUrl: 'data:' + mime + ';base64,' + base64
      };
    } catch (e) {
      return {
        ok: false,
        error: e && e.message ? e.message : '编码失败',
        base64: '', mime: '', size: 0, dataUrl: ''
      };
    }
  }

  /**
   * 把 Base64 / Data URL 解码回图片字节
   * @returns {{ok:boolean, error:string, bytes:Uint8Array, mime:string, size:number}}
   */
  function decodeImage(input) {
    const parsed = parseImageInput(input);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error, bytes: null, mime: '', size: 0 };
    }
    const bytes = parsed.bytes;
    const mime = parsed.mime || sniffMime(bytes) || 'application/octet-stream';
    return { ok: true, error: '', bytes: bytes, mime: mime, size: bytes.length };
  }

  /**
   * 生成下载文件名
   * @param {string} baseName 基础名（不含扩展名）
   * @param {string} mime
   */
  function buildFilename(baseName, mime) {
    const base = String(baseName || 'image')
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]/g, '_') || 'image';
    return base + '.' + extOf(mime);
  }

  global.ImageBase64Core = {
    MIME_EXT: MIME_EXT,
    MIME_LABEL: MIME_LABEL,
    sniffMime: sniffMime,
    extOf: extOf,
    labelOf: labelOf,
    bytesToBase64: bytesToBase64,
    base64ToBytes: base64ToBytes,
    parseDataUrl: parseDataUrl,
    parseImageInput: parseImageInput,
    toDataUrl: toDataUrl,
    encodeImage: encodeImage,
    decodeImage: decodeImage,
    buildFilename: buildFilename
  };
})(typeof window !== 'undefined' ? window : globalThis);
