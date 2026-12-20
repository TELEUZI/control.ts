interface QueuedEvent {
  type: string;
  target: EventTarget | null;
}

interface EventReplayHandle {
  queue: QueuedEvent[];
  paused?: boolean;
  stop: () => void;
}

interface EventReplayGlobal {
  __CONTROL_EVENT_REPLAY__?: EventReplayHandle;
}

export interface ReplayQueuedEventsOptions {
  /** Stop the global capture listener before replaying so events are never re-queued. */
  stopGlobal?: boolean;
}

const MOUSE_EVENT_RE = /^(?:click|dblclick|mousedown|mouseup)$/;

function createReplayEvent(type: string): Event {
  const init = { bubbles: true, cancelable: true };
  if (type.startsWith('pointer')) {
    return typeof PointerEvent === 'function' ? new PointerEvent(type, init) : new MouseEvent(type, init);
  }
  if (MOUSE_EVENT_RE.test(type)) return new MouseEvent(type, init);
  if (type === 'submit' && typeof SubmitEvent === 'function') return new SubmitEvent('submit', init);
  return new Event(type, init);
}

function isInsideNestedIsland(target: Node, container: HTMLElement): boolean {
  const el = target instanceof Element ? target : target.parentElement;
  const island = el?.closest('[data-control-island]');
  return Boolean(island && island !== container && container.contains(island));
}

function dispatchReplayEvent(target: Node, type: string): void {
  const ev = createReplayEvent(type);
  if (type === 'click' && target instanceof HTMLInputElement && target.type === 'checkbox' && !target.disabled) {
    // Pre-hydration click already toggled .checked; flip before synthetic click so
    // native activation lands back on the user's pre-hydration state for listeners.
    target.checked = !target.checked;
  }
  target.dispatchEvent(ev);
}

/**
 * Replay pre-hydration events recorded by `renderEventReplayScript()` whose
 * targets live inside `container`, leaving events for other unhydrated islands intact.
 */
export function replayQueuedEvents(container: HTMLElement, options: ReplayQueuedEventsOptions = {}): number {
  const replay =
    typeof window === 'undefined' ? undefined : (window as unknown as EventReplayGlobal).__CONTROL_EVENT_REPLAY__;
  if (!replay || !Array.isArray(replay.queue)) return 0;
  if (options.stopGlobal) replay.stop();

  const toReplay: Array<{ type: string; target: Node }> = [];
  const remaining: QueuedEvent[] = [];

  for (const entry of replay.queue) {
    if (!entry || typeof entry.type !== 'string' || !(entry.target instanceof Node) || !entry.target.isConnected) {
      continue;
    }
    if (container.contains(entry.target) && !isInsideNestedIsland(entry.target, container)) {
      toReplay.push({ type: entry.type, target: entry.target });
    } else {
      remaining.push(entry);
    }
  }

  replay.queue.length = 0;
  replay.queue.push(...remaining);

  const prevPaused = replay.paused;
  replay.paused = true;
  try {
    for (const entry of toReplay) {
      dispatchReplayEvent(entry.target, entry.type);
    }
  } finally {
    replay.paused = prevPaused;
  }

  return toReplay.length;
}
