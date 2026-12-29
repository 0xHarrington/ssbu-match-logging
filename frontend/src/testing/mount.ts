// Mounts a component in a test's page, effects and all. The test file needs
// `// @vitest-environment happy-dom` on its first line.
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';

export interface Mounted {
  readonly page: HTMLElement;
  readonly show: (element: ReactElement) => Promise<void>;
  readonly close: () => Promise<void>;
}

export async function mount(element: ReactElement): Promise<Mounted> {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const page = document.body.appendChild(document.createElement('div'));
  const root = createRoot(page);
  const show = (next: ReactElement) => act(async () => root.render(next));
  await show(element);
  return {
    page,
    show,
    close: async () => {
      await act(async () => root.unmount());
      page.remove();
    },
  };
}

/** The page has no layout, so give every element, and the screen, a size. */
export function giveSize(width: number, height: number): void {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
}
