// Aviso automático para a barbearia pela API oficial do WhatsApp (Meta).
// Sem as chaves no .env, nada é enviado e a agenda funciona normalmente.
// A Meta só deixa o sistema iniciar conversa com um "modelo" de mensagem aprovado por ela.

export function criarAviso({ token, telefoneId, modelo, destino, versao = 'v26.0' }, { enviar = fetch, registrar = console.error } = {}) {
  const numero = String(destino ?? '').replace(/\D/g, '');
  if (!token || !telefoneId || !modelo || !numero) return null;

  return async ({ evento, cliente, servicos, barbeiro, quando }) => {
    try {
      const resposta = await enviar(`https://graph.facebook.com/${versao}/${telefoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: `55${numero}`,
          type: 'template',
          template: {
            name: modelo,
            language: { code: 'pt_BR' },
            components: [{ type: 'body', parameters: [evento, cliente, servicos, barbeiro, quando].map((text) => ({ type: 'text', text })) }],
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!resposta.ok) registrar(`Aviso no WhatsApp recusado pela Meta (código ${resposta.status}).`);
    } catch {
      // O horário já está salvo: falha no aviso não pode virar erro para o cliente.
      registrar('Aviso no WhatsApp não saiu (sem conexão com a Meta).');
    }
  };
}
