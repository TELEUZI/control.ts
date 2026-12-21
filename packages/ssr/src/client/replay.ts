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
  submitter?: HTMLElement | null;
  __ck?: boolean;
  __ns?: number;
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
  if (type === 'submit' && typeof SubmitEvent === 'function') {
    return new SubmitEvent('submit', e.submitter instanceof HTMLElement ? { ...init, submitter: e.submitter } : init);
  }
  return new Event(type, init);
}

function isInsideNestedIsland(target: Node, container: HTMLElement): boolean {
  const el = target instanceof Element ? target : target.parentElement;
  const island = el?.closest('[data-control-island]');
  return Boolean(island && island !== container && container.contains(island));
}

function getLabelControl(target: Node, container: HTMLElement): HTMLElement | null {
  const el = target instanceof Element ? target : target.parentElement;
  const label = el?.closest('label');
  if (!label || !container.contains(label)) return null;
  if (el?.closest('a[href],button,input,select,textarea,details,summary,label') !== label) return null;
  const control = label.control as HTMLElement | null;
  return control &&
    !(control as HTMLInputElement).disabled &&
    !control.contains(target) &&
    container.contains(control) &&
    !isInsideNestedIsland(control, container)
    ? control
    : null;
}

function getSubmitInfo(target: Node, container: HTMLElement): [HTMLElement, HTMLFormElement] | null {
  const control = (target instanceof Element ? target : target.parentElement)?.closest('button, input');
  if (!control || !container.contains(control)) return null;
  if (control instanceof HTMLButtonElement) {
    return !control.disabled && (control.type === 'submit' || !control.hasAttribute('type')) && control.form
      ? [control, control.form]
      : null;
  }
  if (control instanceof HTMLInputElement) {
    return !control.disabled && (control.type === 'submit' || control.type === 'image') && control.form
      ? [control, control.form]
      : null;
  }
  return null;
}

function getCheckedRadio(radio: HTMLInputElement): HTMLInputElement | null {
  if (!radio.name) return radio.checked ? radio : null;
  if (radio.form) {
    const elements = radio.form.elements;
    for (let i = 0; i < elements.length; i++) {
      const candidate = elements[i];
      if (
        candidate instanceof HTMLInputElement &&
        candidate.type === 'radio' &&
        candidate.name === radio.name &&
        candidate.checked
      ) {
        return candidate;
      }
    }
    return null;
  }
  const root = (typeof radio.getRootNode === 'function' ? radio.getRootNode() : radio.ownerDocument) as ParentNode;
  const radios = root.querySelectorAll<HTMLInputElement>('input[type="radio"]');
  for (let i = 0; i < radios.length; i++) {
    const candidate = radios[i]!;
    if (candidate.form === null && candidate.name === radio.name && candidate.checked) {
      return candidate;
    }
  }
  return null;
}

function addSkip<K>(map: Map<K, number>, key: K): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function consumeSkip<K>(map: Map<K, number>, key: K): boolean {
  const count = map.get(key) ?? 0;
  if (count <= 0) return false;
  if (count === 1) map.delete(key);
  else map.set(key, count - 1);
  return true;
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

  const doc = container.ownerDocument;
  const skipClicks = new Map<HTMLElement, number>();
  const skipInput = new Map<HTMLElement, number>();
  const skipChange = new Map<HTMLElement, number>();
  const skipSubmits = new Map<HTMLFormElement, HTMLElement[]>();
  const savedCheckboxes = new Map<HTMLInputElement, boolean>();
  const logicalChecked = new Map<HTMLInputElement, boolean>();
  const fallbackToggles = new Map<HTMLInputElement, number>();
  const isEnabledCheckbox = (node: Node | null): node is HTMLInputElement =>
    node instanceof HTMLInputElement && !node.disabled && node.type === 'checkbox';

  // Snapshot initial checkbox DOM state and derive pre-interaction logical state.
  for (const { entry, target } of toReplay) {
    if (entry.type !== 'click' || !isEnabledCheckbox(target)) continue;
    if (!savedCheckboxes.has(target)) {
      savedCheckboxes.set(target, target.checked);
      if (typeof entry.__ck === 'boolean') logicalChecked.set(target, !entry.__ck);
    }
    if (typeof entry.__ck !== 'boolean') addSkip(fallbackToggles, target);
  }
  for (const [cb, k] of fallbackToggles) {
    if (!logicalChecked.has(cb)) {
      const finalChecked = savedCheckboxes.get(cb)!;
      logicalChecked.set(cb, k % 2 === 1 ? !finalChecked : finalChecked);
    }
  }

  let dispatched = 0;
  let completed = false;

  const prevPaused = replay.paused;
  replay.paused = true;
  try {
    for (const { entry, target } of toReplay) {
      const { type } = entry;
      if (type === 'click' && target instanceof HTMLElement && consumeSkip(skipClicks, target)) continue;
      if (type === 'input' && target instanceof HTMLElement && consumeSkip(skipInput, target)) continue;
      if (type === 'change' && target instanceof HTMLElement && consumeSkip(skipChange, target)) continue;
      if (type === 'submit' && target instanceof HTMLFormElement) {
        const pending = skipSubmits.get(target);
        if (pending?.length) {
          const submitter = entry.submitter;
          const idx = pending.findIndex((btn) => !submitter || submitter === btn);
          if (idx !== -1) {
            pending.splice(idx, 1);
            continue;
          }
        }
      }

      if (type === 'click') {
        const checkbox = isEnabledCheckbox(target) ? target : null;
        const radio = target instanceof HTMLInputElement && !target.disabled && target.type === 'radio' ? target : null;
        const prevChecked = checkbox ? logicalChecked.get(checkbox)! : false;
        const targetChecked = !prevChecked;
        if (checkbox) {
          // Pre-activation inside dispatchEvent flips checked back to targetChecked for JS listeners.
          checkbox.checked = prevChecked;
        }
        const savedRadio = radio ? getCheckedRadio(radio) : null;

        const event = createReplayEvent(entry);
        const origPrevent = event.preventDefault;
        const origStopProp = event.stopPropagation;
        const origStopImmediate = event.stopImmediatePropagation;
        let userPrevented = false;
        event.preventDefault = function () {
          userPrevented = true;
          origPrevent.call(this);
        };
        event.stopPropagation = function () {
          if (event.eventPhase === 1) origPrevent.call(event);
          origStopProp.call(this);
        };
        event.stopImmediatePropagation = function () {
          origPrevent.call(event);
          origStopImmediate.call(this);
        };
        const blockNative = (): void => {
          origPrevent.call(event);
        };
        target.addEventListener('click', blockNative, false);
        doc.addEventListener('click', blockNative, false);
        try {
          target.dispatchEvent(event);
          dispatched++;
        } finally {
          target.removeEventListener('click', blockNative, false);
          doc.removeEventListener('click', blockNative, false);
          if (checkbox) {
            if (userPrevented) {
              checkbox.checked = prevChecked;
            } else {
              logicalChecked.set(checkbox, targetChecked);
              checkbox.checked = targetChecked;
            }
          }
          if (radio) {
            if (savedRadio) savedRadio.checked = true;
            else radio.checked = false;
          }
          if (userPrevented) {
            const labelControl = getLabelControl(target, container);
            if (labelControl) {
              addSkip(skipClicks, labelControl);
              addSkip(skipInput, labelControl);
              addSkip(skipChange, labelControl);
              if (isEnabledCheckbox(labelControl) && logicalChecked.has(labelControl)) {
                labelControl.checked = logicalChecked.get(labelControl)!;
              }
            }
            if (checkbox || radio) {
              addSkip(skipInput, target as HTMLInputElement);
              addSkip(skipChange, target as HTMLInputElement);
            }
            if (!entry.__ns) {
              const submitInfo = getSubmitInfo(labelControl ?? target, container);
              if (submitInfo) {
                const [btn, form] = submitInfo;
                const list = skipSubmits.get(form);
                if (list) list.push(btn);
                else skipSubmits.set(form, [btn]);
              }
            }
          }
        }
        continue;
      }

      target.dispatchEvent(createReplayEvent(entry));
      dispatched++;
    }
    completed = true;
  } finally {
    if (!completed) {
      for (const [cb, saved] of savedCheckboxes) cb.checked = saved;
    }
    replay.paused = prevPaused;
  }

  return dispatched;
}
