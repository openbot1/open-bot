import test from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER_PROCESS_EGRESS_BOUNDARY_REQUIRED } from '../packages/tools/dist/browserProcessEgressBoundary.js';
import { launchPlaywrightBrowser, createBrowserSession } from '../packages/tools/dist/browserAutomation.js';
import { launchPlaywrightBrowserV2 } from '../packages/tools/dist/browserV2/driverV2.js';
import { createBrowserV2ToolsSession } from '../packages/tools/dist/browserV2Tools.js';
test('the browser gate requires an OS-enforced process-tree boundary',()=>assert.match(BROWSER_PROCESS_EGRESS_BOUNDARY_REQUIRED,/native OS-enforced process-tree egress boundary/));
test('direct V1/V2 launchers reject before Chromium startup',async()=>{
 await assert.rejects(()=>launchPlaywrightBrowser({headless:true}),/native OS-enforced process-tree egress boundary/i);
 await assert.rejects(()=>launchPlaywrightBrowserV2({headless:true}),/native OS-enforced process-tree egress boundary/i);
});
test('public V1 session refuses navigation without opening Chromium',async()=>{
 const session=createBrowserSession();try{const tool=session.tools.find(x=>x.definition.name==='browser_navigate');const out=await tool.execute({url:'https://example.com/'},{workspaceDir:process.cwd()});assert.match(out,/native OS-enforced process-tree egress boundary/i);assert.equal(session.isOpen(),false);}finally{await session.close();}
});
test('public V2 tools refuse navigation without opening Chromium',async()=>{
 const {tools,session}=createBrowserV2ToolsSession();try{const tool=tools.find(x=>x.definition.name==='browser_v2_navigate');const out=await tool.execute({url:'https://example.com/'},{workspaceDir:process.cwd()});assert.match(out,/native OS-enforced process-tree egress boundary/i);assert.equal(session.isOpen(),false);}finally{await session.close();}
});
