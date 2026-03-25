import { createDecorator } from '../../common/instantiation/instantiation.js';

export interface AIProviderDefinition {
    baseURL: string;
    apiKeyEnv?: string;
    proxy?: string;
    model: string;
    enableReasoning?: boolean;
}

export interface IConfig {
    aiProviders: Record<string, AIProviderDefinition>;
}

export interface IConfigService {
    readonly _serviceBrand: undefined;
    config: IConfig;
}

export const IConfigService = createDecorator<IConfigService>('configService');
