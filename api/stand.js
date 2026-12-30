/*
 * Recebe o formulário do Stand Presencial e repassa ao CRM.
 * O token fica só no servidor (variável CRM_CAPTURA_TOKEN_STAND na Vercel):
 * este repositório é público, nunca escreva o token aqui.
 */
const CRM_URL = 'https://sanglass.convertiacrm.com/api/v1/webhook/captura';
const ORIGEM = 'Stand Presencial';

/* Mesmos valores dos campos da página. "Stand - <interesse>" vira o título do
 * negócio, e as automações de WhatsApp do CRM escolhem o template por ele. */
const SOLUCOES = [
  'Envidraçamento de sacada', 'Cobertura de vidro', 'Guarda-corpo', 'Esquadrias',
  'Pé-direito duplo', 'Muro de vidro', 'Projetos corporativos',
  'Fachada / Pele de vidro', 'Outro',
];
const RASTREIO = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'];

function texto(valor, max) {
  return typeof valor === 'string' ? valor.trim().slice(0, max) : '';
}

function mesmaOrigem(req) {
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch (e) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ erro: 'Método não permitido.' });
  }
  if (!mesmaOrigem(req)) return res.status(403).json({ erro: 'Origem não permitida.' });

  let corpo;
  try {
    corpo = req.body;
  } catch (e) {
    corpo = null; /* JSON inválido */
  }
  if (!corpo || typeof corpo !== 'object') return res.status(400).json({ erro: 'Dados inválidos.' });

  const nome = texto(corpo.nome, 80);
  const telefone = texto(corpo.telefone, 20);
  const perfil = texto(corpo.perfil, 60);
  const vendedor = texto(corpo.vendedor, 100);
  const empresa = texto(corpo.empresa, 100); /* páginas ainda abertas com o campo antigo */
  const solucao = texto(corpo.solucao, 60);
  const digitos = telefone.replace(/\D/g, '').length;

  if (nome.length < 2 || digitos < 10 || digitos > 13 || !perfil || (solucao && !SOLUCOES.includes(solucao))) {
    return res.status(422).json({ erro: 'Dados inválidos.' });
  }

  const token = process.env.CRM_CAPTURA_TOKEN_STAND;
  if (!token) {
    console.error('[stand] CRM_CAPTURA_TOKEN_STAND não configurado');
    return res.status(503).json({ erro: 'Envio indisponível.' });
  }

  const lead = {
    nome,
    telefone,
    produto: solucao ? 'Stand - ' + solucao : ORIGEM,
    observacoes: [
      'Perfil: ' + perfil,
      'Interesse: ' + (solucao || 'não informado'),
      vendedor && 'Vendedor(a): ' + vendedor,
      empresa && 'Empresa: ' + empresa,
    ].filter(Boolean).join(' | '),
    page_url: 'https://' + req.headers.host + '/lp/stand-presencial/',
  };
  const envio = texto(corpo.envio_id, 100);
  if (envio) lead.event_id = envio; /* o CRM ignora reenvio com o mesmo id */
  RASTREIO.forEach(function (chave) {
    const valor = texto(corpo[chave], 255);
    if (valor) lead[chave] = valor;
  });

  try {
    const resposta = await fetch(CRM_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Captura-Token': token },
      body: JSON.stringify(lead),
      signal: AbortSignal.timeout(8000),
    });
    if (!resposta.ok) {
      console.error('[stand] CRM recusou o lead, status', resposta.status);
      return res.status(502).json({ erro: 'Não foi possível registrar o contato.' });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('[stand] falha ao chamar o CRM:', e.name);
    return res.status(502).json({ erro: 'Não foi possível registrar o contato.' });
  }
};
