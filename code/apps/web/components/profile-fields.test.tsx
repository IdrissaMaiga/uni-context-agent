// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ProfileFields } from './profile-fields.tsx';

// The basic profile fields of the registration form and the completion page, in a document

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CSE = 'Mérnökinformatikus BSc (nappali, F tanterv)';
const mounted: Array<() => void> = [];

async function mount(props: Parameters<typeof ProfileFields>[0]) {
  const container = document.createElement('form');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<ProfileFields {...props} />));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

afterEach(() => {
  while (mounted.length > 0) mounted.pop()!();
});

const control = (container: HTMLElement, name: string) => container.querySelector<HTMLInputElement>(`[name=${name}]`)!;
const checkedLanguage = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[name=answerLanguage]:checked')?.value ?? null;

describe('the profile fields', () => {
  it('has no select: plain text fields, a number field for the semester and two radio buttons', async () => {
    const container = await mount({});
    expect(container.querySelector('select')).toBeNull();
    for (const name of ['name', 'programme', 'specialisation']) expect(control(container, name).type, name).toBe('text');
    expect(control(container, 'semester').type).toBe('number');
    expect(control(container, 'semester').min).toBe('1');
    expect(control(container, 'semester').max).toBe('14');
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input[name=answerLanguage]')).map(radio => [radio.type, radio.value])).toEqual([
      ['radio', 'hu'],
      ['radio', 'en']
    ]);
    // Name, programme, semester and language are required; the specialisation may stay empty
    for (const name of ['name', 'programme', 'semester', 'answerLanguage']) expect(control(container, name).required, name).toBe(true);
    expect(control(container, 'specialisation').required).toBe(false);
    expect(container.checkValidity()).toBe(false);
  });

  it('offers no suggestion list: no datalist and no list attribute', async () => {
    const container = await mount({});
    expect(container.querySelector('datalist')).toBeNull();
    expect(container.querySelector('[list]')).toBeNull();
    for (const name of ['programme', 'specialisation', 'semester']) expect(control(container, name).hasAttribute('list'), name).toBe(false);
  });

  it('keeps any typed text sent back, and shows the message of each refused field', async () => {
    const container = await mount({
      values: { name: 'Kiss Anna', programme: 'Gépészmérnök BSc', specialisation: 'Robotika', semester: '3', answerLanguage: 'en' },
      errors: { name: 'Enter your full name.', semester: 'Enter your current semester, 1 to 14.' }
    });
    expect(control(container, 'name').value).toBe('Kiss Anna');
    expect(control(container, 'programme').value).toBe('Gépészmérnök BSc');
    expect(control(container, 'specialisation').value).toBe('Robotika');
    expect(control(container, 'semester').value).toBe('3');
    expect(checkedLanguage(container)).toBe('en');
    expect(control(container, 'name').getAttribute('aria-invalid')).toBe('true');
    expect(control(container, 'name').getAttribute('aria-describedby')).toBe('name-error');
    expect(container.querySelector('#semester-error')?.textContent).toBe('Enter your current semester, 1 to 14.');
    expect(container.querySelectorAll('.field-error')).toHaveLength(2);
    expect(container.checkValidity()).toBe(true);
  });

  it('shows the former "not chosen yet" value as an empty specialisation', async () => {
    const container = await mount({ values: { programme: CSE, specialisation: 'none' } });
    expect(control(container, 'specialisation').value).toBe('');
  });
});
