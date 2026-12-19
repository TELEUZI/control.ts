import { $, $$, button$, div$, li$, span$, syncKeyedList, ul$ } from '@control.ts/signals';
import type { Meta, StoryObj } from '@storybook/html-vite';

interface ListItem {
  id: number;
  label: string;
}

const createInitialItems = (): ListItem[] => [
  { id: 1, label: 'Item 1' },
  { id: 2, label: 'Item 2' },
  { id: 3, label: 'Item 3' },
  { id: 4, label: 'Item 4' },
];

const meta: Meta = {
  title: 'Showcase/Keyed List',
  tags: ['autodocs'],
  render: () => {
    const allItems = $<ListItem[]>(createInitialItems());
    const onlyEven = $(false);
    let nextId = 5;
    let nextDomInstance = 0;

    const visibleItems = $$(() =>
      onlyEven.value ? allItems.value.filter((item) => item.id % 2 === 0) : allItems.value,
    );

    const list = ul$({
      style: {
        listStyle: 'none',
        padding: '0',
        margin: '0',
        display: 'grid',
        gap: '6px',
      },
    });

    syncKeyedList(list, {
      items: visibleItems,
      key: (item) => item.id,
      render: (item) => {
        const domInstance = ++nextDomInstance;
        return li$(
          {
            'data-item-id': item.id,
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '8px 12px',
              borderRadius: '6px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
            },
          },
          span$({ txt: `${item.label} (key: ${item.id})` }),
          span$({
            txt: `DOM instance #${domInstance}`,
            style: {
              fontSize: '12px',
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: '#e0f2fe',
              color: '#0369a1',
              fontFamily: 'monospace',
            },
          }),
        );
      },
    });

    const root = div$(
      {
        style: {
          display: 'grid',
          gap: '12px',
          maxWidth: '460px',
          fontFamily: 'sans-serif',
        },
      },
      div$(
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        button$({
          type: 'button',
          txt: 'Append +3 items',
          onclick: () => {
            const added: ListItem[] = Array.from({ length: 3 }, () => {
              const id = nextId++;
              return { id, label: `Item ${id}` };
            });
            allItems.value = [...allItems.value, ...added];
          },
        }),
        button$({
          type: 'button',
          txt: 'Reverse order',
          onclick: () => {
            allItems.value = [...allItems.value].reverse();
          },
        }),
        button$({
          type: 'button',
          txt: $$(() => (onlyEven.value ? 'Show all' : 'Filter even')),
          onclick: () => {
            onlyEven.value = !onlyEven.value;
          },
        }),
        button$({
          type: 'button',
          txt: 'Reset',
          onclick: () => {
            onlyEven.value = false;
            nextId = 5;
            allItems.value = createInitialItems();
          },
        }),
      ),
      span$({
        txt: $$(() => `Showing ${visibleItems.value.length} of ${allItems.value.length} items`),
        style: { fontSize: '13px', color: '#475569' },
      }),
      list,
    );

    return root.node;
  },
};

export default meta;
type Story = StoryObj;

export const KeyedReconciliation: Story = {};
