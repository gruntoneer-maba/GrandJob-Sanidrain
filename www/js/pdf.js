// Tiny dependency-free PDF writer: A4 pages, Helvetica text (WinAnsi, so Irish
// fadas and € work), filled rectangles, lines and JPEG images.
// Coordinates in the public API use a top-left origin, in PDF points (1/72 in).

export const A4 = { width: 595.28, height: 841.89 };

// Standard Helvetica / Helvetica-Bold advance widths for ASCII 32..126 (per 1000 em).
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// Unicode → WinAnsi for the characters outside Latin-1 that people actually type.
const WIN_ANSI_EXTRA = {
  '€': 0x80, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93,
  '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99,
};

/** Convert a JS string to an array of WinAnsi byte codes. */
export function toWinAnsi(str) {
  const out = [];
  for (const ch of String(str ?? '')) {
    const c = ch.codePointAt(0);
    if (c === 9) { out.push(32); continue; }
    if (c >= 32 && c <= 126) { out.push(c); continue; }
    if (c >= 160 && c <= 255) { out.push(c); continue; }
    if (WIN_ANSI_EXTRA[ch] !== undefined) { out.push(WIN_ANSI_EXTRA[ch]); continue; }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const b = base.codePointAt(0);
    out.push(base && b >= 32 && b <= 126 ? b : 63); // '?'
  }
  return out;
}

function charWidth(code, bold) {
  const table = bold ? HELV_B : HELV;
  if (code >= 32 && code <= 126) return table[code - 32];
  if (code >= 192 && code <= 255) {
    // Accented letters: use the width of the base letter.
    const base = String.fromCharCode(code).normalize('NFD').charCodeAt(0);
    if (base >= 32 && base <= 126) return table[base - 32];
  }
  if (code === 0x85) return 1000; // ellipsis
  if (code === 0x91 || code === 0x92) return bold ? 278 : 222; // single quotes
  if (code === 0x93 || code === 0x94) return bold ? 500 : 333; // double quotes
  if (code === 0x95) return 350; // bullet
  if (code === 0xB7) return 278; // middle dot
  if (code === 0x96) return 556; // en dash
  if (code === 0x97) return 1000; // em dash
  return 556;
}

export function textWidth(str, size, bold = false) {
  let w = 0;
  for (const c of toWinAnsi(str)) w += charWidth(c, bold);
  return (w * size) / 1000;
}

/** Word-wrap text to a width; keeps explicit line breaks. */
export function wrapText(str, size, maxWidth, bold = false) {
  const lines = [];
  for (const para of String(str ?? '').split(/\r?\n/)) {
    const words = para.split(/ +/).filter((w) => w.length);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (let word of words) {
      // Break very long words (e.g. URLs) that don't fit on a line by themselves.
      while (textWidth(word, size, bold) > maxWidth) {
        let i = word.length - 1;
        while (i > 1 && textWidth(word.slice(0, i), size, bold) > maxWidth) i--;
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, i));
        word = word.slice(i);
      }
      const test = line ? `${line} ${word}` : word;
      if (textWidth(test, size, bold) <= maxWidth) line = test;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

function pdfString(str) {
  let s = '';
  for (const c of toWinAnsi(str)) {
    if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
    else s += String.fromCharCode(c);
  }
  return `(${s})`;
}

const num = (n) => (Math.round(n * 100) / 100).toString();

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const rgb = (hex) => hexToRgb(hex).map(num).join(' ');

/** Read width/height from JPEG bytes (SOF marker). */
export function jpegSize(bytes) {
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
        components: bytes[i + 9],
      };
    }
    i += 2 + len;
  }
  throw new Error('Not a valid JPEG');
}

export class PdfDoc {
  constructor({ title = 'Document', author = '', producer = 'GrandJob Sanidrain' } = {}) {
    this.title = title;
    this.author = author;
    this.producer = producer;
    this.pages = [];
    this.images = [];
    this.page = null;
  }

  addPage() {
    this.page = { ops: [], images: new Set() };
    this.pages.push(this.page);
    return this.page;
  }

  _y(y) { return A4.height - y; }

  text(x, y, str, { size = 10, bold = false, color = '#222222' } = {}) {
    // y is the text baseline measured from the top of the page.
    this.page.ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(color)} rg ${num(x)} ${num(this._y(y))} Td ${pdfString(str)} Tj ET`);
  }

  textRight(xRight, y, str, opts = {}) {
    this.text(xRight - textWidth(str, opts.size || 10, opts.bold), y, str, opts);
  }

  rect(x, y, w, h, { fill, stroke, lineWidth = 1 } = {}) {
    const parts = ['q'];
    if (fill) parts.push(`${rgb(fill)} rg`);
    if (stroke) parts.push(`${rgb(stroke)} RG ${num(lineWidth)} w`);
    parts.push(`${num(x)} ${num(this._y(y + h))} ${num(w)} ${num(h)} re`);
    parts.push(fill && stroke ? 'B' : fill ? 'f' : 'S', 'Q');
    this.page.ops.push(parts.join(' '));
  }

  line(x1, y1, x2, y2, { color = '#cccccc', width = 0.75, dash = null } = {}) {
    const d = dash ? `[${dash.map(num).join(' ')}] 0 d ` : '';
    this.page.ops.push(`q ${rgb(color)} RG ${num(width)} w ${d}${num(x1)} ${num(this._y(y1))} m ${num(x2)} ${num(this._y(y2))} l S Q`);
  }

  /** Filled polygon, e.g. an arrowhead. points: [[x, y], ...] */
  polygon(points, { fill = '#000000' } = {}) {
    const [first, ...rest] = points;
    const path = [`${num(first[0])} ${num(this._y(first[1]))} m`, ...rest.map(([x, y]) => `${num(x)} ${num(this._y(y))} l`), 'h'].join(' ');
    this.page.ops.push(`q ${rgb(fill)} rg ${path} f Q`);
  }

  /** Register JPEG bytes once; returns a handle for drawImage. */
  addJpeg(bytes) {
    const { width, height, components } = jpegSize(bytes);
    const img = { name: `Im${this.images.length + 1}`, bytes, width, height, components };
    this.images.push(img);
    return img;
  }

  drawImage(img, x, y, w, h) {
    this.page.images.add(img);
    this.page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this._y(y + h))} cm /${img.name} Do Q`);
  }

  /** Draw an image scaled to fit inside a box, centred. Returns the drawn size. */
  drawImageFit(img, x, y, boxW, boxH, { align = 'center' } = {}) {
    const scale = Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    const dx = align === 'left' ? 0 : (boxW - w) / 2;
    this.drawImage(img, x + dx, y + (boxH - h) / 2, w, h);
    return { w, h };
  }

  /** Build the PDF file. `footer(pageIndex, pageCount, doc)` may draw on each page. */
  build({ footer } = {}) {
    if (footer) {
      this.pages.forEach((p, i) => {
        this.page = p;
        footer(i, this.pages.length, this);
      });
    }
    const chunks = [];
    let length = 0;
    const offsets = [];
    const push = (data) => {
      const bytes = typeof data === 'string' ? latin1(data) : data;
      chunks.push(bytes);
      length += bytes.length;
    };

    // Object numbering: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then images, then page+content pairs.
    const imageStart = 6;
    const pageStart = imageStart + this.images.length;
    const pageObj = (i) => pageStart + i * 2;
    const total = pageStart + this.pages.length * 2 - 1;

    const obj = (n, body) => {
      offsets[n] = length;
      push(`${n} 0 obj\n`);
      if (typeof body === 'string') push(body);
      else body();
      push('\nendobj\n');
    };

    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    obj(5, `<< /Title ${pdfString(this.title)} /Author ${pdfString(this.author)} /Producer ${pdfString(this.producer)} >>`);

    this.images.forEach((img, i) => {
      obj(imageStart + i, () => {
        const cs = img.components === 1 ? '/DeviceGray' : img.components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
        push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
        push(img.bytes);
        push('\nendstream');
      });
    });

    this.pages.forEach((p, i) => {
      const xobjects = [...p.images].map((img) => `/${img.name} ${imageStart + this.images.indexOf(img)} 0 R`).join(' ');
      obj(pageObj(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(A4.width)} ${num(A4.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ''} >> /Contents ${pageObj(i) + 1} 0 R >>`);
      const content = latin1(p.ops.join('\n'));
      obj(pageObj(i) + 1, () => {
        push(`<< /Length ${content.length} >>\nstream\n`);
        push(content);
        push('\nendstream');
      });
    });

    const xref = length;
    let table = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
    for (let n = 1; n <= total; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
    push(table);
    push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let pos = 0;
    for (const c of chunks) { out.set(c, pos); pos += c.length; }
    return out;
  }
}

function latin1(str) {
  const b = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 0xff;
  return b;
}
