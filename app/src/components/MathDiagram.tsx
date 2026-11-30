import React from 'react';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Polyline, Text as SvgText } from 'react-native-svg';
import type { Diagram, DiagramShape, DiagramTone, XY } from '@/lib/mathVisuals';
import { C } from '@/lib/theme';

const width = 360;
const pad = 18;
const colors: Record<DiagramTone, string> = {
  ink: C.ink, violet: C.primary, blue: '#1672BE', green: '#12794D', orange: '#AF590C', red: '#B43C57', gray: C.sub,
};

function coordinates(point: XY) {
  return point.x + ' ' + point.y;
}

function DrawShape({ shape, transform, scale }: { shape: DiagramShape; transform: (p: XY) => XY; scale: number }) {
  const tone = colors[shape.tone];
  const stroke = { stroke: tone, strokeWidth: 2, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  switch (shape.kind) {
    case 'line':
    case 'arrow': {
      const from = transform(shape.from);
      const to = transform(shape.to);
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      if (distance < 1e-6) return null;
      const hx = (to.x - from.x) / distance;
      const hy = (to.y - from.y) / distance;
      const size = Math.min(10, distance / 3);
      const baseX = to.x - hx * size;
      const baseY = to.y - hy * size;
      return (
        <G>
          <Line x1={from.x} y1={from.y} x2={to.x} y2={to.y} {...stroke} strokeDasharray={shape.dashed ? '5 5' : undefined} />
          {shape.kind === 'arrow' ? (
            <Polygon points={[
              to,
              { x: baseX - hy * size / 2, y: baseY + hx * size / 2 },
              { x: baseX + hy * size / 2, y: baseY - hx * size / 2 },
            ].map(coordinates).join(' ')} fill={tone} />
          ) : null}
        </G>
      );
    }
    case 'polyline':
      return <Polyline points={shape.points.map(transform).map(coordinates).join(' ')} {...stroke}
        strokeDasharray={shape.dashed ? '5 5' : undefined} fill="none" />;
    case 'polygon':
      return <Polygon points={shape.points.map(transform).map(coordinates).join(' ')} {...stroke}
        fill={shape.filled ? tone : 'none'} fillOpacity={0.17} />;
    case 'circle':
    case 'ellipse': {
      const center = transform(shape.center);
      return <Ellipse cx={center.x} cy={center.y} rx={shape.rx * scale} ry={(shape.kind === 'circle' ? shape.rx : shape.ry) * scale}
        {...stroke} fill={shape.filled ? tone : 'none'} fillOpacity={0.17} />;
    }
    case 'arc': {
      const center = transform(shape.center);
      const radius = shape.radius * scale;
      const at = (degrees: number) => {
        const radians = degrees * Math.PI / 180;
        return coordinates({ x: center.x + Math.cos(radians) * radius, y: center.y - Math.sin(radians) * radius });
      };
      return <Path
        d={'M ' + at(shape.start) + ' A ' + radius + ' ' + radius + ' 0 ' + (Math.abs(shape.sweep) > 180 ? 1 : 0)
          + ' ' + (shape.sweep > 0 ? 0 : 1) + ' ' + at(shape.start + shape.sweep)}
        {...stroke} fill="none" />;
    }
    case 'bezier': {
      const [from, control1, control2, to] = [shape.from, shape.control1, shape.control2, shape.to].map(transform).map(coordinates);
      return <Path d={'M ' + from + ' C ' + control1 + ' ' + control2 + ' ' + to} {...stroke}
        strokeDasharray={shape.dashed ? '5 5' : undefined} fill="none" />;
    }
    case 'point': {
      const { x, y } = transform(shape.at);
      return <Circle cx={x} cy={y} r={4} {...stroke} fill={shape.open ? C.card : tone} />;
    }
    case 'label': {
      const { x, y } = transform(shape.at);
      return <SvgText x={x} y={y} fontSize={12} fontWeight="600" textAnchor={shape.align} fill={tone}>{shape.text}</SvgText>;
    }
  }
}

export function MathDiagram({ diagram }: { diagram: Diagram }) {
  const xSpan = diagram.xMax - diagram.xMin;
  const ySpan = diagram.yMax - diagram.yMin;
  const height = Math.min(410, Math.max(155, (width - 2 * pad) * ySpan / xSpan + 2 * pad));
  // Use one scale for both axes so a circle stays round and angles stay correct.
  const scale = Math.min((width - 2 * pad) / xSpan, (height - 2 * pad) / ySpan);
  const transform = ({ x, y }: XY) => ({
    x: width / 2 + (x - (diagram.xMin + diagram.xMax) / 2) * scale,
    y: height / 2 - (y - (diagram.yMin + diagram.yMax) / 2) * scale,
  });
  return (
    <Svg width="100%" height={height} viewBox={'0 0 ' + width + ' ' + height}
      accessible accessibilityRole="image" accessibilityLabel={diagram.description || diagram.title}>
      {diagram.shapes.map((shape, i) => <DrawShape key={i} shape={shape} scale={scale} transform={transform} />)}
    </Svg>
  );
}
