/**
 * The theme a human check is drawn in: the one the surrounding `.authowl-root`
 * shows. `auto` lets the check follow the visitor's device, as `system` does.
 * `inherit` follows the page, by the same two signs as our stylesheet: a
 * `.dark` class above, or else its CSS `color-scheme`.
 */
export function captchaTheme(root: HTMLElement | null): 'light' | 'dark' | 'auto' {
  const theme = root?.dataset.authowlTheme;
  if (theme === 'light' || theme === 'dark') return theme;
  if (!root || theme !== 'inherit') return 'auto';
  if (root.closest('.dark')) return 'dark';
  const scheme = getComputedStyle(root).getPropertyValue('color-scheme');
  if (!/\bdark\b/.test(scheme)) return 'light';
  return /\blight\b/.test(scheme) ? 'auto' : 'dark';
}
