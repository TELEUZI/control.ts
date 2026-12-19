import { $$, BaseComponent, div$, h1$, p$, span$, syncKeyedList } from '@control.ts/signals';

import styles from './board.module.scss';
import { BoardStore } from './board-store';
import { KanbanColumn } from './kanban-column/kanban-column';

export class BoardPageComponent extends BaseComponent {
  public readonly store: BoardStore;

  constructor(store: BoardStore = new BoardStore()) {
    const board = div$({ className: styles.board });
    const cardPool = new Map<string, BaseComponent>();

    super(
      { className: styles.page },
      // Header
      div$(
        { className: styles.header },
        div$(
          { className: styles.headerInner },
          div$({ className: styles.logo, txt: '⊞' }),
          div$(
            {},
            h1$({ className: styles.appTitle, txt: 'Kanban Board' }),
            p$({ className: styles.appSubtitle, txt: 'Powered by @control.ts/signals drag-and-drop' }),
          ),
          div$(
            { className: styles.stats },
            div$(
              { className: styles.statItem },
              span$({ className: styles.statValue, textContent: $$(() => String(store.totalCount.value)) }),
              span$({ className: styles.statLabel, txt: 'Total' }),
            ),
            div$(
              { className: styles.statItem },
              span$({ className: styles.statValue, textContent: $$(() => String(store.doneCount.value)) }),
              span$({ className: styles.statLabel, txt: 'Done' }),
            ),
          ),
        ),
      ),
      // Board wrapper
      div$(
        { className: styles.wrapper },
        div$(
          { className: styles.inner },
          // Instructions
          div$(
            { className: styles.instructions },
            span$({ className: styles.instructionItem, txt: '🖱️ Drag cards between columns' }),
            span$({ className: styles.instructionItem, txt: '↕️ Reorder within a column' }),
            span$({ className: styles.instructionItem, txt: '⠿ Grab handle to start dragging' }),
            span$({ className: styles.instructionItem, txt: '＋ Add tasks with the button below each column' }),
          ),
          // Progress bar
          div$(
            { className: styles.progressWrap },
            div$({
              className: styles.progressFill,
              style: $$(() => ({
                width:
                  store.totalCount.value > 0
                    ? `${Math.round((store.doneCount.value / store.totalCount.value) * 100)}%`
                    : '0%',
              })),
            }),
          ),
          board,
        ),
      ),
    );

    this.store = store;

    this.subscribe(() => {
      for (const card of cardPool.values()) {
        card.destroy();
      }
      cardPool.clear();
    });

    syncKeyedList(board, {
      items: store.columns,
      key: (def) => def.id,
      render: (def) =>
        KanbanColumn({
          def,
          tasks: store.getColumnTasks(def.id),
          cardPool,
          onDropTask: (taskId, colId, index) => store.moveTask(taskId, colId, index),
          onAddTask: (task) => store.addTask(task),
          onSortByPriority: (colId) => store.sortColumnByPriority(colId),
        }),
    });
  }
}

export const BoardPage = (store?: BoardStore) => new BoardPageComponent(store);
export { BoardStore };
