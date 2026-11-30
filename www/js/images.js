// Photo handling: shrink camera photos and stamp them with date/time and job ref.

const MAX_SIDE = 1600;

async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo')); };
    img.src = url;
  });
}

function canvasToBlob(canvas, quality = 0.82) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo'))), 'image/jpeg', quality);
  });
}

/**
 * Resize a photo and burn a time stamp into the bottom-left corner.
 * @returns {Promise<{blob: Blob, width: number, height: number, takenAt: string}>}
 */
export async function processPhoto(file, stampText) {
  const bmp = await loadBitmap(file);
  const w0 = bmp.width;
  const h0 = bmp.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const w = Math.round(w0 * scale);
  const h = Math.round(h0 * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();

  const takenAt = new Date().toISOString();
  if (stampText) {
    const size = Math.max(14, Math.round(Math.min(w, h) * 0.032));
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    const text = stampText;
    const pad = Math.round(size * 0.5);
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(pad, h - size - pad * 3, tw + pad * 2, size + pad * 2);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pad * 2, h - pad * 2 - size / 2);
  }
  const blob = await canvasToBlob(canvas);
  return { blob, width: w, height: h, takenAt };
}

export async function blobToBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Company logo → JPEG on white (PDFs need JPEG; transparent PNGs get a white background). */
export async function processLogo(file) {
  const bmp = await loadBitmap(file);
  const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  return canvasToBlob(canvas, 0.9);
}
