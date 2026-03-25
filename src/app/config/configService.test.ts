import './configService.js';

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { getSingletonServiceDescriptors } from '../../common/instantiation/extension.js';
import { type IConfig,IConfigService } from './configService.interface.js';

function getRegisteredCtor<T>(id: typeof IConfigService): new (...args: any[]) => T {
    const descriptors = getSingletonServiceDescriptors();
    let entry: [typeof IConfigService, { ctor: new (...args: any[]) => T }] | undefined;
    for (let index = descriptors.length - 1; index >= 0; index -= 1) {
        const candidate = descriptors[index];
        if (candidate && candidate[0] === id) {
            entry = candidate as [typeof IConfigService, { ctor: new (...args: any[]) => T }];
            break;
        }
    }

    if (!entry) {
        throw new Error(`未找到服务注册: ${id.toString()}`);
    }

    return entry[1].ctor as new (...args: any[]) => T;
}

describe('ConfigService', () => {
    const tempDirs: string[] = [];

    afterEach(() => {
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            if (dir) {
                rmSync(dir, { recursive: true, force: true });
            }
        }
    });

    it('读取有效 JSONC 配置文件', () => {
        const tempDir = mkdtempSync(path.join(os.tmpdir(), 'config-service-'));
        tempDirs.push(tempDir);
        const filePath = path.join(tempDir, 'appConfig.jsonc');
        writeFileSync(
            filePath,
            `{
                // 注释需要被 JSONC 解析器忽略
                "aiProviders": {
                    "test": {
                        "baseURL": "https://example.com",
                        "apiKeyEnv": "TEST_API_KEY",
                        "model": "demo-model"
                    }
                }
            }`,
            'utf8',
        );

        const ConfigServiceCtor = getRegisteredCtor<{ config: IConfig }>(IConfigService);
        const service = new ConfigServiceCtor(filePath);

        expect(service.config).toEqual({
            aiProviders: {
                test: {
                    baseURL: 'https://example.com',
                    apiKeyEnv: 'TEST_API_KEY',
                    model: 'demo-model',
                },
            },
        });
    });

    it('文件不存在时抛出异常', () => {
        const ConfigServiceCtor = getRegisteredCtor<{ config: IConfig }>(IConfigService);

        expect(() => new ConfigServiceCtor(path.join(os.tmpdir(), `missing-${Date.now()}.jsonc`))).toThrow();
    });
});
