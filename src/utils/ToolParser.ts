export type ActionType = 'shell' | 'write';

export interface SuggestedAction {
  type: ActionType;
  command: string;
  path?: string;
  content?: string;
}

export const parseActions = (text: string): SuggestedAction[] => {
  const actions: SuggestedAction[] = [];
  
  // Unified regex that captures both bash blocks and file blocks in document order
  const unifiedRegex = /(?:```(?:bash|sh)\n([\s\S]*?)```|<!--\s*FILE:\s*([^\s>]+)\s*-->\s*[\r\n]+```(?:\w+)?[\r\n]+([\s\S]*?)```)/g;
  let match;
  
  while ((match = unifiedRegex.exec(text)) !== null) {
    if (match[1] !== undefined) {
      // Bash block
      const cmd = match[1]?.trim();
      if (cmd) {
        actions.push({ type: 'shell', command: cmd });
      }
    } else if (match[2] !== undefined && match[3] !== undefined) {
      // File block
      const filePath = match[2]?.trim();
      const content = match[3];
      if (filePath && content !== undefined) {
        actions.push({ 
          type: 'write', 
          path: filePath, 
          content: content.endsWith('\n') ? content : content + '\n',
          command: `Write to ${filePath}` 
        });
      }
    }
  }
  
  return actions;
};
