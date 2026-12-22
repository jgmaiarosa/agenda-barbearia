// Dados da barbearia. Para vender a outra barbearia, é aqui (e no painel do dono) que se troca.
export const loja = {
  nome: 'Barbearia Pente Fino',
  endereco: 'Rua das Acácias, 120, João Pessoa, PB',
  // Número que recebe o aviso do cliente (DDD + número). Vem do .env para não ir para o GitHub.
  whatsapp: (process.env.WHATSAPP_DA_BARBEARIA || '').replace(/\D/g, ''),
};
