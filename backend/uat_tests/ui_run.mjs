// Runs the browser suites: node ui_run.mjs [access] [crud] [orders] ...
import { launch, save, RESULTS } from './ui_framework.mjs';
import { accessTests } from './ui_access.mjs';
const which = process.argv.slice(2);
const all = which.length === 0;
const browser = await launch();
let sessions;
try {
  if (all || which.includes('access')) sessions = await accessTests(browser);
  if (all || which.includes('crud')) { const m = await import('./ui_crud.mjs'); await m.crudTests(browser); }
  if (all || which.includes('layout')) { const m = await import('./ui_layout.mjs'); await m.layoutTests(browser); }
  if (all || which.includes('extra')) { const m = await import('./ui_extra.mjs'); await m.extraTests(browser); }
  if (all || which.includes('orders')) { const m = await import('./ui_orders.mjs'); await m.orderTests(browser); }
  if (all || which.includes('workflow')) { const m = await import('./ui_workflow.mjs'); await m.workflowTests(browser); }
  if (all || which.includes('round3')) { const m = await import('./ui_round3.mjs'); await m.round3Tests(browser); }
  if (all || which.includes('round4')) { const m = await import('./ui_round4.mjs'); await m.round4Tests(browser); }
  if (all || which.includes('round5')) { const m = await import('./ui_round5.mjs'); await m.round5Tests(browser); }
  if (all || which.includes('round6')) { const m = await import('./ui_round6.mjs'); await m.round6Tests(browser); }
  if (all || which.includes('services')) { const m = await import('./ui_services.mjs'); await m.serviceTests(browser); }
  if (all || which.includes('round8')) { const m = await import('./ui_round8.mjs'); await m.round8Tests(browser); }
  if (all || which.includes('round9')) { const m = await import('./ui_round9.mjs'); await m.round9Tests(browser); }
  if (all || which.includes('round10')) { const m = await import('./ui_round10.mjs'); await m.round10Tests(browser); }
  if (all || which.includes('round11')) { const m = await import('./ui_round11.mjs'); await m.round11Tests(browser); }
  if (all || which.includes('round12')) { const m = await import('./ui_round12.mjs'); await m.round12Tests(browser); }
  if (all || which.includes('enhancements')) { const m = await import('./ui_enhancements.mjs'); await m.enhancementTests(browser); }
} finally {
  await browser.close();
  save(new URL(`./ui_results_${which.join('-') || 'all'}.json`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
}
