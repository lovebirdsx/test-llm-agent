import { OpenAI } from 'openai';
import { type ChatCompletionCreateParamsBase } from 'openai/resources/chat/completions.js';
import { ProxyAgent } from 'undici';

import { registerSingleton } from '../../common/instantiation/extension.js';
import { type AIProviderDefinition, IConfigService } from '../config/configService.interface.js';
import { type ILlm, ILlmProvider, type ILlmSession, type StreamDebugRenderer } from './llmProvider.interface.js';

interface ErrorLike {
    status?: number | string;
    code?: number | string;
    message?: string;
}

interface RetryMeta {
    error: unknown;
    attempt: number;
    maxRetries: number;
    delayMs: number;
    label: string;
}

interface RetryOptions {
    maxRetries?: number;
    baseDelayMs?: number;
    label?: string;
    onRetry?: (meta: RetryMeta) => void;
}

function toErrorLike(error: unknown): ErrorLike {
    if (typeof error === 'object' && error !== null) {
        return error as ErrorLike;
    }

    return { message: `${error ?? ''}` };
}

function getErrorStatus(error: unknown): number {
    const err = toErrorLike(error);
    const status = err.status ?? err.code;
    return typeof status === 'number' ? status : Number(status);
}

function isRateLimitError(error: unknown): boolean {
    const status = getErrorStatus(error);
    const message = `${toErrorLike(error).message || ''}`;
    return status === 429 || /429|rate.?limit|quota/i.test(message);
}

async function withRetry<T>(
    fn: () => Promise<T>,
    { maxRetries = 3, baseDelayMs = 2000, label = '请求', onRetry }: RetryOptions = {},
): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error: unknown) {
            lastError = error;
            const is429 = isRateLimitError(error);
            if (!is429 || attempt === maxRetries) {
                throw error;
            }
            const jitter = 0.8 + Math.random() * 0.4;
            const delayMs = Math.round(baseDelayMs * Math.pow(2, attempt) * jitter);
            if (typeof onRetry === 'function') {
                onRetry({
                    error,
                    attempt: attempt + 1,
                    maxRetries,
                    delayMs,
                    label,
                });
            }
            console.warn(`⚠️ ${label} 遇到限流(429)，${attempt + 1}/${maxRetries} 次重试，等待 ${delayMs / 1000}s...`);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }
    throw lastError;
}

function extractDeltaText(field: unknown): string {
    if (typeof field === 'string') {
        return field;
    }

    if (!Array.isArray(field)) {
        return '';
    }

    return field
        .map((part: unknown) => {
            if (typeof part === 'string') {
                return part;
            }

            if (typeof part === 'object' && part !== null && 'text' in part) {
                const text = (part as { text?: unknown }).text;
                return typeof text === 'string' ? text : '';
            }

            return '';
        })
        .join('');
}

class OpenAiLlmSession implements ILlmSession {
    private readonly _messages: { role: string; content: string }[] = [];

    constructor(private readonly _client: OpenAI, private readonly _definition: AIProviderDefinition, _systemPrompt?: string) {
        if (_systemPrompt) {
            this._messages.push({ role: 'system', content: _systemPrompt });
        }
    }

    async generateAnswer(prompt: string, render?: StreamDebugRenderer): Promise<string> {
        const stream = await withRetry(
            () =>
                this._client.chat.completions.create({
                    model: this._definition.model,
                    messages: [...this._messages, { role: 'user', content: prompt }],
                    stream: render ? true : false,
                    thinking: {
                        type: this._definition.enableReasoning ? 'enabled' : 'disabled',
                    },
                } as ChatCompletionCreateParamsBase),
            {
                label: `llm stream ${this._definition.model})`,
            },
        );

        let answer = '';
        for await (const chunk of stream as AsyncIterable<any>) {
            const delta = chunk?.choices?.[0]?.delta;
            if (!delta) {
                continue;
            }

            const reasoningText = extractDeltaText(delta.reasoning_content);
            if (reasoningText) {
                render?.onReasoningChunk(reasoningText);
            }

            const contentText = extractDeltaText(delta.content);
            if (contentText) {
                answer += contentText;
                render?.onContentChunk(contentText);
            }
        }

        if (!answer) {
            throw new Error('LLM 流式返回内容为空');
        }

        this._messages.push({ role: 'user', content: prompt });
        this._messages.push({ role: 'assistant', content: answer });

        render?.finish();
        return answer;
    }
}

class OpenAiLlm implements ILlm {
    _serviceBrand: undefined;
    private readonly _client: OpenAI;

    constructor(private readonly _definition: AIProviderDefinition) {
        const { baseURL, apiKeyEnv, proxy } = _definition;
        
        const apiKey = apiKeyEnv ? process.env[apiKeyEnv] ?? '' : '';
        const options: any = {
            apiKey,
            baseURL,
        };

        if (proxy) {
            const proxyAgent = new ProxyAgent(proxy);
            options.fetch = (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
                fetch(url, { ...(init ?? {}), dispatcher: proxyAgent as unknown as never } as Parameters<
                    typeof fetch
                >[1]);
        }

        this._client = new OpenAI(options);
    }

    createSession(systemPrompt?: string): ILlmSession {
        return new OpenAiLlmSession(this._client, this._definition, systemPrompt);
    }
}

class LlmProvider implements ILlmProvider {
    _serviceBrand: undefined;

    private readonly _llms: Map<string, ILlm> = new Map();

    constructor(@IConfigService private readonly _configService: IConfigService) {}

    getLlm(key: string): ILlm {
        if (!this._llms.has(key)) {
            const definition = this._configService.config.aiProviders[key];
            if (definition === undefined) {
                throw new Error(`LLM configuration for key "${key}" not found.`);
            }

            const llm = new OpenAiLlm(definition);
            this._llms.set(key, llm);
        }

        return this._llms.get(key)!;
    }
}

registerSingleton(ILlmProvider, LlmProvider, false);
