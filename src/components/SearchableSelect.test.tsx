import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SearchableSelect } from './SearchableSelect';
afterEach(cleanup);
it('filters, selects by keyboard and does not submit its enclosing form', () => {
  const onChange = vi.fn();
  const submit = vi.fn();
  render(
    <form onSubmit={submit}>
      <SearchableSelect
        label="Category"
        value=""
        onChange={onChange}
        options={[
          { value: '1', label: 'Tea' },
          { value: '2', label: 'Milk' },
          { value: '3', label: 'Sugar' },
        ]}
      />
    </form>
  );
  const field = screen.getByRole('combobox');
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: 'mi' } });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('2');
  expect(submit).not.toHaveBeenCalled();
});
it('opens initial choices with space and offers inline creation', () => {
  const create = vi.fn();
  render(
    <SearchableSelect
      label="Category"
      value=""
      onChange={vi.fn()}
      onCreate={create}
      createLabel="Create category"
      options={[{ value: '1', label: 'Tea' }]}
    />
  );
  const field = screen.getByRole('combobox');
  fireEvent.keyDown(field, { key: ' ' });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  fireEvent.click(screen.getByText('Create category'));
  expect(create).toHaveBeenCalledOnce();
});
it('bounds arrow navigation and leaves composition Enter alone', () => {
  const change = vi.fn();
  render(
    <SearchableSelect
      label="Category"
      value=""
      onChange={change}
      options={[
        { value: '1', label: 'Tea' },
        { value: '2', label: 'Milk' },
      ]}
    />
  );
  const field = screen.getByRole('combobox');
  fireEvent.focus(field);
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(change).toHaveBeenCalledWith('2');
});

it('retains multi-selection across repeated choices, skips disabled options, and reports removal', () => {
  const changed = vi.fn();
  const opts = [
    { value: 'a', label: 'Rice' },
    { value: 'x', label: 'Unavailable', disabled: true },
    { value: 'b', label: 'Pulses' },
  ];
  function Field() {
    const [value, setValue] = React.useState<readonly string[]>(['a']);
    return (
      <SearchableSelect
        label="Items"
        multiple
        value={value}
        options={opts}
        onChange={(v) => {
          setValue(v);
          changed(v);
        }}
      />
    );
  }
  render(<Field />);
  const field = screen.getByRole('combobox');
  fireEvent.focus(field);
  expect(screen.getByRole('listbox').getAttribute('aria-multiselectable')).toBe('true');
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(changed).toHaveBeenCalledWith(['a', 'b']);
  fireEvent.click(screen.getByText('Rice'));
  expect(changed).toHaveBeenLastCalledWith(['b']);
  fireEvent.keyDown(field, { key: 'Escape' });
  expect((field as HTMLInputElement).value).toBe('Pulses');
});
it('retains a remote selected label across lookup pages and associates field feedback with its combobox', () => {
  const search = vi.fn();
  const change = vi.fn();
  const base = {
    label: 'Supplier',
    value: '9',
    onSearch: search,
    onChange: change,
    error: 'Supplier restricted',
    required: true,
  };
  const view = render(
    <SearchableSelect {...base} options={[{ value: '9', label: 'Initial supplier' }]} />
  );
  const field = screen.getByRole('combobox') as HTMLInputElement;
  expect(field.value).toBe('Initial supplier');
  view.rerender(<SearchableSelect {...base} options={[{ value: '2', label: 'Other supplier' }]} />);
  expect(field.value).toBe('Initial supplier');
  expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe(
    'Supplier restricted'
  );
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: 'Other' } });
  expect(search).toHaveBeenLastCalledWith('Other');
  fireEvent.click(screen.getByText('Other supplier'));
  expect(change).toHaveBeenCalledWith('2');
  expect(search).toHaveBeenLastCalledWith('');
});
it('closes a portal list when its Ionic page becomes hidden, an outside pointer is pressed, or the viewport changes', async () => {
  const view = render(
    <section className="ion-page">
      <SearchableSelect
        label="Customer"
        value=""
        required
        onChange={vi.fn()}
        options={[{ value: '1', label: 'One' }]}
      />
    </section>
  );
  const input = screen.getByRole('combobox') as HTMLInputElement;
  const page = view.container.querySelector('section')!;
  expect(input.validity.valid).toBe(false);
  fireEvent.focus(input);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(input);
  fireEvent.resize(window);
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(input);
  page.setAttribute('aria-hidden', 'true');
  await vi.waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
});

it('keeps a visible modal choice attached during focus scrolling and closes it once the field scrolls away', () => {
  const choose = vi.fn();
  render(
    <div role="dialog" aria-label="Label editor">
      <SearchableSelect
        label="Preset"
        value=""
        onChange={choose}
        options={[{ value: 'packed', label: 'Store packed' }]}
      />
    </div>
  );
  const field = screen.getByRole('combobox');
  const modal = screen.getByRole('dialog');
  vi.spyOn(modal, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 700));
  const bounds = vi
    .spyOn(field, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, 150, 240, 40));
  fireEvent.click(field);
  bounds.mockReturnValue(new DOMRect(10, 120, 240, 40));
  fireEvent.scroll(window);
  expect(field.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByText('Store packed'));
  expect(choose).toHaveBeenCalledWith('packed');
  fireEvent.click(field);
  bounds.mockReturnValue(new DOMRect(10, -80, 240, 40));
  fireEvent.scroll(window);
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('keeps the language picker usable while the Ionic page scrolls to the focused input', () => {
  const changeLanguage = vi.fn();
  render(
    React.createElement(
      'ion-content',
      null,
      <SearchableSelect
        label="Language"
        value="en"
        onChange={changeLanguage}
        options={[
          { value: 'en', label: 'English' },
          { value: 'hi', label: 'हिंदी' },
        ]}
      />
    )
  );
  const field = screen.getByRole('combobox');
  const content = field.closest('ion-content')!;
  vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 80, 390, 500));
  const bounds = vi
    .spyOn(field, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(25, 320, 290, 45));
  fireEvent.focus(field);
  bounds.mockReturnValue(new DOMRect(25, 240, 290, 45));
  fireEvent.scroll(window);
  fireEvent.change(field, { target: { value: 'हिंदी' } });
  expect(screen.getByRole('option', { name: 'हिंदी' })).toBeTruthy();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(changeLanguage).toHaveBeenCalledWith('hi');
  fireEvent.click(field);
  bounds.mockReturnValue(new DOMRect(25, 590, 290, 45));
  fireEvent.scroll(window);
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('opens above a low field and keeps the keyboard highlight in view in either direction', () => {
  const choose = vi.fn();
  render(
    <SearchableSelect
      label="Pack"
      value=""
      onChange={choose}
      options={[
        { value: 'old', label: 'Discontinued', disabled: true },
        { value: 'small', label: 'Small pack' },
        { value: 'large', label: 'Large pack' },
      ]}
    />
  );
  const field = screen.getByRole('combobox');
  vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(20, window.innerHeight - 50, 200, 40)
  );
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  const popup = document.getElementById(field.id + '-popup')!;
  expect(popup.style.bottom).toBe('54px');
  const choices = screen.getAllByRole('option');
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 100, 200, 100));
  vi.spyOn(choices[1], 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 80, 200, 30));
  vi.spyOn(choices[2], 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 200, 200, 40));
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(choose).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  popup.scrollTop = 0;
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(popup.scrollTop).toBe(40);
  fireEvent.scroll(popup);
  fireEvent.pointerDown(choices[1]);
  expect(field.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  expect(popup.scrollTop).toBe(20);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(choose).toHaveBeenCalledWith('small');
});

it('detaches Ionic scroll listeners on close and ignores scroll containers resolved after closing', async () => {
  const view = render(
    React.createElement(
      'ion-content',
      null,
      <SearchableSelect label="Pack" value="" onChange={vi.fn()} options={[]} />
    )
  );
  const content = view.container.querySelector('ion-content')!;
  const scroller = document.createElement('div');
  const subscribe = vi.spyOn(scroller, 'addEventListener');
  const unsubscribe = vi.spyOn(scroller, 'removeEventListener');
  let resolveScroll!: (element: HTMLElement) => void;
  const pending = new Promise<HTMLElement>((resolve) => {
    resolveScroll = resolve;
  });
  content.getScrollElement = vi.fn().mockResolvedValueOnce(scroller).mockReturnValueOnce(pending);
  const field = screen.getByRole('combobox');
  fireEvent.click(field);
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1));
  fireEvent.scroll(scroller);
  expect(field.getAttribute('aria-expanded')).toBe('false');
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  fireEvent.click(field);
  fireEvent.keyDown(field, { key: 'Escape' });
  resolveScroll(scroller);
  await pending;
  expect(subscribe).toHaveBeenCalledTimes(1);
});
