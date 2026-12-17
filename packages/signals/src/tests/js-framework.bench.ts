import { bench, describe, expect } from 'vitest';

import { a$, span$, td$, tr$ } from '../component-tags';
import { $, $$, type Signal } from '../signals';

interface RowData {
  id: number;
  label: Signal<string>;
}

const rowCount = 1000;

function buildData(firstId = 1): RowData[] {
  return Array.from({ length: rowCount }, (_, index) => {
    const id = firstId + index;
    return { id, label: $(`Row ${id}`) };
  });
}

function row(item: RowData, selectedId: Signal<number | null>) {
  const removeIcon = span$({ className: 'remove', txt: '❌' });
  removeIcon.setAttribute('aria-hidden', 'true');
  return tr$(
    { className: $$(() => (selectedId.value === item.id ? 'danger' : '')) },
    td$({ className: 'col-md-1', txt: item.id.toString() }),
    td$({ className: 'col-md-4' }, a$({ className: 'lbl', txt: item.label })),
    td$({ className: 'col-md-1' }, a$({ className: 'remove' }, removeIcon)),
    td$({ className: 'col-md-6' }),
  );
}

function prepareRows(renderInitialRows: boolean) {
  const tbody = document.createElement('tbody');
  const data = buildData();
  const selectedId = $<number | null>(null);
  const initialRows = renderInitialRows ? data.map((item) => row(item, selectedId)) : [];
  tbody.append(...initialRows.map((component) => component.node));

  return { tbody, data, selectedId, initialRows, renderedRows: initialRows };
}

type Fixture = ReturnType<typeof prepareRows>;

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new RangeError(`Missing benchmark item at ${index}`);
  return item;
}

function measureRows(
  name: string,
  renderInitialRows: boolean,
  measure: (fixture: Fixture) => void,
  verify: (fixture: Fixture) => void,
  prepare?: (fixture: Fixture) => void,
) {
  let fixture: Fixture;
  bench(name, () => measure(fixture), {
    // Limit iterations because creating a fresh table outside the timer is expensive.
    time: 0,
    iterations: 30,
    warmupTime: 0,
    warmupIterations: 10,
    setup(task, mode) {
      // Surface warmup failures. During measurement Vitest listens for Tinybench's error event.
      task.bench.throws = mode === 'warmup';
      // Vitest supplies Tinybench's cycle hook. These hooks run around each timed sample.
      task.opts.beforeEach = () => {
        fixture = prepareRows(renderInitialRows);
        prepare?.(fixture);
      };
      task.opts.afterEach = () => {
        try {
          verify(fixture);
        } finally {
          for (const component of new Set([...fixture.initialRows, ...fixture.renderedRows])) {
            component.destroy();
          }
        }
      };
    },
  });
}

describe('js-framework-benchmark operations', () => {
  measureRows(
    'create 1000 rows',
    false,
    (fixture) => {
      fixture.renderedRows = fixture.data.map((item) => row(item, fixture.selectedId));
      fixture.tbody.append(...fixture.renderedRows.map((component) => component.node));
    },
    ({ tbody }) => {
      expect(tbody.childElementCount).toBe(rowCount);
      expect(tbody.lastElementChild?.querySelector('.lbl')?.textContent).toBe('Row 1000');
    },
  );

  measureRows(
    'replace all rows',
    true,
    (fixture) => {
      fixture.renderedRows = fixture.data.map((item) => row(item, fixture.selectedId));
      fixture.tbody.replaceChildren(...fixture.renderedRows.map((component) => component.node));
    },
    ({ tbody, initialRows }) => {
      expect(tbody.childElementCount).toBe(rowCount);
      expect(tbody.contains(at(initialRows, 0).node)).toBe(false);
      expect(tbody.firstElementChild?.querySelector('.lbl')?.textContent).toBe('Row 1001');
    },
    (fixture) => {
      fixture.data = buildData(rowCount + 1);
    },
  );

  measureRows(
    'partial update (every 10th row)',
    true,
    ({ data }) => {
      for (let index = 0; index < data.length; index += 10) {
        at(data, index).label.value += ' !!!';
      }
    },
    ({ tbody }) => {
      const updated = [...tbody.querySelectorAll('.lbl')].filter((label) => label.textContent?.endsWith(' !!!'));
      expect(updated).toHaveLength(rowCount / 10);
      expect(updated.at(-1)?.textContent).toBe('Row 991 !!!');
    },
  );

  measureRows(
    'select row',
    true,
    ({ data, selectedId }) => {
      selectedId.value = at(data, 499).id;
    },
    ({ tbody, initialRows }) => {
      expect(tbody.querySelectorAll('.danger')).toHaveLength(1);
      expect(tbody.querySelector('.danger')).toBe(at(initialRows, 499).node);
    },
    ({ data, selectedId }) => {
      selectedId.value = at(data, 1).id;
    },
  );

  measureRows(
    'swap rows (1 and 998)',
    true,
    ({ tbody, data, initialRows }) => {
      const first = at(initialRows, 1).node;
      const second = at(initialRows, 998).node;
      const next = second.nextSibling;
      const firstItem = at(data, 1);
      data[1] = at(data, 998);
      data[998] = firstItem;
      tbody.insertBefore(second, first);
      tbody.insertBefore(first, next);
    },
    ({ tbody, data, initialRows }) => {
      expect(tbody.childElementCount).toBe(rowCount);
      expect(tbody.children[1]).toBe(at(initialRows, 998).node);
      expect(tbody.children[998]).toBe(at(initialRows, 1).node);
      expect(at(data, 1).id).toBe(999);
      expect(at(data, 998).id).toBe(2);
    },
  );

  measureRows(
    'remove row',
    true,
    ({ initialRows }) => {
      at(initialRows, 499).destroy();
    },
    ({ tbody, initialRows }) => {
      expect(tbody.childElementCount).toBe(rowCount - 1);
      expect(tbody.children[499]).toBe(at(initialRows, 500).node);
    },
  );

  measureRows(
    'clear rows',
    true,
    ({ tbody }) => {
      tbody.replaceChildren();
    },
    ({ tbody }) => {
      expect(tbody.childElementCount).toBe(0);
    },
  );
});
