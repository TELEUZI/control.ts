import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';
import styles from './button.module.scss';

describe('Button', () => {
  it('renders primary large button with custom backgroundColor and handles click', () => {
    const onClick = vi.fn();
    const button = Button({
      label: 'Save',
      primary: true,
      size: 'large',
      backgroundColor: 'rgb(10, 20, 30)',
      onClick,
    });

    expect(button.node).toBeInstanceOf(HTMLButtonElement);
    expect(button.node.textContent).toBe('Save');
    expect(button.node.style.backgroundColor).toBe('rgb(10, 20, 30)');
    expect(styles.button).toBeTruthy();
    expect(styles.primary).toBeTruthy();
    expect(styles.large).toBeTruthy();
    expect([...button.node.classList]).toEqual([styles.button, styles.large, styles.primary]);

    const event = new MouseEvent('click', { cancelable: true });
    button.node.dispatchEvent(event);

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('uses secondary and medium defaults and does not throw without onClick', () => {
    const button = Button({ label: 'Cancel' });

    expect(button.node).toBeInstanceOf(HTMLButtonElement);
    expect(button.node.textContent).toBe('Cancel');
    expect(styles.secondary).toBeTruthy();
    expect(styles.medium).toBeTruthy();
    expect([...button.node.classList]).toEqual([styles.button, styles.medium, styles.secondary]);
    expect([...button.node.classList]).not.toContain(styles.primary);
    expect([...button.node.classList]).not.toContain(styles.large);

    const event = new MouseEvent('click', { cancelable: true });

    expect(() => button.node.dispatchEvent(event)).not.toThrow();
    expect(event.defaultPrevented).toBe(true);
  });
});
