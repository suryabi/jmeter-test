import type { Options } from 'highcharts';

/** Reads a CSS custom property from <html>; empty string when missing. */
export function cssVar(name: string, root: Element = document.documentElement): string {
  return getComputedStyle(root).getPropertyValue(name).trim();
}

/**
 * Highcharts options built from the theme tokens (--chart-1..8, --foreground, --muted-foreground, --border).
 * Call again after the theme toggles (the dashboard does this from an effect on LayoutService.theme).
 */
export function chartTheme(): Options {
  const fg = cssVar('--foreground');
  const muted = cssVar('--muted-foreground');
  const border = cssVar('--border');
  const axis = {
    labels: { style: { color: muted } },
    title: { style: { color: muted } },
    lineColor: border,
    tickColor: border,
    gridLineColor: border,
  };
  return {
    colors: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => cssVar(`--chart-${i}`)),
    chart: { backgroundColor: 'transparent', style: { fontFamily: 'inherit' } },
    title: { style: { color: fg } },
    subtitle: { style: { color: muted } },
    legend: { itemStyle: { color: fg }, itemHoverStyle: { color: muted } },
    xAxis: axis,
    yAxis: axis,
    tooltip: {
      backgroundColor: cssVar('--popover'),
      borderColor: border,
      style: { color: cssVar('--popover-foreground') },
    },
    credits: { enabled: false },
  };
}
