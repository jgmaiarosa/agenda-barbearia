import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { gerarHashSenha, segredoAleatorio } from './seguranca.js';

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS barbeiros (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('dono','barbeiro')),
  atende INTEGER NOT NULL DEFAULT 1,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS servicos (
  id INTEGER PRIMARY KEY,
  categoria TEXT NOT NULL,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  duracao INTEGER NOT NULL CHECK (duracao BETWEEN 5 AND 480),
  preco INTEGER NOT NULL CHECK (preco >= 0),
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS expediente (
  dia INTEGER PRIMARY KEY CHECK (dia BETWEEN 0 AND 6),
  abre INTEGER, fecha INTEGER, almoco_inicio INTEGER, almoco_fim INTEGER
);
CREATE TABLE IF NOT EXISTS agendamentos (
  id INTEGER PRIMARY KEY,
  barbeiro_id INTEGER NOT NULL REFERENCES barbeiros(id),
  data TEXT NOT NULL,
  inicio INTEGER NOT NULL,
  duracao INTEGER NOT NULL,
  preco INTEGER NOT NULL,
  servicos TEXT NOT NULL,
  cliente TEXT NOT NULL,
  telefone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'agendado'
    CHECK (status IN ('agendado','atendido','faltou','cancelado')),
  codigo_hash TEXT UNIQUE,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS agendamentos_dia ON agendamentos (data, barbeiro_id);
CREATE INDEX IF NOT EXISTS agendamentos_telefone ON agendamentos (telefone, data);
CREATE TABLE IF NOT EXISTS bloqueios (
  id INTEGER PRIMARY KEY,
  barbeiro_id INTEGER NOT NULL REFERENCES barbeiros(id),
  data TEXT NOT NULL,
  inicio INTEGER NOT NULL,
  fim INTEGER NOT NULL CHECK (fim > inicio),
  motivo TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,
  barbeiro_id INTEGER NOT NULL REFERENCES barbeiros(id),
  expira INTEGER NOT NULL
);
`;

const SERVICOS_INICIAIS = [
  ['Cabelo', 'Corte', 'Tesoura ou máquina, com acabamento na navalha.', 30, 4500],
  ['Cabelo', 'Corte infantil', 'Para crianças de até 10 anos.', 30, 3500],
  ['Cabelo', 'Acabamento', 'Só o pezinho e as costeletas.', 15, 1500],
  ['Barba', 'Barba na toalha quente', 'Toalha quente, navalha e balm.', 30, 3500],
  ['Barba', 'Sobrancelha', 'Na navalha.', 15, 1500],
  ['Combos', 'Corte e barba', 'O serviço completo.', 60, 7500],
  ['Química', 'Pigmentação', 'Cor para cabelo ou barba.', 45, 5000],
  ['Química', 'Platinado', 'Descoloração completa e tonalização.', 120, 15000],
];

export function abrirBanco(caminho = 'dados/agenda.db', { senhaDoDono, registrar = console.log } = {}) {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  db.exec(ESQUEMA);

  if (db.prepare('SELECT COUNT(*) AS n FROM barbeiros').get().n === 0) {
    // Primeira execução. Nunca existe senha padrão: usa a do .env ou sorteia uma.
    const senha = senhaDoDono || segredoAleatorio(9);
    if (senha.length < 8) throw new Error('SENHA_DO_DONO precisa de pelo menos 8 caracteres.');
    db.prepare("INSERT INTO barbeiros (nome, login, senha_hash, papel) VALUES ('Rafael', 'dono', ?, 'dono')")
      .run(gerarHashSenha(senha));
    if (!senhaDoDono) registrar(`\nPrimeiro acesso ao painel -> usuário: dono  senha: ${senha}\nAnote agora e troque no painel.\n`);

    const servico = db.prepare('INSERT INTO servicos (categoria, nome, descricao, duracao, preco) VALUES (?,?,?,?,?)');
    for (const s of SERVICOS_INICIAIS) servico.run(...s);

    const dia = db.prepare('INSERT INTO expediente VALUES (?,?,?,?,?)');
    dia.run(0, null, null, null, null); // domingo fechado
    for (let d = 1; d <= 5; d++) dia.run(d, 9 * 60, 19 * 60, 12 * 60, 13 * 60);
    dia.run(6, 8 * 60, 17 * 60, null, null);
  }
  return db;
}

export function transacao(db, fn) {
  db.exec('BEGIN IMMEDIATE'); // trava a escrita: ninguém grava entre o "está livre?" e o "gravar"
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
