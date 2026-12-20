interface QueuedEvent {
  type: string;
  target: EventTarget | null;
  key?: string;
  code?: string;
  location?: number;
  repeat?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  pointerId?: number;
  pointerType?: string;
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  data?: string | null;
  inputType?: string;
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
const KEY_EVENT_RE = /^(?:keydown|keyup|keypress)$/;

function createReplayEvent(e: QueuedEvent): Event {
  const { type } = e;
  const init = { bubbles: true, cancelable: true };
  if (KEY_EVENT_RE.test(type) && typeof KeyboardEvent === 'function') {
    return new KeyboardEvent(type, {
      ...init,
      key: e.key ?? '',
      code: e.code ?? '',
      location: e.location ?? 0,
      repeat: Boolean(e.repeat),
      ctrlKey: Boolean(e.ctrlKey),
      shiftKey: Boolean(e.shiftKey),
      altKey: Boolean(e.altKey),
      metaKey: Boolean(e.metaKey),
    });
  }
  const mouse = {
    ...init,
    button: e.button ?? 0,
    buttons: e.buttons ?? 0,
    clientX: e.clientX ?? 0,
    clientY: e.clientY ?? 0,
    ctrlKey: Boolean(e.ctrlKey),
    shiftKey: Boolean(e.shiftKey),
    altKey: Boolean(e.altKey),
    metaKey: Boolean(e.metaKey),
  };
  if (type.startsWith('pointer')) {
    return typeof PointerEvent === 'function'
      ? new PointerEvent(type, { ...mouse, pointerId: e.pointerId ?? 0, pointerType: e.pointerType ?? '' })
      : new MouseEvent(type, mouse);
  }
  if (MOUSE_EVENT_RE.test(type)) return new MouseEvent(type, mouse);
  if (type === 'input' && typeof InputEvent === 'function') {
    return new InputEvent(type, { ...init, data: e.data ?? null, inputType: e.inputType ?? '' });
  }
  if (type === 'submit' && typeof SubmitEvent === 'function') return new SubmitEvent('submit', init);
  return new Event(type, init);
}

function isInsideNestedIsland(target: Node, container: HTMLElement): boolean {
  const el = target instanceof Element ? target : target.parentElement;
  const island = el?.closest('[data-control-island]');
  return Boolean(island && island !== container && container.contains(island));
}

function getSubmitForm(target: Node, container: HTMLElement): HTMLFormElement | null {
  const control = (target instanceof Element ? target : target.parentElement)?.closest('button, input');
  if (!control || !container.contains(control)) return null;
  if (control instanceof HTMLButtonElement) {
    return !control.disabled && (control.type === 'submit' || !control.hasAttribute('type')) ? control.form : null;
  }
  if (control instanceof HTMLInputElement) {
    return !control.disabled && (control.type === 'submit' || control.type === 'image') ? control.form : null;
  }
  return null;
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

  const toReplay: Array<{ entry: QueuedEvent; target: Node }> = [];
  const remaining: QueuedEvent[] = [];

  for (const entry of replay.queue) {
    if (!entry || typeof entry.type !== 'string' || !(entry.target instanceof Node) || !entry.target.isConnected) {
      continue;
    }
    if (container.contains(entry.target) && !isInsideNestedIsland(entry.target, container)) {
      toReplay.push({ entry, target: entry.target });
    } else {
      remaining.push(entry);
    }
  }

  replay.queue.length = 0;
  replay.queue.push(...remaining);

  const submittedForms = new Set<HTMLFormElement>();
  const clickedCheckables = new Set<HTMLInputElement>();
  let dispatched = 0;

  const prevPaused = replay.paused;
  replay.paused = true;
  try {
    for (const { entry, target } of toReplay) {
      const { type } = entry;
      if (type === 'submit' && target instanceof HTMLFormElement && submittedForms.has(target)) continue;
      if (
        (type === 'input' || type === 'change') &&
        target instanceof HTMLInputElement &&
        clickedCheckables.has(target)
      ) {
        continue;
      }
      if (type === 'click') {
        const form = getSubmitForm(target, container);
        if (form) submittedForms.add(form);
        if (
          target instanceof HTMLInputElement &&
          !target.disabled &&
          (target.type === 'checkbox' || target.type === 'radio')
        ) {
          clickedCheckables.add(target);
          if (target.type === 'checkbox') {
            // Pre-hydration click already toggled .checked; flip before synthetic click so
            // native activation lands back on the user's pre-hydration state for listeners.
            target.checked = !target.checked;
          }
        }
      }
      target.dispatchEvent(createReplayEvent(entry));
      dispatched++;
    }
  } finally {
    replay.paused = prevPaused;
  }

  return dispatched;
}
