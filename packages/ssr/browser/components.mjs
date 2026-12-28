import { table$, tbody$, td$, tr$ } from '@control.ts/signals';
import { createId } from '@control.ts/ssr';

export function buildTable() {
  return table$({}, tbody$({}, tr$({}, td$({ id: createId('name'), txt: 'Ada' }))));
}

// The same creation order must work with both SsrDocument and native DOM nodes.
export function buildForm() {
  const form = document.createElement('form');
  const field = document.createElement('input');
  field.required = true;
  const text = document.createTextNode(' units');
  form.appendChild(text);
  form.insertBefore(field, text);

  const label = document.createElement('label');
  label.htmlFor = 'agree';
  label.textContent = 'Agree';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'agree';
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = 'Save';
  form.append(label, checkbox, button);
  return form;
}
