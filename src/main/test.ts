import './init.js';

import { cac } from 'cac';

import { SimpleAgent } from '../app/simpleAgent/simpleAgent.js';
import { type AppRuntimeOptions, createAppServices } from './init.js';
const packageJson = await import('../../package.json', { assert: { type: 'json' } });

interface TestOptions {
    config: string;
    debug: boolean;
    provider: string;
    dir: string;
    help?: boolean;
    version?: boolean;
}

async function main() {
    const cli = cac('simple-agent');
    cli.version(packageJson.default.version);
    cli.option('-c, --config <config>', '指定配置文件路径', { default: 'config/appConfig.jsonc' });
    cli.option('-d, --debug', '启用调试模式', { default: false });
    cli.option('-p, --provider <provider>', '指定使用的语言模型provider', { default: 'glm' });
    cli.option('-D, --dir <dir>', '指定智能体的工作目录', { default: 'agentRoot' });
    cli.help();

    let testOptions: TestOptions = undefined!;

    try {
        const args = cli.parse();
        testOptions = args.options as TestOptions;
    } catch (err) {
        if (err instanceof Error) {
            console.error(`解析错误: ${err.message}`);
            process.exit(1);
        }
    }

    const runtimeOptions: AppRuntimeOptions = {
        configFile: testOptions.config,
        isDebug: testOptions.debug,
    };

    if (testOptions.debug) {
        console.debug('options:', testOptions);
    }

    if (testOptions.help || testOptions.version) {
        process.exit(0);
    }

    const instantiationService = createAppServices(runtimeOptions);
    const simpleAgent = instantiationService.createInstance(SimpleAgent, {
        provider: testOptions.provider,
        workingDirectory: testOptions.dir,
        isDebug: testOptions.debug,
    });
    await simpleAgent.run();
}

main();
