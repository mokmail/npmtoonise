import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Box, Text, useApp, useInput, useStdout } from 'ink';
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
  tool_calls?: any[];
  tool_call_id?: string;
  diff?: string | undefined;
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

interface PlanStep {
  id: number;
  description: string;
  status: 'pending' | 'running' | 'done' | 'error';
}

interface Insight {
  type: 'info' | 'warning' | 'success' | 'error';
  message: string;
  timestamp: Date;
}

interface ToolPreview {
  id: string;
  tool: string;
  args: Record<string, any>;
  status: 'running' | 'done' | 'error';
  result?: string;
  diff?: string;
  timestamp: Date;
}

interface TaskStats {
  currentJob: string | null;
  isThinking: boolean;
  toolsUsed: number;
  promptTokens: number;
  evalTokens: number;
  maxPromptTokens: number;
  modifiedFiles: ModifiedFile[];
  steps: Step[];
  insights: Insight[];
}

const CONTEXT_WINDOW = 128000;

const COLORS = {
  bg: 'black',
  surface: '#0f172a',
  border: 'cyan',
  text: 'white',
  textDim: 'gray',
  accent: 'cyan',
  success: 'green',
  warning: 'yellow',
  error: 'red',
  info: 'blue',
};

const COMMANDS = [
  { name: '/agent', desc: ' [name] - Switch agent' },
  { name: '/abort', desc: ' - Stop current AI process' },
  { name: '/clear', desc: ' - Clear chat history' },
  { name: '/compact', desc: ' - Summarize & save tokens' },
  { name: '/new', desc: ' - Start new session' },
  { name: '/model', desc: ' [name] - Switch model' },
  { name: '/host', desc: ' [url] - Change Ollama host' },
  { name: '/exit', desc: ' - Exit application' },
];

export const App = () => {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const terminalHeight = stdout?.rows || 24;
  const config = useMemo(() => new ConfigService(), []);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [agentKey, setAgentKey] = useState('build');
  const [model, setModel] = useState(config.model);
  const [contextWindow, setContextWindow] = useState(CONTEXT_WINDOW);
  const [stats, setStats] = useState<TaskStats>({
    currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [],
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
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);
  const [planSteps, setPlanSteps] = useState<PlanStep[]>([]);
  const [isPlanning, setIsPlanning] = useState(false);
  const [showFileSuggestions, setShowFileSuggestions] = useState(false);
  const [fileSuggestions, setFileSuggestions] = useState<string[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [showSidebar, setShowSidebar] = useState(true);
  const [toolPreviews, setToolPreviews] = useState<ToolPreview[]>([]);
  const abortRequested = React.useRef(false);
  const toolExecutor = useMemo(() => new ToolExecutor(), []);
  const ollama = useMemo(() => new OllamaService(config.host), [config.host]);
  const agent = useMemo(() => AGENTS[agentKey] || AGENTS['build'] || { name: 'Unknown', color: 'white', systemPrompt: '' }, [agentKey]);

  const addInsight = useCallback((type: Insight['type'], message: string) => {
    setStats(prev => ({ ...prev, insights: [...prev.insights.slice(-4), { type, message, timestamp: new Date() }] }));
  }, []);

  const addToolPreview = useCallback((tool: string, args: Record<string, any>): string => {
    const id = `preview-${Date.now()}-${Math.random()}`;
    setToolPreviews(prev => [...prev.slice(-5), { id, tool, args, status: 'running', timestamp: new Date() }]);
    return id;
  }, []);

  const updateToolPreview = useCallback((id: string, result?: string, diff?: string, error?: boolean) => {
    setToolPreviews(prev => prev.map(p => p.id === id ? { ...p, status: error ? 'error' : 'done', result: result || '', diff: diff || '' } : p));
  }, []);

  const clearToolPreviews = useCallback(() => setToolPreviews([]), []);

  const addStep = useCallback((description: string): number => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setStats(prev => ({ ...prev, steps: [...prev.steps.slice(-9), { id, description, status: 'running' }] }));
    return id;
  }, []);

  const updateStep = useCallback((id: number, status: Step['status'], result?: string) => {
    setStats(prev => ({ ...prev, steps: prev.steps.map(s => s.id === id ? { ...s, status, result: result || '' } : s) }));
  }, []);

  const generatePlan = useCallback(async (userPrompt: string): Promise<PlanStep[]> => {
    const planPromptContent = [
      'Analyze this request and create a step-by-step execution plan.',
      'Break it down into concrete actions.',
      '',
      `Request: "${userPrompt}"`,
      '',
      'Respond with ONLY a numbered list of steps, one per line.',
      'Each step should be a concise action description (max 60 characters).',
      'Format:',
      '1. [action description]',
      '2. [action description]',
      '...'
    ].join('\n');

    try {
      const response = await ollama.chat(model, [{ role: 'user', content: planPromptContent }], [], 1);
      const planText = (response as any).message || '';
      const steps: PlanStep[] = [];
      const lines = planText.split('\n').filter((l: string) => /^\d+\./.test(l.trim()));
      const baseId = Date.now();
      for (const line of lines) {
        const match = line.match(/^\d+\.\s*(.+)/);
        if (match && match[1]) {
          steps.push({ id: baseId + steps.length + 1, description: match[1].trim().slice(0, 60), status: 'pending' });
        }
      }
      return steps.slice(0, 10);
    } catch { return [{ id: Date.now(), description: 'Process request', status: 'pending' }]; }
  }, [ollama, model]);

  const updatePlanStep = useCallback((index: number, status: PlanStep['status']) => {
    setPlanSteps(prev => prev.map((s, i) => i === index ? { ...s, status } : s));
  }, []);

  const clearPlan = useCallback(() => setPlanSteps([]), []);

  useEffect(() => {
    config.clearHistory();
    setMessages([]);
    setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
    ollama.listModels().then(models => {
      if (models?.length > 0 && model === 'llama3') setModel(models[0]?.name || 'llama3');
    });
  }, [ollama, config, model]);

  useEffect(() => { config.history = messages; }, [messages, config]);
  useEffect(() => { ollama.getModelContextWindow(model).then(c => { setContextWindow(c); addInsight('info', `Context: ${(c / 1000).toFixed(0)}K`); }); }, [model, ollama, addInsight]);

  useInput((inputStr, key) => {
    if (!showCommandList && !showModelSelector && !showFileSuggestions && key.ctrl && inputStr === 'b') { setShowSidebar(p => !p); return; }
    if (!showCommandList) return;
    if (key.upArrow) setSelectedCommandIndex(p => p > 0 ? p - 1 : COMMANDS.length - 1);
    else if (key.downArrow) setSelectedCommandIndex(p => p < COMMANDS.length - 1 ? p + 1 : 0);
    else if (key.return) { const selected = COMMANDS[selectedCommandIndex]; if (selected) setInput(selected.name + ' '); setShowCommandList(false); }
    else if (key.escape) setShowCommandList(false);
  });

  useInput((input, key) => {
    if (!showModelSelector || availableModels.length === 0) return;
    if (key.upArrow) setModelSelectorIndex(p => p > 0 ? p - 1 : availableModels.length - 1);
    else if (key.downArrow) setModelSelectorIndex(p => p < availableModels.length - 1 ? p + 1 : 0);
    else if (key.return) {
      const selected = availableModels[modelSelectorIndex];
      if (selected) { setModel(selected); setMessages(prev => [...prev, { role: 'system', content: `Switched to model: ${selected}` }]); addInsight('info', `Model: ${selected}`); }
      setShowModelSelector(false);
    } else if (key.escape) setShowModelSelector(false);
  });

  useInput((char) => {
    if (showModelSelector) return;
    if (char === '@' && !showFileSuggestions && !showCommandList) {
      setInput(p => p + '@');
      getFiles().then(files => { setFileSuggestions(files); setShowFileSuggestions(true); setSelectedFileIndex(0); });
    }
  });

  useInput((input, key) => {
    if (!showFileSuggestions) return;
    if (key.upArrow) setSelectedFileIndex(p => p > 0 ? p - 1 : fileSuggestions.length - 1);
    else if (key.downArrow) setSelectedFileIndex(p => p < fileSuggestions.length - 1 ? p + 1 : 0);
    else if (key.return) {
      if (fileSuggestions[selectedFileIndex]) { const atIndex = input.lastIndexOf('@'); setInput(input.slice(0, atIndex) + fileSuggestions[selectedFileIndex] + ' '); }
      setShowFileSuggestions(false);
    } else if (key.escape) setShowFileSuggestions(false);
  });

  useInput((input, key) => {
    if (showModelSelector || showFileSuggestions || showCommandList) return;
    if (key.upArrow) {
      if (commandHistory.length === 0) return;
      const newIndex = historyIndex < commandHistory.length - 1 ? historyIndex + 1 : historyIndex;
      setHistoryIndex(newIndex);
      setInput(commandHistory[commandHistory.length - 1 - newIndex] || '');
    } else if (key.downArrow) {
      if (historyIndex <= 0) { setHistoryIndex(-1); setInput(''); return; }
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setInput(commandHistory[commandHistory.length - 1 - newIndex] || '');
    } else if (key.pageUp) setScrollOffset(p => Math.min(p + 1, Math.max(0, messages.length - 3)));
    else if (key.pageDown) setScrollOffset(p => Math.max(p - 1, 0));
    else if (key.escape) setShowCommandList(false);
  });

  useEffect(() => { config.model = model; }, [model, config]);

  const getDirContext = async (): Promise<string> => {
    try {
      const { stdout: ls } = await execPromise('ls -laF');
      const { stdout: tree } = await execPromise('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | head -100');
      return `CURRENT DIRECTORY:\n${ls}\n\nPROJECT FILES:\n${tree}`;
    } catch { return 'Unable to read directory context'; }
  };

  const getFiles = async (): Promise<string[]> => {
    try {
      const { stdout } = await execPromise('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" -not -path "./.*" | head -50');
      return stdout.split('\n').filter(f => f.length > 0).map(f => f.replace(/^\.\//, ''));
    } catch { return []; }
  };

  const trackModifiedFile = useCallback((filePath: string, size: number) => {
    setStats(prev => {
      const existing = prev.modifiedFiles.findIndex(f => f.path === filePath);
      if (existing >= 0) { const updated = [...prev.modifiedFiles]; updated[existing] = { path: filePath, size, timestamp: new Date() }; return { ...prev, modifiedFiles: updated }; }
      return { ...prev, modifiedFiles: [...prev.modifiedFiles, { path: filePath, size, timestamp: new Date() }] };
    });
  }, []);

  const executeToolCall = useCallback(async (toolName: string, args: Record<string, any>): Promise<string> => {
    setStats(p => ({ ...p, currentJob: `${toolName}(${Object.keys(args).join(', ')})` }));
    try {
      const result = await toolExecutor.execute(toolName, args);
      if (result.success) {
        if ((toolName === 'write' || toolName === 'edit' || toolName === 'patch') && args.filePath) {
          const sizeMatch = result.result?.match(/\((\d+)\s*bytes\)/);
          trackModifiedFile(args.filePath, sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0);
          addInsight('success', `${toolName === 'write' ? 'Wrote' : toolName === 'edit' ? 'Edited' : 'Patched'} ${args.filePath}`);
        }
        if (toolName === 'bash' && result.result) addInsight('info', `Bash: ${result.result.slice(0, 50)}...`);
        return result.result || 'Done';
      }
      addInsight('error', `${toolName} failed: ${result.error}`);
      return `Error: ${result.error}`;
    } finally { setStats(p => ({ ...p, currentJob: null })); }
  }, [toolExecutor, trackModifiedFile, addInsight]);

  const handleSubmit = async (value: string) => {
    if (!value) return;
    setCommandHistory(p => [...p, value]);
    setHistoryIndex(-1);
    if (value.startsWith('/')) {
      if (value === '/abort' && stats.isThinking) { abortRequested.current = true; addInsight('warning', 'Aborting...'); setInput(''); return; }
      handleCommand(value);
      setInput(''); setShowCommandList(false);
      return;
    }
    if (stats.isThinking) { setQueuedMessages(p => [...p, value]); addInsight('info', `Queued (${queuedMessages.length + 1})`); setInput(''); return; }
    const userMsg: Message = { role: 'user', content: value };
    setInput(''); setScrollOffset(0);
    setStats(p => ({ ...p, isThinking: true }));
    abortRequested.current = false;
    setCurrentThinking(''); setCurrentContent(''); setIsStreaming(true); clearPlan();
    const stepId = addStep(`Processing: ${value.slice(0, 40)}...`);
    try {
      setIsPlanning(true);
      const plan = await generatePlan(value);
      if (abortRequested.current) throw new Error('Aborted');
      setPlanSteps(plan);
      setIsPlanning(false);
      const dirContext = await getDirContext();
      const systemMessage: Message = { role: 'system', content: `${agent.systemPrompt}\n\n${dirContext}` };
      const chatMessages: any[] = [systemMessage, ...messages, userMsg];
      const historyOriginalLength = chatMessages.length;
      let toolsUsedTotal = 0, promptTokensTotal = 0, evalTokensTotal = 0, iteration = 0, planStepIndex = 0;
      const maxIterations = 10;

      while (iteration < maxIterations) {
        if (abortRequested.current) break;
        iteration++;
        setCurrentThinking(''); setCurrentContent('');
        let responseText = '', thinkingText = '', iterationPromptTokens = 0, iterationEvalTokens = 0, pendingToolCalls: any[] = [];

        for await (const chunk of ollama.streamChat(model, chatMessages, TOOLS)) {
          if (abortRequested.current) break;
          if (chunk.content) { responseText += chunk.content; setCurrentContent(responseText); }
          if (chunk.thinking) { thinkingText = chunk.thinking; setCurrentThinking(thinkingText); }
          if (chunk.toolCalls?.length) pendingToolCalls = chunk.toolCalls;
          if (chunk.done) {
            iterationPromptTokens = chunk.promptTokens || 0;
            iterationEvalTokens = chunk.evalTokens || 0;
            promptTokensTotal = iterationPromptTokens;
            evalTokensTotal += iterationEvalTokens;
            setStats(p => ({ ...p, promptTokens: iterationPromptTokens, evalTokens: p.evalTokens + iterationEvalTokens, maxPromptTokens: Math.max(p.maxPromptTokens, iterationPromptTokens) }));
          }
        }

        if (abortRequested.current) break;
        const toolCalls = pendingToolCalls;
        if (!toolCalls?.length) { if (responseText) chatMessages.push({ role: 'assistant', content: responseText }); break; }

        chatMessages.push({ role: 'assistant', content: responseText || 'Executing tools...', tool_calls: toolCalls });

        for (const toolCall of toolCalls) {
          if (abortRequested.current) break;
          toolsUsedTotal++;
          const toolName = toolCall.function.name, args = toolCall.function.arguments || {};
          if (planStepIndex < planSteps.length) updatePlanStep(planStepIndex, 'running');
          setStats(p => ({ ...p, currentJob: `${toolName}()` }));
          setCurrentContent(p => p + `\n[Calling ${toolName}...]`);

          const previewId = addToolPreview(toolName, args);

          let toolResult: ToolResult;
          try { toolResult = await toolExecutor.execute(toolName, args); }
          catch (e: any) { toolResult = { tool: toolName, success: false, error: e.message }; }

          updateToolPreview(previewId, toolResult.result, toolResult.diff, !toolResult.success);

          if (toolResult.success) {
            if ((toolName === 'write' || toolName === 'edit' || toolName === 'patch') && args.filePath) {
              const sizeMatch = toolResult.result?.match(/\((\d+)\s*bytes\)/);
              trackModifiedFile(args.filePath, sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0);
              addInsight('success', `${toolName === 'write' ? 'Wrote' : toolName === 'edit' ? 'Edited' : 'Patched'} ${args.filePath}`);
            } else if (toolName === 'bash') addInsight('info', `Bash completed`);
          } else addInsight('error', `${toolName}: ${toolResult.error}`);
          if (planStepIndex < planSteps.length) updatePlanStep(planStepIndex, toolResult.success ? 'done' : 'error');
          planStepIndex++;
          setStats(p => ({ ...p, currentJob: null }));
          setCurrentContent(p => p.replace(`\n[Calling ${toolName}...]`, ''));
          chatMessages.push({ role: 'tool', content: toolResult.success ? toolResult.result || 'Done' : `Error: ${toolResult.error}`, tool_call_id: toolCall.id || `call_${Date.now()}_${toolsUsedTotal}`, diff: toolResult.diff });
        }
      }

      if (abortRequested.current) { addInsight('warning', 'Process aborted'); chatMessages.push({ role: 'system', content: 'Process aborted.' }); }
      for (let i = planStepIndex; i < planSteps.length; i++) updatePlanStep(i, 'done');
      setIsStreaming(false); setIsPlanning(false); setCurrentThinking('');
      const newHistoryEntries = chatMessages.slice(historyOriginalLength - 1);
      setMessages(p => [...p, ...newHistoryEntries]);
      setStats(p => ({ ...p, isThinking: false, toolsUsed: p.toolsUsed + toolsUsedTotal, promptTokens: promptTokensTotal, evalTokens: p.evalTokens, maxPromptTokens: Math.max(p.maxPromptTokens, promptTokensTotal) }));
      updateStep(stepId, 'done', `${toolsUsedTotal} tools used`);
    } catch (e: any) {
      setIsStreaming(false); setIsPlanning(false); setCurrentThinking('');
      setMessages(p => [...p, userMsg, { role: 'assistant', content: `Error: ${e.message}` }]);
      setStats(p => ({ ...p, isThinking: false }));
      updateStep(stepId, 'error', e.message);
      addInsight('error', e.message);
    }
  };

  useEffect(() => {
    if (!stats.isThinking && queuedMessages.length > 0 && !isProcessingQueue) {
      const [next, ...rest] = queuedMessages;
      if (next) { setQueuedMessages(rest); setIsProcessingQueue(true); setTimeout(() => handleSubmit(next), 100); }
    } else if (!stats.isThinking && queuedMessages.length === 0) setIsProcessingQueue(false);
  }, [stats.isThinking, queuedMessages, isProcessingQueue]);

  const handleCommand = (cmd: string) => {
    const [name, arg] = cmd.split(' ');
    switch (name) {
      case '/agent':
        if (arg && AGENTS[arg]) { setAgentKey(arg); setMessages(p => [...p, { role: 'system', content: `Switched to agent: ${arg}` }]); addInsight('info', `Agent: ${arg}`); }
        else setMessages(p => [...p, { role: 'system', content: `Available: ${Object.keys(AGENTS).join(', ')}` }]);
        break;
      case '/clear':
        setMessages([]); setQueuedMessages([]); setIsProcessingQueue(false); setCommandHistory([]); setHistoryIndex(-1); setPlanSteps([]);
        setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
        config.clearHistory();
        break;
      case '/new':
        setMessages([]); setQueuedMessages([]); setIsProcessingQueue(false); setCommandHistory([]); setHistoryIndex(-1); setPlanSteps([]);
        setToolPreviews([]);
        setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
        config.clearHistory();
        addInsight('info', 'New session');
        break;
      case '/exit': case '/quit': exit(); break;
      case '/model':
        if (arg === 'list' || !arg) {
          ollama.listModels().then(models => { setAvailableModels(models.map((m: any) => m.name)); setShowModelSelector(true); });
        } else { setModel(arg); setMessages(p => [...p, { role: 'system', content: `Model: ${arg}` }]); addInsight('info', `Model: ${arg}`); }
        break;
      case '/host':
        if (arg) { config.host = arg; setMessages(p => [...p, { role: 'system', content: `Host: ${arg}` }]); addInsight('info', `Host: ${arg}`); }
        break;
      case '/compact':
        if (messages.length <= 2) { setMessages(p => [...p, { role: 'system', content: 'Not enough history' }]); break; }
        setMessages(p => [...p, { role: 'system', content: 'Compacting...' }]);
        ollama.compactMessages(model, messages).then(compacted => {
          const before = messages.filter((m: Message) => m.role !== 'system').length;
          const after = (compacted as Message[]).filter((m: Message) => m.role !== 'system').length;
          setMessages(compacted as Message[]);
          setStats(p => ({ ...p, promptTokens: 0, maxPromptTokens: 0 }));
          addInsight('info', `Compacted ${before} → ${after}`);
        }).catch((e: Error) => setMessages(p => [...p, { role: 'system', content: `Compact failed: ${e.message}` }]));
        break;
      default: setMessages(p => [...p, { role: 'system', content: `Unknown: ${name}` }]);
    }
  };

  const totalTokens = stats.promptTokens + stats.evalTokens;
  const tokenPercent = Math.round((totalTokens / contextWindow) * 100);

  return (
    <Box flexDirection="column" flexGrow={1}>
      {/* Header */}
      <Box paddingX={2} paddingY={1} borderBottom={true} borderStyle="single" borderColor={COLORS.border}>
        <Box flexDirection="column" flexGrow={1}>
          <Text bold><Text color={COLORS.accent}>TOONISE</Text></Text>
          <Text color={COLORS.textDim}>AI Developer Assistant</Text>
        </Box>
        <Box marginLeft={4}><Text color={COLORS.textDim}>Agent: </Text><Text bold color={agent.color}>{agent.name}</Text></Box>
        <Box marginLeft={4}><Text color={COLORS.textDim}>Model: </Text><Text>{model}</Text></Box>
        <Box marginLeft={4} flexDirection="row" alignItems="center">
          <Box marginRight={1}>{stats.isThinking ? <Spinner type="dots" /> : <Text color={COLORS.success}>●</Text>}</Box>
          <Text color={stats.isThinking ? COLORS.warning : COLORS.success}>{stats.isThinking ? 'Processing' : isProcessingQueue ? 'Queue' : 'Ready'}</Text>
        </Box>
        <Box marginLeft={4}><Text color={COLORS.textDim}>[Ctrl+B] Sidebar</Text></Box>
      </Box>

      {/* Main */}
      <Box flexGrow={1}>
        {/* Chat */}
        <Box flexDirection="column" flexGrow={1} padding={1}>
          {scrollOffset > 0 && <Text color={COLORS.accent}>▲ {scrollOffset} above ▲</Text>}

          {(() => {
            const availableLines = terminalHeight - 12;
            let currentLines = 0;
            const messagesToRender: Message[] = [];
            const baseMessages = messages.slice(0, messages.length - scrollOffset);
            for (let i = baseMessages.length - 1; i >= 0; i--) {
              const msg = baseMessages[i];
              if (!msg) continue;
              const lines = 3 + Math.ceil(msg.content.length / 80);
              if (currentLines + lines > availableLines && messagesToRender.length > 0) break;
              currentLines += lines;
              messagesToRender.unshift(msg);
            }
            return messagesToRender.map((msg, idx) => {
              const rc = msg.role === 'user' ? COLORS.info : msg.role === 'system' ? COLORS.textDim : msg.role === 'tool' ? COLORS.success : COLORS.accent;
              const prefix = msg.role === 'user' ? '›' : msg.role === 'system' ? 'ℹ' : msg.role === 'tool' ? '🔧' : '🤖';
              return (
                <Box key={idx} marginBottom={1} flexDirection="column">
                  <Text color={rc} bold>{prefix} {msg.role}</Text>
                  <Text color={COLORS.text}>{msg.content.slice(0, 300)}{msg.content.length > 300 ? '...' : ''}</Text>
                  {msg.diff && <DiffPreview diff={msg.diff} />}
                </Box>
              );
            });
          })()}

          {isStreaming && currentContent && (
            <Box marginBottom={1} flexDirection="column">
              <Text color={COLORS.accent} italic>Streaming...</Text>
              <Text color={COLORS.text}>{currentContent.slice(-300)}</Text>
            </Box>
          )}

          {isStreaming && currentThinking && (
            <Box marginBottom={1}>
              <Text color={COLORS.warning} italic>Thinking: {currentThinking.slice(-150)}</Text>
            </Box>
          )}

          {/* Input */}
          <Box marginTop={1} flexDirection="row" alignItems="center">
            <Text color={COLORS.accent} bold>❯ </Text>
            <TextInput
              value={input}
              onChange={(val) => { setInput(val); if (val === '/') { setShowCommandList(true); setSelectedCommandIndex(0); } else setShowCommandList(false); }}
              onSubmit={(val) => { setShowCommandList(false); setShowFileSuggestions(false); handleSubmit(val); }}
              placeholder="Ask the AI..."
            />
          </Box>

          {showCommandList && (
            <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor={COLORS.accent}>
              <Box paddingX={1} paddingY={0}><Text bold>Commands</Text></Box>
              {COMMANDS.map((cmd, i) => (
                <Box key={i} paddingX={1} backgroundColor={i === selectedCommandIndex ? COLORS.surface : ''}>
                  <Text color={i === selectedCommandIndex ? COLORS.accent : COLORS.text}>{cmd.name}</Text>
                  <Text color={COLORS.textDim}> {cmd.desc}</Text>
                </Box>
              ))}
            </Box>
          )}

          {showFileSuggestions && fileSuggestions.length > 0 && (
            <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor={COLORS.accent}>
              <Box paddingX={1} paddingY={0}><Text bold>Files</Text></Box>
              {fileSuggestions.slice(0, 8).map((file, i) => (
                <Box key={i} paddingX={1} backgroundColor={i === selectedFileIndex ? COLORS.surface : ''}>
                  <Text color={i === selectedFileIndex ? COLORS.accent : COLORS.text}>{file}</Text>
                </Box>
              ))}
            </Box>
          )}

          {/* Tool Previews */}
          {toolPreviews.length > 0 && (
            <Box marginTop={1} flexDirection="column" borderStyle="single" borderColor={COLORS.accent}>
              <Box paddingX={1} paddingY={0}><Text bold>Tool Results</Text></Box>
              {toolPreviews.slice(-3).map((preview) => (
                <Box key={preview.id} paddingX={1} flexDirection="column">
                  <Box flexDirection="row" alignItems="center">
                    {preview.status === 'running' && <Spinner type="dots" />}
                    {preview.status === 'done' && <Text color={COLORS.success}>✓</Text>}
                    {preview.status === 'error' && <Text color={COLORS.error}>✗</Text>}
                    <Text color={COLORS.accent}> {preview.tool}</Text>
                    <Text color={COLORS.textDim}> ({Object.keys(preview.args).join(', ')})</Text>
                  </Box>
                  {preview.status !== 'running' && preview.result && (
                    <Box paddingLeft={2} marginTop={1}>
                      <Text color={preview.status === 'error' ? COLORS.error : COLORS.text}>{preview.result.slice(0, 200)}{preview.result.length > 200 ? '...' : ''}</Text>
                    </Box>
                  )}
                  {preview.diff && (
                    <Box paddingLeft={2} marginTop={1}>
                      <DiffPreview diff={preview.diff} />
                    </Box>
                  )}
                </Box>
              ))}
            </Box>
          )}
        </Box>

        {/* Sidebar */}
        {showSidebar && (
          <Box width={26} flexDirection="column" paddingX={1} borderLeft={true} borderStyle="single" borderColor={COLORS.border}>
            {/* Context */}
            <Box marginBottom={1} paddingX={1} borderStyle="single" borderColor={COLORS.border}>
              <Text color={COLORS.accent} bold>Context</Text>
              <Text color={COLORS.text}>{totalTokens} / {(contextWindow / 1000).toFixed(0)}K</Text>
              <Box height={1} borderStyle="round" borderColor={COLORS.border}>
                <Box width={Math.max(1, Math.round(tokenPercent / 5))} height={1} backgroundColor={tokenPercent > 80 ? COLORS.error : tokenPercent > 50 ? COLORS.warning : COLORS.accent} />
              </Box>
              <Text color={tokenPercent > 80 ? COLORS.error : tokenPercent > 50 ? COLORS.warning : COLORS.accent}>{tokenPercent}%</Text>
            </Box>

            {/* Plan */}
            <Box marginBottom={1} paddingX={1} borderStyle="single" borderColor={COLORS.border} flexGrow={1}>
              <Text color={COLORS.accent} bold>Plan</Text>
              {isPlanning ? (
                <Box flexDirection="row"><Spinner type="dots" /><Text color={COLORS.textDim}> Generating...</Text></Box>
              ) : planSteps.length === 0 ? (
                <Text color={COLORS.textDim} italic>No active plan</Text>
              ) : (
                planSteps.map((step) => (
                  <Box key={step.id} flexDirection="row">
                    <Text color={step.status === 'done' ? COLORS.success : step.status === 'running' ? COLORS.accent : step.status === 'error' ? COLORS.error : COLORS.textDim}>
                      {step.status === 'done' ? '✓' : step.status === 'running' ? '●' : step.status === 'error' ? '✗' : '○'}
                    </Text>
                    <Text color={step.status === 'done' ? COLORS.textDim : COLORS.text}> {step.description}</Text>
                  </Box>
                ))
              )}
              {stats.currentJob && (
                <Box flexDirection="row"><Spinner type="dots" /><Text color={COLORS.accent}> {stats.currentJob}</Text></Box>
              )}
            </Box>

            {/* Insights */}
            <Box marginBottom={1} paddingX={1} borderStyle="single" borderColor={COLORS.border}>
              <Text color={COLORS.accent} bold>Insights</Text>
              {stats.insights.length === 0 ? (
                <Text color={COLORS.textDim} italic>No insights</Text>
              ) : (
                stats.insights.slice(-3).reverse().map((insight, i) => (
                  <Box key={i} flexDirection="row">
                    <Text color={insight.type === 'success' ? COLORS.success : insight.type === 'warning' ? COLORS.warning : insight.type === 'error' ? COLORS.error : COLORS.info}>●</Text>
                    <Text color={COLORS.text}> {insight.message.slice(0, 25)}</Text>
                  </Box>
                ))
              )}
            </Box>

            {/* Stats */}
            <Box paddingX={1} borderStyle="single" borderColor={COLORS.border}>
              <Text color={COLORS.accent} bold>Stats</Text>
              <Text color={COLORS.text}>Tools: <Text color={COLORS.accent}>{stats.toolsUsed}</Text></Text>
              <Text color={COLORS.text}>Files: <Text color={COLORS.success}>{stats.modifiedFiles.length}</Text></Text>
              <Text color={COLORS.text}>Queue: <Text color={COLORS.warning}>{queuedMessages.length}</Text></Text>
            </Box>

            {showModelSelector && (
              <Box marginTop={1} paddingX={1} borderStyle="single" borderColor={COLORS.accent}>
                <Text color={COLORS.accent} bold>Select Model</Text>
                {availableModels.slice(0, 10).map((name, i) => (
                  <Text key={i} color={i === modelSelectorIndex ? COLORS.accent : COLORS.text}>{i === modelSelectorIndex ? '› ' : '  '}{name}</Text>
                ))}
              </Box>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
};

function DiffPreview({ diff }: { diff: string }) {
  const allLines = diff.split('\n');
  const headerLines = allLines.slice(0, 4);
  const codeLines = allLines.slice(4, 14);
  const hasMore = allLines.length > 14;
  
  return (
    <Box flexDirection="column" borderStyle="single" borderColor={COLORS.border}>
      <Box paddingX={1} backgroundColor={COLORS.surface}>
        <Text color={COLORS.textDim} italic>Diff: {diff.split('\n').length} lines</Text>
      </Box>
      {codeLines.map((line, i) => {
        const color = line.startsWith('+') ? COLORS.success : line.startsWith('-') ? COLORS.error : line.startsWith('@@') ? COLORS.accent : COLORS.text;
        return (
          <Box key={i} paddingX={1}>
            <Text color={color}>{line}</Text>
          </Box>
        );
      })}
      {hasMore && (
        <Box paddingX={1} backgroundColor={COLORS.surface}>
          <Text color={COLORS.textDim}>... {allLines.length - 14} more lines</Text>
        </Box>
      )}
    </Box>
  );
}
