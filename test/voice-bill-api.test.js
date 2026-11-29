import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const appDir = path.join(import.meta.dirname, '..');

test('Voice bills HTTP workflow: create, update, add custom fields, manual edit, delete', async () => {
  const port = 3491;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tailorhelp-vb-'));
  const base = `http://localhost:${port}`;
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: appDir,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, TZ: 'Asia/Kolkata', WHISPER_URL: '', OLLAMA_URL: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' },
  });
  const post = async (p, body) => {
    const r = await fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };

  try {
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }

    // 1. Create a Telugu+English voice bill
    const r1 = await post('/api/voice-bills', {
      text: 'Customer name is శ్రీరామ్. నడుము 4 cm, భుజం 5 cm, sleeve ఒక 8 cm. Phone number వచ్చేసి 9000000003.',
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.action, 'created');
    assert.equal(r1.json.bill.customerName, 'శ్రీరామ్');
    assert.equal(r1.json.bill.phone, '9000000003');
    // No model is set, so the summary is the rules' own and must not be labelled as AI
    assert.ok(r1.json.bill.refinedText);
    assert.equal(r1.json.bill.refinedBy, '');
    assert.deepEqual(r1.json.bill.fields.map((f) => [f.label, f.value, f.unit]), [
      ['నడుము', '4', 'cm'],
      ['భుజం', '5', 'cm'],
      ['Sleeve', '8', 'cm'],
    ]);
    assert.ok(r1.json.customers.some((c) => c.name === 'శ్రీరామ్' && c.phone === '9000000003'));

    // 2. Update the active bill with new fields not originally present + update an existing field
    const r2 = await post('/api/voice-bills', {
      mode: 'update',
      billId: r1.json.bill.id,
      text: 'knee length 22 cm, నడుము 6 cm, collar 15 cm',
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.action, 'updated');
    assert.deepEqual(r2.json.bill.fields.map((f) => [f.key, f.value, f.unit]), [
      ['waist', '6', 'cm'],
      ['shoulder', '5', 'cm'],
      ['sleeve', '8', 'cm'],
      ['knee_length', '22', 'cm'],
      ['neck', '15', 'cm'],
    ]);

    // 3. Manual field edit / addition persists in GET /api/voice-bills
    const r3 = await post('/api/voice-bills/update', {
      id: r1.json.bill.id,
      customerName: 'Sriram Raavi',
      phone: '9000000003',
      fields: [...r2.json.bill.fields, { key: 'cuff', label: 'Cuff', value: '9.5', unit: 'cm' }],
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.bill.customerName, 'Sriram Raavi');
    assert.equal(r3.json.bill.fields.length, 6);

    // 3.5 Duplicate customer detection & interactive confirmation asks user
    const rDup = await post('/api/voice-bills', {
      text: 'Sriram Raavi knee length 24 cm',
    });
    assert.equal(rDup.status, 200);
    assert.equal(rDup.json.needsConfirmation, true);
    assert.equal(rDup.json.existingBillId, r1.json.bill.id);
    assert.ok(rDup.json.prompt.te.includes('Sriram Raavi'));

    // Confirming choice 'update' merges into existing bill without creating duplicate bill
    const rConfirm = await post('/api/voice-bills', {
      text: 'Sriram Raavi knee length 24 cm',
      confirmChoice: 'update',
      billId: r1.json.bill.id,
    });
    assert.equal(rConfirm.status, 200);
    assert.equal(rConfirm.json.action, 'updated');
    assert.equal(rConfirm.json.bills.length, 1);

    const listRes = await (await fetch(`${base}/api/voice-bills`)).json();
    assert.equal(listRes.bills.length, 1);
    assert.equal(listRes.bills[0].fields.at(-1).label, 'Cuff');

    // 4. Delete bill
    const r4 = await post('/api/voice-bills/delete', { id: r1.json.bill.id });
    assert.equal(r4.status, 200);
    assert.equal(r4.json.bills.length, 0);
  } finally {
    child.kill();
    await new Promise((r) => child.on('exit', r));
    rmSync(dataDir, { recursive: true, force: true });
  }
});
