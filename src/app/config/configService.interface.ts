import { createDecorator } from '../../common/instantiation/instantiation.js';

export interface AIProviderDefinition {
    baseURL: string;
    apiKeyEnv?: string;
    proxy?: string;
    llmModels: string[];
    enableReasoning?: boolean;
}

interface IConfig {
    aiProviders: Record<string, AIProviderDefinition>;
}

export interface IConfigService {
    readonly _serviceBrand: undefined;
}

export const IConfigService = createDecorator<IConfigService>('configService');
