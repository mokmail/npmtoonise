# Toonise CLI Assistant - Exhaustive Development Plan

## 1. Project Overview
`toonise` is a CLI-based developer assistant providing a rich TUI experience, powered by local or remote Ollama models. It supports 7 distinct agents with specific roles.

## 2. Technical Stack
- **Runtime:** Node.js (Latest LTS)
- **Language:** TypeScript
- **TUI Framework:** Ink (React-based terminal components)
- **CLI Framework:** Commander.js
- **LLM SDK:** Ollama (ollama-js)
- **Styling & UI:**
  - `chalk`: Terminal colors
  - `boxen`: Layout boxes/borders
  - `ink-spinner`: Loading indicators
  - `ink-text-input`: User input handling
  - `lucide-node`: Symbol representation (optional fallback for non-Unicode)
- **State Management:** Zustand (for global application state)
- **Utility Libraries:**
  - `zod`: Schema validation for tool outputs
  - `conf`: For user settings persistence
  - `fs-extra`: Enhanced filesystem operations

## 3. Architecture: Multi-Agent System
The assistant uses a **System Prompt Router**. Each agent is an instance of a configuration that includes:
1.  **System Prompt**: The "identity" of the agent.
2.  **Tool Access**: Permissions for filesystem or shell execution.
3.  **UI Flavor**: Specific colors or indicators for the TUI.

### Agents Registry:
| Agent | Role Name | System Prompt Strategy | Permissions |
| :--- | :--- | :--- | :--- |
| **build** | Implementation | Focus on scaffolding, dependency management, and direct code generation. | Full (File Write, Shell Exec) |
| **plan** | Architect | Focus on analyzing project requirements and creating structured roadmaps. | Read-only (File Read, Glob) |
| **chat** | Assistant | General conversation without specific technical task orientation. | Minimal |
| **summarize** | Compressor | Aggregates and condenses large volumes of text/code. | Read-only |
| **code** | Refiner | Specialized in bug fixing, refactoring, and code performance optimization. | Full (File Edit, Lint) |
| **general** | Multi-tool | Balanced capabilities for various tasks. | Standard |
| **review** | Auditor | Focus on security patterns, readability, and consistency with existing code. | Read-only |

## 4. TUI Layout (Ink Components)
- `<App />`: Main container with global state provider.
- `<Header />`: Displays current agent, model name, and connection status.
- `<ChatArea />`: Scrollable list of `<Message />` components.
- `<Message />`: Handles markdown rendering and syntax highlighting for code blocks.
- `<InputBar />`: Interactive text input with history navigation and command support (`/agent`).
- `<StatusBar />`: Displays "Thinking..." or "Agent: Build" state.

## 5. Development Roadmap

### Phase 1: Project Foundation (Scaffolding)
1. Initialize `npm` project with `typescript`.
2. Configure `tsconfig.json` for ESM support.
3. Setup `commander` to handle `toonise tui` and subcommands like `toonise config`.
4. Define the `package.json` entry point for global installation.

### Phase 2: Core TUI Development
1. Implement the `<Layout />` with `ink`.
2. Create a reactive state for `messages`.
3. Build the `TextInput` handler with arrow-key history support.
4. Add basic "echo" logic to test the UI flow.

### Phase 3: Ollama Integration
1. Implement `OllamaClient` class.
2. Logic for auto-detecting local Ollama on `localhost:11434`.
3. Support for streaming responses (updating state per chunk).
4. Error handling for connection failures.

### Phase 4: Agent & Command System
1. Create `AgentManager` to switch system prompts.
2. Implement command parsing in the input bar (e.g., `/agent plan`).
3. Logic for the `build` agent to suggest terminal commands.
4. Confirmation prompt for executing suggested commands.

### Phase 5: Persistence & History
1. Setup `conf` for storing default model, API endpoint, and history.
2. Logic to load/save chat history per project/session.

### Phase 6: Final Polishing & Build
1. Bundle using `esbuild` for speed.
2. Finalize `README.md`.
3. Test globally via `npm link`.

## 6. Security Considerations
- Any shell execution suggested by an agent MUST be confirmed by the user.
- Filesystem writes are only allowed within the current project directory.
- No secrets/keys are sent to Ollama (unless specified by the user in chat).
