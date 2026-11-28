import fs from 'node:fs';
import path from 'node:path';

/**
 * Client for 0G Compute's Router, which speaks the OpenAI chat-completions protocol. This is the
 * only file in `src/` that calls a model. The key is read from the environment and is never
 * logged, returned to the browser or written anywhere.
 */

/** Loads `KEY=value` lines from `.env` into the environment, without overriding what is set. */
export function loadDotEnv(file = path.resolve(process.cwd(), '.env')): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match || line.trimStart().startsWith('#')) continue;
    const value = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[match[1]] === undefined && value !== '') process.env[match[1]] = value;
  }
}

export interface ModelCall {
  system: string;
  user: string;
  maxTokens: number;
  /** Give up after this long. The caller decides what a timeout means. */
  timeoutMs: number;
  /** Ask for a JSON object instead of prose. */
  json?: boolean;
}

export interface ModelReply {
  text: string;
  model: string;
  /** Wall-clock time of the HTTP call, measured here. */
  latency_ms: number;
  input_tokens: number | null;
  output_tokens: number | null;
}

export class ModelCallError extends Error {
  constructor(
    message: string,
    public readonly kind: 'timeout' | 'http' | 'empty',
    public readonly latency_ms: number
  ) {
    super(message);
    this.name = 'ModelCallError';
  }
}

/** What Flagr needs from a model. Tests substitute their own. */
export interface ModelClient {
  readonly model: string;
  readonly provider: string;
  complete(call: ModelCall): Promise<ModelReply>;
}

export class OgComputeClient implements ModelClient {
  public readonly provider = '0G Compute';

  private constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    public readonly model: string
  ) {}

  /** Returns null when no key is configured: Flagr then says so instead of inventing answers. */
  public static fromEnv(env: NodeJS.ProcessEnv = process.env, model?: string): OgComputeClient | null {
    const key = env.OG_COMPUTE_API_KEY;
    if (!key) return null;
    return new OgComputeClient(
      (env.OG_COMPUTE_BASE_URL || 'https://router-api.0g.ai/v1').replace(/\/+$/, ''),
      key,
      model || env.OG_COMPUTE_MODEL || 'claude-sonnet-5.5'
    );
  }

  public async complete(call: ModelCall): Promise<ModelReply> {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          max_tokens: call.maxTokens,
          messages: [
            { role: 'system', content: call.system },
            { role: 'user', content: call.user },
          ],
          ...(call.json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(call.timeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new ModelCallError(
        timedOut ? `No answer within ${call.timeoutMs} ms.` : `Could not reach the model: ${(err as Error).message}`,
        timedOut ? 'timeout' : 'http',
        elapsed()
      );
    }
    const body = await res.text();
    if (!res.ok) {
      throw new ModelCallError(`The model API answered ${res.status}: ${body.slice(0, 200)}`, 'http', elapsed());
    }
    const parsed = JSON.parse(body) as {
      model?: string;
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = parsed.choices?.[0]?.message?.content?.trim() || '';
    if (!text) throw new ModelCallError('The model returned an empty answer.', 'empty', elapsed());
    return {
      text,
      model: parsed.model || this.model,
      latency_ms: elapsed(),
      input_tokens: parsed.usage?.prompt_tokens ?? null,
      output_tokens: parsed.usage?.completion_tokens ?? null,
    };
  }
}
