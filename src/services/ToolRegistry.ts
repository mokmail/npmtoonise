import fs from 'fs/promises';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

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
    description: 'Modify an existing file using exact string replacement. Use for small targeted changes.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Absolute path to the file to edit' },
        oldString: { type: 'string', description: 'Exact string to find and replace' },
        newString: { type: 'string', description: 'Replacement string' },
      },
      required: ['filePath', 'oldString', 'newString'],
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
          return await this.edit(args.filePath, args.oldString, args.newString);
        case 'bash':
          return await this.bash(args.command, args.timeout);
        case 'grep':
          return await this.grep(args.pattern, args.path, args.include);
        case 'glob':
          return await this.glob(args.pattern, args.path);
        case 'list':
          return await this.list(args.path, args.all);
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

  private async edit(filePath: string, oldString: string, newString: string): Promise<ToolResult> {
    try {
      const absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.cwd, filePath);
      const content = await fs.readFile(absolutePath, 'utf8');
      
      if (!content.includes(oldString)) {
        return { tool: 'edit', success: false, error: `oldString not found in file` };
      }
      
      const newContent = content.replace(oldString, newString);
      await fs.writeFile(absolutePath, newContent, 'utf8');
      
      return { tool: 'edit', success: true, result: `Edited ${absolutePath}` };
    } catch (error: any) {
      return { tool: 'edit', success: false, error: error.message };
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