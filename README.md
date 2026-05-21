# Wati AI Flow Studio 🚀

Welcome to the **Wati AI Flow Studio**—an intelligent, visual, and highly scalable messaging journey orchestrator built for the Wati technical assessment.

This project enables businesses to visually design complex conversational workflows, automate customer outreach, execute conditional business routing, inject Gemini-powered AI Agent nodes, and test execution behaviors inside a sandboxed chat simulator with live trace diagnostics.

![Wati AI Flow Studio — dashboard, canvas, chat simulator, and trace logs](ui.png)

---

## ✨ Features & Capabilities

* **🔮 Glassmorphism Studio Dashboard**: A responsive, premium dark-mode interface built on CSS variables, floating orbs, blurred backdrops, and active keyframe animations.
* **🪄 AI-Guided Flow Compiler**: A natural language input field that translates prompts (e.g. *"Create a lead gen form that asks for email and triggers a webhook"*) into operational multi-node JSON diagrams instantly using Gemini.
* **✏️ Visual Node Editor**: Click any trigger or step on the canvas to edit its configuration in a property panel and save changes to the database instantly.
* **🔗 Flow Connection Lines**: SVG bezier paths visualize execution order between nodes (trigger → steps, linear `nextNodeId`, and TRUE/FALSE branches).
* **🧠 Decoupled Orchestration Engine**: Evaluates linear triggers, executes branches on compound logical statements (`contains`, `equals`, `includes`, `or`, `and`) case-insensitively, and resolves dynamic string templates (`{{contactName}}`).
* **📱 WhatsApp Chat Simulator**: An emulated WhatsApp client that lets you trigger webhook actions, view outbound button menus, inspect user properties, and analyze variable state in real-time.
* **📡 Real-Time Visual Tracer**: Highlights active execution nodes in the visual grid, animates active paths, and prints microsecond-accurate logs inside a system console tab.
* **💾 Zero-Setup Persistent DB**: An atomic, transaction-safe JSON database that runs locally out-of-the-box (pre-seeded with multi-step workflows).

---

## 🏗️ Architecture Design

The service maintains a highly modular, layer-separated structure adhering to robust software design principles:

```
src/
├── index.ts                # Server entry point, middleware & static folder mapping
├── config.ts               # Configurations & dotenv parsing
├── db/
│   └── database.ts         # Persistent JSON database (CRUD & pre-seeded workflows)
├── models/
│   └── types.ts            # Core TypeScript triggers, actions, and executions schemas
├── services/
│   ├── ai.ts               # Gemini integration & offline semantic fallbacks
│   ├── executor.ts         # Step-by-step DAG workflow orchestrator runtime
│   └── wati.ts             # Simulated Wati contact metadata & tag manager
├── routes/
│   └── routes.ts           # REST API endpoints (Workflows, Webhooks, executions & simulators)
├── public/                 # Static assets folder (Studio Interface)
│   ├── index.html          # Workspace markup grid, simulator UI, and modal panels
│   ├── css/
│   │   └── style.css       # Visual system styles (Atmospheric glows, HSL themes)
│   └── js/
│       ├── app.js          # Node visualizer, connection curves, and prompt triggers
│       └── simulator.js    # Message bubblers, delay pacers, and live tracers
└── tests/
    └── executor.test.ts    # Automated multi-turn conversational testing suite
```

---

## 🚀 Quick Start Setup

### Prerequisites
* **Node.js**: `v18.0.0` or higher (tested on `v22.14.0`)
* **npm**: `v9.0.0` or higher

### 1. Install Dependencies
Clone the repository and install the standard dependencies:
```bash
npm install
```

### 2. Configure Environment Variables
Copy the example environment file and add your custom Gemini key (optional):
```bash
cp .env.example .env
```
*Note: If no `GEMINI_API_KEY` is provided, the application automatically enters **Intelligent Fallback Mode**, using a local semantic compiler and keyword chatbot to keep the application 100% operational and testable.*

### 3. Run the Development Server
Launch the compiler and Express backend:
```bash
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your web browser.

---

## 🎛️ Using the Flow Studio

### Create or load a workflow

1. **New Flow** — Create an empty workflow from the header button.
2. **Generate Flow** — Type a natural-language prompt in the AI bar (works with or without a Gemini API key).
3. **Saved Journeys** — Click a workflow in the left panel to load it on the canvas.

### Edit node configuration

![Edit Node panel — configure step name, conditions, and branch targets](editSingleNode.png)

1. Click a **Trigger** or **step** card on the canvas (selected nodes show a purple outline).
2. Use the **Edit Node** panel below the canvas to change fields (message text, conditions, tags, AI prompts, etc.).
3. Click **Save Changes** — updates are persisted via `PUT /api/workflows/:id` into `data/db.json`.

Template variables such as `{{lastMessageText}}`, `{{contactName}}`, and `{{variables.myVar}}` can be used in message and expression fields.

### Connect steps (define execution order)

Connections are **not** drawn by drag-and-drop. They are defined in the node editor and rendered automatically as SVG lines on the canvas.

| Node type | How to link |
|-----------|-------------|
| **Trigger** | Automatically connects to the workflow **entry step** (the step not referenced by any other step’s “next” or branch target). |
| **Linear steps** (`send_message`, `ai_agent`, tags, `delay`, `http_request`, …) | Set **Next Step** to the following node, or **— None —** to end the branch. |
| **Condition branch** | Set **If TRUE → Step** and **If FALSE → Step** (green/red lines on the canvas). |

**Interactive buttons** (`send_message` with `messageType: interactive`): enter one button per line as `button_id|Button label` in the Buttons field.

### Test a workflow

1. Select the workflow on the canvas.
2. In the right **Chat Simulator**, send a message that matches the trigger (e.g. keyword for `contains`, or any message for `matchType: any`).
3. Open **Trace Logs** to see per-node execution and highlighted paths on the canvas.

Optional: set a **Gemini API Key** in the header for AI generation and AI Agent nodes; without a key, the app uses deterministic offline fallbacks.

---

## 🌐 REST API (workflows)

| Method | Route | Description |
|--------|-------|-------------|
| `GET` | `/api/workflows` | List all workflows |
| `GET` | `/api/workflows/:id` | Get one workflow |
| `POST` | `/api/workflows` | Create workflow |
| `PUT` | `/api/workflows/:id` | Update workflow (used by the node editor) |
| `DELETE` | `/api/workflows/:id` | Delete workflow |
| `POST` | `/api/workflows/generate` | AI-compile workflow from `{ "prompt": "..." }` |
| `POST` | `/api/simulator/chat` | Run simulator with `{ contactId, contactName, text, workflowId }` |

---

## 🧪 Run Automated Tests

To run the full suite of automated multi-turn conversational unit tests:
```bash
npm run test
```
The test verifies:
1. Webhook trigger matching on keyword criteria.
2. Inbound execution initiation and variable mapping.
3. Resumption of multi-turn conversational stages.
4. AI Agent prompt resolution, dynamic branching evaluation, and contact tagging updates.

---

## 🔌 Trigger & Action Specifications

### Supported Triggers (`TriggerNode`)
* **`wati_message_received`**: Triggers on user messaging. Matches on `exact`, `contains`, `regex`, or `any` incoming inputs.
* **`webhook_received`**: Triggered by incoming API endpoints.
* **`tag_added`**: Triggers when specific profile tags are appended.

### Supported Actions (`ActionNode`)
* **Send Message (`send_message`)**: Sends standard text bubbles or interactive button menus.
* **Condition Branch (`condition_branch`)**: Splits the execution path based on variable criteria.
* **AI Agent (`ai_agent`)**: Passes prompt rules to Gemini, logs conversation history, and saves response variables.
* **Update Variable (`update_variable`)**: Extracts substrings, extracts emails/phone numbers via regular expressions (`regex: [pattern]`), or saves values.
* **Add/Remove Tag (`add_tag` / `remove_tag`)**: Modifies Wati contact metadata tags in real-time.
* **Delay (`delay`)**: Pauses the executing pipeline for a specific duration.
* **HTTP Webhook Request (`http_request`)**: Fired POST/GET requests to external systems (e.g. CRMs or Slack triggers) utilizing global native fetch APIs.

---

## 💎 Design Highlights

* **Glowing Orbs**: Animated floating SVG shapes with heavy blur gradients to establish depth.
* **Fluid Bezier Paths**: Connection lines are computed between connector dots on node cards; TRUE/FALSE branches use green and red strokes with labels. Paths animate during simulator trace runs.
* **Interactive Chat Simulator**: Emulated phone headers, typing bubble indicators, responsive bubbles, custom buttons, and dynamic state-variable viewers.

For machine-readable architecture details (schemas, executor rules, file map), see [`ai-map.md`](./ai-map.md).

---

## 📝 License
This project is prepared exclusively as a technical submission for the Wati Engineering recruitment process.
