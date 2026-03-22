import { Command } from 'commander';
import React from 'react';
import { render } from 'ink';
import { App } from './tui/App.js';

const program = new Command();

program
  .name('toonise')
  .description('A high-performance CLI developer assistant')
  .version('0.1.0')
  .action(() => {
    render(React.createElement(App));
  });

program.parse(process.argv);