import { Database } from '../db/database';
import { WorkflowExecutor } from '../services/executor';
import { WatiService } from '../services/wati';

async function runTests() {
  console.log('\n==================================================');
  console.log('🧪 RUNNING AUTOMATED UNIT TESTS FOR WATI EXECUTOR');
  console.log('==================================================\n');

  const db = Database.getInstance();
  const wati = WatiService.getInstance();
  const executor = new WorkflowExecutor();

  const testContactId = '+19998887777';
  const testContactName = 'UnitTestBot';

  try {
    // Test 1: Trigger exact keyword or default welcome flow
    console.log('▶️ TEST 1: Greeting Trigger (Trigger Welcome Node)');
    
    // Clear mock histories
    wati.clearOutboundMessages();
    
    await executor.handleMessageReceived(testContactId, testContactName, 'Hello there!');

    // Verify a message was sent back
    const outbound1 = wati.getOutboundMessages(testContactId);
    if (outbound1.length === 0) {
      throw new Error('FAIL: No outbound messages sent on welcome trigger!');
    }

    const welcomeMsg = outbound1[0].text;
    console.log(`[VERIFY] Sent message: "${welcomeMsg}"`);
    if (!welcomeMsg.includes('Welcome to our AI Smart Support')) {
      throw new Error(`FAIL: Welcome message text did not match! Found: "${welcomeMsg}"`);
    }
    console.log('✅ TEST 1 PASSED: Welcome flow triggered and executed correctly.\n');


    // Test 2: Resume workflow with AI Agent node and conditional checks
    console.log('▶️ TEST 2: AI Query (Resuming Execution & Branching)');
    
    wati.clearOutboundMessages();

    // In the seeded support workflow:
    // If the message does not match greetings (hello/hi), it triggers the AI Agent block.
    // Let's send a message mentioning pricing.
    await executor.handleMessageReceived(testContactId, testContactName, 'How much does your Pro plan cost?');

    const outbound2 = wati.getOutboundMessages(testContactId);
    if (outbound2.length === 0) {
      throw new Error('FAIL: No outbound messages sent during AI Agent execution resumption!');
    }

    console.log('[VERIFY] Simulated Outbound responses:');
    outbound2.forEach((msg, idx) => {
      console.log(`   Message ${idx + 1}: "${msg.text}"`);
    });

    // Check if AI response contains price info (mock is seeded to return starter at $29, pro at $79)
    const aiResponse = outbound2[0].text;
    if (!aiResponse.includes('$79') && !aiResponse.includes('pricing')) {
      throw new Error(`FAIL: AI reply did not resolve correctly. Found: "${aiResponse}"`);
    }

    // Check if tag was successfully added
    const contact = wati.getContact(testContactId);
    if (!contact || !contact.tags.includes('Hot Lead')) {
      throw new Error('FAIL: Contact was not tagged as "Hot Lead" following pricing condition branch!');
    }
    console.log('✅ TEST 2 PASSED: Resumed workflow, evaluated AI response, checked condition branches, and updated contact tags.\n');

    console.log('==================================================');
    console.log('🎉 ALL AUTOMATED UNIT TESTS PASSED SUCCESSFULLY! 🎉');
    console.log('==================================================\n');
    process.exit(0);

  } catch (error: any) {
    console.error('\n❌ UNIT TEST FAILED:', error.message);
    process.exit(1);
  }
}

// Run the script
runTests();
