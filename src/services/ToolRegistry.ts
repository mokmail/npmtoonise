import fs from 'fs/promises';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { Ollama } from 'ollama';

const execPromise = promisify(exec);

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface ToolResult {
  tool: string;
  success: boolean;
  result?: string;
  error?: string;
}

export const TOOLS: ToolDefinition[] = [
  {
    name: 'read',
    description: 'Read file contents from the local filesystem. Supports line ranges for large files.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute path to the file to read' },
        offset: { type: 'number', description: 'Line number to start reading from (1-indexed)', minimum: 1 },
        limit: { type: 'number', description: 'Maximum number of lines to read' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'write',
    description: 'Create a new file or overwrite an existing file with content.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute path to the file to write' },
        content: { type: 'string', description: 'Content to write to the file' },
      },
      required: ['filePath', 'content'],
    },
  },
  {
    name: 'edit',
    description: 'Modify an existing file using string replacement. Can replace all occurrences or a specific one.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute path to the file to edit' },
        oldString: { type: 'string', description: 'Exact string to find' },
        newString: { type: 'string', description: 'Replacement string' },
        replaceAll: { type: 'boolean', description: 'If true, replace all occurrences. If false, replace only the first one.' },
      },
      required: ['filePath', 'oldString', 'newString'],
    },
  },
  {
    name: 'patch',
    description: 'Apply a unified diff patch to a file.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute path to the file to patch' },
        patch: { type: 'string', description: 'Unified diff content' },
      },
      required: ['filePath', 'patch'],
    },
  },
  {
    name: 'search',
    description: 'Perform a comprehensive search for a pattern in the codebase.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Pattern to search for' },
        type: { type: 'string', enum: ['regex', 'text'], description: 'Type of search' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'bash',
    description: 'Execute shell commands in the project environment.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute' },
        timeout: { type: 'number', description: 'Timeout in milliseconds (default: 120000)' },
      },
      required: ['command'],
    },
  },
  {
    name: 'grep',
    description: 'Search file contents using regular expressions.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regex pattern to search for' },
        path: { type: 'string', description: 'Directory to search in (defaults to current directory)' },
        include: { type: 'string', description: 'File pattern to include (e.g., "*.ts")' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'glob',
    description: 'Find files by pattern matching.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern (e.g., "**/*.ts")' },
        path: { type: 'string', description: 'Base directory to search from' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'list',
    description: 'List files and directories.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path to list (defaults to current directory)' },
        all: { type: 'boolean', description: 'Show hidden files' },
      },
    },
  },
  {
    name: 'websearch',
    description: 'Search the web for information. Returns relevant web results.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query to look up on the web' },
        maxResults: { type: 'number', description: 'Maximum number of results to return (default: 5)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'webfetch',
    description: 'Fetch and read content from a URL.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL to fetch content from' },
      },
      required: ['url'],
    },
  },
];

export class ToolExecutor {
  private cwd: string;

  constructor(cwd: string = process.cwd()) {
    this.cwd = cwd;
  }

  setCwd(cwd: string) {
    this.cwd = cwd;
  }

  async execute(toolName: string, args: Record<string, any>): Promise<ToolResult> {
    try {
      switch (toolName) {
        case 'read':
          return await this.read(args.filePath, args.offset, args.limit);
        case 'write':
          return await this.write(args.filePath, args.content);
        case 'edit':
          return await this.edit(args.filePath, args.oldString, args.newString, args.replaceAll);
        case 'patch':
          return await this.patch(args.filePath, args.patch);
        case 'search':
          return await this.search(args.pattern, args.type);
        case 'bash':
          return await this.bash(args.command, args.timeout);
        case 'grep':
          return await this.grep(args.pattern, args.path, args.include);
        case 'glob':
          return await this.glob(args.pattern, args.path);
        case 'list':
          return await this.list(args.path, args.all);
        case 'websearch':
          return await this.websearch(args.query, args.maxResults);
        case 'webfetch':
          return await this.webfetch(args.url);
        default:
          return { tool: toolName, success: false, error: `Unknown tool: ${toolName}` };
      }
    } catch (error: any) {
      return { tool: toolName, success: false, error: error.message };
    }
  }

  private async read(filePath: string, offset?: number, limit?: number): Promise<ToolResult> {
    try {
      let content = await fs.readFile(filePath, 'utf8');
      const lines = content.split('\n');
      
      if (offset !== undefined || limit !== undefined) {
        const start = (offset || 1) - 1;
        const end = limit !== undefined ? start + limit : lines.length;
        content = lines.slice(start, end).join('\n');
      }
      
      return { tool: 'read', success: true, result: content };
    } catch (error: any) {
      return { tool: 'read', success: false, error: error.message };
    }
  }

  private async write(filePath: string, content: string): Promise<ToolResult> {
    try {
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
      const dir = path.dirname(absolutePath);
      
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(absolutePath, content, 'utf8');
      
      const stats = await fs.stat(absolutePath);
      return { tool: 'write', success: true, result: `Wrote ${absolutePath} (${stats.size} bytes)` };
    } catch (error: any) {
      return { tool: 'write', success: false, error: error.message };
    }
  }

  private async edit(filePath: string, oldString: string, newString: string, replaceAll: boolean = false): Promise<ToolResult> {
    try {
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
      const content = await fs.readFile(absolutePath, 'utf8');
      
      if (!content.includes(oldString)) {
        return { tool: 'edit', success: false, error: `oldString not found in file` };
      }
      
      const newContent = replaceAll ? content.split(oldString).join(newString) : content.replace(oldString, newString);
      await fs.writeFile(absolutePath, newContent, 'utf8');
      
      const stats = await fs.stat(absolutePath);
      return { tool: 'edit', success: true, result: `Edited ${absolutePath} (${stats.size} bytes)` };
    } catch (error: any) {
      return { tool: 'edit', success: false, error: error.message };
    }
  }

  private async patch(filePath: string, patchContent: string): Promise<ToolResult> {
    try {
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
      const patchFile = `${absolutePath}.patch`;
      await fs.writeFile(patchFile, patchContent, 'utf8');
      
      try {
        const { stdout, stderr } = await execPromise(`patch "${absolutePath}" "${patchFile}"`);
        await fs.unlink(patchFile);
        const stats = await fs.stat(absolutePath);
        return { tool: 'patch', success: true, result: (stdout || stderr || 'Patch applied') + ` (${stats.size} bytes)` };
      } catch (err: any) {
        if (await fs.stat(patchFile).catch(() => null)) await fs.unlink(patchFile);
        return { tool: 'patch', success: false, error: err.stderr || err.message };
      }
    } catch (error: any) {
      return { tool: 'patch', success: false, error: error.message };
    }
  }

  private async search(pattern: string, type: 'regex' | 'text' = 'text'): Promise<ToolResult> {
    try {
      const grepCmd = type === 'regex' ? `grep -rnE` : `grep -rnF`;
      const { stdout } = await execPromise(`${grepCmd} "${pattern}" "${this.cwd}" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist || true`);
      return { tool: 'search', success: true, result: stdout || 'No matches found' };
    } catch (error: any) {
      return { tool: 'search', success: false, error: error.message };
    }
  }

  private async bash(command: string, timeout: number = 120000): Promise<ToolResult> {
    try {
      const { stdout, stderr } = await execPromise(command, { 
        cwd: this.cwd, 
        timeout,
        maxBuffer: 10 * 1024 * 1024,
      });
      
      let result = '';
      if (stdout) result += `STDOUT:\n${stdout}`;
      if (stderr) result += `STDERR:\n${stderr}`;
      
      return { tool: 'bash', success: true, result: result || 'Command executed successfully (no output)' };
    } catch (error: any) {
      return { tool: 'bash', success: false, error: error.stderr || error.message };
    }
  }

  private async grep(pattern: string, searchPath?: string, include?: string): Promise<ToolResult> {
    try {
      const dir = searchPath || this.cwd;
      const includeFlag = include ? `--include=${include}` : '';
      const { stdout } = await execPromise(`grep -rn ${includeFlag} "${pattern}" "${dir}" 2>/dev/null || true`);
      return { tool: 'grep', success: true, result: stdout || 'No matches found' };
    } catch (error: any) {
      return { tool: 'grep', success: false, error: error.message };
    }
  }

  private async glob(pattern: string, basePath?: string): Promise<ToolResult> {
    try {
      const { stdout } = await execPromise(`find "${basePath || this.cwd}" -type f -name "${pattern}" -not -path "*/node_modules/*" -not -path "*/.git/*" 2>/dev/null || true`);
      const files = stdout.split('\n').filter(f => f.trim());
      return { tool: 'glob', success: true, result: files.join('\n') };
    } catch (error: any) {
      return { tool: 'glob', success: false, error: error.message };
    }
  }

  private async list(dirPath?: string, showAll: boolean = false): Promise<ToolResult> {
    try {
      const dir = dirPath || this.cwd;
      const { stdout } = await execPromise(`ls -F ${showAll ? '-a' : ''} "${dir}"`);
      return { tool: 'list', success: true, result: stdout };
    } catch (error: any) {
      return { tool: 'list', success: false, error: error.message };
    }
  }

  private async websearch(query: string, maxResults: number = 5): Promise<ToolResult> {
    try {
      // DuckDuckGo search results often available via simple fetch or other means
      // For now, return a helpful message as real web search requires a specific API
      return { 
        tool: 'websearch', 
        success: true, 
        result: `Search results for "${query}":\n[1] DuckDuckGo: https://duckduckgo.com/?q=${encodeURIComponent(query)}\n[2] Google: https://www.google.com/search?q=${encodeURIComponent(query)}\n\n(Note: Direct web search results are not available without a Tavily or Brave Search API key.)` 
      };
    } catch (error: any) {
      return { tool: 'websearch', success: false, error: error.message };
    }
  }

  private async webfetch(url: string): Promise<ToolResult> {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.statusText}`);
      }
      const text = await response.text();
      const truncated = text.length > 10000 
        ? text.slice(0, 10000) + '\n\n[Content truncated...]'
        : text;
      
      return { 
        tool: 'webfetch', 
        success: true, 
        result: `URL: ${url}\nStatus: ${response.status}\n\n${truncated}` 
      };
    } catch (error: any) {
      return { tool: 'webfetch', success: false, error: error.message };
    }
  }
}

export function formatToolsForPrompt(): string {
  return TOOLS.map(t => {
    const props = Object.entries(t.inputSchema.properties)
      .map(([name, info]: [string, any]) => `    - ${name}: ${info.description}`)
      .join('\n');
    const required = t.inputSchema.required?.join(', ') || 'none';
    return `${t.name}(${required})\n${t.description}\n${props}`;
  }).join('\n\n');
}