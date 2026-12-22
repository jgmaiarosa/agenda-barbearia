// Regras de horário. Não tocam no banco: recebem dados e devolvem respostas,
// por isso são fáceis de testar. Horários são "minutos desde a meia-noite".

export const PASSO = 60; // cliente marca de hora em hora (cada "dente do pente")
export const DIAS_A_FRENTE = 30;
export const ANTECEDENCIA_MIN = 30; // cliente não marca para daqui a 5 minutos
export const PRAZO_ALTERACAO_MIN = 120; // cliente cancela ou remarca até 2h antes
export const MAX_FUTUROS_POR_TELEFONE = 2;

export class ErroDeRegra extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

export function exigir(condicao, mensagem, status) {
  if (!condicao) throw new ErroDeRegra(mensagem, status);
}

export function dataValida(data) {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const d = new Date(`${data}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(data);
}

export function diaDaSemana(data) {
  return new Date(`${data}T00:00:00Z`).getUTCDay();
}

export function somarDias(data, dias) {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Data e minuto atuais no fuso da barbearia, não no fuso do servidor. */
export function agoraNaLoja(relogio = new Date(), fuso = 'America/Fortaleza') {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(relogio).map((x) => [x.type, x.value]),
  );
  return { data: `${p.year}-${p.month}-${p.day}`, minuto: Number(p.hour) * 60 + Number(p.minute) };
}

/** Minutos que faltam de "agora" até o compromisso (negativo = já passou). */
export function minutosAte(agora, data, inicio) {
  const dias = (Date.parse(data) - Date.parse(agora.data)) / 86_400_000;
  return dias * 1440 + inicio - agora.minuto;
}

export function seSobrepoem(a, b) {
  return a.inicio < b.fim && b.inicio < a.fim;
}

/** Cabe no expediente (sem atravessar o almoço) e não bate com nada ocupado? */
export function cabe({ expediente, inicio, duracao, ocupados }) {
  if (!expediente || expediente.abre == null) return false;
  const pedido = { inicio, fim: inicio + duracao };
  if (inicio < expediente.abre || pedido.fim > expediente.fecha) return false;
  const { almoco_inicio: ai, almoco_fim: af } = expediente;
  if (ai != null && seSobrepoem(pedido, { inicio: ai, fim: af })) return false;
  return !ocupados.some((o) => seSobrepoem(pedido, o));
}

export function horariosLivres({ expediente, duracao, ocupados, minimo = 0 }) {
  if (!expediente || expediente.abre == null) return [];
  const livres = [];
  for (let inicio = expediente.abre; inicio + duracao <= expediente.fecha; inicio += PASSO) {
    if (inicio >= minimo && cabe({ expediente, inicio, duracao, ocupados })) livres.push(inicio);
  }
  return livres;
}

export function limparNome(nome) {
  const limpo = String(nome ?? '').replace(/\s+/g, ' ').trim();
  exigir(limpo.length >= 2 && limpo.length <= 60, 'Informe um nome com 2 a 60 letras.');
  return limpo;
}

export function limparTelefone(telefone) {
  let digitos = String(telefone ?? '').replace(/\D/g, '');
  if (digitos.length > 11 && digitos.startsWith('55')) digitos = digitos.slice(2);
  exigir(/^[1-9]{2}9?\d{8}$/.test(digitos), 'Informe um telefone com DDD, como (83) 99999-0000.');
  return digitos;
}
