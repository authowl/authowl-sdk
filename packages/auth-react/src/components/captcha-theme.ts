/** The theme a human check is drawn in: what the page shows around it, else the project's own choice. */
export function captchaTheme(
  root: HTMLElement | null,
  fallback: 'light' | 'dark' | 'system' | undefined,
): 'light' | 'dark' | 'auto' {
  const rendered = root?.dataset.authowlTheme;
  if (rendered === 'light' || rendered === 'dark') return rendered;
  if (fallback === 'light' || fallback === 'dark') return fallback;
  return 'auto';
}
