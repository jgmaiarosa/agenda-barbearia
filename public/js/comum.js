// Funções usadas pelas três telas. Texto de usuário sempre entra como texto, nunca como HTML.
export function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...filhos.flat().filter((f) => f != null && f !== false));
  return el;
}

export const $ = (s) => document.querySelector(s);

export async function api(caminho, corpo, metodo) {
  const r = await fetch(caminho, {
    method: metodo ?? (corpo ? 'POST' : 'GET'),
    headers: corpo || metodo ? { 'Content-Type': 'application/json' } : {},
    body: corpo && JSON.stringify(corpo),
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(dados.erro || 'Sem resposta. Tente de novo.'), { status: r.status });
  return dados;
}

export const hora = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const minutos = (texto) => { const [a, b] = texto.split(':').map(Number); return a * 60 + b; };
export const reais = (centavos) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const duracao = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}`);
const formato = (opcoes) => (data) => new Date(`${data}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...opcoes });
export const dataLonga = formato({ weekday: 'long', day: 'numeric', month: 'long' });
export const diaCurto = formato({ weekday: 'short' });
export const mesCurto = formato({ month: 'short' });
export const somarDias = (data, n) => {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Só os códigos ficam no aparelho do cliente, para a tela "Meus horários".
export const codigos = {
  ler: () => { try { return JSON.parse(localStorage.getItem('reservas')) || []; } catch { return []; } },
  guardar(c) { this.gravar([c, ...this.ler().filter((x) => x !== c)].slice(0, 10)); },
  remover(c) { this.gravar(this.ler().filter((x) => x !== c)); },
  gravar: (lista) => { try { localStorage.setItem('reservas', JSON.stringify(lista)); } catch { /* aba anônima */ } },
};

/** O pente: cada dente é um horário livre. Os dentes cobertos pelo serviço acendem juntos. */
export function pente(horarios, duracaoMin, escolhido, aoEscolher) {
  const periodos = [['Manhã', 0, 720], ['Tarde', 720, 1080], ['Noite', 1080, 1440]];
  const intervalo = (m) => `das ${hora(m)} às ${hora(m + duracaoMin)}`;
  const legenda = h('p', { className: 'legenda' });
  const explicar = (m) => {
    legenda.textContent = m == null
      ? `Horários de hora em hora. Seu atendimento leva ${duracao(duracaoMin)}.`
      : `Seu atendimento: ${intervalo(m)}.`;
  };
  explicar(escolhido);
  const grupos = periodos.map(([nome, de, ate]) => {
    const lista = horarios.filter((m) => m >= de && m < ate);
    if (!lista.length) return null;
    const dentes = lista.map((m) => h('button', {
      type: 'button', className: 'dente', 'data-min': m, onclick: () => aoEscolher(m),
      'aria-pressed': String(m === escolhido), 'aria-label': intervalo(m),
    }, h('span', {}, hora(m))));
    const marcar = (inicio, classe) => dentes.forEach((d) => {
      const m = Number(d.dataset.min);
      d.classList.toggle(classe, inicio != null && m >= inicio && m < inicio + duracaoMin);
      d.classList.toggle(`${classe}-resto`, inicio != null && m > inicio && m < inicio + duracaoMin);
    });
    dentes.forEach((d) => {
      for (const ev of ['mouseenter', 'focus']) d.addEventListener(ev, () => { marcar(Number(d.dataset.min), 'previa'); explicar(Number(d.dataset.min)); });
      for (const ev of ['mouseleave', 'blur']) d.addEventListener(ev, () => { marcar(null, 'previa'); explicar(escolhido); });
    });
    if (lista.includes(escolhido)) marcar(escolhido, 'coberto');
    return h('div', { className: 'periodo' }, h('h3', {}, nome), h('div', { className: 'pente' }, dentes));
  }).filter(Boolean);
  return [legenda, ...grupos];
}
