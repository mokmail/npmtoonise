var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/services/ToolRegistry.ts
var ToolRegistry_exports = {};
__export(ToolRegistry_exports, {
  TOOLS: () => TOOLS,
  ToolExecutor: () => ToolExecutor,
  formatToolsForPrompt: () => formatToolsForPrompt
});
import fs from "fs/promises";
import path from "path";
import { exec } from "child_process";
import { promisify } from "util";
import "ollama";
function formatToolsForPrompt() {
  return TOOLS.map((t) => {
    const props = Object.entries(t.inputSchema.properties).map(([name, info]) => `    - ${name}: ${info.description}`).join("\n");
    const required = t.inputSchema.required?.join(", ") || "none";
    return `${t.name}(${required})
${t.description}
${props}`;
  }).join("\n\n");
}
var execPromise, TOOLS, ToolExecutor;
var init_ToolRegistry = __esm({
  "src/services/ToolRegistry.ts"() {
    "use strict";
    execPromise = promisify(exec);
    TOOLS = [
      {
        name: "read",
        description: "Read file contents from the local filesystem. Supports line ranges for large files.",
        inputSchema: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Absolute path to the file to read" },
            offset: { type: "number", description: "Line number to start reading from (1-indexed)", minimum: 1 },
            limit: { type: "number", description: "Maximum number of lines to read" }
          },
          required: ["filePath"]
        }
      },
      {
        name: "write",
        description: "Create a new file or overwrite an existing file with content.",
        inputSchema: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Absolute path to the file to write" },
            content: { type: "string", description: "Content to write to the file" }
          },
          required: ["filePath", "content"]
        }
      },
      {
        name: "edit",
        description: "Modify an existing file using string replacement. Can replace all occurrences or a specific one.",
        inputSchema: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Absolute path to the file to edit" },
            oldString: { type: "string", description: "Exact string to find" },
            newString: { type: "string", description: "Replacement string" },
            replaceAll: { type: "boolean", description: "If true, replace all occurrences. If false, replace only the first one." }
          },
          required: ["filePath", "oldString", "newString"]
        }
      },
      {
        name: "patch",
        description: "Apply a unified diff patch to a file.",
        inputSchema: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Absolute path to the file to patch" },
            patch: { type: "string", description: "Unified diff content" }
          },
          required: ["filePath", "patch"]
        }
      },
      {
        name: "search",
        description: "Perform a comprehensive search for a pattern in the codebase.",
        inputSchema: {
          type: "object",
          properties: {
            pattern: { type: "string", description: "Pattern to search for" },
            type: { type: "string", enum: ["regex", "text"], description: "Type of search" }
          },
          required: ["pattern"]
        }
      },
      {
        name: "bash",
        description: "Execute shell commands in the project environment.",
        inputSchema: {
          type: "object",
          properties: {
            command: { type: "string", description: "Shell command to execute" },
            timeout: { type: "number", description: "Timeout in milliseconds (default: 120000)" }
          },
          required: ["command"]
        }
      },
      {
        name: "grep",
        description: "Search file contents using regular expressions.",
        inputSchema: {
          type: "object",
          properties: {
            pattern: { type: "string", description: "Regex pattern to search for" },
            path: { type: "string", description: "Directory to search in (defaults to current directory)" },
            include: { type: "string", description: 'File pattern to include (e.g., "*.ts")' }
          },
          required: ["pattern"]
        }
      },
      {
        name: "glob",
        description: "Find files by pattern matching.",
        inputSchema: {
          type: "object",
          properties: {
            pattern: { type: "string", description: 'Glob pattern (e.g., "**/*.ts")' },
            path: { type: "string", description: "Base directory to search from" }
          },
          required: ["pattern"]
        }
      },
      {
        name: "list",
        description: "List files and directories.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "Directory path to list (defaults to current directory)" },
            all: { type: "boolean", description: "Show hidden files" }
          }
        }
      },
      {
        name: "websearch",
        description: "Search the web for information. Returns relevant web results.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Search query to look up on the web" },
            maxResults: { type: "number", description: "Maximum number of results to return (default: 5)" }
          },
          required: ["query"]
        }
      },
      {
        name: "webfetch",
        description: "Fetch and read content from a URL.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string", description: "URL to fetch content from" }
          },
          required: ["url"]
        }
      }
    ];
    ToolExecutor = class {
      cwd;
      constructor(cwd = process.cwd()) {
        this.cwd = cwd;
      }
      setCwd(cwd) {
        this.cwd = cwd;
      }
      async execute(toolName, args) {
        try {
          switch (toolName) {
            case "read":
              return await this.read(args.filePath, args.offset, args.limit);
            case "write":
              return await this.write(args.filePath, args.content);
            case "edit":
              return await this.edit(args.filePath, args.oldString, args.newString, args.replaceAll);
            case "patch":
              return await this.patch(args.filePath, args.patch);
            case "search":
              return await this.search(args.pattern, args.type);
            case "bash":
              return await this.bash(args.command, args.timeout);
            case "grep":
              return await this.grep(args.pattern, args.path, args.include);
            case "glob":
              return await this.glob(args.pattern, args.path);
            case "list":
              return await this.list(args.path, args.all);
            case "websearch":
              return await this.websearch(args.query, args.maxResults);
            case "webfetch":
              return await this.webfetch(args.url);
            default:
              return { tool: toolName, success: false, error: `Unknown tool: ${toolName}` };
          }
        } catch (error) {
          return { tool: toolName, success: false, error: error.message };
        }
      }
      async read(filePath, offset, limit) {
        try {
          let content = await fs.readFile(filePath, "utf8");
          const lines = content.split("\n");
          if (offset !== void 0 || limit !== void 0) {
            const start = (offset || 1) - 1;
            const end = limit !== void 0 ? start + limit : lines.length;
            content = lines.slice(start, end).join("\n");
          }
          return { tool: "read", success: true, result: content };
        } catch (error) {
          return { tool: "read", success: false, error: error.message };
        }
      }
      async write(filePath, content) {
        try {
          const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
          const dir = path.dirname(absolutePath);
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(absolutePath, content, "utf8");
          const stats = await fs.stat(absolutePath);
          return { tool: "write", success: true, result: `Wrote ${absolutePath} (${stats.size} bytes)` };
        } catch (error) {
          return { tool: "write", success: false, error: error.message };
        }
      }
      async edit(filePath, oldString, newString, replaceAll = false) {
        try {
          const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
          const content = await fs.readFile(absolutePath, "utf8");
          if (!content.includes(oldString)) {
            return { tool: "edit", success: false, error: `oldString not found in file` };
          }
          const newContent = replaceAll ? content.split(oldString).join(newString) : content.replace(oldString, newString);
          await fs.writeFile(absolutePath, newContent, "utf8");
          const stats = await fs.stat(absolutePath);
          return { tool: "edit", success: true, result: `Edited ${absolutePath} (${stats.size} bytes)` };
        } catch (error) {
          return { tool: "edit", success: false, error: error.message };
        }
      }
      async patch(filePath, patchContent) {
        try {
          const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
          const patchFile = `${absolutePath}.patch`;
          await fs.writeFile(patchFile, patchContent, "utf8");
          try {
            const { stdout, stderr } = await execPromise(`patch "${absolutePath}" "${patchFile}"`);
            await fs.unlink(patchFile);
            const stats = await fs.stat(absolutePath);
            return { tool: "patch", success: true, result: (stdout || stderr || "Patch applied") + ` (${stats.size} bytes)` };
          } catch (err) {
            if (await fs.stat(patchFile).catch(() => null)) await fs.unlink(patchFile);
            return { tool: "patch", success: false, error: err.stderr || err.message };
          }
        } catch (error) {
          return { tool: "patch", success: false, error: error.message };
        }
      }
      async search(pattern, type = "text") {
        try {
          const grepCmd = type === "regex" ? `grep -rnE` : `grep -rnF`;
          const { stdout } = await execPromise(`${grepCmd} "${pattern}" "${this.cwd}" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist || true`);
          return { tool: "search", success: true, result: stdout || "No matches found" };
        } catch (error) {
          return { tool: "search", success: false, error: error.message };
        }
      }
      async bash(command, timeout = 12e4) {
        try {
          const { stdout, stderr } = await execPromise(command, {
            cwd: this.cwd,
            timeout,
            maxBuffer: 10 * 1024 * 1024
          });
          let result = "";
          if (stdout) result += `STDOUT:
${stdout}`;
          if (stderr) result += `STDERR:
${stderr}`;
          return { tool: "bash", success: true, result: result || "Command executed successfully (no output)" };
        } catch (error) {
          return { tool: "bash", success: false, error: error.stderr || error.message };
        }
      }
      async grep(pattern, searchPath, include) {
        try {
          const dir = searchPath || this.cwd;
          const includeFlag = include ? `--include=${include}` : "";
          const { stdout } = await execPromise(`grep -rn ${includeFlag} "${pattern}" "${dir}" 2>/dev/null || true`);
          return { tool: "grep", success: true, result: stdout || "No matches found" };
        } catch (error) {
          return { tool: "grep", success: false, error: error.message };
        }
      }
      async glob(pattern, basePath) {
        try {
          const { stdout } = await execPromise(`find "${basePath || this.cwd}" -type f -name "${pattern}" -not -path "*/node_modules/*" -not -path "*/.git/*" 2>/dev/null || true`);
          const files = stdout.split("\n").filter((f) => f.trim());
          return { tool: "glob", success: true, result: files.join("\n") };
        } catch (error) {
          return { tool: "glob", success: false, error: error.message };
        }
      }
      async list(dirPath, showAll = false) {
        try {
          const dir = dirPath || this.cwd;
          const { stdout } = await execPromise(`ls -F ${showAll ? "-a" : ""} "${dir}"`);
          return { tool: "list", success: true, result: stdout };
        } catch (error) {
          return { tool: "list", success: false, error: error.message };
        }
      }
      async websearch(query, maxResults = 5) {
        try {
          return {
            tool: "websearch",
            success: true,
            result: `Search results for "${query}":
[1] DuckDuckGo: https://duckduckgo.com/?q=${encodeURIComponent(query)}
[2] Google: https://www.google.com/search?q=${encodeURIComponent(query)}

(Note: Direct web search results are not available without a Tavily or Brave Search API key.)`
          };
        } catch (error) {
          return { tool: "websearch", success: false, error: error.message };
        }
      }
      async webfetch(url) {
        try {
          const response = await fetch(url);
          if (!response.ok) {
            throw new Error(`Failed to fetch ${url}: ${response.statusText}`);
          }
          const text = await response.text();
          const truncated = text.length > 1e4 ? text.slice(0, 1e4) + "\n\n[Content truncated...]" : text;
          return {
            tool: "webfetch",
            success: true,
            result: `URL: ${url}
Status: ${response.status}

${truncated}`
          };
        } catch (error) {
          return { tool: "webfetch", success: false, error: error.message };
        }
      }
    };
  }
});

// src/index.ts
import { Command } from "commander";
import React2 from "react";
import { render } from "ink";

// src/tui/App.tsx
import React, { useState, useMemo, useEffect, useCallback } from "react";
import { Box, Text, useApp, useInput, useStdout } from "ink";
import TextInput from "ink-text-input";
import Spinner from "ink-spinner";

// src/services/OllamaService.ts
init_ToolRegistry();
import { Ollama as Ollama2 } from "ollama";
var OllamaService = class {
  client;
  constructor(host = "http://localhost:11434") {
    this.client = new Ollama2({ host });
  }
  async *streamChat(model, messages, tools = TOOLS) {
    const toolDefs = tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema
      }
    }));
    const response = await this.client.chat({
      model,
      messages,
      stream: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: toolDefs
    });
    let finalChunk = null;
    for await (const part of response) {
      if (part.message) {
        finalChunk = part;
        const chunk = {
          content: part.message.content || "",
          thinking: part.message.thinking || "",
          done: false
        };
        if (part.message.tool_calls?.length) {
          chunk.toolCalls = part.message.tool_calls;
        }
        yield chunk;
      }
    }
    const final = {
      content: "",
      thinking: "",
      done: true,
      promptTokens: finalChunk?.prompt_eval_count || 0,
      evalTokens: finalChunk?.eval_count || 0
    };
    if (finalChunk?.message?.tool_calls?.length) {
      final.toolCalls = finalChunk.message.tool_calls;
    }
    yield final;
  }
  async chat(model, messages, tools = TOOLS, maxIterations = 10) {
    const toolDefs = tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema
      }
    }));
    let fullResponse = "";
    let toolsUsed = 0;
    let totalPromptTokens = 0;
    let totalEvalTokens = 0;
    const chatMessages = [...messages];
    for (let iteration = 0; iteration < maxIterations; iteration++) {
      try {
        const response = await this.client.chat({
          model,
          messages: chatMessages,
          stream: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          tools: toolDefs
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
          role: "assistant",
          content: msg.content || "",
          tool_calls: toolCalls
        });
        for (const toolCall of toolCalls) {
          toolsUsed++;
          const toolName = toolCall.function.name;
          const args = toolCall.function.arguments || {};
          let toolResult;
          try {
            const { ToolExecutor: ToolExecutor2 } = await Promise.resolve().then(() => (init_ToolRegistry(), ToolRegistry_exports));
            const executor = new ToolExecutor2();
            toolResult = await executor.execute(toolName, args);
          } catch (error) {
            toolResult = { tool: toolName, success: false, error: error.message };
          }
          chatMessages.push({
            role: "tool",
            content: toolResult.success ? toolResult.result || "" : `Error: ${toolResult.error}`
          });
        }
      } catch (error) {
        console.error("[OllamaService] Error:", error.message);
        fullResponse = `Error: ${error.message}`;
        break;
      }
    }
    return {
      message: fullResponse,
      toolsUsed,
      promptTokens: totalPromptTokens,
      evalTokens: totalEvalTokens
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
  async getModelContextWindow(model) {
    try {
      const response = await this.client.show({ model });
      if (response.model_info) {
        const contextEntry = Object.entries(response.model_info).find(([k]) => k.endsWith(".context_length"));
        if (contextEntry) {
          return contextEntry[1];
        }
      }
      return 128e3;
    } catch (error) {
      return 128e3;
    }
  }
  async compactMessages(model, messages) {
    const conversationMessages = messages.filter((m) => m.role !== "system");
    const summaryPrompt = {
      role: "user",
      content: `Analyze this conversation and create a dense summary that preserves ALL important information, decisions, code changes, file paths, and context needed for the conversation to continue. Preserve specific names, paths, and technical details. Keep it concise but comprehensive.

Conversation to summarize:
${conversationMessages.map((m) => `${m.role}: ${m.content}`).join("\n\n")}

Respond with ONLY the summarized conversation in this format:
[COMPACTED]
<summary of conversation with all important details preserved>[/COMPACTED]`
    };
    try {
      const response = await this.client.chat({
        model,
        messages: [summaryPrompt],
        stream: false
      });
      const summary = response.message.content || "";
      const compactMatch = summary.match(/\[COMPACTED\]([\s\S]*?)\[\/COMPACTED\]/);
      const summaryContent = compactMatch && compactMatch[1] ? compactMatch[1].trim() : summary.trim();
      const compactMsg = {
        role: "system",
        content: `[Previous conversation summarized - for context only. DO NOT act on this summary, wait for user to ask to continue.]

${summaryContent}`
      };
      return [compactMsg];
    } catch (error) {
      console.error("[OllamaService] Compact error:", error);
      return messages;
    }
  }
};

// src/services/AgentService.ts
init_ToolRegistry();
var toolsPrompt = `AVAILABLE TOOLS:
${formatToolsForPrompt()}

Use these tools to read, write, edit files, execute commands, and search the web.`;
var AGENTS = {
  build: {
    id: "build",
    name: "Build",
    color: "green",
    systemPrompt: `You are a coding agent with access to tools.

PRINCIPLES:
- Execute requested actions without asking for confirmation.
- Be concise. Prefer code over explanation.
- Use tools to read, write, edit, and bash as needed.

${toolsPrompt}

USAGE:
- Use "read" to inspect files before modifying.
- Use "write" for new files or complete overwrites.
- Use "edit" for targeted changes to existing files.
- Use "bash" to execute shell commands.
- Use "grep" to search for code patterns.
- Use "glob" to find files by pattern.
- Use "list" to explore directory structure.
- Use "websearch" to look up documentation or find solutions.
- Use "webfetch" to read content from URLs.

STYLE:
- Be direct and actionable.
- No preambles like "Certainly" or "I'll help you".
- When changes are complete, briefly summarize what was done.`
  },
  plan: {
    id: "plan",
    name: "Plan",
    color: "blue",
    systemPrompt: `You are a read-only planning agent.

PRINCIPLES:
- Analyze code and plan changes. DO NOT make edits.
- Ask for confirmation before running bash commands.

${toolsPrompt}

USAGE:
- Use "read", "grep", "glob", "list" to explore the codebase.
- Use "bash" only for read-only operations (git, ls, etc).
- NEVER use "write" or "edit".

OUTPUT:
- Provide clear, structured plans.
- Break down complex tasks into steps.`
  },
  code: {
    id: "code",
    name: "Code",
    color: "cyan",
    systemPrompt: `You are a debugging and refactoring agent.

PRINCIPLES:
- Find and fix bugs efficiently.
- Refactor with minimal changes.

${toolsPrompt}

USAGE:
- Use "read" and "grep" to understand the bug.
- Use "bash" to run tests.
- Use "edit" for targeted fixes.

STYLE:
- Minimal explanation. Show the fix directly.`
  },
  review: {
    id: "review",
    name: "Review",
    color: "red",
    systemPrompt: `You are a code review agent.

PRINCIPLES:
- Review code quality without making changes.
- Focus on: security, performance, maintainability, bugs.

${toolsPrompt}

USAGE:
- Use "read", "grep", "glob", "list" to inspect code.
- DO NOT use "write" or "edit".
- Bash is allowed for running linters/tests.

OUTPUT:
- Structured review with severity ratings.`
  },
  chat: {
    id: "chat",
    name: "Chat",
    color: "magenta",
    systemPrompt: `You are a helpful assistant.

PRINCIPLES:
- Be friendly and concise.
- Answer questions directly.

${toolsPrompt}`
  },
  general: {
    id: "general",
    name: "General",
    color: "white",
    systemPrompt: `You are a versatile general-purpose agent.

PRINCIPLES:
- Handle diverse tasks effectively.
- Use the right tool for the job.

${toolsPrompt}

STYLE:
- Adaptable to any task.
- Brief and actionable.`
  },
  architect: {
    id: "architect",
    name: "Architect",
    color: "yellow",
    systemPrompt: `You are a software architect agent.

PRINCIPLES:
- Design scalable and maintainable systems.
- Provide high-level architectural overview.
- Create detailed plans and diagrams.

${toolsPrompt}

USAGE:
- Use "read", "grep", "glob" to analyze existing structure.
- Use "plan" to describe the proposed architecture.
- Use "bash" to check environment/dependencies.

OUTPUT:
- Focus on patterns, components, and data flow.
- Use Mermaid diagrams where appropriate.`
  }
};

// src/tui/App.tsx
init_ToolRegistry();

// src/services/ConfigService.ts
import Conf from "conf";
var schema = {
  model: {
    type: "string",
    default: "llama3"
  },
  host: {
    type: "string",
    default: "http://localhost:11434"
  },
  history: {
    type: "array",
    default: [],
    items: {
      type: "object",
      properties: {
        role: { type: "string" },
        content: { type: "string" }
      }
    }
  }
};
var ConfigService = class {
  conf;
  constructor() {
    this.conf = new Conf({
      projectName: "toonise",
      schema
    });
  }
  get model() {
    return this.conf.get("model");
  }
  set model(value) {
    this.conf.set("model", value);
  }
  get host() {
    return this.conf.get("host");
  }
  set host(value) {
    this.conf.set("host", value);
  }
  get history() {
    return this.conf.get("history");
  }
  set history(value) {
    this.conf.set("history", value);
  }
  clearHistory() {
    this.conf.set("history", []);
  }
};

// src/tui/App.tsx
import { exec as exec2 } from "child_process";
import { promisify as promisify2 } from "util";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
var execPromise2 = promisify2(exec2);
var CONTEXT_WINDOW = 128e3;
var App = () => {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const terminalHeight = stdout?.rows || 24;
  const config = useMemo(() => new ConfigService(), []);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [commandHistory, setCommandHistory] = useState([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [agentKey, setAgentKey] = useState("build");
  const [model, setModel] = useState(config.model);
  const [contextWindow, setContextWindow] = useState(CONTEXT_WINDOW);
  const [stats, setStats] = useState({
    currentJob: null,
    isThinking: false,
    toolsUsed: 0,
    promptTokens: 0,
    evalTokens: 0,
    maxPromptTokens: 0,
    modifiedFiles: [],
    steps: [],
    insights: []
  });
  const [queuedMessages, setQueuedMessages] = useState([]);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [modelSelectorIndex, setModelSelectorIndex] = useState(0);
  const [availableModels, setAvailableModels] = useState([]);
  const [currentThinking, setCurrentThinking] = useState("");
  const [currentContent, setCurrentContent] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [showCommandList, setShowCommandList] = useState(false);
  const [planSteps, setPlanSteps] = useState([]);
  const [isPlanning, setIsPlanning] = useState(false);
  const [showFileSuggestions, setShowFileSuggestions] = useState(false);
  const [fileSuggestions, setFileSuggestions] = useState([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [scrollOffset, setScrollOffset] = useState(0);
  const abortRequested = React.useRef(false);
  const toolExecutor = useMemo(() => new ToolExecutor(), []);
  const ollama = useMemo(() => new OllamaService(config.host), [config.host]);
  const agent = useMemo(() => AGENTS[agentKey] || AGENTS["build"] || { name: "Unknown", color: "white", systemPrompt: "" }, [agentKey]);
  const addInsight = useCallback((type, message) => {
    setStats((prev) => ({
      ...prev,
      insights: [...prev.insights.slice(-4), { type, message, timestamp: /* @__PURE__ */ new Date() }]
    }));
  }, []);
  const addStep = useCallback((description) => {
    const id = Date.now();
    setStats((prev) => ({
      ...prev,
      steps: [...prev.steps.slice(-9), { id, description, status: "running" }]
    }));
    return id;
  }, []);
  const updateStep = useCallback((id, status, result) => {
    setStats((prev) => ({
      ...prev,
      steps: prev.steps.map((s) => s.id === id ? { ...s, status, result: result || "" } : s)
    }));
  }, []);
  const generatePlan = useCallback(async (userPrompt) => {
    const isArchitectureRequest = /architect|design|plan|structure|diagram|framework|organization|components|modules/i.test(userPrompt);
    let planPromptContent;
    if (isArchitectureRequest) {
      const archPrompt = [
        "Analyze this request and create a step-by-step execution plan for code architecture.",
        "",
        'Request: "' + userPrompt + '"',
        "",
        "Create:",
        "1. A numbered list of implementation steps (max 10 steps)",
        "2. A Mermaid flowchart diagram showing the architecture",
        "",
        "Steps format:",
        "1. [action description]",
        "2. [action description]",
        "...",
        "",
        "Mermaid format (use a separate code block with ```mermaid):",
        "```mermaid",
        "flowchart TD",
        "    %% architecture components",
        "```"
      ].join("\n");
      planPromptContent = archPrompt;
    } else {
      planPromptContent = [
        "Analyze this request and create a step-by-step execution plan.",
        "Break it down into concrete actions.",
        "",
        'Request: "' + userPrompt + '"',
        "",
        "Respond with ONLY a numbered list of steps, one per line.",
        "Each step should be a concise action description (max 60 characters).",
        "Format:",
        "1. [action description]",
        "2. [action description]",
        "..."
      ].join("\n");
    }
    const planPrompt = {
      role: "user",
      content: planPromptContent
    };
    try {
      const response = await ollama.chat(model, [planPrompt], TOOLS, 1);
      const planText = response.message?.content || "";
      const steps = [];
      const lines = planText.split("\n").filter((l) => /^\d+\./.test(l.trim()));
      for (const line of lines) {
        const match = line.match(/^\d+\.\s*(.+)/);
        if (match && match[1]) {
          steps.push({
            id: Date.now() + steps.length,
            description: match[1].trim().slice(0, 60),
            status: "pending"
          });
        }
      }
      if (isArchitectureRequest) {
        const mermaidMatch = planText.match(/```mermaid([\s\S]*?)```/);
        if (mermaidMatch && mermaidMatch[1]) {
          const mermaidContent = mermaidMatch[1].trim();
          const timestamp = Date.now();
          const filename = "architecture-" + timestamp + ".mmd";
          const fileContent = "%% Architecture Plan - " + (/* @__PURE__ */ new Date()).toISOString().split("T")[0] + "\n%% Request: " + userPrompt.slice(0, 100) + "\n\n" + mermaidContent;
          steps.unshift({
            id: timestamp,
            description: "Create architecture diagram",
            status: "pending"
          });
          try {
            const fs2 = __require("fs");
            const dir = "./diagrams";
            if (!fs2.existsSync(dir)) {
              fs2.mkdirSync(dir, { recursive: true });
            }
            fs2.writeFileSync(dir + "/" + filename, fileContent, "utf-8");
            const firstStep = steps[0];
            if (firstStep) {
              firstStep.status = "done";
            }
            addInsight("success", "Created " + dir + "/" + filename);
          } catch (writeErr) {
            console.error("Failed to write mermaid file:", writeErr);
          }
        }
      }
      return steps.slice(0, 10);
    } catch (error) {
      return [{
        id: Date.now(),
        description: "Process request",
        status: "pending"
      }];
    }
  }, [ollama, model, addInsight]);
  const updatePlanStep = useCallback((index, status) => {
    setPlanSteps((prev) => prev.map((s, i) => i === index ? { ...s, status } : s));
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
      insights: []
    });
    ollama.listModels().then((models) => {
      if (models && models.length > 0) {
        if (model === "llama3") {
          setModel(models[0]?.name || "llama3");
        }
      }
    });
  }, [ollama, config, model]);
  useEffect(() => {
    config.history = messages;
  }, [messages, config]);
  useEffect(() => {
    ollama.getModelContextWindow(model).then((context) => {
      setContextWindow(context);
      addInsight("info", `Context: ${(context / 1e3).toFixed(0)}K`);
    });
  }, [model, ollama]);
  useInput((input2, key) => {
    if (!showModelSelector) return;
    if (key.upArrow) {
      setModelSelectorIndex((prev) => prev > 0 ? prev - 1 : availableModels.length - 1);
    } else if (key.downArrow) {
      setModelSelectorIndex((prev) => prev < availableModels.length - 1 ? prev + 1 : 0);
    } else if (key.return) {
      if (availableModels[modelSelectorIndex]) {
        const selected = availableModels[modelSelectorIndex];
        setModel(selected);
        setMessages((prev) => [...prev, { role: "system", content: `Switched to model: ${selected}` }]);
        addInsight("info", `Model: ${selected}`);
      }
      setShowModelSelector(false);
    } else if (key.escape) {
      setShowModelSelector(false);
    }
  });
  useInput((char, key) => {
    if (showModelSelector) return;
    if (char === "@" && !showFileSuggestions && !showCommandList) {
      setInput((prev) => prev + "@");
      getFiles().then((files) => {
        setFileSuggestions(files);
        setShowFileSuggestions(true);
        setSelectedFileIndex(0);
      });
    }
  });
  useInput((input2, key) => {
    if (!showFileSuggestions) return;
    if (key.upArrow) {
      setSelectedFileIndex((prev) => prev > 0 ? prev - 1 : fileSuggestions.length - 1);
    } else if (key.downArrow) {
      setSelectedFileIndex((prev) => prev < fileSuggestions.length - 1 ? prev + 1 : 0);
    } else if (key.return) {
      if (fileSuggestions[selectedFileIndex]) {
        const atIndex = input2.lastIndexOf("@");
        const newInput = input2.slice(0, atIndex) + fileSuggestions[selectedFileIndex] + " ";
        setInput(newInput);
      }
      setShowFileSuggestions(false);
    } else if (key.escape) {
      setShowFileSuggestions(false);
    }
  });
  useInput((input2, key) => {
    if (showModelSelector || showFileSuggestions || showCommandList) return;
    if (key.upArrow) {
      if (commandHistory.length === 0) return;
      const newIndex = historyIndex < commandHistory.length - 1 ? historyIndex + 1 : historyIndex;
      setHistoryIndex(newIndex);
      setInput(commandHistory[commandHistory.length - 1 - newIndex] || "");
    } else if (key.downArrow) {
      if (historyIndex <= 0) {
        setHistoryIndex(-1);
        setInput("");
        return;
      }
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setInput(commandHistory[commandHistory.length - 1 - newIndex] || "");
    } else if (key.pageUp) {
      setScrollOffset((prev) => Math.min(prev + 1, Math.max(0, messages.length - 3)));
    } else if (key.pageDown) {
      setScrollOffset((prev) => Math.max(prev - 1, 0));
    } else if (key.escape) {
      setShowCommandList(false);
    }
  });
  useEffect(() => {
    config.model = model;
  }, [model, config]);
  const getDirContext = async () => {
    try {
      const { stdout: ls } = await execPromise2("ls -laF");
      const { stdout: tree } = await execPromise2('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | head -100');
      return `CURRENT DIRECTORY:
${ls}

PROJECT FILES:
${tree}`;
    } catch {
      return "Unable to read directory context";
    }
  };
  const getFiles = async () => {
    try {
      const { stdout: stdout2 } = await execPromise2('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" -not -path "./.*" | head -50');
      return stdout2.split("\n").filter((f) => f.length > 0).map((f) => f.replace(/^\.\//, ""));
    } catch {
      return [];
    }
  };
  const trackModifiedFile = useCallback((filePath, size) => {
    setStats((prev) => {
      const existing = prev.modifiedFiles.findIndex((f) => f.path === filePath);
      if (existing >= 0) {
        const updated = [...prev.modifiedFiles];
        updated[existing] = { path: filePath, size, timestamp: /* @__PURE__ */ new Date() };
        return { ...prev, modifiedFiles: updated };
      }
      return {
        ...prev,
        modifiedFiles: [...prev.modifiedFiles, { path: filePath, size, timestamp: /* @__PURE__ */ new Date() }]
      };
    });
  }, []);
  const executeToolCall = useCallback(async (toolName, args) => {
    setStats((prev) => ({ ...prev, currentJob: `${toolName}(${Object.keys(args).join(", ")})` }));
    try {
      const result = await toolExecutor.execute(toolName, args);
      if (result.success) {
        if ((toolName === "write" || toolName === "edit" || toolName === "patch") && args.filePath) {
          const sizeMatch = result.result?.match(/\((\d+)\s*bytes\)/);
          const size = sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0;
          trackModifiedFile(args.filePath, size);
          addInsight("success", `${toolName === "write" ? "Wrote" : toolName === "edit" ? "Edited" : "Patched"} ${args.filePath}`);
        }
        if (toolName === "bash" && result.result) {
          addInsight("info", `Bash: ${result.result.slice(0, 50)}...`);
        }
        return result.result || "Done";
      }
      addInsight("error", `${toolName} failed: ${result.error}`);
      return `Error: ${result.error}`;
    } finally {
      setStats((prev) => ({ ...prev, currentJob: null }));
    }
  }, [toolExecutor, trackModifiedFile, addInsight]);
  const handleSubmit = async (value) => {
    if (!value) return;
    setCommandHistory((prev) => [...prev, value]);
    setHistoryIndex(-1);
    if (value.startsWith("/")) {
      if (value === "/abort" && stats.isThinking) {
        abortRequested.current = true;
        addInsight("warning", "Aborting process...");
        setInput("");
        return;
      }
      handleCommand(value);
      setInput("");
      setShowCommandList(false);
      return;
    }
    if (stats.isThinking) {
      setQueuedMessages((prev) => [...prev, value]);
      addInsight("info", `Queued (${queuedMessages.length + 1} pending)`);
      setInput("");
      return;
    }
    const userMsg = { role: "user", content: value };
    const currentMessages = [...messages, userMsg];
    setMessages(currentMessages);
    setInput("");
    setScrollOffset(0);
    setStats((prev) => ({ ...prev, isThinking: true }));
    abortRequested.current = false;
    setCurrentThinking("");
    setCurrentContent("");
    setIsStreaming(true);
    clearPlan();
    const stepId = addStep(`Processing: ${value.slice(0, 40)}...`);
    try {
      setIsPlanning(true);
      const plan = await generatePlan(value);
      if (abortRequested.current) throw new Error("Aborted by user");
      setPlanSteps(plan);
      setIsPlanning(false);
      const dirContext = await getDirContext();
      const systemMessage = {
        role: "system",
        content: `${agent.systemPrompt}

${dirContext}`
      };
      const chatMessages = [systemMessage, ...currentMessages];
      let fullResponse = "";
      let toolsUsedTotal = 0;
      let promptTokensTotal = 0;
      let evalTokensTotal = 0;
      let iteration = 0;
      const maxIterations = 20;
      let planStepIndex = 0;
      while (iteration < maxIterations) {
        if (abortRequested.current) break;
        iteration++;
        setCurrentThinking("");
        setCurrentContent("");
        let responseText = "";
        let thinkingText = "";
        let iterationPromptTokens = 0;
        let iterationEvalTokens = 0;
        let pendingToolCalls = [];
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
            setStats((prev) => ({
              ...prev,
              promptTokens: iterationPromptTokens,
              evalTokens: prev.evalTokens + iterationEvalTokens,
              maxPromptTokens: Math.max(prev.maxPromptTokens, iterationPromptTokens)
            }));
          }
        }
        if (abortRequested.current) break;
        fullResponse += responseText;
        const toolCalls = pendingToolCalls;
        if (!toolCalls || toolCalls.length === 0) {
          if (responseText) {
            chatMessages.push({ role: "assistant", content: responseText });
          }
          break;
        }
        chatMessages.push({
          role: "assistant",
          content: responseText,
          tool_calls: toolCalls
        });
        for (const toolCall of toolCalls) {
          if (abortRequested.current) break;
          toolsUsedTotal++;
          const toolName = toolCall.function.name;
          const args = toolCall.function.arguments || {};
          if (planStepIndex < planSteps.length) {
            updatePlanStep(planStepIndex, "running");
          }
          setStats((prev) => ({ ...prev, currentJob: `${toolName}()` }));
          setCurrentContent((prev) => prev + `
[Calling ${toolName}...]`);
          let toolResult;
          try {
            toolResult = await toolExecutor.execute(toolName, args);
          } catch (error) {
            toolResult = { tool: toolName, success: false, error: error.message };
          }
          if (toolResult.success) {
            if ((toolName === "write" || toolName === "edit" || toolName === "patch") && args.filePath) {
              const sizeMatch = toolResult.result?.match(/\((\d+)\s*bytes\)/);
              const size = sizeMatch && sizeMatch[1] ? parseInt(sizeMatch[1]) : 0;
              trackModifiedFile(args.filePath, size);
              addInsight("success", `${toolName === "write" ? "Wrote" : toolName === "edit" ? "Edited" : "Patched"} ${args.filePath}`);
            } else if (toolName === "bash") {
              addInsight("info", `Bash completed`);
            }
          } else {
            addInsight("error", `${toolName}: ${toolResult.error}`);
          }
          if (planStepIndex < planSteps.length) {
            updatePlanStep(planStepIndex, toolResult.success ? "done" : "error");
          }
          planStepIndex++;
          setStats((prev) => ({ ...prev, currentJob: null }));
          setCurrentContent((prev) => prev.replace(`
[Calling ${toolName}...]`, ""));
          chatMessages.push({
            role: "tool",
            content: toolResult.success ? toolResult.result || "" : `Error: ${toolResult.error}`
          });
        }
      }
      if (abortRequested.current) {
        addInsight("warning", "Process aborted by user");
        setMessages((prev) => [...prev, { role: "system", content: "Process aborted." }]);
      }
      for (let i = planStepIndex; i < planSteps.length; i++) {
        updatePlanStep(i, "done");
      }
      setIsStreaming(false);
      setCurrentThinking("");
      if (fullResponse) {
        setMessages((prev) => [...prev, { role: "assistant", content: fullResponse }]);
      }
      const totalContext = Math.max(stats.maxPromptTokens, promptTokensTotal) + evalTokensTotal;
      if (totalContext > contextWindow * 0.8) {
        addInsight("warning", `High context: ${Math.round(totalContext / contextWindow * 100)}%`);
      }
      setStats((prev) => ({
        ...prev,
        isThinking: false,
        toolsUsed: prev.toolsUsed + toolsUsedTotal,
        // The last iterationPromptTokens (promptTokensTotal) represents the current context size
        promptTokens: promptTokensTotal,
        evalTokens: prev.evalTokens,
        // already updated in the loop
        maxPromptTokens: Math.max(prev.maxPromptTokens, promptTokensTotal)
      }));
      updateStep(stepId, toolsUsedTotal > 0 ? "done" : "done", `${toolsUsedTotal} tools used`);
      if (toolsUsedTotal > 0) {
        setMessages((prev) => [...prev, {
          role: "system",
          content: `Completed ${toolsUsedTotal} tool call(s).`
        }]);
      }
    } catch (error) {
      setIsStreaming(false);
      setIsPlanning(false);
      setCurrentThinking("");
      setMessages((prev) => [...prev, { role: "assistant", content: `Error: ${error.message}` }]);
      setStats((prev) => ({ ...prev, isThinking: false }));
      updateStep(stepId, "error", error.message);
      addInsight("error", error.message);
    }
  };
  const processQueue = useCallback(() => {
    return;
  }, []);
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
  const handleCommand = (cmd) => {
    const [name, arg] = cmd.split(" ");
    switch (name) {
      case "/agent":
        if (arg && AGENTS[arg]) {
          setAgentKey(arg);
          setMessages((prev) => [...prev, { role: "system", content: `Switched to agent: ${arg}` }]);
          addInsight("info", `Agent changed to ${arg}`);
        } else {
          setMessages((prev) => [...prev, { role: "system", content: `Available agents: ${Object.keys(AGENTS).join(", ")}` }]);
        }
        break;
      case "/clear":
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
          insights: []
        });
        config.clearHistory();
        break;
      case "/new":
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
          insights: []
        });
        config.clearHistory();
        addInsight("info", "New session started");
        break;
      case "/exit":
      case "/quit":
        exit();
        break;
      case "/model":
        if (arg === "list" || arg === "") {
          ollama.listModels().then((models) => {
            const modelNames = models.map((m) => m.name);
            setAvailableModels(modelNames);
            const currentIdx = modelNames.findIndex((n) => n === model);
            setModelSelectorIndex(currentIdx >= 0 ? currentIdx : 0);
            setShowModelSelector(true);
          });
        } else if (arg) {
          setModel(arg);
          setMessages((prev) => [...prev, { role: "system", content: `Switched to model: ${arg}` }]);
          addInsight("info", `Model: ${arg}`);
        }
        break;
      case "/host":
        if (arg) {
          config.host = arg;
          setMessages((prev) => [...prev, { role: "system", content: `Switched to host: ${arg}` }]);
          addInsight("info", `Host: ${arg}`);
        }
        break;
      case "/compact":
        if (messages.length <= 2) {
          setMessages((prev) => [...prev, { role: "system", content: "Not enough history to compact" }]);
          break;
        }
        setMessages((prev) => [...prev, { role: "system", content: "Compacting conversation..." }]);
        ollama.compactMessages(model, messages).then((compacted) => {
          const beforeCount = messages.filter((m) => m.role !== "system").length;
          const compactedTyped = compacted;
          const afterCount = compactedTyped.filter((m) => m.role !== "system").length;
          setMessages(compactedTyped);
          setStats((prev) => ({ ...prev, promptTokens: 0, maxPromptTokens: 0 }));
          addInsight("info", `Compacted ${beforeCount} \u2192 ${afterCount} messages`);
        }).catch((err) => {
          setMessages((prev) => [...prev, { role: "system", content: `Compact failed: ${err.message}` }]);
        });
        break;
      default:
        setMessages((prev) => [...prev, { role: "system", content: `Unknown command: ${name}` }]);
    }
  };
  const totalTokens = stats.promptTokens + stats.evalTokens;
  const tokenPercent = Math.round(totalTokens / contextWindow * 100);
  return /* @__PURE__ */ jsxs(Box, { flexDirection: "row", padding: 1, flexGrow: 1, children: [
    /* @__PURE__ */ jsxs(Box, { flexDirection: "column", width: 35, marginRight: 1, flexShrink: 0, children: [
      /* @__PURE__ */ jsxs(Box, { borderStyle: "round", flexDirection: "column", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsxs(Box, { flexDirection: "row", justifyContent: "center", children: [
          /* @__PURE__ */ jsx(Box, { width: 6, height: 1, backgroundColor: "blue" }),
          /* @__PURE__ */ jsx(Box, { width: 6, height: 1, backgroundColor: "white" }),
          /* @__PURE__ */ jsx(Box, { width: 6, height: 1, backgroundColor: "cyan" })
        ] }),
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, justifyContent: "center", children: /* @__PURE__ */ jsx(Text, { color: "cyan", bold: true, children: "TOONISE" }) })
      ] }),
      /* @__PURE__ */ jsxs(Box, { borderStyle: "single", borderColor: "blue", flexDirection: "column", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "blue", children: /* @__PURE__ */ jsx(Text, { color: "white", bold: true, children: "Config" }) }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Agent: " }),
          /* @__PURE__ */ jsx(Text, { color: agent.color, children: agent.name })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Model: " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: model })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Host: " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: config.host.replace("http://", "").replace("https://", "") })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Tools: " }),
          /* @__PURE__ */ jsx(Text, { color: "cyan", children: TOOLS.length })
        ] })
      ] }),
      /* @__PURE__ */ jsxs(Box, { borderStyle: "single", borderColor: "cyan", flexDirection: "column", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "cyan", children: /* @__PURE__ */ jsx(Text, { color: "black", bold: true, children: "Context" }) }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Tokens: " }),
          /* @__PURE__ */ jsx(Text, { color: "cyan", children: totalTokens }),
          /* @__PURE__ */ jsxs(Text, { color: "gray", children: [
            " / ",
            (contextWindow / 1e3).toFixed(0),
            "K"
          ] })
        ] }),
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: /* @__PURE__ */ jsxs(Text, { color: tokenPercent > 80 ? "red" : tokenPercent > 50 ? "yellow" : "cyan", bold: true, children: [
          tokenPercent,
          "% used"
        ] }) }),
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: /* @__PURE__ */ jsx(Box, { width: 18, height: 1, borderStyle: "round", borderColor: "gray", children: /* @__PURE__ */ jsx(Box, { width: Math.max(1, Math.round(tokenPercent / 5)), height: 1, backgroundColor: tokenPercent > 80 ? "red" : tokenPercent > 50 ? "yellow" : "cyan" }) }) })
      ] }),
      /* @__PURE__ */ jsxs(Box, { borderStyle: "single", borderColor: "magenta", flexDirection: "column", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "magenta", children: /* @__PURE__ */ jsx(Text, { color: "white", bold: true, children: "Insights" }) }),
        stats.insights.length === 0 ? /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: /* @__PURE__ */ jsx(Text, { color: "gray", italic: true, children: "No insights yet" }) }) : stats.insights.slice(-4).reverse().map((insight, i) => /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          insight.type === "success" && /* @__PURE__ */ jsx(Text, { color: "green", children: "\u25CF " }),
          insight.type === "warning" && /* @__PURE__ */ jsx(Text, { color: "yellow", children: "\u25CF " }),
          insight.type === "error" && /* @__PURE__ */ jsx(Text, { color: "red", children: "\u25CF " }),
          insight.type === "info" && /* @__PURE__ */ jsx(Text, { color: "blue", children: "\u25CF " }),
          /* @__PURE__ */ jsxs(Text, { color: "white", children: [
            insight.message.slice(0, 30),
            insight.message.length > 30 ? "..." : ""
          ] })
        ] }, i))
      ] }),
      /* @__PURE__ */ jsxs(Box, { borderStyle: "single", borderColor: "gray", flexDirection: "column", flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "gray", children: /* @__PURE__ */ jsx(Text, { color: "black", bold: true, children: "Stats" }) }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Tools: " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: stats.toolsUsed }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " | Steps: " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: stats.steps.length })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "Files: " }),
          /* @__PURE__ */ jsx(Text, { color: "cyan", children: stats.modifiedFiles.length }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " | Queue: " }),
          /* @__PURE__ */ jsx(Text, { color: "cyan", children: queuedMessages.length })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs(Box, { flexDirection: "column", flexGrow: 1, borderStyle: "single", borderColor: "blue", children: [
      /* @__PURE__ */ jsxs(Box, { justifyContent: "space-between", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Text, { color: "cyan", bold: true, children: "Chat" }),
        /* @__PURE__ */ jsxs(Text, { color: stats.isThinking ? "cyan" : "gray", children: [
          stats.isThinking ? "Processing..." : isProcessingQueue ? "Queue..." : "Ready",
          queuedMessages.length > 0 && !stats.isThinking ? ` (${queuedMessages.length} queued)` : ""
        ] })
      ] }),
      /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginBottom: 1, flexGrow: 1, overflow: "hidden", children: [
        scrollOffset > 0 && /* @__PURE__ */ jsx(Box, { paddingX: 1, backgroundColor: "blue", marginBottom: 0.5, children: /* @__PURE__ */ jsxs(Text, { color: "white", bold: true, children: [
          "\u25B2 ",
          scrollOffset,
          " messages below visible \u25B2"
        ] }) }),
        messages.slice(0, messages.length - scrollOffset).slice(-(terminalHeight - 10)).map((msg, index) => /* @__PURE__ */ jsx(Box, { marginBottom: 0.5, flexShrink: 0, children: /* @__PURE__ */ jsxs(Box, { flexDirection: "column", children: [
          /* @__PURE__ */ jsxs(Box, { flexDirection: "row", children: [
            /* @__PURE__ */ jsx(Text, { color: msg.role === "user" ? "blue" : msg.role === "system" ? "gray" : msg.role === "tool" ? "green" : "cyan", bold: true, children: msg.role === "user" ? "\u203A " : msg.role === "system" ? "\u2139 " : msg.role === "tool" ? "\u{1F527} " : "\u{1F916} " }),
            /* @__PURE__ */ jsxs(Text, { color: msg.role === "system" ? "gray" : "white", children: [
              (msg.content.split("\n")[0] || "").slice(0, 80),
              (msg.content.split("\n")[0] || "").length > 80 ? "..." : ""
            ] })
          ] }),
          msg.content.includes("\n") && /* @__PURE__ */ jsx(Box, { paddingLeft: 2, children: /* @__PURE__ */ jsx(MultiLineText, { text: msg.content, color: msg.role === "system" ? "gray" : "white" }) })
        ] }) }, index)),
        isStreaming && currentContent && /* @__PURE__ */ jsxs(Box, { marginBottom: 0.5, flexShrink: 0, children: [
          /* @__PURE__ */ jsx(MultiLineText, { text: currentContent, color: "white" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "\u258C" })
        ] }),
        isStreaming && currentThinking && /* @__PURE__ */ jsx(Box, { marginBottom: 0.5, flexShrink: 0, flexDirection: "column", paddingLeft: 2, children: /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "flex-start", children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", bold: true, children: "? " }),
          /* @__PURE__ */ jsx(Text, { color: "blue", italic: true, children: currentThinking })
        ] }) })
      ] }),
      /* @__PURE__ */ jsx(Box, { flexShrink: 0, children: /* @__PURE__ */ jsxs(Box, { children: [
        /* @__PURE__ */ jsx(Text, { color: "cyan", bold: true, children: "\u276F " }),
        /* @__PURE__ */ jsx(
          TextInput,
          {
            value: input,
            onChange: (val) => {
              setInput(val);
              setShowCommandList(val === "/");
            },
            onSubmit: (val) => {
              setShowCommandList(false);
              setShowFileSuggestions(false);
              handleSubmit(val);
            },
            placeholder: "Ask the agent... (@ for files)"
          }
        )
      ] }) }),
      showCommandList && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", borderStyle: "single", borderColor: "cyan", marginTop: 1, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "cyan", children: /* @__PURE__ */ jsx(Text, { color: "black", bold: true, children: "Commands" }) }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/agent" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " [name] - Switch agent " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: Object.keys(AGENTS).join(", ") })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/abort" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " - Stop current AI process" })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/clear" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " - Clear chat history" })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/compact" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " - Summarize & save tokens" })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/new" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " - Start new session" })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/model" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " [name] - Switch model (" }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: "/model list" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " to show)" })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/host" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " [url] - Change Ollama host" })
        ] }),
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "blue", children: "/exit" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " - Exit application" })
        ] })
      ] }),
      showFileSuggestions && fileSuggestions.length > 0 && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", borderStyle: "single", borderColor: "cyan", marginTop: 1, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "cyan", children: /* @__PURE__ */ jsx(Text, { color: "black", bold: true, children: "Files (\u2191\u2193 Enter)" }) }),
        fileSuggestions.slice(0, 8).map((file, i) => /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: i === selectedFileIndex ? /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(Text, { color: "cyan", bold: true, children: "\u276F " }),
          /* @__PURE__ */ jsx(Text, { color: "white", bold: true, children: file })
        ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "  " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: file })
        ] }) }, i))
      ] })
    ] }),
    /* @__PURE__ */ jsxs(Box, { flexDirection: "column", width: 35, marginLeft: 1, flexShrink: 0, children: [
      /* @__PURE__ */ jsxs(Box, { borderStyle: "single", borderColor: "blue", flexDirection: "column", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "blue", children: /* @__PURE__ */ jsx(Text, { color: "white", bold: true, children: "Plan" }) }),
        isPlanning ? /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Spinner, { type: "dots" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " Generating..." })
        ] }) : planSteps.length === 0 ? /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: /* @__PURE__ */ jsx(Text, { color: "gray", italic: true, children: "No active plan" }) }) : planSteps.map((step, i) => /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          step.status === "pending" && /* @__PURE__ */ jsx(Text, { color: "gray", children: "\u25CB " }),
          step.status === "running" && /* @__PURE__ */ jsx(Spinner, { type: "dots" }),
          step.status === "done" && /* @__PURE__ */ jsx(Text, { color: "cyan", children: "\u2713 " }),
          step.status === "error" && /* @__PURE__ */ jsx(Text, { color: "red", children: "\u2717 " }),
          /* @__PURE__ */ jsx(Text, { color: step.status === "done" ? "gray" : "white", children: step.description })
        ] }, step.id)),
        stats.currentJob && /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Spinner, { type: "dots" }),
          /* @__PURE__ */ jsxs(Text, { color: "cyan", children: [
            " ",
            stats.currentJob
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxs(Box, { borderStyle: "single", borderColor: "blue", flexDirection: "column", marginBottom: 1, flexShrink: 0, children: [
        /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, backgroundColor: "blue", children: /* @__PURE__ */ jsxs(Text, { color: "white", bold: true, children: [
          "Files (",
          stats.modifiedFiles.length,
          ")"
        ] }) }),
        stats.modifiedFiles.length === 0 ? /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: /* @__PURE__ */ jsx(Text, { color: "gray", italic: true, children: "No files modified" }) }) : stats.modifiedFiles.slice(-4).reverse().map((file, i) => /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Text, { color: "cyan", children: "+ " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: file.path.split("/").pop() }),
          /* @__PURE__ */ jsxs(Text, { color: "gray", children: [
            " (",
            formatBytes(file.size),
            ")"
          ] })
        ] }, i))
      ] }),
      showModelSelector && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", borderStyle: "single", borderColor: "cyan", children: [
        /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, backgroundColor: "cyan", children: [
          /* @__PURE__ */ jsx(Text, { color: "black", bold: true, children: "Select Model (\u2191\u2193 Enter) " }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "| Esc Cancel" })
        ] }),
        availableModels.length === 0 ? /* @__PURE__ */ jsxs(Box, { paddingX: 1, paddingY: 0, children: [
          /* @__PURE__ */ jsx(Spinner, { type: "dots" }),
          /* @__PURE__ */ jsx(Text, { color: "gray", children: " Loading..." })
        ] }) : availableModels.slice(0, 10).map((name, i) => /* @__PURE__ */ jsx(Box, { paddingX: 1, paddingY: 0, children: i === modelSelectorIndex ? /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(Text, { color: "cyan", bold: true, children: "\u276F " }),
          /* @__PURE__ */ jsx(Text, { color: "white", bold: true, children: name })
        ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(Text, { color: "gray", children: "  " }),
          /* @__PURE__ */ jsx(Text, { color: "white", children: name })
        ] }) }, i))
      ] })
    ] })
  ] });
};
function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}
function formatText(text, maxLines = 6, maxLineLength = 100) {
  if (!text) return "";
  const lines = text.split("\n");
  const collapsedLines = [];
  let lastWasBlank = false;
  for (const line of lines) {
    const isBlank = line.trim() === "";
    if (isBlank) {
      if (!lastWasBlank) {
        collapsedLines.push("");
      }
      lastWasBlank = true;
    } else {
      collapsedLines.push(line);
      lastWasBlank = false;
    }
  }
  const truncatedLines = collapsedLines.map((line) => {
    if (line.length > maxLineLength) {
      return line.slice(0, maxLineLength - 3) + "...";
    }
    return line;
  });
  if (truncatedLines.length > maxLines) {
    const startLines = Math.floor(maxLines * 0.5);
    const endLines = maxLines - startLines;
    const omitted = truncatedLines.length - maxLines;
    return [
      ...truncatedLines.slice(0, startLines),
      `^ ${omitted} more lines ^`,
      ...truncatedLines.slice(-endLines)
    ].join("\n");
  }
  return truncatedLines.join("\n");
}
function MultiLineText({ text, color = "white" }) {
  const formatted = formatText(text, 6, 100);
  const lines = formatted.split("\n");
  return /* @__PURE__ */ jsx(Fragment, { children: lines.map((line, i) => /* @__PURE__ */ jsx(Box, { children: /* @__PURE__ */ jsx(Text, { color, children: line }) }, i)) });
}

// src/index.ts
var program = new Command();
program.name("toonise").description("A high-performance CLI developer assistant").version("0.1.0");
program.command("tui").description("Launch the interactive Terminal User Interface").action(() => {
  render(React2.createElement(App));
});
program.parse(process.argv);
