export type XY = { x: number; y: number };
type VisualInfo = { title: string; description: string };
export type CategoryChart = VisualInfo & {
  kind: 'categoryChart';
  layout: 'grouped' | 'stacked' | 'pie' | 'donut';
  categories: string[];
  valueLabel: string;
  series: { label: string; values: number[] }[];
};
export type DataChart = VisualInfo & {
  kind: 'dataChart';
  xLabel: string;
  yLabel: string;
  series: { label: string; mark: 'line' | 'scatter' | 'area' | 'step'; points: XY[] }[];
};
export type Histogram = VisualInfo & {
  kind: 'histogram';
  xLabel: string;
  edges: number[];
  values: number[];
  counts: number[];
};
export type DiagramTone = 'ink' | 'violet' | 'blue' | 'green' | 'orange' | 'red' | 'gray';
export type DiagramShape = { tone: DiagramTone } & (
  | { kind: 'line' | 'arrow'; from: XY; to: XY; dashed: boolean }
  | { kind: 'polyline'; points: XY[]; dashed: boolean }
  | { kind: 'polygon'; points: XY[]; filled: boolean }
  | { kind: 'circle' | 'ellipse'; center: XY; rx: number; ry: number; filled: boolean }
  | { kind: 'arc'; center: XY; radius: number; start: number; sweep: number }
  | { kind: 'bezier'; from: XY; control1: XY; control2: XY; to: XY; dashed: boolean }
  | { kind: 'point'; at: XY; open: boolean }
  | { kind: 'label'; at: XY; text: string; align: 'start' | 'middle' | 'end' }
);
export type Diagram = VisualInfo & {
  kind: 'diagram';
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  shapes: DiagramShape[];
};

export type ExtendedMathVisual = CategoryChart | DataChart | Histogram | Diagram;

export const formatValue = (value: number) => value.toString();

export function pieParts(values: number[]) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];
  let fraction = 0;
  return values.map((value) => {
    const start = fraction;
    fraction += value / total;
    return { start: start * 360, sweep: value / total * 360, percent: value / total * 100 };
  });
}

export function categoryBars(chart: CategoryChart) {
  return chart.categories.map((_, category) => {
    let positive = 0;
    let negative = 0;
    return chart.series.map(({ values }) => {
      const value = values[category];
      const start = chart.layout !== 'stacked' ? 0 : value >= 0 ? positive : negative;
      const end = start + value;
      if (value >= 0) positive = end;
      else negative = end;
      return { start, end };
    });
  });
}

export function histogramBins(histogram: Histogram) {
  const counts = histogram.counts.length ? histogram.counts : Array<number>(histogram.edges.length - 1).fill(0);
  if (!histogram.counts.length) {
    for (const value of histogram.values) {
      // A boundary goes in the bin on its right. The last bin includes its upper endpoint.
      const boundary = histogram.edges.findIndex((edge) => edge > value);
      counts[boundary === -1 ? counts.length - 1 : boundary - 1]++;
    }
  }
  const bins = counts.map((count, index) => ({
    low: histogram.edges[index], high: histogram.edges[index + 1], count,
  }));
  const width = bins[0].high - bins[0].low;
  const density = bins.some(({ low, high }) => Math.abs((high - low) / width - 1) > 1e-8);
  return {
    density,
    bins: bins.map((bin) => ({ ...bin, height: density ? bin.count / (bin.high - bin.low) : bin.count })),
  };
}

export function chartRange(values: number[], includeZero = false) {
  const low = Math.min(...values, ...(includeZero ? [0] : []));
  const high = Math.max(...values, ...(includeZero ? [0] : []));
  if (low !== high) return { low, high };
  if (includeZero) return { low: 0, high: 1 };
  const pad = Math.abs(low) * 0.1 || 1;
  return { low: low - pad, high: high + pad };
}
