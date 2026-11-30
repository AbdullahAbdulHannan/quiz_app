import { ApiError, networkMessage, rpc } from './api';
import type { ExtendedMathVisual } from './mathVisuals';
import { supabase } from './supabase';

export const MAX_MATH_QUESTION = 4000;
export const MAX_MATH_IMAGE = 2_400_000;

export type MathImage = { mime: 'image/jpeg' | 'image/png'; base64: string };
export type MathTranscription = { question: string; uncertainty: string };
export type MathPoint = { x: number; y: number; label: string };
type VisualInfo = { title: string; description: string };
export type Plot = VisualInfo & {
  kind: 'plot';
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  curves: { expression: string; label: string; breaks: number[] }[];
  points: MathPoint[];
};
export type Triangle = VisualInfo & { kind: 'triangle'; vertices: MathPoint[] };
export type UnitCircle = VisualInfo & { kind: 'unitCircle'; angleDegrees: number };
export type MathVisual = Plot | Triangle | UnitCircle | ExtendedMathVisual;
export type MathSolution = {
  status: 'solved' | 'clarify';
  reviewStatus?: 'reviewed' | 'unavailable';
  interpretation: string;
  assumptions: string[];
  steps: { title: string; explanation: string; latex: string }[];
  answer: string;
  answerLatex: string;
  visuals: MathVisual[];
};
export type MathThread = { id: string; title: string; updatedAt: string; revision: number };
export type MathTurn = { position: number; requestId: string; question: string; solution: MathSolution };
export type MathChat = { thread: MathThread; turns: MathTurn[] };
type SavedTurn = { thread: MathThread; turn: MathTurn };

export const MATH_HISTORY_PAGE_SIZE = 25;
export const listMathThreads = (offset = 0) => rpc<MathThread[]>('math_list_threads', { p_offset: offset });
export const getMathThread = (id: string, before?: number) =>
  rpc<MathChat | null>('math_get_thread', { p_thread: id, p_before: before ?? null });

async function requestMath<T>(body: Record<string, unknown>, signal: AbortSignal): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError('Sign in again to continue.');

  const result = await supabase.functions.invoke<T>('math-solve', {
    signal, body, headers: { Authorization: 'Bearer ' + token },
  });
  if (result.error) {
    if (signal.aborted) throw result.error;
    if (!result.response) throw new ApiError(networkMessage());
    const failure = await result.response.json().catch(() => null);
    if (result.response.status === 404 && !failure?.error) throw new ApiError('Math Solver is being set up. Try again later.');
    throw new ApiError(failure?.error || failure?.message || 'Math Solver could not complete this request.', failure?.code);
  }
  if (!result.data) throw new ApiError('Math Solver returned an empty response.');
  return result.data;
}

export const transcribeMath = (image: MathImage, signal: AbortSignal) =>
  requestMath<MathTranscription>({ action: 'transcribe', image }, signal);

export async function solveMath(question: string, image: MathImage | undefined, thread: MathThread | undefined, requestId: string, signal: AbortSignal) {
  const saved = await requestMath<SavedTurn>({
    action: 'solve', question, image, threadId: thread?.id ?? null, threadRevision: thread?.revision ?? 0, requestId,
  }, signal);
  if (!saved.thread?.id || !saved.turn?.solution) throw new ApiError('Math chats are being set up. Try again shortly.');
  return saved;
}
