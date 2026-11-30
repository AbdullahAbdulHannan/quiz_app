import React, { useId, useMemo, useState } from 'react';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { CategoryChartFigure, DataChartFigure, HistogramFigure } from '@/components/MathCharts';
import { MathDiagram } from '@/components/MathDiagram';
import { Body, Button, Card, H2, Row, Sub } from '@/components/ui';
import { sampleCurve } from '@/lib/mathExpression';
import type { MathVisual as Visual, Plot, Triangle, UnitCircle } from '@/lib/mathSolver';
import { C } from '@/lib/theme';

const W = 360;
const H = 240;
const PAD = 32;
const plotWidth = W - 2 * PAD;
const plotHeight = H - 2 * PAD;
const palette = [C.primary, C.blue, '#B05400', '#148054'];
const ticks = [0, 0.25, 0.5, 0.75, 1];
const fmt = (value: number) => Number(value.toPrecision(4)).toString();

function PlotFigure({ plot }: { plot: Plot }) {
  const clipId = useId().replace(/[^a-zA-Z0-9_-]/g, '') + '-plot';
  const xSpan = plot.xMax - plot.xMin;
  const ySpan = plot.yMax - plot.yMin;
  const toX = (x: number) => PAD + (x - plot.xMin) / xSpan * plotWidth;
  const toY = (y: number) => H - PAD - (y - plot.yMin) / ySpan * plotHeight;
  const curves = useMemo(() => plot.curves.map((curve) => ({
    ...curve,
    segments: sampleCurve(curve.expression, plot.xMin, plot.xMax, plot.yMax - plot.yMin, curve.breaks),
  })), [plot]);
  const visiblePoints = plot.points.filter((p) => p.x >= plot.xMin && p.x <= plot.xMax && p.y >= plot.yMin && p.y <= plot.yMax);

  if (curves.every((curve) => !curve.segments?.length)) return <Sub>No supported curve could be drawn in this range.</Sub>;
  return (
    <>
      <Svg width="100%" height={H} viewBox={'0 0 ' + W + ' ' + H} accessible accessibilityLabel={plot.description || plot.title}>
        <Defs><ClipPath id={clipId}><Rect x={PAD} y={PAD} width={plotWidth} height={plotHeight} /></ClipPath></Defs>
        {ticks.map((t) => {
          const x = PAD + t * plotWidth;
          const y = PAD + t * plotHeight;
          return (
            <G key={t}>
              <Line x1={x} x2={x} y1={PAD} y2={H - PAD} stroke={C.line} />
              <Line x1={PAD} x2={W - PAD} y1={y} y2={y} stroke={C.line} />
              <SvgText x={x} y={H - PAD + 15} textAnchor="middle" fontSize={10} fill={C.sub}>{fmt(plot.xMin + t * xSpan)}</SvgText>
              <SvgText x={PAD - 4} y={y + 3} textAnchor="end" fontSize={10} fill={C.sub}>{fmt(plot.yMax - t * ySpan)}</SvgText>
            </G>
          );
        })}
        <G clipPath={'url(#' + clipId + ')'}>
          <Line x1={toX(0)} x2={toX(0)} y1={PAD} y2={H - PAD} stroke={C.sub} />
          <Line x1={PAD} x2={W - PAD} y1={toY(0)} y2={toY(0)} stroke={C.sub} />
          {curves.map((curve, i) => curve.segments?.map((segment, j) => (
            <Polyline
              key={i + '-' + j}
              points={segment.map(({ x, y }) => toX(x) + ',' + toY(Math.min(plot.yMax + ySpan * 4, Math.max(plot.yMin - ySpan * 4, y)))).join(' ')}
              fill="none"
              stroke={palette[i]}
              strokeWidth={2.5}
            />
          )))}
        </G>
        {visiblePoints.map((p, i) => (
          <G key={i}>
            <Circle cx={toX(p.x)} cy={toY(p.y)} r={4} fill={C.ink} />
            <SvgText x={toX(p.x)} y={toY(p.y) - 7} textAnchor="middle" fontSize={11} fontWeight="bold" fill={C.ink}>{p.label}</SvgText>
          </G>
        ))}
      </Svg>
      <Row style={{ flexWrap: 'wrap' }}>
        {curves.map((curve, i) => (
          <Body key={i} size={13} color={curve.segments?.length ? palette[i] : C.sub}>
            {curve.label || 'y = ' + curve.expression}{curve.segments?.length ? '' : ' (unavailable)'}
          </Body>
        ))}
      </Row>
    </>
  );
}

function TriangleFigure({ triangle }: { triangle: Triangle }) {
  const vertices = triangle.vertices;
  const [a, b, c] = vertices;
  const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (!area) return <Sub>These vertices do not form a triangle.</Sub>;
  const xs = vertices.map((p) => p.x);
  const ys = vertices.map((p) => p.y);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const scale = Math.min(plotWidth / (xMax - xMin), plotHeight / (yMax - yMin));
  const points = vertices.map((p) => ({
    x: W / 2 + (p.x - (xMin + xMax) / 2) * scale,
    y: H / 2 - (p.y - (yMin + yMax) / 2) * scale,
    label: p.label,
  }));
  const center = { x: points.reduce((sum, p) => sum + p.x, 0) / 3, y: points.reduce((sum, p) => sum + p.y, 0) / 3 };
  return (
    <Svg width="100%" height={H} viewBox={'0 0 ' + W + ' ' + H} accessible accessibilityLabel={triangle.description || triangle.title}>
      <Polygon points={points.map((p) => p.x + ',' + p.y).join(' ')} fill={C.primarySoft} stroke={C.primary} strokeWidth={2.5} />
      {points.map((p, i) => {
        const dx = p.x - center.x;
        const dy = p.y - center.y;
        const distance = Math.hypot(dx, dy);
        return (
          <G key={i}>
            <Circle cx={p.x} cy={p.y} r={3.5} fill={C.primary} />
            <SvgText x={p.x + 14 * dx / distance} y={p.y + 14 * dy / distance + 4} fill={C.ink} fontSize={12} textAnchor="middle">{p.label}</SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

function UnitCircleFigure({ circle }: { circle: UnitCircle }) {
  const [degrees, setDegrees] = useState(Math.round(((circle.angleDegrees % 360) + 360) % 360 * 10) / 10 % 360);
  const theta = degrees * Math.PI / 180;
  const sine = Math.sin(theta), cosine = Math.cos(theta);
  const cx = W / 2, cy = H / 2, r = 86;
  const px = cx + r * cosine, py = cy - r * sine;
  const arc = 24;
  const display = (n: number) => Math.abs(n) < 0.0005 ? '0' : fmt(n);
  const adjust = (delta: number) => setDegrees((now) => Math.round(((now + delta + 360) % 360) * 10) / 10);
  return (
    <>
      <Svg width="100%" height={H} viewBox={'0 0 ' + W + ' ' + H} accessible accessibilityLabel={'Unit circle at ' + degrees + ' degrees'}>
        <Line x1={cx - r - 18} x2={cx + r + 18} y1={cy} y2={cy} stroke={C.sub} />
        <Line x1={cx} x2={cx} y1={cy - r - 18} y2={cy + r + 18} stroke={C.sub} />
        <Circle cx={cx} cy={cy} r={r} fill="none" stroke={C.line} strokeWidth={2} />
        <Polygon points={cx + ',' + cy + ' ' + px + ',' + cy + ' ' + px + ',' + py} fill={C.primarySoft} />
        <Line x1={cx} x2={px} y1={cy} y2={cy} stroke={C.blue} strokeWidth={3} />
        <Line x1={px} x2={px} y1={cy} y2={py} stroke="#B05400" strokeWidth={3} />
        <Line x1={cx} x2={px} y1={cy} y2={py} stroke={C.primary} strokeWidth={2} />
        <Path d={'M ' + (cx + arc) + ' ' + cy + ' A ' + arc + ' ' + arc + ' 0 ' + (degrees > 180 ? 1 : 0) + ' 0 ' + (cx + arc * cosine) + ' ' + (cy - arc * sine)} stroke={C.primary} fill="none" />
        <Circle cx={px} cy={py} r={5} fill={C.primary} />
      </Svg>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Button small label="−15°" variant="secondary" onPress={() => adjust(-15)} />
        <Body bold>{degrees}°</Body>
        <Button small label="+15°" variant="secondary" onPress={() => adjust(15)} />
      </Row>
      <Body size={14}>cos θ = {display(cosine)}     sin θ = {display(sine)}</Body>
    </>
  );
}

export function MathVisual({ visual }: { visual: Visual }) {
  return (
    <Card>
      <H2>{visual.title}</H2>
      {visual.description ? <Sub>{visual.description}</Sub> : null}
      {visual.kind === 'plot' ? <PlotFigure plot={visual} /> : null}
      {visual.kind === 'triangle' ? <TriangleFigure triangle={visual} /> : null}
      {visual.kind === 'unitCircle' ? <UnitCircleFigure circle={visual} /> : null}
      {visual.kind === 'categoryChart' ? <CategoryChartFigure chart={visual} /> : null}
      {visual.kind === 'dataChart' ? <DataChartFigure chart={visual} /> : null}
      {visual.kind === 'histogram' ? <HistogramFigure histogram={visual} /> : null}
      {visual.kind === 'diagram' ? <MathDiagram diagram={visual} /> : null}
    </Card>
  );
}
