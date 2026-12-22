import { $, api, codigos, dataLonga, h, hora, pente, reais } from './comum.js';

const SITUACAO = { agendado: 'Confirmado', atendido: 'Atendido', faltou: 'Não compareceu', cancelado: 'Cancelado' };
let loja;

function remarcar(codigo, reserva, caixa) {
  const area = h('div', { className: 'remarcar' });
  const horarios = h('div', {});
  const campo = h('input', { type: 'date', min: loja.hoje, max: loja.ultimoDia, value: reserva.data, onchange: buscar });
  async function buscar() {
    if (!campo.value) return;
    try {
      const r = await api('/api/reserva/horarios', { codigo, data: campo.value });
      horarios.replaceChildren(...(r.horarios.length
        ? pente(r.horarios, reserva.duracao, null, async (inicio) => {
          if (!confirm(`Remarcar para ${dataLonga(campo.value)}, ${hora(inicio)}?`)) return;
          try { await api('/api/reserva/remarcar', { codigo, data: campo.value, inicio }); desenhar(); } catch (e) { alert(e.message); buscar(); }
        })
        : [h('p', { className: 'vazio' }, r.fechado ? 'A barbearia fecha nesse dia.' : 'Sem horário livre nesse dia.')]));
    } catch (e) {
      horarios.replaceChildren(h('p', { className: 'erro' }, e.message));
    }
  }
  area.append(h('label', {}, 'Novo dia', campo), horarios);
  caixa.querySelector('.remarcar')?.remove();
  caixa.append(area);
  buscar();
}

/** Abre o WhatsApp com o aviso pronto; o cliente só toca em enviar. */
function avisoPeloWhatsApp(r) {
  const texto = `Olá! Marquei pela agenda: ${r.servicos} com ${r.barbeiro}, ${dataLonga(r.data)} às ${hora(r.inicio)}. Meu nome é ${r.cliente}.`;
  const numero = loja.whatsapp ? `55${loja.whatsapp}` : '';
  return h('a', { className: 'botao', href: `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`, target: '_blank', rel: 'noopener' }, 'Avisar a barbearia no WhatsApp');
}

function cartao(codigo, r) {
  const caixa = h('article', { className: `reserva ${r.status}` });
  caixa.append(...[
    h('p', { className: 'situacao' }, SITUACAO[r.status]),
    h('h2', {}, `${dataLonga(r.data)}, ${hora(r.inicio)}`),
    h('p', {}, `${r.servicos} com ${r.barbeiro}. ${reais(r.preco)}, pago na barbearia.`),
    r.status === 'agendado' && h('div', { className: 'acoes' }, avisoPeloWhatsApp(r)),
    r.podeAlterar && h('div', { className: 'acoes' },
      h('button', { className: 'botao secundario', type: 'button', onclick: () => remarcar(codigo, r, caixa) }, 'Remarcar'),
      h('button', {
        className: 'botao perigo', type: 'button',
        onclick: async () => {
          if (!confirm('Cancelar este horário?')) return;
          try { await api('/api/reserva/cancelar', { codigo }); desenhar(); } catch (e) { alert(e.message); }
        },
      }, 'Cancelar horário'),
    ),
    r.status === 'agendado' && !r.podeAlterar && h('p', { className: 'nota' }, 'Faltam menos de 2 horas. Para mudar, fale com a barbearia.'),
    r.status !== 'agendado' && h('div', { className: 'acoes' },
      h('button', { className: 'botao secundario', type: 'button', onclick: () => { codigos.remover(codigo); history.replaceState(null, '', location.pathname); desenhar(); } }, 'Tirar da lista')),
  ].filter(Boolean));
  return caixa;
}

async function desenhar() {
  const doEndereco = location.hash.slice(1);
  if (doEndereco) codigos.guardar(doEndereco);
  const cartoes = [];
  for (const codigo of codigos.ler()) {
    try {
      cartoes.push(cartao(codigo, await api('/api/reserva/ver', { codigo })));
    } catch (e) {
      if (e.status === 404) codigos.remover(codigo);
      else cartoes.push(h('p', { className: 'erro' }, e.message));
    }
  }
  $('#lista').replaceChildren(...(cartoes.length ? cartoes
    : [h('p', { className: 'vazio' }, 'Nenhum horário marcado neste aparelho. ', h('a', { href: '/' }, 'Marcar agora'))]));
}

loja = await api('/api/loja');
desenhar();
addEventListener('hashchange', desenhar);
