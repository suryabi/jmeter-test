import tokens from '../../../styles/theme-tokens.json';

/**
 * Dev-only check: every token from theme-tokens.json must resolve to a non-empty computed value in light and
 * dark. Catches missing Tailwind palette variables (theme(static)) and typos. Logs a warning; never throws.
 */
export function checkThemeTokens(doc: Document = document): string[] {
  const root = doc.documentElement;
  const hadDark = root.classList.contains('dark');
  const missing: string[] = [];
  for (const mode of ['light', 'dark'] as const) {
    root.classList.toggle('dark', mode === 'dark');
    const style = getComputedStyle(root);
    for (const name of Object.keys(tokens[mode])) {
      if (!style.getPropertyValue(name).trim()) missing.push(`${mode} ${name}`);
    }
  }
  root.classList.toggle('dark', hadDark);
  if (missing.length) console.warn(`[theme] ${missing.length} token(s) resolve to empty values:`, missing);
  return missing;
}
