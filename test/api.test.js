import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { abrirBanco } from '../src/db.js';

let servidor, base, db;
before(async () => {
  db = abrirBanco(':memory:', { senhaDoDono: 'senha-de-teste', registrar() {} });
  const app = criarApp({ db, loja: { nome: 'Teste' }, relogio: () => new Date('2026-12-22T11:00:00Z') });
  await new Promise((ok) => { servidor = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

const chamar = async (caminho, { corpo, cookie, metodo, cabecalhos } = {}) => {
  const r = await fetch(base + caminho, {
    method: metodo ?? (corpo ? 'POST' : 'GET'),
    headers: { ...(corpo && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }), ...cabecalhos },
    body: corpo && JSON.stringify(corpo),
  });
  return { status: r.status, cookie: r.headers.get('set-cookie'), corpo: await r.json() };
};
const entrar = async (login, senha) => (await chamar('/api/equipe/entrar', { corpo: { login, senha } })).cookie?.split(';')[0];

test('agenda e painel do dono exigem login', async () => {
  for (const rota of ['/api/equipe/agenda?data=2026-12-23', '/api/equipe/eu', '/api/dono/dados']) {
    assert.equal((await chamar(rota)).status, 401, rota);
  }
});

test('dados públicos não trazem senha, login nem cliente', async () => {
  const texto = JSON.stringify((await chamar('/api/loja')).corpo);
  assert.doesNotMatch(texto, /senha|login|telefone|cliente/);
});

test('cookie de sessão é protegido e a senha errada não entra', async () => {
  assert.equal((await chamar('/api/equipe/entrar', { corpo: { login: 'dono', senha: 'errada' } })).status, 401);
  const r = await chamar('/api/equipe/entrar', { corpo: { login: 'dono', senha: 'senha-de-teste' } });
  assert.match(r.cookie, /HttpOnly; SameSite=Strict/);
});

test('barbeiro não vê a agenda de outro nem o painel do dono', async () => {
  const dono = await entrar('dono', 'senha-de-teste');
  await chamar('/api/dono/barbeiros', { cookie: dono, corpo: { nome: 'Caio', login: 'caio', senha: 'outra-senha-1' } });
  await chamar('/api/agendamentos', { corpo: { servicos: [1], barbeiro: 1, data: '2026-12-23', inicio: 600, nome: 'Fulano', telefone: '83999990001' } });
  const caio = await entrar('caio', 'outra-senha-1');
  const dia = await chamar('/api/equipe/agenda?data=2026-12-23&barbeiro=1', { cookie: caio });
  assert.equal(dia.corpo.agendamentos.length, 0);
  assert.equal((await chamar('/api/dono/dados', { cookie: caio })).status, 403);
});

test('recusa pedido vindo de outro site', async () => {
  const r = await chamar('/api/agendamentos', { corpo: {}, cabecalhos: { Origin: 'https://site-falso.example' } });
  assert.equal(r.status, 403);
});

test('origem estranha e corpo vazio não derrubam o servidor', async () => {
  assert.equal((await chamar('/api/agendamentos', { corpo: {}, cabecalhos: { Origin: 'null' } })).status, 403);
  const r = await chamar('/api/reserva/ver', { metodo: 'POST', cabecalhos: { 'Content-Type': 'application/json' } });
  assert.equal(r.status, 404);
});

test('não desativa barbeiro que tem cliente marcado', async () => {
  const dono = await entrar('dono', 'senha-de-teste');
  const { barbeiros } = (await chamar('/api/dono/dados', { cookie: dono })).corpo;
  const caio = barbeiros.find((b) => b.login === 'caio');
  await chamar('/api/agendamentos', { corpo: { servicos: [1], barbeiro: caio.id, data: '2026-12-23', inicio: 840, nome: 'Beltrano', telefone: '83999990007' } });
  const r = await chamar('/api/dono/barbeiros', { cookie: dono, corpo: { ...caio, atende: true, ativo: false } });
  assert.equal(r.status, 409);
});

test('bloquear e liberar um horário', async () => {
  const dono = await entrar('dono', 'senha-de-teste');
  await chamar('/api/equipe/bloqueios', { cookie: dono, corpo: { data: '2026-12-24', inicio: 600, fim: 630 } });
  const { bloqueios } = (await chamar('/api/equipe/agenda?data=2026-12-24', { cookie: dono })).corpo;
  const r = await chamar(`/api/equipe/bloqueios/${bloqueios[0].id}`, { cookie: dono, metodo: 'DELETE', cabecalhos: { 'Content-Type': 'application/json' } });
  assert.equal(r.status, 200);
});

test('login bloqueia depois de muitas tentativas', async () => {
  let ultimo;
  for (let i = 0; i < 10; i++) ultimo = await chamar('/api/equipe/entrar', { corpo: { login: 'dono', senha: 'x' } });
  assert.equal(ultimo.status, 429);
});

test('a barbearia é avisada ao marcar, remarcar e cancelar, e não quando o pedido é recusado', async () => {
  const avisos = [];
  const app = criarApp({
    db: abrirBanco(':memory:', { senhaDoDono: 'senha-de-teste', registrar() {} }),
    loja: { nome: 'Teste' }, relogio: () => new Date('2026-12-22T11:00:00Z'), aviso: (a) => avisos.push(a),
  });
  const s = await new Promise((ok) => { const x = app.listen(0, '127.0.0.1', () => ok(x)); });
  const post = async (caminho, corpo) => (await fetch(`http://127.0.0.1:${s.address().port}${caminho}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  })).json();
  const pedido = { servicos: [1], barbeiro: 1, data: '2026-12-23', inicio: 600, nome: 'Fulano', telefone: '83999990001' };
  const { codigo } = await post('/api/agendamentos', pedido);
  await post('/api/agendamentos', pedido); // ocupado: não avisa
  await post('/api/reserva/remarcar', { codigo, data: '2026-12-23', inicio: 840 });
  await post('/api/reserva/cancelar', { codigo });
  await post('/api/reserva/cancelar', { codigo }); // já cancelado: não avisa
  s.close();
  assert.deepEqual(avisos.map((a) => [a.evento, a.quando]), [
    ['Novo horário', '23/12 às 10:00'], ['Horário remarcado', '23/12 às 14:00'], ['Horário cancelado', '23/12 às 14:00'],
  ]);
});
