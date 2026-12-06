"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.validarPreRequisitosFiscais = validarPreRequisitosFiscais;
exports.isErroTransitorioBling = isErroTransitorioBling;
exports.trocarCodePorToken = trocarCodePorToken;
exports.getValidBlingToken = getValidBlingToken;
exports.sincronizarNfeNoPedido = sincronizarNfeNoPedido;
exports.cancelarNfeNoBling = cancelarNfeNoBling;
exports.resetarNfeParaNovaEmissao = resetarNfeParaNovaEmissao;
exports.gerarNfeDevolucaoNoBling = gerarNfeDevolucaoNoBling;
exports.enfileirarNfeDoPedido = enfileirarNfeDoPedido;
exports.enfileirarNfeEmLote = enfileirarNfeEmLote;
exports.emitirNfeDoPedido = emitirNfeDoPedido;
const axios_1 = __importDefault(require("axios"));
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const documento_1 = require("../utils/documento");
const nfeFilaWorker_1 = require("../jobs/nfeFilaWorker");
const BLING_API_URL = 'https://api.bling.com.br/Api/v3';
const BLING_CLIENT_ID = process.env.BLING_CLIENT_ID || '';
const BLING_CLIENT_SECRET = process.env.BLING_CLIENT_SECRET || '';
const BLING_NATUREZA_NAO_CONTRIBUINTE_ID = process.env
    .BLING_NATUREZA_NAO_CONTRIBUINTE_ID
    ? Number(process.env.BLING_NATUREZA_NAO_CONTRIBUINTE_ID)
    : process.env.BLING_NATUREZA_OPERACAO_ID
        ? Number(process.env.BLING_NATUREZA_OPERACAO_ID)
        : undefined;
const BLING_NATUREZA_PJ_CONTRIBUINTE_ID = process.env
    .BLING_NATUREZA_PJ_CONTRIBUINTE_ID
    ? Number(process.env.BLING_NATUREZA_PJ_CONTRIBUINTE_ID)
    : BLING_NATUREZA_NAO_CONTRIBUINTE_ID;
const BLING_NATUREZA_PJ_ISENTO_ID = process.env.BLING_NATUREZA_PJ_ISENTO_ID
    ? Number(process.env.BLING_NATUREZA_PJ_ISENTO_ID)
    : BLING_NATUREZA_NAO_CONTRIBUINTE_ID;
const BLING_NATUREZA_DEVOLUCAO_ID = process.env.BLING_NATUREZA_DEVOLUCAO_ID
    ? Number(process.env.BLING_NATUREZA_DEVOLUCAO_ID)
    : 15111984012;
let refreshPromise = null;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function validarCpf(cpf) {
    const limpo = cpf.replace(/\D/g, '');
    if (limpo.length !== 11 || /^(\d)\1{10}$/.test(limpo))
        return false;
    let soma = 0;
    for (let i = 1; i <= 9; i++) {
        soma += parseInt(limpo.substring(i - 1, i), 10) * (11 - i);
    }
    let resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    if (resto !== parseInt(limpo.substring(9, 10), 10))
        return false;
    soma = 0;
    for (let i = 1; i <= 10; i++) {
        soma += parseInt(limpo.substring(i - 1, i), 10) * (12 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    return resto === parseInt(limpo.substring(10, 11), 10);
}
function validarPreRequisitosFiscais(pedido, opcoes) {
    if (!pedido)
        return 'Pedido não encontrado para emissão de NF-e.';
    const ehFluxoTroca = Boolean(opcoes?.permitirPosEntregaTroca) ||
        pedido.nfeStatus === 'PENDENTE_NOVA_EMISSAO_TROCA';
    const statusAptos = ehFluxoTroca
        ? [
            'PAGO',
            'ESTORNO_PARCIAL',
            'PAGO_APOS_EXPIRACAO',
            'ENVIADO',
            'ENTREGUE',
            'EM_TROCA',
            'EM_SEPARACAO',
        ]
        : ['PAGO', 'ESTORNO_PARCIAL', 'PAGO_APOS_EXPIRACAO'];
    if (!statusAptos.includes(String(pedido.status || ''))) {
        return `Pedido com status "${pedido.status}" não está apto para emissão de NF-e.`;
    }
    const documento = (0, documento_1.limparDocumento)(pedido.clienteCpf || '');
    const isPJ = pedido.tipoFaturamento === 'PJ' || documento.length === 14;
    const docValido = isPJ
        ? (0, documento_1.validarCnpjAlfanumerico)(documento)
        : validarCpf(documento);
    if (!docValido) {
        return `Documento fiscal (${isPJ ? 'CNPJ' : 'CPF'}) inválido ou ausente no pedido.`;
    }
    const end = pedido.enderecoFiscal || pedido.endereco;
    const cepLimpo = end?.cep ? (0, documento_1.limparDocumento)(end.cep) : '';
    const rua = end?.rua || end?.logradouro ? String(end.rua || end.logradouro).trim() : '';
    const numero = end?.numero ? String(end.numero).trim() : '';
    const bairro = end?.bairro ? String(end.bairro).trim() : '';
    const cidade = end?.cidade ? String(end.cidade).trim() : '';
    const uf = end?.estado || end?.uf ? String(end.estado || end.uf).trim().toUpperCase() : '';
    if (!end ||
        cepLimpo.length !== 8 ||
        !rua ||
        !numero ||
        !bairro ||
        !cidade ||
        uf.length !== 2) {
        return 'Endereço completo (CEP, logradouro, número, bairro, cidade e UF) é obrigatório para emitir NF-e.';
    }
    const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
    if (itens.length === 0) {
        return 'Pedido sem itens para emissão de NF-e.';
    }
    const temItemInvalido = itens.some((item) => Number(item.quantidade || 0) <= 0 ||
        Number(item.precoUnitario ?? item.preco ?? 0) <= 0);
    if (temItemInvalido) {
        return 'Um ou mais itens do pedido possuem quantidade ou valor unitário inválido.';
    }
    return null;
}
function emitirEventoSocketNotaFiscal(pedido) {
    if (!pedido)
        return;
    const io = (0, socket_1.getIO)();
    if (!io)
        return;
    const payload = {
        pedidoId: pedido.id,
        blingNfeId: pedido.blingNfeId ? String(pedido.blingNfeId) : null,
        nfeNumero: pedido.nfeNumero || null,
        nfeSerie: pedido.nfeSerie || null,
        chaveAcessoNfe: pedido.chaveAcessoNfe || null,
        nfeStatus: pedido.nfeStatus || null,
        nfeDataAutorizacao: pedido.nfeDataAutorizacao || null,
        nfeLinkDanfe: pedido.nfeLinkDanfe || null,
        nfeLinkXml: pedido.nfeLinkXml || null,
        nfeErroMensagem: pedido.nfeErroMensagem || null,
        temNfeAutorizada: Boolean(pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe),
    };
    if (pedido.userId) {
        io.to(`usuario_${pedido.userId}`).emit('notaFiscalAtualizada', payload);
    }
    io.emit('notaFiscalAtualizada', payload);
}
function isErroTransitorioBling(error) {
    const status = error?.response?.status;
    const code = error?.code;
    return (status === 429 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === 'ECONNABORTED');
}
async function executarComRetryBling(fn, tentativas = 4) {
    let atrasoMs = 2000;
    for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
        try {
            return await fn();
        }
        catch (error) {
            if (!isErroTransitorioBling(error) || tentativa === tentativas) {
                throw error;
            }
            const retryAfterHeader = Number(error?.response?.headers?.['retry-after']);
            const espera = !Number.isNaN(retryAfterHeader) && retryAfterHeader > 0
                ? retryAfterHeader * 1000
                : atrasoMs;
            console.warn(`[Bling NF-e] Limite/instabilidade temporária (tentativa ${tentativa}/${tentativas}). Aguardando ${espera}ms...`);
            await sleep(espera);
            atrasoMs *= 2;
        }
    }
    throw new Error('Falha após tentativas no Bling.');
}
function getBasicAuthHeader() {
    if (!BLING_CLIENT_ID || !BLING_CLIENT_SECRET) {
        throw new Error('BLING_CLIENT_ID ou BLING_CLIENT_SECRET não configurados nas variáveis de ambiente.');
    }
    const credentials = Buffer.from(`${BLING_CLIENT_ID}:${BLING_CLIENT_SECRET}`).toString('base64');
    return `Basic ${credentials}`;
}
function mapIndicadorIE(indicador) {
    if (indicador === 'CONTRIBUINTE')
        return 1;
    if (indicador === 'ISENTO')
        return 2;
    return 9;
}
function montarContatoBling(pedido, end) {
    const documento = (0, documento_1.limparDocumento)(pedido.clienteCpf);
    const ieLimpa = (0, documento_1.limparDocumento)(pedido.clienteInscricaoEstadual);
    const isPJ = pedido.tipoFaturamento === 'PJ' || documento.length === 14;
    const indicadorIE = isPJ ? mapIndicadorIE(pedido.clienteIndicadorIE) : 9;
    const isPjContribuinte = isPJ && indicadorIE === 1 && Boolean(ieLimpa);
    const ibgeLimpo = end?.codigoIbge ? (0, documento_1.limparDocumento)(end.codigoIbge) : '';
    const contatoPayload = {
        nome: pedido.clienteNome,
        tipoPessoa: isPJ ? 'J' : 'F',
        numeroDocumento: documento,
        indicadorInscricaoEstadual: isPjContribuinte ? 1 : indicadorIE === 2 ? 2 : 9,
        email: pedido.clienteEmail,
        telefone: (0, documento_1.limparDocumento)(pedido.clienteFone),
        endereco: {
            endereco: end.rua || end.logradouro,
            numero: end.numero || 'S/N',
            complemento: end.complemento || '',
            bairro: end.bairro,
            cep: (0, documento_1.limparDocumento)(end.cep),
            municipio: end.cidade,
            uf: String(end.estado || end.uf || '').trim().toUpperCase(),
            ...(ibgeLimpo.length === 7 ? { codigoMunicipio: ibgeLimpo } : {}),
        },
    };
    if (isPjContribuinte) {
        contatoPayload.ie = ieLimpa;
    }
    return contatoPayload;
}
function gerarChaveItemVariacao(item) {
    const prodId = String(item.produtoId || '');
    const corId = item.corId ? String(item.corId) : '';
    const tamId = item.tamanhoId ? String(item.tamanhoId) : '';
    return `${prodId}::${corId}::${tamId}`;
}
/**
 * Compara o último snapshot de TROCA no PedidoHistorico para identificar
 * apenas os itens novos/acrescentados na troca quando já existia uma NF-e anterior
 * autorizada (mantendo de fora itens originais que permaneceram com o cliente).
 */
async function resolverItensParaEmissaoNfe(pedido) {
    const ultimoEventoTroca = await prisma_1.prisma.pedidoHistorico.findFirst({
        where: {
            pedidoId: pedido.id,
            tipo: 'TROCA',
        },
        orderBy: { createdAt: 'desc' },
    });
    if (!ultimoEventoTroca || !ultimoEventoTroca.snapshotAnterior) {
        return {
            itensParaEmitir: pedido.itens,
            ehNotaComplementarTroca: false,
        };
    }
    const snapAnterior = ultimoEventoTroca.snapshotAnterior;
    const nfeAnteriorSnap = snapAnterior?.nfe || {};
    const chaveAnterior = String(ultimoEventoTroca.chaveAcessoNfe || nfeAnteriorSnap.chaveAcessoNfe || '').trim();
    const numeroAnterior = String(ultimoEventoTroca.nfeNumero || nfeAnteriorSnap.nfeNumero || '').trim();
    const statusNfeAnterior = String(ultimoEventoTroca.nfeStatus || nfeAnteriorSnap.nfeStatus || '').trim();
    const houveNfeAnteriorValida = Boolean(chaveAnterior || numeroAnterior) && statusNfeAnterior !== 'CANCELADA';
    if (!houveNfeAnteriorValida) {
        return {
            itensParaEmitir: pedido.itens,
            ehNotaComplementarTroca: false,
            historicoTrocaId: ultimoEventoTroca.id,
        };
    }
    const itensAnteriores = Array.isArray(snapAnterior?.itens)
        ? snapAnterior.itens
        : [];
    const qtdAnteriorPorChave = new Map();
    for (const itAnt of itensAnteriores) {
        const chave = gerarChaveItemVariacao(itAnt);
        qtdAnteriorPorChave.set(chave, (qtdAnteriorPorChave.get(chave) || 0) + Number(itAnt.quantidade || 0));
    }
    const itensSomenteNovos = [];
    for (const itAtual of pedido.itens || []) {
        const chave = gerarChaveItemVariacao(itAtual);
        const qtdJaFaturadaAntes = qtdAnteriorPorChave.get(chave) || 0;
        const qtdAtual = Number(itAtual.quantidade || 0);
        const qtdExcedenteNova = qtdAtual - qtdJaFaturadaAntes;
        if (qtdJaFaturadaAntes > 0) {
            qtdAnteriorPorChave.set(chave, Math.max(0, qtdJaFaturadaAntes - qtdAtual));
        }
        if (qtdExcedenteNova > 0) {
            itensSomenteNovos.push({
                ...itAtual,
                quantidade: qtdExcedenteNova,
            });
        }
    }
    if (itensSomenteNovos.length > 0) {
        return {
            itensParaEmitir: itensSomenteNovos,
            ehNotaComplementarTroca: true,
            chaveNfeAnteriorRef: chaveAnterior || undefined,
            numeroNfeAnteriorRef: numeroAnterior || undefined,
            historicoTrocaId: ultimoEventoTroca.id,
        };
    }
    return {
        itensParaEmitir: pedido.itens,
        ehNotaComplementarTroca: false,
        historicoTrocaId: ultimoEventoTroca.id,
    };
}
async function trocarCodePorToken(code) {
    const params = new URLSearchParams();
    params.append('grant_type', 'authorization_code');
    params.append('code', code);
    const response = await axios_1.default.post(`${BLING_API_URL}/oauth/token`, params, {
        headers: {
            Authorization: getBasicAuthHeader(),
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
        },
    });
    const { access_token, refresh_token, expires_in } = response.data;
    const expiresAt = new Date(Date.now() + (Number(expires_in || 21600) - 300) * 1000);
    await prisma_1.prisma.blingToken.upsert({
        where: { id: 1 },
        update: {
            accessToken: access_token,
            refreshToken: refresh_token,
            expiresAt,
        },
        create: {
            id: 1,
            accessToken: access_token,
            refreshToken: refresh_token,
            expiresAt,
        },
    });
    return { access_token, expiresAt };
}
async function getValidBlingToken() {
    const tokenRecord = await prisma_1.prisma.blingToken.findUnique({
        where: { id: 1 },
    });
    if (!tokenRecord) {
        throw new Error('Bling não autorizado. Acesse o link de convite do app para gerar o token inicial.');
    }
    if (new Date() < tokenRecord.expiresAt) {
        return tokenRecord.accessToken;
    }
    if (refreshPromise) {
        return refreshPromise;
    }
    refreshPromise = (async () => {
        try {
            const params = new URLSearchParams();
            params.append('grant_type', 'refresh_token');
            params.append('refresh_token', tokenRecord.refreshToken);
            const response = await axios_1.default.post(`${BLING_API_URL}/oauth/token`, params, {
                headers: {
                    Authorization: getBasicAuthHeader(),
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json',
                },
            });
            const { access_token, refresh_token, expires_in } = response.data;
            const expiresAt = new Date(Date.now() + (Number(expires_in || 21600) - 300) * 1000);
            await prisma_1.prisma.blingToken.update({
                where: { id: 1 },
                data: {
                    accessToken: access_token,
                    refreshToken: refresh_token,
                    expiresAt,
                },
            });
            return access_token;
        }
        finally {
            refreshPromise = null;
        }
    })();
    return refreshPromise;
}
function extrairDataAutorizacaoBling(nfeData) {
    const raw = nfeData?.dataAutorizacao ||
        nfeData?.dataEmissao ||
        nfeData?.dataOperacao ||
        null;
    if (!raw)
        return null;
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}
async function sincronizarNfeNoPedido(pedidoId, blingNfeId) {
    const token = await getValidBlingToken();
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
    };
    const pedidoAtual = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
        select: {
            nfeDataAutorizacao: true,
            chaveAcessoNfe: true,
        },
    });
    const detailRes = await executarComRetryBling(() => axios_1.default.get(`${BLING_API_URL}/nfe/${blingNfeId}`, { headers }));
    const nfeData = detailRes.data?.data;
    const xmlUrl = nfeData?.linkXml || nfeData?.xml || null;
    let nfeStatus = 'PROCESSANDO';
    if (nfeData?.situacao === 6 || nfeData?.situacao === 'CANCELADA') {
        nfeStatus = 'CANCELADA';
    }
    else if (nfeData?.chaveAcesso) {
        nfeStatus = 'AUTORIZADA';
    }
    else if (nfeData?.situacao === 7 || nfeData?.situacao === 'REJEITADA') {
        nfeStatus = 'REJEITADA';
    }
    const chaveAutorizada = nfeStatus === 'CANCELADA' ? null : (nfeData?.chaveAcesso || null);
    const dataAutorizacaoFinal = nfeStatus === 'AUTORIZADA' && chaveAutorizada
        ? pedidoAtual?.nfeDataAutorizacao ||
            extrairDataAutorizacaoBling(nfeData) ||
            new Date()
        : nfeStatus === 'CANCELADA'
            ? null
            : (pedidoAtual?.nfeDataAutorizacao ?? null);
    const atualizado = await prisma_1.prisma.pedido.update({
        where: { id: pedidoId },
        data: {
            blingNfeId: BigInt(blingNfeId),
            nfeNumero: nfeData?.numero ? String(nfeData.numero) : null,
            nfeSerie: nfeData?.serie ? String(nfeData.serie) : null,
            chaveAcessoNfe: chaveAutorizada,
            nfeDataAutorizacao: dataAutorizacaoFinal,
            nfeLinkDanfe: nfeStatus === 'CANCELADA' ? null : (nfeData?.linkDanfe || null),
            nfeLinkXml: nfeStatus === 'CANCELADA' ? null : xmlUrl,
            nfeStatus,
            nfeErroMensagem: nfeStatus === 'AUTORIZADA' || nfeStatus === 'CANCELADA'
                ? null
                : nfeData?.motivoRejeicao || nfeData?.mensagem || null,
        },
    });
    emitirEventoSocketNotaFiscal(atualizado);
    return atualizado;
}
async function cancelarNfeNoBling(pedidoId, _motivo) {
    const pedido = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
    });
    if (!pedido || !pedido.blingNfeId) {
        return pedido;
    }
    try {
        const sincronizado = await sincronizarNfeNoPedido(pedido.id, pedido.blingNfeId);
        if (sincronizado.nfeStatus === 'CANCELADA') {
            return sincronizado;
        }
    }
    catch {
        // Segue para orientar o cancelamento manual no painel da Bling
    }
    const notaLabel = pedido.nfeNumero ? `#${pedido.nfeNumero}` : `ID ${pedido.blingNfeId}`;
    throw new Error(`A API da Bling não possui endpoint automático para cancelar NF-e de produtos. Cancele a NF-e ${notaLabel} diretamente na Bling em "Vendas > Notas fiscais de saída" (com justificativa de 15+ caracteres) e depois clique em "Sincronizar" neste pedido.`);
}
async function resetarNfeParaNovaEmissao(pedidoId) {
    const atualizado = await prisma_1.prisma.pedido.update({
        where: { id: pedidoId },
        data: {
            blingNfeId: null,
            nfeNumero: null,
            nfeSerie: null,
            chaveAcessoNfe: null,
            nfeDataAutorizacao: null,
            nfeLinkDanfe: null,
            nfeLinkXml: null,
            nfeStatus: null,
            nfeErroMensagem: null,
        },
    });
    emitirEventoSocketNotaFiscal(atualizado);
    return atualizado;
}
async function gerarNfeDevolucaoNoBling(pedidoId, params) {
    const pedido = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: {
            endereco: true,
            enderecoFiscal: true,
            itens: {
                include: {
                    produto: true,
                    tamanho: true,
                    cor: true,
                },
            },
        },
    });
    if (!pedido) {
        throw new Error('Pedido não encontrado para gerar NF-e de devolução na Bling.');
    }
    const end = pedido.enderecoFiscal || pedido.endereco;
    if (!end) {
        throw new Error('Endereço do pedido ausente para gerar NF-e de devolução.');
    }
    let chaveReferencia = pedido.chaveAcessoNfe ? String(pedido.chaveAcessoNfe).trim() : '';
    let numeroNfeReferencia = pedido.nfeNumero ? String(pedido.nfeNumero).trim() : '';
    if (!chaveReferencia || !numeroNfeReferencia) {
        const ultimoHistoricoComNfe = await prisma_1.prisma.pedidoHistorico.findFirst({
            where: {
                pedidoId: pedido.id,
                OR: [{ chaveAcessoNfe: { not: null } }, { nfeNumero: { not: null } }],
            },
            orderBy: { createdAt: 'desc' },
        });
        if (!chaveReferencia && ultimoHistoricoComNfe?.chaveAcessoNfe) {
            chaveReferencia = String(ultimoHistoricoComNfe.chaveAcessoNfe).trim();
        }
        if (!numeroNfeReferencia && ultimoHistoricoComNfe?.nfeNumero) {
            numeroNfeReferencia = String(ultimoHistoricoComNfe.nfeNumero).trim();
        }
    }
    const itensOrigemMap = new Map();
    for (const it of pedido.itens || []) {
        itensOrigemMap.set(it.id, it);
    }
    const itensDevolucaoPayload = (params.itens || [])
        .filter((i) => Number(i.quantidade || 0) > 0)
        .map((i) => {
        const origemItem = itensOrigemMap.get(i.itemId);
        const ncmLimpo = (0, documento_1.limparDocumento)(origemItem?.produto?.ncm);
        const nomeItem = i.nomeProduto || origemItem?.nomeProduto || 'Produto';
        const qtdNum = Number(i.quantidade || 0);
        const valorNum = Number(i.precoUnitario ?? origemItem?.precoUnitario ?? 0);
        return {
            codigo: String(i.produtoId || origemItem?.produtoId || i.itemId).slice(0, 20),
            descricao: String(nomeItem).slice(0, 120),
            unidade: 'UN',
            quantidade: qtdNum,
            valor: Number.isFinite(valorNum) ? valorNum : 0,
            tipo: 'P',
            origem: Number(origemItem?.produto?.origem ?? 0),
            classificacaoFiscal: ncmLimpo.length === 8 ? ncmLimpo : '61112000',
            informacoesAdicionais: `Devolução (${params.tipo.toLowerCase()}) ref. pedido #${pedido.numeroPedido || pedido.id.slice(0, 8)}. Motivo: ${params.motivo}`.slice(0, 250),
        };
    });
    if (itensDevolucaoPayload.length === 0) {
        throw new Error('Nenhum item devolvido informado para gerar a NF-e de devolução.');
    }
    const token = await getValidBlingToken();
    const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
    };
    const contatoPayload = montarContatoBling(pedido, end);
    const refPedido = pedido.numeroPedido || pedido.id.slice(0, 8);
    const nfeDevolucaoPayload = {
        tipo: 0,
        finalidade: 4,
        numeroPedidoLoja: `${refPedido}-DEV-${params.tipo === 'TOTAL' ? 'TOT' : 'PARC'}`,
        dataOperacao: new Date().toISOString().replace('T', ' ').slice(0, 19),
        ...(BLING_NATUREZA_DEVOLUCAO_ID
            ? { naturezaOperacao: { id: BLING_NATUREZA_DEVOLUCAO_ID } }
            : {}),
        contato: contatoPayload,
        itens: itensDevolucaoPayload,
        ...(chaveReferencia
            ? {
                notasReferenciadas: [{ chaveAcesso: chaveReferencia }],
            }
            : {}),
        observacoes: `Devolução ${params.tipo === 'TOTAL' ? 'total' : 'parcial'} do pedido #${refPedido}${numeroNfeReferencia ? ` (NF-e #${numeroNfeReferencia})` : ''}. Motivo: ${params.motivo}`.slice(0, 300),
    };
    const createRes = await executarComRetryBling(() => axios_1.default.post(`${BLING_API_URL}/nfe`, nfeDevolucaoPayload, { headers }));
    const devolucaoId = createRes.data?.data?.id;
    if (devolucaoId) {
        await sleep(400);
        await executarComRetryBling(() => axios_1.default.post(`${BLING_API_URL}/nfe/${devolucaoId}/enviar`, {}, { headers }));
    }
    return {
        devolucaoId: devolucaoId ? String(devolucaoId) : null,
        tipo: params.tipo,
    };
}
async function enfileirarNfeDoPedido(pedidoId) {
    const pedido = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
        select: {
            id: true,
            userId: true,
            numeroPedido: true,
            nfeStatus: true,
            chaveAcessoNfe: true,
            blingNfeId: true,
            nfeNumero: true,
            nfeSerie: true,
            nfeDataAutorizacao: true,
            nfeLinkDanfe: true,
            nfeLinkXml: true,
            nfeErroMensagem: true,
        },
    });
    if (!pedido) {
        throw new Error(`Pedido ${pedidoId} não encontrado.`);
    }
    if (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe) {
        return { jaEmitida: true, enfileirada: false, pedido };
    }
    if (pedido.nfeStatus === 'FILA' || pedido.nfeStatus === 'PROCESSANDO') {
        return { jaEmitida: false, enfileirada: false, pedido };
    }
    const limparIdAntigo = pedido.nfeStatus === 'CANCELADA' ||
        pedido.nfeStatus === 'PENDENTE_NOVA_EMISSAO_TROCA';
    const atualizado = await prisma_1.prisma.pedido.update({
        where: { id: pedidoId },
        data: {
            ...(limparIdAntigo
                ? {
                    blingNfeId: null,
                    nfeNumero: null,
                    nfeSerie: null,
                    chaveAcessoNfe: null,
                    nfeDataAutorizacao: null,
                    nfeLinkDanfe: null,
                    nfeLinkXml: null,
                }
                : {}),
            nfeStatus: 'FILA',
            nfeErroMensagem: null,
        },
    });
    emitirEventoSocketNotaFiscal(atualizado);
    void (0, nfeFilaWorker_1.processarFilaNfe)();
    return { jaEmitida: false, enfileirada: true, pedido: atualizado };
}
async function enfileirarNfeEmLote(pedidoIds) {
    const unicos = Array.from(new Set(pedidoIds.filter(Boolean)));
    if (unicos.length === 0)
        return { totalEnfileirados: 0 };
    const result = await prisma_1.prisma.pedido.updateMany({
        where: {
            id: { in: unicos },
            AND: [
                {
                    NOT: {
                        AND: [
                            { nfeStatus: 'AUTORIZADA' },
                            { chaveAcessoNfe: { not: null } },
                        ],
                    },
                },
                {
                    nfeStatus: {
                        notIn: ['FILA', 'PROCESSANDO'],
                    },
                },
            ],
        },
        data: {
            nfeStatus: 'FILA',
            nfeErroMensagem: null,
        },
    });
    const pedidosNaFila = await prisma_1.prisma.pedido.findMany({
        where: {
            id: { in: unicos },
            nfeStatus: 'FILA',
        },
    });
    for (const p of pedidosNaFila) {
        emitirEventoSocketNotaFiscal(p);
    }
    if (result.count > 0) {
        void (0, nfeFilaWorker_1.processarFilaNfe)();
    }
    return { totalEnfileirados: result.count };
}
async function emitirNfeDoPedido(pedidoId) {
    const pedido = await prisma_1.prisma.pedido.findUnique({
        where: { id: pedidoId },
        include: {
            endereco: true,
            enderecoFiscal: true,
            itens: {
                include: {
                    produto: true,
                    tamanho: true,
                    cor: true,
                },
            },
        },
    });
    if (!pedido) {
        throw new Error(`Pedido ${pedidoId} não encontrado.`);
    }
    if (pedido.nfeStatus === 'AUTORIZADA' && pedido.chaveAcessoNfe) {
        return {
            jaEmitida: true,
            pedido,
        };
    }
    const resolucaoItens = await resolverItensParaEmissaoNfe(pedido);
    const temHistoricoTroca = Boolean(resolucaoItens.ehNotaComplementarTroca || resolucaoItens.historicoTrocaId);
    const erroPreRequisito = validarPreRequisitosFiscais(pedido, {
        permitirPosEntregaTroca: temHistoricoTroca,
    });
    if (erroPreRequisito) {
        throw new Error(erroPreRequisito);
    }
    const token = await getValidBlingToken();
    const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
    };
    let blingNfeId = pedido.nfeStatus === 'CANCELADA' ||
        pedido.nfeStatus === 'PENDENTE_NOVA_EMISSAO_TROCA'
        ? null
        : pedido.blingNfeId;
    if (!blingNfeId) {
        const end = (pedido.enderecoFiscal || pedido.endereco);
        const documento = (0, documento_1.limparDocumento)(pedido.clienteCpf);
        const ieLimpa = (0, documento_1.limparDocumento)(pedido.clienteInscricaoEstadual);
        const isPJ = pedido.tipoFaturamento === 'PJ' || documento.length === 14;
        const indicadorIE = isPJ ? mapIndicadorIE(pedido.clienteIndicadorIE) : 9;
        const isPjContribuinte = isPJ && indicadorIE === 1 && Boolean(ieLimpa);
        let naturezaOperacaoId = BLING_NATUREZA_NAO_CONTRIBUINTE_ID;
        if (isPjContribuinte) {
            naturezaOperacaoId = BLING_NATUREZA_PJ_CONTRIBUINTE_ID;
        }
        else if (isPJ && indicadorIE === 2) {
            naturezaOperacaoId = BLING_NATUREZA_PJ_ISENTO_ID;
        }
        const contatoPayload = montarContatoBling(pedido, end);
        let somaItens = 0;
        const itensPayload = resolucaoItens.itensParaEmitir.map((item) => {
            const partesVariacao = [];
            if (item.cor?.nome)
                partesVariacao.push(`Cor: ${item.cor.nome}`);
            if (item.tamanho?.nome)
                partesVariacao.push(`Tam: ${item.tamanho.nome}`);
            const detalhesTexto = partesVariacao.join(' | ');
            const descricaoItem = detalhesTexto
                ? `${item.nomeProduto} - ${detalhesTexto}`
                : item.nomeProduto;
            const ncmItem = (0, documento_1.limparDocumento)(item.produto?.ncm);
            const qtdItem = Number(item.quantidade);
            const precoItem = Number(item.precoUnitario);
            somaItens += qtdItem * precoItem;
            return {
                codigo: item.produtoId.slice(0, 20),
                descricao: descricaoItem.slice(0, 120),
                unidade: 'UN',
                quantidade: qtdItem,
                valor: precoItem,
                tipo: 'P',
                origem: Number(item.produto?.origem ?? 0),
                classificacaoFiscal: ncmItem.length === 8 ? ncmItem : '61112000',
                ...(detalhesTexto ? { informacoesAdicionais: detalhesTexto } : {}),
            };
        });
        const refBasePedido = String(pedido.numeroPedido || pedido.id.slice(0, 8));
        const numeroPedidoLojaFinal = resolucaoItens.ehNotaComplementarTroca
            ? `${refBasePedido}-TR-${String(resolucaoItens.historicoTrocaId || Date.now()).slice(0, 6)}`
            : refBasePedido;
        const freteNum = resolucaoItens.ehNotaComplementarTroca
            ? 0
            : Number(pedido.valorFrete || 0);
        const totalNum = Number(pedido.valorTotal || 0);
        const descontoCalculado = resolucaoItens.ehNotaComplementarTroca
            ? 0
            : Math.max(0, Number((somaItens + freteNum - totalNum).toFixed(2)));
        const obsTroca = resolucaoItens.ehNotaComplementarTroca
            ? `Saída referente à troca do pedido #${refBasePedido}${resolucaoItens.numeroNfeAnteriorRef
                ? ` (NF-e original #${resolucaoItens.numeroNfeAnteriorRef})`
                : ''}.`
            : undefined;
        const nfePayload = {
            tipo: 1,
            numeroPedidoLoja: numeroPedidoLojaFinal,
            dataOperacao: new Date().toISOString().replace('T', ' ').slice(0, 19),
            finalidade: 1,
            ...(naturezaOperacaoId
                ? { naturezaOperacao: { id: naturezaOperacaoId } }
                : {}),
            contato: contatoPayload,
            itens: itensPayload,
            ...(resolucaoItens.chaveNfeAnteriorRef
                ? {
                    notasReferenciadas: [{ chaveAcesso: resolucaoItens.chaveNfeAnteriorRef }],
                }
                : {}),
            ...(obsTroca ? { observacoes: obsTroca.slice(0, 300) } : {}),
            transporte: {
                fretePorConta: 0,
                frete: freteNum,
                volumes: [
                    {
                        quantidade: 1,
                        especie: 'CAIXA',
                        pesoBruto: Number(pedido.pesoTotal ?? 0.3),
                        pesoLiquido: Number(pedido.pesoTotal ?? 0.3),
                    },
                ],
            },
            ...(descontoCalculado > 0 ? { desconto: descontoCalculado } : {}),
        };
        const createRes = await executarComRetryBling(() => axios_1.default.post(`${BLING_API_URL}/nfe`, nfePayload, { headers }));
        const novoId = createRes.data?.data?.id;
        if (!novoId) {
            throw new Error('Bling não retornou o ID da NF-e criada.');
        }
        blingNfeId = BigInt(novoId);
        const emProcessamento = await prisma_1.prisma.pedido.update({
            where: { id: pedido.id },
            data: {
                blingNfeId,
                nfeStatus: 'PROCESSANDO',
                nfeErroMensagem: null,
            },
        });
        emitirEventoSocketNotaFiscal(emProcessamento);
    }
    await sleep(400);
    await executarComRetryBling(() => axios_1.default.post(`${BLING_API_URL}/nfe/${blingNfeId}/enviar`, {}, { headers }));
    await sleep(600);
    const pedidoAtualizado = await sincronizarNfeNoPedido(pedido.id, blingNfeId);
    return {
        jaEmitida: false,
        pedido: pedidoAtualizado,
    };
}
