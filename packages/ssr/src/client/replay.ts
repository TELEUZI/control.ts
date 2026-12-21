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

  const pendingSkipClicks = new Map<HTMLElement, number>();
  const pendingSkipSubmits = new Map<HTMLFormElement, number>();
  const pendingSkipInput = new Map<HTMLElement, number>();
  const pendingSkipChange = new Map<HTMLElement, number>();
  const savedCheckboxes = new Map<HTMLInputElement, boolean>();
  const checkboxToggleCounts = new Map<HTMLInputElement, number>();
  const pairedCheckboxClicks = new Map<HTMLInputElement, number>();
  const isEnabledCheckbox = (node: Node | null): node is HTMLInputElement =>
    node instanceof HTMLInputElement && !node.disabled && node.type === 'checkbox';

  for (const { entry, target } of toReplay) {
    if (entry.type !== 'click') continue;
    const labelControl = getLabelControl(target, container);
    if (isEnabledCheckbox(labelControl)) {
      addSkip(checkboxToggleCounts, labelControl);
      addSkip(pairedCheckboxClicks, labelControl);
    } else if (isEnabledCheckbox(target) && !consumeSkip(pairedCheckboxClicks, target)) {
      addSkip(checkboxToggleCounts, target);
    }
  }
  for (const [cb, count] of checkboxToggleCounts) {
    savedCheckboxes.set(cb, cb.checked);
    if (count % 2 === 1) cb.checked = !cb.checked;
  }

  let dispatched = 0;
  let completed = false;

  const prevPaused = replay.paused;
  replay.paused = true;
  try {
    for (const { entry, target } of toReplay) {
      const { type } = entry;
      if (type === 'click' && target instanceof HTMLElement && consumeSkip(pendingSkipClicks, target)) continue;
      if (type === 'submit' && target instanceof HTMLFormElement && consumeSkip(pendingSkipSubmits, target)) continue;
      if (type === 'input' && target instanceof HTMLElement && consumeSkip(pendingSkipInput, target)) continue;
      if (type === 'change' && target instanceof HTMLElement && consumeSkip(pendingSkipChange, target)) continue;

      if (type === 'click') {
        const labelControl = getLabelControl(target, container);
        const control = labelControl ?? target;
        const form = getSubmitForm(control, container);
        let nativeSubmitFired = false;
        const onSubmit = (): void => {
          nativeSubmitFired = true;
        };
        if (form) form.addEventListener('submit', onSubmit, true);

        const checkable =
          control instanceof HTMLInputElement &&
          !control.disabled &&
          (control.type === 'checkbox' || control.type === 'radio')
            ? control
            : null;
        const observed = checkable ?? labelControl;
        let savedRadio: HTMLInputElement | null = null;
        let controlClickEvent = null as Event | null;
        let nativeInputFired = false;
        let nativeChangeFired = false;
        const onControlClick = (e: Event): void => {
          controlClickEvent = e;
        };
        const onInput = (): void => {
          nativeInputFired = true;
        };
        const onChange = (): void => {
          nativeChangeFired = true;
        };

        if (labelControl) labelControl.addEventListener('click', onControlClick, true);
        if (observed) {
          observed.addEventListener('input', onInput, true);
          observed.addEventListener('change', onChange, true);
        }
        if (checkable?.type === 'radio') savedRadio = getCheckedRadio(checkable);

        const event = createReplayEvent(entry);
        try {
          target.dispatchEvent(event);
          dispatched++;
        } finally {
          const prevented = event.defaultPrevented || Boolean(controlClickEvent?.defaultPrevented);
          if (labelControl) {
            labelControl.removeEventListener('click', onControlClick, true);
            if (controlClickEvent !== null || event.defaultPrevented) addSkip(pendingSkipClicks, labelControl);
          }
          if (form) {
            form.removeEventListener('submit', onSubmit, true);
            if (nativeSubmitFired || prevented) addSkip(pendingSkipSubmits, form);
          }
          if (observed) {
            observed.removeEventListener('input', onInput, true);
            observed.removeEventListener('change', onChange, true);
            if (nativeInputFired || prevented) addSkip(pendingSkipInput, observed);
            if (nativeChangeFired || prevented) addSkip(pendingSkipChange, observed);
          }
          if (checkable?.type === 'radio') {
            if (savedRadio) savedRadio.checked = true;
            else checkable.checked = false;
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
