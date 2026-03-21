import { Ollama, type Message } from 'ollama';
import { TOOLS, type ToolDefinition, type ToolResult } from './ToolRegistry.js';

export interface ChatResult {
  message: string;
  toolsUsed: number;
  promptTokens: number;
  evalTokens: number;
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
      messages,
      stream: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: toolDefs as any,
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
          messages: chatMessages,
          stream: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          tools: toolDefs as any,
        });

        const msg = response.message;
        
        if (msg.content) {
          fullResponse += msg.content;
        }

        totalPromptTokens += response.prompt_eval_count || 0;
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
          const toolName = toolCall.function.name;
          const args = toolCall.function.arguments || {};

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
          });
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
}