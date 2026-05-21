import { Router, Request, Response } from 'express';
import { Database } from '../db/database';
import { AIService } from '../services/ai';
import { WorkflowExecutor } from '../services/executor';
import { WatiService } from '../services/wati';

const router = Router();
const db = Database.getInstance();
const ai = AIService.getInstance();
const executor = new WorkflowExecutor();
const wati = WatiService.getInstance();

// --- Workflow CRUD ---

// Get all workflows
router.get('/workflows', (req: Request, res: Response) => {
  res.json(db.getWorkflows());
});

// Get workflow by ID
router.get('/workflows/:id', (req: Request, res: Response) => {
  const workflow = db.getWorkflowById(req.params.id);
  if (!workflow) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  res.json(workflow);
});

// Create workflow
router.post('/workflows', (req: Request, res: Response) => {
  const { name, description, trigger, steps, isActive } = req.body;
  if (!name || !trigger || !steps) {
    return res.status(400).json({ error: 'Missing required fields (name, trigger, steps)' });
  }

  const newWorkflow = db.createWorkflow({
    name,
    description: description || '',
    trigger,
    steps,
    isActive: isActive !== undefined ? isActive : true,
  });

  res.status(201).json(newWorkflow);
});

// Update workflow
router.put('/workflows/:id', (req: Request, res: Response) => {
  const updated = db.updateWorkflow(req.params.id, req.body);
  if (!updated) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  res.json(updated);
});

// Delete workflow
router.delete('/workflows/:id', (req: Request, res: Response) => {
  const success = db.deleteWorkflow(req.params.id);
  if (!success) {
    return res.status(404).json({ error: 'Workflow not found' });
  }
  res.json({ success: true });
});

// AI Generation Endpoint
router.post('/workflows/generate', async (req: Request, res: Response) => {
  const { prompt } = req.body;
  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  try {
    console.log(`[ROUTE] AI workflow generation requested for: "${prompt}"`);
    const generatedWorkflow = await ai.generateWorkflowFromPrompt(prompt);
    
    // Save to database automatically so it's immediately active
    const savedWorkflow = db.createWorkflow(generatedWorkflow);
    
    res.status(201).json(savedWorkflow);
  } catch (error: any) {
    console.error('Workflow generation route failed:', error);
    res.status(500).json({ error: 'Failed to generate workflow via AI', details: error.message });
  }
});

// --- Execution & Simulation ---

// Get all executions
router.get('/executions', (req: Request, res: Response) => {
  res.json(db.getExecutions());
});

// Get execution details by ID
router.get('/executions/:id', (req: Request, res: Response) => {
  const execution = db.getExecutionById(req.params.id);
  if (!execution) {
    return res.status(404).json({ error: 'Execution not found' });
  }
  res.json(execution);
});

// --- Wati Inbound Webhook Simulator ---
router.post('/webhooks/wati', async (req: Request, res: Response) => {
  const { contactId, contactName, text } = req.body;
  if (!contactId || !text) {
    return res.status(400).json({ error: 'Missing required webhook fields (contactId, text)' });
  }

  try {
    await executor.handleMessageReceived(contactId, contactName || 'User', text);
    res.json({ success: true });
  } catch (error: any) {
    console.error('Webhook execution failed:', error);
    res.status(500).json({ error: 'Webhook processing failed', details: error.message });
  }
});

// Real-time Chat Simulator Tracing Endpoint
// This endpoint simulates sending a user message, runs the executors, and immediately returns
// the execution log and outbound messages so the UI can draw the trace synchronously!
router.post('/simulator/chat', async (req: Request, res: Response) => {
  const { contactId, contactName, text, workflowId } = req.body;
  if (!contactId || !text || !workflowId) {
    return res.status(400).json({ error: 'Missing contactId, text, or workflowId' });
  }

  try {
    wati.clearOutboundMessages();

    // Run only the workflow selected in the studio (not every active workflow)
    await executor.handleMessageReceived(contactId, contactName || 'User', text, { workflowId });

    // Get the execution that was running or created
    const execution = db.getActiveExecutionByContact(contactId, workflowId) || 
                      db.getExecutions().reverse().find(e => e.contactId === contactId && e.workflowId === workflowId);

    // Fetch sent outbound messages
    const outbound = wati.getOutboundMessages(contactId);

    res.json({
      success: true,
      execution: execution || null,
      outbound: outbound,
    });
  } catch (error: any) {
    console.error('Simulator chat endpoint failed:', error);
    res.status(500).json({ error: 'Simulation failed', details: error.message });
  }
});

// Fetch simulated messages
router.get('/simulator/messages', (req: Request, res: Response) => {
  const { contactId } = req.query;
  res.json(wati.getOutboundMessages(contactId as string));
});

// Clear outbound messaging logs
router.post('/simulator/clear', (req: Request, res: Response) => {
  wati.clearOutboundMessages();
  res.json({ success: true });
});

// Reset persisted execution for a contact + workflow (fresh simulator run)
router.post('/simulator/reset', (req: Request, res: Response) => {
  const { contactId, workflowId } = req.body;
  if (!contactId || !workflowId) {
    return res.status(400).json({ error: 'Missing contactId or workflowId' });
  }
  const removed = db.deleteExecutionsForContact(contactId, workflowId);
  wati.clearOutboundMessages();
  res.json({ success: true, removed });
});


export default router;
