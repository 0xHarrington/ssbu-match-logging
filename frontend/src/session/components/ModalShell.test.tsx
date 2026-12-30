// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '../../testing/mount';
import ModalShell from './ModalShell';

async function open() {
  const onClose = vi.fn();
  const { page, close } = await mount(<ModalShell width={400} title="A modal" onClose={onClose}>body</ModalShell>);
  const button = page.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
  if (!button) throw new Error('No close button');
  return { button, onClose, close };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the close button of a modal', () => {
  // index.css pads every button by 0.6em 1.2em, which leaves one this small no
  // room for its icon and pushes it off to the right.
  it('drops the padding every button gets, and centres its icon', async () => {
    const { button, close } = await open();
    expect(button.style.padding).toMatch(/^0(px)?$/);
    expect(button.style.display).toBe('flex');
    expect(button.style.alignItems).toBe('center');
    expect(button.style.justifyContent).toBe('center');
    await close();
  });

  it('draws its icon, as a typed one sits off the middle of its line', async () => {
    const { button, close } = await open();
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.textContent).toBe('');
    await close();
  });

  it('closes the modal', async () => {
    const { button, onClose, close } = await open();
    await act(async () => button.click());
    expect(onClose).toHaveBeenCalledOnce();
    await close();
  });
});

describe('a modal with a backdrop', () => {
  it('draws it behind the header, out of the way of clicks', async () => {
    const { page, close } = await mount(
      <ModalShell width={400} title="A modal" onClose={() => undefined} backdrop={<i>art</i>}>body</ModalShell>,
    );
    const art = page.querySelector('i')?.parentElement;
    expect(art?.style.position).toBe('absolute');
    expect(art?.style.pointerEvents).toBe('none');
    expect(art?.getAttribute('aria-hidden')).toBe('true');
    await close();
  });
});
