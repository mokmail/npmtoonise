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

const COMMANDS = [
  { name: '/agent', desc: ' [name] - Switch agent', extra: (agents: string[]) => agents.join(', ') },
  { name: '/abort', desc: ' - Stop current AI process' },
  { name: '/clear', desc: ' - Clear chat history' },
  { name: '/compact', desc: ' - Summarize & save tokens' },
  { name: '/new', desc: ' - Start new session' },
  { name: '/model', desc: ' [name] - Switch model (/model list to show)' },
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
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);
  const [planSteps, setPlanSteps] = useState<PlanStep[]>([]);
  const [isPlanning, setIsPlanning] = useState(false);
  const [showFileSuggestions, setShowFileSuggestions] = useState(false);
  const [fileSuggestions, setFileSuggestions] = useState<string[]>([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [scrollOffset, setScrollOffset] = useState(0);
  const abortRequested = React.useRef(false);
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
    const id = Date.now() + Math.floor(Math.random() * 1000);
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

  const generatePlan = useCallback(async (userPrompt: string): Promise<PlanStep[]> => {
    const isArchitectureRequest = /architect|design|plan|structure|diagram|framework|organization|components|modules/i.test(userPrompt);
    
    let planPromptContent: string;
    if (isArchitectureRequest) {
      const archPrompt = [
        'Analyze this request and create a step-by-step execution plan for code architecture.',
        '',
        'Request: "' + userPrompt + '"',
        '',
        'Create:',
        '1. A numbered list of implementation steps (max 10 steps)',
        '2. A Mermaid flowchart diagram showing the architecture',
        '',
        'Steps format:',
        '1. [action description]',
        '2. [action description]',
        '...',
        '',
        'Mermaid format (use a separate code block with ```mermaid):',
        '```mermaid',
        'flowchart TD',
        '    %% architecture components',
        '```'
      ].join('\n');
      planPromptContent = archPrompt;
    } else {
      planPromptContent = [
        'Analyze this request and create a step-by-step execution plan.',
        'Break it down into concrete actions.',
        '',
        'Request: "' + userPrompt + '"',
        '',
        'Respond with ONLY a numbered list of steps, one per line.',
        'Each step should be a concise action description (max 60 characters).',
        'Format:',
        '1. [action description]',
        '2. [action description]',
        '...'
      ].join('\n');
    }

    const planPrompt: Message = {
      role: 'user',
      content: planPromptContent,
    };

    try {
      // Pass empty tools to avoid 500 errors in cloud proxies
      const response = await ollama.chat(model, [planPrompt], [], 1);
      const planText = (response as any).message || '';
      
      const steps: PlanStep[] = [];
      const lines = planText.split('\n').filter((l: string) => /^\d+\./.test(l.trim()));
      const baseId = Date.now();
      
      for (const line of lines) {
        const match = line.match(/^\d+\.\s*(.+)/);
        if (match && match[1]) {
          steps.push({
            id: baseId + steps.length + 1,
            description: match[1].trim().slice(0, 60),
            status: 'pending',
          });
        }
      }

      // Check if we need to create a mermaid diagram
      if (isArchitectureRequest) {
        const mermaidMatch = planText.match(/```mermaid([\s\S]*?)```/);
        if (mermaidMatch && mermaidMatch[1]) {
          const mermaidContent = mermaidMatch[1].trim();
          const timestamp = baseId;
          const filename = "architecture-" + timestamp + ".mmd";
          
          const fileContent = "%% Architecture Plan - " + new Date().toISOString().split('T')[0] + "\n%% Request: " + userPrompt.slice(0, 100) + "\n\n" + mermaidContent;

          steps.unshift({
            id: timestamp,
            description: "Create architecture diagram",
            status: "pending",
          });

          // Write the file immediately
          try {
            const fs = require('fs');
            const dir = './diagrams';
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(dir + "/" + filename, fileContent, 'utf-8');
            const firstStep = steps[0];
            if (firstStep) {
              firstStep.status = "done";
            }
            addInsight('success', "Created " + dir + "/" + filename);
          } catch (writeErr) {
            console.error('Failed to write mermaid file:', writeErr);
          }
        }
      }
      
      return steps.slice(0, 10);
    } catch (error) {
      return [{
        id: Date.now() + Math.floor(Math.random() * 1000),
        description: 'Process request',
        status: 'pending',
      }];
    }
  }, [ollama, model, addInsight]);

  const updatePlanStep = useCallback((index: number, status: PlanStep['status']) => {
    setPlanSteps(prev => prev.map((s, i) => i === index ? { ...s, status } : s));
  }, []);

  const clearPlan = useCallback(() => {
    setPlanSteps([]);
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

  // Handle command navigation
  useInput((inputStr, key) => {
    if (!showCommandList) return;

    if (key.upArrow) {
      setSelectedCommandIndex(prev => (prev > 0 ? prev - 1 : COMMANDS.length - 1));
    } else if (key.downArrow) {
      setSelectedCommandIndex(prev => (prev < COMMANDS.length - 1 ? prev + 1 : 0));
    } else if (key.return) {
      const selected = COMMANDS[selectedCommandIndex];
      if (selected) {
        setInput(selected.name + ' ');
      }
      setShowCommandList(false);
    } else if (key.escape) {
      setShowCommandList(false);
    }
  });

  // Handle model selector navigation
  useInput((input, key) => {
    if (!showModelSelector || availableModels.length === 0) return;

    if (key.upArrow) {
      setModelSelectorIndex(prev => (prev > 0 ? prev - 1 : availableModels.length - 1));
    } else if (key.downArrow) {
      setModelSelectorIndex(prev => (prev < availableModels.length - 1 ? prev + 1 : 0));
    } else if (key.return) {
      const selected = availableModels[modelSelectorIndex];
      if (selected) {
        setModel(selected);
        setMessages(prev => [...prev, { role: 'system', content: `Switched to model: ${selected}` }]);
        addInsight('info', `Model: ${selected}`);
      }
      setShowModelSelector(false);
    } else if (key.escape) {
      setShowModelSelector(false);
    }
  });

  // Handle @ key to trigger file suggestions
  useInput((char, key) => {
    if (showModelSelector) return;

    // Only handle @ when not in file suggestions mode
    if (char === '@' && !showFileSuggestions && !showCommandList) {
      setInput(prev => prev + '@');
      getFiles().then(files => {
        setFileSuggestions(files);
        setShowFileSuggestions(true);
        setSelectedFileIndex(0);
      });
    }
  });

  // Handle file suggestion navigation
  useInput((input, key) => {
    if (!showFileSuggestions) return;

    if (key.upArrow) {
      setSelectedFileIndex(prev => prev > 0 ? prev - 1 : fileSuggestions.length - 1);
    } else if (key.downArrow) {
      setSelectedFileIndex(prev => prev < fileSuggestions.length - 1 ? prev + 1 : 0);
    } else if (key.return) {
      if (fileSuggestions[selectedFileIndex]) {
        const atIndex = input.lastIndexOf('@');
        const newInput = input.slice(0, atIndex) + fileSuggestions[selectedFileIndex] + ' ';
        setInput(newInput);
      }
      setShowFileSuggestions(false);
    } else if (key.escape) {
      setShowFileSuggestions(false);
    }
  });

  // Handle command history navigation with up/down arrows
  useInput((input, key) => {
    if (showModelSelector || showFileSuggestions || showCommandList) return;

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
    } else if (key.pageUp) {
      setScrollOffset(prev => Math.min(prev + 1, Math.max(0, messages.length - 3)));
    } else if (key.pageDown) {
      setScrollOffset(prev => Math.max(prev - 1, 0));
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

  const getFiles = async (): Promise<string[]> => {
    try {
      const { stdout } = await execPromise('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" -not -path "./.*" | head -50');
      return stdout.split('\n').filter(f => f.length > 0).map(f => f.replace(/^\.\//, ''));
    } catch {
      return [];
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
        if ((toolName === 'write' || toolName === 'edit' || toolName === 'patch') && args.filePath) {
          const sizeMatch = result.result?.match(/\((\d+)\s*bytes\)/);
          const size = sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0;
          trackModifiedFile(args.filePath, size);
          addInsight('success', `${toolName === 'write' ? 'Wrote' : toolName === 'edit' ? 'Edited' : 'Patched'} ${args.filePath}`);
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
      if (value === '/abort' && stats.isThinking) {
        abortRequested.current = true;
        addInsight('warning', 'Aborting process...');
        setInput('');
        return;
      }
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
    setInput('');
    setScrollOffset(0);
    setStats(prev => ({ ...prev, isThinking: true }));
    abortRequested.current = false;
    setCurrentThinking('');
    setCurrentContent('');
    setIsStreaming(true);
    clearPlan();

    const stepId = addStep(`Processing: ${value.slice(0, 40)}...`);

    try {
      // Generate plan first (without tools to avoid 500 errors)
      setIsPlanning(true);
      const plan = await generatePlan(value);
      if (abortRequested.current) throw new Error('Aborted by user');
      setPlanSteps(plan);
      setIsPlanning(false);

      const dirContext = await getDirContext();
      
      const systemMessage: Message = { 
        role: 'system', 
        content: `${agent.systemPrompt}\n\n${dirContext}` 
      };

      // Construct a clean message history for the AI
      const chatMessages: any[] = [systemMessage, ...messages, userMsg];
      const historyOriginalLength = chatMessages.length;
      
      let toolsUsedTotal = 0;
      let promptTokensTotal = 0;
      let evalTokensTotal = 0;
      let iteration = 0;
      const maxIterations = 10;
      let planStepIndex = 0;

      while (iteration < maxIterations) {
        if (abortRequested.current) break;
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
          if (abortRequested.current) break;
          if (chunk.content) {
            responseText += chunk.content;
            setCurrentContent(responseText);
          }
          if (chunk.thinking) {
            thinkingText = chunk.thinking;
            setCurrentThinking(thinkingText);
          }
          if (chunk.toolCalls?.length) {
            pendingToolCalls = chunk.toolCalls;
          }
          if (chunk.done) {
            iterationPromptTokens = chunk.promptTokens || 0;
            iterationEvalTokens = chunk.evalTokens || 0;
            promptTokensTotal = iterationPromptTokens; 
            evalTokensTotal += iterationEvalTokens;

            setStats(prev => ({
              ...prev,
              promptTokens: iterationPromptTokens,
              evalTokens: prev.evalTokens + iterationEvalTokens,
              maxPromptTokens: Math.max(prev.maxPromptTokens, iterationPromptTokens),
            }));
          }
        }

        if (abortRequested.current) break;

        const toolCalls = pendingToolCalls;
        if (!toolCalls || toolCalls.length === 0) {
          if (responseText) {
            chatMessages.push({ role: 'assistant', content: responseText });
          }
          break;
        }

        // Assistant message with tool calls MUST be in history for Turn 2 to work
        chatMessages.push({ 
          role: 'assistant', 
          content: responseText || 'Executing tools...', // Some backends require content
          tool_calls: toolCalls,
        });

        // Execute tool calls
        for (const toolCall of toolCalls) {
          if (abortRequested.current) break;
          toolsUsedTotal++;
          const toolName = toolCall.function.name;
          const args = toolCall.function.arguments || {};

          if (planStepIndex < planSteps.length) {
            updatePlanStep(planStepIndex, 'running');
          }

          setStats(prev => ({ ...prev, currentJob: `${toolName}()` }));
          setCurrentContent(prev => prev + `\n[Calling ${toolName}...]`);

          let toolResult: ToolResult;
          try {
            toolResult = await toolExecutor.execute(toolName, args);
          } catch (error: any) {
            toolResult = { tool: toolName, success: false, error: error.message };
          }

          if (toolResult.success) {
            if ((toolName === 'write' || toolName === 'edit' || toolName === 'patch') && args.filePath) {
              const sizeMatch = toolResult.result?.match(/\((\d+)\s*bytes\)/);
              const size = sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0;
              trackModifiedFile(args.filePath, size);
              addInsight('success', `${toolName === 'write' ? 'Wrote' : toolName === 'edit' ? 'Edited' : 'Patched'} ${args.filePath}`);
            } else if (toolName === 'bash') {
              addInsight('info', `Bash completed`);
            }
          } else {
            addInsight('error', `${toolName}: ${toolResult.error}`);
          }

          if (planStepIndex < planSteps.length) {
            updatePlanStep(planStepIndex, toolResult.success ? 'done' : 'error');
          }
          planStepIndex++;

          setStats(prev => ({ ...prev, currentJob: null }));
          setCurrentContent(prev => prev.replace(`\n[Calling ${toolName}...]`, ''));

          chatMessages.push({
            role: 'tool',
            content: toolResult.success ? toolResult.result || 'Done' : `Error: ${toolResult.error}`,
            tool_call_id: toolCall.id || `call_${Date.now()}_${toolsUsedTotal}`,
            diff: toolResult.diff,
          });
        }
      }

      if (abortRequested.current) {
        addInsight('warning', 'Process aborted by user');
        chatMessages.push({ role: 'system', content: 'Process aborted.' });
      }

      for (let i = planStepIndex; i < planSteps.length; i++) {
        updatePlanStep(i, 'done');
      }

      setIsStreaming(false);
      setIsPlanning(false);
      setCurrentThinking('');

      // FINALLY update the visible state with the whole interaction block
      const newHistoryEntries = chatMessages.slice(historyOriginalLength - 1); // Start from userMsg
      setMessages(prev => [...prev, ...newHistoryEntries]);

      setStats(prev => ({
        ...prev,
        isThinking: false,
        toolsUsed: prev.toolsUsed + toolsUsedTotal,
        promptTokens: promptTokensTotal, 
        evalTokens: prev.evalTokens,
        maxPromptTokens: Math.max(prev.maxPromptTokens, promptTokensTotal),
      }));

      updateStep(stepId, 'done', `${toolsUsedTotal} tools used`);

    } catch (error: any) {
      setIsStreaming(false);
      setIsPlanning(false);
      setCurrentThinking('');
      setMessages(prev => [...prev, userMsg, { role: 'assistant', content: `Error: ${error.message}` }]);
      setStats(prev => ({ ...prev, isThinking: false }));
      updateStep(stepId, 'error', error.message);
      addInsight('error', error.message);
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
        setPlanSteps([]);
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
        setPlanSteps([]);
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
      {/* Left Sidebar */}
      <Box flexDirection="column" width={35} marginRight={1} flexShrink={0}>
        <Box borderStyle="round" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box flexDirection="row" justifyContent="center">
            <Box width={6} height={1} backgroundColor="blue" />
            <Box width={6} height={1} backgroundColor="white" />
            <Box width={6} height={1} backgroundColor="cyan" />
          </Box>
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
            <Text color="cyan">{TOOLS.length}</Text>
          </Box>
        </Box>

        <Box borderStyle="single" borderColor="cyan" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="cyan">
            <Text color="black" bold>Context</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Tokens: </Text>
            <Text color="cyan">{totalTokens}</Text>
            <Text color="gray"> / {(contextWindow / 1000).toFixed(0)}K</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color={tokenPercent > 80 ? 'red' : tokenPercent > 50 ? 'yellow' : 'cyan'} bold>
              {tokenPercent}% used
            </Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Box width={18} height={1} borderStyle="round" borderColor="gray">
              <Box width={Math.max(1, Math.round(tokenPercent / 5))} height={1} backgroundColor={tokenPercent > 80 ? 'red' : tokenPercent > 50 ? 'yellow' : 'cyan'} />
            </Box>
          </Box>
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
            stats.insights.slice(-4).reverse().map((insight) => (
              <Box key={insight.timestamp.getTime()} paddingX={1} paddingY={0}>
                {insight.type === 'success' && <Text color="green">● </Text>}
                {insight.type === 'warning' && <Text color="yellow">● </Text>}
                {insight.type === 'error' && <Text color="red">● </Text>}
                {insight.type === 'info' && <Text color="blue">● </Text>}
                <Text color="white">{insight.message.slice(0, 30)}{insight.message.length > 30 ? '...' : ''}</Text>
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
            <Text color="gray"> | Steps: </Text>
            <Text color="white">{stats.steps.length}</Text>
          </Box>
          <Box paddingX={1} paddingY={0}>
            <Text color="gray">Files: </Text>
            <Text color="cyan">{stats.modifiedFiles.length}</Text>
            <Text color="gray"> | Queue: </Text>
            <Text color="cyan">{queuedMessages.length}</Text>
          </Box>
        </Box>
      </Box>

      {/* Center Chat Area */}
      <Box flexDirection="column" flexGrow={1} borderStyle="single" borderColor="blue">
        <Box justifyContent="space-between" marginBottom={1} flexShrink={0}>
          <Text color="cyan" bold>Chat</Text>
          <Box flexDirection="row">
            {!stats.isThinking && !isProcessingQueue && <Text color="green">● </Text>}
            <Text color={stats.isThinking ? 'cyan' : 'gray'}>
              {stats.isThinking ? 'Processing...' : isProcessingQueue ? 'Queue...' : 'Ready'}
              {queuedMessages.length > 0 && !stats.isThinking ? ` (${queuedMessages.length} queued)` : ''}
            </Text>
          </Box>
        </Box>

        <Box flexDirection="column" marginBottom={1} flexGrow={1} overflow="hidden">
          {scrollOffset > 0 && (
            <Box paddingX={1} backgroundColor="blue" marginBottom={0.5}>
              <Text color="white" bold>▲ {scrollOffset} messages below visible ▲</Text>
            </Box>
          )}

          {(() => {
            const availableLines = terminalHeight - 14; // Approximate space for chat
            let currentLines = 0;
            const messagesToRender: Message[] = [];
            
            // Iterate backwards from the scroll point to fill the available space
            const baseMessages = messages.slice(0, messages.length - scrollOffset);
            for (let i = baseMessages.length - 1; i >= 0; i--) {
              const msg = baseMessages[i];
              if (!msg) continue;

              // Estimate lines: header(2) + diff(if exists, max 17) + content(if exists, max 8)
              let estimatedLines = 2;
              if (msg.diff) estimatedLines += 17;
              if (msg.content.includes('\n')) estimatedLines += 8;
              else if (msg.content.length > 80) estimatedLines += Math.ceil(msg.content.length / 80);

              if (currentLines + estimatedLines > availableLines && messagesToRender.length > 0) {
                break;
              }
              
              currentLines += estimatedLines;
              messagesToRender.unshift(msg);
            }

            return messagesToRender.map((msg, index) => (
              <Box key={index} marginBottom={0.5} flexShrink={0}>
                <Box flexDirection="column">
                  <Box flexDirection="row">
                    <Text color={msg.role === 'user' ? 'blue' : msg.role === 'system' ? 'gray' : msg.role === 'tool' ? 'green' : 'cyan'} bold>
                      {msg.role === 'user' ? '› ' : msg.role === 'system' ? 'ℹ ' : msg.role === 'tool' ? '🔧 ' : '🤖 '}
                    </Text>
                    <Text color={msg.role === 'system' ? 'gray' : 'white'}>
                      {(msg.content.split('\n')[0] || '').slice(0, 80)}
                      {(msg.content.split('\n')[0] || '').length > 80 ? '...' : ''}
                    </Text>
                  </Box>
                  {msg.diff && (
                    <Box paddingLeft={2}>
                      <DiffText diff={msg.diff} />
                    </Box>
                  )}
                  {msg.content.includes('\n') && (
                    <Box paddingLeft={2}>
                      <MultiLineText text={msg.content} color={msg.role === 'system' ? 'gray' : 'white'} />
                    </Box>
                  )}
                </Box>
              </Box>
            ));
          })()}

          {isStreaming && currentContent && (
            <Box marginBottom={0.5} flexShrink={0}>
              <MultiLineText text={currentContent} color="white" />
              <Text color="gray">▌</Text>
            </Box>
          )}

          {isStreaming && currentThinking && (
            <Box marginBottom={0.5} flexShrink={0} flexDirection="column" paddingLeft={2}>
              <Box flexDirection="row" alignItems="flex-start">
                <Text color="blue" bold>? </Text>
                <Text color="blue" italic>
                  {currentThinking}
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
                if (val === '/') {
                  setShowCommandList(true);
                  setSelectedCommandIndex(0);
                } else {
                  setShowCommandList(false);
                }
              }}
              onSubmit={(val) => {
                setShowCommandList(false);
                setShowFileSuggestions(false);
                handleSubmit(val);
              }}
              placeholder="Ask the agent... (@ for files)"
            />
          </Box>
        </Box>

        {showCommandList && (
          <Box flexDirection="column" borderStyle="single" borderColor="cyan" marginTop={1}>
            <Box paddingX={1} paddingY={0} backgroundColor="cyan">
              <Text color="black" bold>Commands (↑↓ Enter)</Text>
            </Box>
            {COMMANDS.map((cmd, i) => (
              <Box key={i} paddingX={1} paddingY={0}>
                {i === selectedCommandIndex ? (
                  <>
                    <Text color="cyan" bold>❯ </Text>
                    <Text color="blue" bold>{cmd.name}</Text>
                    <Text color="gray">{cmd.desc}</Text>
                    {cmd.extra && <Text color="white"> {cmd.extra(Object.keys(AGENTS))}</Text>}
                  </>
                ) : (
                  <>
                    <Text color="gray">  </Text>
                    <Text color="blue">{cmd.name}</Text>
                    <Text color="gray">{cmd.desc}</Text>
                    {cmd.extra && <Text color="white"> {cmd.extra(Object.keys(AGENTS))}</Text>}
                  </>
                )}
              </Box>
            ))}
          </Box>
        )}

        {showFileSuggestions && fileSuggestions.length > 0 && (
          <Box flexDirection="column" borderStyle="single" borderColor="cyan" marginTop={1}>
            <Box paddingX={1} paddingY={0} backgroundColor="cyan">
              <Text color="black" bold>Files (↑↓ Enter)</Text>
            </Box>
            {fileSuggestions.slice(0, 8).map((file, i) => (
              <Box key={i} paddingX={1} paddingY={0}>
                {i === selectedFileIndex ? (
                  <>
                    <Text color="cyan" bold>❯ </Text>
                    <Text color="white" bold>{file}</Text>
                  </>
                ) : (
                  <>
                    <Text color="gray">  </Text>
                    <Text color="white">{file}</Text>
                  </>
                )}
              </Box>
            ))}
          </Box>
        )}
      </Box>

      {/* Right Sidebar - Plan */}
      <Box flexDirection="column" width={35} marginLeft={1} flexShrink={0}>
        <Box borderStyle="single" borderColor="blue" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="blue">
            <Text color="white" bold>Plan</Text>
          </Box>
          {isPlanning ? (
            <Box paddingX={1} paddingY={0}>
              <Spinner type="dots" />
              <Text color="gray"> Generating...</Text>
            </Box>
          ) : planSteps.length === 0 ? (
            <Box paddingX={1} paddingY={0}>
              <Text color="gray" italic>No active plan</Text>
            </Box>
          ) : (
            planSteps.map((step, i) => (
              <Box key={step.id} paddingX={1} paddingY={0}>
                {step.status === 'pending' && <Text color="gray">○ </Text>}
                {step.status === 'running' && <Spinner type="dots" />}
                {step.status === 'done' && <Text color="green">● </Text>}
                {step.status === 'error' && <Text color="red">✗ </Text>}
                <Text color={step.status === 'done' ? 'gray' : 'white'}>{step.description}</Text>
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

        <Box borderStyle="single" borderColor="blue" flexDirection="column" marginBottom={1} flexShrink={0}>
          <Box paddingX={1} paddingY={0} backgroundColor="blue">
            <Text color="white" bold>Files ({stats.modifiedFiles.length})</Text>
          </Box>
          {stats.modifiedFiles.length === 0 ? (
            <Box paddingX={1} paddingY={0}>
              <Text color="gray" italic>No files modified</Text>
            </Box>
          ) : (
            stats.modifiedFiles.slice(-4).reverse().map((file) => (
              <Box key={file.path + file.timestamp.getTime()} paddingX={1} paddingY={0}>
                <Text color="cyan">+ </Text>
                <Text color="white">{file.path.split('/').pop()}</Text>
                <Text color="gray"> ({formatBytes(file.size)})</Text>
              </Box>
            ))
          )}
        </Box>

        {showModelSelector && (
          <Box flexDirection="column" borderStyle="single" borderColor="cyan">
            <Box paddingX={1} paddingY={0} backgroundColor="cyan">
              <Text color="black" bold>Select Model (↑↓ Enter) </Text>
              <Text color="gray">| Esc Cancel</Text>
            </Box>
            {availableModels.length === 0 ? (
              <Box paddingX={1} paddingY={0}>
                <Spinner type="dots" />
                <Text color="gray"> Loading...</Text>
              </Box>
            ) : (
              (() => {
                // Show a window of 10 models around the current selection
                const total = availableModels.length;
                let start = Math.max(0, modelSelectorIndex - 5);
                let end = Math.min(total, start + 10);
                if (end - start < 10 && start > 0) {
                  start = Math.max(0, end - 10);
                }
                
                return (
                  <>
                    {start > 0 && <Box paddingX={1}><Text color="gray">... ({start} more above)</Text></Box>}
                    {availableModels.slice(start, end).map((name, i) => {
                      const actualIdx = start + i;
                      return (
                        <Box key={actualIdx} paddingX={1} paddingY={0}>
                          {actualIdx === modelSelectorIndex ? (
                            <>
                              <Text color="cyan" bold>❯ </Text>
                              <Text color="white" bold>{name}</Text>
                            </>
                          ) : (
                            <>
                              <Text color="gray">  </Text>
                              <Text color="white">{name}</Text>
                            </>
                          )}
                        </Box>
                      );
                    })}
                    {end < total && <Box paddingX={1}><Text color="gray">... ({total - end} more below)</Text></Box>}
                  </>
                );
              })()
            )}
          </Box>
        )}
      </Box>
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

function DiffText({ diff }: { diff: string }) {
  const allLines = diff.split('\n').slice(4); // Skip standard patch headers
  const maxDiffLines = 15;
  const lines = allLines.length > maxDiffLines 
    ? [...allLines.slice(0, 10), `... (${allLines.length - 15} lines omitted) ...`, ...allLines.slice(-5)]
    : allLines;

  return (
    <Box flexDirection="column" marginY={1} paddingX={1} borderStyle="single" borderColor="gray">
      {lines.map((line, i) => {
        let color = 'white';
        if (line.startsWith('+')) color = 'green';
        else if (line.startsWith('-')) color = 'red';
        else if (line.startsWith('@')) color = 'cyan';
        
        return (
          <Box key={i}>
            <Text color={color}>{line}</Text>
          </Box>
        );
      })}
    </Box>
  );
}
