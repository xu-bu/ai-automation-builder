import fs from 'fs';
import path from 'path';
import { Workflow, WorkflowExecution } from '../models/types';
import { v4 as uuidv4 } from 'uuid';

const DATA_DIR = path.join(__dirname, '../../data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

interface Schema {
  workflows: Workflow[];
  executions: WorkflowExecution[];
}

export class Database {
  private static instance: Database;
  private memoryDb: Schema = { workflows: [], executions: [] };

  private constructor() {
    this.initDb();
  }

  public static getInstance(): Database {
    if (!Database.instance) {
      Database.instance = new Database();
    }
    return Database.instance;
  }

  private initDb() {
    // Ensure directory exists
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    // Load file if it exists, otherwise seed it
    if (fs.existsSync(DB_FILE)) {
      try {
        const fileContent = fs.readFileSync(DB_FILE, 'utf-8');
        this.memoryDb = JSON.parse(fileContent);
        // Ensure schemas are present
        if (!this.memoryDb.workflows) this.memoryDb.workflows = [];
        if (!this.memoryDb.executions) this.memoryDb.executions = [];
      } catch (error) {
        console.error('Failed to load database. Re-initializing empty DB.', error);
        this.memoryDb = { workflows: [], executions: [] };
        this.save();
      }
    } else {
      this.seedDefaultWorkflows();
      this.save();
    }
  }

  private save() {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(this.memoryDb, null, 2), 'utf-8');
    } catch (error) {
      console.error('Failed to save database to disk:', error);
    }
  }

  private seedDefaultWorkflows() {
    console.log('Seeding default workflows into database...');

    // 1. AI Customer Support Assistant Workflow
    const aiSupportId = 'wf-ai-customer-support';
    const supportWorkflow: Workflow = {
      id: aiSupportId,
      name: 'AI Smart Support Assistant',
      description: 'Automatically greets the customer, uses AI to answer questions, handles support queries, and routes leads.',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      trigger: {
        id: 'trigger-1',
        type: 'wati_message_received',
        config: {
          matchType: 'any',
          value: '',
        },
      },
      steps: [
        {
          id: 'step-1-greet',
          name: 'Check If Hello',
          type: 'condition_branch',
          config: {
            condition: "{{lastMessageText}} contains 'hello' or {{lastMessageText}} contains 'hi' or {{lastMessageText}} contains 'start'",
            nextNodeTrue: 'step-2-welcome',
            nextNodeFalse: 'step-3-ai-agent',
          },
          nextNodeId: null, // branch handled by condition_branch
        },
        {
          id: 'step-2-welcome',
          name: 'Welcome Message',
          type: 'send_message',
          config: {
            messageType: 'text',
            text: 'Hello there! 👋 Welcome to our AI Smart Support. How can I help you today? Ask me anything about our pricing, features, or support hours!',
          },
          nextNodeId: null, // End flow for this inbound message (awaiting user next message)
        },
        {
          id: 'step-3-ai-agent',
          name: 'Gemini AI Agent Responder',
          type: 'ai_agent',
          config: {
            systemInstruction: 'You are a professional, helpful assistant for TechCorp. TechCorp sells an API automation builder. Core facts: 1. Core product: AI automation builder. 2. Pricing: $29/mo Starter, $79/mo Pro. 3. Support hours: 9 AM - 6 PM EST. Keep replies warm, concise, and under 3 sentences.',
            promptTemplate: 'Inbound message: {{lastMessageText}}',
            variableToSave: 'aiResponse',
          },
          nextNodeId: 'step-4-send-ai-reply',
        },
        {
          id: 'step-4-send-ai-reply',
          name: 'Send AI Answer',
          type: 'send_message',
          config: {
            messageType: 'text',
            text: '{{variables.aiResponse}}',
          },
          nextNodeId: 'step-5-check-lead',
        },
        {
          id: 'step-5-check-lead',
          name: 'Check If Lead Mentioned',
          type: 'condition_branch',
          config: {
            condition: "{{lastMessageText}} contains 'buy' or {{lastMessageText}} contains 'pricing' or {{lastMessageText}} contains 'sales' or {{lastMessageText}} contains 'cost'",
            nextNodeTrue: 'step-6-tag-lead',
            nextNodeFalse: 'step-7-noop',
          },
          nextNodeId: null,
        },
        {
          id: 'step-6-tag-lead',
          name: 'Tag Contact as Lead',
          type: 'add_tag',
          config: {
            tagName: 'Hot Lead',
          },
          nextNodeId: 'step-6-notify-http',
        },
        {
          id: 'step-6-notify-http',
          name: 'Notify Sales Team Webhook',
          type: 'http_request',
          config: {
            url: 'https://httpbin.org/post',
            method: 'POST',
            bodyExpression: '{"event": "lead_detected", "contact": "{{contactId}}", "message": "{{lastMessageText}}"}',
          },
          nextNodeId: null,
        },
        {
          id: 'step-7-noop',
          name: 'Complete Automation',
          type: 'send_message',
          config: {
            messageType: 'text',
            text: '💡 Need anything else? Just ask!',
          },
          nextNodeId: null,
        },
      ],
    };

    // 2. Simple Lead Generation Form Workflow
    const leadGenId = 'wf-lead-generation';
    const leadGenWorkflow: Workflow = {
      id: leadGenId,
      name: 'WhatsApp Lead Gen Form',
      description: 'Triggers when user asks for quote. Extracts email and captures tags.',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      trigger: {
        id: 'trigger-2',
        type: 'wati_message_received',
        config: {
          matchType: 'contains',
          value: 'quote',
        },
      },
      steps: [
        {
          id: 'lead-step-1',
          name: 'Ask for Email',
          type: 'send_message',
          config: {
            messageType: 'text',
            text: 'Great! I can help you get a custom quote. 📝 Please reply with your email address to get started!',
          },
          nextNodeId: 'lead-step-2',
        },
        {
          id: 'lead-step-2',
          name: 'Update Stage Variable',
          type: 'update_variable',
          config: {
            variableName: 'quote_stage',
            valueExpression: 'awaiting_email',
          },
          nextNodeId: null, // waits for email reply
        },
      ],
    };

    this.memoryDb.workflows.push(supportWorkflow, leadGenWorkflow);
  }

  // --- Workflow Methods ---
  public getWorkflows(): Workflow[] {
    return this.memoryDb.workflows;
  }

  public getWorkflowById(id: string): Workflow | undefined {
    return this.memoryDb.workflows.find((w) => w.id === id);
  }

  public createWorkflow(workflow: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>): Workflow {
    const newWorkflow: Workflow = {
      ...workflow,
      id: `wf-${uuidv4()}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.memoryDb.workflows.push(newWorkflow);
    this.save();
    return newWorkflow;
  }

  public updateWorkflow(id: string, updates: Partial<Omit<Workflow, 'id' | 'createdAt'>>): Workflow | null {
    const index = this.memoryDb.workflows.findIndex((w) => w.id === id);
    if (index === -1) return null;

    const updatedWorkflow = {
      ...this.memoryDb.workflows[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    this.memoryDb.workflows[index] = updatedWorkflow;
    this.save();
    return updatedWorkflow;
  }

  public deleteWorkflow(id: string): boolean {
    const initialLength = this.memoryDb.workflows.length;
    this.memoryDb.workflows = this.memoryDb.workflows.filter((w) => w.id !== id);
    if (this.memoryDb.workflows.length !== initialLength) {
      this.save();
      return true;
    }
    return false;
  }

  // --- Execution Methods ---
  public getExecutions(): WorkflowExecution[] {
    return this.memoryDb.executions;
  }

  public getExecutionById(id: string): WorkflowExecution | undefined {
    return this.memoryDb.executions.find((e) => e.id === id);
  }

  public getActiveExecutionByContact(contactId: string, workflowId: string): WorkflowExecution | undefined {
    return this.memoryDb.executions.find(
      (e) =>
        e.contactId === contactId &&
        e.workflowId === workflowId &&
        (e.status === 'running' || e.status === 'paused')
    );
  }

  public createExecution(execution: Omit<WorkflowExecution, 'id' | 'createdAt' | 'updatedAt'>): WorkflowExecution {
    const newExecution: WorkflowExecution = {
      ...execution,
      id: `exec-${uuidv4()}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.memoryDb.executions.push(newExecution);
    this.save();
    return newExecution;
  }

  public deleteExecutionsForContact(contactId: string, workflowId: string): number {
    const before = this.memoryDb.executions.length;
    this.memoryDb.executions = this.memoryDb.executions.filter(
      (e) => !(e.contactId === contactId && e.workflowId === workflowId)
    );
    if (this.memoryDb.executions.length !== before) {
      this.save();
    }
    return before - this.memoryDb.executions.length;
  }

  public updateExecution(id: string, updates: Partial<Omit<WorkflowExecution, 'id' | 'createdAt'>>): WorkflowExecution | null {
    const index = this.memoryDb.executions.findIndex((e) => e.id === id);
    if (index === -1) return null;

    const updatedExecution = {
      ...this.memoryDb.executions[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    this.memoryDb.executions[index] = updatedExecution;
    this.save();
    return updatedExecution;
  }
}
