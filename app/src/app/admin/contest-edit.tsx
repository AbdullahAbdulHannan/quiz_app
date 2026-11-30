import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Check, Plus, Trash2, Upload } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Badge, Body, Button, Card, Chip, ErrorText, Field, H2, Loading, Notice, Row, Screen, Sub } from '@/components/ui';
import { parseQuestionFile, type ImportResult } from '@/lib/importQuestions';
import { readFileText } from '@/lib/readFileText';
import { api, errMsg } from '@/lib/api';
import { fmtDateTime, parseLocalInput, toLocalInput } from '@/lib/format';
import { C } from '@/lib/theme';
import type { AdminLeaderRow, QuestionDraft } from '@/lib/types';

const blankQ = (): QuestionDraft => ({ text: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' });

export default function ContestEdit() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;
  const [loading, setLoading] = useState(editing);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('General');
  const [start, setStart] = useState(toLocalInput(Date.now() + 60 * 60 * 1000));
  const [seconds, setSeconds] = useState('20');
  const [status, setStatus] = useState<'draft' | 'published'>('published');
  const [imp, setImp] = useState<(ImportResult & { name: string }) | null>(null);
  const [questions, setQuestions] = useState<QuestionDraft[]>([blankQ()]);
  const [started, setStarted] = useState(false);
  const [board, setBoard] = useState<AdminLeaderRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!editing) return;
    api.adminContest(Number(id))
      .then((c) => {
        setTitle(c.title);
        setDescription(c.description);
        setCategory(c.category);
        setStart(toLocalInput(c.startAt));
        setSeconds(String(c.perQuestionSeconds));
        setStatus(c.status);
        setQuestions(c.questions.map((q) => ({ ...q })));
        setStarted(c.startAt <= Date.now());
        setBoard(c.leaderboard);
      })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [editing, id]);

  const patchQ = (i: number, p: Partial<QuestionDraft>) => setQuestions((qs) => qs.map((q, k) => (k === i ? { ...q, ...p } : q)));
  const setOpt = (qi: number, oi: number, v: string) => patchQ(qi, { options: questions[qi].options.map((o, k) => (k === oi ? v : o)) });

  function quick(minutes: number) {
    setStart(toLocalInput(Date.now() + minutes * 60000));
  }
  function tomorrow6pm() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(18, 0, 0, 0);
    setStart(toLocalInput(d.getTime()));
  }

  async function pickFile() {
    setError('');
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', 'text/markdown', 'text/csv', 'application/json', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '*/*'],
        copyToCacheDirectory: true,
      });
      if (r.canceled || !r.assets[0]) return;
      const a = r.assets[0];
      const text = await readFileText(a.uri, a.name, (a as { file?: File }).file);
      setImp({ ...parseQuestionFile(a.name, text), name: a.name });
    } catch (e) {
      setError(errMsg(e));
    }
  }

  function applyImport(mode: 'add' | 'replace') {
    if (!imp) return;
    const incoming = imp.questions.map((q) => ({ ...q, options: [...q.options] }));
    const current = questions.filter((q) => q.text.trim() !== '');
    setQuestions(mode === 'replace' || current.length === 0 ? incoming : [...current, ...incoming]);
    setImp(null);
  }

  async function save() {
    setError('');
    const startAt = parseLocalInput(start);
    if (Number.isNaN(startAt)) return setError('Start time must look like 2026-11-20 18:00');
    const per = Number(seconds);
    const payload = {
      title,
      description,
      category,
      startAt,
      perQuestionSeconds: per,
      status,
      questions: questions.map((q) => {
        // drop trailing empty options, keep the correct index valid
        const opts = q.options.map((o) => o.trim());
        const kept = opts.filter((o, i) => o || i < 2);
        return { text: q.text, options: kept, correctIndex: Math.min(q.correctIndex, kept.length - 1), explanation: q.explanation };
      }),
    };
    setBusy(true);
    try {
      await api.adminSaveContest(editing ? Number(id) : null, payload);
      router.back();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    setBusy(true);
    try {
      await api.adminDeleteContest(Number(id));
      router.back();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <Screen>
      <Stack.Screen options={{ title: editing ? 'Edit contest' : 'New contest' }} />
      {started ? <Notice tone="honey">This contest has started, so its questions and time are locked. You can still delete it.</Notice> : null}

      <Card>
        <H2>Details</H2>
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="Friday General Knowledge Cup" editable={!started} />
        <Field label="Description" value={description} onChangeText={setDescription} placeholder="What is this contest about?" multiline editable={!started} />
        <Field label="Category" value={category} onChangeText={setCategory} placeholder="General" editable={!started} />
      </Card>

      <Card>
        <H2>Schedule</H2>
        <Field label="Start time (your local time)" value={start} onChangeText={setStart} placeholder="2026-11-20 18:00" editable={!started} autoCapitalize="none" />
        {!started ? (
          <Row style={{ flexWrap: 'wrap' }}>
            <Chip label="In 10 min" onPress={() => quick(10)} />
            <Chip label="In 1 hour" onPress={() => quick(60)} />
            <Chip label="Tomorrow 6 pm" onPress={tomorrow6pm} />
          </Row>
        ) : null}
        {!Number.isNaN(parseLocalInput(start)) ? <Sub>Starts {fmtDateTime(parseLocalInput(start))}</Sub> : null}
        <Field label="Seconds per question" value={seconds} onChangeText={setSeconds} keyboardType="number-pad" hint="5 to 120. Questions advance automatically." editable={!started} />
        <Row>
          <Chip label="Published" active={status === 'published'} onPress={() => !started && setStatus('published')} />
          <Chip label="Draft (hidden)" active={status === 'draft'} onPress={() => !started && setStatus('draft')} />
        </Row>
        <Badge label="Free for all players" tone="green" />
      </Card>

      {questions.map((q, qi) => (
        <Card key={qi} accent={C.primary}>
          <Row style={{ justifyContent: 'space-between' }}>
            <H2>Question {qi + 1}</H2>
            {!started && questions.length > 1 ? (
              <Pressable onPress={() => setQuestions((qs) => qs.filter((_, k) => k !== qi))} hitSlop={8}>
                <Trash2 size={18} color={C.red} />
              </Pressable>
            ) : null}
          </Row>
          <Field label="Question" value={q.text} onChangeText={(v) => patchQ(qi, { text: v })} multiline editable={!started} />
          <Sub>Tap the circle to mark the correct answer.</Sub>
          {q.options.map((o, oi) => (
            <Row key={oi} gap={10}>
              <Pressable
                disabled={started}
                onPress={() => patchQ(qi, { correctIndex: oi })}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  borderWidth: 2,
                  borderColor: q.correctIndex === oi ? C.green : C.line,
                  backgroundColor: q.correctIndex === oi ? C.green : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {q.correctIndex === oi ? <Check size={16} color="#fff" /> : null}
              </Pressable>
              <View style={{ flex: 1 }}>
                <Field label="" value={o} onChangeText={(v) => setOpt(qi, oi, v)} placeholder={`Option ${String.fromCharCode(65 + oi)}`} editable={!started} />
              </View>
            </Row>
          ))}
          {!started && q.options.length < 6 ? (
            <Button small variant="ghost" label="Add option" icon={Plus} onPress={() => patchQ(qi, { options: [...q.options, ''] })} />
          ) : null}
          <Field label="Explanation (shown after the contest)" value={q.explanation} onChangeText={(v) => patchQ(qi, { explanation: v })} multiline editable={!started} />
        </Card>
      ))}

      {!started ? (
        <Card>
          <H2>Import questions from a file</H2>
          <Sub size={13}>Upload a .txt, .docx, .csv or .json file and the questions and options fill in by themselves. Format: a numbered question, options A to D, then "Answer: B" (a * after the right option also works). Optional "Explanation:" line. Sample files are in the samples folder.</Sub>
          <Button small variant="secondary" icon={Upload} label="Choose file" onPress={pickFile} />
          {imp ? (
            <>
              <Notice tone={imp.questions.length ? 'green' : 'red'}>{imp.name}: found {imp.questions.length} question{imp.questions.length === 1 ? '' : 's'}{imp.warnings.length ? `, ${imp.warnings.length} skipped` : ''}.</Notice>
              {imp.warnings.slice(0, 8).map((w, i) => <Sub key={i} size={12}>{w}</Sub>)}
              {imp.questions.slice(0, 3).map((q, i) => <Sub key={i} size={13}>{i + 1}. {q.text} → {String.fromCharCode(65 + q.correctIndex)}</Sub>)}
              {imp.questions.length ? (
                <Row>
                  <View style={{ flex: 1 }}><Button small label="Add to questions" onPress={() => applyImport('add')} /></View>
                  <Button small variant="danger" label="Replace all" onPress={() => applyImport('replace')} />
                </Row>
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}
      {!started ? <Button variant="secondary" icon={Plus} label="Add question" onPress={() => setQuestions((qs) => [...qs, blankQ()])} /> : null}

      {board.length > 0 ? (
        <Card>
          <H2>Leaderboard (⚠ = screenshot attempts reported)</H2>
          {board.slice(0, 20).map((r) => (
            <Row key={r.userId} style={{ justifyContent: 'space-between' }}>
              <Body size={14}>{r.rank}. {r.name}{r.flags > 0 ? `  ⚠ ${r.flags} screenshot${r.flags > 1 ? 's' : ''}` : ''}</Body>
              <Body size={14} bold>{r.score} · {r.percent}%</Body>
            </Row>
          ))}
        </Card>
      ) : null}

      <ErrorText>{error}</ErrorText>
      {!started ? <Button label={editing ? 'Save changes' : 'Create contest'} onPress={save} loading={busy} /> : null}
      {editing ? (
        <Button variant="danger" icon={Trash2} label={confirmDelete ? 'Tap again to delete for good' : 'Delete contest'} onPress={remove} disabled={busy} />
      ) : null}
      <Text style={{ height: 1 }}> </Text>
    </Screen>
  );
}
