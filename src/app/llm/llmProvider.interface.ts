import { createDecorator } from '../../common/instantiation/instantiation.js';

export interface StreamingAnswerCallbacks {
    onReasoningChunk?: (chunk: string) => void;
    onContentChunk?: (chunk: string) => void;
}

export interface ILlmSession {
    generateAnswer(prompt: string, callbacks?: StreamingAnswerCallbacks): Promise<string>;
}

export interface ILlm {
    createSession(systemPrompt?: string): ILlmSession;
}

export interface ILlmProvider {
    readonly _serviceBrand: undefined;
    getLlm(key: string): ILlm | undefined;
}

export const ILlmProvider = createDecorator<ILlmProvider>('llmProvider');
