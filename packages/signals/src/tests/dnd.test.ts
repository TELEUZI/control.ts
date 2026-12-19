import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  attachDraggable as attachDraggableFromSubpath,
  attachDropZone as attachDropZoneFromSubpath,
  makeDraggable as makeDraggableFromSubpath,
  makeDropZone as makeDropZoneFromSubpath,
} from '../dnd';
import {
  $,
  $$,
  attachDraggable,
  attachDropZone,
  BaseComponent,
  div$,
  DragDropManager,
  makeDraggable,
  makeDropZone,
  span$,
  syncKeyedList,
} from '../index';

afterEach(() => {
  DragDropManager.reset();
  document.body.replaceChildren();
});

describe('DnD with reactive Signals', () => {
  it('preserves Signal bindings and component identity when attaching makeDraggable and makeDropZone', () => {
    const label = $('Initial Task');
    const zoneTitle = $('To Do');
    const onDrop = vi.fn();

    const card = new BaseComponent({ tag: 'div', txt: label });
    const cardNode = card.node;
    const source = makeDropZone(new BaseComponent({ tag: 'div' }), {});
    const target = makeDropZone(new BaseComponent({ tag: 'div', 'data-title': zoneTitle }), { onDrop });
    source.append(card);
    makeDraggable(card, {});
    document.body.append(source.node, target.node);

    expect(card.node).toBe(cardNode);
    expect(card.node.textContent).toBe('Initial Task');
    expect(target.node.getAttribute('data-title')).toBe('To Do');

    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn().mockReturnValue(target.node);
    try {
      card.node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 10, clientY: 10 }));
    } finally {
      document.elementFromPoint = originalElementFromPoint;
    }

    expect(card.parent).toBe(target);
    expect(onDrop).toHaveBeenCalledExactlyOnceWith(card, target, 0);

    label.value = 'Updated After Drop';
    zoneTitle.value = 'Done';
    expect(card.node.textContent).toBe('Updated After Drop');
    expect(target.node.getAttribute('data-title')).toBe('Done');
  });

  it('re-exports DnD helpers from the ../dnd subpath entry', () => {
    expect(attachDraggableFromSubpath).toBe(attachDraggable);
    expect(attachDropZoneFromSubpath).toBe(attachDropZone);
    expect(makeDraggableFromSubpath).toBe(makeDraggable);
    expect(makeDropZoneFromSubpath).toBe(makeDropZone);

    const card = div$({ txt: 'Subpath card' });
    const zone = div$({});
    const dragCtrl = attachDraggableFromSubpath(card, {});
    const zoneCtrl = attachDropZoneFromSubpath(zone, {});

    expect(dragCtrl.isDraggableEnabled()).toBe(true);
    expect(dragCtrl.component).toBe(card);
    expect(zoneCtrl.component).toBe(zone);
    expect(typeof dragCtrl.detach).toBe('function');
    expect(typeof zoneCtrl.detach).toBe('function');

    dragCtrl.detach();
    zoneCtrl.detach();
    card.destroy();
    zone.destroy();
  });
});

describe('Kanban model + shared card pool + attachable DnD integration', () => {
  type ColumnId = 'todo' | 'in-progress' | 'done';
  type Priority = 'high' | 'medium' | 'low';

  interface Task {
    id: string;
    title: string;
    priority: Priority;
    columnId: ColumnId;
  }

  const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

  it('keeps model, DOM order, counts, and card/column instances in sync across mouse DnD, keyboard DnD, sort, and column reorder', () => {
    const columns = $<ColumnId[]>(['todo', 'in-progress', 'done']);
    const tasks = $<Task[]>([
      { id: 'T-1', title: 'Low todo', priority: 'low', columnId: 'todo' },
      { id: 'T-2', title: 'High todo', priority: 'high', columnId: 'todo' },
      { id: 'T-3', title: 'Med prog', priority: 'medium', columnId: 'in-progress' },
      { id: 'T-4', title: 'Done task', priority: 'high', columnId: 'done' },
    ]);

    const totalCount = $$(() => tasks.value.length);
    const doneCount = $$(() => tasks.value.filter((t) => t.columnId === 'done').length);
    const getColumnTasks = (columnId: ColumnId) => $$(() => tasks.value.filter((t) => t.columnId === columnId));

    const moveTask = (taskId: string, targetColumnId: ColumnId, targetIndex: number): void => {
      const task = tasks.value.find((t) => t.id === taskId);
      if (!task) return;
      const remaining = tasks.value.filter((t) => t.id !== taskId);
      const moved: Task = { ...task, columnId: targetColumnId };
      const targetColTasks = remaining.filter((t) => t.columnId === targetColumnId);
      const clampedIndex = Math.max(0, Math.min(targetColTasks.length, targetIndex));
      if (clampedIndex >= targetColTasks.length) {
        tasks.value = [...remaining, moved];
        return;
      }
      const ref = targetColTasks[clampedIndex]!;
      const insertAt = remaining.indexOf(ref);
      const next = [...remaining];
      next.splice(insertAt, 0, moved);
      tasks.value = next;
    };

    const sortColumnByPriority = (columnId: ColumnId): void => {
      const sorted = tasks.value
        .filter((t) => t.columnId === columnId)
        .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
      let idx = 0;
      tasks.value = tasks.value.map((t) => (t.columnId === columnId ? sorted[idx++]! : t));
    };

    const cardPool = new Map<string, BaseComponent>();
    const cardRenderCount = vi.fn();
    const renderCard = (task: Task): BaseComponent => {
      cardRenderCount();
      const card = div$({ 'data-task-id': task.id, tabIndex: 0, txt: task.title });
      attachDraggable(card, { dragClass: 'drag-source', ghostClass: 'dragging-ghost' });
      return card;
    };

    const columnMap = new Map<ColumnId, { root: BaseComponent; list: BaseComponent; countBadge: BaseComponent }>();
    const board = div$({});

    syncKeyedList(board, {
      items: columns,
      key: (id) => id,
      render: (colId) => {
        const colTasks = getColumnTasks(colId);
        const countBadge = span$({ textContent: $$(() => String(colTasks.value.length)) });
        const list = div$({ 'data-column-id': colId });
        attachDropZone(list, {
          orientation: 'vertical',
          onDrop: (draggable, _zone, index) => {
            const taskId = draggable.node.dataset['taskId'];
            if (taskId) moveTask(taskId, colId, index);
          },
        });
        syncKeyedList(list, {
          items: colTasks,
          key: (task) => task.id,
          render: renderCard,
          pool: cardPool,
          disposeRemoved: false,
        });
        const root = div$({ 'data-col': colId }, countBadge, list);
        columnMap.set(colId, { root, list, countBadge });
        return root;
      },
    });

    document.body.append(board.node);

    expect(cardRenderCount).toHaveBeenCalledTimes(4);
    expect(totalCount.value).toBe(4);
    expect(doneCount.value).toBe(1);

    const cardT1 = cardPool.get('T-1')!;
    const cardT2 = cardPool.get('T-2')!;
    const cardT3 = cardPool.get('T-3')!;
    const cardT4 = cardPool.get('T-4')!;
    const nodeT1 = cardT1.node;
    const nodeT2 = cardT2.node;

    const todoList = columnMap.get('todo')!.list;
    const inProgList = columnMap.get('in-progress')!.list;
    const doneList = columnMap.get('done')!.list;

    // Mock geometry for mouse reorder within 'todo' (move T-1 below T-2)
    vi.spyOn(cardT1.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20));
    vi.spyOn(cardT2.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 30, 100, 20));

    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn().mockReturnValue(todoList.node);
    try {
      cardT1.node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 5, clientY: 5 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 45 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 5, clientY: 45 }));
    } finally {
      document.elementFromPoint = originalElementFromPoint;
    }

    expect(getColumnTasks('todo').value.map((t) => t.id)).toEqual(['T-2', 'T-1']);
    expect(todoList.children).toEqual([cardT2, cardT1]);
    expect(cardT1.node).toBe(nodeT1);
    expect(cardRenderCount).toHaveBeenCalledTimes(4);

    // Mouse move T-1 from 'todo' to 'done'
    vi.spyOn(cardT4.node, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20));
    document.elementFromPoint = vi.fn().mockReturnValue(doneList.node);
    try {
      cardT1.node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 5, clientY: 5 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 30 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 5, clientY: 30 }));
    } finally {
      document.elementFromPoint = originalElementFromPoint;
    }

    expect(doneCount.value).toBe(2);
    expect(columnMap.get('todo')!.countBadge.node.textContent).toBe('1');
    expect(columnMap.get('done')!.countBadge.node.textContent).toBe('2');
    expect(doneList.children).toEqual([cardT4, cardT1]);
    expect(cardT1.node).toBe(nodeT1);
    expect(cardRenderCount).toHaveBeenCalledTimes(4);

    // Keyboard move T-2 from 'todo' to 'in-progress' (Space -> ArrowRight -> Space)
    cardT2.node.focus();
    cardT2.node.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));

    expect(getColumnTasks('todo').value).toEqual([]);
    expect(getColumnTasks('in-progress').value.map((t) => t.id)).toEqual(['T-2', 'T-3']);
    expect(inProgList.children).toEqual([cardT2, cardT3]);
    expect(cardT2.node).toBe(nodeT2);
    expect(cardRenderCount).toHaveBeenCalledTimes(4);

    // Sort 'in-progress' by priority (T-2 is high, T-3 is medium; move T-3 above T-2 first then sort)
    moveTask('T-3', 'in-progress', 0);
    expect(inProgList.children).toEqual([cardT3, cardT2]);
    sortColumnByPriority('in-progress');
    expect(getColumnTasks('in-progress').value.map((t) => t.id)).toEqual(['T-2', 'T-3']);
    expect(inProgList.children).toEqual([cardT2, cardT3]);
    expect(cardT2.node).toBe(nodeT2);
    expect(cardRenderCount).toHaveBeenCalledTimes(4);

    // Reorder columns -> preserves column & card instances and keeps doneCount accurate
    const todoColRoot = columnMap.get('todo')!.root;
    const doneColRoot = columnMap.get('done')!.root;
    columns.value = ['done', 'todo', 'in-progress'];
    expect(board.children[0]).toBe(doneColRoot);
    expect(board.children[1]).toBe(todoColRoot);
    expect(doneList.children).toEqual([cardT4, cardT1]);
    expect(doneCount.value).toBe(2);
    expect(totalCount.value).toBe(4);
    expect(cardRenderCount).toHaveBeenCalledTimes(4);

    board.destroy();
  });
});
