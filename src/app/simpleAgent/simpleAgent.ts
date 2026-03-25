import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';

import { ILlmProvider } from '../llm/llmProvider.interface.js';
import { parseAgentMessage } from './parseAgentMessage.js';
import { renderSystemPrompt } from './promptTemplate.js';
import { createStreamDebugRenderer } from './streamDebugRenderer.js';
import { ITools } from './tools.interfase.js';

interface SimpleAgentOptions {
    provider: string;
    workingDirectory: string;
    isDebug: boolean;
}

export class SimpleAgent {
    constructor(
        readonly options: SimpleAgentOptions,
        @ILlmProvider private readonly _llmProvider: ILlmProvider,
        @ITools private readonly _tools: ITools,
    ) {}

    async run() {
        console.log('欢迎使用简单智能体！请输入你的任务("!q" => 退出, "!n" => 新任务)。');
        const rl = readline.createInterface({ input, output });

        const llm = this._llmProvider.getLlm(this.options.provider);
        this._tools.setWorkingDirectory(this.options.workingDirectory);

        const tools = ['writeFile(fileName: string, content: string) => void'];
        const operatingSystem = process.platform === 'win32' ? 'Windows' : 'Linux';
        const files = await this._tools.listFiles('.');
        let session = llm.createSession(renderSystemPrompt(tools, operatingSystem, files));

        rl.on('line', async (line) => {
            if (line.trim() === '!q') {
                console.log('再见！');
                rl.close();
                return;
            } else if (line.trim() === '!n') {
                console.log('已重置任务。请输入新的任务描述。');
                session = llm.createSession(renderSystemPrompt(tools, operatingSystem, files));
                return;
            } else {
                try {
                    let input = `<question>${line.trim()}</question>`;
                    let isFinish = false;
                    while (!isFinish) {
                        const answer = await session.generateAnswer(input, createStreamDebugRenderer());
                        const msgs = parseAgentMessage(answer);
                        const actionsResult: string[] = [];
                        for (const msg of msgs) {
                            if (msg.type === 'action') {
                                const { action, args } = msg;
                                if (action === 'writeFile' && args.length === 2) {
                                    const [fileName, content] = args;
                                    try {
                                        await this._tools.writeFile(fileName, content);
                                        actionsResult.push(`<observation>成功写入文件 ${fileName}</observation>`);
                                    } catch (err) {
                                        actionsResult.push(`<observation>写入文件 ${fileName} 失败: ${(err as Error).message}</observation>`);
                                    }
                                } else {
                                    actionsResult.push(`<observation>未知的操作或参数: ${action}(${args.join(', ')})</observation>`);
                                }
                            } else if (msg.type === 'final_answer') {
                                console.log(`最终答案: ${msg.content}`);
                                isFinish = true;
                            } else if (msg.type === 'thought') {
                                console.log(`思考: ${msg.content}`);
                            }
                        }

                        if (!isFinish) {
                            input = actionsResult.join('\n');
                            console.log(`操作结果: ${input}`);
                        }
                    }
                } catch (error) {
                    console.error('发生错误:', error);
                }
            }
        });
    }
}
