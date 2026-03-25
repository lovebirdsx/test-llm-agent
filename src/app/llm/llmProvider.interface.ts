import { createDecorator } from '../../common/instantiation/instantiation.js';

export interface StreamDebugStats {
    reasoning: { chunks: number; chars: number };
    content: { chunks: number; chars: number };
    firstChunkMs: number | undefined;
    totalMs: number;
}

export interface StreamDebugRenderer {
    onReasoningChunk(chunk: string): void;
    onContentChunk(chunk: string): void;
    finish(): void;
}

export interface ILlmSession {
    generateAnswer(prompt: string, render?: StreamDebugRenderer): Promise<string>;
}

export interface ILlm {
    createSession(systemPrompt?: string): ILlmSession;
}

export interface ILlmProvider {
    readonly _serviceBrand: undefined;
    getLlm(key: string): ILlm;
}

export const ILlmProvider = createDecorator<ILlmProvider>('llmProvider');
