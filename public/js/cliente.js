import { $, api, codigos, dataLonga, diaCurto, duracao, h, hora, mesCurto, pente, reais, somarDias } from './comum.js';

const estado = { servicos: new Set(), barbeiro: 'qualquer', data: null, inicio: null };
let loja;
let pedidoAtual = 0;

const escolhidos = () => loja.servicos.filter((s) => estado.servicos.has(s.id));
const soma = (campo) => escolhidos().reduce((t, s) => t + s[campo], 0);
const aberto = (data) => loja.expediente[new Date(`${data}T12:00:00Z`).getUTCDay()].abre != null;

function desenharServicos() {
  const categorias = Map.groupBy(loja.servicos, (s) => s.categoria);
  $('#servicos').replaceChildren(...[...categorias].map(([nome, lista]) => h('fieldset', {},
    h('legend', {}, nome),
    lista.map((s) => h('label', { className: 'servico' },
      h('input', {
        type: 'checkbox', checked: estado.servicos.has(s.id),
        onchange: (e) => {
          e.target.checked ? estado.servicos.add(s.id) : estado.servicos.delete(s.id);
          estado.inicio = null;
          atualizar();
        },
      }),
      h('span', { className: 'servico-nome' }, s.nome, h('small', {}, s.descricao)),
      h('span', { className: 'servico-valor' }, reais(s.preco), h('small', {}, duracao(s.duracao))),
    )),
  )));
}

function desenharBarbeiros() {
  const lista = [{ id: 'qualquer', nome: 'Quem estiver livre' }, ...loja.barbeiros];
  $('#barbeiros').replaceChildren(...lista.map((b) => h('label', { className: 'opcao' },
    h('input', {
      type: 'radio', name: 'barbeiro', checked: String(estado.barbeiro) === String(b.id),
      onchange: () => { estado.barbeiro = b.id; estado.inicio = null; atualizar(); },
    }),
    h('span', {}, b.nome),
  )));
}

function desenharDias() {
  const dias = [];
  for (let d = loja.hoje; d <= loja.ultimoDia; d = somarDias(d, 1)) dias.push(d);
  estado.data ??= dias.find(aberto);
  $('#dias').replaceChildren(...dias.map((d) => h('button', {
    type: 'button', className: 'dia', disabled: !aberto(d), 'aria-pressed': String(d === estado.data),
    'aria-label': dataLonga(d),
    onclick: () => { estado.data = d; estado.inicio = null; desenharDias(); atualizar(); },
  }, h('small', {}, d === loja.hoje ? 'hoje' : diaCurto(d).replace('.', '')), h('strong', {}, d.slice(8)), h('small', {}, mesCurto(d).replace('.', '')))));
}

function desenharComanda() {
  const itens = escolhidos();
  $('#itens').replaceChildren(...(itens.length
    ? itens.map((s) => h('li', {}, h('span', {}, s.nome), h('span', {}, reais(s.preco))))
    : [h('li', { className: 'vazio' }, 'Nenhum serviço ainda')]));
  $('#total').textContent = reais(soma('preco'));
  $('#tempo').textContent = duracao(soma('duracao'));
  $('#quando').textContent = estado.inicio == null ? 'Escolha o horário' : `${dataLonga(estado.data)}, ${hora(estado.inicio)}`;
}

async function desenharHorarios() {
  const alvo = $('#horarios');
  const meu = ++pedidoAtual;
  if (!estado.servicos.size) return alvo.replaceChildren(h('p', { className: 'vazio' }, 'Escolha um serviço para o pente mostrar os horários livres.'));
  const q = new URLSearchParams({ data: estado.data, barbeiro: estado.barbeiro, servicos: [...estado.servicos].join(',') });
  try {
    const { horarios } = await api(`/api/horarios?${q}`);
    if (meu !== pedidoAtual) return; // chegou atrasado: o cliente já mudou a escolha
    if (!horarios.length) return alvo.replaceChildren(h('p', { className: 'vazio' }, 'Agenda lotada nesse dia. Escolha outro dia ou outro barbeiro.'));
    alvo.replaceChildren(...pente(horarios, soma('duracao'), estado.inicio, (m) => {
      estado.inicio = m;
      $('#erro').textContent = '';
      atualizar();
    }));
  } catch (e) {
    alvo.replaceChildren(h('p', { className: 'erro' }, e.message));
  }
}

function atualizar() {
  desenharComanda();
  desenharHorarios();
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const falta = !estado.servicos.size ? 'Escolha pelo menos um serviço.' : estado.inicio == null ? 'Escolha um horário no pente.' : '';
  if (falta) return void ($('#erro').textContent = falta);
  const botao = $('#confirmar');
  botao.disabled = true;
  try {
    const r = await api('/api/agendamentos', {
      servicos: [...estado.servicos], barbeiro: estado.barbeiro, data: estado.data, inicio: estado.inicio,
      nome: $('#nome').value, telefone: $('#telefone').value,
    });
    codigos.guardar(r.codigo);
    location.href = `/reserva?novo#${r.codigo}`;
  } catch (erro) {
    $('#erro').textContent = erro.message;
    if (erro.status === 409) { estado.inicio = null; atualizar(); }
    botao.disabled = false;
  }
});

loja = await api('/api/loja');
$('#endereco').textContent = loja.endereco;
desenharServicos();
desenharBarbeiros();
desenharDias();
atualizar();
