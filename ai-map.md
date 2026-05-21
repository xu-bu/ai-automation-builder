# 🗺️ AI System Map: Wati Automation Builder

This file serves as a comprehensive semantic index and structural guide specifically designed for AI Coding Agents and LLMs. **Before making any modifications or answering questions in this repository, read this file to understand the architecture, data models, and API contracts.**

---

## 📌 1. Repository Purpose & Context
This repository contains a **Wati AI-Assisted Automation Builder (Flow Studio)** developed as a hiring assessment. It is a full-stack, zero-dependency Node.js/TypeScript application designed to:
1. Allow users to build WhatsApp conversational workflows using **natural language prompts** compiled via Gemini.
2. Run a robust **step-by-step workflow execution engine** locally.
3. Simulate and test flows in a gorgeous **interactive WhatsApp Sandbox Chat UI** with visual path-tracing.

---

## 📂 2. File-by-File Responsibility Directory

```
📁 root/
├── 📄 package.json              # Express, TypeScript, Gemini SDK, CORS, Dotenv, UUID
├── 📄 tsconfig.json            # Target ES2022, CommonJS, rootDir: src, outDir: dist
├── 📄 README.md                # Premium human-facing onboarding documentation
├── 📄 ai-map.md                # [This File] Machine-readable developer context index
│
├── 📁 data/
│   └── 📄 db.json              # Local persistent JSON database (Seeded workflows & runs)
│
├── 📁 src/
│   ├── 📄 index.ts             # Express initialization, global CORS, static dashboard delivery
│   ├── 📄 config.ts            # Environment loader (PORT, GEMINI_API_KEY)
│   │
│   ├── 📁 models/
│   │   └── 📄 types.ts         # Core Domain Models (Workflow, Trigger, Action, Execution, Logs)
│   │
│   ├── 📁 db/
│   │   └── 📄 database.ts      # Singleton transaction-safe JSON file driver & seeded default flows
│   │
│   ├── 📁 services/
│   │   ├── 📄 wati.ts          # Mock WhatsApp service (outbound histories, contact tag actions)
│   │   ├── 📄 executor.ts      # Core Workflow Execution engine (loops, template resolution, operators)
│   │   └── 📄 ai.ts            # Gemini AI Service & Deterministic Semantic Fallback Compilers
│   │
│   ├── 📁 routes/
│   │   └── 📄 routes.ts        # REST API endpoints (Workflows CRUD, webhook triggers, chat simulator)
│   │
│   ├── 📁 tests/
│   │   └── 📄 executor.test.ts # Zero-dependency multi-turn automated unit test suite
│   │
│   └── 📁 public/              # Static Frontend Workspace Dashboard
│       ├── 📄 index.html       # Visual studio canvas, WhatsApp simulator shell, API modal
│       ├── 📁 css/
│       │   └── 📄 style.css    # HSL-controlled atmospheric glows, glassmorphism tables, anim bubbles
│       └── 📁 js/
│           ├── 📄 app.js       # Grid renderer, SVG bezier curve connection lines, AI generation triggers
│           └── 📄 simulator.js # Simulated chat triggers, live trace pacing, contact inspectors
```

---

## 🗂️ 3. Core Data Schemas & Configurations (`src/models/types.ts`)

### A. Workflow Structure
```typescript
export interface Workflow {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  trigger: TriggerNode;
  steps: ActionNode[];
  createdAt: string;
  updatedAt: string;
}
```

### B. Node Types and Configs
1. **TriggerNode (`type: 'wati_message_received' | 'webhook_received' | 'tag_added'`)**
   * Config: `{ matchType: 'any' | 'exact' | 'contains' | 'regex'; value: string }`
2. **`send_message` Action**
   * Config: `{ messageType: 'text' | 'interactive'; text: string; buttons?: Array<{ id: string; text: string }> }`
3. **`condition_branch` Action**
   * Config: `{ condition: string; nextNodeTrue: string | null; nextNodeFalse: string | null }`
   * *Note: `nextNodeId` must always be `null` on condition_branch nodes.*
4. **`ai_agent` Action**
   * Config: `{ systemInstruction: string; promptTemplate: string; variableToSave: string }`
5. **`add_tag` / `remove_tag` Actions**
   * Config: `{ tagName: string }`
6. **`update_variable` Action**
   * Config: `{ variableName: string; valueExpression: string }`
7. **`delay` Action**
   * Config: `{ durationSeconds: number }`
8. **`http_request` Action**
   * Config: `{ url: string; method: 'GET' | 'POST'; headers?: Record<string, string>; bodyExpression?: string }`

---

## ⚙️ 4. Execution Engine Logic (`src/services/executor.ts`)

### A. Variable Scope
Workflow variables are stored inside `execution.variables` and pre-populated with:
* `contactId`: Mobile number of simulated user (e.g. `+19998887777`).
* `contactName`: Name of contact (e.g. `Carroll`).
* `contactTags`: String array of contact tags (e.g. `['Hot Lead']`).
* `lastMessageText`: Raw text of the incoming message.
* `inboundHistory` / `outboundHistory`: Message histories for context tracking.
* Dynamic custom fields (e.g., `variables.my_custom_var`).

### B. Template Resolution
`resolveTemplateString(str, execution)` replaces all double curly brackets `{{key}}` with variable values:
* `{{lastMessageText}}` resolves directly.
* `{{variables.varName}}` resolves nested custom variables.

### C. Condition Evaluation (`evaluateCondition`)
Parses and evaluates logical expressions case-insensitively without using `eval()`.
* **Logical Splitting**: Supports basic binary splits (`' or '` / `' and '`).
* **Supported Operators**:
  1. `contains`: Substring lookup (`"cleanLeft.includes(cleanRight)"`).
  2. `equals` / `==` / `=`: Strict value comparison (`"cleanLeft === cleanRight"`).
  3. `includes`: Array inclusion (for tags checking, parses LHS array and checks for clean RHS).

---

## 🌐 5. REST API Endpoints Contract (`src/routes/routes.ts`)

| HTTP Method | Route | Description | Payload Schema |
|-------------|-------|-------------|----------------|
| **GET** | `/api/workflows` | Retrieve all workflows | None |
| **POST** | `/api/workflows` | Create a new workflow | `Omit<Workflow, 'id' \| 'createdAt' \| 'updatedAt'>` |
| **DELETE** | `/api/workflows/:id` | Delete workflow by ID | None |
| **POST** | `/api/workflows/generate` | Sparkle prompt compiler | `{ prompt: string }` |
| **POST** | `/api/simulator/chat` | Simulated WhatsApp inbound; **runs only `workflowId`** (not all active workflows) | `{ contactId: string, contactName: string, text: string, workflowId: string }` |
| **POST** | `/api/webhooks/wati` | Real Wati Webhook receiver | Wati inbound webhook schema |

---

## 💡 6. Coding & Architectural Conventions

1. **Singleton Services**: `Database`, `WatiService`, and `AIService` enforce Singletons accessed via `.getInstance()`.
2. **Deterministic Fallbacks**: If no `GEMINI_API_KEY` is present, the app automatically runs an offline chatbot responder and keyword-based visual flow compiler. **Do not break the fallback!**
3. **No Unsafe Evaluations**: Never use `eval()` or `Function()` to parse user conditions or strings.
4. **CSS variables**: Any dashboard color change must utilize HSL variables in `style.css` (e.g. `--color-primary`, `--border-glass`) to preserve cohesive glassmorphism.

---

## 🛠️ 7. Standard How-To Recipes

### How to Add a New Action Node Type:
1. Open `src/models/types.ts` and append the type name to `ActionNode['type']`.
2. Update the switch-case in `executeNode` inside `src/services/executor.ts` to implement its runtime logic.
3. Add its icon and descriptions to `getNodeIcon` and `getNodeDescription` in `src/public/js/app.js`.

### How to Seed a New Workflow:
1. Add the workflow configuration to `seedDefaultWorkflows` in `src/db/database.ts`.
2. Delete your local `data/db.json` and restart the server (`npm run dev`) to force re-seeding.
