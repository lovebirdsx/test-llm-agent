import './llmProvider.js';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getSingletonServiceDescriptors } from '../../common/instantiation/extension.js';
import { InstantiationService } from '../../common/instantiation/instantiationService.js';
import { ServiceCollection } from '../../common/instantiation/serviceCollection.js';
import { type AIProviderDefinition, IConfigService, type IConfigService as IConfigServiceShape } from '../config/configService.interface.js';
import { ILlmProvider, type ILlmProvider as ILlmProviderShape } from './llmProvider.interface.js';

const { openAiCreateMock, openAiInstances, proxyAgentMock } = vi.hoisted(() => ({
    openAiCreateMock: vi.fn(),
    openAiInstances: [] as Array<{ options: unknown; chat: { completions: { create: ReturnType<typeof vi.fn> } } }>,
    proxyAgentMock: vi.fn((proxyUrl: string) => ({ proxyUrl })),
}));

vi.mock('openai', () => {
    class MockOpenAI {
        readonly chat = {
            completions: {
                create: openAiCreateMock,
            },
        };

        constructor(readonly options: unknown) {
            openAiInstances.push(this);
        }
    }

    return { OpenAI: MockOpenAI };
});

vi.mock('undici', () => ({
    ProxyAgent: proxyAgentMock,
}));

function createAsyncIterable<T>(items: T[]): AsyncIterable<T> {
    return {
        async *[Symbol.asyncIterator]() {
            for (const item of items) {
                yield item;
            }
        },
    };
}

function getRegisteredCtor<T>(id: typeof ILlmProvider): new (...args: any[]) => T {
    const descriptors = getSingletonServiceDescriptors();
    let entry: [typeof ILlmProvider, { ctor: new (...args: any[]) => T }] | undefined;
    for (let index = descriptors.length - 1; index >= 0; index -= 1) {
        const candidate = descriptors[index];
        if (candidate && candidate[0] === id) {
            entry = candidate as [typeof ILlmProvider, { ctor: new (...args: any[]) => T }];
            break;
        }
    }

    if (!entry) {
        throw new Error(`未找到服务注册: ${id.toString()}`);
    }

    return entry[1].ctor as new (...args: any[]) => T;
}

function expectLlm(provider: ILlmProviderShape, key: string) {
    const llm = provider.getLlm(key);
    expect(llm).toBeDefined();
    return llm!;
}

function createProvider(definitions?: Record<string, AIProviderDefinition>): ILlmProviderShape {
    const services = new ServiceCollection();
    const configService: IConfigServiceShape = {
        _serviceBrand: undefined,
        config: {
            aiProviders: definitions ?? {
                primary: {
                    baseURL: 'https://example.com',
                    apiKeyEnv: 'TEST_API_KEY',
                    model: 'demo-model',
                },
            },
        },
    };

    services.set(IConfigService, configService);

    const instantiationService = new InstantiationService(services);
    const LlmProviderCtor = getRegisteredCtor<ILlmProviderShape>(ILlmProvider);
    return instantiationService.createInstance(LlmProviderCtor);
}

describe('LlmProvider', () => {
    beforeEach(() => {
        openAiCreateMock.mockReset();
        proxyAgentMock.mockClear();
        openAiInstances.length = 0;
        process.env['TEST_API_KEY'] = 'secret-key';
    });

    afterEach(() => {
        delete process.env['TEST_API_KEY'];
    });

    it('缓存同一个 key 创建出的 llm 实例', () => {
        const provider = createProvider();

        const first = expectLlm(provider, 'primary');
        const second = expectLlm(provider, 'primary');

        expect(first).toBe(second);
        expect(openAiInstances).toHaveLength(1);
        expect(openAiInstances[0]?.options).toMatchObject({
            apiKey: 'secret-key',
            baseURL: 'https://example.com',
        });
    });

    it('缺失配置时抛出明确错误', () => {
        const provider = createProvider({});

        expect(() => provider.getLlm('missing')).toThrow('LLM configuration for key "missing" not found.');
    });
});

describe('OpenAiLlmSession', () => {
    beforeEach(() => {
        openAiCreateMock.mockReset();
        proxyAgentMock.mockClear();
        openAiInstances.length = 0;
        process.env['TEST_API_KEY'] = 'secret-key';
    });

    afterEach(() => {
        delete process.env['TEST_API_KEY'];
    });

    it('拼接流式内容并触发回调', async () => {
        openAiCreateMock.mockResolvedValueOnce(
            createAsyncIterable([
                { choices: [{ delta: { reasoning_content: '先分析', content: '你好' } }] },
                { choices: [{ delta: { content: [{ text: '，世界' }] } }] },
            ]),
        );

        const provider = createProvider({
            primary: {
                baseURL: 'https://example.com',
                apiKeyEnv: 'TEST_API_KEY',
                model: 'demo-model',
                enableReasoning: true,
            },
        });

        const reasoningChunks: string[] = [];
        const contentChunks: string[] = [];

        const answer = await expectLlm(provider, 'primary').createSession().generateAnswer('介绍一下你自己', {
            onReasoningChunk: (chunk) => reasoningChunks.push(chunk),
            onContentChunk: (chunk) => contentChunks.push(chunk),
            finish: () => {},
        });

        expect(answer).toBe('你好，世界');
        expect(reasoningChunks).toEqual(['先分析']);
        expect(contentChunks).toEqual(['你好', '，世界']);
        expect(openAiCreateMock).toHaveBeenCalledTimes(1);
        expect(openAiCreateMock).toHaveBeenCalledWith(
            expect.objectContaining({
                model: 'demo-model',
                stream: true,
                thinking: {
                    type: 'enabled',
                },
                messages: [{ role: 'user', content: '介绍一下你自己' }],
            }),
        );
    });

    it('多轮调用时会保留历史消息', async () => {
        openAiCreateMock
            .mockResolvedValueOnce(createAsyncIterable([{ choices: [{ delta: { content: '第一次回答' } }] }]))
            .mockResolvedValueOnce(createAsyncIterable([{ choices: [{ delta: { content: '第二次回答' } }] }]));

        const provider = createProvider();
        const session = expectLlm(provider, 'primary').createSession();

        await session.generateAnswer('第一问');
        await session.generateAnswer('第二问');

        expect(openAiCreateMock).toHaveBeenCalledTimes(2);
        expect(openAiCreateMock.mock.calls[1]?.[0]).toMatchObject({
            messages: [
                { role: 'user', content: '第一问' },
                { role: 'assistant', content: '第一次回答' },
                { role: 'user', content: '第二问' },
            ],
        });
    });

    it('流式内容为空时抛出错误', async () => {
        openAiCreateMock.mockResolvedValueOnce(createAsyncIterable([{ choices: [{ delta: {} }] }]));

        const provider = createProvider();
        const session = expectLlm(provider, 'primary').createSession();

        await expect(session.generateAnswer('空响应测试')).rejects.toThrow('LLM 流式返回内容为空');
    });
});