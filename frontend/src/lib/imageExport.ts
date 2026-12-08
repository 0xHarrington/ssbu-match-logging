// Shared PNG export for the tearsheet pages: render a DOM node, copy it to the
// clipboard, or download it.
//
// Clipboard writes must start inside the click's user activation. Safari (and
// iOS browsers generally) reject a clipboard.write() issued after an await, so
// copyImageToClipboard() takes the *promise* of a blob and hands it to
// ClipboardItem synchronously; the browser waits for the render itself.

import html2canvas from 'html2canvas';

// html2canvas 1.4.1 paints each CSS gradient into a scratch canvas sized to the
// element. A gradient box under 1px (a 1px hairline at browser zoom < 100%)
// truncates that canvas to 0 and createPattern() throws, failing the whole
// export. Drop those gradients in the cloned document before rendering.
export function stripSubpixelGradients(root: HTMLElement): void {
  const win = root.ownerDocument.defaultView;
  if (!win) return;
  for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    if (!win.getComputedStyle(el).backgroundImage.includes('gradient(')) continue;
    const { width, height } = el.getBoundingClientRect();
    if ((width > 0 && width < 1) || (height > 0 && height < 1)) {
      el.style.backgroundImage = 'none';
    }
  }
}

export async function renderNodeToPng(node: HTMLElement, backgroundColor: string): Promise<Blob> {
  const canvas = await html2canvas(node, {
    backgroundColor,
    scale: 2,
    logging: false,
    useCORS: true,
    onclone: (_doc, clonedNode) => stripSubpixelGradients(clonedNode),
  });
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Canvas produced no image'))), 'image/png');
  });
}

export function canCopyImages(): boolean {
  return typeof ClipboardItem !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.clipboard?.write;
}

/** Call synchronously from the click handler: do not await anything before it. */
export function copyImageToClipboard(png: Promise<Blob>): Promise<void> {
  if (!canCopyImages()) {
    return Promise.reject(new Error('This browser cannot copy images. Use Download PNG instead.'));
  }
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking in the same tick can cancel the download in Safari/Firefox.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
