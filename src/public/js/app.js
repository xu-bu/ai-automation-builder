// Global state variables
let workflows = [];
let currentWorkflow = null;
let selectedEditorTarget = null; // { kind: 'trigger' | 'step', id: string }
let canvasListenersBound = false;
let activeSimulatorContact = '+1234567890';
let activeSimulatorName = 'Carroll';

// API endpoints
const API_URL = '/api';

// On Document Load
document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

async function initApp() {
  loadApiKeyFromStorage();
  setupCanvasListeners();
  await fetchWorkflows();

  if (workflows.length > 0) {
    selectWorkflow(workflows[0].id);
  }
}

function setupCanvasListeners() {
  if (canvasListenersBound) return;
  const viewport = document.getElementById('canvas-viewport');
  if (!viewport) return;
  canvasListenersBound = true;
  viewport.addEventListener('scroll', () => {
    if (currentWorkflow) drawConnectionPaths();
  });
  window.addEventListener('resize', () => {
    if (currentWorkflow) drawConnectionPaths();
  });
}

// Check if Gemini API key exists
function loadApiKeyFromStorage() {
  const key = localStorage.getItem('gemini_api_key');
  const statusText = document.getElementById('llm-status-text');
  const statusDot = document.querySelector('.status-dot');

  if (key) {
    document.getElementById('gemini-key-input').value = key;
    statusText.innerText = 'Gemini LLM Connected';
    statusDot.style.background = 'hsl(150, 80%, 46%)'; // Green active
    statusDot.style.boxShadow = '0 0 10px hsl(150, 80%, 46%)';
  } else {
    statusText.innerText = 'LLM Fallback Active';
    statusDot.style.background = 'hsl(40, 95%, 55%)'; // Gold active
    statusDot.style.boxShadow = '0 0 10px hsl(40, 95%, 55%)';
  }
}

// Fetch workflows
async function fetchWorkflows() {
  const listContainer = document.getElementById('workflows-list');
  try {
    const res = await fetch(`${API_URL}/workflows`);
    workflows = await res.json();
    renderWorkflowsList();
  } catch (error) {
    console.error('Failed to fetch workflows:', error);
    listContainer.innerHTML = `<div class="empty-state"><i class="fa-solid fa-triangle-exclamation"></i> Error loading flows</div>`;
  }
}

// Render left bar list
function renderWorkflowsList() {
  const listContainer = document.getElementById('workflows-list');
  if (workflows.length === 0) {
    listContainer.innerHTML = `<div class="empty-state"><i class="fa-solid fa-box-open"></i> No flows found</div>`;
    return;
  }

  listContainer.innerHTML = workflows
    .map(
      (w) => `
    <div class="workflow-card-item ${currentWorkflow && currentWorkflow.id === w.id ? 'active' : ''}" onclick="selectWorkflow('${w.id}')">
      <h3>${escapeHtml(w.name)}</h3>
      <p>${escapeHtml(w.description || 'No description provided')}</p>
      <div class="workflow-card-meta">
        <span class="badge ${w.isActive ? 'badge-active' : 'badge-inactive'}">${w.isActive ? 'Active' : 'Draft'}</span>
        <span class="node-badge">${w.steps.length} Steps</span>
      </div>
    </div>
  `
    )
    .join('');
}

// Select a workflow to display
function selectWorkflow(id) {
  currentWorkflow = workflows.find((w) => w.id === id) || null;
  closeNodeEditor();
  renderWorkflowsList();
  renderCanvas();
  
  if (currentWorkflow) {
    document.getElementById('flow-meta-bar').style.display = 'flex';
    document.getElementById('flow-title').innerText = currentWorkflow.name;
    document.getElementById('flow-desc').innerText = currentWorkflow.description;
    
    // Clear chat simulation window on workflow change
    clearChatWindow();
    
    // Trigger loaded callback in simulator.js
    if (window.onWorkflowLoaded) {
      window.onWorkflowLoaded(currentWorkflow);
    }
  } else {
    document.getElementById('flow-meta-bar').style.display = 'none';
  }
}

// Render Visual Nodes Grid sequentially on Canvas viewport
function renderCanvas() {
  const nodesContainer = document.getElementById('canvas-nodes');
  const svg = document.getElementById('canvas-connections');
  
  // Clear canvas
  nodesContainer.innerHTML = '';
  svg.innerHTML = '';

  if (!currentWorkflow) {
    nodesContainer.innerHTML = `
      <div class="empty-canvas-state">
        <i class="fa-solid fa-cubes"></i>
        <h3>Empty Workspace</h3>
        <p>Select an automation flow from the list or prompt the AI Sparkle compiler to design one for you instantly!</p>
      </div>
    `;
    return;
  }

  // 1. Render Trigger Node
  const triggerNode = currentWorkflow.trigger;
  const triggerSelected =
    selectedEditorTarget?.kind === 'trigger' && selectedEditorTarget.id === triggerNode.id;
  const triggerHtml = `
    <div class="node-card node-trigger${triggerSelected ? ' selected' : ''}" id="node-${triggerNode.id}" role="button" tabindex="0" onclick="selectNodeForEdit('trigger','${triggerNode.id}')">
      <div class="node-header">
        <span><i class="fa-solid fa-rocket"></i> Trigger</span>
        <span class="node-badge">${triggerNode.type}</span>
      </div>
      <div class="node-body">
        <h4>${getTriggerTitle(triggerNode.type)}</h4>
        <p>${getTriggerDescription(triggerNode)}</p>
      </div>
      <div class="connector-dot connector-bottom"></div>
    </div>
  `;

  // Render nodes as layers
  const triggerRow = document.createElement('div');
  triggerRow.className = 'flow-row';
  triggerRow.innerHTML = triggerHtml;
  nodesContainer.appendChild(triggerRow);

  // If no steps exist
  if (!currentWorkflow.steps || currentWorkflow.steps.length === 0) return;

  // Let's draw steps. We can map them in order of linear execution.
  // To handle branching conditionally and linear flows elegantly, let's map them as a list of rows
  // where branching nodes occupy a split side-by-side row!
  
  const stepsMap = new Map();
  currentWorkflow.steps.forEach(s => stepsMap.set(s.id, s));

  const entryStepId = getWorkflowEntryStepId();
  const renderedIds = new Set();

  if (entryStepId) {
    renderNodeRows(entryStepId, stepsMap, nodesContainer, renderedIds);
  }

  // Render orphan steps not reachable from entry (e.g. disconnected branches)
  currentWorkflow.steps.forEach((s) => {
    if (!renderedIds.has(s.id)) {
      renderNodeRows(s.id, stepsMap, nodesContainer, renderedIds);
    }
  });

  // Briefly wait for browser layout calculations before drawing SVGs connecting lines
  setTimeout(drawConnectionPaths, 100);
}

// Recursive helper to compile nodes into elegant rows and handle branching splits
function renderNodeRows(nodeId, stepsMap, container, renderedIds) {
  if (!nodeId || renderedIds.has(nodeId)) return;
  renderedIds.add(nodeId);

  const node = stepsMap.get(nodeId);
  if (!node) return;

  const nodeRow = document.createElement('div');
  nodeRow.className = 'flow-row';

  if (node.type === 'condition_branch') {
    const isSelected =
      selectedEditorTarget?.kind === 'step' && selectedEditorTarget.id === node.id;
    const branchHtml = `
      <div class="node-card node-condition_branch${isSelected ? ' selected' : ''}" id="node-${node.id}" role="button" tabindex="0" onclick="selectNodeForEdit('step','${node.id}')">
        <div class="node-header">
          <span><i class="fa-solid fa-code-branch"></i> Condition</span>
          <span class="node-badge">branch</span>
        </div>
        <div class="node-body">
          <h4>${escapeHtml(node.name)}</h4>
          <p class="condition-expr">IF <code>${escapeHtml(node.config.condition)}</code></p>
        </div>
        <div class="connector-dot connector-top"></div>
        <div class="connector-dot connector-bottom" style="background: var(--color-condition);"></div>
      </div>
    `;
    nodeRow.innerHTML = branchHtml;
    container.appendChild(nodeRow);

    // Recursively render branches within a single flex row to place them side-by-side!
    const trueId = node.config.nextNodeTrue;
    const falseId = node.config.nextNodeFalse;

    const branchSplitRow = document.createElement('div');
    branchSplitRow.className = 'flow-row';
    
    // We render the True and False pathways side-by-side in separate columns!
    const trueCol = document.createElement('div');
    trueCol.className = 'branch-col';
    trueCol.style.display = 'flex';
    trueCol.style.flexDirection = 'column';
    trueCol.style.alignItems = 'center';
    trueCol.style.gap = '40px';

    const falseCol = document.createElement('div');
    falseCol.className = 'branch-col';
    falseCol.style.display = 'flex';
    falseCol.style.flexDirection = 'column';
    falseCol.style.alignItems = 'center';
    falseCol.style.gap = '40px';

    branchSplitRow.appendChild(trueCol);
    branchSplitRow.appendChild(falseCol);
    container.appendChild(branchSplitRow);

    // Recursive render within columns
    if (trueId) renderNodeRows(trueId, stepsMap, trueCol, renderedIds);
    if (falseId) renderNodeRows(falseId, stepsMap, falseCol, renderedIds);

  } else {
    const isSelected =
      selectedEditorTarget?.kind === 'step' && selectedEditorTarget.id === node.id;
    const hasOutgoing = stepHasOutgoing(node);
    const nodeHtml = `
      <div class="node-card node-${node.type}${isSelected ? ' selected' : ''}" id="node-${node.id}" role="button" tabindex="0" onclick="selectNodeForEdit('step','${node.id}')">
        <div class="node-header">
          <span>${getNodeIcon(node.type)} ${escapeHtml(node.type)}</span>
          <span class="node-badge">${node.id.substring(0, 8)}</span>
        </div>
        <div class="node-body">
          <h4>${escapeHtml(node.name)}</h4>
          <p>${escapeHtml(getNodeDescriptionPlain(node))}</p>
        </div>
        <div class="connector-dot connector-top"></div>
        ${hasOutgoing ? '<div class="connector-dot connector-bottom"></div>' : ''}
      </div>
    `;
    nodeRow.innerHTML = nodeHtml;
    container.appendChild(nodeRow);

    // Continue linear rendering
    if (node.nextNodeId) {
      renderNodeRows(node.nextNodeId, stepsMap, container, renderedIds);
    }
  }
}

function stepHasOutgoing(step) {
  if (step.type === 'condition_branch') {
    return !!(step.config?.nextNodeTrue || step.config?.nextNodeFalse);
  }
  return !!step.nextNodeId;
}

function getWorkflowEntryStepId() {
  if (!currentWorkflow?.steps?.length) return null;
  const referenced = new Set();
  currentWorkflow.steps.forEach((s) => {
    if (s.nextNodeId) referenced.add(s.nextNodeId);
    if (s.type === 'condition_branch') {
      if (s.config?.nextNodeTrue) referenced.add(s.config.nextNodeTrue);
      if (s.config?.nextNodeFalse) referenced.add(s.config.nextNodeFalse);
    }
  });
  const entry = currentWorkflow.steps.find((s) => !referenced.has(s.id));
  return entry ? entry.id : currentWorkflow.steps[0].id;
}

// Draw dynamic connection paths between connector-dots
function drawConnectionPaths() {
  const svg = document.getElementById('canvas-connections');
  const viewport = document.getElementById('canvas-viewport');
  const nodesContainer = document.getElementById('canvas-nodes');
  if (!svg || !viewport || !currentWorkflow) return;

  const contentW = Math.max(viewport.scrollWidth, nodesContainer?.scrollWidth || 0, viewport.clientWidth);
  const contentH = Math.max(viewport.scrollHeight, nodesContainer?.scrollHeight || 0, viewport.clientHeight);
  svg.setAttribute('width', String(contentW));
  svg.setAttribute('height', String(contentH));
  svg.style.width = `${contentW}px`;
  svg.style.height = `${contentH}px`;
  svg.innerHTML = '';

  const triggerEl = document.getElementById(`node-${currentWorkflow.trigger.id}`);
  const entryStepId = getWorkflowEntryStepId();
  const entryEl = entryStepId ? document.getElementById(`node-${entryStepId}`) : null;
  if (triggerEl && entryEl) {
    drawPathBetweenElements(triggerEl, entryEl, svg, viewport, 'linear');
  }

  currentWorkflow.steps.forEach((step) => {
    const stepEl = document.getElementById(`node-${step.id}`);
    if (!stepEl) return;

    if (step.type === 'condition_branch') {
      const trueEl = step.config?.nextNodeTrue
        ? document.getElementById(`node-${step.config.nextNodeTrue}`)
        : null;
      const falseEl = step.config?.nextNodeFalse
        ? document.getElementById(`node-${step.config.nextNodeFalse}`)
        : null;
      if (trueEl) drawPathBetweenElements(stepEl, trueEl, svg, viewport, 'true', 'TRUE');
      if (falseEl) drawPathBetweenElements(stepEl, falseEl, svg, viewport, 'false', 'FALSE');
    } else if (step.nextNodeId) {
      const nextEl = document.getElementById(`node-${step.nextNodeId}`);
      if (nextEl) drawPathBetweenElements(stepEl, nextEl, svg, viewport, 'linear');
    }
  });
}

function drawPathBetweenElements(elStart, elEnd, svg, viewport, branchType, labelText) {
  const startDot = elStart.querySelector('.connector-bottom');
  const endDot = elEnd.querySelector('.connector-top');
  if (!startDot || !endDot) return;

  const viewportRect = viewport.getBoundingClientRect();
  const rStart = startDot.getBoundingClientRect();
  const rEnd = endDot.getBoundingClientRect();

  const xStart = rStart.left + rStart.width / 2 - viewportRect.left + viewport.scrollLeft;
  const yStart = rStart.top + rStart.height / 2 - viewportRect.top + viewport.scrollTop;
  const xEnd = rEnd.left + rEnd.width / 2 - viewportRect.left + viewport.scrollLeft;
  const yEnd = rEnd.top + rEnd.height / 2 - viewportRect.top + viewport.scrollTop;

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const cpY1 = yStart + (yEnd - yStart) / 2;
  const cpY2 = yStart + (yEnd - yStart) / 2;
  const d = `M ${xStart} ${yStart} C ${xStart} ${cpY1}, ${xEnd} ${cpY2}, ${xEnd} ${yEnd}`;
  path.setAttribute('d', d);

  let strokeColor = 'rgba(255, 255, 255, 0.35)';
  if (branchType === 'true') strokeColor = 'rgba(16, 219, 118, 0.55)';
  if (branchType === 'false') strokeColor = 'rgba(255, 75, 75, 0.55)';

  path.setAttribute('stroke', strokeColor);
  path.setAttribute('stroke-width', '2.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('class', `connection-path path-${elEnd.id.substring(5)}`);
  svg.appendChild(path);

  if (labelText) {
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', String((xStart + xEnd) / 2));
    label.setAttribute('y', String((yStart + yEnd) / 2 - 6));
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('class', 'connection-label');
    label.textContent = labelText;
    if (branchType === 'true') label.setAttribute('fill', 'rgba(16, 219, 118, 0.9)');
    if (branchType === 'false') label.setAttribute('fill', 'rgba(255, 120, 120, 0.9)');
    svg.appendChild(label);
  }
}

// Help helpers for Node contents
function getTriggerTitle(type) {
  if (type === 'wati_message_received') return 'WhatsApp Inbound Webhook';
  if (type === 'webhook_received') return 'Custom Webhook API';
  if (type === 'tag_added') return 'Contact Tag Trigger';
  return type;
}

function getTriggerDescription(trigger) {
  const config = trigger.config;
  if (trigger.type === 'wati_message_received') {
    if (config.matchType === 'any') return 'Triggers on <b>any incoming message</b> from contact.';
    if (config.matchType === 'exact') return `Triggers if message exactly equals <code>"${escapeHtml(config.value)}"</code>.`;
    if (config.matchType === 'contains') return `Triggers if message contains keyword <code>"${escapeHtml(config.value)}"</code>.`;
    if (config.matchType === 'regex') return `Triggers if message matches regex: <code>/${escapeHtml(config.value)}/i</code>.`;
  }
  if (trigger.type === 'tag_added') return `Triggers when tag <b>"${escapeHtml(config.tagName)}"</b> is added to contact.`;
  return JSON.stringify(config);
}

function getNodeIcon(type) {
  switch (type) {
    case 'send_message': return '<i class="fa-solid fa-comment-dots"></i>';
    case 'add_tag': return '<i class="fa-solid fa-tag"></i>';
    case 'remove_tag': return '<i class="fa-solid fa-tags"></i>';
    case 'update_variable': return '<i class="fa-solid fa-square-root-variable"></i>';
    case 'ai_agent': return '<i class="fa-solid fa-wand-magic-sparkles"></i>';
    case 'delay': return '<i class="fa-solid fa-hourglass-half"></i>';
    case 'http_request': return '<i class="fa-solid fa-globe"></i>';
    default: return '<i class="fa-solid fa-cube"></i>';
  }
}

function getNodeDescriptionPlain(node) {
  const config = node.config || {};
  switch (node.type) {
    case 'send_message': {
      const preview = (config.text || '').substring(0, 60);
      return `Send ${config.messageType || 'text'}: "${preview}${(config.text || '').length > 60 ? '...' : ''}"`;
    }
    case 'add_tag':
      return `Add tag "${config.tagName || ''}" to contact.`;
    case 'remove_tag':
      return `Remove tag "${config.tagName || ''}".`;
    case 'update_variable':
      return `Set ${config.variableName || ''} = ${config.valueExpression || ''}`;
    case 'ai_agent':
      return `AI: ${(config.systemInstruction || '').substring(0, 45)}...`;
    case 'delay':
      return `Pause ${config.durationSeconds || 0} seconds.`;
    case 'http_request':
      return `${config.method || 'GET'} ${config.url || ''}`;
    default:
      return JSON.stringify(config);
  }
}

// --- Node editor (click canvas node) ---

function selectNodeForEdit(kind, id) {
  if (!currentWorkflow) return;
  selectedEditorTarget = { kind, id };
  renderCanvas();
  openNodeEditor(kind, id);
}

function closeNodeEditor() {
  selectedEditorTarget = null;
  const panel = document.getElementById('node-editor-panel');
  if (panel) panel.style.display = 'none';
  document.querySelectorAll('.node-card.selected').forEach((el) => el.classList.remove('selected'));
}

function openNodeEditor(kind, id) {
  const panel = document.getElementById('node-editor-panel');
  const fields = document.getElementById('node-editor-fields');
  const title = document.getElementById('node-editor-title');
  const hint = document.getElementById('node-editor-hint');
  if (!panel || !fields || !currentWorkflow) return;

  let html = '';
  if (kind === 'trigger') {
    const trigger = currentWorkflow.trigger;
    if (!trigger || trigger.id !== id) return;
    title.innerHTML = '<i class="fa-solid fa-rocket"></i> Edit Trigger';
    hint.textContent = 'Configure when this workflow starts.';
    html = buildTriggerEditorFields(trigger);
  } else {
    const step = currentWorkflow.steps.find((s) => s.id === id);
    if (!step) return;
    title.innerHTML = `<i class="fa-solid fa-pen-to-square"></i> Edit: ${escapeHtml(step.name)}`;
    hint.textContent = `Step type: ${step.type}. Use {{lastMessageText}} and {{variables.name}} in text fields.`;
    html = buildStepEditorFields(step);
  }

  fields.innerHTML = html;
  panel.style.display = 'block';
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function buildStepOptionsHtml(selectedId, includeEmpty) {
  if (!currentWorkflow?.steps) return '';
  let opts = includeEmpty ? '<option value="">— None —</option>' : '';
  currentWorkflow.steps.forEach((s) => {
    const sel = s.id === selectedId ? ' selected' : '';
    opts += `<option value="${escapeHtml(s.id)}"${sel}>${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`;
  });
  return opts;
}

function editorField(label, id, value, type = 'text', extraClass = '') {
  const safe = escapeHtml(value ?? '');
  if (type === 'textarea') {
    return `<div class="input-group ${extraClass}"><label for="${id}">${label}</label><textarea id="${id}" rows="3">${safe}</textarea></div>`;
  }
  if (type === 'select-options') {
    return `<div class="input-group ${extraClass}"><label for="${id}">${label}</label><select id="${id}">${value}</select></div>`;
  }
  if (type === 'number') {
    return `<div class="input-group ${extraClass}"><label for="${id}">${label}</label><input type="number" id="${id}" value="${safe}" /></div>`;
  }
  return `<div class="input-group ${extraClass}"><label for="${id}">${label}</label><input type="text" id="${id}" value="${safe}" /></div>`;
}

function buildTriggerEditorFields(trigger) {
  const cfg = trigger.config || {};
  if (trigger.type === 'wati_message_received') {
    const matchOpts = ['any', 'exact', 'contains', 'regex']
      .map(
        (m) =>
          `<option value="${m}"${cfg.matchType === m ? ' selected' : ''}>${m}</option>`
      )
      .join('');
    return (
      editorField('Match Type', 'ed-trigger-match', matchOpts, 'select-options') +
      editorField('Match Value', 'ed-trigger-value', cfg.value || '', 'text', 'full-width')
    );
  }
  if (trigger.type === 'tag_added') {
    return editorField('Tag Name', 'ed-trigger-tag', cfg.tagName || '', 'text', 'full-width');
  }
  return editorField('Config (JSON)', 'ed-trigger-json', JSON.stringify(cfg, null, 2), 'textarea', 'full-width');
}

function buildStepEditorFields(step) {
  const cfg = step.config || {};
  let html = editorField('Step Name', 'ed-step-name', step.name, 'text', 'full-width');

  switch (step.type) {
    case 'send_message':
      html +=
        editorField(
          'Message Type',
          'ed-msg-type',
          `<option value="text"${cfg.messageType === 'text' ? ' selected' : ''}>text</option><option value="interactive"${cfg.messageType === 'interactive' ? ' selected' : ''}>interactive</option>`,
          'select-options'
        ) +
        editorField('Message Text', 'ed-msg-text', cfg.text || '', 'textarea', 'full-width') +
        editorField(
          'Buttons (one per line: id|Label)',
          'ed-msg-buttons',
          formatButtonsForEditor(cfg.buttons),
          'textarea',
          'full-width'
        ) +
        editorField('Next Step', 'ed-next-node', buildStepOptionsHtml(step.nextNodeId, true), 'select-options');
      break;
    case 'condition_branch':
      html +=
        editorField('Condition Expression', 'ed-cond-expr', cfg.condition || '', 'textarea', 'full-width') +
        editorField('If TRUE → Step', 'ed-cond-true', buildStepOptionsHtml(cfg.nextNodeTrue, true), 'select-options') +
        editorField('If FALSE → Step', 'ed-cond-false', buildStepOptionsHtml(cfg.nextNodeFalse, true), 'select-options');
      break;
    case 'ai_agent':
      html +=
        editorField('System Instruction', 'ed-ai-system', cfg.systemInstruction || '', 'textarea', 'full-width') +
        editorField('Prompt Template', 'ed-ai-prompt', cfg.promptTemplate || '', 'textarea', 'full-width') +
        editorField('Save Response To Variable', 'ed-ai-var', cfg.variableToSave || '', 'text') +
        editorField('Next Step', 'ed-next-node', buildStepOptionsHtml(step.nextNodeId, true), 'select-options');
      break;
    case 'add_tag':
    case 'remove_tag':
      html += editorField('Tag Name', 'ed-tag-name', cfg.tagName || '', 'text') +
        editorField('Next Step', 'ed-next-node', buildStepOptionsHtml(step.nextNodeId, true), 'select-options');
      break;
    case 'update_variable':
      html +=
        editorField('Variable Name', 'ed-var-name', cfg.variableName || '', 'text') +
        editorField('Value Expression', 'ed-var-expr', cfg.valueExpression || '', 'textarea', 'full-width') +
        editorField('Next Step', 'ed-next-node', buildStepOptionsHtml(step.nextNodeId, true), 'select-options');
      break;
    case 'delay':
      html +=
        editorField('Duration (seconds)', 'ed-delay-sec', String(cfg.durationSeconds ?? 1), 'number') +
        editorField('Next Step', 'ed-next-node', buildStepOptionsHtml(step.nextNodeId, true), 'select-options');
      break;
    case 'http_request':
      html +=
        editorField('URL', 'ed-http-url', cfg.url || '', 'text', 'full-width') +
        editorField(
          'Method',
          'ed-http-method',
          `<option value="GET"${cfg.method === 'GET' ? ' selected' : ''}>GET</option><option value="POST"${cfg.method === 'POST' ? ' selected' : ''}>POST</option>`,
          'select-options'
        ) +
        editorField('Body Expression', 'ed-http-body', cfg.bodyExpression || '', 'textarea', 'full-width') +
        editorField('Next Step', 'ed-next-node', buildStepOptionsHtml(step.nextNodeId, true), 'select-options');
      break;
    default:
      html += editorField('Config (JSON)', 'ed-step-json', JSON.stringify(cfg, null, 2), 'textarea', 'full-width');
  }
  return html;
}

function formatButtonsForEditor(buttons) {
  if (!buttons?.length) return '';
  return buttons.map((b) => `${b.id}|${b.text}`).join('\n');
}

function parseButtonsFromEditor(raw) {
  if (!raw?.trim()) return undefined;
  const buttons = raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id, ...rest] = line.split('|');
      return { id: (id || '').trim(), text: (rest.join('|') || id || '').trim() };
    })
    .filter((b) => b.id && b.text);
  return buttons.length ? buttons : undefined;
}

function readEditorValue(id) {
  const el = document.getElementById(id);
  return el ? el.value : '';
}

async function saveNodeEditor() {
  if (!currentWorkflow || !selectedEditorTarget) return;

  const { kind, id } = selectedEditorTarget;
  const workflow = JSON.parse(JSON.stringify(currentWorkflow));

  if (kind === 'trigger') {
    const trigger = workflow.trigger;
    if (trigger.type === 'wati_message_received') {
      trigger.config = {
        matchType: readEditorValue('ed-trigger-match'),
        value: readEditorValue('ed-trigger-value'),
      };
    } else if (trigger.type === 'tag_added') {
      trigger.config = { tagName: readEditorValue('ed-trigger-tag') };
    } else {
      try {
        trigger.config = JSON.parse(readEditorValue('ed-trigger-json'));
      } catch {
        showToast('Invalid trigger JSON.', 'error');
        return;
      }
    }
  } else {
    const step = workflow.steps.find((s) => s.id === id);
    if (!step) return;
    step.name = readEditorValue('ed-step-name').trim() || step.name;

    const nextId = readEditorValue('ed-next-node') || null;

    switch (step.type) {
      case 'send_message': {
        const buttons = parseButtonsFromEditor(readEditorValue('ed-msg-buttons'));
        step.config = {
          messageType: readEditorValue('ed-msg-type'),
          text: readEditorValue('ed-msg-text'),
        };
        if (buttons) step.config.buttons = buttons;
        else delete step.config.buttons;
        step.nextNodeId = nextId;
        break;
      }
      case 'condition_branch':
        step.config = {
          condition: readEditorValue('ed-cond-expr'),
          nextNodeTrue: readEditorValue('ed-cond-true') || null,
          nextNodeFalse: readEditorValue('ed-cond-false') || null,
        };
        step.nextNodeId = null;
        break;
      case 'ai_agent':
        step.config = {
          systemInstruction: readEditorValue('ed-ai-system'),
          promptTemplate: readEditorValue('ed-ai-prompt'),
          variableToSave: readEditorValue('ed-ai-var') || undefined,
        };
        step.nextNodeId = nextId;
        break;
      case 'add_tag':
      case 'remove_tag':
        step.config = { tagName: readEditorValue('ed-tag-name') };
        step.nextNodeId = nextId;
        break;
      case 'update_variable':
        step.config = {
          variableName: readEditorValue('ed-var-name'),
          valueExpression: readEditorValue('ed-var-expr'),
        };
        step.nextNodeId = nextId;
        break;
      case 'delay':
        step.config = { durationSeconds: Number(readEditorValue('ed-delay-sec')) || 1 };
        step.nextNodeId = nextId;
        break;
      case 'http_request':
        step.config = {
          url: readEditorValue('ed-http-url'),
          method: readEditorValue('ed-http-method'),
          bodyExpression: readEditorValue('ed-http-body') || undefined,
        };
        step.nextNodeId = nextId;
        break;
      default:
        try {
          step.config = JSON.parse(readEditorValue('ed-step-json'));
        } catch {
          showToast('Invalid step JSON.', 'error');
          return;
        }
    }
  }

  const saveBtn = document.getElementById('btn-save-node');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
  }

  try {
    const res = await fetch(`${API_URL}/workflows/${workflow.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(workflow),
    });
    if (!res.ok) throw new Error('Save failed');
    const updated = await res.json();
    currentWorkflow = updated;
    const idx = workflows.findIndex((w) => w.id === updated.id);
    if (idx >= 0) workflows[idx] = updated;
    showToast('Node configuration saved.', 'success');
    renderWorkflowsList();
    renderCanvas();
    openNodeEditor(selectedEditorTarget.kind, selectedEditorTarget.id);
    if (window.onWorkflowLoaded) window.onWorkflowLoaded(currentWorkflow);
  } catch (err) {
    console.error(err);
    showToast('Failed to save node configuration.', 'error');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Changes';
    }
  }
}

// AI workflow generation trigger
async function generateWorkflowWithAI() {
  const promptInput = document.getElementById('ai-prompt-input');
  const prompt = promptInput.value.trim();
  const generateBtn = document.getElementById('btn-ai-generate');

  if (!prompt) {
    showToast('⚠️ Please write a workflow prompt!', 'warn');
    return;
  }

  showToast('🪄 Sparkle compiler starting! Processing prompt...', 'info');
  generateBtn.disabled = true;
  generateBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Compiling...`;
  promptInput.disabled = true;

  try {
    const res = await fetch(`${API_URL}/workflows/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prompt }),
    });

    if (!res.ok) throw new Error('AI generation failed.');

    const newWorkflow = await res.json();
    showToast('✨ Workflow compiled successfully!', 'success');
    
    // Add to local workflows, fetch fresh list, select the new one
    await fetchWorkflows();
    selectWorkflow(newWorkflow.id);
    
    promptInput.value = '';
  } catch (err) {
    console.error(err);
    showToast('❌ Failed to compile flow. Please check API credentials.', 'error');
  } finally {
    generateBtn.disabled = false;
    generateBtn.innerHTML = `<i class="fa-solid fa-bolt"></i> Generate Flow`;
    promptInput.disabled = false;
  }
}

// Modal and settings toggles
function toggleApiKeyModal() {
  const modal = document.getElementById('api-key-modal');
  modal.style.display = modal.style.display === 'none' ? 'flex' : 'none';
}

function saveApiKey() {
  const key = document.getElementById('gemini-key-input').value.trim();
  if (key) {
    localStorage.setItem('gemini_api_key', key);
    showToast('🔑 API Connection Saved locally!', 'success');
  } else {
    localStorage.removeItem('gemini_api_key');
    showToast('ℹ️ API Key cleared. Local fallback restored.', 'info');
  }
  loadApiKeyFromStorage();
  toggleApiKeyModal();
}

function createNewWorkflowModal() {
  document.getElementById('create-flow-modal').style.display = 'flex';
}

function toggleCreateFlowModal() {
  const modal = document.getElementById('create-flow-modal');
  modal.style.display = modal.style.display === 'none' ? 'flex' : 'none';
}

async function createNewWorkflowSubmit() {
  const name = document.getElementById('new-flow-name').value.trim();
  const description = document.getElementById('new-flow-desc').value.trim();

  if (!name) {
    showToast('⚠️ Workflow name is required!', 'warn');
    return;
  }

  const payload = {
    name,
    description,
    isActive: true,
    trigger: {
      id: 'trg-' + Date.now(),
      type: 'wati_message_received',
      config: { matchType: 'any', value: '' }
    },
    steps: [
      {
        id: 'step-' + Date.now(),
        name: 'Greeting welcome',
        type: 'send_message',
        config: {
          messageType: 'text',
          text: 'Welcome! You have triggered the custom workflow. Let me know how I can guide you today!'
        },
        nextNodeId: null
      }
    ]
  };

  try {
    const res = await fetch(`${API_URL}/workflows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) throw new Error('Create empty flow failed.');

    const newWorkflow = await res.json();
    showToast('🎉 Empty workflow created successfully!', 'success');
    
    // Clear modal, fetch and select
    document.getElementById('new-flow-name').value = '';
    document.getElementById('new-flow-desc').value = '';
    toggleCreateFlowModal();
    
    await fetchWorkflows();
    selectWorkflow(newWorkflow.id);
  } catch (error) {
    console.error(error);
    showToast('❌ Failed to create flow.', 'error');
  }
}

async function deleteCurrentWorkflow() {
  if (!currentWorkflow) return;
  if (!confirm(`Are you absolutely sure you want to delete workflow "${currentWorkflow.name}"?`)) return;

  try {
    const res = await fetch(`${API_URL}/workflows/${currentWorkflow.id}`, {
      method: 'DELETE'
    });

    if (!res.ok) throw new Error('Delete workflow failed.');

    showToast('🗑️ Workflow deleted successfully.', 'success');
    currentWorkflow = null;
    await fetchWorkflows();
    if (workflows.length > 0) {
      selectWorkflow(workflows[0].id);
    } else {
      selectWorkflow(null);
    }
  } catch (err) {
    console.error(err);
    showToast('❌ Failed to delete workflow.', 'error');
  }
}

// Toast Notifications System
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  let icon = '<i class="fa-solid fa-info-circle"></i>';
  if (type === 'success') {
    toast.style.borderLeftColor = 'var(--color-trigger)';
    icon = '<i class="fa-solid fa-circle-check"></i>';
  } else if (type === 'warn') {
    toast.style.borderLeftColor = 'var(--color-condition)';
    icon = '<i class="fa-solid fa-triangle-exclamation"></i>';
  } else if (type === 'error') {
    toast.style.borderLeftColor = 'var(--color-danger)';
    icon = '<i class="fa-solid fa-circle-xmark"></i>';
  } else if (type === 'info') {
    toast.style.borderLeftColor = 'var(--color-action)';
  }

  toast.innerHTML = `${icon} <span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// Utility html escaping
function escapeHtml(str) {
  if (typeof str !== 'string') return String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
