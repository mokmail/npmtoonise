import Conf from 'conf';

interface ConfigSchema {
  model: string;
  host: string;
  history: Array<{ 
    role: string; 
    content: string; 
    tool_calls?: any[]; 
    tool_call_id?: string;
    diff?: string;
  }>;
}

const schema: any = {
  model: {
    type: 'string',
    default: 'llama3',
  },
  host: {
    type: 'string',
    default: 'http://localhost:11434',
  },
  history: {
    type: 'array',
    default: [],
    items: {
      type: 'object',
      properties: {
        role: { type: 'string' },
        content: { type: 'string' },
        tool_calls: { type: 'array' },
        tool_call_id: { type: 'string' },
        diff: { type: 'string' },
      },
    },
  },
};

export class ConfigService {
  private conf: Conf<ConfigSchema>;

  constructor() {
    this.conf = new Conf<ConfigSchema>({
      projectName: 'toonise',
      schema,
    });
  }

  get model() {
    return this.conf.get('model');
  }

  set model(value: string) {
    this.conf.set('model', value);
  }

  get host() {
    return this.conf.get('host');
  }

  set host(value: string) {
    this.conf.set('host', value);
  }

  get history() {
    return this.conf.get('history');
  }

  set history(value: Array<{ role: string; content: string }>) {
    this.conf.set('history', value);
  }

  clearHistory() {
    this.conf.set('history', []);
  }
}
