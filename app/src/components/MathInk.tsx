import React, { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { InkCanvas, InkCanvasRef } from 'react-native-inkpad';
import { Button, Notice, Row, Sub } from '@/components/ui';
import { errMsg } from '@/lib/api';
import { MAX_MATH_IMAGE, type MathImage } from '@/lib/mathSolver';
import { C, radius } from '@/lib/theme';

// Inkpad registers a native view, so load it only in builds that include it.
const expoGo = Platform.OS !== 'web' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Canvas: typeof InkCanvas | null = expoGo ? null : require('react-native-inkpad').InkCanvas;

export function MathInk({ busy, onRead, onError, onDrawing }: {
  busy: boolean;
  onRead: (image: MathImage) => Promise<void>;
  onError: (message: string) => void;
  onDrawing: (active: boolean) => void;
}) {
  const canvas = useRef<InkCanvasRef>(null);
  const mounted = useRef(true);
  const [state, setState] = useState({ strokeCount: 0, canUndo: false, canRedo: false });
  const [erase, setErase] = useState(false);
  const [exporting, setExporting] = useState(false);
  const locked = busy || exporting;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function read() {
    if (!canvas.current || locked) return;
    setExporting(true);
    try {
      const drawing = await canvas.current.toImage({
        format: 'png', trim: { padding: 20 }, base64: true, maxSize: 1440,
      });
      if (!mounted.current) return;
      if (!drawing.base64 || drawing.base64.length > MAX_MATH_IMAGE) {
        throw new Error('The drawing is too large. Try writing just the question you want to solve.');
      }
      await onRead({ mime: 'image/png', base64: drawing.base64 });
    } catch (e) {
      if (mounted.current) onError(errMsg(e));
    } finally {
      if (mounted.current) setExporting(false);
    }
  }

  if (!Canvas) return <Notice>Handwriting is available in a QuizHive development or release build.</Notice>;
  return (
    <View style={{ gap: 10 }}>
      <Sub>Write your equation or sketch the figure. Include any given values or labels.</Sub>
      <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: radius.md, overflow: 'hidden' }}>
        <Canvas
          ref={canvas}
          style={{ height: 250 }}
          brush={{ color: C.ink, size: 4 }}
          background={{ color: '#fff' }}
          tool={erase ? 'erase' : 'draw'}
          editable={!locked}
          onChange={setState}
          onStrokeStart={() => onDrawing(true)}
          onStrokeEnd={() => onDrawing(false)}
        />
      </View>
      <Row style={{ flexWrap: 'wrap' }} gap={6}>
        <Button small label="Undo" variant="secondary" disabled={locked || !state.canUndo} onPress={() => canvas.current?.undo()} />
        <Button small label="Redo" variant="secondary" disabled={locked || !state.canRedo} onPress={() => canvas.current?.redo()} />
        <Button small label={erase ? 'Erasing' : 'Erase'} variant={erase ? 'primary' : 'secondary'} disabled={locked} onPress={() => setErase(!erase)} />
        <Button small label="Clear" variant="ghost" disabled={locked || !state.strokeCount} onPress={() => canvas.current?.clear()} />
      </Row>
      <Button label="Read handwriting" loading={locked} disabled={!state.strokeCount} onPress={() => void read()} />
    </View>
  );
}
