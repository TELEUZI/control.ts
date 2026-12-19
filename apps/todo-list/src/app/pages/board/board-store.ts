import type { ReadonlySignal, Signal } from '@control.ts/signals';
import { $, $$ } from '@control.ts/signals';
import type { ColumnDef, ColumnId, Priority, Task } from '@interfaces/task.interface';

import { COLUMN_DEFS, SEED_TASKS } from '../../../data';

const PRIORITY_RANK: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export class BoardStore {
  public readonly columns: Signal<ColumnDef[]> = $([...COLUMN_DEFS]);
  public readonly tasks: Signal<Task[]> = $(SEED_TASKS.map((t) => ({ ...t })));

  public readonly totalCount: ReadonlySignal<number> = $$(() => this.tasks.value.length);
  public readonly doneCount: ReadonlySignal<number> = $$(
    () => this.tasks.value.filter((t) => t.columnId === 'done').length,
  );

  public getColumnTasks(columnId: ColumnId): ReadonlySignal<Task[]> {
    return $$(() => this.tasks.value.filter((t) => t.columnId === columnId));
  }

  public addTask(task: Task): void {
    this.tasks.value = [...this.tasks.value, task];
  }

  public moveTask(taskId: string, targetColumnId: ColumnId, targetIndex: number): void {
    const task = this.tasks.value.find((t) => t.id === taskId);
    if (!task) return;

    const remaining = this.tasks.value.filter((t) => t.id !== taskId);
    const moved: Task = { ...task, columnId: targetColumnId };
    const targetColTasks = remaining.filter((t) => t.columnId === targetColumnId);
    const clampedIndex = Math.max(0, Math.min(targetColTasks.length, targetIndex));

    if (clampedIndex >= targetColTasks.length) {
      this.tasks.value = [...remaining, moved];
      return;
    }

    const referenceTask = targetColTasks[clampedIndex];
    const insertAt = referenceTask ? remaining.indexOf(referenceTask) : remaining.length;
    const nextTasks = [...remaining];
    nextTasks.splice(insertAt === -1 ? nextTasks.length : insertAt, 0, moved);
    this.tasks.value = nextTasks;
  }

  public sortColumnByPriority(columnId: ColumnId): void {
    const sortedColTasks = this.tasks.value
      .filter((t) => t.columnId === columnId)
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);

    let colIdx = 0;
    this.tasks.value = this.tasks.value.map((t) => (t.columnId === columnId ? sortedColTasks[colIdx++]! : t));
  }

  public reorderColumns(order: ColumnId[]): void {
    const byId = new Map(this.columns.value.map((col) => [col.id, col]));
    const reordered: ColumnDef[] = [];
    for (const id of order) {
      const col = byId.get(id);
      if (col) {
        reordered.push(col);
        byId.delete(id);
      }
    }
    for (const col of byId.values()) {
      reordered.push(col);
    }
    this.columns.value = reordered;
  }
}
