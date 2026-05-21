export type TriggerType = 'wati_message_received' | 'webhook_received' | 'tag_added';

export interface TriggerConfigMap {
  wati_message_received: {
    matchType: 'exact' | 'contains' | 'regex' | 'any';
    value: string;
  };
  webhook_received: {
    path: string;
  };
  tag_added: {
    tagName: string;
  };
}

export interface TriggerNode {
  id: string;
  type: TriggerType;
  config: TriggerConfigMap[TriggerType];
}

export type ActionType =
  | 'send_message'
  | 'condition_branch'
  | 'ai_agent'
  | 'add_tag'
  | 'remove_tag'
  | 'update_variable'
  | 'delay'
  | 'http_request';

export interface ActionConfigMap {
  send_message: {
    messageType: 'text' | 'interactive';
    text: string;
    buttons?: Array<{ id: string; text: string }>;
  };
  condition_branch: {
    condition: string; // e.g. "{{lastMessageText}} contains 'price'"
    nextNodeTrue: string;
    nextNodeFalse: string;
  };
  ai_agent: {
    systemInstruction: string;
    promptTemplate: string; // e.g. "User said: {{lastMessageText}}"
    variableToSave?: string; // Where to save the AI's raw response in variables
    temperature?: number;
  };
  add_tag: {
    tagName: string;
  };
  remove_tag: {
    tagName: string;
  };
  update_variable: {
    variableName: string;
    valueExpression: string; // e.g. "{{lastMessageText}}" or regex matching
  };
  delay: {
    durationSeconds: number;
  };
  http_request: {
    url: string;
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    bodyExpression?: string;
  };
}

export interface ActionNode {
  id: string;
  name: string;
  type: ActionType;
  config: any; // Can be any config from ActionConfigMap depending on type
  nextNodeId: string | null; // Null if it is the end of this branch
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  trigger: TriggerNode;
  steps: ActionNode[];
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
}

export interface ExecutionLog {
  timestamp: string;
  nodeId: string | null;
  nodeName: string | null;
  message: string;
  type: 'info' | 'success' | 'warn' | 'error';
}

export interface WorkflowExecution {
  id: string;
  workflowId: string;
  status: 'running' | 'paused' | 'completed' | 'failed';
  contactId: string; // The WhatsApp user phone number
  variables: Record<string, any>; // Key-value store of execution variables
  currentNodeId: string | null; // Current or next node to run
  logs: ExecutionLog[];
  createdAt: string;
  updatedAt: string;
}
