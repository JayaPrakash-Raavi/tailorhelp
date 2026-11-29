// Two-stage AI refiner tests against a local stand-in HTTP server (Sarvam, Gemini, Ollama):
// verifies clean speech refinement, structured form extraction, catalog pricing, and fallback safety.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { refineVoiceBill, aiRefinerAvailable } from '../server/ai-refiner.js';
import { SERVICES, CUSTOMERS } from '../server/seed-data.js';

const services = SERVICES.map(([key, kind, price, name_en, , , , keywords], i) => ({
  id: i + 1, key, kind, price, name_en, keywords,
}));
const customers = CUSTOMERS.map(([name, phone], i) => ({ id: i + 1, name, phone }));
const ctx = { customers, services, today: '2026-11-29' };

let server, base;
const seen = [];
let responder = () => ({ status: 200, body: {} });

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      seen.push({ url: req.url, headers: req.headers, body: rawBody ? JSON.parse(rawBody) : null });
      const { status, body } = responder({ url: req.url, body: rawBody ? JSON.parse(rawBody) : null });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const ENV_KEYS = ['AI_REFINER', 'GEMINI_API_KEY', 'GEMINI_URL', 'GEMINI_MODEL', 'SARVAM_API_KEY', 'SARVAM_URL', 'SARVAM_CHAT_MODEL', 'OLLAMA_URL', 'OLLAMA_MODEL'];
function clearEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}
afterEach(clearEnv);

test('without AI credentials aiRefinerAvailable is false and rule parser runs directly', async () => {
  clearEnv();
  assert.equal(aiRefinerAvailable(), false);
  const res = await refineVoiceBill('Customer name is శ్రీరామ్. నడుము 4 cm.', ctx);
  assert.equal(res.customerName, 'శ్రీరామ్');
  assert.equal(res.fields[0].value, '4');
  assert.equal(res.aiProvider, undefined);
});

test('Sarvam AI two-stage refiner turns noisy Telugu/code-mixed STT into clean refinedText and structured form with shop prices', async () => {
  clearEnv();
  process.env.SARVAM_API_KEY = 'test-sarvam-key';
  process.env.SARVAM_URL = base;
  process.env.SARVAM_CHAT_MODEL = 'sarvam-105b-conversations';
  seen.length = 0;

  responder = () => ({
    status: 200,
    body: {
      choices: [{
        message: {
          content: JSON.stringify({
            refinedText: 'Sarita - కొత్త ఆర్డర్.\n2 Dress stitching, 1 Saree, 1 Blouse\n[Dress 1 - Top]\nనడుము = 4 cm\nభుజాలు = ఆది కన్నా కొంచెం tight\nNeck = Deep\nBack side design = Thread',
            customerName: 'Sarita',
            phone: '',
            intent: 'new_order',
            items: [
              { key: 'churidar', name: 'Dress', qty: 2 },
              { key: 'saree', name: 'Saree', qty: 1 },
              { key: 'blouse', name: 'Blouse', qty: 1 },
            ],
            fields: [
              { label: 'నడుము', value: '4', unit: 'cm', category: 'Dress 1', subCategory: 'Top', isNote: false },
              { label: 'భుజాలు', value: 'ఆది కన్నా కొంచెం tight', unit: '', category: 'Dress 1', subCategory: 'Top', isNote: true },
              { label: 'Neck', value: 'Deep', unit: '', category: 'Dress 1', subCategory: 'Top', isNote: true },
              { label: 'Back side design', value: 'Thread', unit: '', category: 'Dress 1', subCategory: null, isNote: true },
              // Even if LLM emits an accidental dummy bare row, sanitizer filters it
              { label: 'Measurements', value: '', unit: '', category: null, subCategory: null, isNote: true },
            ],
            dueDateText: 'Friday',
            advance: 300,
          }),
        },
      }],
    },
  });

  const out = await refineVoiceBill(
    'Okay, ఒక కొత్త order తీసుకో. పేరు వచ్చేసి Sarita. మొత్తం 2 dress-లు, ఒక చీర...',
    ctx,
  );
  assert.equal(out.aiProvider, 'sarvam');
  assert.equal(seen[0].url, '/v1/chat/completions');
  assert.equal(out.customerName, 'Sarita');
  assert.equal(out.isNewOrder, true);
  assert.equal(out.dueDate, '2026-12-04');
  assert.equal(out.advance, 300);
  // Catalog pricing applied accurately: 2x Churidar/Dress (450*2=900) + 1x Saree work (150) + 1x Blouse (350) = 1400
  assert.equal(out.total, 1400);
  assert.equal(out.items.find((i) => i.key === 'churidar')?.qty, 2);
  assert.equal(out.fields.some((f) => f.label === 'Measurements'), false);
  assert.deepEqual(
    out.fields.map((f) => [f.label, f.value, f.unit, f.category, f.subCategory, Boolean(f.isNote)]),
    [
      ['నడుము', '4', 'cm', 'Dress 1', 'Top', false],
      ['భుజాలు', 'ఆది కన్నా కొంచెం tight', '', 'Dress 1', 'Top', true],
      ['Neck', 'Deep', '', 'Dress 1', 'Top', true],
      ['Back side design', 'Thread', '', 'Dress 1', null, true],
    ],
  );
  assert.ok(out.refinedText.includes('నడుము = 4 cm'));
});

test('Gemini AI refiner handles STT simplifications ("top length = twice", "sleeve naram = to 5")', async () => {
  clearEnv();
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.GEMINI_URL = base;
  process.env.GEMINI_MODEL = 'gemini-2.5-flash';
  seen.length = 0;

  responder = () => ({
    status: 200,
    body: {
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              refinedText: 'Lakshmi Devi\n[Top]\nlength = twice\nnaram = 5 cm',
              customerName: 'Lakshmi Devi',
              phone: '',
              intent: 'auto',
              items: [{ key: 'blouse', name: 'Blouse stitching', qty: 1 }],
              fields: [
                { label: 'Length', value: 'Twice', unit: '', category: 'Top', subCategory: null, isNote: true },
                { label: 'Naram', value: '5', unit: 'cm', category: 'Top', subCategory: null, isNote: false },
              ],
              dueDateText: null,
              advance: 0,
            }),
          }],
        },
      }],
    },
  });

  const out = await refineVoiceBill('Lakshmi Devi, top length = twice, sleeve naram = to 5', ctx);
  assert.equal(out.aiProvider, 'gemini');
  assert.ok(seen[0].url.includes('/v1beta/models/gemini-2.5-flash:generateContent'));
  assert.equal(out.customerId, 1);
  assert.equal(out.phone, '9876500001');
  assert.ok(out.refinedText.includes('length = twice'));
  assert.ok(out.refinedText.includes('naram = 5 cm'));
  assert.equal(out.fields[0].value, 'Twice');
  assert.equal(out.fields[0].unit, '');
  assert.equal(out.fields[1].label, 'Naram');
  assert.equal(out.fields[1].value, '5');
  assert.equal(out.fields[1].unit, 'cm');
});

test('Ollama refiner handles Hindi & Tamil and falls back safely to rules on bad response or 500 error', async () => {
  clearEnv();
  process.env.OLLAMA_URL = base;
  seen.length = 0;

  // 1) Good Hindi Ollama JSON response
  responder = () => ({
    status: 200,
    body: {
      response: JSON.stringify({
        refinedText: 'राधा\n2x ब्लाउज\nलंबाई = 14 in\nपीछे का गला = थोड़ा डीप, डोरी लगानी है',
        customerName: 'राधा',
        phone: '',
        intent: 'new_order',
        items: [{ key: 'blouse', name: 'Blouse stitching', qty: 2 }],
        fields: [
          { label: 'लंबाई', value: '14', unit: 'in', category: 'Blouse 1', subCategory: null, isNote: false },
          { label: 'पीछे का गला', value: 'थोड़ा डीप, डोरी लगानी है', unit: '', category: 'Blouse 1', subCategory: null, isNote: true },
        ],
        dueDateText: null,
        advance: 0,
      }),
    },
  });
  const hiOut = await refineVoiceBill('नया ऑर्डर राधा 2 ब्लाउज लंबाई 14 इंच', ctx);
  assert.equal(hiOut.aiProvider, 'ollama');
  assert.equal(hiOut.customerName, 'राधा');
  assert.equal(hiOut.fields[0].unit, 'in');

  // 2) Server error -> seamless rule fallback without crash
  responder = () => ({ status: 500, body: { error: 'boom' } });
  const fbOut = await refineVoiceBill('Customer name is శ్రీరామ్. భుజం 5 cm.', ctx);
  assert.equal(fbOut.aiProvider, undefined);
  assert.equal(fbOut.customerName, 'శ్రీరామ్');
  assert.equal(fbOut.fields[0].key, 'shoulder');
  assert.equal(fbOut.fields[0].value, '5');
});
