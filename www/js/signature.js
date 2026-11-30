// Finger/stylus signature pad on a canvas, with smooth strokes.

export class SignaturePad {
  constructor(canvas, { color = '#14213D', width = 2.6 } = {}) {
    this.canvas = canvas;
    this.color = color;
    this.lineWidth = width;
    this.strokes = [];
    this.current = null;
    this.onChange = null;
    this._resize = this._resize.bind(this);
    this._down = this._down.bind(this);
    this._move = this._move.bind(this);
    this._up = this._up.bind(this);
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this._down);
    canvas.addEventListener('pointermove', this._move);
    canvas.addEventListener('pointerup', this._up);
    canvas.addEventListener('pointercancel', this._up);
    canvas.addEventListener('pointerleave', this._up);
    window.addEventListener('resize', this._resize);
    this._resize();
  }

  destroy() {
    window.removeEventListener('resize', this._resize);
  }

  _resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.cssW = r.width;
    this.cssH = r.height;
    this._redraw();
  }

  _point(e) {
    const r = this.canvas.getBoundingClientRect();
    // Store as fractions so the signature survives a resize/rotation.
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  _down(e) {
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    this.current = [this._point(e)];
    this.strokes.push(this.current);
    this._redraw();
  }

  _move(e) {
    if (!this.current) return;
    e.preventDefault();
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events) this.current.push(this._point(ev));
    this._redraw();
  }

  _up() {
    if (!this.current) return;
    this.current = null;
    this.onChange?.(this.isEmpty());
  }

  _drawStrokes(ctx, w, h, lineWidth) {
    ctx.strokeStyle = this.color;
    ctx.fillStyle = this.color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of this.strokes) {
      if (s.length === 1) {
        ctx.beginPath();
        ctx.arc(s[0].x * w, s[0].y * h, lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(s[0].x * w, s[0].y * h);
      for (let i = 1; i < s.length - 1; i++) {
        const mx = ((s[i].x + s[i + 1].x) / 2) * w;
        const my = ((s[i].y + s[i + 1].y) / 2) * h;
        ctx.quadraticCurveTo(s[i].x * w, s[i].y * h, mx, my);
      }
      const last = s[s.length - 1];
      ctx.lineTo(last.x * w, last.y * h);
      ctx.stroke();
    }
  }

  _redraw() {
    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const dpr = window.devicePixelRatio || 1;
    this._drawStrokes(ctx, this.canvas.width, this.canvas.height, this.lineWidth * dpr);
  }

  clear() {
    this.strokes = [];
    this._redraw();
    this.onChange?.(true);
  }

  undo() {
    this.strokes.pop();
    this._redraw();
    this.onChange?.(this.isEmpty());
  }

  isEmpty() {
    // Ignore accidental taps: need some actual ink.
    const points = this.strokes.reduce((n, s) => n + s.length, 0);
    return points < 8;
  }

  /** Export as a white-background JPEG (for the PDF). */
  toJpeg(width = 900) {
    const ratio = this.cssH / this.cssW || 0.4;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = Math.round(width * ratio);
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    this._drawStrokes(ctx, out.width, out.height, this.lineWidth * (width / this.cssW));
    return new Promise((resolve, reject) => {
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save signature'))), 'image/jpeg', 0.9);
    });
  }
}
