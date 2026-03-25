import { type StreamDebugRenderer } from "../llm/llmProvider.interface.js";

export interface StreamDebugStats {
    reasoning: { chunks: number; chars: number };
    content: { chunks: number; chars: number };
    firstChunkMs: number | undefined;
    totalMs: number;
}

export function createStreamDebugRenderer(): StreamDebugRenderer {
    const streamStartAt = Date.now();
    let firstChunkAt: number | undefined = undefined;
    let startedFinalAnswer = false;
    let isFirstThought = true;
    const reasoningStats = { chunks: 0, chars: 0 };
    const contentStats = { chunks: 0, chars: 0 };

    const heartbeat = setInterval(() => {
        const elapsedMs = Date.now() - streamStartAt;
        if (firstChunkAt === undefined) {
            process.stdout.write(`\r⏳ 等待首个分片... ${elapsedMs}ms`);
        }
    }, 500);

    function recordFirstChunk(): void {
        if (firstChunkAt === undefined) {
            firstChunkAt = Date.now();
            process.stdout.write('\r');
            process.stdout.write(`🕒 首个分片到达: ${firstChunkAt - streamStartAt}ms\n`);
        }
    }

    return {
        onReasoningChunk(chunk: string): void {
            recordFirstChunk();

            if (isFirstThought) {
                process.stdout.write('🧠 思考过程:\n\x1b[90m'); // 灰色
                isFirstThought = false;
            }

            reasoningStats.chunks += 1;
            reasoningStats.chars += chunk.length;
            process.stdout.write(chunk);
        },

        onContentChunk(chunk: string): void {
            recordFirstChunk();

            if (!startedFinalAnswer) {
                if (!isFirstThought) {
                    process.stdout.write('\x1b[0m\n\n'); // 重置颜色，换行
                }
                process.stdout.write('💡 最终回答:\n');
                startedFinalAnswer = true;
            }

            contentStats.chunks += 1;
            contentStats.chars += chunk.length;
            process.stdout.write(chunk);
        },

        finish() {
            clearInterval(heartbeat);

            if (reasoningStats.chunks > 0) {
                process.stdout.write('\x1b[0m\n'); // 重置颜色
            } else {
                process.stdout.write('\n');
            }

            const totalMs = Date.now() - streamStartAt;
            process.stdout.write(
                `📦 流式完成 - 思考: ${reasoningStats.chunks} 片 / ${reasoningStats.chars} 字符, 答案: ${contentStats.chunks} 片 / ${contentStats.chars} 字符, 总耗时 ${totalMs}ms\n`,
            );
        },
    };
}
