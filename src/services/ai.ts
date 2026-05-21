import { GoogleGenerativeAI } from '@google/generative-ai';
import { Workflow, ActionNode } from '../models/types';
import { config } from '../config';

export class AIService {
  private static instance: AIService;
  private apiKey: string | null = null;
  private aiClient: any = null;

  private constructor() {
    this.apiKey = config.geminiApiKey;
    if (this.apiKey && this.apiKey !== 'your_gemini_api_key_here') {
      try {
        // Correct constructor initialization for the legacy/standard @google/generative-ai SDK
        const genAI = new GoogleGenerativeAI(this.apiKey);
        this.aiClient = genAI;
        console.log('[AI SERVICE] Gemini AI initialized successfully.');
      } catch (err) {
        console.error('[AI SERVICE] Failed to initialize Gemini API client:', err);
      }
    } else {
      console.log('[AI SERVICE] No Gemini API key provided. Operating in intelligent local-fallback mode.');
    }
  }

  public static getInstance(): AIService {
    if (!AIService.instance) {
      AIService.instance = new AIService();
    }
    return AIService.instance;
  }

  /**
   * Generates a context-aware chat reply for an AI Agent Node
   */
  public async generateAgentReply(
    systemInstruction: string,
    userPrompt: string,
    history: Array<{ role: 'user' | 'model' | 'assistant'; text: string; timestamp: string }>
  ): Promise<string> {
    if (this.aiClient) {
      try {
        const model = this.aiClient.getGenerativeModel({
          model: config.geminiModel,
          systemInstruction: systemInstruction,
        });

        // Format recent history for Gemini
        const contents = history.map((h) => ({
          role: h.role === 'user' ? 'user' : 'model',
          parts: [{ text: h.text }],
        }));

        contents.push({ role: 'user', parts: [{ text: userPrompt }] });

        const result = await model.generateContent({ contents });
        const text = result.response.text();
        return text.trim();
      } catch (error: any) {
        console.error('[AI SERVICE] Gemini generateContent failed. Falling back to local responder.', error);
      }
    }

    // --- Elegant Local Fallback Chat Engine ---
    return this.evaluateLocalMockAI(systemInstruction, userPrompt);
  }

  /**
   * Translates a natural language description into a fully fledged Wati Workflow JSON structure.
   */
  public async generateWorkflowFromPrompt(prompt: string): Promise<Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>> {
    const defaultTemplate: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> = {
      name: 'AI Generated Journey',
      description: `Automated flow generated for: "${prompt}"`,
      isActive: true,
      trigger: {
        id: 'trg-auto',
        type: 'wati_message_received',
        config: { matchType: 'any', value: '' },
      },
      steps: [],
    };

    if (!this.aiClient) {
      throw new Error(
        'Gemini API key is required for AI workflow generation. Set GEMINI_API_KEY in your environment.'
      );
    }

    try {
        const model = this.aiClient.getGenerativeModel({
          model: config.geminiModel,
          generationConfig: { responseMimeType: 'application/json' },
        });

        const systemPrompt = `
You are an expert Backend Solutions Architect. Your task is to generate a Wati automated Messaging Workflow JSON based on the user's natural language requirement.
You must output a single, raw, valid JSON object that adheres strictly to this schema:

{
  "name": "A short descriptive title for the workflow",
  "description": "A comprehensive summary of what the flow accomplishes",
  "trigger": {
    "id": "trigger-unique-id",
    "type": "wati_message_received",
    "config": {
      "matchType": "exact" | "contains" | "regex" | "any",
      "value": "trigger keyword or expression"
    }
  },
  "steps": [
    {
      "id": "step-unique-id",
      "name": "Human-friendly label",
      "type": "send_message" | "condition_branch" | "ai_agent" | "add_tag" | "remove_tag" | "update_variable" | "delay" | "http_request",
      "config": { ... },
      "nextNodeId": "next-step-id" or null
    }
  ]
}

Available Node types and configs:
1. "send_message":
   config: { "messageType": "text" | "interactive", "text": "message text containing variables like {{contactName}} or {{variables.var}}", "buttons": [{"id": "btn-1", "text": "Label"}] (optional for interactive) }
2. "condition_branch":
   config: { "condition": "{{lastMessageText}} contains 'word' or {{variables.var}} equals 'val'", "nextNodeTrue": "id-to-run-if-true", "nextNodeFalse": "id-to-run-if-false" }
   Note: condition_branch nodes must set nextNodeId to null (since the branch determines the path).
   After an interactive send_message menu, branch on button id with equals (e.g. {{lastMessageText}} equals 'btn-buy'), not only the button label text.
3. "ai_agent":
   config: { "systemInstruction": "role guidelines", "promptTemplate": "Prompt incorporating context like {{lastMessageText}}", "variableToSave": "varName" }
4. "add_tag" or "remove_tag":
   config: { "tagName": "tag name" }
5. "update_variable":
   config: { "variableName": "name", "valueExpression": "new_value" or "regex: [expression]" }
6. "delay":
   config: { "durationSeconds": 5 }
7. "http_request":
   config: { "url": "https://url.com", "method": "POST", "bodyExpression": "JSON body" }

Ensure all nodes have valid 'nextNodeId' connecting them in a logical DAG. The first node in 'steps' is where the execution begins. Keep workflows smart, interactive, and functional.
        `;

        const result = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: `User request: ${prompt}\n\nSystem schema:\n${systemPrompt}` }] }],
        });

        const text = result.response.text();
        const generatedJson = JSON.parse(text);
        
        return {
          name: generatedJson.name || defaultTemplate.name,
          description: generatedJson.description || defaultTemplate.description,
          isActive: true,
          trigger: generatedJson.trigger || defaultTemplate.trigger,
          steps: generatedJson.steps || [],
        };
    } catch (error) {
      console.error('[AI SERVICE] Gemini workflow compiler failed.', error);
      throw error instanceof Error ? error : new Error('Gemini workflow generation failed');
    }
  }

  /**
   * Deterministic local Mock AI Agent reply based on system context and user message
   */
  private evaluateLocalMockAI(systemText: string, userMessage: string): string {
    const msg = userMessage.toLowerCase();
    const sys = systemText.toLowerCase();

    // Check system rules context
    const hasPricing = sys.includes('pricing') || sys.includes('$');
    const hasHours = sys.includes('hours') || sys.includes('time') || sys.includes('am') || sys.includes('pm');

    if (msg.includes('price') || msg.includes('cost') || msg.includes('how much') || msg.includes('charge')) {
      if (hasPricing) {
        return 'We offer two clear pricing tiers: a Starter plan at $29/month and a Pro plan at $79/month. Which one best fits your team?';
      }
      return "Pricing depends on your requirements. Let me connect you with our sales department to draft a custom quote!";
    }

    if (msg.includes('hour') || msg.includes('when open') || msg.includes('time') || msg.includes('active')) {
      if (hasHours) {
        return 'Our support team is active from 9:00 AM to 6:00 PM EST, Monday through Friday. How can we assist you within these hours?';
      }
      return 'We are generally online during standard business hours. Feel free to leave a question and we will reply as soon as possible!';
    }

    if (msg.includes('buy') || msg.includes('get started') || msg.includes('purchase') || msg.includes('order')) {
      return "Awesome! You can get started right away by registering an account on our website, or I can notify our sales team to follow up with you. Would you like me to connect you?";
    }

    if (msg.includes('hello') || msg.includes('hi') || msg.includes('hey')) {
      return "Hello! I am your AI assistant. How can I help you with our products or services today?";
    }

    // Default polite response incorporating key terms
    return `Thank you for asking! Regarding your question ("${userMessage}"), our system supports advanced API triggers and custom workflows to automate messaging experiences at scale. Let me know how I can guide you further!`;
  }
}
