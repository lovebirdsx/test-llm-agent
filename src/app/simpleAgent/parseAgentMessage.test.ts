import { describe, expect, it } from 'vitest';

import { parseAgentMessage } from './parseAgentMessage.js';

describe('parseAgentMessage', () => {
    it('解析普通消息类型并保留内容', () => {
        const input = [
            '<question>你是谁？</question>',
            '<thought>我需要先读取上下文</thought>',
            '<observation>读取成功</observation>',
            '<final_answer>你好，我是助手。</final_answer>',
        ].join('');

        expect(parseAgentMessage(input)).toEqual([
            { type: 'question', content: '你是谁？' },
            { type: 'thought', content: '我需要先读取上下文' },
            { type: 'observation', content: '读取成功' },
            { type: 'final_answer', content: '你好，我是助手。' },
        ]);
    });

    it('解析 action 消息并提取 action 与参数', () => {
        const input = '<action>["search", "llm provider", "config"]</action>';

        expect(parseAgentMessage(input)).toEqual([
            {
                type: 'action',
                action: 'search',
                args: ['llm provider', 'config'],
            },
        ]);
    });

    it('action中包含换行参数时正确解析', () => {
        const input = `<action>["writeFile", "hello_world.c", "#include <stdio.h>\\n\\nint main() {\\n    printf(\\"Hello, World!\\\\n\\");\\n    return 0;\\n}"]</action>`;
        expect(parseAgentMessage(input)).toEqual([
            {
                type: 'action',
                action: 'writeFile',
                args: [
                    'hello_world.c',
                    '#include <stdio.h>\n\nint main() {\n    printf("Hello, World!\\n");\n    return 0;\n}',
                ],
            },
        ]);
    });

    it('按出现顺序解析多段混合消息', () => {
        const input = [
            '<thought>先思考</thought>',
            '<action>["read", "src/main/test.ts"]</action>',
            '<observation>已读取</observation>',
            '<final_answer>完成</final_answer>',
        ].join('\n');

        expect(parseAgentMessage(input)).toEqual([
            { type: 'thought', content: '先思考' },
            { type: 'action', action: 'read', args: ['src/main/test.ts'] },
            { type: 'observation', content: '已读取' },
            { type: 'final_answer', content: '完成' },
        ]);
    });

    it('action 格式不合法时抛出异常', () => {
        const input = '<action>just_text_without_call</action>';

        expect(() => parseAgentMessage(input)).toThrow('无法解析的action格式');
    });

    it('没有可识别标签时抛出异常', () => {
        expect(() => parseAgentMessage('plain text only')).toThrow('无法解析的消息格式');
    });
});
