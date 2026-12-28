import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'porteira-')), S = path.join(import.meta.dirname, '..', 'servidor.js'), env = { ...process.env, DADOS, PORTA: '0', SITE: '' };
let p, U; const A = {}, B = {}, V = {};
before(async () => { p = spawn(process.execPath, [S], { env }); U = await new Promise((ok) => p.stdout.on('data', (d) => { const m = /http:\S+/.exec(d); if (m) ok(m[0]); })); });
after(() => { p.kill(); fs.rmSync(DADOS, { recursive: true, force: true }); });
async function vai(x, cam, corpo, metodo, origem = U) {
  const r = await fetch(U + cam, { method: metodo || (corpo ? 'POST' : 'GET'), headers: { ...(corpo && { 'Content-Type': 'application/json', Origin: origem }), Cookie: x.c || '' }, body: corpo && JSON.stringify(corpo) });
  const k = r.headers.get('set-cookie'); if (k) x.c = k.split(';')[0];
  return { s: r.status, d: await r.json().catch(() => null) };
}
const conta = (n) => ({ nome: n, email: n + '@exemplo.com', senha: 'senha-bem-longa', aceite: true });
test('cria contas e recusa dados ruins', async () => {
  assert.equal((await vai(V, '/api/criar', { ...conta('x'), senha: 'curta' })).s, 400);
  assert.equal((await vai(V, '/api/criar', { ...conta('xis'), aceite: false })).s, 400);
  assert.equal((await vai(A, '/api/criar', conta('Ana'))).s, 201); assert.equal((await vai(B, '/api/criar', conta('Bia'))).s, 201);
  assert.equal((await vai(V, '/api/criar', conta('Ana'))).s, 409);
  A.id = (await vai(A, '/api/eu')).d.eu.id; B.id = (await vai(B, '/api/eu')).d.eu.id;
});
test('senha errada não entra e outra origem é barrada', async () => {
  assert.equal((await vai({}, '/api/entrar', { email: 'ana@exemplo.com', senha: 'errada' })).s, 401);
  assert.equal((await vai({}, '/api/entrar', { email: 'ana@exemplo.com', senha: 'senha-bem-longa' })).s, 200);
  assert.equal((await vai(A, '/api/dados/pessoas/' + A.id, { ev: {} }, 'PUT', 'https://outro.site')).s, 403);
});
test('cada pessoa altera só o que é seu', async () => {
  assert.equal((await vai(A, '/api/dados/pessoas/' + A.id, { ev: { agrishow: { tipo: 'visitante', qtd: 1 } } }, 'PUT')).s, 200);
  assert.equal((await vai(B, '/api/dados/pessoas/' + A.id, {}, 'PUT')).s, 403);
  assert.equal((await vai(B, '/api/dados/catalogo/agrishow', {}, 'PUT')).s, 403);
  assert.equal((await vai({}, '/api/dados/pessoas/' + A.id, {}, 'PUT')).s, 401);
  await vai(A, '/api/dados/chat/' + A.id, { m: [{ id: 'm1', t: 'Oi' }] }, 'PUT');
});
test('visitante não vê quem se inscreveu nem as conversas', async () => {
  const v = (await vai({}, '/api/dados')).d, b = (await vai(B, '/api/dados')).d;
  assert.equal(Object.keys(v.pessoas).length, 1); assert.ok(!JSON.stringify(v).includes(A.id)); assert.deepEqual(v.chat, {});
  assert.ok(b.pessoas[A.id]); assert.ok(b.chat[A.id]);
  assert.equal((await vai({}, '/api/nomes', { ids: [A.id] })).s, 401); assert.equal((await vai(B, '/api/nomes', { ids: [A.id] })).d[A.id], 'Ana');
});
test('administração é dada pela linha de comando', async () => {
  execFileSync(process.execPath, [S, 'admin', 'bia@exemplo.com'], { env });
  assert.equal((await vai(B, '/api/dados/catalogo/agrishow', { desc: 'x' }, 'PUT')).s, 200);
});
test('avisa mudanças em tempo real', async () => {
  const r = await fetch(U + '/api/aovivo', { headers: { Cookie: B.c } }), l = r.body.getReader(); let t = '';
  await vai(A, '/api/dados/gestao/' + A.id, { ev: { e1: { nome: 'Festa' } } }, 'PUT');
  while (!t.includes('"gestao"')) t += new TextDecoder().decode((await l.read()).value);
  await l.cancel(); assert.ok(t.includes('Festa'));
});
test('arquivos fora da pasta pública não saem', async () => {
  for (const c of ['/servidor.js', '/..%2fservidor.js', '/.env']) assert.equal((await fetch(U + c)).status, 404);
  assert.equal((await fetch(U + '/')).status, 200);
});
test('excluir a conta apaga os dados', async () => {
  assert.equal((await vai(A, '/api/excluir', { senha: 'errada' })).s, 401); assert.equal((await vai(A, '/api/excluir', { senha: 'senha-bem-longa' })).s, 200);
  assert.ok(!JSON.stringify((await vai(B, '/api/dados')).d).includes(A.id));
});
test('/plan só abre para a administração', async () => {
  const C = {}; await vai(C, '/api/criar', conta('Caio'));
  assert.equal((await fetch(U + '/plan')).status, 401); assert.equal((await fetch(U + '/plan', { headers: { Cookie: C.c } })).status, 403); assert.equal((await vai(C, '/api/plan')).s, 403); assert.equal((await vai({}, '/api/plan')).s, 401);
  const envia = (x, nome, b) => fetch(U + '/api/plan/' + nome, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', Origin: U, Cookie: x.c }, body: b }).then((r) => r.status);
  assert.equal(await envia(C, 'a.pdf', '%PDF-1'), 403); assert.equal(await envia(B, 'a.pdf', 'texto'), 400); assert.equal(await envia(B, 'a.html', '<b>'), 400); assert.equal(await envia(B, 'a.pdf', '%PDF-1'), 200); assert.equal(await envia(B, 'plano.json', '{"metas":[]}'), 200);
  assert.equal((await fetch(U + '/plan/a.pdf')).status, 401); assert.equal((await fetch(U + '/plan/a.pdf', { headers: { Cookie: B.c } })).status, 200); assert.equal((await fetch(U + '/plan/plano.json', { headers: { Cookie: B.c } })).status, 404);
  const d = (await vai(B, '/api/plan')).d; assert.equal(d.atual.contas, 2); assert.equal(d.documentos[0].nome, 'a.pdf'); assert.ok(d.serie.length); assert.deepEqual(d.plano.metas, []);
});
