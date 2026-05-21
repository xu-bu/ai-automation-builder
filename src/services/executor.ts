import { Database } from '../db/database';
import { ActionNode, ExecutionLog, Workflow, WorkflowExecution } from '../models/types';
import { WatiService } from './wati';
import { AIService } from './ai';

export interface MessageReceivedOptions {
  /** When set (simulator), only this workflow is executed — not every active workflow. */
  workflowId?: string;
}

export class WorkflowExecutor {
  private db: Database;
  private wati: WatiService;
  private ai: AIService;
  /** Allows one send_message → condition_branch chain after ai_agent in the same turn */
  private skipPauseOnce = false;

  constructor() {
    this.db = Database.getInstance();
    this.wati = WatiService.getInstance();
    this.ai = AIService.getInstance();
  }

  /**
   * Handle incoming WhatsApp message event trigger
   */
  public async handleMessageReceived(
    contactId: string,
    contactName: string,
    text: string,
    options?: MessageReceivedOptions
  ): Promise<void> {
    console.log(`[EXECUTOR] Message received from ${contactId} (${contactName}): "${text}"`);

    // Ensure contact exists in Wati mock
    this.wati.getOrCreateContact(contactId, contactName);

    let workflows = this.db.getWorkflows().filter((w) => w.isActive);

    if (options?.workflowId) {
      const target = this.db.getWorkflows().find((w) => w.id === options.workflowId);
      if (!target) {
        console.warn(`[EXECUTOR] Simulator workflow not found: ${options.workflowId}`);
        return;
      }
      workflows = [target];
      console.log(`[EXECUTOR] Simulator scoped to workflow: "${target.name}" (${target.id})`);
    }

    for (const workflow of workflows) {
      // 1. Check if the trigger matches
      if (workflow.trigger.type === 'wati_message_received') {
        const config = workflow.trigger.config as any;
        let isTriggered = false;

        const incomingText = text.trim().toLowerCase();
        const matchValue = (config.value || '').trim().toLowerCase();

        if (config.matchType === 'any') {
          isTriggered = true;
        } else if (config.matchType === 'exact') {
          isTriggered = incomingText === matchValue;
        } else if (config.matchType === 'contains') {
          isTriggered = incomingText.includes(matchValue);
        } else if (config.matchType === 'regex') {
          try {
            const regex = new RegExp(config.value, 'i');
            isTriggered = regex.test(text);
          } catch (err) {
            console.error(`Invalid trigger regex: ${config.value}`);
          }
        }

        if (isTriggered) {
          console.log(`[EXECUTOR] Trigger MATCHED for workflow: "${workflow.name}" (ID: ${workflow.id})`);
          await this.processWorkflowEvent(workflow, contactId, text);
        }
      }
    }
  }

  /**
   * Orchestrates running or resuming a workflow execution for a contact
   */
  private async processWorkflowEvent(workflow: Workflow, contactId: string, triggerMessage: string): Promise<void> {
    this.skipPauseOnce = false;

    // Check if there is an active execution for this contact and workflow
    let execution = this.db.getActiveExecutionByContact(contactId, workflow.id);

    const contact = this.wati.getOrCreateContact(contactId);

    if (execution) {
      console.log(`[EXECUTOR] Resuming ${execution.status} execution: ${execution.id}`);
      execution.variables.lastMessageText = triggerMessage;
      execution.variables.inboundHistory.push({ role: 'user', text: triggerMessage, timestamp: new Date().toISOString() });

      const pendingNext = execution.variables.__pendingNextNodeId as string | undefined;
      const menuButtons = execution.variables.__lastInteractiveButtons as Array<{ id: string; text: string }> | undefined;

      if (pendingNext && menuButtons?.length && !this.matchesInteractiveReply(triggerMessage, menuButtons)) {
        await this.wati.sendMockMessage(
          execution.contactId,
          'Please tap one of the buttons above to continue.',
          'text'
        );
        execution.variables.outboundHistory.push({
          text: 'Please tap one of the buttons above to continue.',
          timestamp: new Date().toISOString(),
          type: 'text',
        });
        this.addLog(
          execution,
          execution.currentNodeId,
          'Menu Input',
          `Ignored free-text while waiting for button: "${triggerMessage}"`,
          'info'
        );
        execution.status = 'paused';
        this.db.updateExecution(execution.id, execution);
        return;
      }

      if (pendingNext) {
        execution.currentNodeId = pendingNext;
        delete execution.variables.__pendingNextNodeId;
        delete execution.variables.__awaitingInputNodeId;
        delete execution.variables.__lastInteractiveButtons;
      }

      execution.status = 'running';
      this.addLog(execution, null, 'Resume Execution', `Resuming workflow on message: "${triggerMessage}"`, 'info');
    } else {
      console.log(`[EXECUTOR] Creating NEW execution for workflow: ${workflow.id}`);
      // Initialize variables
      const initialVariables: Record<string, any> = {
        contactId,
        contactName: contact.name,
        contactTags: contact.tags,
        lastMessageText: triggerMessage,
        inboundHistory: [{ role: 'user', text: triggerMessage, timestamp: new Date().toISOString() }],
        outboundHistory: [],
      };

      // Create new execution record starting at the first step
      const firstStep = workflow.steps[0];
      execution = this.db.createExecution({
        workflowId: workflow.id,
        status: 'running',
        contactId,
        variables: initialVariables,
        currentNodeId: firstStep ? firstStep.id : null,
        logs: [],
      });

      this.addLog(
        execution,
        null,
        'Start Workflow',
        `Started workflow "${workflow.name}" triggered by message: "${triggerMessage}"`,
        'success'
      );
    }

    // Run execution loop
    await this.runExecutionLoop(execution, workflow);
  }

  /**
   * The actual loop executing each step in the workflow
   */
  private async runExecutionLoop(execution: WorkflowExecution, workflow: Workflow): Promise<void> {
    const stepsMap = new Map<string, ActionNode>();
    for (const step of workflow.steps) {
      stepsMap.set(step.id, step);
    }

    const maxSteps = 100;
    let stepCount = 0;

    while (execution.status === 'running' && execution.currentNodeId) {
      if (++stepCount > maxSteps) {
        this.addLog(
          execution,
          execution.currentNodeId,
          'Error',
          `Execution exceeded ${maxSteps} steps (possible workflow cycle).`,
          'error'
        );
        execution.status = 'failed';
        execution.currentNodeId = null;
        this.db.updateExecution(execution.id, execution);
        break;
      }

      const currentNode = stepsMap.get(execution.currentNodeId);

      if (!currentNode) {
        this.addLog(
          execution,
          execution.currentNodeId,
          'Error',
          `Node with ID "${execution.currentNodeId}" not found in workflow definition.`,
          'error'
        );
        execution.status = 'failed';
        execution.currentNodeId = null;
        this.db.updateExecution(execution.id, execution);
        break;
      }

      console.log(`[EXECUTOR] Executing step "${currentNode.name}" (${currentNode.type}) [ID: ${currentNode.id}]`);
      this.addLog(execution, currentNode.id, currentNode.name, `Running action: ${currentNode.type}`, 'info');

      try {
        await this.executeNode(execution, currentNode, workflow);
        this.db.updateExecution(execution.id, execution);
      } catch (error: any) {
        console.error(`Error executing node ${currentNode.id}:`, error);
        this.addLog(execution, currentNode.id, currentNode.name, `Execution failed: ${error.message}`, 'error');
        execution.status = 'failed';
        execution.currentNodeId = null;
        this.db.updateExecution(execution.id, execution);
        break;
      }
    }

    if (execution.status === 'completed') {
      console.log(`[EXECUTOR] Workflow execution ${execution.id} completed successfully.`);
      this.addLog(execution, null, 'Complete Workflow', 'Workflow finished executing all steps successfully.', 'success');
      this.db.updateExecution(execution.id, execution);
    }
  }

  /**
   * Handles individual node processing logic
   */
  private async executeNode(execution: WorkflowExecution, node: ActionNode, workflow: Workflow): Promise<void> {
    const config = node.config;

    switch (node.type) {
      case 'send_message': {
        const resolvedText = this.resolveTemplateString(config.text, execution);
        
        let buttons = undefined;
        if (config.messageType === 'interactive' && config.buttons) {
          buttons = config.buttons.map((b: any) => ({
            id: b.id,
            text: this.resolveTemplateString(b.text, execution),
          }));
        }

        await this.wati.sendMockMessage(execution.contactId, resolvedText, config.messageType, buttons);
        
        // Save to message history
        execution.variables.outboundHistory.push({
          text: resolvedText,
          timestamp: new Date().toISOString(),
          type: config.messageType,
          buttons,
        });

        this.addLog(execution, node.id, node.name, `Sent message: "${resolvedText}"`, 'success');

        const isInteractiveMenu =
          config.messageType === 'interactive' &&
          Array.isArray(config.buttons) &&
          config.buttons.length > 0;

        if (isInteractiveMenu && node.nextNodeId) {
          execution.variables.__pendingNextNodeId = node.nextNodeId;
          execution.variables.__awaitingInputNodeId = node.id;
          execution.variables.__lastInteractiveButtons = buttons;
          execution.status = 'paused';
          this.addLog(execution, node.id, node.name, 'Paused — waiting for button selection', 'info');
        } else if (node.nextNodeId) {
          execution.currentNodeId = node.nextNodeId;
          if (!this.skipPauseOnce) {
            execution.status = 'paused';
            this.addLog(execution, node.id, node.name, 'Paused — waiting for user reply', 'info');
          }
          if (this.skipPauseOnce) {
            this.skipPauseOnce = false;
          }
        } else {
          execution.currentNodeId = null;
        }
        break;
      }

      case 'condition_branch': {
        const result = this.evaluateCondition(config.condition, execution);
        const nextNode = result ? config.nextNodeTrue : config.nextNodeFalse;
        
        this.addLog(
          execution,
          node.id,
          node.name,
          `Condition evaluated to: ${result ? 'TRUE' : 'FALSE'}. Branching to node: "${nextNode}"`,
          'success'
        );
        
        execution.currentNodeId = nextNode;
        break;
      }

      case 'ai_agent': {
        const promptText = this.resolveTemplateString(config.promptTemplate || '{{lastMessageText}}', execution);
        this.addLog(execution, node.id, node.name, `Calling Gemini AI with system prompt...`, 'info');

        const aiResponse = await this.ai.generateAgentReply(
          config.systemInstruction,
          promptText,
          execution.variables.inboundHistory || []
        );

        if (config.variableToSave) {
          execution.variables[config.variableToSave] = aiResponse;
          this.addLog(execution, node.id, node.name, `Saved AI response to variable: {{variables.${config.variableToSave}}}`, 'success');
        }

        this.addLog(execution, node.id, node.name, `AI Response received: "${aiResponse}"`, 'success');
        this.skipPauseOnce = true;
        execution.currentNodeId = node.nextNodeId;
        break;
      }

      case 'add_tag': {
        const tagName = this.resolveTemplateString(config.tagName, execution);
        await this.wati.addTag(execution.contactId, tagName);
        
        // Keep internal contact variables in sync
        const contact = this.wati.getContact(execution.contactId);
        if (contact) {
          execution.variables.contactTags = contact.tags;
        }

        this.addLog(execution, node.id, node.name, `Added tag: "${tagName}"`, 'success');
        execution.currentNodeId = node.nextNodeId;
        break;
      }

      case 'remove_tag': {
        const tagName = this.resolveTemplateString(config.tagName, execution);
        await this.wati.removeTag(execution.contactId, tagName);

        // Keep internal contact variables in sync
        const contact = this.wati.getContact(execution.contactId);
        if (contact) {
          execution.variables.contactTags = contact.tags;
        }

        this.addLog(execution, node.id, node.name, `Removed tag: "${tagName}"`, 'success');
        execution.currentNodeId = node.nextNodeId;
        break;
      }

      case 'update_variable': {
        const varName = config.variableName;
        const expr = config.valueExpression;
        
        let finalValue = '';
        
        // Check if regex extraction is requested
        // e.g. regex: [a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}
        if (expr.startsWith('regex:')) {
          const regexStr = expr.substring(6).trim();
          try {
            const regex = new RegExp(regexStr);
            const match = execution.variables.lastMessageText.match(regex);
            finalValue = match ? match[0] : '';
          } catch (e: any) {
            this.addLog(execution, node.id, node.name, `Regex error: ${e.message}`, 'warn');
          }
        } else {
          finalValue = this.resolveTemplateString(expr, execution);
        }

        execution.variables[varName] = finalValue;
        this.addLog(execution, node.id, node.name, `Updated variable "${varName}" = "${finalValue}"`, 'success');
        execution.currentNodeId = node.nextNodeId;
        break;
      }

      case 'delay': {
        const delaySec = Number(config.durationSeconds) || 1;
        this.addLog(execution, node.id, node.name, `Waiting for ${delaySec} seconds...`, 'info');
        
        // Simulating delay for real-time visualization
        await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
        
        this.addLog(execution, node.id, node.name, `Delay complete. Proceeding.`, 'success');
        execution.currentNodeId = node.nextNodeId;
        break;
      }

      case 'http_request': {
        const url = this.resolveTemplateString(config.url, execution);
        const method = config.method || 'POST';
        const bodyStr = config.bodyExpression ? this.resolveTemplateString(config.bodyExpression, execution) : '{}';

        this.addLog(execution, node.id, node.name, `Sending ${method} request to ${url}...`, 'info');

        try {
          const fetchOptions: RequestInit = {
            method,
            headers: {
              'Content-Type': 'application/json',
              ...(config.headers || {}),
            },
          };

          if (method === 'POST') {
            fetchOptions.body = bodyStr;
          }

          const response = await fetch(url, fetchOptions);
          const responseText = await response.text();
          let jsonResponse: any = {};
          try {
            jsonResponse = JSON.parse(responseText);
          } catch (e) {
            jsonResponse = { raw: responseText };
          }

          execution.variables.lastHttpStatus = response.status;
          execution.variables.lastHttpResponse = jsonResponse;

          this.addLog(
            execution,
            node.id,
            node.name,
            `Webhook completed with HTTP status: ${response.status}`,
            response.ok ? 'success' : 'warn'
          );
        } catch (err: any) {
          this.addLog(execution, node.id, node.name, `HTTP Request failed: ${err.message}`, 'warn');
          execution.variables.lastHttpStatus = 500;
          execution.variables.lastHttpResponse = { error: err.message };
        }

        execution.currentNodeId = node.nextNodeId;
        break;
      }

      default: {
        throw new Error(`Unsupported node type: ${node.type}`);
      }
    }

    // If there is no next node, the execution completes successfully
    if (!execution.currentNodeId) {
      execution.status = 'completed';
    }
  }

  /**
   * Helper to write logs directly to execution
   */
  private addLog(
    execution: WorkflowExecution,
    nodeId: string | null,
    nodeName: string | null,
    message: string,
    type: ExecutionLog['type']
  ) {
    const log: ExecutionLog = {
      timestamp: new Date().toISOString(),
      nodeId,
      nodeName,
      message,
      type,
    };
    execution.logs.push(log);
    console.log(`[LOG - ${type.toUpperCase()}] ${nodeName ? `[${nodeName}] ` : ''}${message}`);
  }

  /**
   * Evaluates expressions like "{{lastMessageText}} contains 'price'" cleanly without eval
   */
  private evaluateCondition(conditionStr: string, execution: WorkflowExecution): boolean {
    const expr = conditionStr.trim();
    
    // Support basic logical OR/AND splits
    if (expr.includes(' or ')) {
      const parts = expr.split(' or ');
      return parts.some((p) => this.evaluateCondition(p, execution));
    }
    if (expr.includes(' and ')) {
      const parts = expr.split(' and ');
      return parts.every((p) => this.evaluateCondition(p, execution));
    }

    // Resolve templates
    const resolvedExpr = this.resolveTemplateString(expr, execution);

    // Look for operators: 'contains', 'equals', '==', 'includes'
    if (resolvedExpr.includes(' contains ')) {
      const [left, right] = resolvedExpr.split(' contains ');
      const cleanLeft = left.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
      const cleanRight = right.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
      return cleanLeft.includes(cleanRight);
    }

    if (resolvedExpr.includes(' equals ') || resolvedExpr.includes('==') || resolvedExpr.includes('=')) {
      const separator = resolvedExpr.includes(' equals ') ? ' equals ' : resolvedExpr.includes('==') ? '==' : '=';
      const [left, right] = resolvedExpr.split(separator);
      const cleanLeft = left.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
      const cleanRight = right.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
      return cleanLeft === cleanRight;
    }

    if (resolvedExpr.includes(' includes ')) {
      const [left, right] = resolvedExpr.split(' includes ');
      // Left is expected to be a JSON string representing array, or a comma-separated list
      // e.g. contactTags
      const cleanRight = right.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
      
      try {
        const leftArr = JSON.parse(left.trim());
        if (Array.isArray(leftArr)) {
          return leftArr.map(x => String(x).toLowerCase()).includes(cleanRight);
        }
      } catch (e) {
        // Fallback to substring
      }
      return left.toLowerCase().includes(cleanRight);
    }

    // If it's just a boolean representation or direct string check
    const cleanExpr = resolvedExpr.trim().toLowerCase();
    return cleanExpr === 'true' || cleanExpr === '1' || cleanExpr === 'yes';
  }

  /**
   * Double curly-braces template string parser: "{{variables.myVar}}" or "{{contactId}}"
   */
  private matchesInteractiveReply(
    text: string,
    buttons: Array<{ id: string; text: string }>
  ): boolean {
    const normalized = text.trim().toLowerCase();
    return buttons.some((b) => {
      const id = b.id.trim().toLowerCase();
      const label = b.text.trim().toLowerCase();
      return normalized === id || normalized === label || normalized.includes(label);
    });
  }

  private resolveTemplateString(str: string, execution: WorkflowExecution): string {
    return str.replace(/\{\{([^}]+)\}\}/g, (match, expression) => {
      const path = expression.trim();
      
      // 1. Direct variable lookup: {{variables.name}}
      if (path.startsWith('variables.')) {
        const varName = path.substring(10);
        return execution.variables[varName] !== undefined ? String(execution.variables[varName]) : '';
      }

      // 2. Direct key lookup from variables root: {{lastMessageText}}
      if (execution.variables[path] !== undefined) {
        // If it's an object/array, stringify it
        if (typeof execution.variables[path] === 'object') {
          return JSON.stringify(execution.variables[path]);
        }
        return String(execution.variables[path]);
      }

      // Default to empty if not found
      return '';
    });
  }
}
