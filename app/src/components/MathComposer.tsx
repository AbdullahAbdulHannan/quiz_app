import React, { useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ArrowUp, Camera, Image as PhotoIcon, Pencil, Plus, Sigma, Square, X, type LucideIcon } from 'lucide-react-native';
import { ErrorText } from '@/components/ui';
import { MAX_MATH_QUESTION, type MathImage } from '@/lib/mathSolver';
import { C, radius } from '@/lib/theme';

const symbols = ['²', '³', '^', '√', 'π', 'θ', '°', '÷', '×', '≤', '≥', '±', '∞', '∫', 'Σ'];

export type MathAttachment = { image: MathImage; label: string; uncertainty?: string };

type Props = {
  value: string;
  onChange: (value: string) => void;
  attachment?: MathAttachment;
  followUp?: boolean;
  status?: 'picking' | 'reading' | 'solving' | 'loading';
  error: string;
  onPick: (camera: boolean) => void;
  onWrite: () => void;
  onRemove: () => void;
  onSend: () => void;
  onCancel: () => void;
};

function ToolButton({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.tool}>
      <Icon size={19} color={C.primary} />
      <Text style={styles.toolLabel}>{label}</Text>
    </Pressable>
  );
}

export function MathComposer({
  value, onChange, attachment, followUp, status, error, onPick, onWrite, onRemove, onSend, onCancel,
}: Props) {
  const [panel, setPanel] = useState<'attachments' | 'symbols'>();
  const selection = useRef<{ start: number; end: number } | undefined>(undefined);
  const working = status !== undefined;
  const canSend = !working && Boolean(value.trim());
  const canCancel = status === 'reading' || status === 'solving';

  function insert(symbol: string) {
    const { start, end } = selection.current ?? { start: value.length, end: value.length };
    const next = value.slice(0, start) + symbol + value.slice(end);
    if (next.length > MAX_MATH_QUESTION) return;
    selection.current = { start: start + symbol.length, end: start + symbol.length };
    onChange(next);
  }

  function toggle(next: 'attachments' | 'symbols') {
    setPanel((current) => current === next ? undefined : next);
  }

  return (
    <View style={styles.composer}>
      <ErrorText>{error}</ErrorText>
      <View style={styles.inputShell}>
        {attachment ? (
          <View style={styles.attachment}>
            <Image
              accessibilityLabel={attachment.label}
              source={{ uri: 'data:' + attachment.image.mime + ';base64,' + attachment.image.base64 }}
              resizeMode="cover"
              style={styles.thumbnail}
            />
            <View style={styles.attachmentContent}>
              <Text style={styles.toolLabel}>{attachment.label}</Text>
              {attachment.uncertainty ? <Text style={styles.help} numberOfLines={2}>{attachment.uncertainty}</Text> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Remove attachment" disabled={working} onPress={onRemove} style={styles.iconButton}>
              <X size={18} color={working ? C.line : C.sub} />
            </Pressable>
          </View>
        ) : null}
        <TextInput
          accessibilityLabel="Math question"
          placeholder={attachment ? 'Review the text or add a question' : followUp ? 'Ask a follow-up' : 'Ask a math question'}
          placeholderTextColor={C.sub}
          style={styles.input}
          multiline
          autoCorrect={false}
          editable={!working}
          maxLength={MAX_MATH_QUESTION}
          value={value}
          onSelectionChange={({ nativeEvent }) => { selection.current = nativeEvent.selection; }}
          onChangeText={(next) => onChange(next)}
        />

        {panel === 'attachments' && !working ? (
          <View style={styles.panel}>
            {Platform.OS !== 'web' ? (
              <ToolButton icon={Camera} label="Take photo" onPress={() => { setPanel(undefined); onPick(true); }} />
            ) : null}
            <ToolButton icon={PhotoIcon} label="Choose photo" onPress={() => { setPanel(undefined); onPick(false); }} />
            <ToolButton icon={Pencil} label="Write by hand" onPress={() => { setPanel(undefined); onWrite(); }} />
          </View>
        ) : null}
        {panel === 'symbols' && !working ? (
          <View style={[styles.panel, styles.symbols]}>
            {symbols.map((symbol) => (
              <Pressable
                key={symbol}
                accessibilityRole="button"
                accessibilityLabel={'Insert ' + symbol}
                onPress={() => insert(symbol)}
                style={styles.symbol}
              >
                <Text style={styles.symbolText}>{symbol}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.toolbar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add attachment"
            accessibilityState={{ expanded: panel === 'attachments', disabled: working }}
            disabled={working}
            onPress={() => toggle('attachments')}
            style={[styles.iconButton, panel === 'attachments' && styles.activeTool]}
          >
            <Plus size={23} color={working ? C.line : C.primary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Math symbols"
            accessibilityState={{ expanded: panel === 'symbols', disabled: working }}
            disabled={working}
            onPress={() => toggle('symbols')}
            style={[styles.iconButton, panel === 'symbols' && styles.activeTool]}
          >
            <Sigma size={20} color={working ? C.line : C.primary} />
          </Pressable>
          <View style={styles.status} accessibilityLiveRegion="polite">
            {status && <Text style={styles.help}>{status === 'reading' ? 'Reading attachment…' : status === 'picking' ? 'Preparing image…' : status === 'loading' ? 'Loading chat…' : 'Solving…'}</Text>}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={canCancel ? 'Cancel request' : 'Solve'}
            accessibilityState={{ disabled: !canSend && !canCancel }}
            disabled={!canSend && !canCancel}
            onPress={canCancel ? onCancel : () => { setPanel(undefined); onSend(); }}
            style={[styles.iconButton, styles.send, !canSend && !canCancel && styles.inactiveSend]}
          >
            {status === 'picking' || status === 'loading' ? <ActivityIndicator color={C.sub} size="small" />
              : canCancel ? <Square size={16} fill="#fff" color="#fff" />
                : <ArrowUp size={23} color={canSend ? '#fff' : C.sub} />}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  composer: { width: '100%', gap: 8, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 },
  inputShell: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: radius.lg, padding: 7 },
  input: { color: C.ink, fontSize: 16, minHeight: 52, maxHeight: 110, padding: 8, textAlignVertical: 'top' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  status: { flex: 1 },
  iconButton: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  activeTool: { backgroundColor: C.primarySoft },
  send: { backgroundColor: C.primary },
  inactiveSend: { backgroundColor: C.bg },
  panel: { backgroundColor: C.bg, borderRadius: radius.md, padding: 6, marginBottom: 4, gap: 2 },
  tool: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 },
  toolLabel: { color: C.ink, fontSize: 14, fontWeight: '600' },
  symbols: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  symbol: { minWidth: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  symbolText: { color: C.primary, fontSize: 19, fontWeight: '600' },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.bg, borderRadius: radius.md, padding: 6 },
  attachmentContent: { flex: 1 },
  thumbnail: { width: 42, height: 42, borderRadius: radius.sm },
  help: { color: C.sub, fontSize: 12, lineHeight: 17 },
});
