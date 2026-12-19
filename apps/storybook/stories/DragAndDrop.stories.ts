import '@control.ts/control/dnd/dnd.css';

import {
  $,
  $$,
  attachDraggable,
  attachDropZone,
  type BaseComponent,
  div$,
  p$,
  span$,
  syncKeyedList,
} from '@control.ts/signals';
import type { Meta, StoryObj } from '@storybook/html-vite';

type ColumnId = 'backlog' | 'done';

interface Task {
  id: string;
  title: string;
  columnId: ColumnId;
}

const COLUMNS: ReadonlyArray<{ id: ColumnId; label: string }> = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'done', label: 'Done' },
];

const meta: Meta = {
  title: 'Showcase/Drag and Drop',
  tags: ['autodocs'],
  render: () => {
    const tasks = $<Task[]>([
      { id: 'T-1', title: 'Audit accessibility roles', columnId: 'backlog' },
      { id: 'T-2', title: 'Wire signal bindings', columnId: 'backlog' },
      { id: 'T-3', title: 'Verify keyed list reconciliation', columnId: 'backlog' },
      { id: 'T-4', title: 'Publish design-system tests', columnId: 'done' },
    ]);

    const totalCount = $$(() => tasks.value.length);
    const backlogCount = $$(() => tasks.value.filter((task) => task.columnId === 'backlog').length);
    const doneCount = $$(() => tasks.value.filter((task) => task.columnId === 'done').length);

    const moveTask = (taskId: string, targetColumnId: ColumnId, targetIndex: number): void => {
      const task = tasks.value.find((entry) => entry.id === taskId);
      if (!task) return;

      const remaining = tasks.value.filter((entry) => entry.id !== taskId);
      const moved: Task = { ...task, columnId: targetColumnId };
      const targetColumnTasks = remaining.filter((entry) => entry.columnId === targetColumnId);
      const clampedIndex = Math.max(0, Math.min(targetColumnTasks.length, targetIndex));

      if (clampedIndex >= targetColumnTasks.length) {
        tasks.value = [...remaining, moved];
        return;
      }

      const referenceTask = targetColumnTasks[clampedIndex];
      const insertAt = referenceTask ? remaining.indexOf(referenceTask) : remaining.length;
      const next = [...remaining];
      next.splice(insertAt, 0, moved);
      tasks.value = next;
    };

    const cardPool = new Map<string, BaseComponent>();

    const renderCard = (task: Task): BaseComponent => {
      const card = div$(
        {
          'data-task-id': task.id,
          tabIndex: 0,
          role: 'listitem',
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '6px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            cursor: 'grab',
            boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
          },
        },
        span$({ txt: task.title, style: { fontSize: '14px' } }),
        span$({
          txt: task.id,
          style: {
            fontSize: '11px',
            color: '#64748b',
            fontFamily: 'monospace',
          },
        }),
      );

      attachDraggable(card, {
        dragClass: 'drag-source',
        ghostClass: 'dragging-ghost',
      });

      return card;
    };

    const columnViews = COLUMNS.map((column) => {
      const columnTasks = $$(() => tasks.value.filter((task) => task.columnId === column.id));

      const list = div$({
        'data-column-id': column.id,
        role: 'list',
        style: {
          display: 'grid',
          gap: '8px',
          alignContent: 'start',
          minHeight: '180px',
          padding: '10px',
          borderRadius: '6px',
          backgroundColor: '#f8fafc',
          border: '1px solid #e2e8f0',
        },
      });

      attachDropZone(list, {
        orientation: 'vertical',
        onDrop: (draggable, _dropZone, index) => {
          const taskId = draggable.node.dataset['taskId'];
          if (taskId) {
            moveTask(taskId, column.id, index);
          }
        },
      });

      syncKeyedList(list, {
        items: columnTasks,
        key: (task) => task.id,
        render: renderCard,
        pool: cardPool,
        disposeRemoved: false,
      });

      return div$(
        {
          style: {
            display: 'grid',
            gap: '8px',
            alignContent: 'start',
          },
        },
        div$(
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontWeight: '600',
              fontSize: '14px',
            },
          },
          span$({ txt: column.label }),
          span$({
            txt: $$(() => `${columnTasks.value.length}`),
            style: {
              fontSize: '12px',
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: '#e2e8f0',
            },
          }),
        ),
        list,
      );
    });

    const root = div$(
      {
        style: {
          display: 'grid',
          gap: '12px',
          maxWidth: '640px',
          fontFamily: 'sans-serif',
        },
      },
      p$({
        txt: 'Drag cards with mouse or touch, or focus a card and use Space/Enter + Arrow keys (Escape cancels).',
        style: { margin: '0', fontSize: '13px', color: '#475569' },
      }),
      p$({
        txt: $$(() => `Total: ${totalCount.value} | Backlog: ${backlogCount.value} | Done: ${doneCount.value}`),
        style: { margin: '0', fontSize: '13px', fontWeight: '600' },
      }),
      div$(
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '16px',
          },
        },
        ...columnViews,
      ),
    );

    return root.node;
  },
};

export default meta;
type Story = StoryObj;

export const KanbanBoard: Story = {};
