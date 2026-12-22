import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarAgenda } from '../src/agenda.js';
import { abrirBanco } from '../src/db.js';
import { agoraNaLoja, horariosLivres, limparTelefone } from '../src/regras.js';

// Relógio fixo: terça, 22/12/2026, 08:00 em João Pessoa (11:00 UTC).
const relogio = () => new Date('2026-12-22T11:00:00Z');
const HOJE = '2026-12-22';
const AMANHA = '2026-12-23';
const nova = () => {
  const db = abrirBanco(':memory:', { senhaDoDono: 'senha-de-teste', registrar() {} });
  return { db, agenda: criarAgenda(db, relogio) };
};
const pedido = (extra) => ({ servicos: [1], barbeiro: 1, data: AMANHA, inicio: 600, nome: 'Cliente Teste', telefone: '83999990001', ...extra });

test('o fuso é o da barbearia, mesmo perto da meia-noite', () => {
  assert.deepEqual(agoraNaLoja(new Date('2026-12-23T02:30:00Z')), { data: HOJE, minuto: 23 * 60 + 30 });
});

test('não oferece horário que atravessa o almoço ou passa do fechamento', () => {
  const expediente = { abre: 540, fecha: 840, almoco_inicio: 720, almoco_fim: 780 };
  const livres = horariosLivres({ expediente, duracao: 60, ocupados: [] });
  assert.ok(livres.includes(660));
  assert.ok(!livres.includes(675));
  assert.equal(livres.at(-1), 780);
});

test('dois clientes não ficam no mesmo horário com o mesmo barbeiro', () => {
  const { agenda } = nova();
  agenda.marcar(pedido({ servicos: [6] })); // 10:00 a 11:00
  assert.throws(() => agenda.marcar(pedido({ inicio: 600, telefone: '83999990002' })), /acabou de ser ocupado/);
  agenda.marcar(pedido({ inicio: 660, telefone: '83999990002' }));
});

test('"qualquer barbeiro" passa para o outro quando um está ocupado', () => {
  const { db, agenda } = nova();
  db.prepare("INSERT INTO barbeiros (nome, login, senha_hash, papel) VALUES ('Caio','caio','x:y','barbeiro')").run();
  assert.equal(agenda.marcar(pedido({ barbeiro: 'qualquer' })).barbeiro, 'Rafael');
  assert.equal(agenda.marcar(pedido({ barbeiro: 'qualquer', telefone: '83999990002' })).barbeiro, 'Caio');
  assert.throws(() => agenda.marcar(pedido({ barbeiro: 'qualquer', telefone: '83999990003' })));
});

test('preço e duração vêm do banco, somando os serviços', () => {
  const { agenda } = nova();
  const { codigo } = agenda.marcar(pedido({ servicos: [1, 4], preco: 1, duracao: 1 }));
  const r = agenda.verReserva(codigo);
  assert.equal(r.preco, 8000);
  assert.equal(r.duracao, 60);
});

test('recusa passado, fora do expediente, domingo e data distante', () => {
  const { agenda } = nova();
  assert.throws(() => agenda.marcar(pedido({ data: '2026-12-21' })));
  assert.throws(() => agenda.marcar(pedido({ data: HOJE, inicio: 480 })));
  assert.throws(() => agenda.marcar(pedido({ inicio: 300 })));
  assert.throws(() => agenda.marcar(pedido({ data: '2026-12-27' })));
  assert.throws(() => agenda.marcar(pedido({ data: '2027-03-01' })));
  assert.throws(() => agenda.marcar(pedido({ inicio: 607 })), /inválido/);
});

test('cliente só marca de hora em hora, das 9h às 18h', () => {
  const { agenda } = nova();
  assert.deepEqual(agenda.livres(AMANHA, 30, 1).horarios, [9, 10, 11, 13, 14, 15, 16, 17].map((h) => h * 60));
  assert.throws(() => agenda.marcar(pedido({ inicio: 555 })), /inválido/);
});

test('cada telefone tem no máximo 2 horários futuros', () => {
  const { agenda } = nova();
  agenda.marcar(pedido());
  agenda.marcar(pedido({ inicio: 660 }));
  assert.throws(() => agenda.marcar(pedido({ inicio: 840, telefone: '+55 (83) 99999-0001' })), /já tem 2/);
});

test('cancelar libera o horário, e só com o código certo', () => {
  const { agenda } = nova();
  const { codigo } = agenda.marcar(pedido());
  assert.throws(() => agenda.cancelarReserva('codigo-errado'), /não encontrado/);
  agenda.cancelarReserva(codigo);
  agenda.marcar(pedido({ telefone: '83999990002' }));
});

test('a menos de 2 horas o cliente não altera', () => {
  const { agenda } = nova();
  const { codigo } = agenda.marcar(pedido({ data: HOJE, inicio: 540 }));
  assert.equal(agenda.verReserva(codigo).podeAlterar, false);
  assert.throws(() => agenda.cancelarReserva(codigo), /menos de 2 horas/);
});

test('remarcar ignora o próprio horário, mas não o dos outros', () => {
  const { agenda } = nova();
  const { codigo } = agenda.marcar(pedido({ servicos: [6] }));
  agenda.marcar(pedido({ inicio: 840, telefone: '83999990002' }));
  agenda.remarcar(codigo, AMANHA, 660);
  assert.equal(agenda.verReserva(codigo).inicio, 660);
  assert.throws(() => agenda.remarcar(codigo, AMANHA, 840));
});

test('barbeiro não altera a agenda de outro', () => {
  const { agenda } = nova();
  const { id } = agenda.marcar(pedido());
  assert.throws(() => agenda.mudarStatus(id, 'cancelado', { id: 99, papel: 'barbeiro' }), /não encontrado/);
  agenda.mudarStatus(id, 'cancelado', { id: 1, papel: 'barbeiro' });
});

test('telefone precisa de DDD', () => {
  assert.equal(limparTelefone('(83) 99999-0000'), '83999990000');
  assert.throws(() => limparTelefone('99999-0000'));
});
