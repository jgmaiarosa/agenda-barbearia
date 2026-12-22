import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { ErroDeRegra } from './regras.js';

export const segredoAleatorio = (bytes = 24) => randomBytes(bytes).toString('base64url');
export const hashDeCodigo = (codigo) => createHash('sha256').update(String(codigo)).digest('hex');

// Senhas: scrypt é lento de propósito, o que atrapalha quem tenta adivinhar.
export function gerarHashSenha(senha) {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${scryptSync(senha, sal, 32).toString('hex')}`;
}

export function conferirSenha(senha, guardado) {
  const [sal, hash] = guardado.split(':');
  return timingSafeEqual(scryptSync(String(senha), Buffer.from(sal, 'hex'), 32), Buffer.from(hash, 'hex'));
}

/** Limite de tentativas por chave (IP ou usuário) dentro de uma janela de tempo. */
export function criarLimite({ maximo, janelaMs }) {
  const registros = new Map();
  return (chave) => {
    const agora = Date.now();
    if (registros.size > 5000) {
      for (const [k, v] of registros) if (v.ate < agora) registros.delete(k);
    }
    let r = registros.get(chave);
    if (!r || r.ate < agora) registros.set(chave, (r = { n: 0, ate: agora + janelaMs }));
    if (++r.n > maximo) throw new ErroDeRegra('Muitas tentativas. Espere alguns minutos.', 429);
  };
}
