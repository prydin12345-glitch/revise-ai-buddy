import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LineChart } from '@/components/graph/LineChart';

vi.mock('recharts', async (importOriginal) => {
  const original = await importOriginal<typeof import('recharts')>();
  const React = await import('react');
  return {
    ...original,
    ResponsiveContainer: ({ children }: any) => React.cloneElement(children, { width: 600, height: 320 }),
  };
});
afterEach(cleanup);

it('shows both the full sampled curve and the comparison line with different supplied x positions', () => {
  const parabola = {
    label: 'y = x² - 6x + 2',
    data: [0, 1, 2, 3, 4, 5, 6, 7].map((x) => ({ x, y: x * x - 6 * x + 2 })),
  };
  const comparison = { label: 'y = x - 3', data: [{ x: 0, y: -3 }, { x: 7, y: 4 }] };
  const chart = { type: 'line_chart' as const, datasets: [parabola, comparison], xLabel: 'x', yLabel: 'y' };
  const { container, rerender } = render(<LineChart chartData={chart} />);
  const path = () => [...container.querySelectorAll('path.recharts-line-curve')].map((e) => e.getAttribute('d') ?? '');
  const [curve, line] = path();
  expect(curve.split('L').length).toBeGreaterThan(250);
  expect(line).toMatch(/^M[^ML]+L[^ML]+$/);
  expect(container.querySelectorAll('.recharts-reference-line-line')).toHaveLength(2);
  // A measurement stays a measurement, even when it happens to fit a parabola.
  rerender(<LineChart chartData={{ ...chart, caption: 'Experimental measurements' }} />);
  expect(path()[0].split('L')).toHaveLength(parabola.data.length);
});
