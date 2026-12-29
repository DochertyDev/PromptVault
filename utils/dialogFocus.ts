import type { KeyboardEvent } from 'react';

// Both prompt dialogs use natural tab order. Recheck on each Tab because
// previews, category options and enabled template actions can change.
export function wrapDialogTab(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
    'button, input, textarea, select, a[href], [tabindex]'
  )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') &&
    el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
  const first = controls[0];
  const last = controls[controls.length - 1];
  // The dialog itself receives focus on a heading or backdrop click.
  // Its negative tabIndex keeps it out of the normal sequence.
  if (event.target === event.currentTarget || event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}
