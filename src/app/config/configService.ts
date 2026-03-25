import fs from 'fs';
import { parse as parseJsonc } from 'jsonc-parser';

import { registerSingleton } from '../../common/instantiation/extension.js';
import { type IConfig, IConfigService } from './configService.interface.js';

export class ConfigService implements IConfigService {
    readonly _serviceBrand: undefined;
    readonly config: IConfig;

    constructor(filePath: string) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = parseJsonc(raw);
        this.config = parsed as IConfig;
    }
}

registerSingleton(IConfigService, ConfigService, false);
