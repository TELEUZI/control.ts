import type { BaseComponent } from '@control.ts/signals';
import { $, $$, button$, div$, effect, mount, p$, span$ } from '@control.ts/signals';
import type { Meta, StoryObj } from '@storybook/html-vite';

const meta: Meta = {
  title: 'Showcase/Lifecycle & Cleanup',
  tags: ['autodocs'],
  render: () => {
    const sharedTick = $(0);
    const activeSubscriptions = $(0);
    const widgetEffectRuns = $(0);
    const mountCount = $(0);

    let activeWidget: BaseComponent | null = null;

    const beforeHost = p$({
      'data-host': 'before',
      txt: 'Sibling host node (before slot) — preserved across mounts & destroys',
      style: {
        margin: '0',
        padding: '8px 12px',
        backgroundColor: '#f1f5f9',
        borderRadius: '4px',
        fontSize: '13px',
      },
    });

    const slot = div$({
      'data-slot': 'widget-slot',
      style: {
        minHeight: '56px',
        padding: '8px',
        border: '1px dashed #94a3b8',
        borderRadius: '6px',
      },
    });

    const afterHost = p$({
      'data-host': 'after',
      txt: 'Sibling host node (after slot) — preserved across mounts & destroys',
      style: {
        margin: '0',
        padding: '8px 12px',
        backgroundColor: '#f1f5f9',
        borderRadius: '4px',
        fontSize: '13px',
      },
    });

    const hostIntegrity = $(true);

    const verifyHostSiblings = (): void => {
      const parent = slot.node.parentElement;
      if (!parent) return;
      hostIntegrity.value =
        parent.querySelector('[data-host="before"]') === beforeHost.node &&
        parent.querySelector('[data-host="after"]') === afterHost.node;
    };

    const mountWidget = (): void => {
      const nextMountId = mountCount.value + 1;
      mountCount.value = nextMountId;

      let cleaned = false;
      const widget = div$(
        {
          style: {
            padding: '10px 12px',
            borderRadius: '6px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #10b981',
            display: 'grid',
            gap: '4px',
          },
        },
        span$({
          txt: `Mounted Widget #${nextMountId}`,
          style: { fontWeight: '600', color: '#065f46' },
        }),
        span$({
          txt: $$(() => `Shared signal tick: ${sharedTick.value}`),
        }),
      );

      const onWindowResize = (): void => {
        // Demonstrates external listener cleaned up on widget destroy
      };
      window.addEventListener('resize', onWindowResize);
      activeSubscriptions.value += 1;

      const disposeEffect = effect(() => {
        void sharedTick.value;
        widgetEffectRuns.value = widgetEffectRuns.peek() + 1;
      });
      activeSubscriptions.value += 1;

      widget.subscribe(() => {
        if (cleaned) return;
        cleaned = true;
        window.removeEventListener('resize', onWindowResize);
        disposeEffect();
        activeSubscriptions.value = Math.max(0, activeSubscriptions.value - 2);
      });

      activeWidget = widget;
      mount(slot.node, widget);
      verifyHostSiblings();
    };

    const destroyWidget = (): void => {
      if (!activeWidget) return;
      activeWidget.destroy();
      activeWidget = null;
      verifyHostSiblings();
    };

    const root = div$(
      {
        style: {
          display: 'grid',
          gap: '12px',
          maxWidth: '480px',
          fontFamily: 'sans-serif',
        },
      },
      div$(
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        button$({
          type: 'button',
          txt: 'Mount / Remount widget',
          onclick: mountWidget,
        }),
        button$({
          type: 'button',
          txt: 'Tick shared signal',
          onclick: () => {
            sharedTick.value += 1;
          },
        }),
        button$({
          type: 'button',
          txt: 'Destroy widget',
          onclick: destroyWidget,
        }),
      ),
      div$(
        {
          style: {
            display: 'grid',
            gap: '4px',
            padding: '8px 12px',
            borderRadius: '4px',
            backgroundColor: '#f8fafc',
            fontSize: '13px',
          },
        },
        span$({ txt: $$(() => `Active widget listeners/subscriptions: ${activeSubscriptions.value}`) }),
        span$({ txt: $$(() => `Shared tick: ${sharedTick.value} | Widget effect runs: ${widgetEffectRuns.value}`) }),
        span$({
          txt: $$(() => `Sibling host DOM nodes intact: ${hostIntegrity.value ? 'Yes (same node refs)' : 'No'}`),
        }),
      ),
      beforeHost,
      slot,
      afterHost,
    );

    mountWidget();

    return root.node;
  },
};

export default meta;
type Story = StoryObj;

export const MountAndDestroy: Story = {};
