import { afterEach, describe, expect, it, vi } from 'vitest';
import { canCopyImages, copyImageToClipboard, stripSubpixelGradients } from './imageExport';

class FakeClipboardItem {
  constructor(public readonly items: Record<string, Promise<Blob>>) {}
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('stripSubpixelGradients', () => {
  type FakeEl = { bg: string; w: number; h: number; style: { backgroundImage: string } };
  const el = (bg: string, w: number, h: number): FakeEl => ({ bg, w, h, style: { backgroundImage: '' } });

  it('drops gradients on boxes thinner than 1px and keeps the rest', () => {
    const hairline = el('linear-gradient(to right, transparent, red)', 275, 0.998);
    const panel = el('linear-gradient(135deg, red, blue)', 400, 190);
    const photo = el('url("stage.avif")', 0.5, 88);
    const root = {
      ...el('none', 800, 1200),
      ownerDocument: { defaultView: { getComputedStyle: (e: FakeEl) => ({ backgroundImage: e.bg }) } },
      querySelectorAll: () => [hairline, panel, photo],
    } as unknown as FakeEl & HTMLElement;
    for (const e of [root, hairline, panel, photo] as FakeEl[]) {
      (e as unknown as { getBoundingClientRect: () => object }).getBoundingClientRect = () => ({ width: e.w, height: e.h });
    }

    stripSubpixelGradients(root);

    expect(hairline.style.backgroundImage).toBe('none');
    expect(panel.style.backgroundImage).toBe('');
    expect(photo.style.backgroundImage).toBe('');
  });
});

describe('copyImageToClipboard', () => {
  it('calls clipboard.write before the image has finished rendering', () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write } });

    const neverResolves = new Promise<Blob>(() => {});
    void copyImageToClipboard(neverResolves);

    // Synchronous: write happened inside the same tick as the click.
    expect(write).toHaveBeenCalledTimes(1);
    const [item] = write.mock.calls[0][0] as FakeClipboardItem[];
    expect(item.items['image/png']).toBe(neverResolves);
  });

  it('rejects with a readable message when the browser cannot copy images', async () => {
    vi.stubGlobal('navigator', {});
    expect(canCopyImages()).toBe(false);
    await expect(copyImageToClipboard(Promise.resolve(new Blob()))).rejects.toThrow(/Download PNG/);
  });

  it('propagates a clipboard permission error', async () => {
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn().mockRejectedValue(new Error('NotAllowedError')) } });
    await expect(copyImageToClipboard(Promise.resolve(new Blob()))).rejects.toThrow('NotAllowedError');
  });
});
