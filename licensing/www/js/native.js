// Sharing, copying and saving files on Android and Windows.
const cap = () => window.Capacitor;
const isNative = () => !!cap()?.isNativePlatform?.();
const plugin = (name) => cap()?.Plugins?.[name] || cap()?.registerPlugin?.(name);
const cancelled = (e) => e?.name === 'AbortError' || /cancel/i.test(e?.message || '');

export const canShare = () => isNative() || !!navigator.share;

export async function shareText(text) {
  try {
    if (isNative()) await plugin('Share').share({ text });
    else await navigator.share({ text });
  } catch (e) { if (!cancelled(e)) throw e; }
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* older web views */ }
  const t = document.createElement('textarea');
  t.value = text;
  document.body.append(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  if (!ok) throw new Error('copy');
}

/** Android: the share sheet (Drive, Files, email…). Windows: a Save as window. */
export async function saveFile(text, name) {
  if (isNative()) {
    const { uri } = await plugin('Filesystem').writeFile({ path: name, directory: 'CACHE', data: text, encoding: 'utf8' });
    try { await plugin('Share').share({ files: [uri], dialogTitle: name }); } catch (e) { if (!cancelled(e)) throw e; }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
