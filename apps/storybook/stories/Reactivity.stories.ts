import type { StyleProps } from '@control.ts/control';
import { $, $$, button$, div$, p$, span$ } from '@control.ts/signals';
import type { Meta, StoryObj } from '@storybook/html-vite';

const meta: Meta = {
  title: 'Showcase/Reactivity',
  tags: ['autodocs'],
  render: () => {
    const count = $(0);
    const accented = $(false);
    const showDetails = $(true);

    const cardStyle = $$((): StyleProps => {
      if (accented.value) {
        return {
          '--accent-color': '#2563eb',
          padding: '16px',
          border: '2px solid var(--accent-color)',
          borderRadius: '8px',
          backgroundColor: '#eff6ff',
          boxShadow: '0 4px 12px rgba(37, 99, 235, 0.16)',
          fontFamily: 'sans-serif',
        };
      }

      // Omit backgroundColor and boxShadow so reactive style diffing clears them
      return {
        '--accent-color': '#64748b',
        padding: '16px',
        border: '2px solid #cbd5e1',
        borderRadius: '8px',
        fontFamily: 'sans-serif',
      };
    });

    const root = div$(
      {
        style: {
          display: 'grid',
          gap: '12px',
          maxWidth: '420px',
          fontFamily: 'sans-serif',
        },
      },
      div$(
        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
        button$({
          type: 'button',
          txt: 'Increment',
          onclick: () => {
            count.value += 1;
          },
        }),
        button$({
          type: 'button',
          txt: $$(() => (accented.value ? 'Disable accent style' : 'Enable accent style')),
          onclick: () => {
            accented.value = !accented.value;
          },
        }),
        button$({
          type: 'button',
          txt: $$(() => (showDetails.value ? 'Hide details' : 'Show details')),
          onclick: () => {
            showDetails.value = !showDetails.value;
          },
        }),
      ),
      div$(
        { style: cardStyle },
        p$({
          txt: $$(() => `Counter value: ${count.value} (double: ${count.value * 2})`),
          style: {
            margin: '0 0 8px 0',
            fontWeight: '600',
            color: 'var(--accent-color)',
          },
        }),
        $$(() =>
          showDetails.value
            ? div$(
                {
                  style: {
                    padding: '8px',
                    borderRadius: '4px',
                    backgroundColor: '#f8fafc',
                    fontSize: '13px',
                  },
                },
                span$({
                  txt: $$(() =>
                    accented.value
                      ? 'Accent active: backgroundColor, boxShadow, and --accent-color applied.'
                      : 'Default style: omitted backgroundColor & boxShadow cleared automatically.',
                  ),
                }),
              )
            : null,
        ),
      ),
    );

    return root.node;
  },
};

export default meta;
type Story = StoryObj;

export const SignalsAndStyles: Story = {};
