// Entrada animada: apresenta a plataforma em cinco cenas interativas. Usa as funções e os dados de app.js.
const Entrada = (() => {
  const Q = 16; // quadros da porteira em v/porteira-abre.webp (grade 4 x 4)
  let d, n = 0, abertura = 0, alvo = 0, anda = 0, dados, estado;
  const calmo = () => document.documentElement.hasAttribute('data-calmo') || matchMedia('(prefers-reduced-motion:reduce)').matches;
  const vx = (i, t) => `<img class="vx" src="v/${i}.webp" width="${t}" height="${t}" alt="">`;
  const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  const DEMO = [['restaurante', 'Prato do dia', 32], ['bebidas', 'Suco', 9], ['jogos', 'Pescaria', 5], ['espetaculo', 'Show', 40]];
  const PAPEIS = [['visitar', 'ela', 'Quero visitar', 'Achar eventos, me inscrever e combinar a viagem'], ['organizar', 'gestao', 'Organizo eventos', 'Divulgar, receber inscrições e transmitir'], ['vender', 'loja', 'Tenho uma atração', 'Mostrar cardápio, jogos ou shows com preço'], ['', 'mais', 'Só quero olhar', 'Ver o painel completo']];

  const cenas = [
    { t: 'Abra a porteira', p: 'Aqui você encontra os eventos rurais do Brasil inteiro em um só lugar.',
      h: () => `<div class="en-ceu"><i class="en-sol"></i><img class="en-dupla" src="v/dupla.webp" alt=""><button class="en-porta" id="en-porta" aria-label="Abrir a porteira"></button></div><label class="en-puxa"><span id="en-dica">Toque na porteira ou arraste a barra</span><input type="range" id="en-abre" min="0" max="100" value="0" aria-label="Abertura da porteira"></label>`,
      liga() { quadro(abertura); $('#en-porta').onclick = () => abre(100); $('#en-abre').oninput = (e) => { alvo = abertura = +e.target.value / 100; quadro(abertura); }; } },
    { t: 'Escolha o que você gosta', p: 'Cada figura é um tipo de evento. Toque para ver quantos vêm por aí e qual é o próximo.',
      h: () => `<div class="en-tipos">${dados.tipos.map((x, i) => `<button data-i="${i}" aria-pressed="false" style="--k:${i}">${vx(x.id, 72)}<span>${x.curto}</span></button>`).join('')}</div><div class="en-caixa" id="en-res" aria-live="polite">Toque em uma figura.</div>`,
      liga() { $$$('.en-tipos button').forEach((b) => (b.onclick = () => tipo(+b.dataset.i))); if (estado.tipo != null) tipo(estado.tipo); } },
    { t: 'Garanta seu lugar', p: 'Você se inscreve com um toque, marca o que quer consumir e já sabe quanto vai gastar.',
      h: () => `<div class="en-dois"><button class="en-ingresso" id="en-ing" aria-pressed="${estado.ing}">${vx('agenda', 150)}<b>${estado.ing ? 'Inscrito!' : 'Toque para se inscrever'}</b></button><div class="en-itens">${DEMO.map((x, i) => `<button data-i="${i}" aria-pressed="${estado.itens.has(i)}">${vx(x[0], 46)}<span>${x[1]}<b>${reais(x[2])}</b></span></button>`).join('')}<p id="en-total" aria-live="polite"></p></div></div><p class="en-nota">Demonstração: nada é gravado e não há cobrança.</p>`,
      liga() { $('#en-ing').onclick = (e) => { estado.ing = !estado.ing; const b = e.currentTarget; b.setAttribute('aria-pressed', estado.ing); b.querySelector('b').textContent = estado.ing ? 'Inscrito!' : 'Toque para se inscrever'; }; $$$('.en-itens button').forEach((b) => (b.onclick = () => { const i = +b.dataset.i; estado.itens.has(i) ? estado.itens.delete(i) : estado.itens.add(i); b.setAttribute('aria-pressed', estado.itens.has(i)); total(); })); total(); } },
    { t: 'Participe de onde estiver', p: 'Converse com quem vai, chame para um vídeo e acompanhe a transmissão quando o gestor estiver ao vivo.',
      h: () => `<div class="en-papo ${estado.papo ? 'ja' : ''}"><p class="a" style="--k:0">${vx('ela', 44)}<span>Alguém vai de Ribeirão e tem carona?</span></p><p class="c" style="--k:1"><span>Tenho duas vagas! Saio às 7h.</span>${vx('ele', 44)}</p>${estado.papo ? `<p class="a" style="--k:0">${vx('ela', 44)}<span>${estado.papo}</span></p>` : ''}</div><div class="en-resp">${estado.papo ? '' : ['Fechado, uma é minha!', 'Bora de vídeo combinar?'].map((t) => `<button class="b">${t}</button>`).join('')}</div><p class="en-nota">Conversa de exemplo.</p>`,
      liga() { $$$('.en-resp button').forEach((b) => (b.onclick = () => { estado.papo = b.textContent; mostra(); $('.en-papo').lastElementChild.scrollIntoView({ block: 'nearest' }); })); } },
    { t: 'Como você quer começar?', p: 'O painel mostra primeiro o que serve para você. Dá para trocar quando quiser.',
      h: () => `<div class="en-papeis">${PAPEIS.map((x, i) => `<button data-p="${x[0]}" style="--k:${i}">${vx(x[1], 66)}<span><b>${x[2]}</b>${x[3]}</span></button>`).join('')}</div>`,
      liga() { $$$('.en-papeis button').forEach((b) => (b.onclick = () => fecha(b.dataset.p))); } },
  ];
  const $ = (s) => d.querySelector(s), $$$ = (s) => [...d.querySelectorAll(s)];
  function quadro(v) {
    const i = Math.round(v * (Q - 1)), p = $('#en-porta'); if (!p) return;
    p.style.backgroundPosition = `${(i % 4) / 3 * 100}% ${Math.floor(i / 4) / 3 * 100}%`; $('.en-ceu').style.setProperty('--v', v); $('#en-abre').value = v * 100;
    $('#en-dica').textContent = v > .95 ? 'Seja bem-vindo!' : 'Toque na porteira ou arraste a barra';
  }
  function abre(p) {
    alvo = p / 100; if (calmo()) { abertura = alvo; quadro(abertura); return; } cancelAnimationFrame(anda); let t0;
    const de = abertura, passo = (t) => { t0 ??= t; const k = Math.min(1, (t - t0) / 1300); abertura = de + (alvo - de) * (1 - (1 - k) ** 3); quadro(abertura); if (k < 1 && n === 0 && d.open) anda = requestAnimationFrame(passo); }; anda = requestAnimationFrame(passo);
  }
  function tipo(i) {
    estado.tipo = i; const x = dados.tipos[i]; $$$('.en-tipos button').forEach((b, j) => b.setAttribute('aria-pressed', i === j)); const r = $('#en-res'); r.textContent = '';
    const b = document.createElement('b'); b.textContent = x.n ? `${x.n} ${x.n === 1 ? 'evento' : 'eventos'} de ${x.nome.toLowerCase()}` : `Ainda não há ${x.nome.toLowerCase()} com data divulgada`;
    const s = document.createElement('span'); s.textContent = x.prox ? `Próximo: ${x.prox}` : 'Se você organiza um, pode ser o primeiro a cadastrar.'; r.append(b, s);
  }
  function total() { const t = [...estado.itens].reduce((s, i) => s + DEMO[i][2], 0); $('#en-total').textContent = t ? `Gasto previsto: ${reais(t)}` : 'Toque nos itens para somar.'; }
  function mostra(foco) {
    cancelAnimationFrame(anda); const c = cenas[n], ult = n === cenas.length - 1;
    d.innerHTML = `<div class="en"><div class="en-topo"><span class="en-pts" role="img" aria-label="Parte ${n + 1} de ${cenas.length}">${cenas.map((_, i) => `<i class="${i <= n ? 'ok' : ''}"></i>`).join('')}</span><button class="en-pula" id="en-pula">${ult ? 'Fechar' : 'Pular'}</button></div><div class="en-cena"><h2 tabindex="-1">${c.t}</h2><p>${c.p}</p>${c.h()}</div><div class="en-pe">${n ? '<button class="b" id="en-volta">Voltar</button>' : '<span></span>'}${ult ? '' : '<button class="b p" id="en-vai">Continuar</button>'}</div></div>`;
    c.liga?.(); $('#en-pula').onclick = () => fecha(); if (n) $('#en-volta').onclick = () => { n--; mostra(1); }; if (!ult) $('#en-vai').onclick = () => { if (n === 0 && abertura < .5 && !calmo()) { abre(100); setTimeout(() => { if (d.open && n === 0) { n = 1; mostra(1); } }, 1500); return; } n++; mostra(1); };
    if (foco) $('h2').focus();
  }
  let aoFechar;
  function fecha(papel) { cancelAnimationFrame(anda); d.close(); aoFechar(papel); }
  return {
    abre(x, f) {
      dados = x; aoFechar = f; n = 0; abertura = alvo = 0; estado = { tipo: null, ing: false, itens: new Set(), papo: '' };
      if (!d) { d = document.createElement('dialog'); d.id = 'entrada'; d.setAttribute('aria-label', 'Apresentação da Porteira Aberta'); document.body.append(d); d.addEventListener('cancel', (e) => { e.preventDefault(); fecha(); });
        d.addEventListener('keydown', (e) => { if (e.target.matches('input')) return; if (e.key === 'ArrowRight' && n < cenas.length - 1) { n++; mostra(1); } if (e.key === 'ArrowLeft' && n) { n--; mostra(1); } }); }
      mostra(); if (!d.open) d.showModal(); $('h2').focus();
    },
  };
})();
