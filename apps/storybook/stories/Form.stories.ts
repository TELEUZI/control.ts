import { $, $$, button$, div$, form$, input$, label$, p$ } from '@control.ts/signals';
import type { Meta, StoryObj } from '@storybook/html-vite';

interface FormPayload {
  name: string;
  email: string;
}

const meta: Meta = {
  title: 'Showcase/Form',
  tags: ['autodocs'],
  render: () => {
    const name = $('');
    const email = $('');
    const submitted = $<FormPayload | null>(null);

    const nameError = $$(() => {
      const trimmed = name.value.trim();
      if (trimmed.length === 0) return 'Name is required.';
      if (trimmed.length < 2) return 'Name must be at least 2 characters.';
      return '';
    });

    const emailError = $$(() => {
      const trimmed = email.value.trim();
      if (trimmed.length === 0) return 'Email is required.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Enter a valid email address.';
      return '';
    });

    const isValid = $$(() => nameError.value === '' && emailError.value === '');

    const root = form$(
      {
        noValidate: true,
        style: {
          display: 'grid',
          gap: '12px',
          maxWidth: '380px',
          padding: '16px',
          border: '1px solid #cbd5e1',
          borderRadius: '8px',
          fontFamily: 'sans-serif',
        },
        onsubmit: (event: Event) => {
          event.preventDefault();
          if (!isValid.value) return;
          submitted.value = {
            name: name.value.trim(),
            email: email.value.trim(),
          };
        },
      },
      div$(
        { style: { display: 'grid', gap: '4px' } },
        label$({ htmlFor: 'showcase-form-name', txt: 'Name' }),
        input$({
          id: 'showcase-form-name',
          type: 'text',
          placeholder: 'Ada Lovelace',
          value: name,
          'aria-invalid': $$(() => (nameError.value ? 'true' : 'false')),
          'aria-describedby': $$(() => (nameError.value ? 'showcase-form-name-error' : null)),
          oninput: (event: Event) => {
            if (event.target instanceof HTMLInputElement) {
              name.value = event.target.value;
            }
          },
          style: {
            padding: '8px',
            borderRadius: '4px',
            border: '1px solid #94a3b8',
          },
        }),
        p$({
          id: 'showcase-form-name-error',
          role: 'alert',
          txt: nameError,
          style: {
            margin: '0',
            minHeight: '18px',
            fontSize: '12px',
            color: '#dc2626',
          },
        }),
      ),
      div$(
        { style: { display: 'grid', gap: '4px' } },
        label$({ htmlFor: 'showcase-form-email', txt: 'Email' }),
        input$({
          id: 'showcase-form-email',
          type: 'email',
          placeholder: 'ada@analytical.engine',
          value: email,
          'aria-invalid': $$(() => (emailError.value ? 'true' : 'false')),
          'aria-describedby': $$(() => (emailError.value ? 'showcase-form-email-error' : null)),
          oninput: (event: Event) => {
            if (event.target instanceof HTMLInputElement) {
              email.value = event.target.value;
            }
          },
          style: {
            padding: '8px',
            borderRadius: '4px',
            border: '1px solid #94a3b8',
          },
        }),
        p$({
          id: 'showcase-form-email-error',
          role: 'alert',
          txt: emailError,
          style: {
            margin: '0',
            minHeight: '18px',
            fontSize: '12px',
            color: '#dc2626',
          },
        }),
      ),
      div$(
        { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        button$({
          type: 'submit',
          txt: 'Submit',
          disabled: $$(() => !isValid.value),
          style: {
            padding: '8px 14px',
            borderRadius: '4px',
            border: 'none',
            backgroundColor: '#2563eb',
            color: '#ffffff',
            cursor: 'pointer',
          },
        }),
        button$({
          type: 'button',
          txt: 'Fill valid sample',
          onclick: () => {
            name.value = 'Ada Lovelace';
            email.value = 'ada@analytical.engine';
          },
          style: {
            padding: '8px 12px',
            borderRadius: '4px',
            border: '1px solid #cbd5e1',
            backgroundColor: '#f8fafc',
            cursor: 'pointer',
          },
        }),
      ),
      p$({
        txt: $$(() =>
          submitted.value ? `Submitted payload: ${JSON.stringify(submitted.value)}` : 'No submission yet.',
        ),
        style: {
          margin: '0',
          padding: '8px',
          borderRadius: '4px',
          backgroundColor: '#f1f5f9',
          fontSize: '13px',
          fontFamily: 'monospace',
        },
      }),
    );

    return root.node;
  },
};

export default meta;
type Story = StoryObj;

export const ControlledValidation: Story = {};
