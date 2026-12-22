// Operações da agenda: juntam as regras com o banco.
import { transacao } from './db.js';
import { hashDeCodigo, segredoAleatorio } from './seguranca.js';
import {
  ANTECEDENCIA_MIN, DIAS_A_FRENTE, MAX_FUTUROS_POR_TELEFONE, PASSO, PRAZO_ALTERACAO_MIN,
  agoraNaLoja, cabe, dataValida, diaDaSemana, exigir, horariosLivres,
  limparNome, limparTelefone, minutosAte, somarDias,
} from './regras.js';

export function criarAgenda(db, relogio = () => new Date()) {
  const agora = () => agoraNaLoja(relogio());

  /** Preço e duração vêm sempre do banco, nunca do navegador. */
  function somarServicos(ids) {
    exigir(Array.isArray(ids) && ids.length >= 1 && ids.length <= 6, 'Escolha de 1 a 6 serviços.');
    const unicos = [...new Set(ids.map(Number))];
    const itens = unicos.map((id) => {
      exigir(Number.isInteger(id), 'Serviço inválido.');
      const s = db.prepare('SELECT * FROM servicos WHERE id = ? AND ativo = 1').get(id);
      exigir(s, 'Um dos serviços não está mais disponível.');
      return s;
    });
    return {
      nomes: itens.map((s) => s.nome).join(' + '),
      duracao: itens.reduce((t, s) => t + s.duracao, 0),
      preco: itens.reduce((t, s) => t + s.preco, 0),
    };
  }

  const expedienteDe = (data) => db.prepare('SELECT * FROM expediente WHERE dia = ?').get(diaDaSemana(data));

  function ocupados(barbeiroId, data, ignorarId = 0) {
    return db.prepare(`
      SELECT inicio, inicio + duracao AS fim FROM agendamentos
       WHERE barbeiro_id = ? AND data = ? AND status <> 'cancelado' AND id <> ?
      UNION ALL
      SELECT inicio, fim FROM bloqueios WHERE barbeiro_id = ? AND data = ?
    `).all(barbeiroId, data, ignorarId, barbeiroId, data);
  }

  function barbeirosPara(escolha) {
    const todos = db.prepare('SELECT id, nome FROM barbeiros WHERE ativo = 1 AND atende = 1 ORDER BY id').all();
    if (escolha == null || escolha === 'qualquer') return todos;
    const um = todos.filter((b) => b.id === Number(escolha));
    exigir(um.length, 'Barbeiro não encontrado.');
    return um;
  }

  function exigirDataDeCliente(data) {
    exigir(dataValida(data), 'Data inválida.');
    const hoje = agora().data;
    exigir(data >= hoje && data <= somarDias(hoje, DIAS_A_FRENTE), `Escolha um dia entre hoje e os próximos ${DIAS_A_FRENTE}.`);
  }

  const minimoPara = (data) => {
    const a = agora();
    return data === a.data ? a.minuto + ANTECEDENCIA_MIN : 0;
  };

  function livres(data, duracao, barbeiro, ignorarId) {
    exigirDataDeCliente(data);
    const expediente = expedienteDe(data);
    if (!expediente || expediente.abre == null) return { fechado: true, horarios: [] };
    const juntos = new Set();
    for (const b of barbeirosPara(barbeiro)) {
      for (const h of horariosLivres({
        expediente, duracao, ocupados: ocupados(b.id, data, ignorarId), minimo: minimoPara(data),
      })) juntos.add(h);
    }
    return { fechado: false, horarios: [...juntos].sort((a, b) => a - b) };
  }

  /** Entre os barbeiros livres naquele horário, escolhe o com menos clientes no dia. */
  function escolherBarbeiro(data, inicio, duracao, escolha, ignorarId, recusa = 'Esse horário acabou de ser ocupado. Escolha outro.') {
    const expediente = expedienteDe(data);
    const disponiveis = barbeirosPara(escolha)
      .filter((b) => cabe({ expediente, inicio, duracao, ocupados: ocupados(b.id, data, ignorarId) }))
      .map((b) => ({
        ...b,
        carga: db.prepare("SELECT COUNT(*) AS n FROM agendamentos WHERE barbeiro_id = ? AND data = ? AND status <> 'cancelado'").get(b.id, data).n,
      }))
      .sort((a, b) => a.carga - b.carga || a.id - b.id);
    exigir(disponiveis.length, recusa, 409);
    return disponiveis[0];
  }

  function exigirHorario(inicio) {
    exigir(Number.isInteger(inicio) && inicio >= 0 && inicio < 1440 && inicio % 15 === 0, 'Horário inválido.');
  }

  function exigirHoraCheia(data, inicio) {
    const abre = expedienteDe(data)?.abre;
    exigir(abre != null && (inicio - abre) % PASSO === 0, 'Horário inválido.');
  }

  /** origem 'equipe' = encaixe no balcão: ignora antecedência e limite por telefone. */
  function marcar({ servicos, barbeiro, data, inicio, nome, telefone }, origem = 'cliente') {
    return transacao(db, () => {
      const daEquipe = origem === 'equipe';
      exigirHorario(inicio);
      const cliente = limparNome(nome);
      const fone = daEquipe && !telefone ? '' : limparTelefone(telefone);
      const pedido = somarServicos(servicos);

      if (daEquipe) {
        exigir(dataValida(data) && data >= agora().data, 'Não dá para encaixar em um dia que já passou.');
      } else {
        exigirDataDeCliente(data);
        exigirHoraCheia(data, inicio);
        exigir(inicio >= minimoPara(data), 'Esse horário já passou ou está muito em cima.');
        const futuros = db.prepare("SELECT data, inicio FROM agendamentos WHERE telefone = ? AND status = 'agendado' AND data >= ?")
          .all(fone, agora().data)
          .filter((f) => minutosAte(agora(), f.data, f.inicio) > 0);
        exigir(futuros.length < MAX_FUTUROS_POR_TELEFONE,
          `Este telefone já tem ${MAX_FUTUROS_POR_TELEFONE} horários marcados. Cancele um para marcar outro.`, 409);
      }

      const b = escolherBarbeiro(data, inicio, pedido.duracao, barbeiro, 0,
        daEquipe ? 'Não cabe nesse horário: está ocupado, no almoço ou fora do expediente.' : undefined);
      const codigo = segredoAleatorio();
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO agendamentos (barbeiro_id, data, inicio, duracao, preco, servicos, cliente, telefone, codigo_hash)
        VALUES (?,?,?,?,?,?,?,?,?)
      `).run(b.id, data, inicio, pedido.duracao, pedido.preco, pedido.nomes, cliente, fone, hashDeCodigo(codigo));
      return { id: Number(lastInsertRowid), codigo, barbeiro: b.nome };
    });
  }

  // O cliente só alcança o próprio agendamento por um código impossível de adivinhar.
  function porCodigo(codigo) {
    const a = db.prepare(`
      SELECT a.*, b.nome AS barbeiro FROM agendamentos a JOIN barbeiros b ON b.id = a.barbeiro_id
       WHERE a.codigo_hash = ?
    `).get(hashDeCodigo(codigo));
    exigir(a, 'Agendamento não encontrado.', 404);
    return a;
  }

  const podeAlterar = (a) => a.status === 'agendado' && minutosAte(agora(), a.data, a.inicio) >= PRAZO_ALTERACAO_MIN;

  function verReserva(codigo) {
    const a = porCodigo(codigo);
    const { data, inicio, duracao, preco, servicos, cliente, status, barbeiro } = a;
    return { data, inicio, duracao, preco, servicos, cliente, status, barbeiro, podeAlterar: podeAlterar(a) };
  }

  function exigirAlteravel(a) {
    exigir(a.status === 'agendado', 'Esse agendamento não está mais ativo.', 409);
    exigir(podeAlterar(a), 'Falta menos de 2 horas. Fale direto com a barbearia.', 409);
  }

  function cancelarReserva(codigo) {
    transacao(db, () => {
      const a = porCodigo(codigo);
      exigirAlteravel(a);
      db.prepare("UPDATE agendamentos SET status = 'cancelado' WHERE id = ?").run(a.id);
    });
  }

  function horariosParaRemarcar(codigo, data) {
    const a = porCodigo(codigo);
    exigirAlteravel(a);
    return livres(data, a.duracao, a.barbeiro_id, a.id);
  }

  function remarcar(codigo, data, inicio) {
    transacao(db, () => {
      const a = porCodigo(codigo);
      exigirAlteravel(a);
      exigirHorario(inicio);
      exigirDataDeCliente(data);
      exigirHoraCheia(data, inicio);
      exigir(inicio >= minimoPara(data), 'Esse horário já passou ou está muito em cima.');
      escolherBarbeiro(data, inicio, a.duracao, a.barbeiro_id, a.id);
      db.prepare('UPDATE agendamentos SET data = ?, inicio = ? WHERE id = ?').run(data, inicio, a.id);
    });
  }

  function bloquear({ barbeiroId, data, inicio, fim, motivo }) {
    return transacao(db, () => {
      exigir(dataValida(data) && data >= agora().data, 'Data inválida.');
      exigir(Number.isInteger(inicio) && Number.isInteger(fim) && inicio >= 0 && fim <= 1440 && fim > inicio, 'Intervalo inválido.');
      exigir(!ocupados(barbeiroId, data).some((o) => inicio < o.fim && o.inicio < fim),
        'Já existe cliente ou bloqueio nesse intervalo.', 409);
      db.prepare('INSERT INTO bloqueios (barbeiro_id, data, inicio, fim, motivo) VALUES (?,?,?,?,?)')
        .run(barbeiroId, data, inicio, fim, String(motivo ?? '').trim().slice(0, 60));
    });
  }

  function diaDoBarbeiro(barbeiroId, data) {
    exigir(dataValida(data), 'Data inválida.');
    return {
      expediente: expedienteDe(data),
      agendamentos: db.prepare(`
        SELECT id, inicio, duracao, preco, servicos, cliente, telefone, status FROM agendamentos
         WHERE barbeiro_id = ? AND data = ? ORDER BY inicio
      `).all(barbeiroId, data),
      bloqueios: db.prepare('SELECT id, inicio, fim, motivo FROM bloqueios WHERE barbeiro_id = ? AND data = ? ORDER BY inicio').all(barbeiroId, data),
    };
  }

  function mudarStatus(id, status, quem) {
    transacao(db, () => {
      exigir(['agendado', 'atendido', 'faltou', 'cancelado'].includes(status), 'Situação inválida.');
      const a = db.prepare('SELECT * FROM agendamentos WHERE id = ?').get(Number(id));
      // Barbeiro só mexe na própria agenda. Mesma resposta para "não existe" e "não é seu".
      exigir(a && (quem.papel === 'dono' || a.barbeiro_id === quem.id), 'Agendamento não encontrado.', 404);
      exigir(a.status !== 'cancelado', 'Um agendamento cancelado não volta. Faça um encaixe.', 409);
      if (status === 'atendido' || status === 'faltou') {
        exigir(a.data <= agora().data, 'Esse dia ainda não chegou.', 409);
      }
      db.prepare('UPDATE agendamentos SET status = ? WHERE id = ?').run(status, a.id);
    });
  }

  return {
    agora, somarServicos, livres, marcar, verReserva, cancelarReserva,
    horariosParaRemarcar, remarcar, bloquear, diaDoBarbeiro, mudarStatus,
  };
}
