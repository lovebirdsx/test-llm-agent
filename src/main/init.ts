import 'dotenv/config';
import '../app/config/configService.js';
import '../app/llm/llmProvider.js';
import '../app/simpleAgent/tools.js';

import { IConfigService } from '../app/config/configService.interface.js';
import { ConfigService } from '../app/config/configService.js';
import { getSingletonServiceDescriptors } from '../common/instantiation/extension.js';
import { type IInstantiationService } from '../common/instantiation/instantiation.js';
import { InstantiationService } from '../common/instantiation/instantiationService.js';
import { ServiceCollection } from '../common/instantiation/serviceCollection.js';

export interface AppRuntimeOptions {
    configFile: string;
    isDebug: boolean;
}

export function createAppServices(runtimeOptions: AppRuntimeOptions): IInstantiationService {
    const services = new ServiceCollection();

    for (const [id, descriptor] of getSingletonServiceDescriptors()) {
        services.set(id, descriptor);
    }
    
    services.set(IConfigService, new ConfigService(runtimeOptions.configFile));

    const instantiationService = new InstantiationService(services);
    return instantiationService;
}
