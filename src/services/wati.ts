export interface MockContact {
  id: string; // phone number e.g. "+123456789"
  name: string;
  tags: string[];
  customParams: Record<string, string>;
}

export class WatiService {
  private static instance: WatiService;
  // Simple in-memory mock store for simulated WhatsApp contacts
  private contacts: Map<string, MockContact> = new Map();
  // List of simulated outbound messages sent by Wati (so the simulator can poll or display them)
  private outboundMessageHistory: Array<{
    contactId: string;
    text: string;
    timestamp: string;
    type: 'text' | 'interactive';
    buttons?: any[];
  }> = [];

  private constructor() {
    // Seed a couple of simulator contacts
    this.contacts.set('+1234567890', {
      id: '+1234567890',
      name: 'Carroll',
      tags: ['Existing User'],
      customParams: { role: 'developer' },
    });
    this.contacts.set('+9876543210', {
      id: '+9876543210',
      name: 'Hiring Manager',
      tags: [],
      customParams: { company: 'Wati' },
    });
  }

  public static getInstance(): WatiService {
    if (!WatiService.instance) {
      WatiService.instance = new WatiService();
    }
    return WatiService.instance;
  }

  public getOrCreateContact(contactId: string, name: string = 'User'): MockContact {
    if (!this.contacts.has(contactId)) {
      this.contacts.set(contactId, {
        id: contactId,
        name: name,
        tags: [],
        customParams: {},
      });
    }
    return this.contacts.get(contactId)!;
  }

  public getContact(contactId: string): MockContact | undefined {
    return this.contacts.get(contactId);
  }

  public async sendMockMessage(
    contactId: string,
    text: string,
    messageType: 'text' | 'interactive' = 'text',
    buttons?: any[]
  ): Promise<boolean> {
    console.log(`[WATI MOCK SEND] To ${contactId}: ${text} (${messageType})${buttons ? ` with buttons: ${JSON.stringify(buttons)}` : ''}`);
    
    this.outboundMessageHistory.push({
      contactId,
      text,
      timestamp: new Date().toISOString(),
      type: messageType,
      buttons,
    });
    return true;
  }

  public async addTag(contactId: string, tagName: string): Promise<boolean> {
    const contact = this.getOrCreateContact(contactId);
    if (!contact.tags.includes(tagName)) {
      contact.tags.push(tagName);
      console.log(`[WATI MOCK TAG ADD] Tag "${tagName}" added to contact ${contactId}`);
    }
    return true;
  }

  public async removeTag(contactId: string, tagName: string): Promise<boolean> {
    const contact = this.getOrCreateContact(contactId);
    contact.tags = contact.tags.filter((t) => t !== tagName);
    console.log(`[WATI MOCK TAG REMOVE] Tag "${tagName}" removed from contact ${contactId}`);
    return true;
  }

  public getOutboundMessages(contactId?: string) {
    if (contactId) {
      return this.outboundMessageHistory.filter((m) => m.contactId === contactId);
    }
    return this.outboundMessageHistory;
  }

  public clearOutboundMessages() {
    this.outboundMessageHistory = [];
  }
}
