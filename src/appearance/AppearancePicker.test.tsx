import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppearancePicker } from './AppearancePicker';
import { VISUAL_STYLES } from './styles';
const labels = {
  label: 'Visual style',
  bazaar: 'Modern Bazaar',
  classic: 'Classic Blue',
  sand: 'Warm Sand',
};
beforeEach(() => {
  localStorage.clear();
  document.body.classList.add('dark');
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            styles: [{ id: 'bazaar' }, { id: 'classic' }, { id: 'sand' }, { id: 'untrusted' }],
          },
        }),
      })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.body.dataset.visualStyle;
  document.body.classList.remove('dark');
});
it('uses the same safe styles and persists presentation without changing dark mode', async () => {
  render(<AppearancePicker labels={labels} catalogueUrl="/public/appearance" />);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(
    [...screen.getByRole('combobox').querySelectorAll('option')].map((option) => option.value)
  ).toEqual([...VISUAL_STYLES]);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'classic' } });
  expect(document.body.dataset.visualStyle).toBe('classic');
  expect(localStorage.getItem('kirana-visual-style')).toBe('classic');
  expect(document.body.classList.contains('dark')).toBe(true);
  expect(fetch).toHaveBeenCalledWith(
    '/public/appearance',
    expect.objectContaining({ credentials: 'omit' })
  );
});
it('restores a valid preference and ignores unknown saved styles', () => {
  localStorage.setItem('kirana-visual-style', 'sand');
  const view = render(<AppearancePicker labels={labels} catalogueUrl="/public/appearance" />);
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('sand');
  view.unmount();
  localStorage.setItem('kirana-visual-style', 'injected-css');
  render(<AppearancePicker labels={labels} catalogueUrl="/public/appearance" />);
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('bazaar');
});
it('keeps the fallback usable when the API is unavailable', async () => {
  vi.mocked(fetch).mockRejectedValue(new Error('offline'));
  render(<AppearancePicker labels={labels} catalogueUrl="/public/appearance" />);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'sand' } });
  await waitFor(() => expect(document.body.dataset.visualStyle).toBe('sand'));
  expect(screen.getAllByRole('option')).toHaveLength(3);
});

it('keeps retained page headers and browser tabs in sync', () => {
  render(
    <>
      <AppearancePicker labels={labels} catalogueUrl="/public/appearance" />
      <AppearancePicker labels={labels} catalogueUrl="/public/appearance" />
    </>
  );
  const controls = screen.getAllByRole('combobox') as HTMLSelectElement[];
  fireEvent.change(controls[0], { target: { value: 'sand' } });
  expect(controls.map((control) => control.value)).toEqual(['sand', 'sand']);
  fireEvent(
    window,
    new StorageEvent('storage', { key: 'kirana-visual-style', newValue: 'classic' })
  );
  expect(controls.map((control) => control.value)).toEqual(['classic', 'classic']);
});
