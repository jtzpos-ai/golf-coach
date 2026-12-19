import type Anthropic from '@anthropic-ai/sdk';
import { useEffect, useRef, useState } from 'preact/hooks';
import { describeCoachError, streamCoach, type CoachMessage, type CoachResult } from '../../coach/client';
import { blobToBase64 } from '../../coach/keyframes';
import { estimateCostUsd } from '../../coach/prompt';
import { listCoachReplies, newId, saveCoachReply } from '../../storage/db';
import type { CoachReply } from '../../storage/types';
import { useStore } from '../store';

export interface CoachRequest { text: string; images: Blob[] }

interface Props {
  target: CoachReply['target'];
  title: string;
  buttonLabel: string;
  /** Builds the first question (prompt text plus optional keyframes). */
  build: () => Promise<CoachRequest>;
  onSaved?: (reply: CoachReply) => void;
}

/** Ask the AI coach about a swing, session or issue, then ask follow-ups. */
export function CoachPanel({ target, title, buttonLabel, build, onSaved }: Props) {
  const { db, currentUser, settings } = useStore();
  const [reply, setReply] = useState<CoachReply | null>(null);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const abort = useRef<AbortController | null>(null);
  // Full API history for this open panel (images + thinking blocks), so follow-ups keep context.
  const history = useRef<CoachMessage[] | null>(null);

  useEffect(() => {
    history.current = null;
    void listCoachReplies(db, currentUser.id).then((all) =>
      setReply(all.find((r) => r.target.kind === target.kind && r.target.id === target.id) ?? null));
    return () => abort.current?.abort();
  }, [target.kind, target.id]);

  const busy = streaming !== null || status !== null;

  async function run(messages: CoachMessage[]): Promise<CoachResult | null> {
    abort.current = new AbortController();
    setError(null);
    setStreaming('');
    try {
      return await streamCoach({ apiKey: settings.apiKey, messages, onText: setStreaming, signal: abort.current.signal });
    } catch (e) {
      const msg = describeCoachError(e);
      if (msg) setError(msg);
      return null;
    } finally {
      setStreaming(null);
    }
  }

  async function ask() {
    setStatus('準備資料…');
    let req: CoachRequest;
    try {
      req = await build();
    } catch (e) {
      setStatus(null);
      setError(`準備資料失敗：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setStatus(null);
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const img of req.images) {
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await blobToBase64(img) } });
    }
    content.push({ type: 'text', text: req.text });
    const messages: CoachMessage[] = [{ role: 'user', content }];
    const r = await run(messages);
    if (!r) return;
    history.current = [...messages, { role: 'assistant', content: r.content }];
    const saved: CoachReply = {
      id: newId(), target, userId: currentUser.id, content: shown(r),
      messages: [{ role: 'user', content: req.text }, { role: 'assistant', content: shown(r) }],
      inputTokens: r.usage.input, outputTokens: r.usage.output,
      cacheWriteTokens: r.usage.cacheWrite, cacheReadTokens: r.usage.cacheRead, createdAt: Date.now(),
    };
    await saveCoachReply(db, saved);
    setReply(saved);
    onSaved?.(saved);
  }

  async function followUp() {
    if (!reply || !question.trim()) return;
    const q = question.trim();
    // After reopening, only the text transcript is left (no images, no thinking blocks).
    const base: CoachMessage[] = history.current ?? reply.messages.map((m) => ({ role: m.role, content: m.content }));
    const messages: CoachMessage[] = [...base, { role: 'user', content: q }];
    setQuestion('');
    const r = await run(messages);
    if (!r) { setQuestion(q); return; }
    history.current = [...messages, { role: 'assistant', content: r.content }];
    const updated: CoachReply = {
      ...reply,
      messages: [...reply.messages, { role: 'user', content: q }, { role: 'assistant', content: shown(r) }],
      inputTokens: reply.inputTokens + r.usage.input,
      outputTokens: reply.outputTokens + r.usage.output,
      cacheWriteTokens: (reply.cacheWriteTokens ?? 0) + r.usage.cacheWrite,
      cacheReadTokens: (reply.cacheReadTokens ?? 0) + r.usage.cacheRead,
    };
    await saveCoachReply(db, updated);
    setReply(updated);
  }

  if (!settings.apiKey) {
    return (
      <section class="card coach">
        <h2>🤖 {title}</h2>
        <p class="muted">要使用 AI 教練，請先到「設定」貼上 Claude API 金鑰。</p>
      </section>
    );
  }

  const cost = reply ? estimateCostUsd({
    input: reply.inputTokens, output: reply.outputTokens, cacheWrite: reply.cacheWriteTokens, cacheRead: reply.cacheReadTokens,
  }) : 0;

  return (
    <section class="card coach">
      <h2>🤖 {title}</h2>
      {reply && reply.messages.map((m, i) => (
        m.role === 'assistant'
          ? <CoachText key={i} text={m.content} />
          : i > 0 && <p key={i} class="coach-question">你問：{m.content}</p>
      ))}
      {streaming !== null && (streaming ? <CoachText text={streaming} /> : <p class="muted">AI 教練思考中…</p>)}
      {status && <p class="muted">{status}</p>}
      {error && <p class="error">{error}</p>}

      {!reply && !busy && <button class="primary" onClick={ask}>{buttonLabel}</button>}
      {reply && !busy && (
        <div class="coach-ask">
          <input
            type="text"
            placeholder="追問，例如：這個練習要做幾球？"
            value={question}
            onInput={(e) => setQuestion(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void followUp(); }}
          />
          <button class="chip on" onClick={followUp} disabled={!question.trim()}>送出</button>
        </div>
      )}
      {busy && streaming !== null && <button class="secondary" onClick={() => abort.current?.abort()}>停止</button>}
      {reply && !busy && (
        <p class="muted small">
          約 US${cost < 0.01 ? '0.01 以下' : cost.toFixed(2)} ·{' '}
          <button class="link small" onClick={() => { setReply(null); history.current = null; }}>重新點評</button>
        </p>
      )}
    </section>
  );
}


function shown(r: CoachResult): string {
  if (r.refused && !r.text) return '（AI 教練這次沒有回答，請換個方式再問一次。）';
  return r.truncated ? `${r.text}\n\n（回答太長被截斷了）` : r.text;
}

/** Minimal markdown: headings, bullets, bold. */
export function CoachText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div class="coach-text">
      {lines.map((line, i) => {
        const h = line.match(/^#{1,6}\s+(.*)/);
        if (h) return <h3 key={i}>{inline(h[1])}</h3>;
        const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
        if (li) return <p key={i} class="coach-li">• {inline(li[1])}</p>;
        return line.trim() ? <p key={i}>{inline(line)}</p> : null;
      })}
    </div>
  );
}

function inline(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part);
}
