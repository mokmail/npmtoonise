import { parseActions } from './src/utils/ToolParser.js';

const testText = `
I will update the file now.

<!-- FILE: src/test.txt -->
\`\`\`typescript
console.log("hello");
\`\`\`

And a shell command:
\`\`\`bash
ls -la
\`\`\`
`;

const actions = parseActions(testText);
console.log('Parsed Actions:', JSON.stringify(actions, null, 2));

if (actions.length === 2) {
  console.log('SUCCESS: Both actions parsed.');
} else {
  console.log('FAILURE: Expected 2 actions, found ' + actions.length);
}
