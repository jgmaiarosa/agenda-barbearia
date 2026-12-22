import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarAviso } from '../src/aviso.js';

const config = { token: 'chave-de-teste', telefoneId: '123', modelo: 'novo_horario', destino: '(83) 99999-0000' };
const dados = { evento: 'Novo horário', cliente: 'Fulano', servicos: 'Corte', barbeiro: 'Rafael', quando: '23/12 às 10:00' };

test('sem as chaves, o aviso fica desligado', () => {
  assert.equal(criarAviso({ ...config, token: '' }), null);
  assert.equal(criarAviso({ ...config, destino: '' }), null);
});

test('monta a mensagem para o número da barbearia', async () => {
  const pedidos = [];
  await criarAviso(config, { enviar: async (url, o) => { pedidos.push([url, JSON.parse(o.body)]); return { ok: true }; } })(dados);
  const [url, corpo] = pedidos[0];
  assert.equal(url, 'https://graph.facebook.com/v26.0/123/messages');
  assert.equal(corpo.to, '5583999990000');
  assert.deepEqual(corpo.template.components[0].parameters.map((p) => p.text), ['Novo horário', 'Fulano', 'Corte', 'Rafael', '23/12 às 10:00']);
});

test('falha no envio não estoura erro nem registra dados do cliente', async () => {
  const registros = [];
  await criarAviso(config, { enviar: async () => { throw new Error('rede'); }, registrar: (m) => registros.push(m) })(dados);
  assert.equal(registros.length, 1);
  assert.doesNotMatch(registros[0], /Fulano|chave-de-teste/);
});
