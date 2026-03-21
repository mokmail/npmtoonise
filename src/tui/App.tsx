import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import TextInput from 'ink-text-input';
import Spinner from 'ink-spinner';
import { OllamaService } from '../services/OllamaService.js';
import { AGENTS } from '../services/AgentService.js';
import { ToolExecutor, TOOLS, type ToolResult } from '../services/ToolRegistry.js';
import { ConfigService } from '../services/ConfigService.js';
import { exec } from 'child_process';
import { promisify } from 'util';

const execPromise = promisify(exec);

interface Message {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
}

interface ModifiedFile {
  path: string;
  size: number;
  timestamp: Date;
}

interface Step {
  id: number;
  description: string;
  status: 'pending' | 'running' | 'done' | 'error';
  result?: string;
}

interface Insight {
  type: 'info' | 'warning' | 'success' | 'error';
  message: string;
  timestamp: Date;
}

interface TaskStats {
  currentJob: string | null;
  isThinking: boolean;
  toolsUsed: number;
  promptTokens: number;      // Peak prompt tokens (context size at deepest point)
  evalTokens: number;         // Total eval tokens generated
  maxPromptTokens: number;    // Maximum peak prompt across all turns
  modifiedFiles: ModifiedFile[];
  steps: Step[];
  insights: Insight[];
}

const CONTEXT_WINDOW = 128000;

export const App = () => {
  const { exit } = useApp();
  const config = useMemo(() => new ConfigService(), []);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [agentKey, setAgentKey] = useState('build');
  const [model, setModel] = useState(config.model);
  const [contextWindow, setContextWindow] = useState(CONTEXT_WINDOW);
  const [stats, setStats] = useState<TaskStats>({
    currentJob: null,
    isThinking: false,
    toolsUsed: 0,
    promptTokens: 0,
    evalTokens: 0,
    maxPromptTokens: 0,
    modifiedFiles: [],
    steps: [],
    insights: [],
  });
  const [queuedMessages, setQueuedMessages] = useState<string[]>([]);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [modelSelectorIndex, setModelSelectorIndex] = useState(0);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [currentThinking, setCurrentThinking] = useState('');
  const [currentContent, setCurrentContent] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [showCommandList, setShowCommandList] = useState(false);
  const toolExecutor = useMemo(() => new ToolExecutor(), []);

  const ollama = useMemo(() => new OllamaService(config.host), [config.host]);
  const agent = useMemo(() => AGENTS[agentKey] || AGENTS['build'] || { name: 'Unknown', color: 'white', systemPrompt: '' }, [agentKey]);

  const addInsight = useCallback((type: Insight['type'], message: string) => {
    setStats(prev => ({
      ...prev,
      insights: [...prev.insights.slice(-4), { type, message, timestamp: new Date() }],
    }));
  }, []);

  const addStep = useCallback((description: string): number => {
    const id = Date.now();
    setStats(prev => ({
      ...prev,
      steps: [...prev.steps.slice(-9), { id, description, status: 'running' }],
    }));
    return id;
  }, []);

  const updateStep = useCallback((id: number, status: Step['status'], result?: string) => {
    setStats(prev => ({
      ...prev,
      steps: prev.steps.map(s => s.id === id ? { ...s, status, result: result || '' } : s),
    }));
  }, []);

  useEffect(() => {
    config.clearHistory();
    setMessages([]);
    setStats({
      currentJob: null,
      isThinking: false,
      toolsUsed: 0,
      promptTokens: 0,
      evalTokens: 0,
      maxPromptTokens: 0,
      modifiedFiles: [],
      steps: [],
      insights: [],
    });

    ollama.listModels().then(models => {
      if (models && models.length > 0) {
        if (model === 'llama3') {
          setModel(models[0]?.name || 'llama3');
        }
      }
    });
  }, [ollama, config, model]);

  useEffect(() => {
    config.history = messages;
  }, [messages, config]);

  // Fetch context window when model changes
  useEffect(() => {
    ollama.getModelContextWindow(model).then(context => {
      setContextWindow(context);
      addInsight('info', `Context: ${(context / 1000).toFixed(0)}K`);
    });
  }, [model, ollama]);

  // Handle model selector navigation
  useInput((input, key) => {
    if (!showModelSelector) return;

    if (key.upArrow) {
      setModelSelectorIndex(prev => (prev > 0 ? prev - 1 : availableModels.length - 1));
    } else if (key.downArrow) {
      setModelSelectorIndex(prev => (prev < availableModels.length - 1 ? prev + 1 : 0));
    } else if (key.return) {
      if (availableModels[modelSelectorIndex]) {
        const selected = availableModels[modelSelectorIndex];
        setModel(selected);
        setMessages(prev => [...prev, { role: 'system', content: `Switched to model: ${selected}` }]);
        addInsight('info', `Model: ${selected}`);
      }
      setShowModelSelector(false);
    } else if (key.escape) {
      setShowModelSelector(false);
    }
  });

  // Handle command history navigation with up/down arrows
  useInput((input, key) => {
    if (showModelSelector) return;

    if (key.upArrow) {
      if (commandHistory.length === 0) return;
      const newIndex = historyIndex < commandHistory.length - 1 ? historyIndex + 1 : historyIndex;
      setHistoryIndex(newIndex);
      setInput(commandHistory[commandHistory.length - 1 - newIndex] || '');
    } else if (key.downArrow) {
      if (historyIndex <= 0) {
        setHistoryIndex(-1);
        setInput('');
        return;
      }
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setInput(commandHistory[commandHistory.length - 1 - newIndex] || '');
    } else if (key.escape) {
      setShowCommandList(false);
    }
  });

  useEffect(() => {
    config.model = model;
  }, [model, config]);

  const getDirContext = async (): Promise<string> => {
    try {
      const { stdout: ls } = await execPromise('ls -laF');
      const { stdout: tree } = await execPromise('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | head -100');
      return `CURRENT DIRECTORY:\n${ls}\n\nPROJECT FILES:\n${tree}`;
    } catch {
      return 'Unable to read directory context';
    }
  };

  const trackModifiedFile = useCallback((filePath: string, size: number) => {
    setStats(prev => {
      const existing = prev.modifiedFiles.findIndex(f => f.path === filePath);
      if (existing >= 0) {
        const updated = [...prev.modifiedFiles];
        updated[existing] = { path: filePath, size, timestamp: new Date() };
        return { ...prev, modifiedFiles: updated };
      }
      return {
        ...prev,
        modifiedFiles: [...prev.modifiedFiles, { path: filePath, size, timestamp: new Date() }],
      };
    });
  }, []);

  const executeToolCall = useCallback(async (toolName: string, args: Record<string, any>): Promise<string> => {
    setStats(prev => ({ ...prev, currentJob: `${toolName}(${Object.keys(args).join(', ')})` }));
    try {
      const result = await toolExecutor.execute(toolName, args);
      if (result.success) {
        if (toolName === 'write' && args.filePath) {
          const sizeMatch = result.result?.match(/\((\d+)\s*bytes\)/);
          const size = sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0;
          trackModifiedFile(args.filePath, size);
          addInsight('success', `Wrote ${args.filePath}`);
        }
        if (toolName === 'bash' && result.result) {
          addInsight('info', `Bash: ${result.result.slice(0, 50)}...`);
        }
        return result.result || 'Done';
      }
      addInsight('error', `${toolName} failed: ${result.error}`);
      return `Error: ${result.error}`;
    } finally {
      setStats(prev => ({ ...prev, currentJob: null }));
    }
  }, [toolExecutor, trackModifiedFile, addInsight]);

  const handleSubmit = async (value: string) => {
    if (!value) return;

    setCommandHistory(prev => [...prev, value]);
    setHistoryIndex(-1);

    if (value.startsWith('/')) {
      handleCommand(value);
      setInput('');
      setShowCommandList(false);
      return;
    }

    // If thinking, queue the message instead of processing
    if (stats.isThinking) {
      setQueuedMessages(prev => [...prev, value]);
      addInsight('info', `Queued (${queuedMessages.length + 1} pending)`);
      setInput('');
      return;
    }

    const userMsg: Message = { role: 'user', content: value };
    const currentMessages = [...messages, userMsg];
    setMessages(currentMessages);
    setInput('');
    setStats(prev => ({ ...prev, isThinking: true }));
    setCurrentThinking('');
    setCurrentContent('');
    setIsStreaming(true);

    const stepId = addStep(`Processing: ${value.slice(0, 40)}...`);

    try {
      const dirContext = await getDirContext();
      
      const systemMessage: Message = { 
        role: 'system', 
        content: `${agent.systemPrompt}\n\n${dirContext}` 
      };

      const chatMessages: Message[] = [...currentMessages];
      let fullResponse = '';
      let toolsUsedTotal = 0;
      let promptTokensTotal = 0;
      let evalTokensTotal = 0;
      let iteration = 0;
      const maxIterations = 20;

      while (iteration < maxIterations) {
        iteration++;
        setCurrentThinking('');
        setCurrentContent('');
        
        let responseText = '';
        let thinkingText = '';
        let iterationPromptTokens = 0;
        let iterationEvalTokens = 0;
        let pendingToolCalls: any[] = [];

        // Stream the response
        for await (const chunk of ollama.streamChat(model, chatMessages, TOOLS)) {
          if (chunk.content) {
            responseText += chunk.content;
            setCurrentContent(responseText);
          }
          if (chunk.thinking) {
            thinkingText = chunk.thinking;
            setCurrentThinking(thinkingText);
          }
          // Capture tool calls as they come in
          if (chunk.toolCalls?.length) {
            pendingToolCalls = chunk.toolCalls;
          }
          if (chunk.done) {
            iterationPromptTokens = chunk.promptTokens || 0;
            iterationEvalTokens = chunk.evalTokens || 0;
            promptTokensTotal += iterationPromptTokens;
            evalTokensTotal += iterationEvalTokens;

            // Update context stats in real-time
            const newMaxPrompt = Math.max(stats.maxPromptTokens, promptTokensTotal);
            setStats(prev => ({
              ...prev,
              promptTokens: newMaxPrompt,
              evalTokens: prev.evalTokens + iterationEvalTokens,
            }));
          }
        }

        fullResponse += responseText;

        // Use captured tool calls from the stream
        const toolCalls = pendingToolCalls;

        if (!toolCalls || toolCalls.length === 0) {
          // No tool calls, we're done
          if (responseText) {
            chatMessages.push({ role: 'assistant', content: responseText });
          }
          break;
        }

        // Add assistant message with tool calls
        chatMessages.push({ 
          role: 'assistant', 
          content: responseText,
          tool_calls: toolCalls,
        } as any);

        // Execute tool calls
        for (const toolCall of toolCalls) {
          toolsUsedTotal++;
          const toolName = toolCall.function.name;
          const args = toolCall.function.arguments || {};

          setStats(prev => ({ ...prev, currentJob: `${toolName}()` }));
          setCurrentContent(prev => prev + `\n[Calling ${toolName}...]`);

          let toolResult: ToolResult;
          try {
            toolResult = await toolExecutor.execute(toolName, args);
          } catch (error: any) {
            toolResult = { tool: toolName, success: false, error: error.message };
          }

          if (toolResult.success) {
            if (toolName === 'write' && args.filePath) {
              const sizeMatch = toolResult.result?.match(/\((\d+)\s*bytes\)/);
              const size = sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0;
              trackModifiedFile(args.filePath, size);
              addInsight('success', `Wrote ${args.filePath}`);
            } else if (toolName === 'bash') {
              addInsight('info', `Bash completed`);
            }
          } else {
            addInsight('error', `${toolName}: ${toolResult.error}`);
          }

          setStats(prev => ({ ...prev, currentJob: null }));
          setCurrentContent(prev => prev.replace(`\n[Calling ${toolName}...]`, ''));

          chatMessages.push({
            role: 'tool',
            content: toolResult.success ? toolResult.result || '' : `Error: ${toolResult.error}`,
          });
        }
      }

      setIsStreaming(false);
      setCurrentThinking('');

      if (fullResponse) {
        setMessages(prev => [...prev, { role: 'assistant', content: fullResponse }]);
      }

      const newMaxPrompt = Math.max(stats.maxPromptTokens, promptTokensTotal);
      const totalContext = newMaxPrompt + evalTokensTotal;

      if (totalContext > contextWindow * 0.8) {
        addInsight('warning', `High context: ${Math.round(totalContext / contextWindow * 100)}%`);
      }

      setStats(prev => ({
        ...prev,
        isThinking: false,
        toolsUsed: prev.toolsUsed + toolsUsedTotal,
        promptTokens: newMaxPrompt,
        evalTokens: prev.evalTokens + evalTokensTotal,
        maxPromptTokens: newMaxPrompt,
      }));

      updateStep(stepId, toolsUsedTotal > 0 ? 'done' : 'done', `${toolsUsedTotal} tools used`);

      if (toolsUsedTotal > 0) {
        setMessages(prev => [...prev, { 
          role: 'system', 
          content: `Completed ${toolsUsedTotal} tool call(s).` 
        }]);
      }
      // Queue processing is handled by useEffect when isThinking becomes false
    } catch (error: any) {
      setIsStreaming(false);
      setCurrentThinking('');
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${error.message}` }]);
      setStats(prev => ({ ...prev, isThinking: false }));
      updateStep(stepId, 'error', error.message);
      addInsight('error', error.message);
      // Queue processing is handled by useEffect when isThinking becomes false
    }
  };

  const processQueue = useCallback(() => {
    // This is now handled by the useEffect below
    return;
  }, []);

  // Process queue when thinking completes
  useEffect(() => {
    if (!stats.isThinking && queuedMessages.length > 0 && !isProcessingQueue) {
      const [next, ...rest] = queuedMessages;
      if (next) {
        setQueuedMessages(rest);
        setIsProcessingQueue(true);
        setTimeout(() => {
          handleSubmit(next);
        }, 100);
      }
    } else if (!stats.isThinking && queuedMessages.length === 0) {
      setIsProcessingQueue(false);
    }
  }, [stats.isThinking, queuedMessages, isProcessingQueue]);

  const handleCommand = (cmd: string) => {
    const [name, arg] = cmd.split(' ');
    switch (name) {
      case '/agent':
        if (arg && AGENTS[arg]) {
          setAgentKey(arg);
          setMessages(prev => [...prev, { role: 'system', content: `Switched to agent: ${arg}` }]);
          addInsight('info', `Agent changed to ${arg}`);
        } else {
          setMessages(prev => [...prev, { role: 'system', content: `Available agents: ${Object.keys(AGENTS).join(', ')}` }]);
        }
        break;
      case '/clear':
        setMessages([]);
        setQueuedMessages([]);
        setIsProcessingQueue(false);
        setCommandHistory([]);
        setHistoryIndex(-1);
        setStats({
          currentJob: null,
          isThinking: false,
          toolsUsed: 0,
          promptTokens: 0,
          evalTokens: 0,
          maxPromptTokens: 0,
          modifiedFiles: [],
          steps: [],
          insights: [],
        });
        config.clearHistory();
        break;
      case '/new':
        setMessages([]);
        setQueuedMessages([]);
        setIsProcessingQueue(false);
        setCommandHistory([]);
        setHistoryIndex(-1);
        setStats({
          currentJob: null,
          isThinking: false,
          toolsUsed: 0,
          promptTokens: 0,
          evalTokens: 0,
          maxPromptTokens: 0,
          modifiedFiles: [],
          steps: [],
          insights: [],
        });
        config.clearHistory();
        addInsight('info', 'New session started');
        break;
      case '/exit':
      case '/quit':
        exit();
        break;
      case '/model':
        if (arg === 'list' || arg === '') {
          // Show model selector
          ollama.listModels().then(models => {
            const modelNames = models.map((m: any) => m.name);
            setAvailableModels(modelNames);
            const currentIdx = modelNames.findIndex((n: string) => n === model);
            setModelSelectorIndex(currentIdx >= 0 ? currentIdx : 0);
            setShowModelSelector(true);
          });
        } else if (arg) {
          setModel(arg);
          setMessages(prev => [...prev, { role: 'system', content: `Switched to model: ${arg}` }]);
          addInsight('info', `Model: ${arg}`);
        }
        break;
      case '/host':
        if (arg) {
          config.host = arg;
          setMessages(prev => [...prev, { role: 'system', content: `Switched to host: ${arg}` }]);
          addInsight('info', `Host: ${arg}`);
        }
        break;
      case '/compact':
        if (messages.length <= 2) {
          setMessages(prev => [...prev, { role: 'system', content: 'Not enough history to compact' }]);
          break;
        }
        setMessages(prev => [...prev, { role: 'system', content: 'Compacting conversation...' }]);
        ollama.compactMessages(model, messages).then((compacted) => {
          const beforeCount = messages.filter(m => m.role !== 'system').length;
          const compactedTyped = compacted as Message[];
          const afterCount = compactedTyped.filter(m => m.role !== 'system').length;
          setMessages(compactedTyped);
          setStats(prev => ({ ...prev, promptTokens: 0, maxPromptTokens: 0 }));
          addInsight('info', `Compacted ${beforeCount} → ${afterCount} messages`);
        }).catch((err: Error) => {
          setMessages(prev => [...prev, { role: 'system', content: `Compact failed: ${err.message}` }]);
        });
        break;
      default:
        setMessages(prev => [...prev, { role: 'system', content: `Unknown command: ${name}` }]);
    }
  };

  const totalTokens = stats.promptTokens + stats.evalTokens;
  const tokenPercent = Math.round((totalTokens / contextWindow) * 100);

  return (
    <Box flexDirection="row" padding={1} flexGrow={1}>
      <Box flexDirection="column" width={45} marginRight={1} flexShrink={0}>
        <Box borderStyle="single" borderColor="cyan" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} justifyContent="center">
            <Text color="cyan" bold>TOONISE</Text>
          </Box>
        </Box>

        <Box borderStyle="single" borderColor="blue" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="blue">
            <Text color="white" bold>Config</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Agent: </Text>
            <Text color={agent.color}>{agent.name}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Model: </Text>
            <Text color="white">{model}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Host: </Text>
            <Text color="white">{config.host.replace('http://', '').replace('https://', '')}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Tools: </Text>
            <Text color="green">{TOOLS.length}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Context: </Text>
            <Text color="cyan">{(contextWindow / 1000).toFixed(0)}K</Text>
          </Box>
        </Box>

        <Box borderStyle="single" borderColor="yellow" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="yellow">
            <Text color="black" bold>Running Steps</Text>
          </Box>
          {stats.steps.length === 0 ? (
            <Box paddingX={1} paddingY={0}>
              <Text color="gray" italic>No steps yet</Text>
            </Box>
          ) : (
            stats.steps.slice(-6).reverse().map((step, i) => (
              <Box key={step.id} paddingX={1} paddingY={0}>
                <Text color="gray">  </Text>
                {step.status === 'running' && <Spinner type="dots" />}
                {step.status === 'done' && <Text color="green">✓</Text>}
                {step.status === 'error' && <Text color="red">✗</Text>}
                {step.status === 'pending' && <Text color="gray">○</Text>}
                <Text color="white"> {step.description}</Text>
              </Box>
            ))
          )}
          {stats.currentJob && (
            <Box paddingX={1} paddingY={0}>
              <Spinner type="dots" />
              <Text color="cyan"> {stats.currentJob}</Text>
            </Box>
          )}
        </Box>

        <Box borderStyle="single" borderColor="magenta" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="magenta">
            <Text color="white" bold>Insights</Text>
          </Box>
          {stats.insights.length === 0 ? (
            <Box paddingX={1} paddingY={0}>
              <Text color="gray" italic>No insights yet</Text>
            </Box>
          ) : (
            stats.insights.slice(-4).reverse().map((insight, i) => (
              <Box key={i} paddingX={1} paddingY={0}>
                {insight.type === 'success' && <Text color="green">● </Text>}
                {insight.type === 'warning' && <Text color="yellow">● </Text>}
                {insight.type === 'error' && <Text color="red">● </Text>}
                {insight.type === 'info' && <Text color="cyan">● </Text>}
                <Text color="white">{insight.message.slice(0, 35)}{insight.message.length > 35 ? '...' : ''}</Text>
              </Box>
            ))
          )}
        </Box>

        <Box borderStyle="single" borderColor="green" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="green">
            <Text color="black" bold>Context</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Prompt: </Text>
            <Text color="cyan">{stats.promptTokens}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Eval: </Text>
            <Text color="cyan">{stats.evalTokens}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Total: </Text>
            <Text color="white">{totalTokens}</Text>
            <Text color="gray"> / {contextWindow.toLocaleString()}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color={tokenPercent > 80 ? 'red' : tokenPercent > 50 ? 'yellow' : 'green'} bold>
              {tokenPercent}% used
            </Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Box width={20} height={1} borderStyle="round" borderColor="gray">
              <Box width={Math.max(1, Math.round(tokenPercent / 5))} height={1} backgroundColor={tokenPercent > 80 ? 'red' : tokenPercent > 50 ? 'yellow' : 'green'} />
            </Box>
          </Box>
        </Box>

        <Box borderStyle="single" borderColor="green" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="green">
            <Text color="black" bold>Files ({stats.modifiedFiles.length})</Text>
          </Box>
          {stats.modifiedFiles.length === 0 ? (
            <Box paddingX={1} paddingY={0}>
              <Text color="gray" italic>No files modified</Text>
            </Box>
          ) : (
            stats.modifiedFiles.slice(-4).reverse().map((file, i) => (
              <Box key={i} paddingX={1} paddingY={0}>
                <Text color="green">+ </Text>
                <Text color="white">{file.path.split('/').pop()}</Text>
                <Text color="gray"> ({formatBytes(file.size)})</Text>
              </Box>
            ))
          )}
        </Box>

        <Box borderStyle="single" borderColor="gray" flexDirection="column" flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="gray">
            <Text color="black" bold>Stats</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Tools: </Text>
            <Text color="white">{stats.toolsUsed}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Messages: </Text>
            <Text color="white">{messages.length}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Steps: </Text>
            <Text color="white">{stats.steps.length}</Text>
          </Box>
          {queuedMessages.length > 0 && (
            <Box paddingX={1} paddingY={0}>
              <Text color="yellow">Queue: </Text>
              <Text color="yellow">{queuedMessages.length} pending</Text>
            </Box>
          )}
        </Box>
      </Box>

      <Box flexDirection="column" flexGrow={1} borderStyle="single" borderColor="cyan">
        <Box justifyContent="space-between" marginBottom={1} flexShrink={0}>
          <Text color="green" bold>Chat</Text>
          <Text color={stats.isThinking ? 'yellow' : 'gray'}>
            {stats.isThinking ? 'Processing...' : isProcessingQueue ? 'Queue...' : 'Ready'}
            {queuedMessages.length > 0 && !stats.isThinking ? ` (${queuedMessages.length} queued)` : ''}
          </Text>
        </Box>

        <Box flexDirection="column" marginBottom={1} flexGrow={1} overflow="hidden">
          {messages.slice(-12).map((msg, index) => (
            <Box key={index} marginBottom={0.5} flexShrink={0}>
              <Box flexDirection="column">
                <Box flexDirection="row">
                  <Text color={msg.role === 'user' ? 'blue' : msg.role === 'system' ? 'yellow' : msg.role === 'tool' ? 'magenta' : 'green'} bold>
                    {msg.role === 'user' ? '› ' : msg.role === 'system' ? 'ℹ ' : msg.role === 'tool' ? '🔧 ' : '🤖 '}
                  </Text>
                  <Text color={msg.role === 'system' ? 'gray' : 'white'}>
                    {(msg.content.split('\n')[0] || '').slice(0, 80)}
                    {(msg.content.split('\n')[0] || '').length > 80 ? '...' : ''}
                  </Text>
                </Box>
                {msg.content.includes('\n') && (
                  <Box paddingLeft={2}>
                    <MultiLineText text={msg.content} color={msg.role === 'system' ? 'gray' : 'white'} />
                  </Box>
                )}
              </Box>
            </Box>
          ))}

          {/* Streaming content display */}
          {isStreaming && currentContent && (
            <Box marginBottom={0.5} flexShrink={0}>
              <MultiLineText text={currentContent} color="white" />
              <Text color="gray">▌</Text>
            </Box>
          )}

          {/* Streaming thoughts display */}
          {isStreaming && currentThinking && (
            <Box marginBottom={0.5} flexShrink={0} flexDirection="column" paddingLeft={2}>
              <Box flexDirection="row" alignItems="flex-start">
                <Text color="gray" bold>? </Text>
                <Text color="gray" italic>
                  {currentThinking.slice(-300)}
                  {currentThinking.length > 300 && '...'}
                </Text>
              </Box>
            </Box>
          )}
        </Box>

        <Box flexShrink={0}>
          <Box>
            <Text color="cyan" bold>❯ </Text>
            <TextInput
              value={input}
              onChange={(val) => {
                setInput(val);
                setShowCommandList(val === '/');
              }}
              onSubmit={(val) => {
                setShowCommandList(false);
                handleSubmit(val);
              }}
              placeholder="Ask the agent..."
            />
          </Box>
        </Box>

        {showCommandList && (
          <Box flexDirection="column" borderStyle="single" borderColor="gray" marginTop={1}>
            <Box paddingX={1} paddingY={0} backgroundColor="gray">
              <Text color="black" bold>Commands</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/agent</Text>
              <Text color="gray"> [name] - Switch agent </Text>
              <Text color="white">{Object.keys(AGENTS).join(', ')}</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/clear</Text>
              <Text color="gray"> - Clear chat history</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/compact</Text>
              <Text color="gray"> - Summarize &amp; save tokens</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/new</Text>
              <Text color="gray"> - Start new session</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/model</Text>
              <Text color="gray"> [name] - Switch model (</Text>
              <Text color="white">/model list</Text>
              <Text color="gray"> to show)</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/host</Text>
              <Text color="gray"> [url] - Change Ollama host</Text>
            </Box>
            <Box paddingX={1} paddingY={0}>
              <Text color="cyan">/exit</Text>
              <Text color="gray"> - Exit application</Text>
            </Box>
          </Box>
        )}
      </Box>

      {showModelSelector && (
        <Box flexDirection="column" width={55} borderStyle="single" borderColor="cyan" backgroundColor="black">
          <Box paddingX={1} paddingY={0} backgroundColor="cyan">
            <Text color="black" bold>Select Model (↑↓ Enter) </Text>
            <Text color="gray">| Esc Cancel</Text>
          </Box>
          {availableModels.length === 0 ? (
            <Box paddingX={1} paddingY={0}>
              <Spinner type="dots" />
              <Text color="gray"> Loading models...</Text>
            </Box>
          ) : (
            availableModels.slice(0, 12).map((name, i) => (
              <Box key={i} paddingX={1} paddingY={0}>
                {i === modelSelectorIndex ? (
                  <>
                    <Text color="cyan" bold>❯ </Text>
                    <Text color="white" bold>{name}</Text>
                    {name === model && <Text color="gray"> (current)</Text>}
                  </>
                ) : (
                  <>
                    <Text color="gray">  </Text>
                    <Text color="white">{name}</Text>
                  </>
                )}
              </Box>
            ))
          )}
          {availableModels.length > 12 && (
            <Box paddingX={1} paddingY={0}>
              <Text color="gray" italic>... and {availableModels.length - 12} more</Text>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function formatText(text: string, maxLines: number = 6, maxLineLength: number = 100): string {
  if (!text) return '';

  // Split into lines
  const lines = text.split('\n');

  // Collapse multiple consecutive blank lines into one
  const collapsedLines: string[] = [];
  let lastWasBlank = false;
  for (const line of lines) {
    const isBlank = line.trim() === '';
    if (isBlank) {
      if (!lastWasBlank) {
        collapsedLines.push('');
      }
      lastWasBlank = true;
    } else {
      collapsedLines.push(line);
      lastWasBlank = false;
    }
  }

  // Truncate long lines
  const truncatedLines = collapsedLines.map(line => {
    if (line.length > maxLineLength) {
      return line.slice(0, maxLineLength - 3) + '...';
    }
    return line;
  });

  // If still too many lines, show first N and last M
  if (truncatedLines.length > maxLines) {
    const startLines = Math.floor(maxLines * 0.5);
    const endLines = maxLines - startLines;
    const omitted = truncatedLines.length - maxLines;
    return [
      ...truncatedLines.slice(0, startLines),
      `^ ${omitted} more lines ^`,
      ...truncatedLines.slice(-endLines),
    ].join('\n');
  }

  return truncatedLines.join('\n');
}

function MultiLineText({ text, color = 'white' }: { text: string; color?: string }) {
  const formatted = formatText(text, 6, 100);
  const lines = formatted.split('\n');
  return (
    <>
      {lines.map((line, i) => (
        <Box key={i}>
          <Text color={color}>{line}</Text>
        </Box>
      ))}
    </>
  );
}