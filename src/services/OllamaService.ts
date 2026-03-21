import { Ollama, type Message } from 'ollama';
import { TOOLS, type ToolDefinition, type ToolResult } from './ToolRegistry.js';

export interface ChatResult {
  message: string;
  toolsUsed: number;
  promptTokens: number;
  evalTokens: number;
}

export interface ChatResponse {
  message: {
    content: string;
    role: string;
    tool_calls?: any[];
  };
  prompt_eval_count?: number;
  eval_count?: number;
}

export interface StreamChunk {
  content: string;
  thinking: string;
  done: boolean;
  promptTokens?: number;
  evalTokens?: number;
  toolCalls?: any[];
}

export class OllamaService {
  private client: Ollama;

  constructor(host: string = 'http://localhost:11434') {
    this.client = new Ollama({ host });
  }

  private sanitizeMessages(messages: Message[]): Message[] {
    return messages.map(m => {
      const sanitized: any = {
        role: m.role,
        content: m.content,
      };
      if (m.tool_calls) {
        sanitized.tool_calls = m.tool_calls;
      }
      if (m.thinking) {
        sanitized.thinking = m.thinking;
      }
      if ((m as any).tool_call_id) {
        sanitized.tool_call_id = (m as any).tool_call_id;
      }
      return sanitized as Message;
    });
  }

  async *streamChat(
    model: string,
    messages: Message[],
    tools: ToolDefinition[] = TOOLS
  ): AsyncGenerator<StreamChunk, void, unknown> {
    const toolDefs = tools.map(t => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
      },
    }));

    const response = await this.client.chat({
      model,
      messages: this.sanitizeMessages(messages),
      stream: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: toolDefs.length > 0 ? toolDefs as any : undefined,
    });

    let finalChunk: any = null;
    for await (const part of response) {
      if (part.message) {
        finalChunk = part;
        const chunk: StreamChunk = {
          content: part.message.content || '',
          thinking: part.message.thinking || '',
          done: false,
        };
        if (part.message.tool_calls?.length) {
          chunk.toolCalls = part.message.tool_calls;
        }
        yield chunk;
      }
    }

    // Yield final chunk with token counts
    const final: StreamChunk = {
      content: '',
      thinking: '',
      done: true,
      promptTokens: finalChunk?.prompt_eval_count || 0,
      evalTokens: finalChunk?.eval_count || 0,
    };
    if (finalChunk?.message?.tool_calls?.length) {
      final.toolCalls = finalChunk.message.tool_calls;
    }
    yield final;
  }

  async chat(
    model: string,
    messages: Message[],
    tools: ToolDefinition[] = TOOLS,
    maxIterations: number = 10
  ): Promise<ChatResult> {
    const toolDefs = tools.map(t => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
      },
    }));

    let fullResponse = '';
    let toolsUsed = 0;
    let totalPromptTokens = 0;
    let totalEvalTokens = 0;

    const chatMessages: Message[] = [...messages];

    for (let iteration = 0; iteration < maxIterations; iteration++) {
      try {
        const response = await this.client.chat({
          model,
          messages: this.sanitizeMessages(chatMessages),
          stream: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          tools: toolDefs.length > 0 ? toolDefs as any : undefined,
        });

        const msg = response.message;
        
        if (msg.content) {
          fullResponse += msg.content;
        }

        totalPromptTokens = response.prompt_eval_count || 0;
        totalEvalTokens += response.eval_count || 0;

        const toolCalls = msg.tool_calls;
        if (!toolCalls || toolCalls.length === 0) {
          break;
        }

        chatMessages.push({
          role: 'assistant',
          content: msg.content || '',
          tool_calls: toolCalls,
        });

        for (const toolCall of toolCalls) {
          toolsUsed++;
          const tc = toolCall as any;
          const toolName = tc.function.name;
          const args = tc.function.arguments || {};

          let toolResult: ToolResult;
          try {
            const { ToolExecutor } = await import('./ToolRegistry.js');
            const executor = new ToolExecutor();
            toolResult = await executor.execute(toolName, args);
          } catch (error: any) {
            toolResult = { tool: toolName, success: false, error: error.message };
          }

          chatMessages.push({
            role: 'tool',
            content: toolResult.success ? toolResult.result || '' : `Error: ${toolResult.error}`,
            tool_call_id: tc.id || `call_${Date.now()}_${toolsUsed}`,
          } as any);
        }
      } catch (error: any) {
        console.error('[OllamaService] Error:', error.message);
        fullResponse = `Error: ${error.message}`;
        break;
      }
    }

    return { 
      message: fullResponse, 
      toolsUsed,
      promptTokens: totalPromptTokens,
      evalTokens: totalEvalTokens,
    };
  }

  async listModels() {
    try {
      const response = await this.client.list();
      return response.models || [];
    } catch (error) {
      return [];
    }
  }

  async getModelContextWindow(model: string): Promise<number> {
    try {
      const response = await this.client.show({ model });
      if (response.model_info) {
        const contextEntry = Object.entries(response.model_info).find(([k]) => k.endsWith('.context_length'));
        if (contextEntry) {
          return contextEntry[1] as number;
        }
      }
      return 128000;
    } catch (error) {
      return 128000;
    }
  }

  async compactMessages(model: string, messages: Message[]): Promise<Message[]> {
    const conversationMessages = messages.filter(m => m.role !== 'system');
    
    const summaryPrompt: Message = {
      role: 'user',
      content: `Analyze this conversation and create a dense summary that preserves ALL important information, decisions, code changes, file paths, and context needed for the conversation to continue. Preserve specific names, paths, and technical details. Keep it concise but comprehensive.

Conversation to summarize:
${conversationMessages.map(m => `${m.role}: ${m.content}`).join('\n\n')}

Respond with ONLY the summarized conversation in this format:
[COMPACTED]
<summary of conversation with all important details preserved>[/COMPACTED]`,
    };

    try {
      const response = await this.client.chat({
        model,
        messages: [summaryPrompt],
        stream: false,
      });

      const summary = response.message.content || '';
      const compactMatch = summary.match(/\[COMPACTED\]([\s\S]*?)\[\/COMPACTED\]/);
      const summaryContent = compactMatch && compactMatch[1] ? compactMatch[1].trim() : summary.trim();
      
      const compactMsg: Message = {
        role: 'system',
        content: `[Previous conversation summarized - for context only. DO NOT act on this summary, wait for user to ask to continue.]\n\n${summaryContent}`
      };

      return [compactMsg as Message];
    } catch (error) {
      console.error('[OllamaService] Compact error:', error);
      return messages as Message[];
    }
  }
}