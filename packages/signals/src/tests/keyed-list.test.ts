import { afterEach, describe, expect, it, vi } from 'vitest';

import { $, $$, BaseComponent, div$, effect, input, syncKeyedList, untracked } from '../index';

interface Item {
  id: number;
  label: string;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('syncKeyedList', () => {
  it('appends items (12 -> 24) while preserving existing component instances and DOM nodes', () => {
    const firstPage: Item[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, label: `Item ${i + 1}` }));
    const secondPage: Item[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 13, label: `Item ${i + 13}` }));
    const items = $<Item[]>(firstPage);
    const container = div$({});
    const render = vi.fn((item: Item) => div$({ id: `item-${item.id}`, txt: item.label }));

    syncKeyedList(container, {
      items,
      key: (item) => item.id,
      render,
    });

    expect(render).toHaveBeenCalledTimes(12);
    expect(container.children).toHaveLength(12);
    const initialComponents = [...container.children];
    const initialNodes = [...container.node.children];

    items.value = [...firstPage, ...secondPage];

    expect(render).toHaveBeenCalledTimes(24);
    expect(container.children).toHaveLength(24);
    expect(container.children.slice(0, 12)).toEqual(initialComponents);
    expect([...container.node.children].slice(0, 12)).toEqual(initialNodes);
    for (let i = 0; i < 12; i++) {
      expect(container.children[i]).toBe(initialComponents[i]);
      expect(container.node.children[i]).toBe(initialNodes[i]);
    }
  });

  it('reorders items in place without recreating them and preserves focus and Signal subscriptions', () => {
    const sigA = $('Alpha');
    const sigB = $('Beta');
    const sigC = $('Gamma');
    const labelMap = new Map([
      [1, sigA],
      [2, sigB],
      [3, sigC],
    ]);
    const items = $<Item[]>([
      { id: 1, label: 'Alpha' },
      { id: 2, label: 'Beta' },
      { id: 3, label: 'Gamma' },
    ]);
    const container = div$({});
    document.body.append(container.node);

    const render = vi.fn((item: Item) =>
      div$({
        id: `row-${item.id}`,
        tabIndex: 0,
        txt: labelMap.get(item.id) ?? item.label,
      }),
    );

    syncKeyedList(container, {
      items,
      key: (item) => item.id,
      render,
    });

    const [compA, compB, compC] = container.children;
    if (!compA || !compB || !compC) throw new Error('Expected 3 rendered children');
    compA.node.focus();
    expect(document.activeElement).toBe(compA.node);

    // Move focused item A to the front after moving it to the end -> exercises direct insertBefore on focused node
    items.value = [
      { id: 2, label: 'Beta' },
      { id: 1, label: 'Alpha' },
      { id: 3, label: 'Gamma' },
    ];
    expect(container.children).toEqual([compB, compA, compC]);
    expect(document.activeElement).toBe(compA.node);

    items.value = [
      { id: 1, label: 'Alpha' },
      { id: 3, label: 'Gamma' },
      { id: 2, label: 'Beta' },
    ];
    expect(render).toHaveBeenCalledTimes(3);
    expect(container.children).toEqual([compA, compC, compB]);
    expect(document.activeElement).toBe(compA.node);

    sigA.value = 'Alpha Updated';
    expect(compA.node.textContent).toBe('Alpha Updated');
  });

  it('destroys removed items and unsubscribes their signals by default', () => {
    const sig1 = $('One');
    const sig2 = $('Two');
    const items = $<Item[]>([
      { id: 1, label: 'One' },
      { id: 2, label: 'Two' },
    ]);
    const container = div$({});

    syncKeyedList(container, {
      items,
      key: (item) => item.id,
      render: (item) => div$({ txt: item.id === 1 ? sig1 : sig2 }),
    });

    const [first, second] = container.children;
    if (!first || !second) throw new Error('Expected 2 rendered children');
    const destroySpy = vi.spyOn(second, 'destroy');

    items.value = [{ id: 1, label: 'One' }];

    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(container.children).toEqual([first]);
    expect(second.subscriptions).toHaveLength(0);

    sig2.value = 'Two Updated';
    expect(second.node.textContent).toBe('Two');

    sig1.value = 'One Updated';
    expect(first.node.textContent).toBe('One Updated');
  });

  it('transfers items across two containers via shared pool without destroying or re-rendering, including after DnD moveTo', () => {
    const pool = new Map<number, BaseComponent>();
    const leftItems = $<Item[]>([
      { id: 1, label: 'Task 1' },
      { id: 2, label: 'Task 2' },
    ]);
    const rightItems = $<Item[]>([]);
    const left = div$({});
    const right = div$({});
    const render = vi.fn((item: Item) => div$({ id: `task-${item.id}`, txt: item.label }));

    syncKeyedList(left, {
      items: leftItems,
      key: (item) => item.id,
      render,
      pool,
      disposeRemoved: false,
    });
    syncKeyedList(right, {
      items: rightItems,
      key: (item) => item.id,
      render,
      pool,
      disposeRemoved: false,
    });

    expect(render).toHaveBeenCalledTimes(2);
    const task1 = left.children[0];
    const task2 = left.children[1];
    if (!task1 || !task2) throw new Error('Expected 2 tasks');
    const task1DestroySpy = vi.spyOn(task1, 'destroy');
    const task2DestroySpy = vi.spyOn(task2, 'destroy');

    // Case 1: Signal updates move task1 from left to right
    leftItems.value = [{ id: 2, label: 'Task 2' }];
    rightItems.value = [{ id: 1, label: 'Task 1' }];

    expect(render).toHaveBeenCalledTimes(2);
    expect(task1DestroySpy).not.toHaveBeenCalled();
    expect(left.children).toEqual([task2]);
    expect(right.children).toEqual([task1]);

    // Case 2: DnD already moved task2 into right BEFORE the left/right signals update
    task2.moveTo(right, 1);
    leftItems.value = [];
    rightItems.value = [
      { id: 1, label: 'Task 1' },
      { id: 2, label: 'Task 2' },
    ];

    expect(render).toHaveBeenCalledTimes(2);
    expect(task2DestroySpy).not.toHaveBeenCalled();
    expect(task2.parent).toBe(right);
    expect(left.children).toEqual([]);
    expect(right.children).toEqual([task1, task2]);
  });

  it('evicts removed keys from an external pool when disposeRemoved is true and renders a fresh live component on re-add', () => {
    const pool = new Map<number, BaseComponent>();
    const sig1 = $('One');
    const sig2 = $('Two');
    const items = $<Item[]>([
      { id: 1, label: 'One' },
      { id: 2, label: 'Two' },
    ]);
    const container = div$({});
    const render = vi.fn((item: Item) => div$({ id: `item-${item.id}`, txt: item.id === 1 ? sig1 : sig2 }));

    syncKeyedList(container, {
      items,
      key: (item) => item.id,
      render,
      pool,
      disposeRemoved: true,
    });

    const firstRemoved = pool.get(2);
    if (!firstRemoved) throw new Error('Expected key 2 in pool');
    const destroySpy = vi.spyOn(firstRemoved, 'destroy');

    items.value = [{ id: 1, label: 'One' }];

    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(pool.has(2)).toBe(false);
    expect(pool.has(1)).toBe(true);
    expect(firstRemoved.subscriptions).toHaveLength(0);

    // Re-adding key 2 must create a fresh live instance instead of reusing the destroyed one
    items.value = [
      { id: 1, label: 'One' },
      { id: 2, label: 'Two' },
    ];

    const readded = pool.get(2);
    if (!readded) throw new Error('Expected re-added key 2 in pool');
    expect(render).toHaveBeenCalledTimes(3);
    expect(readded).not.toBe(firstRemoved);
    expect(container.children[1]).toBe(readded);
    expect(readded.subscriptions.length).toBeGreaterThan(0);

    sig2.value = 'Two Live Again';
    expect(firstRemoved.node.textContent).toBe('Two');
    expect(readded.node.textContent).toBe('Two Live Again');
  });

  it('invokes update for existing items and skips duplicate keys keeping the first occurrence', () => {
    const items = $<Item[]>([
      { id: 1, label: 'First' },
      { id: 1, label: 'Duplicate' },
      { id: 2, label: 'Second' },
    ]);
    const container = div$({});
    const render = vi.fn((item: Item) => div$({ txt: item.label }));
    const update = vi.fn((comp: BaseComponent, item: Item) => {
      comp.setTextContent(item.label);
    });

    syncKeyedList(container, {
      items,
      key: (item) => item.id,
      render,
      update,
    });

    expect(render).toHaveBeenCalledTimes(2);
    expect(update).not.toHaveBeenCalled();
    expect(container.children.map((c) => c.node.textContent)).toEqual(['First', 'Second']);

    items.value = [
      { id: 1, label: 'First Updated' },
      { id: 2, label: 'Second Updated' },
    ];

    expect(render).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(2);
    expect(container.children.map((c) => c.node.textContent)).toEqual(['First Updated', 'Second Updated']);
  });

  it('stops reconciling when the container is destroyed', () => {
    const items = $<Item[]>([{ id: 1, label: 'Initial' }]);
    const container = div$({});
    const render = vi.fn((item: Item) => div$({ txt: item.label }));

    syncKeyedList(container, {
      items,
      key: (item) => item.id,
      render,
    });
    expect(render).toHaveBeenCalledTimes(1);

    container.destroy();
    items.value = [
      { id: 1, label: 'Initial' },
      { id: 2, label: 'After Destroy' },
    ];

    expect(render).toHaveBeenCalledTimes(1);
    expect(container.children).toHaveLength(0);
  });

  it('supports single-request filtering, stale response rejection, keyed append, and reactive hasMore state', async () => {
    interface MovieItem {
      kinopoiskId: number;
      title: string;
    }

    const resolvers: Array<(value: { data: MovieItem[]; hasMore: boolean }) => void> = [];
    const getMovies = vi.fn(
      () =>
        new Promise<{ data: MovieItem[]; hasMore: boolean }>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const isLoading = $(false);
    const hasMore = $(false);
    const favoriteOnly = $(false);
    const movies = $<MovieItem[]>([]);
    let page = 1;
    let requestId = 0;
    let destroyed = false;

    const loadMovies = async (_favOnly: boolean, append: boolean): Promise<void> => {
      const currentRequestId = ++requestId;
      isLoading.value = true;
      try {
        const result = await getMovies();
        if (currentRequestId !== requestId || destroyed) return;
        movies.value = append ? [...movies.value, ...result.data] : result.data;
        hasMore.value = result.hasMore;
      } finally {
        if (currentRequestId === requestId && !destroyed) {
          isLoading.value = false;
        }
      }
    };

    const root = new BaseComponent({});
    root.subscribe(() => {
      destroyed = true;
      requestId++;
    });
    root.subscribe(
      effect(() => {
        const fav = favoriteOnly.value;
        untracked(() => {
          page = 1;
          movies.value = [];
          hasMore.value = false;
          void loadMovies(fav, false);
        });
      }),
    );

    const checkbox = input({
      type: 'checkbox',
      onchange: () => {
        favoriteOnly.value = checkbox.checked;
      },
    });
    const listContainer = div$({});
    const renderCard = vi.fn((movie: MovieItem) => div$({ id: `m-${movie.kinopoiskId}`, txt: movie.title }));
    syncKeyedList(listContainer, {
      items: movies,
      key: (movie) => movie.kinopoiskId,
      render: renderCard,
    });
    const loadMoreSlot = $$(() =>
      hasMore.value
        ? div$({
            className: 'load-more',
            onclick: () => {
              if (isLoading.value || !hasMore.value) return;
              page++;
              void loadMovies(favoriteOnly.value, true);
            },
          })
        : null,
    );
    root.appendChildren([checkbox, listContainer, loadMoreSlot]);

    // Initial request started (1 call)
    expect(getMovies).toHaveBeenCalledTimes(1);
    expect(isLoading.value).toBe(true);

    // Toggle favorite checkbox BEFORE initial request resolves -> exactly 1 new request (total 2)
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    expect(getMovies).toHaveBeenCalledTimes(2);

    // Resolve stale first request -> ignored!
    resolvers[0]?.({
      data: [{ kinopoiskId: 999, title: 'Stale' }],
      hasMore: true,
    });
    await Promise.resolve();
    expect(movies.value).toEqual([]);
    expect(isLoading.value).toBe(true);
    expect(hasMore.value).toBe(false);

    // Resolve active second request with 12 items and hasMore=true
    const page1 = Array.from({ length: 12 }, (_, i) => ({ kinopoiskId: i + 1, title: `Fav ${i + 1}` }));
    resolvers[1]?.({ data: page1, hasMore: true });
    await Promise.resolve();

    expect(isLoading.value).toBe(false);
    expect(hasMore.value).toBe(true);
    expect(listContainer.children).toHaveLength(12);
    expect(root.node.querySelector('.load-more')).not.toBeNull();
    const firstPageNodes = [...listContainer.node.children];

    // Click Load more -> appends 12 more items without recreating first 12 nodes
    (root.node.querySelector('.load-more') as HTMLElement).click();
    expect(page).toBe(2);
    expect(getMovies).toHaveBeenCalledTimes(3);

    const page2 = Array.from({ length: 12 }, (_, i) => ({ kinopoiskId: i + 13, title: `Fav ${i + 13}` }));
    resolvers[2]?.({ data: page2, hasMore: false });
    await Promise.resolve();

    expect(listContainer.children).toHaveLength(24);
    expect([...listContainer.node.children].slice(0, 12)).toEqual(firstPageNodes);
    expect(renderCard).toHaveBeenCalledTimes(24);
    expect(root.node.querySelector('.load-more')).toBeNull();

    // Destroy mid-flight ignores resolution
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event('change'));
    expect(getMovies).toHaveBeenCalledTimes(4);
    root.destroy();
    resolvers[3]?.({ data: [{ kinopoiskId: 1000, title: 'After destroy' }], hasMore: true });
    await Promise.resolve();
    expect(renderCard).toHaveBeenCalledTimes(24);
  });
});
