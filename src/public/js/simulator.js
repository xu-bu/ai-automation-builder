// Global simulator variables
let simulatorLogs = [];

async function resetSimulatorExecution() {
  if (!currentWorkflow) return;
  try {
    await fetch(`${API_URL}/simulator/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId: activeSimulatorContact,
        workflowId: currentWorkflow.id,
      }),
    });
  } catch (err) {
    console.warn('[SIMULATOR] Could not reset execution state:', err);
  }
}

// Listen for workflow changes
window.onWorkflowLoaded = async (workflow) => {
  console.log('[SIMULATOR] Loaded workflow context:', workflow.name);
  await resetSimulatorExecution();
  clearChatWindow();
  clearTraceLogs();
  
  // Set up initial instructions based on trigger keywords
  const trigger = workflow.trigger;
  const chatWindow = document.getElementById('wa-chat-window');
  
  if (trigger.type === 'wati_message_received') {
    const config = trigger.config;
    let hint = 'Send <b>any</b> message to trigger this flow!';
    if (config.matchType === 'exact') hint = `Send exactly <code>"${escapeHtml(config.value)}"</code> to trigger this flow!`;
    if (config.matchType === 'contains') hint = `Send a message containing keyword <code>"${escapeHtml(config.value)}"</code> to trigger this flow!`;
    if (config.matchType === 'regex') hint = `Send a message matching regex <code>/${escapeHtml(config.value)}/i</code> to trigger this flow!`;
    
    appendSystemMessage(hint);
  }
  
  updateContactInspector();
};

function switchSimulatorTab(tabName) {
  const tabChat = document.getElementById('tab-chat');
  const tabLogs = document.getElementById('tab-logs');
  const tabBtns = document.querySelectorAll('.tab-btn');

  tabBtns.forEach(btn => btn.classList.remove('active'));

  if (tabName === 'chat') {
    tabChat.classList.remove('hidden');
    tabLogs.classList.add('hidden');
    tabBtns[0].classList.add('active');
  } else {
    tabChat.classList.add('hidden');
    tabLogs.classList.remove('hidden');
    tabBtns[1].classList.add('active');
  }
}

// Update simulation contact profile info
function updateSimContact() {
  activeSimulatorName = document.getElementById('sim-contact-name').value.trim() || 'Carroll';
  updateContactInspector();
}

function updateContactInspector(variables = {}, tags = []) {
  const tagsList = document.getElementById('inspector-tags-list');
  const varsList = document.getElementById('inspector-vars-list');

  // Load active tags from mock
  if (tags.length === 0) {
    tagsList.innerHTML = `<span class="tag-badge empty">None</span>`;
  } else {
    tagsList.innerHTML = tags.map(t => `<span class="tag-badge"><i class="fa-solid fa-tag"></i> ${escapeHtml(t)}</span>`).join('');
  }

  // Load variables
  const keys = Object.keys(variables).filter(
    (k) =>
      !k.startsWith('__') &&
      !['inboundHistory', 'outboundHistory', 'contactId', 'contactName', 'contactTags', 'lastMessageText'].includes(k)
  );
  if (keys.length === 0) {
    varsList.innerHTML = `<div class="empty-vars-text">Send message to populate state scope.</div>`;
  } else {
    varsList.innerHTML = keys.map(k => `
      <div class="var-tag">
        <strong>${escapeHtml(k)}</strong>
        <span>${escapeHtml(JSON.stringify(variables[k]))}</span>
      </div>
    `).join('');
  }
}

// Clear UI windows
function clearChatWindow() {
  const window = document.getElementById('wa-chat-window');
  window.innerHTML = `
    <div class="system-bubble"><span>Simulator Cleared</span></div>
  `;
}

function clearTraceLogs() {
  const console = document.getElementById('logs-console');
  console.innerHTML = `<div class="console-empty">Console inactive. Send simulator message to trace node logs.</div>`;
  simulatorLogs = [];
}

// Append Chat bubble helper
function appendChatMessage(text, direction = 'inbound') {
  const chatWindow = document.getElementById('wa-chat-window');
  const bubble = document.createElement('div');
  bubble.className = `wa-bubble ${direction}`;
  
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  bubble.innerHTML = `
    <span>${text}</span>
    <span class="time">${time}</span>
  `;
  
  chatWindow.appendChild(bubble);
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

function appendSystemMessage(htmlText) {
  const chatWindow = document.getElementById('wa-chat-window');
  const bubble = document.createElement('div');
  bubble.className = 'system-bubble';
  bubble.innerHTML = `<span>${htmlText}</span>`;
  chatWindow.appendChild(bubble);
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

function appendOutboundInteractive(text, buttons) {
  const chatWindow = document.getElementById('wa-chat-window');
  const bubble = document.createElement('div');
  bubble.className = `wa-bubble outbound`;
  
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  
  let buttonsHtml = '';
  if (buttons && buttons.length > 0) {
    buttonsHtml = `
      <div class="wa-buttons-container">
        ${buttons.map(b => `<div class="wa-sim-btn" onclick="clickInteractiveButton('${escapeHtml(b.id)}', '${escapeHtml(b.text)}')">${escapeHtml(b.text)}</div>`).join('')}
      </div>
    `;
  }

  bubble.innerHTML = `
    <span>${text}</span>
    ${buttonsHtml}
    <span class="time">${time}</span>
  `;
  
  chatWindow.appendChild(bubble);
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

// User clicks a simulated Wati interactive button message!
function clickInteractiveButton(btnId, btnText) {
  appendChatMessage(btnText, 'inbound');
  // Wati sends the button id as the inbound payload; conditions often match on btn id
  sendSimulatorTrigger(btnId);
}

// Keydown listener
function handleMessageKeydown(event) {
  if (event.key === 'Enter') {
    sendSimulatorChatMessage();
  }
}

// Send user message
async function sendSimulatorChatMessage() {
  const input = document.getElementById('wa-message-input');
  const text = input.value.trim();
  if (!text) return;

  // Append user bubble instantly
  appendChatMessage(text, 'inbound');
  input.value = '';

  await sendSimulatorTrigger(text);
}

// Call backend simulated execution endpoint and run the step trace!
async function sendSimulatorTrigger(messageText) {
  if (!currentWorkflow) {
    showToast('⚠️ No workflow loaded to simulate!', 'error');
    return;
  }

  try {
    const res = await fetch(`${API_URL}/simulator/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contactId: activeSimulatorContact,
        contactName: activeSimulatorName,
        text: messageText,
        workflowId: currentWorkflow.id,
      }),
    });

    if (!res.ok) throw new Error('Simulation API request failed.');

    const data = await res.json();
    if (data.success) {
      await animateExecutionTrace(data.execution, data.outbound);
    }
  } catch (error) {
    console.error('Simulator error:', error);
    showToast('❌ Simulation error. Backend failed to orchestrate.', 'error');
  }
}

// Animate Node execution tracing in visual layout maps
async function animateExecutionTrace(execution, outboundMessages) {
  if (!execution) return;

  const vars = execution.variables || {};
  const allLogs = execution.logs || [];

  // Only animate logs from this simulator turn (after latest Start/Resume)
  let turnStartIdx = 0;
  for (let i = allLogs.length - 1; i >= 0; i--) {
    const msg = allLogs[i].message || '';
    if (msg.startsWith('Started workflow') || msg.startsWith('Resuming workflow')) {
      turnStartIdx = i;
      break;
    }
  }
  const logs = allLogs.slice(turnStartIdx);

  const contactTags = vars.contactTags || [];
  updateContactInspector(vars, contactTags);

  const nodeSequence = [];
  const nodeLogsMap = new Map();

  logs.forEach((log) => {
    if (log.nodeId) {
      if (!nodeLogsMap.has(log.nodeId)) {
        nodeLogsMap.set(log.nodeId, []);
        nodeSequence.push({ id: log.nodeId, name: log.nodeName });
      }
      nodeLogsMap.get(log.nodeId).push(log);
    } else {
      // System root logs
      appendConsoleLog(log);
    }
  });

  // Sequentially animate the path highlighting on canvas!
  for (let i = 0; i < nodeSequence.length; i++) {
    const nodeItem = nodeSequence[i];
    const nodeEl = document.getElementById(`node-${nodeItem.id}`);
    
    if (nodeEl) {
      // 1. Highlight Node Card
      nodeEl.classList.add('active-trace');
      
      // Highlight incoming SVG path
      const connectionPath = document.querySelector(`.path-${nodeItem.id}`);
      if (connectionPath) {
        connectionPath.classList.add('active');
        connectionPath.style.stroke = 'var(--color-primary)';
      }

      // 2. Append node specific console logs
      const nodeLogs = nodeLogsMap.get(nodeItem.id);
      nodeLogs.forEach((log) => appendConsoleLog(log));

      // 3. Simulated typing delay for premium pacing
      await new Promise(resolve => setTimeout(resolve, 800));

      // Remove card glow active outline so only currently running block glows
      nodeEl.classList.remove('active-trace');
    }
  }

  // 4. Finally, append simulated outbound WhatsApp replies sent during this session!
  if (outboundMessages && outboundMessages.length > 0) {
    for (const msg of outboundMessages) {
      // Add a slight typing indicator duration
      appendSystemMessage('<i>Typing...</i>');
      await new Promise(resolve => setTimeout(resolve, 600));
      
      // Remove the "typing..." text
      const chatWindow = document.getElementById('wa-chat-window');
      if (chatWindow.lastChild && chatWindow.lastChild.innerHTML.includes('Typing...')) {
        chatWindow.lastChild.remove();
      }

      if (msg.type === 'interactive') {
        appendOutboundInteractive(msg.text, msg.buttons);
      } else {
        appendChatMessage(msg.text, 'outbound');
      }
    }
  }

  // Final update of variables and tags
  updateContactInspector(vars, contactTags);
}

// Append visual logging details
function appendConsoleLog(log) {
  const consoleEl = document.getElementById('logs-console');
  
  // Remove console empty message if present
  const empty = consoleEl.querySelector('.console-empty');
  if (empty) empty.remove();

  const logItem = document.createElement('div');
  logItem.className = `log-item log-${log.type}`;

  const time = new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const typeTag = log.type.toUpperCase();
  const sourceName = log.nodeName ? `[${log.nodeName}]` : '[SYSTEM]';

  logItem.innerHTML = `
    <div class="log-item-meta">
      <span>${time}</span>
      <span>${typeTag}</span>
      <span>${sourceName}</span>
    </div>
    <div class="log-item-msg">${escapeHtml(log.message)}</div>
  `;

  consoleEl.appendChild(logItem);
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

// Helper to escape HTML safely
function escapeHtml(str) {
  if (typeof str !== 'string') return String(str);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
