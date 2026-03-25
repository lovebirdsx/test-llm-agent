import { createDecorator } from '../../common/instantiation/instantiation.js';

interface StreamingAnswerCallbacks {
    onReasoningChunk?: (chunk: string) => void;
    onContentChunk?: (chunk: string) => void;
}

export interface ILlm {
    readonly _serviceBrand: undefined;
    generateAnswer(prompt: string, callbacks?: StreamingAnswerCallbacks): Promise<string>;
}

export interface ILlmProvider {
    readonly _serviceBrand: undefined;
    getLlm(key: string): Promise<ILlm | undefined>;
}

export const ILlmProvider = createDecorator<ILlmProvider>('llmProvider');
