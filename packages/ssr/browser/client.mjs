import { hydrate, hydrateIslands, replayQueuedEvents } from '@control.ts/ssr/client';

import { buildForm, buildTable } from './components.mjs';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function testIslands() {
  const cells = [...document.querySelectorAll('tbody > tr > td')];
  const ids = cells.map((cell) => cell.id);
  assert(ids.length === 2 && ids.every(Boolean) && ids[0] !== ids[1], 'Missing or duplicate island IDs');
  const islands = hydrateIslands(
    { UserTable: () => buildTable },
    { mismatchStrategy: 'throw', replayEvents: replayQueuedEvents },
  );
  assert(islands.hydrated.size === 2, 'Expected both tables to hydrate');
  assert(
    cells.every((cell, i) => document.getElementById(ids[i]) === cell),
    'Table cells or IDs replaced',
  );
  islands.destroy();
}

function testForm() {
  const root = document.getElementById('form-root');
  const form = root.querySelector('form');
  const field = form.querySelector('input');
  const checkbox = form.querySelector('#agree');
  const button = form.querySelector('button');
  let invalid = 0;
  field.addEventListener('invalid', () => invalid++);
  button.click();
  assert(invalid === 1, 'Expected one native validation attempt');
  form.querySelector('label').click();
  assert(checkbox.checked, 'Label activation failed');
  field.value = '42';
  field.focus();
  field.setSelectionRange(1, 2);
  form.requestSubmit(button);
  button.click();

  const events = [];
  const cancellations = [];
  const result = hydrate(
    root,
    () => {
      const app = buildForm();
      app.querySelector('button').addEventListener('click', (e) => e.preventDefault(), { once: true });
      app.addEventListener('click', (e) => {
        if (e.target === button) cancellations.push(e.defaultPrevented);
      });
      for (const type of ['click', 'input', 'change']) {
        app.querySelector('#agree').addEventListener(type, (e) => events.push(type + '=' + e.target.checked));
      }
      app.addEventListener('submit', (e) => {
        e.preventDefault();
        events.push(e.submitter === button ? 'submit' : 'wrong submitter');
      });
      return app;
    },
    { replayEvents: replayQueuedEvents },
  );

  assert(result.hydrated && !result.mismatches.length, 'Unexpected hydration mismatch');
  assert(root.querySelector('input') === field && field.value === '42', 'User edit lost');
  assert(document.activeElement === field && field.selectionStart === 1 && field.selectionEnd === 2, 'Selection lost');
  assert(checkbox.checked, 'Checkbox toggled twice');
  assert(cancellations.join() === 'true,false', 'Delegated handlers saw ' + cancellations.join());
  assert(events.join() === 'click=true,input=true,change=true,submit,submit', 'Unexpected replay ' + events.join());
}

try {
  testIslands();
  testForm();
  document.body.textContent = 'PASS';
} catch (error) {
  document.body.textContent = String(error.stack ?? error);
}
