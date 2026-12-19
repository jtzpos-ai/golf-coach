import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT } from './prompt';

export const COACH_MODEL = 'claude-opus-5-5';

export type CoachMessage = Anthropic.Beta.BetaMessageParam;

export interface CoachUsage { input: number; output: number; cacheWrite: number; cacheRead: number }

export interface CoachResult {
  text: string;
  /** Full assistant content (incl. thinking blocks) to send back unchanged on follow-ups. */
  content: Anthropic.Beta.BetaContentBlock[];
  usage: CoachUsage;
  /** Claude declined (after the server-side fallback also declined). */
  refused: boolean;
  /** Hit max_tokens: the reply is cut off. */
  truncated: boolean;
}

/**
 * Streams one coach reply. Called straight from the browser with the user's
 * own key (personal app, key stored only on the phone), hence
 * dangerouslyAllowBrowser.
 */
export async function streamCoach(opts: {
  apiKey: string;
  messages: CoachMessage[];
  onText: (soFar: string) => void;
  signal?: AbortSignal;
}): Promise<CoachResult> {
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true });
  const stream = client.beta.messages.stream(
    {
      model: COACH_MODEL,
      max_tokens: 8000,
      // Opus 5.5 defaults to medium; set explicitly. Reply length is set in the prompt.
      output_config: { effort: 'medium' },
      // If a safety classifier declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Caches the conversation so follow-up questions re-read it cheaply.
      cache_control: { type: 'ephemeral' },
      system: SYSTEM_PROMPT,
      messages: opts.messages,
    },
    { signal: opts.signal },
  );
  let text = '';
  stream.on('text', (delta) => { text += delta; opts.onText(text); });
  const msg = await stream.finalMessage();

  const finalText = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  return {
    text: finalText || text,
    content: msg.content,
    usage: {
      input: msg.usage.input_tokens,
      output: msg.usage.output_tokens,
      cacheWrite: msg.usage.cache_creation_input_tokens ?? 0,
      cacheRead: msg.usage.cache_read_input_tokens ?? 0,
    },
    refused: msg.stop_reason === 'refusal',
    truncated: msg.stop_reason === 'max_tokens',
  };
}

/** A message for the user, or null when they cancelled. Most specific first. */
export function describeCoachError(e: unknown): string | null {
  if (e instanceof Anthropic.APIUserAbortError) return null;
  if (e instanceof Anthropic.AuthenticationError) return 'API 金鑰無效或已過期，請到「設定」重新貼上。';
  if (e instanceof Anthropic.PaymentRequiredError) return '帳戶額度不足或付款有問題，請到 Claude Console 的 Billing 儲值。';
  if (e instanceof Anthropic.PermissionDeniedError) return '這把金鑰沒有權限。有些組織或工作區設定（例如零資料保留）會擋掉瀏覽器直接呼叫。';
  if (e instanceof Anthropic.RateLimitError) return '請求太頻繁，請稍等一分鐘再試。';
  if (e instanceof Anthropic.OverloadedError || e instanceof Anthropic.InternalServerError) return 'AI 服務暫時忙碌，請稍後再試。';
  if (e instanceof Anthropic.APIConnectionError) return '連不上網路。AI 教練需要網路，其他功能可以離線使用。';
  // Bad requests include "credit balance is too low"; show the API's own wording.
  if (e instanceof Anthropic.BadRequestError) return `請求被拒絕：${e.message}`;
  if (e instanceof Anthropic.APIError) return `AI 服務錯誤（${e.status ?? '?'}）：${e.message}`;
  return `發生錯誤：${e instanceof Error ? e.message : String(e)}`;
}
