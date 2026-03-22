var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
import { readFileSync } from "fs";
import path from "path";
import { exec } from "child_process";
import { promisify } from "util";
import "ollama";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";
import ExcelJS from "exceljs";
import { createTwoFilesPatch } from "diff";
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
        description: "Read file contents. Supports text files, PDF (.pdf), Word (.docx), and Excel (.xlsx).",
        inputSchema: {
          type: "object",
          properties: {
            filePath: { type: "string", description: "Absolute path to the file to read" },
            offset: { type: "number", description: "Line number to start reading from (for text files)", minimum: 1 },
            limit: { type: "number", description: "Maximum number of lines to read (for text files)" }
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
      confirmCallback;
      constructor(cwd = process.cwd(), confirmCallback) {
        this.cwd = cwd;
        if (confirmCallback) {
          this.confirmCallback = confirmCallback;
        }
      }
      setCwd(cwd) {
        this.cwd = cwd;
      }
      setConfirmCallback(callback) {
        if (callback) {
          this.confirmCallback = callback;
        }
      }
      requiresConfirmation(toolName, args) {
        if (toolName !== "bash") return false;
        const command = (args.command || "").toLowerCase();
        const privilegedPatterns = [
          /^\s*sudo\s+/,
          /^\s*su\s+/,
          /\bsudo\s+/,
          /\bsu\s+-c/,
          /pkexec/,
          /doas/,
          /runas/,
          /netsh\s+advfirewall/,
          /reg\s+(add|delete|import)/i,
          /sc\s+(create|config|delete)/i,
          /wevtutil.*clear-log/i,
          /bcdedit/i,
          /diskpart/i,
          /fsutil/i,
          /dism/i,
          /sfc\s+\/scannow/i
        ];
        return privilegedPatterns.some((pattern) => pattern.test(command));
      }
      async execute(toolName, args) {
        try {
          if (this.requiresConfirmation(toolName, args)) {
            if (this.confirmCallback) {
              const confirmed = await this.confirmCallback(toolName, args);
              if (!confirmed) {
                return { tool: toolName, success: false, error: "Operation cancelled by user" };
              }
            }
          }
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
      async getDiff(filePath, oldContent, newContent) {
        const fileName = path.basename(filePath);
        return createTwoFilesPatch(fileName, fileName, oldContent, newContent, "", "", { context: 3 });
      }
      async read(filePath, offset, limit) {
        try {
          const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
          const ext = path.extname(absolutePath).toLowerCase();
          if (ext === ".pdf") {
            const dataBuffer = readFileSync(absolutePath);
            const parser = new PDFParse({ data: new Uint8Array(dataBuffer) });
            const data = await parser.getText();
            await parser.destroy();
            return { tool: "read", success: true, result: data.text };
          }
          if (ext === ".docx") {
            const result = await mammoth.extractRawText({ path: absolutePath });
            return { tool: "read", success: true, result: result.value };
          }
          if (ext === ".xlsx") {
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.readFile(absolutePath);
            let content2 = "";
            workbook.eachSheet((sheet, id) => {
              content2 += `Sheet ${sheet.name}:
`;
              sheet.eachRow((row, rowNumber) => {
                const values = Array.isArray(row.values) ? row.values.slice(1) : [];
                content2 += `${rowNumber}: ${values.join(" | ")}
`;
              });
              content2 += "\n";
            });
            return { tool: "read", success: true, result: content2 };
          }
          let content = await fs.readFile(absolutePath, "utf8");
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
          let oldContent = "";
          try {
            oldContent = await fs.readFile(absolutePath, "utf8");
          } catch (e) {
          }
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(absolutePath, content, "utf8");
          const stats = await fs.stat(absolutePath);
          const diff = await this.getDiff(absolutePath, oldContent, content);
          return { tool: "write", success: true, result: `Wrote ${absolutePath} (${stats.size} bytes)`, diff };
        } catch (error) {
          return { tool: "write", success: false, error: error.message };
        }
      }
      async edit(filePath, oldString, newString, replaceAll = false) {
        try {
          const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
          const oldContent = await fs.readFile(absolutePath, "utf8");
          if (!oldContent.includes(oldString)) {
            return { tool: "edit", success: false, error: `oldString not found in file` };
          }
          const newContent = replaceAll ? oldContent.split(oldString).join(newString) : oldContent.replace(oldString, newString);
          await fs.writeFile(absolutePath, newContent, "utf8");
          const stats = await fs.stat(absolutePath);
          const diff = await this.getDiff(absolutePath, oldContent, newContent);
          return { tool: "edit", success: true, result: `Edited ${absolutePath} (${stats.size} bytes)`, diff };
        } catch (error) {
          return { tool: "edit", success: false, error: error.message };
        }
      }
      async patch(filePath, patchContent) {
        try {
          const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
          let oldContent = "";
          try {
            oldContent = await fs.readFile(absolutePath, "utf8");
          } catch (e) {
          }
          const patchFile = `${absolutePath}.patch`;
          await fs.writeFile(patchFile, patchContent, "utf8");
          try {
            const { stdout, stderr } = await execPromise(`patch "${absolutePath}" "${patchFile}"`);
            await fs.unlink(patchFile);
            const newContent = await fs.readFile(absolutePath, "utf8");
            const diff = await this.getDiff(absolutePath, oldContent, newContent);
            const stats = await fs.stat(absolutePath);
            return { tool: "patch", success: true, result: (stdout || stderr || "Patch applied") + ` (${stats.size} bytes)`, diff };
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
  sanitizeMessages(messages) {
    return messages.map((m) => {
      const sanitized = {
        role: m.role,
        content: m.content
      };
      if (m.tool_calls) {
        sanitized.tool_calls = m.tool_calls;
      }
      if (m.thinking) {
        sanitized.thinking = m.thinking;
      }
      if (m.tool_call_id) {
        sanitized.tool_call_id = m.tool_call_id;
      }
      return sanitized;
    });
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
      messages: this.sanitizeMessages(messages),
      stream: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tools: toolDefs.length > 0 ? toolDefs : void 0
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
          messages: this.sanitizeMessages(chatMessages),
          stream: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          tools: toolDefs.length > 0 ? toolDefs : void 0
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
          const tc = toolCall;
          const toolName = tc.function.name;
          const args = tc.function.arguments || {};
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
            content: toolResult.success ? toolResult.result || "" : `Error: ${toolResult.error}`,
            tool_call_id: tc.id || `call_${Date.now()}_${toolsUsed}`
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
        content: { type: "string" },
        tool_calls: { type: "array" },
        tool_call_id: { type: "string" },
        diff: { type: "string" }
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
import path2 from "path";
import { readFile } from "fs/promises";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
var execPromise2 = promisify2(exec2);
var CONTEXT_WINDOW = 128e3;
var THEME = {
  bg: "#0a0a0f",
  surface: "#12121a",
  surfaceHover: "#1a1a25",
  border: "#2a2a3a",
  borderLight: "#3a3a4a",
  text: "#e4e4e7",
  textMuted: "#71717a",
  textDim: "#52525b",
  accent: "#8b5cf6",
  accentBright: "#a78bfa",
  accentDim: "#6d28d9",
  success: "#22c55e",
  successDim: "#16a34a",
  warning: "#f59e0b",
  warningDim: "#d97706",
  error: "#ef4444",
  errorDim: "#dc2626",
  info: "#3b82f6",
  infoDim: "#2563eb",
  highlight: "#c084fc",
  userBubble: "#1e1b4b",
  assistantBubble: "#18181b"
};
var COMMANDS = [
  { name: "/agent", desc: "Switch agent", key: "a" },
  { name: "/abort", desc: "Stop AI", key: "x" },
  { name: "/clear", desc: "Clear chat", key: "c" },
  { name: "/compact", desc: "Compact history", key: "p" },
  { name: "/new", desc: "New session", key: "n" },
  { name: "/models", desc: "Switch model", key: "m" },
  { name: "/host", desc: "Change host", key: "h" },
  { name: "/help", desc: "Show help manual", key: "?" },
  { name: "/exit", desc: "Exit", key: "q" }
];
var HELP_TEXT = `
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
    \u2191 / \u2193             Navigate command history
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
var SIDEBAR_WIDTH = 28;
var progressBar = (percent, width) => {
  const filled = Math.round(percent / 100 * width);
  const empty = width - filled;
  const bar = "\u2588".repeat(filled) + "\u2591".repeat(empty);
  return bar;
};
var truncate = (str, max) => str.length > max ? str.slice(0, max - 1) + "\u2026" : str;
var getStatusIcon = (status) => {
  switch (status) {
    case "done":
      return "\u2713";
    case "running":
      return "\u25C9";
    case "error":
      return "\u2717";
    default:
      return "\u25CB";
  }
};
var getStatusColor = (status) => {
  switch (status) {
    case "done":
      return THEME.success;
    case "running":
      return THEME.accent;
    case "error":
      return THEME.error;
    default:
      return THEME.textDim;
  }
};
var App = () => {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const terminalHeight = stdout?.rows || 24;
  const terminalWidth = stdout?.columns || 80;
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
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);
  const [planSteps, setPlanSteps] = useState([]);
  const [isPlanning, setIsPlanning] = useState(false);
  const [showFileSuggestions, setShowFileSuggestions] = useState(false);
  const [fileSuggestions, setFileSuggestions] = useState([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [fileFilter, setFileFilter] = useState("");
  const [messageOffset, setMessageOffset] = useState(0);
  const [showSidebar, setShowSidebar] = useState(true);
  const [toolPreviews, setToolPreviews] = useState([]);
  const [modelScrollOffset, setModelScrollOffset] = useState(0);
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const abortRequested = React.useRef(false);
  const toolExecutor = useMemo(() => new ToolExecutor(process.cwd(), async (tool, args) => {
    return new Promise((resolve) => {
      setPendingConfirmation({ tool, args, resolve });
    });
  }), []);
  const ollama = useMemo(() => new OllamaService(config.host), [config.host]);
  const agent = useMemo(() => AGENTS[agentKey] || AGENTS["build"] || { name: "Unknown", color: "white", systemPrompt: "" }, [agentKey]);
  const sidebarVisible = showSidebar && terminalWidth > 80;
  const chatWidth = sidebarVisible ? terminalWidth - SIDEBAR_WIDTH : terminalWidth;
  const messageAreaHeight = terminalHeight - 8;
  const visibleMessages = Math.floor(messageAreaHeight / 2);
  const addInsight = useCallback((type, message) => {
    setStats((prev) => ({ ...prev, insights: [...prev.insights.slice(-5), { type, message, timestamp: /* @__PURE__ */ new Date() }] }));
  }, []);
  const addToolPreview = useCallback((tool, args) => {
    const id = `preview-${Date.now()}`;
    setToolPreviews((prev) => [...prev.slice(-3), { id, tool, args, status: "running", timestamp: /* @__PURE__ */ new Date() }]);
    return id;
  }, []);
  const updateToolPreview = useCallback((id, result, diff, error) => {
    setToolPreviews((prev) => prev.map((p) => p.id === id ? { ...p, status: error ? "error" : "done", result: result || "", diff: diff || "" } : p));
  }, []);
  const clearToolPreviews = useCallback(() => setToolPreviews([]), []);
  const addStep = useCallback((description) => {
    const id = Date.now();
    setStats((prev) => ({ ...prev, steps: [...prev.steps.slice(-6), { id, description, status: "running" }] }));
    return id;
  }, []);
  const updateStep = useCallback((id, status, result) => {
    setStats((prev) => ({ ...prev, steps: prev.steps.map((s) => s.id === id ? { ...s, status, result: result || "" } : s) }));
  }, []);
  const generatePlan = useCallback(async (userPrompt) => {
    try {
      const response = await ollama.chat(model, [{ role: "user", content: `Create a plan for: ${userPrompt.slice(0, 100)}. Respond with numbered steps only.` }], [], 1);
      const planText = response.message || "";
      const steps = [];
      const lines = planText.split("\n").filter((l) => /^\d+\./.test(l.trim()));
      const baseId = Date.now();
      for (const line of lines.slice(0, 8)) {
        const match = line.match(/^\d+\.\s*(.+)/);
        if (match?.[1]) {
          steps.push({ id: baseId + steps.length, description: match[1].trim().slice(0, 50), status: "pending" });
        }
      }
      return steps;
    } catch {
      return [{ id: Date.now(), description: "Process request", status: "pending" }];
    }
  }, [ollama, model]);
  const updatePlanStep = useCallback((index, status) => {
    setPlanSteps((prev) => prev.map((s, i) => i === index ? { ...s, status } : s));
  }, []);
  const clearPlan = useCallback(() => setPlanSteps([]), []);
  useEffect(() => {
    config.clearHistory();
    setMessages([]);
    setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
    ollama.listModels().then((models) => {
      if (models?.length > 0 && model === "llama3") setModel(models[0]?.name || "llama3");
    });
  }, [ollama, config, model]);
  useEffect(() => {
    config.history = messages;
  }, [messages, config]);
  useEffect(() => {
    ollama.getModelContextWindow(model).then((c) => {
      setContextWindow(c);
      addInsight("info", `Context: ${(c / 1e3).toFixed(0)}K`);
    });
  }, [model, ollama, addInsight]);
  useInput((inputStr, key) => {
    if (pendingConfirmation) return;
    if (!showCommandList && !showModelSelector && !showFileSuggestions && key.ctrl && inputStr === "b") {
      setShowSidebar((p) => !p);
      return;
    }
    if (!showCommandList) return;
    if (key.upArrow) setSelectedCommandIndex((p) => p > 0 ? p - 1 : COMMANDS.length - 1);
    else if (key.downArrow) setSelectedCommandIndex((p) => p < COMMANDS.length - 1 ? p + 1 : 0);
    else if (key.return) {
      const selected = COMMANDS[selectedCommandIndex];
      if (selected) setInput(selected.name + " ");
      setShowCommandList(false);
    } else if (key.escape) setShowCommandList(false);
  });
  useInput((input2, key) => {
    if (pendingConfirmation) return;
    if (!showModelSelector || availableModels.length === 0) return;
    const visibleModels = 8;
    if (key.upArrow) {
      setModelSelectorIndex((p) => {
        const newIndex = p > 0 ? p - 1 : availableModels.length - 1;
        if (newIndex < modelScrollOffset) setModelScrollOffset(newIndex);
        return newIndex;
      });
    } else if (key.downArrow) {
      setModelSelectorIndex((p) => {
        const newIndex = p < availableModels.length - 1 ? p + 1 : 0;
        if (newIndex >= modelScrollOffset + visibleModels) setModelScrollOffset(newIndex - visibleModels + 1);
        return newIndex;
      });
    } else if (key.return) {
      const selected = availableModels[modelSelectorIndex];
      if (selected) {
        setModel(selected);
        setMessages((p) => [...p, { role: "system", content: `\u2713 Switched to ${selected}` }]);
        addInsight("success", selected);
      }
      setShowModelSelector(false);
      setModelScrollOffset(0);
    } else if (key.escape) {
      setShowModelSelector(false);
      setModelScrollOffset(0);
    }
  });
  useInput((char) => {
    if (pendingConfirmation) return;
    if (showModelSelector) return;
    if (char === "@" && !showFileSuggestions && !showCommandList) {
      setInput((p) => p + "@");
      setFileFilter("");
      getFiles().then((files) => {
        setFileSuggestions(files);
        setShowFileSuggestions(true);
        setSelectedFileIndex(0);
      });
    }
  });
  useInput((input2, key) => {
    if (pendingConfirmation) return;
    if (showModelSelector || showCommandList) return;
    if (!showFileSuggestions) return;
    const atIndex = input2.lastIndexOf("@");
    const afterAt = atIndex >= 0 ? input2.slice(atIndex + 1).toLowerCase() : "";
    if (key.upArrow) {
      setSelectedFileIndex((p) => p > 0 ? p - 1 : fileSuggestions.length - 1);
    } else if (key.downArrow) {
      setSelectedFileIndex((p) => p < fileSuggestions.length - 1 ? p + 1 : 0);
    } else if (key.return) {
      if (fileSuggestions[selectedFileIndex]) {
        setInput(input2.slice(0, atIndex) + fileSuggestions[selectedFileIndex] + " ");
      }
      setShowFileSuggestions(false);
      setFileFilter("");
    } else if (key.escape) {
      setShowFileSuggestions(false);
      setFileFilter("");
    } else if (key.tab && fileSuggestions.length > 0) {
      const selected = fileSuggestions[selectedFileIndex];
      if (selected) {
        setInput(input2.slice(0, atIndex) + selected + " ");
        setShowFileSuggestions(false);
        setFileFilter("");
      }
    }
  });
  useEffect(() => {
    if (showFileSuggestions) {
      const atIndex = input.lastIndexOf("@");
      if (atIndex >= 0) {
        const filter = input.slice(atIndex + 1).toLowerCase();
        setFileFilter(filter);
        setFileSuggestions((prev) => {
          if (!filter) return prev;
          return prev.filter((f) => f.toLowerCase().includes(filter));
        });
        setSelectedFileIndex(0);
      }
    }
  }, [input, showFileSuggestions]);
  useInput((input2, key) => {
    if (showModelSelector || showFileSuggestions || showCommandList) return;
    if (pendingConfirmation) {
      if (key.return || input2 === "y" || input2 === "Y") {
        pendingConfirmation.resolve(true);
        setPendingConfirmation(null);
      } else if (key.escape || input2 === "n" || input2 === "N") {
        pendingConfirmation.resolve(false);
        setPendingConfirmation(null);
      }
      return;
    }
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
    } else if (key.escape) setShowCommandList(false);
  });
  useEffect(() => {
    config.model = model;
  }, [model, config]);
  const getDirContext = async () => {
    try {
      const { stdout: tree } = await execPromise2('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | head -50');
      return `Files:
${tree.slice(0, 500)}`;
    } catch {
      return "Unable to read directory";
    }
  };
  const getFiles = async () => {
    try {
      const { stdout: stdout2 } = await execPromise2('find . -type f -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" -not -path "./.*" | head -30');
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
      return { ...prev, modifiedFiles: [...prev.modifiedFiles, { path: filePath, size, timestamp: /* @__PURE__ */ new Date() }] };
    });
  }, []);
  const extractFileReferences = async (text) => {
    const fileRegex = /@([^\s@]+)/g;
    const matches = [...text.matchAll(fileRegex)];
    if (matches.length === 0) return { cleanText: text, filesContent: "" };
    let filesContent = "";
    const cwd = process.cwd();
    for (const match of matches) {
      const filePath = match[1];
      if (!filePath) continue;
      try {
        const fullPath = path2.isAbsolute(filePath) ? filePath : path2.join(cwd, filePath);
        const content = await readFile(fullPath, "utf-8");
        filesContent += `

--- File: ${filePath} ---
${content}
--- End: ${filePath} ---
`;
      } catch {
        filesContent += `

--- File: ${filePath} ---
[File not found or unreadable]
--- End: ${filePath} ---
`;
      }
    }
    const cleanText = text.replace(fileRegex, "").trim();
    return { cleanText, filesContent };
  };
  const handleSubmit = async (value) => {
    if (!value) return;
    setCommandHistory((p) => [...p, value]);
    setHistoryIndex(-1);
    if (value.startsWith("/")) {
      if (value === "/abort" && stats.isThinking) {
        abortRequested.current = true;
        addInsight("warning", "Stopping...");
        setInput("");
        return;
      }
      handleCommand(value);
      setInput("");
      setShowCommandList(false);
      return;
    }
    if (stats.isThinking) {
      setQueuedMessages((p) => [...p, value]);
      addInsight("info", `Queued #${queuedMessages.length + 1}`);
      setInput("");
      return;
    }
    const { cleanText, filesContent } = await extractFileReferences(value);
    const enhancedContent = filesContent ? `${cleanText}

${filesContent}` : cleanText;
    const userMsg = { role: "user", content: enhancedContent };
    if (filesContent) {
      const fileCount = (value.match(/@([^\s@]+)/g) || []).length;
      addInsight("info", `Attached ${fileCount} file${fileCount > 1 ? "s" : ""}`);
    }
    setInput("");
    setMessageOffset(0);
    setStats((p) => ({ ...p, isThinking: true }));
    abortRequested.current = false;
    setCurrentThinking("");
    setCurrentContent("");
    setIsStreaming(true);
    clearPlan();
    const stepId = addStep(`Processing`);
    try {
      setIsPlanning(true);
      const plan = await generatePlan(value);
      if (abortRequested.current) throw new Error("Aborted");
      setPlanSteps(plan);
      setIsPlanning(false);
      const dirContext = await getDirContext();
      const systemMessage = { role: "system", content: `${agent.systemPrompt}

${dirContext}` };
      const chatMessages = [systemMessage, ...messages, userMsg];
      const historyOriginalLength = chatMessages.length;
      let toolsUsedTotal = 0, promptTokensTotal = 0, evalTokensTotal = 0, iteration = 0, planStepIndex = 0;
      const maxIterations = 10;
      while (iteration < maxIterations) {
        if (abortRequested.current) break;
        iteration++;
        setCurrentThinking("");
        setCurrentContent("");
        let responseText = "", thinkingText = "", iterationPromptTokens = 0, iterationEvalTokens = 0, pendingToolCalls = [];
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
          if (chunk.toolCalls?.length) pendingToolCalls = chunk.toolCalls;
          if (chunk.done) {
            iterationPromptTokens = chunk.promptTokens || 0;
            iterationEvalTokens = chunk.evalTokens || 0;
            promptTokensTotal = iterationPromptTokens;
            evalTokensTotal += iterationEvalTokens;
            setStats((p) => ({ ...p, promptTokens: iterationPromptTokens, evalTokens: p.evalTokens + iterationEvalTokens, maxPromptTokens: Math.max(p.maxPromptTokens, iterationPromptTokens) }));
          }
        }
        if (abortRequested.current) break;
        const toolCalls = pendingToolCalls;
        if (!toolCalls?.length) {
          if (responseText) chatMessages.push({ role: "assistant", content: responseText });
          break;
        }
        chatMessages.push({ role: "assistant", content: responseText || "Executing...", tool_calls: toolCalls });
        for (const toolCall of toolCalls) {
          if (abortRequested.current) break;
          toolsUsedTotal++;
          const toolName = toolCall.function.name, args = toolCall.function.arguments || {};
          if (planStepIndex < planSteps.length) updatePlanStep(planStepIndex, "running");
          setStats((p) => ({ ...p, currentJob: `${toolName}()` }));
          const previewId = addToolPreview(toolName, args);
          let toolResult;
          try {
            toolResult = await toolExecutor.execute(toolName, args);
          } catch (e) {
            toolResult = { tool: toolName, success: false, error: e.message };
          }
          updateToolPreview(previewId, toolResult.result, toolResult.diff, !toolResult.success);
          if (toolResult.success) {
            if ((toolName === "write" || toolName === "edit" || toolName === "patch") && args.filePath) {
              const sizeMatch = toolResult.result?.match(/\((\d+)\s*bytes\)/);
              trackModifiedFile(args.filePath, sizeMatch?.[1] ? parseInt(sizeMatch[1]) : 0);
              addInsight("success", `${toolName} \u2192 ${args.filePath}`);
            }
          } else addInsight("error", `${toolName}: ${toolResult.error}`);
          if (planStepIndex < planSteps.length) updatePlanStep(planStepIndex, toolResult.success ? "done" : "error");
          planStepIndex++;
          setStats((p) => ({ ...p, currentJob: null }));
          chatMessages.push({ role: "tool", content: toolResult.success ? toolResult.result || "Done" : `Error: ${toolResult.error}`, tool_call_id: toolCall.id || `call_${toolsUsedTotal}`, diff: toolResult.diff });
        }
      }
      if (abortRequested.current) {
        addInsight("warning", "Stopped");
        chatMessages.push({ role: "system", content: "Stopped." });
      }
      for (let i = planStepIndex; i < planSteps.length; i++) updatePlanStep(i, "done");
      setIsStreaming(false);
      setIsPlanning(false);
      setCurrentThinking("");
      const newHistoryEntries = chatMessages.slice(historyOriginalLength - 1);
      setMessages((p) => [...p, ...newHistoryEntries]);
      setStats((p) => ({ ...p, isThinking: false, toolsUsed: p.toolsUsed + toolsUsedTotal, promptTokens: promptTokensTotal, maxPromptTokens: Math.max(p.maxPromptTokens, promptTokensTotal) }));
      updateStep(stepId, "done", `${toolsUsedTotal} tools`);
    } catch (e) {
      setIsStreaming(false);
      setIsPlanning(false);
      setCurrentThinking("");
      setMessages((p) => [...p, userMsg, { role: "assistant", content: `\u2717 Error: ${e.message}` }]);
      setStats((p) => ({ ...p, isThinking: false }));
      updateStep(stepId, "error", e.message);
      addInsight("error", e.message);
    }
  };
  useEffect(() => {
    if (!stats.isThinking && queuedMessages.length > 0 && !isProcessingQueue) {
      const [next, ...rest] = queuedMessages;
      if (next) {
        setQueuedMessages(rest);
        setIsProcessingQueue(true);
        setTimeout(() => handleSubmit(next), 100);
      }
    } else if (!stats.isThinking && queuedMessages.length === 0) setIsProcessingQueue(false);
  }, [stats.isThinking, queuedMessages, isProcessingQueue]);
  const handleCommand = (cmd) => {
    const [name, arg] = cmd.split(" ");
    switch (name) {
      case "/agent":
        if (arg && AGENTS[arg]) {
          setAgentKey(arg);
          addInsight("success", `Agent: ${arg}`);
        } else setMessages((p) => [...p, { role: "system", content: `Agents: ${Object.keys(AGENTS).join(", ")}` }]);
        break;
      case "/clear":
        setMessages([]);
        setQueuedMessages([]);
        setIsProcessingQueue(false);
        setCommandHistory([]);
        setHistoryIndex(-1);
        setPlanSteps([]);
        setToolPreviews([]);
        setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
        config.clearHistory();
        break;
      case "/new":
        setMessages([]);
        setQueuedMessages([]);
        setIsProcessingQueue(false);
        setCommandHistory([]);
        setHistoryIndex(-1);
        setPlanSteps([]);
        setToolPreviews([]);
        setStats({ currentJob: null, isThinking: false, toolsUsed: 0, promptTokens: 0, evalTokens: 0, maxPromptTokens: 0, modifiedFiles: [], steps: [], insights: [] });
        config.clearHistory();
        addInsight("success", "New session");
        break;
      case "/exit":
      case "/quit":
        exit();
        break;
      case "/models":
        if (arg === "list" || !arg) {
          ollama.listModels().then((models) => {
            setAvailableModels(models.map((m) => m.name));
            setShowModelSelector(true);
            setModelSelectorIndex(0);
            setModelScrollOffset(0);
          });
        } else {
          setModel(arg);
          addInsight("success", `Model: ${arg}`);
        }
        break;
      case "/host":
        if (arg) {
          config.host = arg;
          addInsight("success", `Host: ${arg}`);
        }
        break;
      case "/compact":
        if (messages.length <= 2) {
          setMessages((p) => [...p, { role: "system", content: "Not enough history" }]);
          break;
        }
        setMessages((p) => [...p, { role: "system", content: "\u23F3 Compacting..." }]);
        ollama.compactMessages(model, messages).then((compacted) => {
          const before = messages.filter((m) => m.role !== "system").length;
          const after = compacted.filter((m) => m.role !== "system").length;
          setMessages(compacted);
          setStats((p) => ({ ...p, promptTokens: 0, maxPromptTokens: 0 }));
          addInsight("success", `${before}\u2192${after} msgs`);
        }).catch((e) => setMessages((p) => [...p, { role: "system", content: `\u2717 Failed: ${e.message}` }]));
        break;
      case "/help":
        setMessages((p) => [...p, { role: "system", content: HELP_TEXT }]);
        break;
      default:
        setMessages((p) => [...p, { role: "system", content: `Unknown: ${name}` }]);
    }
  };
  const totalTokens = stats.promptTokens + stats.evalTokens;
  const tokenPercent = Math.round(totalTokens / contextWindow * 100);
  const displayedMessages = messages.slice(-visibleMessages);
  const renderHeader = () => /* @__PURE__ */ jsx(Box, { flexDirection: "column", paddingX: 1, children: /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", children: [
    /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "center", gap: 1, children: [
      /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.accent, children: "\u25C6" }),
      /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.accentBright, children: "TOONISE" }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "v0.1" })
    ] }),
    /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "center", gap: 2, children: [
      /* @__PURE__ */ jsx(Text, { color: THEME.textMuted, children: agent.name }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "|" }),
      /* @__PURE__ */ jsx(Text, { color: THEME.info, children: model }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "|" }),
      /* @__PURE__ */ jsx(Box, { flexDirection: "row", alignItems: "center", children: stats.isThinking ? /* @__PURE__ */ jsxs(Fragment, { children: [
        /* @__PURE__ */ jsx(Text, { color: THEME.warning, children: /* @__PURE__ */ jsx(Spinner, { type: "dots" }) }),
        /* @__PURE__ */ jsx(Text, { color: THEME.warning, children: " thinking" })
      ] }) : /* @__PURE__ */ jsx(Text, { color: THEME.success, children: "\u25CF ready" }) })
    ] })
  ] }) });
  const renderStatusBar = () => /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingX: 1, children: [
    /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "center", gap: 1, children: [
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "Tokens:" }),
      /* @__PURE__ */ jsx(Text, { color: tokenPercent > 80 ? THEME.error : tokenPercent > 50 ? THEME.warning : THEME.success, children: totalTokens.toLocaleString() }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "/" }),
      /* @__PURE__ */ jsxs(Text, { color: THEME.textMuted, children: [
        (contextWindow / 1e3).toFixed(0),
        "K"
      ] }),
      /* @__PURE__ */ jsxs(Text, { color: THEME.textDim, children: [
        "[",
        tokenPercent,
        "%]"
      ] }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "|" }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "Tools:" }),
      /* @__PURE__ */ jsx(Text, { color: THEME.info, children: stats.toolsUsed }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "|" }),
      /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "Files:" }),
      /* @__PURE__ */ jsx(Text, { color: THEME.highlight, children: stats.modifiedFiles.length })
    ] }),
    /* @__PURE__ */ jsxs(Box, { flexDirection: "row", alignItems: "center", gap: 1, children: [
      stats.isThinking && stats.currentJob && /* @__PURE__ */ jsxs(Text, { color: THEME.warning, children: [
        "\u25C9 ",
        stats.currentJob
      ] }),
      queuedMessages.length > 0 && !stats.isThinking && /* @__PURE__ */ jsxs(Text, { color: THEME.info, children: [
        "\u23F3 ",
        queuedMessages.length,
        " queued"
      ] })
    ] })
  ] });
  const renderMessage = (msg, idx) => {
    const isUser = msg.role === "user";
    const isSystem = msg.role === "system";
    const isTool = msg.role === "tool";
    const maxWidth = chatWidth - 4;
    const content = truncate(msg.content, maxWidth * 3);
    if (isTool) {
      return /* @__PURE__ */ jsx(Box, { flexDirection: "column", marginBottom: 1, children: /* @__PURE__ */ jsx(Box, { paddingLeft: 1, children: /* @__PURE__ */ jsxs(Text, { color: THEME.success, dimColor: true, children: [
        "  \u2713 ",
        truncate(content.replace(/\n/g, " "), maxWidth - 4)
      ] }) }) }, idx);
    }
    if (isSystem) {
      return /* @__PURE__ */ jsx(Box, { flexDirection: "column", marginBottom: 1, children: /* @__PURE__ */ jsx(Box, { paddingLeft: 1, children: /* @__PURE__ */ jsxs(Text, { color: THEME.textDim, dimColor: true, children: [
        "\u25C6 ",
        content
      ] }) }) }, idx);
    }
    return /* @__PURE__ */ jsx(Box, { flexDirection: "column", marginBottom: 1, children: /* @__PURE__ */ jsx(Box, { flexDirection: "row", justifyContent: isUser ? "flex-end" : "flex-start", children: /* @__PURE__ */ jsx(
      Box,
      {
        paddingLeft: isUser ? 0 : 1,
        paddingRight: isUser ? 1 : 0,
        children: isUser ? /* @__PURE__ */ jsxs(Box, { flexDirection: "column", alignItems: "flex-end", children: [
          /* @__PURE__ */ jsx(Text, { color: THEME.accentDim, children: "\u250C\u2500" }),
          /* @__PURE__ */ jsx(Text, { color: THEME.text, children: content })
        ] }) : /* @__PURE__ */ jsxs(Box, { flexDirection: "column", children: [
          /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "\u2514\u2500" }),
          /* @__PURE__ */ jsx(Text, { color: THEME.text, children: content })
        ] })
      }
    ) }) }, idx);
  };
  const renderSidebar = () => {
    if (!sidebarVisible) return null;
    return /* @__PURE__ */ jsxs(
      Box,
      {
        width: SIDEBAR_WIDTH,
        flexDirection: "column",
        paddingX: 1,
        borderStyle: "single",
        borderLeft: true,
        borderColor: THEME.border,
        children: [
          /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginBottom: 1, children: [
            /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.accent, children: "\u2574CONTEXT\u2574" }),
            /* @__PURE__ */ jsx(Box, { flexDirection: "row", children: /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: progressBar(tokenPercent, 20) }) }),
            /* @__PURE__ */ jsxs(Text, { color: THEME.textMuted, children: [
              totalTokens.toLocaleString(),
              " / ",
              (contextWindow / 1e3).toFixed(0),
              "K"
            ] })
          ] }),
          showModelSelector ? /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginBottom: 1, children: [
            /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.accent, children: "\u2574MODELS\u2574" }),
            availableModels.slice(modelScrollOffset, modelScrollOffset + 8).map((name, i) => {
              const actualIndex = modelScrollOffset + i;
              const isSelected = actualIndex === modelSelectorIndex;
              return /* @__PURE__ */ jsxs(Text, { color: isSelected ? THEME.accent : THEME.textMuted, children: [
                isSelected ? "\u25B8" : " ",
                " ",
                truncate(name, SIDEBAR_WIDTH - 4)
              ] }, actualIndex);
            }),
            availableModels.length > 8 && /* @__PURE__ */ jsxs(Text, { color: THEME.textDim, children: [
              modelScrollOffset > 0 ? "\u2191 " : "",
              modelScrollOffset + 8 < availableModels.length ? "\u2193" : ""
            ] })
          ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
            planSteps.length > 0 && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginBottom: 1, children: [
              /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.accent, children: "\u2574PLAN\u2574" }),
              planSteps.slice(0, 5).map((step, i) => /* @__PURE__ */ jsxs(Text, { color: getStatusColor(step.status), children: [
                getStatusIcon(step.status),
                " ",
                truncate(step.description, SIDEBAR_WIDTH - 4)
              ] }, step.id))
            ] }),
            toolPreviews.length > 0 && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginBottom: 1, children: [
              /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.info, children: "\u2574TOOLS\u2574" }),
              toolPreviews.map((preview) => /* @__PURE__ */ jsxs(Text, { color: getStatusColor(preview.status), children: [
                getStatusIcon(preview.status),
                " ",
                preview.tool
              ] }, preview.id))
            ] }),
            stats.insights.length > 0 && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginBottom: 1, children: [
              /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.highlight, children: "\u2574INSIGHTS\u2574" }),
              stats.insights.slice(-3).map((insight, i) => /* @__PURE__ */ jsxs(Text, { color: insight.type === "success" ? THEME.success : insight.type === "warning" ? THEME.warning : insight.type === "error" ? THEME.error : THEME.info, children: [
                getStatusIcon(insight.type),
                " ",
                truncate(insight.message, SIDEBAR_WIDTH - 4)
              ] }, i))
            ] }),
            stats.modifiedFiles.length > 0 && /* @__PURE__ */ jsxs(Box, { flexDirection: "column", children: [
              /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.success, children: "\u2574FILES\u2574" }),
              stats.modifiedFiles.slice(-4).map((file, i) => /* @__PURE__ */ jsxs(Text, { color: THEME.textMuted, children: [
                "\u25E6 ",
                truncate(file.path, SIDEBAR_WIDTH - 6)
              ] }, i))
            ] })
          ] })
        ]
      }
    );
  };
  const renderCommandList = () => /* @__PURE__ */ jsxs(
    Box,
    {
      flexDirection: "column",
      borderStyle: "round",
      borderColor: THEME.accent,
      paddingX: 1,
      marginTop: 1,
      children: [
        /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.accent, children: "Commands" }),
        COMMANDS.slice(0, 8).map((cmd, i) => /* @__PURE__ */ jsxs(Text, { color: i === selectedCommandIndex ? THEME.accent : THEME.textMuted, children: [
          i === selectedCommandIndex ? "\u25B8" : " ",
          " ",
          cmd.name,
          /* @__PURE__ */ jsxs(Text, { color: THEME.textDim, children: [
            " - ",
            cmd.desc
          ] })
        ] }, i))
      ]
    }
  );
  const renderFileSuggestions = () => /* @__PURE__ */ jsxs(
    Box,
    {
      flexDirection: "column",
      borderStyle: "round",
      borderColor: THEME.info,
      paddingX: 1,
      marginTop: 1,
      children: [
        /* @__PURE__ */ jsxs(Text, { bold: true, color: THEME.info, children: [
          "Files ",
          fileFilter ? `(filter: "${fileFilter}")` : ""
        ] }),
        fileSuggestions.length === 0 ? /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "No matches" }) : fileSuggestions.slice(0, 8).map((file, i) => /* @__PURE__ */ jsxs(Text, { color: i === selectedFileIndex ? THEME.accent : THEME.textMuted, children: [
          i === selectedFileIndex ? "\u25B8" : " ",
          " ",
          truncate(file, chatWidth - 6)
        ] }, i)),
        /* @__PURE__ */ jsx(Text, { color: THEME.textDim, children: "\u2191\u2193 navigate \u2022 Tab complete \u2022 Enter select \u2022 Esc close" })
      ]
    }
  );
  return /* @__PURE__ */ jsxs(
    Box,
    {
      flexDirection: "column",
      height: terminalHeight,
      backgroundColor: THEME.bg,
      children: [
        /* @__PURE__ */ jsx(
          Box,
          {
            borderBottom: true,
            borderStyle: "single",
            borderColor: THEME.border,
            children: renderHeader()
          }
        ),
        /* @__PURE__ */ jsxs(
          Box,
          {
            borderStyle: "single",
            borderColor: THEME.border,
            flexGrow: 1,
            children: [
              /* @__PURE__ */ jsxs(Box, { flexDirection: "column", width: chatWidth, paddingX: 1, children: [
                /* @__PURE__ */ jsxs(Box, { flexDirection: "column", flexGrow: 1, justifyContent: "flex-end", children: [
                  displayedMessages.map((msg, i) => renderMessage(msg, i)),
                  isStreaming && currentContent && /* @__PURE__ */ jsx(Box, { flexDirection: "column", marginBottom: 1, children: /* @__PURE__ */ jsxs(Text, { color: THEME.accent, children: [
                    "\u2514\u2500 ",
                    truncate(currentContent.slice(-200), chatWidth - 4)
                  ] }) })
                ] }),
                /* @__PURE__ */ jsxs(Box, { flexDirection: "column", marginTop: 1, children: [
                  pendingConfirmation && /* @__PURE__ */ jsxs(
                    Box,
                    {
                      flexDirection: "column",
                      borderStyle: "round",
                      borderColor: THEME.warning,
                      paddingX: 1,
                      marginBottom: 1,
                      children: [
                        /* @__PURE__ */ jsx(Text, { bold: true, color: THEME.warning, children: "\u26A0 PRIVILEGED OPERATION" }),
                        /* @__PURE__ */ jsxs(Text, { color: THEME.text, children: [
                          "Tool: ",
                          pendingConfirmation.tool
                        ] }),
                        /* @__PURE__ */ jsx(Text, { color: THEME.textMuted, children: JSON.stringify(pendingConfirmation.args, null, 2) }),
                        /* @__PURE__ */ jsx(Box, { marginTop: 1, children: /* @__PURE__ */ jsx(Text, { color: THEME.accent, children: "Confirm? [Y/n]" }) })
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxs(
                    Box,
                    {
                      flexDirection: "row",
                      alignItems: "center",
                      borderStyle: "round",
                      borderColor: stats.isThinking ? THEME.warning : THEME.border,
                      children: [
                        /* @__PURE__ */ jsxs(Text, { color: THEME.accent, children: [
                          stats.isThinking ? "\u25C9" : ">",
                          " "
                        ] }),
                        /* @__PURE__ */ jsx(
                          TextInput,
                          {
                            value: input,
                            onChange: (val) => {
                              setInput(val);
                              if (val === "/") {
                                setShowCommandList(true);
                                setSelectedCommandIndex(0);
                                setShowFileSuggestions(false);
                              } else if (!val.includes("@") && showFileSuggestions) {
                                setShowFileSuggestions(false);
                              } else {
                                setShowCommandList(false);
                              }
                            },
                            onSubmit: (val) => {
                              setShowCommandList(false);
                              setShowFileSuggestions(false);
                              handleSubmit(val);
                            },
                            placeholder: ""
                          }
                        )
                      ]
                    }
                  ),
                  showCommandList && renderCommandList(),
                  showFileSuggestions && fileSuggestions.length > 0 && renderFileSuggestions()
                ] })
              ] }),
              renderSidebar()
            ]
          }
        ),
        /* @__PURE__ */ jsx(
          Box,
          {
            borderTop: true,
            borderStyle: "single",
            borderColor: THEME.border,
            children: renderStatusBar()
          }
        )
      ]
    }
  );
};

// src/index.ts
var program = new Command();
program.name("toonise").description("A high-performance CLI developer assistant").version("0.1.0").action(() => {
  render(React2.createElement(App));
});
program.parse(process.argv);
