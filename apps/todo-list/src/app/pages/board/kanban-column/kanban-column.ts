import { AddTaskForm } from '@components/add-task-form/add-task-form';
import { createTaskCard } from '@components/task-card/task-card';
import type { DropZoneController, ReadonlySignal } from '@control.ts/signals';
import { $$, attachDropZone, BaseComponent, button$, div$, span$, syncKeyedList } from '@control.ts/signals';
import type { ColumnDef, ColumnId, Task } from '@interfaces/task.interface';

import styles from './kanban-column.module.scss';

interface Props {
  def: ColumnDef;
  tasks: ReadonlySignal<Task[]>;
  cardPool: Map<string, BaseComponent>;
  onDropTask: (taskId: string, targetColumnId: ColumnId, index: number) => void;
  onAddTask: (task: Task) => void;
  onSortByPriority?: (columnId: ColumnId) => void;
}

class KanbanColumnComponent extends BaseComponent {
  public readonly cardsContainer: BaseComponent;
  public readonly dropZone: DropZoneController;

  constructor({ def, tasks, cardPool, onDropTask, onAddTask, onSortByPriority }: Props) {
    const cardsContainer = div$({ className: styles.cards, 'data-column-id': def.id });

    const dropZone = attachDropZone(cardsContainer, {
      orientation: 'vertical',
      onDragOver: () => cardsContainer.node.classList.add('drop-zone-active'),
      onDragLeave: () => cardsContainer.node.classList.remove('drop-zone-active'),
      onDrop: (draggable, _zone, index) => {
        cardsContainer.node.classList.remove('drop-zone-active');
        const taskId = draggable.node.dataset['taskId'];
        if (taskId) {
          onDropTask(taskId, def.id, index);
        }
      },
    });

    const addForm = AddTaskForm({
      columnId: def.id,
      onAdd: (task) => onAddTask(task),
    });

    super({ className: styles.column, style: { borderTop: `3px solid ${def.accentColor}` } });
    this.cardsContainer = cardsContainer;
    this.dropZone = dropZone;

    this.appendChildren([
      div$(
        { className: styles.header },
        span$({ className: styles.dot, style: { background: def.accentColor } }),
        span$({ className: styles.title, txt: def.title }),
        onSortByPriority
          ? button$({
              type: 'button',
              className: styles.count,
              txt: '↕',
              title: 'Sort by priority',
              'aria-label': `Sort ${def.title} by priority`,
              onclick: () => onSortByPriority(def.id),
            })
          : null,
        span$({ className: styles.count, textContent: $$(() => String(tasks.value.length)) }),
      ),
      cardsContainer,
      div$({ className: styles.formWrapper }, addForm),
    ]);

    syncKeyedList(cardsContainer, {
      items: tasks,
      key: (task) => task.id,
      render: (task) => createTaskCard(task),
      pool: cardPool,
      disposeRemoved: false,
    });
  }
}

export const KanbanColumn = (props: Props) => new KanbanColumnComponent(props);
export type { KanbanColumnComponent };
