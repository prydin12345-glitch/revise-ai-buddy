import { expect, it } from 'vitest';
import { graphIntegrityIssues as issues } from '../functions/_shared/graph-integrity';
import { displaySeries } from '../functions/_shared/graph-curve';

const task =
  'A graph of y = x² − 6x + 2 is plotted for 0 ≤ x ≤ 6. By drawing an appropriate straight line on the graph, find estimates for the solutions to the equation x² − 7x + 5 = 0.';
const read = 'Use the graph to estimate the solutions of x² − 7x + 5 = 0.';
const points = (f: (x: number) => number, xs = [0, 1, 2, 3, 4, 5, 6, 7]) => xs.map((x) => ({ x, y: f(x) }));
const f = (x: number) => x * x - 6 * x + 2;
const parabola = { label: 'y = x^2 - 6x + 2', data: points(f) };
const line = { label: 'y = x - 3', data: points((x) => x - 3, [0, 7]) };
const graph = { type: 'line_chart', datasets: [parabola], xAxisLabel: 'x', yAxisLabel: 'y' };
const pair = { ...graph, datasets: [parabola, line] };

it('rejects Q14(b) for two independent reasons even with an incorrect key', () => {
  const bad = { ...graph, datasets: [{ ...parabola, data: parabola.data.slice(0, 7) }] };
  const defects = issues(task, bad, { scheme: 'x=0.8 and x=5.9' }).join(' ');
  expect(defects).toContain('drawing controls');
  expect(defects).toContain('6.1926');
  expect(issues(read, graph).join()).toContain('comparison');
  expect(issues(read, pair)).toEqual([]);
  expect(issues(read, { ...pair, datasets: [line, parabola] })).toEqual([]);
  expect(
    issues(read, { ...pair, datasets: [parabola, { ...line, data: line.data.slice(0, 1).concat({ x: 6, y: 3 }) }] })
      .join(),
  ).toContain('6.1926');
});

it('checks visible intersections, intercepts and turning points independently', () => {
  expect(issues('Read both intersections from the graph.', pair)).toEqual([]);
  const clipped = { ...parabola, data: points(f, [1, 3, 5]) };
  for (
    const text of [
      'Read the x-intercepts from the graph.',
      'Find the y-intercept of the curve.',
      'From the graph estimate y when x=9.',
    ]
  ) {
    expect(issues(text, { ...graph, datasets: [clipped] }).length).toBeGreaterThan(0);
  }
  expect(
    issues('Estimate the coordinates of the turning point on the graph.', {
      ...graph,
      datasets: [{ ...parabola, data: points(f, [4, 6]) }],
    }).join(),
  ).toContain('outside');
  expect(issues('Read both intersections from the graph.', { ...pair, datasets: [clipped, line] }).join()).toContain(
    'outside',
  );
  expect(issues('Résoudre graphiquement x² − 7x + 5 = 0.', { ...pair, datasets: [clipped, line] }).join()).toContain(
    'outside',
  );
  expect(issues('Resolver gráficamente x² − 7x + 5 = 0.', { ...pair, datasets: [clipped, line] }).join()).toContain(
    'outside',
  );
  expect(issues('Use the graph to solve the equation 2x² − 14x + 10 = 0.', pair)).toEqual([]);
  expect(issues(read, { ...pair, domainX: [-5000, 5000] }).join()).toContain('too close');
  expect(issues(read, pair, { scheme: 'x = 0.8 and x = 4.7' }).join()).toContain('private');
  for (
    const scheme of ['x = 0.8 and x = 6.2', 'x = 0.807, 6.193', 'Accept 0.7–0.9 and 6.1–6.3', 'x = 0.8 and 6.0 ± 0.3']
  ) {
    expect(issues(read, pair, { scheme })).toEqual([]);
  }
});
it('allows explicit solution restrictions, without mistaking a plotted domain for a task restriction', () => {
  const clipped = {
    ...pair,
    datasets: pair.datasets.map((s) => ({ ...s, data: s.data.slice(0, -1).concat({ x: 6, y: s === line ? 3 : 2 }) })),
  };
  expect(issues(read + ' Give solutions only for 0 ≤ x ≤ 6.', clipped)).toEqual([]);
  expect(issues('Both graphs are shown for 0 ≤ x ≤ 6. ' + read, clipped).join()).toContain('outside');
  expect(issues('Extrapolate from the graph to estimate y at x = 12.', graph)).toEqual([]);
  expect(issues('Use the graph to predict the value of y at x=2.', graph)).toEqual([]);
  expect(issues('Use the graph to estimate the smaller root of x² − 7x + 5 = 0.', clipped)).toEqual([]);
  expect(issues('Use the graph to estimate the larger root of x² − 7x + 5 = 0.', clipped).join()).toContain('outside');
  expect(issues('Both graphs are plotted for 0 ≤ x ≤ 6. ' + read + ' Give solutions only for 0 ≤ x ≤ 5.', clipped))
    .toEqual([]);
  expect(issues('Find the intersections on the interval [0,6].', clipped)).toEqual([]);
  expect(issues('Find the intersections within the given domain 0 ≤ x ≤ 6.', clipped)).toEqual([]);
});
it('checks the ordinates, stated equation, coordinates, plot extents and axis ranges', () => {
  expect(
    issues('Read the graph.', { ...graph, datasets: [{ ...parabola, data: [{ x: 0, y: 3 }, { x: 1, y: -3 }] }] })
      .join(),
  ).toContain('coordinates');
  expect(issues('The graph of y = x² + 1 is shown.', graph).join()).toContain('labels');
  expect(issues('The graph of y = x² - 6x + 2 passes through (1,5).', graph).join()).toContain('given point');
  expect(issues('Check whether this graph passes through (1,5).', graph)).toEqual([]);
  expect(issues('Does the graph of y=x² + 3 correctly describe these measurements? Explain whether it fits.', graph))
    .toEqual([]);
  expect(issues('The graph of y = x² - 6x + 2 is plotted for −1 ≤ x ≤ 7.', graph).join()).toContain('plotting domain');
  expect(issues('Read the graph.', { ...graph, domainX: [0, 6] }).join()).toContain('clips plotted');
  expect(
    issues('Read the graph.', { ...graph, domainY: [0, 10], datasets: [{ ...parabola, data: points(f, [0, 7]) }] })
      .join(),
  ).toContain('turning');
  expect(issues('Read the graph.', { ...graph, domainY: [4, 4] }).join()).toContain('increasing');
  expect(issues('Read the graph.', { ...graph, xLabel: 'y' }).join()).toContain('conflicting');
});
it('permits a supplied graph with a genuine overlay, and static paper-based construction', () => {
  expect(issues(task, graph, { interactive: true })).toEqual([]);
  expect(issues('On the graph, draw the line of best fit.', { type: 'bar_chart' }).join()).toContain(
    'drawing controls',
  );
  expect(issues('Draw conclusions based on the graph.', graph)).toEqual([]);
  expect(issues('Draw a tangent at x=1 on your copy of the graph.', graph)).toEqual([]);
  expect(issues('Draw a tangent at x=1.', graph).join()).toContain('drawing controls');
});
it.each([
  'Mark the points on the graph.',
  'On the axes below, draw a line.',
  'Tracer la droite sur le graphique.',
  'Dibuja una recta sobre la gráfica.',
])('protects read-only charts for %s', (task) => {
  expect(issues(task, graph).join()).toContain('drawing controls');
  expect(issues(task, graph, { interactive: true })).toEqual([]);
  expect(issues('Draw your own graph on paper.', graph)).toEqual([]);
});
it('keeps physical data piecewise linear and checks explicit graph units', () => {
  const data = {
    ...graph,
    xAxisLabel: 'Time (s)',
    yAxisLabel: 'Distance (m)',
    datasets: [{ label: 'Journey', data: points((x) => x * x) }],
  };
  expect(issues('The graph plots distance (m) against time (min).', data).join()).toContain('units');
  expect(issues('The graph plots distance (m) against time (s). Give your answer in minutes.', data)).toEqual([]);
  expect(issues('The graph plots distance (metres) against time (seconds).', data)).toEqual([]);
  for (const ds of [data.datasets[0], { label: 'y = x²', data: points((x) => x * x) }]) {
    expect(displaySeries(data, ds)).toBe(ds.data);
  }
  for (const caption of ['Piecewise linear graph', 'Experimental measurements', 'Measured data', 'Discrete data']) {
    expect(displaySeries({ ...graph, caption }, parabola)).toBe(parabola.data);
  }
});
it('resamples only verified continuous functions, including cubics, in the supplied range', () => {
  for (
    const [series, fn] of [[parabola, f], [
      { label: 'y = x³ − 2x', data: points((x) => x * x * x - 2 * x) },
      (x: number) => x * x * x - 2 * x,
    ]] as const
  ) {
    const result = displaySeries(graph, series);
    expect(result.length).toBeGreaterThan(200);
    expect(result[0].x).toBe(0);
    expect(result.at(-1)?.x).toBe(7);
    expect(result.every(({ x, y }) => Math.abs(fn(x) - y) < 1e-8)).toBe(true);
  }
  for (
    const label of ['Recorded measurements', 'y = 1/x', 'y = sin(x)', 'y = x² - 6x + 2 + log(x)', 'y = x²; alert(0)']
  ) {
    const series = { ...parabola, label };
    expect(displaySeries(graph, series)).toBe(series.data);
  }
});
