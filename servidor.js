// Porteira Aberta: site estático, contas, dados compartilhados e avisos em tempo real.
// Sem dependências externas. Precisa de Node 22.13 ou mais novo (usa node:sqlite).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const RAIZ = path.join(import.meta.dirname, 'public');
const DADOS = process.env.DADOS || path.join(import.meta.dirname, 'dados');
const PORTA = Number(process.env.PORTA || 3000);
const ENDERECO = process.env.ENDERECO || '127.0.0.1';
const SITE = (process.env.SITE || '').replace(/\/$/, ''); // ex.: https://porteira.m3d.pro
const IA_CHAVE = process.env.ANTHROPIC_API_KEY || '';
const IA_MODELO = process.env.IA_MODELO || 'claude-haiku-5-5';
const IA_POR_DIA = Number(process.env.IA_POR_DIA || 20);

fs.mkdirSync(DADOS, { recursive: true });
const db = new DatabaseSync(path.join(DADOS, 'porteira.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS usuario(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,nome TEXT NOT NULL,senha TEXT NOT NULL,admin INTEGER NOT NULL DEFAULT 0,criado INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessao(token TEXT PRIMARY KEY,usuario TEXT NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,expira INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS doc(colecao TEXT NOT NULL,id TEXT NOT NULL,corpo TEXT NOT NULL,mudou INTEGER NOT NULL,PRIMARY KEY(colecao,id));`);
const q = (s) => db.prepare(s);

// ---------- linha de comando: node servidor.js admin email@exemplo.com ----------
if (process.argv[2] === 'admin') {
  const n = q('UPDATE usuario SET admin=1 WHERE email=?').run(String(process.argv[3] || '').trim().toLowerCase()).changes;
  console.log(n ? 'Pronto: esta conta agora administra a plataforma.' : 'Conta não encontrada. Crie a conta no site primeiro.');
  process.exit(n ? 0 : 1);
}

// ---------- contas ----------
const scrypt = promisify(crypto.scrypt);
const DIAS30 = 30 * 864e5;
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
async function cifra(senha, sal = crypto.randomBytes(16)) {
  return sal.toString('hex') + ':' + (await scrypt(senha, sal, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })).toString('hex');
}
async function confere(senha, guardada) {
  const [sal] = guardada.split(':');
  return crypto.timingSafeEqual(Buffer.from(await cifra(senha, Buffer.from(sal, 'hex'))), Buffer.from(guardada));
}
const FALSA = await cifra(crypto.randomBytes(16).toString('hex')); // iguala o tempo quando o e-mail não existe
function quem(req) {
  const t = /(?:^|;\s*)porteira=([\w-]{20,80})/.exec(req.headers.cookie || '')?.[1];
  if (!t) return null;
  return q('SELECT u.id,u.nome,u.email,u.admin FROM sessao s JOIN usuario u ON u.id=s.usuario WHERE s.token=? AND s.expira>?').get(hash(t), Date.now()) || null;
}
const seguro = SITE.startsWith('https://') ? '; Secure' : '';
function abreSessao(res, id) {
  const t = crypto.randomBytes(32).toString('base64url');
  q('DELETE FROM sessao WHERE expira<?').run(Date.now());
  q('INSERT INTO sessao VALUES(?,?,?)').run(hash(t), id, Date.now() + DIAS30);
  res.setHeader('Set-Cookie', `porteira=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DIAS30 / 1000}${seguro}`);
}

// ---------- limites ----------
const usos = new Map();
setInterval(() => { const a = Date.now(); for (const [k, v] of usos) if (v.ate < a) usos.delete(k); }, 6e4).unref();
function limite(chave, max, ms) {
  const a = Date.now(); let v = usos.get(chave);
  if (!v || v.ate < a) usos.set(chave, (v = { n: 0, ate: a + ms }));
  if (++v.n > max) throw erro(429, 'Muitas tentativas. Espere um pouco e tente de novo.');
}
// O processo só escuta em endereço local; quem informa o IP real é o proxy reverso.
const ip = (req) => String(req.headers['x-real-ip'] || req.socket.remoteAddress);

// ---------- dados ----------
const COLECOES = ['gestao', 'pessoas', 'chat', 'catalogo'];
const SAL = crypto.randomBytes(16);
const oculto = (id) => 'p-' + crypto.createHmac('sha256', SAL).update(id).digest('hex').slice(0, 20);
// Visitante sem conta vê eventos e totais; nomes, ids de participantes e conversas só com login.
function visao(colecao, id, corpo, u) {
  if (u || colecao === 'gestao' || colecao === 'catalogo') return { id, corpo };
  if (colecao === 'pessoas') return { id: oculto(id), corpo };
  return null;
}
const clientes = new Map();
const manda = (c, tipo, d) => c.res.write(`event: ${tipo}\ndata: ${JSON.stringify(d)}\n\n`);
function avisa(colecao, id, corpo) {
  for (const c of clientes.values()) { const v = visao(colecao, id, corpo, c.u); if (v) manda(c, 'doc', { colecao, ...v }); }
}
const presentes = () => [...clientes].map(([peer, c]) => ({ peer, by: c.u?.id || null, presence: { sala: c.sala } }));
let pendente = null;
function avisaPresenca() {
  pendente ??= setTimeout(() => { pendente = null; const p = presentes(); for (const c of clientes.values()) manda(c, 'gente', p); }, 300);
}
setInterval(() => { for (const c of clientes.values()) c.res.write(': vivo\n\n'); }, 25000).unref();

// ---------- http ----------
const erro = (status, texto) => Object.assign(new Error(texto), { status });
async function corpo(req, max) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw erro(415, 'Formato inválido.');
  const p = []; let n = 0;
  for await (const b of req) { if ((n += b.length) > max) throw erro(413, 'Conteúdo grande demais.'); p.push(b); }
  let d; try { d = JSON.parse(Buffer.concat(p)); } catch { throw erro(400, 'Formato inválido.'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw erro(400, 'Formato inválido.');
  return d;
}
const json = (res, d, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(d)); };
const publico = (u) => (u ? { id: u.id, nome: u.nome, email: u.email, admin: !!u.admin } : null);
const exige = (u) => { if (!u) throw erro(401, 'Entre na sua conta para continuar.'); return u; };

const API = {
  'GET /api/eu': (req, res, u) => json(res, { eu: publico(u), ia: !!IA_CHAVE }),
  'POST /api/criar': async (req, res) => {
    limite('criar' + ip(req), 10, 36e5);
    const d = await corpo(req, 4096), email = String(d.email || '').trim().toLowerCase(), nome = String(d.nome || '').replace(/\s+/g, ' ').trim(), senha = String(d.senha || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw erro(400, 'Confira o e-mail.');
    if (nome.length < 2 || nome.length > 60) throw erro(400, 'O nome precisa ter de 2 a 60 letras.');
    if (senha.length < 10 || senha.length > 200) throw erro(400, 'A senha precisa ter pelo menos 10 caracteres.');
    if (d.aceite !== true) throw erro(400, 'Aceite o uso dos dados para criar a conta.');
    if (q('SELECT 1 FROM usuario WHERE email=?').get(email)) throw erro(409, 'Já existe uma conta com este e-mail.');
    const id = 'u_' + crypto.randomBytes(12).toString('hex'), cifrada = await cifra(senha);
    try { q('INSERT INTO usuario VALUES(?,?,?,?,0,?)').run(id, email, nome, cifrada, Date.now()); } catch { throw erro(409, 'Já existe uma conta com este e-mail.'); }
    abreSessao(res, id); json(res, { ok: true }, 201);
  },
  'POST /api/entrar': async (req, res) => {
    const d = await corpo(req, 4096), email = String(d.email || '').trim().toLowerCase();
    limite('entrar' + ip(req), 30, 9e5); limite('conta' + email, 10, 9e5);
    const u = q('SELECT id,senha FROM usuario WHERE email=?').get(email), ok = await confere(String(d.senha || '').slice(0, 200), u?.senha || FALSA);
    if (!u || !ok) throw erro(401, 'E-mail ou senha incorretos.');
    abreSessao(res, u.id); json(res, { ok: true });
  },
  'POST /api/sair': (req, res) => {
    const t = /(?:^|;\s*)porteira=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    if (t) q('DELETE FROM sessao WHERE token=?').run(hash(t));
    res.setHeader('Set-Cookie', `porteira=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro}`); json(res, { ok: true });
  },
  'POST /api/excluir': async (req, res, u) => {
    exige(u); limite('excluir' + u.id, 5, 9e5);
    const d = await corpo(req, 4096);
    if (!(await confere(String(d.senha || '').slice(0, 200), q('SELECT senha FROM usuario WHERE id=?').get(u.id).senha))) throw erro(401, 'Senha incorreta.');
    for (const c of ['gestao', 'pessoas', 'chat']) { q('DELETE FROM doc WHERE colecao=? AND id=?').run(c, u.id); avisa(c, u.id, null); }
    q('DELETE FROM usuario WHERE id=?').run(u.id);
    for (const c of clientes.values()) if (c.u?.id === u.id) c.res.end();
    res.setHeader('Set-Cookie', `porteira=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro}`); json(res, { ok: true });
  },
  'POST /api/nomes': async (req, res, u) => {
    exige(u); const d = await corpo(req, 65536), r = {};
    for (const id of (Array.isArray(d.ids) ? d.ids : []).slice(0, 500)) { const n = q('SELECT nome FROM usuario WHERE id=?').get(String(id)); if (n) r[id] = n.nome; }
    json(res, r);
  },
  'GET /api/dados': (req, res, u) => {
    const r = Object.fromEntries(COLECOES.map((c) => [c, {}]));
    for (const l of q('SELECT colecao,id,corpo FROM doc').iterate()) { const v = visao(l.colecao, l.id, JSON.parse(l.corpo), u); if (v) r[l.colecao][v.id] = v.corpo; }
    json(res, r);
  },
  'GET /api/aovivo': (req, res, u) => {
    if (clientes.size > 5000 || [...clientes.values()].filter((c) => c.ip === ip(req)).length >= 40) throw erro(429, 'Muitas conexões abertas.');
    const peer = crypto.randomBytes(9).toString('base64url');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    clientes.set(peer, { res, u, ip: ip(req), sala: null }); manda(clientes.get(peer), 'oi', { peer }); avisaPresenca();
    req.on('close', () => { clientes.delete(peer); avisaPresenca(); });
  },
  'POST /api/sala': async (req, res) => {
    limite('sala' + ip(req), 120, 6e4);
    const d = await corpo(req, 1024), c = clientes.get(String(d.peer));
    if (c) { c.sala = typeof d.sala === 'string' && /^[a-z0-9-]{3,60}$/.test(d.sala) ? d.sala : null; avisaPresenca(); }
    json(res, { ok: true });
  },
  'POST /api/ia': async (req, res, u) => {
    if (!IA_CHAVE) throw erro(404, 'O assistente não está ligado neste site.');
    exige(u); limite('ia' + u.id, IA_POR_DIA, 864e5);
    const d = await corpo(req, 120000), m = Array.isArray(d.mensagens) ? d.mensagens.slice(-12) : [];
    if (!m.length || m.some((x) => !['user', 'assistant'].includes(x?.role) || typeof x.content !== 'string' || !x.content)) throw erro(400, 'Pergunta inválida.');
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'content-type': 'application/json', 'x-api-key': IA_CHAVE, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: IA_MODELO, max_tokens: 900, messages: m.map(({ role, content }) => ({ role, content })) }) });
    if (!r.ok) { console.error('IA', r.status, (await r.text()).slice(0, 300)); throw erro(502, 'O assistente não respondeu agora.'); }
    const x = await r.json(); json(res, { texto: (x.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''), cortado: x.stop_reason === 'max_tokens' });
  },
};
async function gravaDoc(req, res, u, colecao, id) {
  exige(u); limite('grava' + u.id, 240, 6e4);
  if (!COLECOES.includes(colecao) || !/^[a-zA-Z0-9_-]{3,60}$/.test(id)) throw erro(404, 'Não encontrado.');
  // Cada pessoa altera só o próprio documento; a administração modera os demais e edita a agenda.
  if (!u.admin && (colecao === 'catalogo' || id !== u.id)) throw erro(403, 'Você não pode alterar este cadastro.');
  const d = await corpo(req, 256 * 1024);
  q('INSERT INTO doc VALUES(?,?,?,?) ON CONFLICT(colecao,id) DO UPDATE SET corpo=excluded.corpo,mudou=excluded.mudou').run(colecao, id, JSON.stringify(d), Date.now());
  avisa(colecao, id, d); json(res, { ok: true });
}

const TIPO = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const ARQ = new Map();
for (const f of fs.readdirSync(RAIZ, { recursive: true })) {
  const p = path.join(RAIZ, f);
  if (fs.statSync(p).isFile()) { const b = fs.readFileSync(p); ARQ.set('/' + f.split(path.sep).join('/'), { b, tipo: TIPO[path.extname(f)] || 'application/octet-stream', tag: '"' + hash(b).slice(0, 20) + '"' }); }
}
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const servidor = http.createServer(async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); res.setHeader('Content-Security-Policy', CSP);
    const cam = req.url.split('?')[0];
    if (cam === '/saude') return json(res, { ok: true });
    if (cam.startsWith('/api/')) {
      if (req.method !== 'GET') { const o = req.headers.origin; if (!o || (SITE ? o !== SITE : new URL(o).host !== req.headers.host)) throw erro(403, 'Origem não permitida.'); }
      const u = quem(req), m = /^\/api\/dados\/(\w+)\/([\w-]+)$/.exec(cam);
      if (m && req.method === 'PUT') return await gravaDoc(req, res, u, m[1], m[2]);
      const f = API[req.method + ' ' + cam]; if (!f) throw erro(404, 'Não encontrado.');
      return await f(req, res, u);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw erro(405, 'Método não permitido.');
    const a = ARQ.get(cam === '/' ? '/index.html' : cam);
    if (!a) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Página não encontrada.'); }
    res.setHeader('ETag', a.tag); res.setHeader('Cache-Control', /\.(webp|png)$/.test(cam) ? 'public, max-age=86400' : 'no-cache');
    if (req.headers['if-none-match'] === a.tag) { res.writeHead(304); return res.end(); }
    res.writeHead(200, { 'Content-Type': a.tipo, 'Content-Length': a.b.length }); res.end(req.method === 'HEAD' ? undefined : a.b);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(res, { erro: e.status ? e.message : 'Algo deu errado. Tente de novo.' }, e.status || 500); else res.end();
  }
});
servidor.listen(PORTA, ENDERECO, () => console.log(`Porteira Aberta em http://${ENDERECO}:${servidor.address().port}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const c of clientes.values()) c.res.end(); servidor.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 4000).unref(); });
