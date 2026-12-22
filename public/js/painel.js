import { $, api, dataLonga, diaCurto, duracao, h, hora, minutos, reais, somarDias } from './comum.js';

const tela = $('#tela');
const janela = $('#janela');
const SITUACAO = { agendado: 'Marcado', atendido: 'Atendido', faltou: 'Faltou', cancelado: 'Cancelado' };
let eu;
let data;
let barbeiro;
let aba = 'agenda';

const campo = (rotulo, atributos) => h('label', {}, rotulo, h('input', atributos));
const botao = (texto, onclick, classe = '') => h('button', { type: 'button', className: `botao ${classe}`, onclick }, texto);

/** Janela com formulário. Se o servidor recusar, a mensagem aparece nela mesma. */
function formulario(titulo, campos, textoBotao, enviar) {
  const erro = h('p', { className: 'erro', role: 'alert' });
  janela.replaceChildren(h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      try { await enviar(e.target.elements); janela.close(); await desenhar(); } catch (x) { erro.textContent = x.message; }
    },
  }, h('h2', {}, titulo), campos, erro,
  h('div', { className: 'acoes' }, h('button', { className: 'botao' }, textoBotao), botao('Fechar', () => janela.close(), 'secundario'))));
  janela.showModal();
}

function entrar() {
  $('#abas').replaceChildren();
  const erro = h('p', { className: 'erro', role: 'alert' });
  tela.replaceChildren(h('form', {
    className: 'entrada',
    onsubmit: async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      try { await api('/api/equipe/entrar', { login: f.login.value, senha: f.senha.value }); await iniciar(); } catch (x) { erro.textContent = x.message; }
    },
  }, h('h1', {}, 'Entrar no painel'),
  campo('Usuário', { name: 'login', autocomplete: 'username', required: true }),
  campo('Senha', { name: 'senha', type: 'password', autocomplete: 'current-password', required: true }),
  erro, h('button', { className: 'botao' }, 'Entrar')));
}

// ---------- Agenda do dia ----------
const linkWhatsApp = (a) => {
  const texto = `Olá, ${a.cliente.split(' ')[0]}! Lembrete da ${eu.loja}: ${a.servicos}, ${dataLonga(data)} às ${hora(a.inicio)}. Se não puder vir, avise por aqui.`;
  return `https://wa.me/55${a.telefone}?text=${encodeURIComponent(texto)}`;
};

function detalhes(a) {
  const mudar = async (status) => {
    if (status === 'cancelado' && !confirm('Cancelar este horário?')) return;
    try { await api('/api/equipe/status', { id: a.id, status }); janela.close(); desenhar(); } catch (e) { alert(e.message); }
  };
  janela.replaceChildren(
    h('h2', {}, a.cliente),
    h('p', {}, `${hora(a.inicio)} a ${hora(a.inicio + a.duracao)}. ${a.servicos}, ${reais(a.preco)}.`),
    h('p', { className: 'nota' }, SITUACAO[a.status], a.telefone && `. Celular ${a.telefone}`),
    h('div', { className: 'acoes' },
      data <= eu.hoje && a.status !== 'atendido' && botao('Marcar atendido', () => mudar('atendido')),
      data <= eu.hoje && a.status !== 'faltou' && botao('Marcar falta', () => mudar('faltou'), 'secundario'),
      a.status !== 'agendado' && botao('Voltar para marcado', () => mudar('agendado'), 'secundario'),
      a.telefone && a.status === 'agendado' && h('a', { className: 'botao secundario', href: linkWhatsApp(a), target: '_blank', rel: 'noopener' }, 'Lembrar no WhatsApp'),
      botao('Cancelar horário', () => mudar('cancelado'), 'perigo'),
      botao('Fechar', () => janela.close(), 'secundario'),
    ),
  );
  janela.showModal();
}

function encaixar(inicio) {
  formulario('Encaixar cliente', [
    campo('Nome', { name: 'nome', required: true, maxLength: 60 }),
    campo('Celular (opcional)', { name: 'telefone', type: 'tel' }),
    campo('Horário', { name: 'inicio', type: 'time', step: 900, required: true, value: inicio == null ? '' : hora(inicio) }),
    h('fieldset', {}, h('legend', {}, 'Serviços'),
      eu.servicos.map((s) => h('label', { className: 'marcavel' }, h('input', { type: 'checkbox', name: 'servico', value: s.id }), `${s.nome} (${duracao(s.duracao)})`))),
  ], 'Encaixar', (f) => api('/api/equipe/encaixe', {
    barbeiro, data, nome: f.nome.value, telefone: f.telefone.value, inicio: minutos(f.inicio.value),
    servicos: [...janela.querySelectorAll('[name=servico]:checked')].map((x) => Number(x.value)),
  }));
}

function bloquear() {
  formulario('Bloquear horário', [
    campo('Das', { name: 'inicio', type: 'time', step: 900, required: true }),
    campo('Até', { name: 'fim', type: 'time', step: 900, required: true }),
    campo('Motivo (opcional)', { name: 'motivo', maxLength: 60 }),
  ], 'Bloquear', (f) => api('/api/equipe/bloqueios', {
    barbeiro, data, inicio: minutos(f.inicio.value), fim: minutos(f.fim.value), motivo: f.motivo.value,
  }));
}

/** O pente em pé: um dente a cada 15 minutos; cada cliente ocupa os dentes do seu tempo. */
function regua({ expediente, agendamentos, bloqueios }) {
  const ativos = agendamentos.filter((a) => a.status !== 'cancelado');
  const tudo = [...ativos.map((a) => [a.inicio, a.inicio + a.duracao]), ...bloqueios.map((b) => [b.inicio, b.fim])];
  if (expediente.abre != null) tudo.push([expediente.abre, expediente.fecha]);
  if (!tudo.length) return h('p', { className: 'vazio' }, 'Barbearia fechada nesse dia.');
  const de = Math.floor(Math.min(...tudo.map((x) => x[0])) / 60) * 60;
  const ate = Math.ceil(Math.max(...tudo.map((x) => x[1])) / 60) * 60;
  const ALTURA = 26; // pixels por 15 minutos
  const y = (m) => `${((m - de) / 15) * ALTURA}px`;
  const posicionar = (el, inicio, fim) => { el.style.top = y(inicio); el.style.height = `${((fim - inicio) / 15) * ALTURA - 2}px`; return el; };

  const quadro = h('div', { className: 'regua' });
  quadro.style.height = y(ate);
  for (let m = de; m < ate; m += 15) {
    const dente = h('button', {
      type: 'button', className: `marca-tempo${m % 60 === 0 ? ' cheia' : ''}`, onclick: () => encaixar(m),
      'aria-label': `Encaixar cliente às ${hora(m)}`,
    }, m % 60 === 0 ? hora(m) : '');
    dente.style.top = y(m);
    quadro.append(dente);
  }
  if (expediente.almoco_inicio != null) quadro.append(posicionar(h('div', { className: 'bloco pausa' }, 'Almoço'), expediente.almoco_inicio, expediente.almoco_fim));
  for (const b of bloqueios) {
    quadro.append(posicionar(h('button', {
      type: 'button', className: 'bloco pausa',
      onclick: async () => { if (confirm('Liberar este horário?')) { await api(`/api/equipe/bloqueios/${b.id}`, null, 'DELETE'); desenhar(); } },
    }, b.motivo || 'Bloqueado'), b.inicio, b.fim));
  }
  for (const a of ativos) {
    quadro.append(posicionar(h('button', { type: 'button', className: `bloco cliente ${a.status}${a.duracao <= 15 ? ' curto' : ''}`, onclick: () => detalhes(a) },
      h('strong', {}, `${hora(a.inicio)} ${a.cliente}`), h('span', {}, a.status === 'agendado' ? a.servicos : `${SITUACAO[a.status]}: ${a.servicos}`)), a.inicio, a.inicio + a.duracao));
  }
  return quadro;
}

async function agenda() {
  const dia = await api(`/api/equipe/agenda?data=${data}&barbeiro=${barbeiro}`);
  const ativos = dia.agendamentos.filter((a) => ['agendado', 'atendido'].includes(a.status));
  const cancelados = dia.agendamentos.filter((a) => a.status === 'cancelado').length;
  const ir = (d) => { data = d; desenhar(); };
  return [
    h('h1', {}, dataLonga(data)),
    h('p', { className: 'resumo' }, `${ativos.length} ${ativos.length === 1 ? 'cliente' : 'clientes'}, ${reais(ativos.reduce((t, a) => t + a.preco, 0))} previstos${cancelados ? `, ${cancelados} cancelado(s)` : ''}.`),
    h('div', { className: 'barra' },
      botao('Dia anterior', () => ir(somarDias(data, -1)), 'secundario'),
      botao('Hoje', () => ir(eu.hoje), 'secundario'),
      botao('Próximo dia', () => ir(somarDias(data, 1)), 'secundario'),
      h('input', { type: 'date', value: data, 'aria-label': 'Escolher dia', onchange: (e) => e.target.value && ir(e.target.value) }),
      eu.barbeiros.length > 1 && h('select', { 'aria-label': 'Barbeiro', onchange: (e) => { barbeiro = Number(e.target.value); desenhar(); } },
        eu.barbeiros.map((b) => h('option', { value: b.id, selected: b.id === barbeiro }, b.nome))),
    ),
    h('div', { className: 'acoes' }, botao('Encaixar cliente', () => encaixar()), botao('Bloquear horário', bloquear, 'secundario')),
    regua(dia),
  ];
}

// ---------- Dono ----------
function editarServico(s = {}) {
  formulario(s.id ? 'Editar serviço' : 'Novo serviço', [
    campo('Nome', { name: 'nome', value: s.nome ?? '', required: true, maxLength: 40 }),
    campo('Categoria', { name: 'categoria', value: s.categoria ?? '', required: true, maxLength: 30 }),
    campo('Descrição', { name: 'descricao', value: s.descricao ?? '', maxLength: 140 }),
    campo('Duração em minutos', { name: 'duracao', type: 'number', min: 5, max: 480, step: 5, value: s.duracao ?? 30, required: true }),
    campo('Preço em reais', { name: 'preco', type: 'number', min: 0, step: '0.01', value: s.preco == null ? '' : (s.preco / 100).toFixed(2), required: true }),
    h('label', { className: 'marcavel' }, h('input', { type: 'checkbox', name: 'ativo', checked: s.ativo !== 0 }), 'Aparece para o cliente'),
  ], 'Salvar serviço', (f) => api('/api/dono/servicos', {
    id: s.id, nome: f.nome.value, categoria: f.categoria.value, descricao: f.descricao.value,
    duracao: Number(f.duracao.value), preco: Math.round(Number(f.preco.value) * 100), ativo: f.ativo.checked,
  }));
}

function editarBarbeiro(b = {}) {
  formulario(b.id ? 'Editar barbeiro' : 'Novo barbeiro', [
    campo('Nome', { name: 'nome', value: b.nome ?? '', required: true }),
    campo('Usuário para entrar', { name: 'login', value: b.login ?? '', required: true, autocomplete: 'off' }),
    campo(b.id ? 'Senha nova (deixe vazio para manter)' : 'Senha (8 ou mais caracteres)', { name: 'senha', type: 'password', autocomplete: 'new-password' }),
    h('label', { className: 'marcavel' }, h('input', { type: 'checkbox', name: 'atende', checked: b.atende !== 0 }), 'Atende clientes'),
    b.papel !== 'dono' && h('label', { className: 'marcavel' }, h('input', { type: 'checkbox', name: 'ativo', checked: b.ativo !== 0 }), 'Ativo na equipe'),
  ], 'Salvar barbeiro', (f) => api('/api/dono/barbeiros', {
    id: b.id, nome: f.nome.value, login: f.login.value, senha: f.senha.value, atende: f.atende.checked, ativo: f.ativo?.checked,
  }));
}

function expediente(dias) {
  const aviso = h('p', { role: 'status' });
  const linhas = dias.map((d) => {
    const t = (nome, v) => h('input', { type: 'time', step: 900, name: nome, value: v == null ? '' : hora(v), 'aria-label': nome.replace('_', ' ') });
    return h('fieldset', { className: 'dia-expediente' },
      h('legend', {}, diaCurto(`2026-01-${String(4 + d.dia).padStart(2, '0')}`).replace('.', '')),
      h('label', {}, 'Abre', t('abre', d.abre)), h('label', {}, 'Fecha', t('fecha', d.fecha)),
      h('label', {}, 'Almoço de', t('almoco_inicio', d.almoco_inicio)), h('label', {}, 'até', t('almoco_fim', d.almoco_fim)));
  });
  return h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const corpo = linhas.map((l) => Object.fromEntries([...l.querySelectorAll('input')].map((i) => [i.name, i.value ? minutos(i.value) : null])));
      try { await api('/api/dono/expediente', { dias: corpo }); aviso.className = ''; aviso.textContent = 'Horários salvos.'; } catch (x) { aviso.className = 'erro'; aviso.textContent = x.message; }
    },
  }, h('p', { className: 'nota' }, 'Deixe "Abre" vazio nos dias fechados.'), linhas, aviso, h('button', { className: 'botao' }, 'Salvar horários'));
}

async function dono() {
  const d = await api('/api/dono/dados');
  const linha = (titulo, detalhe, acao, apagado) => h('li', { className: apagado ? 'apagado' : '' },
    h('span', {}, h('strong', {}, titulo), h('small', {}, detalhe)), botao('Editar', acao, 'secundario'));
  return [
    h('h1', {}, 'Sua barbearia'),
    h('p', { className: 'resumo' }, `Neste mês: ${d.mes.atendimentos} atendimento(s), ${reais(d.mes.total)} e ${d.mes.faltas} falta(s).`),
    h('h2', {}, 'Serviços'),
    h('ul', { className: 'cadastro' }, d.servicos.map((s) => linha(s.nome, `${s.categoria}, ${duracao(s.duracao)}, ${reais(s.preco)}${s.ativo ? '' : ', escondido'}`, () => editarServico(s), !s.ativo))),
    botao('Novo serviço', () => editarServico()),
    h('h2', {}, 'Equipe'),
    h('ul', { className: 'cadastro' }, d.barbeiros.map((b) => linha(b.nome, `${b.login}${b.papel === 'dono' ? ', dono' : ''}${b.ativo ? '' : ', inativo'}`, () => editarBarbeiro(b), !b.ativo))),
    botao('Novo barbeiro', () => editarBarbeiro()),
    h('h2', {}, 'Horário de funcionamento'),
    expediente(d.expediente),
  ];
}

// ---------- Geral ----------
function trocarSenha() {
  formulario('Trocar senha', [
    campo('Senha atual', { name: 'atual', type: 'password', autocomplete: 'current-password', required: true }),
    campo('Senha nova', { name: 'nova', type: 'password', autocomplete: 'new-password', minLength: 8, required: true }),
  ], 'Trocar senha', (f) => api('/api/equipe/senha', { atual: f.atual.value, nova: f.nova.value }));
}

async function desenhar() {
  const item = (id, texto) => h('button', { type: 'button', 'aria-current': aba === id ? 'page' : null, onclick: () => { aba = id; desenhar(); } }, texto);
  $('#abas').replaceChildren(...[
    item('agenda', 'Agenda'),
    eu.papel === 'dono' && item('dono', 'Barbearia'),
    h('button', { type: 'button', onclick: trocarSenha }, 'Senha'),
    h('button', { type: 'button', onclick: async () => { await api('/api/equipe/sair', {}); entrar(); } }, 'Sair'),
  ].filter(Boolean));
  try {
    tela.replaceChildren(...await (aba === 'dono' ? dono() : agenda()));
  } catch (e) {
    if (e.status === 401) return entrar();
    tela.replaceChildren(h('p', { className: 'erro' }, e.message));
  }
}

async function iniciar() {
  try { eu = await api('/api/equipe/eu'); } catch { return entrar(); }
  data = eu.hoje;
  aba = 'agenda';
  barbeiro = eu.barbeiros.find((b) => b.id === eu.id)?.id ?? eu.barbeiros[0]?.id;
  await desenhar();
}

iniciar();
