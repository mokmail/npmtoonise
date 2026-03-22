# Toonise

A high-performance CLI developer assistant with a modern terminal UI powered by local LLMs via Ollama.

## Features

- **Modern TUI** - Beautiful terminal interface with syntax highlighting, progress indicators, and real-time updates
- **Multi-Agent Support** - Switch between specialized agents (build, explore, etc.)
- **File Operations** - Read, write, edit files with diff support
- **Code Search** - Grep and glob for finding code patterns
- **Shell Integration** - Execute bash commands safely
- **Web Tools** - Fetch URLs for documentation lookup
- **Context Management** - Automatic context window tracking and compaction
- **Tool Previews** - Real-time tool execution status in sidebar

## Prerequisites

- Node.js 18+
- [Ollama](https://ollama.ai) installed and running

## Installation

```bash
npm install -g toonise
```

## Usage

```bash
toonise
```

### Commands

| Command | Description |
|---------|-------------|
| `/agent [name]` | Switch agent (build, explore, etc.) |
| `/models [name]` | Switch model |
| `/host [url]` | Change Ollama host |
| `/compact` | Compact conversation history |
| `/clear` | Clear chat |
| `/new` | Start new session |
| `/abort` | Stop current AI processing |
| `/exit` | Exit application |

### Keyboard Shortcuts

- `Ctrl+B` - Toggle sidebar
- `Up/Down Arrow` - Command history
- `Escape` - Close dialogs

## Configuration

Toonise stores configuration in `~/.config/toonise/`:

- `config.json` - Settings (model, host, etc.)
- `history.json` - Conversation history

## Available Tools

The AI can use these tools to assist you:

| Tool | Description |
|------|-------------|
| `read` | Read file contents (text, PDF, DOCX, XLSX) |
| `write` | Create or overwrite files |
| `edit` | String replacement in files |
| `patch` | Apply unified diff patches |
| `grep` | Search file contents |
| `glob` | Find files by pattern |
| `bash` | Execute shell commands |
| `webfetch` | Fetch URL content |

## Development

```bash
# Clone the repository
git clone https://github.com/anomaly/toonise.git
cd toonise

# Install dependencies
npm install

# Run in development
npm run dev

# Build
npm run build
```

## License

MIT

## Contributing

Contributions are welcome! Please read our contributing guidelines before submitting PRs.

## Support

- GitHub Issues: https://github.com/anomaly/toonise/issues
- Documentation: https://github.com/anomaly/toonise#readme