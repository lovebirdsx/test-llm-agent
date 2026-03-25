type AgentMessageType = 'question' | 'thought' | 'action' | 'observation' | 'final_answer';
type QuestionMessage = { type: 'question'; content: string };
type ThoughtMessage = { type: 'thought'; content: string };
type ActionMessage = { type: 'action'; action: string; args: string[] };
type ObservationMessage = { type: 'observation'; content: string };
type FinalAnswerMessage = { type: 'final_answer'; content: string };
type AgentMessage = QuestionMessage | ThoughtMessage | ActionMessage | ObservationMessage | FinalAnswerMessage;

export function parseAgentMessage(message: string): AgentMessage[] {
    const regex = /<(question|thought|action|observation|final_answer)>([\s\S]*?)<\/\1>/g;
    const messages: AgentMessage[] = [];
    let match;

    while ((match = regex.exec(message)) !== null) {
        const [, rawType, rawContent] = match;
        const type = rawType as AgentMessageType;

        if (type === 'action') {
            try {
                const nameAndArgs = JSON.parse(rawContent);
                const [action, ...args] = nameAndArgs;
                messages.push({ type, action, args });
            } catch {
                throw new Error(`无法解析的action格式: ${rawContent}`);
            }
        } else {
            messages.push({ type, content: rawContent });
        }
    }

    if (messages.length === 0) {
        throw new Error('无法解析的消息格式');
    }

    return messages;
}
