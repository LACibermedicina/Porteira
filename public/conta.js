// Liga o app ao servidor próprio (contas, dados e tempo real). Dentro do Claude, window.claude já existe e nada aqui roda.
if (!window.claude) {
  const P = (window.PORTEIRA = { eu: null, ia: false });
  const $ = (s) => document.querySelector(s);
  async function api(cam, corpo, metodo = 'POST') {
    const r = await fetch('/api/' + cam, corpo === undefined ? {} : { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw { code: r.status === 429 ? 'rate_limited' : r.status === 401 ? 'session_expired' : 'upstream_error', message: d.erro || 'Sem conexão com o servidor.' };
    return d;
  }
  const inicio = api('eu').then((d) => { P.eu = d.eu; P.ia = d.ia; botao(); return true; }).catch(() => false);
  const cols = {}, ouvintes = {}, falhas = []; let peer = null, gente = [], ouveGente = null, minhaSala = null;
  const foto = (c) => ({ docs: Object.entries(cols[c]).map(([id, d]) => ({ id, exists: true, data: () => d })), metadata: { fromCache: false } });
  const mostra = (c) => ouvintes[c]?.(foto(c));
  async function baixa() { const d = await api('dados'); for (const c in d) { cols[c] = d[c]; mostra(c); } }
  function liga() {
    const s = new EventSource('/api/aovivo');
    // Após cada (re)conexão, baixa tudo de novo para não perder mudanças do intervalo.
    s.addEventListener('oi', (e) => { peer = JSON.parse(e.data).peer; baixa().catch(() => {}); if (minhaSala) api('sala', { peer, sala: minhaSala }).catch(() => {}); });
    s.addEventListener('doc', (e) => { const d = JSON.parse(e.data); if (!cols[d.colecao]) return; if (d.corpo) cols[d.colecao][d.id] = d.corpo; else delete cols[d.colecao][d.id]; mostra(d.colecao); });
    s.addEventListener('gente', (e) => { gente = JSON.parse(e.data); ouveGente?.(); });
  }
  const db = { collection: (c) => ({ limit: () => ({ onSnapshot(f, erro) { ouvintes[c] = f; falhas.push(erro); if (cols[c]) f(foto(c)); if (falhas.length === 1) liga(); } }), doc: (id) => ({ set: (d) => api(`dados/${c}/${id}`, d, 'PUT') }) }) };
  const cache = {};
  const user = {
    id: async () => P.eu?.id || 'visitante', canEdit: async () => !!P.eu?.admin,
    async profiles(ids) { const f = P.eu ? ids.filter((i) => !(i in cache)) : []; if (f.length) { const r = await api('nomes', { ids: f }).catch(() => null); if (r) for (const i of f) cache[i] = r[i] || ''; } return Object.fromEntries(ids.map((i) => [i, { name: cache[i] || '' }])); },
  };
  const room = { peers: () => gente, onPeers: (f) => { ouveGente = f; }, async presence({ sala }) { if (sala === minhaSala) return; minhaSala = sala; if (peer) await api('sala', { peer, sala }); } };
  async function sample(entrada, o = {}) {
    const r = await api('ia', { mensagens: typeof entrada === 'string' ? [{ role: 'user', content: entrada }] : entrada });
    if (o.signal?.aborted) throw { code: 'cancelled' };
    o.onText?.({ text: r.texto, delta: r.texto }); return { text: r.texto, truncated: r.cortado };
  }
  window.claude = { use: async (n) => ((await inicio) ? { db, user, room, sample: P.ia && P.eu ? sample : null }[n] || null : null) };

  // ---------- botão e janela de conta ----------
  const d = document.createElement('dialog'); d.id = 'conta'; document.body.append(d);
  const bt = document.createElement('button'); bt.className = 'hb bconta'; bt.onclick = () => P.entrar(); $('header .hb').before(bt);
  const texto = $('#v-ia .m');
  function botao() {
    bt.textContent = P.eu ? P.eu.nome.slice(0, 1).toUpperCase() : 'Entrar'; bt.setAttribute('aria-label', P.eu ? 'Minha conta' : 'Entrar ou criar conta'); bt.classList.toggle('larga', !P.eu);
    texto.textContent = !P.ia ? 'O assistente ainda não foi ligado neste site.' : P.eu ? 'Responde com base na agenda da plataforma. Confira datas na fonte.' : 'Entre na sua conta para usar o assistente.';
  }
  function campo(id, rotulo, tipo, auto, extra = '') { return `<label>${rotulo}<input id="${id}" type="${tipo}" autocomplete="${auto}" required ${extra}></label>`; }
  P.entrar = (modo = P.eu ? 'conta' : 'entrar') => {
    const T = {
      entrar: ['Entrar', campo('c-email', 'E-mail', 'email', 'username') + campo('c-senha', 'Senha', 'password', 'current-password'), 'Entrar', '<button type="button" class="b s" data-m="criar">Criar uma conta</button>'],
      criar: ['Criar conta', campo('c-nome', 'Nome que os outros verão', 'text', 'name', 'maxlength="60"') + campo('c-email', 'E-mail', 'email', 'username') + campo('c-senha', 'Senha, com 10 caracteres ou mais', 'password', 'new-password', 'minlength="10"') + '<label class="ck"><input type="checkbox" id="c-aceite" required>Concordo que meu nome, minhas inscrições e minhas mensagens sejam guardados e vistos por quem tem conta. O e-mail não aparece para ninguém.</label>', 'Criar conta', '<button type="button" class="b s" data-m="entrar">Já tenho conta</button>'],
      conta: ['Minha conta', '<p id="c-quem"></p>', 'Sair', '<button type="button" class="b s" data-m="excluir">Excluir minha conta</button>'],
      excluir: ['Excluir conta', '<p>Apaga sua conta, eventos, atrações, inscrições e mensagens. Não dá para desfazer.</p>' + campo('c-senha', 'Confirme a senha', 'password', 'current-password'), 'Excluir tudo', '<button type="button" class="b s" data-m="conta">Voltar</button>'],
    }[modo];
    d.innerHTML = `<form><h2>${T[0]}</h2>${T[1]}<p id="c-erro" role="alert"></p><div class="r pe"><button class="b p">${T[2]}</button><button type="button" class="b" data-m="">Fechar</button>${T[3]}</div></form>`;
    if (modo === 'conta') $('#c-quem').textContent = `${P.eu.nome}, ${P.eu.email}${P.eu.admin ? '. Administra a plataforma.' : ''}`;
    d.onclick = (e) => { const m = e.target.dataset?.m; if (m === '') d.close(); else if (m) P.entrar(m); };
    $('#conta form').onsubmit = async (e) => {
      e.preventDefault(); const b = $('#conta .b.p'), v = (i) => $('#c-' + i)?.value; b.disabled = true; $('#c-erro').textContent = '';
      try { await api({ entrar: 'entrar', criar: 'criar', conta: 'sair', excluir: 'excluir' }[modo], { email: v('email'), senha: v('senha'), nome: v('nome'), aceite: $('#c-aceite')?.checked }); location.reload(); }
      catch (x) { $('#c-erro').textContent = x.message || 'Não foi possível continuar.'; b.disabled = false; }
    };
    if (!d.open) d.showModal();
  };
}
