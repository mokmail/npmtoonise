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
import path from 'path';
import { readFile } from 'fs/promises';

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

const THEME = {
  bg: '#0a0a0f',
  surface: '#12121a',
  surfaceHover: '#1a1a25',
  border: '#2a2a3a',
  borderLight: '#3a3a4a',
  text: '#e4e4e7',
  textMuted: '#71717a',
  textDim: '#52525b',
  accent: '#8b5cf6',
  accentBright: '#a78bfa',
  accentDim: '#6d28d9',
  success: '#22c55e',
  successDim: '#16a34a',
  warning: '#f59e0b',
  warningDim: '#d97706',
  error: '#ef4444',
  errorDim: '#dc2626',
  info: '#3b82f6',
  infoDim: '#2563eb',
  highlight: '#c084fc',
  userBubble: '#1e1b4b',
  assistantBubble: '#18181b',
};

const COMMANDS = [
  { name: '/agent', desc: 'Switch agent', key: 'a' },
  { name: '/abort', desc: 'Stop AI', key: 'x' },
  { name: '/clear', desc: 'Clear chat', key: 'c' },
  { name: '/compact', desc: 'Compact history', key: 'p' },
  { name: '/new', desc: 'New session', key: 'n' },
  { name: '/models', desc: 'Switch model', key: 'm' },
  { name: '/host', desc: 'Change host', key: 'h' },
  { name: '/help', desc: 'Show help manual', key: '?' },
  { name: '/exit', desc: 'Exit', key: 'q' },
];

const HELP_TEXT = `
TOONISE(1)                      User Manual                      TOONISE(1)

NAME
    toonise - A high-performance CLI developer assistant with TUI

SYNOPSIS
    toonise [options]

DESCRIPTION
    Toonise is an AI-powered terminal interface for developers. It connects
    to local Ollama models to provide intelligent assistance with coding,
    file operations, and development tasks.

COMMANDS
    /agent [name]     Switch between specialized agents
    /models [name]    Switch LLM model
    /host [url]       Change Ollama host URL
    /clear            Clear chat history
    /new              Start a new session
    /compact          Compact conversation to save tokens
    /abort            Stop current AI processing
    /help             Show this help manual
    /exit             Exit application

KEYBOARD SHORTCUTS
    Ctrl+B            Toggle sidebar visibility
    ↑ / ↓             Navigate command history
    @                 Trigger file suggestions
    /                 Show command list
    Tab               Complete file paths

AGENTS
    build             Coding assistant for writing and editing files
    explore           Code analysis and exploration

EXAMPLES
    /agent build          Switch to build agent
    /models llama3.2      Use llama3.2 model
    /host http://remote:11434  Connect to remote Ollama

FILES
    ~/.config/toonise/config.json    Configuration file
    ~/.config/toonise/history.json   Chat history

ENVIRONMENT
    OLLAMA_HOST         Default Ollama host URL

SEE ALSO
    ollama(1)

VERSION
    0.1.2

AUTHORS
    Written by the Toonise team.

LICENSE
    MIT License
`;

const SIDEBAR_WIDTH = 28;

const progressBar = (percent: number, width: number): string => {
  const filled = Math.round((percent / 100) * width);
  const empty = width - filled;
  const bar = '█'.repeat(filled) + '░'.repeat(empty);
  return bar;
};

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1048576).toFixed(1)}MB`;
};

const truncate = (str: string, max: number): string => 
  str.length > max ? str.slice(0, max - 1) + '…' : str;

const getStatusIcon = (status: string): string => {
  switch (status) {
    case 'done': return '✓';
    case 'running': return '◉';
    case 'error': return '✗';
    default: return '○';
  }
};

const getStatusColor = (status: string): string => {
  switch (status) {
    case 'done': return THEME.success;
    case 'running': return THEME.accent;
    case 'error': return THEME.error;
    default: return THEME.textDim;
  }
};

export const App = () => {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const terminalHeight = stdout?.rows || 24;
  const terminalWidth = stdout?.columns || 80;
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
  const [fileFilter, setFileFilter] = useState('');
  const [messageOffset, setMessageOffset] = useState(0);
  const [showSidebar, setShowSidebar] = useState(true);
  const [toolPreviews, setToolPreviews] = useState<ToolPreview[]>([]);
  const [modelScrollOffset, setModelScrollOffset] = useState(0);
  const [pendingConfirmation, setPendingConfirmation] = useState<{ tool: string; args: Record<string, any>; resolve: (value: boolean) => void } | null>(null);
  const abortRequested = React.useRef(false);
  const toolExecutor = useMemo(() => new ToolExecutor(process.cwd(), async (tool, args) => {
    return new Promise((resolve) => {
      setPendingConfirmation({ tool, args, resolve });
    });
  }), []);
  const ollama = useMemo(() => new OllamaService(config.host), [config.host]);
  const agent = useMemo(() => AGENTS[agentKey] || AGENTS['build'] || { name: 'Unknown', color: 'white', systemPrompt: '' }, [agentKey]);

  const sidebarVisible = showSidebar && terminalWidth > 80;
  const chatWidth = sidebarVisible ? terminalWidth - SIDEBAR_WIDTH : terminalWidth;
  const messageAreaHeight = terminalHeight - 8;
  const visibleMessages = Math.floor(messageAreaHeight / 2);

  const addInsight = useCallback((type: Insight['type'], message: string) => {
    setStats(prev => ({ ...prev, insights: [...prev.insights.slice(-5), { type, message, timestamp: new Date() }] }));
  }, []);

  const addToolPreview = useCallback((tool: string, args: Record<string, any>): string => {
    const id = `preview-${Date.now()}`;
    setToolPreviews(prev => [...prev.slice(-3), { id, tool, args, status: 'running', timestamp: new Date() }]);
    return id;
  }, []);

  const updateToolPreview = useCallback((id: string, result?: string, diff?: string, error?: boolean) => {
    setToolPreviews(prev => prev.map(p => p.id === id ? { ...p, status: error ? 'error' : 'done', result: result || '', diff: diff || '' } : p));
  }, []);

  const clearToolPreviews = useCallback(() => setToolPreviews([]), []);

  const addStep = useCallback((description: string): number => {
    const id = Date.now();
    setStats(prev => ({ ...prev, steps: [...prev.steps.slice(-6), { id, description, status: 'running' }] }));
    return id;
  }, []);

  const updateStep = useCallback((id: number, status: Step['status'], result?: string) => {
    setStats(prev => ({ ...prev, steps: prev.steps.map(s => s.id === id ? { ...s, status, result: result || '' } : s) }));
  }, []);

  const generatePlan = useCallback(async (userPrompt: string): Promise<PlanStep[]> => {
    try {
      const response = await ollama.chat(model, [{ role: 'user', content: `Create a plan for: ${userPrompt.slice(0, 100)}. Respond with numbered steps only.` }], [], 1);
      const planText = (response as any).message || '';
      const steps: PlanStep[] = [];
      const lines = planText.split('\n').filter((l: string) => /^\d+\./.test(l.trim()));
      const baseId = Date.now();
      for (const line of lines.slice(0, 8)) {
        const match = line.match(/^\d+\.\s*(.+)/);
        if (match?.[1]) {
          steps.push({ id: baseId + steps.length, description: match[1].trim().slice(0, 50), status: 'pending' });
        }
      }
      return steps;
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
    ollama.listModels().then(models => { if (models?.length > 0 && model === 'llama3') setModel(models[0]?.name || 'llama3'); });
  }, [ollama, config, model]);

  useEffect(() => { config.history = messages; }, [messages, config]);
  useEffect(() => { ollama.getModelContextWindow(model).then(c => { setContextWindow(c); addInsight('info', `Context: ${(c / 1000).toFixed(0)}K`); }); }, [model, ollama, addInsight]);

  useInput((inputStr, key) => {
    if (pendingConfirmation) return;
    if (!showCommandList && !showModelSelector && !showFileSuggestions && key.ctrl && inputStr === 'b') { setShowSidebar(p => !p); return; }
    if (!showCommandList) return;
    if (key.upArrow) setSelectedCommandIndex(p => p > 0 ? p - 1 : COMMANDS.length - 1);
    else if (key.downArrow) setSelectedCommandIndex(p => p < COMMANDS.length - 1 ? p + 1 : 0);
    else if (key.return) { const selected = COMMANDS[selectedCommandIndex]; if (selected) setInput(selected.name + ' '); setShowCommandList(false); }
    else if (key.escape) setShowCommandList(false);
  });

  useInput((input, key) => {
    if (pendingConfirmation) return;
    if (!showModelSelector || availableModels.length === 0) return;
    const visibleModels = 8;
    if (key.upArrow) {
      setModelSelectorIndex(p => {
        const newIndex = p > 0 ? p - 1 : availableModels.length - 1;
        if (newIndex < modelScrollOffset) setModelScrollOffset(newIndex);
        return newIndex;
      });
    } else if (key.downArrow) {
      setModelSelectorIndex(p => {
        const newIndex = p < availableModels.length - 1 ? p + 1 : 0;
        if (newIndex >= modelScrollOffset + visibleModels) setModelScrollOffset(newIndex - visibleModels + 1);
        return newIndex;
      });
    } else if (key.return) {
      const selected = availableModels[modelSelectorIndex];
      if (selected) { setModel(selected); setMessages(p => [...p, { role: 'system', content: `✓ Switched to ${selected}` }]); addInsight('success', selected); }
      setShowModelSelector(false); setModelScrollOffset(0);
    } else if (key.escape) { setShowModelSelector(false); setModelScrollOffset(0); }
  });

  useInput((char) => {
    if (pendingConfirmation) return;
    if (showModelSelector) return;
    if (char === '@' && !showFileSuggestions && !showCommandList) {
      setInput(p => p + '@');
      setFileFilter('');
      getFiles().then(files => { setFileSuggestions(files); setShowFileSuggestions(true); setSelectedFileIndex(0); });
    }
  });

  useInput((input, key) => {
    if (pendingConfirmation) return;
    if (showModelSelector || showCommandList) return;
    if (!showFileSuggestions) return;
    
    const atIndex = input.lastIndexOf('@');
    const afterAt = atIndex >= 0 ? input.slice(atIndex + 1).toLowerCase() : '';
    
    if (key.upArrow) {
      setSelectedFileIndex(p => p > 0 ? p - 1 : fileSuggestions.length - 1);
    } else if (key.downArrow) {
      setSelectedFileIndex(p => p < fileSuggestions.length - 1 ? p + 1 : 0);
    } else if (key.return) {
      if (fileSuggestions[selectedFileIndex]) { 
        setInput(input.slice(0, atIndex) + fileSuggestions[selectedFileIndex] + ' '); 
      }
      setShowFileSuggestions(false);
      setFileFilter('');
    } else if (key.escape) { 
      setShowFileSuggestions(false); 
      setFileFilter('');
    } else if (key.tab && fileSuggestions.length > 0) {
      const selected = fileSuggestions[selectedFileIndex];
      if (selected) {
        setInput(input.slice(0, atIndex) + selected + ' ');
        setShowFileSuggestions(false);
        setFileFilter('');
      }
    }
  });

  useEffect(() => {
    if (showFileSuggestions) {
      const atIndex = input.lastIndexOf('@');
      if (atIndex >= 0) {
        const filter = input.slice(atIndex + 1).toLowerCase();
        setFileFilter(filter);
        setFileSuggestions(prev => {
          if (!filter) return prev;
          return prev.filter(f => f.toLowerCase().includes(filter));
        });
        setSelectedFileIndex(0);
      }
    }
  }, [input, showFileSuggestions]);

  useInput((input, key) => {
    if (showModelSelector || showFileSuggestions || showCommandList) return;
    if (pendingConfirmation) {
      if (key.return || input === 'y' || input === 'Y') {
        pendingConfirmation.resolve(true);
        setPendingConfirmation(null);
      } else if (key.escape || input === 'n' || input === 'N') {
        pendingConfirmation.resolve(false);
        setPendingConfirmation(null);
      }
      return;
    }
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
    } else if (key.escape) setShowCommandList(false);
  });

  useEffect(() => { config.model = model; }, [model, config]);

  const getDirContext = async (): Promise<string> => {
    try {
      const { stdout: tree } = await execPromise('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | head -50');
      return `Files:\n${tree.slice(0, 500)}`;
    } catch { return 'Unable to read directory'; }
  };

  const getFiles = async (): Promise<string[]> => {
    try {
      const { stdout } = await execPromise('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" -not -path "./.*" | head -30');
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

  const extractFileReferences = async (text: string): Promise<{ cleanText: string; filesContent: string }> => {
    const fileRegex = /@([^\s@]+)/g;
    const matches = [...text.matchAll(fileRegex)];
    if (matches.length === 0) return { cleanText: text, filesContent: '' };

    let filesContent = '';
    const cwd = process.cwd();
    for (const match of matches) {
      const filePath = match[1];
      if (!filePath) continue;
      try {
        const fullPath = path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
        const content = await readFile(fullPath, 'utf-8');
        filesContent += `\n\n--- File: ${filePath} ---\n${content}\n--- End: ${filePath} ---\n`;
      } catch {
        filesContent += `\n\n--- File: ${filePath} ---\n[File not found or unreadable]\n--- End: ${filePath} ---\n`;
      }
    }
    const cleanText = text.replace(fileRegex, '').trim();
    return { cleanText, filesContent };
  };

  const handleSubmit = async (value: string) => {
    if (!value) return;
    setCommandHistory(p => [...p, value]);
    setHistoryIndex(-1);
    if (value.startsWith('/')) {
      if (value === '/abort' && stats.isThinking) { abortRequested.current = true; addInsight('warning', 'Stopping...'); setInput(''); return; }
      handleCommand(value);
      setInput(''); setShowCommandList(false);
      return;
    }
    if (stats.isThinking) { setQueuedMessages(p => [...p, value]); addInsight('info', `Queued #${queuedMessages.length + 1}`); setInput(''); return; }
    
    const { cleanText, filesContent } = await extractFileReferences(value);
    const enhancedContent = filesContent ? `${cleanText}\n\n${filesContent}` : cleanText;
    const userMsg: Message = { role: 'user', content: enhancedContent };
    if (filesContent) {
      const fileCount = (value.match(/@([^\s@]+)/g) || []).length;
      addInsight('info', `Attached ${fileCount} file${fileCount > 1 ? 's' : ''}`);
    }
    setInput(''); setMessageOffset(0);
    setStats(p => ({ ...p, isThinking: true }));
    abortRequested.current = false;
    setCurrentThinking(''); setCurrentContent(''); setIsStreaming(true); clearPlan();
    const stepId = addStep(`Processing`);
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

        chatMessages.push({ role: 'assistant', content: responseText || 'Executing...', tool_calls: toolCalls });

        for (const toolCall of toolCalls) {
          if (abortRequested.current) break;
          toolsUsedTotal++;
          const toolName = toolCall.function.name, args = toolCall.function.arguments || {};
          if (planStepIndex < planSteps.length) updatePlanStep(planStepIndex, 'running');
          setStats(p => ({ ...p, currentJob: `${toolName}()` }));

          const previewId = addToolPreview(toolName, args);

          let toolResult: ToolResult;
          try { toolResult = await toolExecutor.execute(toolName, args); }
          catch (e: any) { toolResult = { tool: toolName, success: false, error: e.message }; }

          updateToolPreview(previewId, toolResult.result, toolResult.diff, !toolResult.success);

          if (toolResult.success) {
            if ((toolName === 'write' || toolName === 'edit' || toolName === 'patch') && args.filePath) {
              const sizeMatch = toolResult.result?.match(/\((\d+)\s*bytes\)/);
              trackModifiedFile(args.filePath, sizeMatch?.[1] ? parseInt(sizeMatch[1]) : 0);
              addInsight('success', `${toolName} → ${args.filePath}`);
            }
          } else addInsight('error', `${toolName}: ${toolResult.error}`);
          if (planStepIndex < planSteps.length) updatePlanStep(planStepIndex, toolResult.success ? 'done' : 'error');
          planStepIndex++;
          setStats(p => ({ ...p, currentJob: null }));
          chatMessages.push({ role: 'tool', content: toolResult.success ? toolResult.result || 'Done' : `Error: ${toolResult.error}`, tool_call_id: toolCall.id || `call_${toolsUsedTotal}`, diff: toolResult.diff });
        }
      }

      if (abortRequested.current) { addInsight('warning', 'Stopped'); chatMessages.push({ role: 'system', content: 'Stopped.' }); }
      for (let i = planStepIndex; i < planSteps.length; i++) updatePlanStep(i, 'done');
      setIsStreaming(false); setIsPlanning(false); setCurrentThinking('');
      const newHistoryEntries = chatMessages.slice(historyOriginalLength - 1);
      setMessages(p => [...p, ...newHistoryEntries]);
      setStats(p => ({ ...p, isThinking: false, toolsUsed: p.toolsUsed + toolsUsedTotal, promptTokens: promptTokensTotal, maxPromptTokens: Math.max(p.maxPromptTokens, promptTokensTotal) }));
      updateStep(stepId, 'done', `${toolsUsedTotal} tools`);
    } catch (e: any) {
      setIsStreaming(false); setIsPlanning(false); setCurrentThinking('');
      setMessages(p => [...p, userMsg, { role: 'assistant', content: `✗ Error: ${e.message}` }]);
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
        if (arg && AGENTS[arg]) { setAgentKey(arg); addInsight('success', `Agent: ${arg}`); }
        else setMessages(p => [...p, { role: 'system', content: `Agents: ${Object.keys(AGENTS).join(', ')}` }]);
        break;
      case '/clear':
        setMessages([]); setQueuedMessages([]); setIsProcessingQueue(false); setCommandHistory([]); setHistoryIndex(-1); setPlanSteps([]); setToolPreviews([]);
        setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
        config.clearHistory();
        break;
      case '/new':
        setMessages([]); setQueuedMessages([]); setIsProcessingQueue(false); setCommandHistory([]); setHistoryIndex(-1); setPlanSteps([]); setToolPreviews([]);
        setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
        config.clearHistory();
        addInsight('success', 'New session');
        break;
      case '/exit': case '/quit': exit(); break;
      case '/models':
        if (arg === 'list' || !arg) { ollama.listModels().then(models => { setAvailableModels(models.map((m: any) => m.name)); setShowModelSelector(true); setModelSelectorIndex(0); setModelScrollOffset(0); }); }
        else { setModel(arg); addInsight('success', `Model: ${arg}`); }
        break;
      case '/host':
        if (arg) { config.host = arg; addInsight('success', `Host: ${arg}`); }
        break;
      case '/compact':
        if (messages.length <= 2) { setMessages(p => [...p, { role: 'system', content: 'Not enough history' }]); break; }
        setMessages(p => [...p, { role: 'system', content: '⏳ Compacting...' }]);
        ollama.compactMessages(model, messages).then(compacted => {
          const before = messages.filter((m: Message) => m.role !== 'system').length;
          const after = (compacted as Message[]).filter((m: Message) => m.role !== 'system').length;
          setMessages(compacted as Message[]);
          setStats(p => ({ ...p, promptTokens: 0, maxPromptTokens: 0 }));
          addInsight('success', `${before}→${after} msgs`);
        }).catch((e: Error) => setMessages(p => [...p, { role: 'system', content: `✗ Failed: ${e.message}` }]));
        break;
      case '/help':
        setMessages(p => [...p, { role: 'system', content: HELP_TEXT }]);
        break;
      default: setMessages(p => [...p, { role: 'system', content: `Unknown: ${name}` }]);
    }
  };

  const totalTokens = stats.promptTokens + stats.evalTokens;
  const tokenPercent = Math.round((totalTokens / contextWindow) * 100);

  const displayedMessages = messages.slice(-(visibleMessages));
  
  const renderHeader = () => (
    <Box flexDirection="column" paddingX={1}>
      <Box flexDirection="row" alignItems="center" justifyContent="space-between">
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Text bold color={THEME.accent}>◆</Text>
          <Text bold color={THEME.accentBright}>TOONISE</Text>
          <Text color={THEME.textDim}>v0.1</Text>
        </Box>
        <Box flexDirection="row" alignItems="center" gap={2}>
          <Text color={THEME.textMuted}>{agent.name}</Text>
          <Text color={THEME.textDim}>|</Text>
          <Text color={THEME.info}>{model}</Text>
          <Text color={THEME.textDim}>|</Text>
          <Box flexDirection="row" alignItems="center">
            {stats.isThinking ? (
              <>
                <Text color={THEME.warning}><Spinner type="dots" /></Text>
                <Text color={THEME.warning}> thinking</Text>
              </>
            ) : (
              <Text color={THEME.success}>● ready</Text>
            )}
          </Box>
        </Box>
      </Box>
    </Box>
  );

  const renderStatusBar = () => (
    <Box flexDirection="row" alignItems="center" justifyContent="space-between" paddingX={1}>
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Text color={THEME.textDim}>Tokens:</Text>
        <Text color={tokenPercent > 80 ? THEME.error : tokenPercent > 50 ? THEME.warning : THEME.success}>
          {totalTokens.toLocaleString()}
        </Text>
        <Text color={THEME.textDim}>/</Text>
        <Text color={THEME.textMuted}>{(contextWindow / 1000).toFixed(0)}K</Text>
        <Text color={THEME.textDim}>[{tokenPercent}%]</Text>
        <Text color={THEME.textDim}>|</Text>
        <Text color={THEME.textDim}>Tools:</Text>
        <Text color={THEME.info}>{stats.toolsUsed}</Text>
        <Text color={THEME.textDim}>|</Text>
        <Text color={THEME.textDim}>Files:</Text>
        <Text color={THEME.highlight}>{stats.modifiedFiles.length}</Text>
      </Box>
      <Box flexDirection="row" alignItems="center" gap={1}>
        {stats.isThinking && stats.currentJob && (
          <Text color={THEME.warning}>◉ {stats.currentJob}</Text>
        )}
        {queuedMessages.length > 0 && !stats.isThinking && (
          <Text color={THEME.info}>⏳ {queuedMessages.length} queued</Text>
        )}
      </Box>
    </Box>
  );

  const renderMessage = (msg: Message, idx: number) => {
    const isUser = msg.role === 'user';
    const isSystem = msg.role === 'system';
    const isTool = msg.role === 'tool';
    const maxWidth = chatWidth - 4;
    const content = truncate(msg.content, maxWidth * 3);
    
    if (isTool) {
      return (
        <Box flexDirection="column" marginBottom={1} key={idx}>
          <Box paddingLeft={1}>
            <Text color={THEME.success} dimColor>  ✓ {truncate(content.replace(/\n/g, ' '), maxWidth - 4)}</Text>
          </Box>
        </Box>
      );
    }
    
    if (isSystem) {
      return (
        <Box flexDirection="column" marginBottom={1} key={idx}>
          <Box paddingLeft={1}>
            <Text color={THEME.textDim} dimColor>◆ {content}</Text>
          </Box>
        </Box>
      );
    }

    return (
      <Box flexDirection="column" marginBottom={1} key={idx}>
        <Box flexDirection="row" justifyContent={isUser ? 'flex-end' : 'flex-start'}>
          <Box 
            paddingLeft={isUser ? 0 : 1} 
            paddingRight={isUser ? 1 : 0}
          >
            {isUser ? (
              <Box flexDirection="column" alignItems="flex-end">
                <Text color={THEME.accentDim}>┌─</Text>
                <Text color={THEME.text}>{content}</Text>
              </Box>
            ) : (
              <Box flexDirection="column">
                <Text color={THEME.textDim}>└─</Text>
                <Text color={THEME.text}>{content}</Text>
              </Box>
            )}
          </Box>
        </Box>
      </Box>
    );
  };

  const renderSidebar = () => {
    if (!sidebarVisible) return null;
    
    return (
      <Box 
        width={SIDEBAR_WIDTH} 
        flexDirection="column" 
        paddingX={1}
        borderStyle="single"
        borderLeft
        borderColor={THEME.border}
      >
        <Box flexDirection="column" marginBottom={1}>
          <Text bold color={THEME.accent}>╴CONTEXT╴</Text>
          <Box flexDirection="row">
            <Text color={THEME.textDim}>{progressBar(tokenPercent, 20)}</Text>
          </Box>
          <Text color={THEME.textMuted}>{totalTokens.toLocaleString()} / {(contextWindow / 1000).toFixed(0)}K</Text>
        </Box>

        {showModelSelector ? (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold color={THEME.accent}>╴MODELS╴</Text>
            {availableModels.slice(modelScrollOffset, modelScrollOffset + 8).map((name, i) => {
              const actualIndex = modelScrollOffset + i;
              const isSelected = actualIndex === modelSelectorIndex;
              return (
                <Text key={actualIndex} color={isSelected ? THEME.accent : THEME.textMuted}>
                  {isSelected ? '▸' : ' '} {truncate(name, SIDEBAR_WIDTH - 4)}
                </Text>
              );
            })}
            {availableModels.length > 8 && (
              <Text color={THEME.textDim}>
                {modelScrollOffset > 0 ? '↑ ' : ''}{modelScrollOffset + 8 < availableModels.length ? '↓' : ''}
              </Text>
            )}
          </Box>
        ) : (
          <>
            {planSteps.length > 0 && (
              <Box flexDirection="column" marginBottom={1}>
                <Text bold color={THEME.accent}>╴PLAN╴</Text>
                {planSteps.slice(0, 5).map((step, i) => (
                  <Text key={step.id} color={getStatusColor(step.status)}>
                    {getStatusIcon(step.status)} {truncate(step.description, SIDEBAR_WIDTH - 4)}
                  </Text>
                ))}
              </Box>
            )}

            {toolPreviews.length > 0 && (
              <Box flexDirection="column" marginBottom={1}>
                <Text bold color={THEME.info}>╴TOOLS╴</Text>
                {toolPreviews.map((preview) => (
                  <Text key={preview.id} color={getStatusColor(preview.status)}>
                    {getStatusIcon(preview.status)} {preview.tool}
                  </Text>
                ))}
              </Box>
            )}

            {stats.insights.length > 0 && (
              <Box flexDirection="column" marginBottom={1}>
                <Text bold color={THEME.highlight}>╴INSIGHTS╴</Text>
                {stats.insights.slice(-3).map((insight, i) => (
                  <Text key={i} color={insight.type === 'success' ? THEME.success : insight.type === 'warning' ? THEME.warning : insight.type === 'error' ? THEME.error : THEME.info}>
                    {getStatusIcon(insight.type)} {truncate(insight.message, SIDEBAR_WIDTH - 4)}
                  </Text>
                ))}
              </Box>
            )}

            {stats.modifiedFiles.length > 0 && (
              <Box flexDirection="column">
                <Text bold color={THEME.success}>╴FILES╴</Text>
                {stats.modifiedFiles.slice(-4).map((file, i) => (
                  <Text key={i} color={THEME.textMuted}>
                    ◦ {truncate(file.path, SIDEBAR_WIDTH - 6)}
                  </Text>
                ))}
              </Box>
            )}
          </>
        )}
      </Box>
    );
  };

  const renderCommandList = () => (
    <Box 
      flexDirection="column" 
      borderStyle="round"
      borderColor={THEME.accent}
      paddingX={1}
      marginTop={1}
    >
      <Text bold color={THEME.accent}>Commands</Text>
      {COMMANDS.slice(0, 8).map((cmd, i) => (
        <Text key={i} color={i === selectedCommandIndex ? THEME.accent : THEME.textMuted}>
          {i === selectedCommandIndex ? '▸' : ' '} {cmd.name}
          <Text color={THEME.textDim}> - {cmd.desc}</Text>
        </Text>
      ))}
    </Box>
  );

  const renderFileSuggestions = () => (
    <Box 
      flexDirection="column" 
      borderStyle="round"
      borderColor={THEME.info}
      paddingX={1}
      marginTop={1}
    >
      <Text bold color={THEME.info}>Files {fileFilter ? `(filter: "${fileFilter}")` : ''}</Text>
      {fileSuggestions.length === 0 ? (
        <Text color={THEME.textDim}>No matches</Text>
      ) : (
        fileSuggestions.slice(0, 8).map((file, i) => (
          <Text key={i} color={i === selectedFileIndex ? THEME.accent : THEME.textMuted}>
            {i === selectedFileIndex ? '▸' : ' '} {truncate(file, chatWidth - 6)}
          </Text>
        ))
      )}
      <Text color={THEME.textDim}>↑↓ navigate • Tab complete • Enter select • Esc close</Text>
    </Box>
  );

  return (
    <Box 
      flexDirection="column" 
      height={terminalHeight}
      backgroundColor={THEME.bg}
    >
      <Box 
        borderBottom
        borderStyle="single"
        borderColor={THEME.border}
      >
        {renderHeader()}
      </Box>

      <Box 
        borderStyle="single"
        borderColor={THEME.border}
        flexGrow={1}
      >
        <Box flexDirection="column" width={chatWidth} paddingX={1}>
          <Box flexDirection="column" flexGrow={1} justifyContent="flex-end">
            {displayedMessages.map((msg, i) => renderMessage(msg, i))}
            
            {isStreaming && currentContent && (
              <Box flexDirection="column" marginBottom={1}>
                <Text color={THEME.accent}>└─ {truncate(currentContent.slice(-200), chatWidth - 4)}</Text>
              </Box>
            )}
          </Box>

          <Box flexDirection="column" marginTop={1}>
            {pendingConfirmation && (
              <Box 
                flexDirection="column" 
                borderStyle="round"
                borderColor={THEME.warning}
                paddingX={1}
                marginBottom={1}
              >
                <Text bold color={THEME.warning}>⚠ PRIVILEGED OPERATION</Text>
                <Text color={THEME.text}>Tool: {pendingConfirmation.tool}</Text>
                <Text color={THEME.textMuted}>{JSON.stringify(pendingConfirmation.args, null, 2)}</Text>
                <Box marginTop={1}>
                  <Text color={THEME.accent}>Confirm? [Y/n]</Text>
                </Box>
              </Box>
            )}
            <Box 
              flexDirection="row" 
              alignItems="center"
              borderStyle="round"
              borderColor={stats.isThinking ? THEME.warning : THEME.border}
            >
              <Text color={THEME.accent}>{stats.isThinking ? '◉' : '>'} </Text>
              <TextInput
                value={input}
                onChange={(val) => { 
                  setInput(val); 
                  if (val === '/') { 
                    setShowCommandList(true); 
                    setSelectedCommandIndex(0); 
                    setShowFileSuggestions(false);
                  } else if (!val.includes('@') && showFileSuggestions) {
                    setShowFileSuggestions(false);
                  } else {
                    setShowCommandList(false); 
                  }
                }}
                onSubmit={(val) => { 
                  setShowCommandList(false); 
                  setShowFileSuggestions(false); 
                  handleSubmit(val); 
                }}
                placeholder=""
              />
            </Box>
            
            {showCommandList && renderCommandList()}
            {showFileSuggestions && fileSuggestions.length > 0 && renderFileSuggestions()}
          </Box>
        </Box>
        
        {renderSidebar()}
      </Box>

      <Box 
        borderTop
        borderStyle="single"
        borderColor={THEME.border}
      >
        {renderStatusBar()}
      </Box>
    </Box>
  );
};