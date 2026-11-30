import React, { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { Body, Button, Row, Sub } from '@/components/ui';
import { categoryBars, chartRange, formatValue, histogramBins, pieParts, type CategoryChart, type DataChart, type Histogram } from '@/lib/mathVisuals';
import { C } from '@/lib/theme';

const W = 360;
const H = 248;
const left = 50;
const right = W - 14;
const top = 14;
const bottom = H - 44;
const steps = [0, 0.25, 0.5, 0.75, 1];
const colors = [
  '#5B3DF5', '#1672BE', '#12794D', '#AF590C', '#B43C57', '#177D83', '#82459F', '#776412',
  '#DA6C98', '#4D5C92', '#667A29', '#D05037', '#50656C', '#258FA8', '#8C5F4D', '#78456F',
];
const color = (index: number) => colors[index % colors.length];
const shorten = (label: string, max = 17) => label.length > max ? label.slice(0, max - 1) + '…' : label;
const axisValue = (value: number) => {
  const absolute = Math.abs(value);
  return absolute >= 10000 || (absolute > 0 && absolute < 0.001) ? value.toExponential(1) : Number(value.toPrecision(4)).toString();
};
const tickAnchor = (step: number) => step === 0 ? 'start' : step === 1 ? 'end' : 'middle';

function ChartLegend({ rows }: { rows: { label: string; color: string }[] }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {rows.map((row, i) => (
        <Row key={i} style={{ flexShrink: 1 }} gap={6}>
          <View style={{ backgroundColor: row.color, width: 10, height: 10, borderRadius: 2 }} />
          <View style={{ flexShrink: 1 }}><Sub>{row.label}</Sub></View>
        </Row>
      ))}
    </View>
  );
}

function ChartData({ rows }: { rows: { label: string; value: string }[] }) {
  const [show, setShow] = useState(false);
  return (
    <>
      <Button label={show ? 'Hide chart data' : 'Show chart data'} variant="ghost" small onPress={() => setShow(!show)} />
      {show ? rows.map((row, i) => (
        <Row key={i} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}><Sub>{row.label}</Sub></View>
          <View style={{ flex: 1 }}><Body size={13}>{row.value}</Body></View>
        </Row>
      )) : null}
    </>
  );
}

function PieceChart({ chart }: { chart: CategoryChart }) {
  const { values } = chart.series[0];
  const parts = pieParts(values);
  const cx = W / 2, cy = 88, radius = 72;
  const at = (degrees: number) => {
    const radians = (degrees - 90) * Math.PI / 180;
    return (cx + Math.cos(radians) * radius) + ' ' + (cy + Math.sin(radians) * radius);
  };
  const total = values.reduce((sum, n) => sum + n, 0);
  return (
    <>
      <Svg width="100%" height={176} viewBox={'0 0 ' + W + ' 176'} accessible accessibilityRole="image" accessibilityLabel={chart.title}>
        {parts.map(({ start, sweep }, i) => {
          if (sweep <= 0) return null;
          if (sweep >= 360 - 1e-8) return <Circle key={i} cx={cx} cy={cy} r={radius} fill={color(i)} />;
          return (
            <Path key={i} fill={color(i)} stroke={C.card} strokeWidth={0.75}
              d={'M ' + cx + ' ' + cy + ' L ' + at(start) + ' A ' + radius + ' ' + radius + ' 0 ' + (sweep > 180 ? 1 : 0) + ' 1 ' + at(start + sweep) + ' Z'} />
          );
        })}
        {chart.layout === 'donut' ? (
          <G>
            <Circle cx={cx} cy={cy} r={37} fill={C.card} />
            <SvgText x={cx} y={cy + 5} textAnchor="middle" fontSize={14} fill={C.ink}>{formatValue(total)}</SvgText>
          </G>
        ) : null}
      </Svg>
      <ChartLegend rows={parts.map(({ percent }, i) => ({
        label: chart.categories[i] + ' · ' + formatValue(values[i]) + ' (' + Number(percent.toFixed(2)) + '%)',
        color: color(i),
      }))} />
    </>
  );
}

export function CategoryChartFigure({ chart }: { chart: CategoryChart }) {
  if (chart.layout === 'pie' || chart.layout === 'donut') return <PieceChart chart={chart} />;
  const bars = categoryBars(chart);
  const range = chartRange(bars.flatMap((group) => group.flatMap(({ start, end }) => [start, end])), true);
  const stacked = chart.layout === 'stacked';
  const xStart = 104;
  const toX = (value: number) => xStart + (value - range.low) / (range.high - range.low) * (right - xStart);
  const rowHeight = Math.max(24, stacked ? 24 : chart.series.length * 6 + 10);
  const chartBottom = top + chart.categories.length * rowHeight;
  const height = chartBottom + 44;
  const barHeight = stacked ? rowHeight - 7 : (rowHeight - 7) / chart.series.length;
  return (
    <>
      <Svg width="100%" height={height} viewBox={'0 0 ' + W + ' ' + height} accessible accessibilityRole="image" accessibilityLabel={chart.title}>
        {steps.map((step) => {
          const value = range.low + step * (range.high - range.low);
          return (
            <G key={step}>
              <Line x1={toX(value)} x2={toX(value)} y1={top} y2={chartBottom} stroke={C.line} />
              <SvgText x={toX(value)} y={chartBottom + 15} fill={C.sub} textAnchor={tickAnchor(step)} fontSize={10}>{axisValue(value)}</SvgText>
            </G>
          );
        })}
        <Line x1={toX(0)} x2={toX(0)} y1={top} y2={chartBottom} stroke={C.sub} />
        {bars.map((group, i) => {
          const y = top + rowHeight * i;
          return (
            <G key={i}>
              <SvgText x={xStart - 6} y={y + rowHeight / 2 + 3} fontSize={11} textAnchor="end" fill={C.ink}>{shorten(chart.categories[i], 15)}</SvgText>
              {group.map(({ start, end }, j) => (
                <Rect key={j} x={Math.min(toX(start), toX(end))} y={y + 3 + (stacked ? 0 : j * barHeight)}
                  width={Math.abs(toX(end) - toX(start))} height={barHeight - (stacked ? 0 : 1)} fill={color(j)} />
              ))}
            </G>
          );
        })}
        {chart.valueLabel ? <SvgText x={(xStart + right) / 2} y={height - 9} textAnchor="middle" fill={C.ink} fontSize={11}>{shorten(chart.valueLabel, 38)}</SvgText> : null}
      </Svg>
      <ChartLegend rows={chart.series.map(({ label }, i) => ({ label: label || chart.valueLabel || 'Series ' + (i + 1), color: color(i) }))} />
      <ChartData rows={chart.categories.map((label, i) => ({
        label, value: chart.series.map((series, j) => (chart.series.length > 1 ? (series.label || 'Series ' + (j + 1)) + ' ' : '') + formatValue(series.values[i])).join(' · '),
      }))} />
    </>
  );
}

function Axes({ x, y, xLabel, yLabel }: {
  x: { low: number; high: number }; y: { low: number; high: number }; xLabel: string; yLabel: string;
}) {
  return (
    <G>
      {steps.map((step) => {
        const px = left + step * (right - left);
        const py = bottom - step * (bottom - top);
        return (
          <G key={step}>
            <Line x1={px} x2={px} y1={top} y2={bottom} stroke={C.line} />
            <Line x1={left} x2={right} y1={py} y2={py} stroke={C.line} />
            <SvgText x={px} y={bottom + 15} fill={C.sub} textAnchor={tickAnchor(step)} fontSize={10}>{axisValue(x.low + step * (x.high - x.low))}</SvgText>
            <SvgText x={left - 5} y={py + 3} fill={C.sub} textAnchor="end" fontSize={10}>{axisValue(y.low + step * (y.high - y.low))}</SvgText>
          </G>
        );
      })}
      <Line x1={left} x2={left} y1={top} y2={bottom} stroke={C.sub} />
      <Line x1={left} x2={right} y1={bottom} y2={bottom} stroke={C.sub} />
      {xLabel ? <SvgText x={(left + right) / 2} y={H - 8} fontSize={11} fill={C.ink} textAnchor="middle">{shorten(xLabel, 40)}</SvgText> : null}
      {yLabel ? <SvgText x={10} y={(top + bottom) / 2} rotation={-90} originX={10} originY={(top + bottom) / 2}
        fontSize={11} textAnchor="middle" fill={C.ink}>{shorten(yLabel, 27)}</SvgText> : null}
    </G>
  );
}

function coordinates(x: { low: number; high: number }, y: { low: number; high: number }) {
  return {
    toX: (n: number) => left + (n - x.low) / (x.high - x.low) * (right - left),
    toY: (n: number) => bottom - (n - y.low) / (y.high - y.low) * (bottom - top),
  };
}

export function DataChartFigure({ chart }: { chart: DataChart }) {
  const points = chart.series.flatMap((series) => series.points);
  const x = chartRange(points.map((p) => p.x));
  const y = chartRange(points.map((p) => p.y), chart.series.some((series) => series.mark === 'area'));
  const { toX, toY } = coordinates(x, y);
  return (
    <>
      <Svg width="100%" height={H} viewBox={'0 0 ' + W + ' ' + H} accessible accessibilityRole="image" accessibilityLabel={chart.title}>
        <Axes x={x} y={y} xLabel={chart.xLabel} yLabel={chart.yLabel} />
        {chart.series.map((series, i) => {
          if (series.mark === 'scatter') {
            return series.points.map((p, j) => <Circle key={i + '-' + j} cx={toX(p.x)} cy={toY(p.y)} r={3.5} fill={color(i)} />);
          }
          const ordered = [...series.points].sort((a, b) => a.x - b.x);
          const path = ordered.map(({ x: px, y: py }, j) => {
            if (!j) return 'M ' + toX(px) + ' ' + toY(py);
            return series.mark === 'step' ? 'H ' + toX(px) + ' V ' + toY(py) : 'L ' + toX(px) + ' ' + toY(py);
          }).join(' ');
          return (
            <G key={i}>
              {series.mark === 'area' ? <Path d={path + ' V ' + toY(0) + ' H ' + toX(ordered[0].x) + ' Z'} fill={color(i)} fillOpacity={0.2} /> : null}
              <Path d={path} stroke={color(i)} strokeWidth={2.2} fill="none" />
            </G>
          );
        })}
      </Svg>
      <ChartLegend rows={chart.series.map(({ label, mark }, i) => ({ label: label || mark, color: color(i) }))} />
    </>
  );
}

export function HistogramFigure({ histogram }: { histogram: Histogram }) {
  const { bins, density } = histogramBins(histogram);
  const x = { low: bins[0].low, high: bins[bins.length - 1].high };
  const y = chartRange(bins.map((bin) => bin.height), true);
  const { toX, toY } = coordinates(x, y);
  return (
    <>
      <Svg width="100%" height={H} viewBox={'0 0 ' + W + ' ' + H} accessible accessibilityRole="image" accessibilityLabel={histogram.title}>
        <Axes x={x} y={y} xLabel={histogram.xLabel} yLabel={density ? 'Frequency density' : 'Frequency'} />
        {bins.map(({ low, high, height }, i) => (
          <Rect key={i} x={toX(low)} y={toY(height)} width={toX(high) - toX(low)} height={bottom - toY(height)}
            fill={C.primary} fillOpacity={0.72} stroke={C.card} strokeWidth={0.8} />
        ))}
      </Svg>
      {density ? <Sub>With unequal bin widths, each bar’s area represents its frequency.</Sub> : null}
      <ChartData rows={bins.map(({ low, high, count }, i) => ({
        label: '[' + formatValue(low) + ', ' + formatValue(high) + (i === bins.length - 1 ? ']' : ')'),
        value: formatValue(count),
      }))} />
    </>
  );
}
