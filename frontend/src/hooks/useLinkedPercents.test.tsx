// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLinkedMatches } from '../lib/api';
import { mount } from '../testing/mount';
import { useLinkedPercents } from './useLinkedPercents';

vi.mock('../lib/api', () => ({ getLinkedMatches: vi.fn() }));
const asked = vi.mocked(getLinkedMatches);

function Page({ loaded }: { loaded: object | null }) {
  return <>{[...useLinkedPercents(loaded)].join(' ')}</>;
}

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('useLinkedPercents', () => {
  it('asks once per load of the page’s matches, and again when they are replaced', async () => {
    asked.mockResolvedValueOnce(['a']).mockResolvedValueOnce(['a', 'b']);
    const { page, show, close } = await mount(<Page loaded={null} />);
    expect(asked).not.toHaveBeenCalled();

    const first = {};
    await show(<Page loaded={first} />);
    await show(<Page loaded={first} />);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(page.textContent).toBe('a');

    await show(<Page loaded={{}} />);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(page.textContent).toBe('a b');
    await close();
  });

  it('keeps the last known ids when asking again fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    asked.mockResolvedValueOnce(['a']).mockRejectedValueOnce(new Error('offline'));
    const { page, show, close } = await mount(<Page loaded={{}} />);
    await show(<Page loaded={{}} />);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(page.textContent).toBe('a');
    expect(logged).toHaveBeenCalled();
    await close();
  });
});
