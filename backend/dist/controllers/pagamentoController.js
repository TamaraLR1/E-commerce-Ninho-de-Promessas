"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pagamentoController = void 0;
const mercadopago_1 = require("mercadopago");
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const documento_1 = require("../utils/documento");
const blingService_1 = require("../services/blingService");
function obterMpAccessToken() {
    const token = String(process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    if (!token) {
        throw new Error('MERCADOPAGO_ACCESS_TOKEN não configurado nas variáveis de ambiente.');
    }
    return token;
}
const mpAccessToken = obterMpAccessToken();
const client = new mercadopago_1.MercadoPagoConfig({ accessToken: mpAccessToken });
const paymentClient = new mercadopago_1.Payment(client);
const BACKEND_URL = (process.env.BACKEND_URL ||
    process.env.API_URL ||
    `http://localhost:${Number(process.env.PORT) || 3333}`).replace(/\/+$/, '');
function montarSnapshotPedido(pedido) {
    if (!pedido)
        return null;
    return {
        status: pedido.status,
        subtotal: Number(pedido.subtotal ?? 0),
        valorFrete: Number(pedido.valorFrete ?? pedido.freteValor ?? 0),
        valorTotal: Number(pedido.valorTotal ?? pedido.total ?? 0),
        metodoPagamento: pedido.metodoPagamento || null,
        mpPaymentId: pedido.mpPaymentId || null,
        mpRefundId: pedido.mpRefundId || null,
        codigoRastreio: pedido.codigoRastreio || null,
        nfe: {
            blingNfeId: pedido.blingNfeId !== null && pedido.blingNfeId !== undefined
                ? String(pedido.blingNfeId)
                : null,
            nfeNumero: pedido.nfeNumero || null,
            nfeSerie: pedido.nfeSerie || null,
            chaveAcessoNfe: pedido.chaveAcessoNfe || null,
            nfeStatus: pedido.nfeStatus || null,
            nfeDataAutorizacao: pedido.nfeDataAutorizacao || null,
            nfeLinkDanfe: pedido.nfeLinkDanfe || null,
            nfeLinkXml: pedido.nfeLinkXml || null,
        },
        itens: (pedido.itens || []).map((item) => ({
            itemPedidoId: item.id,
            produtoId: item.produtoId || item.produto?.id || null,
            nomeProduto: item.produto?.nome || item.nomeProduto || 'Produto',
            corId: item.corId || item.cor?.id || null,
            corNome: item.cor?.nome || item.corNome || null,
            tamanhoId: item.tamanhoId || item.tamanho?.id || null,
            tamanhoNome: item.tamanho?.nome || item.tamanho || null,
            quantidade: Number(item.quantidade),
            precoUnitario: Number(item.precoUnitario),
        })),
    };
}
async function registrarHistoricoPedido(txOrPrisma, params) {
    const nfeRef = params.pedidoRefNfe || {};
    return txOrPrisma.pedidoHistorico.create({
        data: {
            pedidoId: params.pedidoId,
            tipo: params.tipo,
            observacao: params.observacao ? String(params.observacao).slice(0, 255) : null,
            adminId: params.adminId ?? null,
            snapshotAnterior: params.snapshotAnterior ?? undefined,
            snapshotAtual: params.snapshotAtual,
            blingNfeId: nfeRef.blingNfeId ?? null,
            nfeNumero: nfeRef.nfeNumero || null,
            chaveAcessoNfe: nfeRef.chaveAcessoNfe || null,
            nfeStatus: nfeRef.nfeStatus || null,
        },
    });
}
async function enfileirarNfeAssincrona(pedidoId, origem) {
    try {
        await (0, blingService_1.enfileirarNfeDoPedido)(pedidoId);
    }
    catch (err) {
        console.error(`[NF-e Fila ${origem}] Falha ao enfileirar pedido ${pedidoId}:`, err?.response?.data || err?.message || err);
    }
}
function validarCPF(cpf) {
    const cpfLimpo = cpf.replace(/\D/g, '');
    if (cpfLimpo.length !== 11 || /^(\d)\1{10}$/.test(cpfLimpo))
        return false;
    let soma = 0;
    let resto;
    for (let i = 1; i <= 9; i++) {
        soma += parseInt(cpfLimpo.substring(i - 1, i), 10) * (11 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    if (resto !== parseInt(cpfLimpo.substring(9, 10), 10))
        return false;
    soma = 0;
    for (let i = 1; i <= 10; i++) {
        soma += parseInt(cpfLimpo.substring(i - 1, i), 10) * (12 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    if (resto !== parseInt(cpfLimpo.substring(10, 11), 10))
        return false;
    return true;
}
function valorCaractereCnpjMp(char) {
    const code = char.charCodeAt(0);
    if (code >= 48 && code <= 57)
        return code - 48;
    if (code >= 65 && code <= 90)
        return code - 48;
    return 0;
}
function resolverDocumentoParaMercadoPago(usarPJ, cnpjAlfanumerico, cpfNumerico) {
    if (!usarPJ) {
        return {
            type: 'CPF',
            number: cpfNumerico.replace(/\D/g, '').slice(0, 11),
        };
    }
    const limpo = (0, documento_1.limparDocumento)(cnpjAlfanumerico);
    const apenasDigitos = limpo.replace(/\D/g, '');
    if (apenasDigitos.length === 14) {
        return {
            type: 'CNPJ',
            number: apenasDigitos,
        };
    }
    const expandido = limpo
        .split('')
        .map((char) => String(valorCaractereCnpjMp(char)))
        .join('');
    const base12 = expandido.padEnd(12, '0').slice(0, 12).split('').map(Number);
    const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma1 = base12.reduce((acc, n, idx) => acc + n * pesos1[idx], 0);
    const resto1 = soma1 % 11;
    const dv1 = resto1 < 2 ? 0 : 11 - resto1;
    const base13 = [...base12, dv1];
    const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma2 = base13.reduce((acc, n, idx) => acc + n * pesos2[idx], 0);
    const resto2 = soma2 % 11;
    const dv2 = resto2 < 2 ? 0 : 11 - resto2;
    return {
        type: 'CNPJ',
        number: `${base13.join('')}${dv2}`,
    };
}
function obterMensagemStatusCartao(status, statusDetail) {
    if (status === 'approved') {
        return 'Pagamento aprovado com sucesso!';
    }
    if (status === 'in_process' || status === 'pending') {
        return 'Pagamento em análise pela operadora. Avisaremos assim que houver confirmação.';
    }
    switch (statusDetail) {
        case 'cc_rejected_insufficient_amount':
            return 'Saldo ou limite insuficiente neste cartão. Tente outro cartão ou pague via Pix.';
        case 'cc_rejected_bad_filled_other':
        case 'cc_rejected_bad_filled_card_number':
        case 'cc_rejected_bad_filled_security_code':
        case 'cc_rejected_bad_filled_date':
            return 'Dados do cartão inválidos ou incorretos. Confira número, validade, CVV e documento do titular.';
        case 'cc_rejected_call_for_authorize':
            return 'A operadora do cartão exige autorização prévia. Entre em contato com o banco emissor ou use outro cartão.';
        case 'cc_rejected_card_disabled':
            return 'Cartão desabilitado para compras online. Fale com o banco emissor ou use outro meio de pagamento.';
        case 'cc_rejected_duplicated_payment':
            return 'Você já enviou um pagamento com este mesmo valor recentemente. Aguarde alguns minutos ou tente outro cartão.';
        case 'cc_rejected_high_risk':
            return 'Pagamento não autorizado por prevenção a fraude. Tente outro cartão ou utilize o Pix.';
        case 'cc_rejected_other_reason':
        default:
            return 'O cartão não autorizou a compra no momento. Tente novamente ou pague via Pix.';
    }
}
exports.pagamentoController = {
    async processarPagamento(req, res) {
        try {
            const userIdLogado = req.userId || req.user?.id || req.user?.userId;
            if (!userIdLogado) {
                return res.status(401).json({ message: 'Você precisa estar logado para finalizar a compra.' });
            }
            const user = await prisma_1.prisma.user.findUnique({
                where: { id: Number(userIdLogado) },
                include: {
                    empresa: {
                        include: { enderecoFiscal: true },
                    },
                },
            });
            if (!user) {
                return res.status(404).json({ message: 'Usuário não encontrado.' });
            }
            const { pedidoParaRefazerId, faturarParaEmpresa, tipoFaturamento: tipoFaturamentoBody, enderecoFiscalId: enderecoFiscalIdBody, clienteNome: clienteNomeBody, clienteEmail: clienteEmailBody, clienteCpf: clienteCpfBody, clienteFone: clienteFoneBody, transaction_amount, token, description, installments, payment_method_id, issuer_id, items, subtotal, descontoCupom, valorFrete, servicoFrete, prazoEntrega, endereco, } = req.body;
            if (!items || !Array.isArray(items) || items.length === 0) {
                return res.status(400).json({ message: 'O pedido deve conter pelo menos um item.' });
            }
            if (!endereco || !endereco.cep || !endereco.rua || !endereco.numero) {
                return res.status(400).json({ message: 'Endereço de entrega incompleto.' });
            }
            const desejaPJ = Boolean(faturarParaEmpresa) || tipoFaturamentoBody === 'PJ';
            const usarPJ = Boolean(desejaPJ && user.empresa);
            if (desejaPJ && !user.empresa) {
                return res.status(400).json({
                    message: 'Nenhuma empresa vinculada encontrada para faturamento em Pessoa Jurídica.',
                });
            }
            const cpfLimpo = user.cpf ? String(user.cpf).replace(/\D/g, '') : '';
            const cnpjLimpo = user.empresa?.cnpj ? (0, documento_1.limparDocumento)(user.empresa.cnpj) : '';
            if (usarPJ) {
                if (!cnpjLimpo || !(0, documento_1.validarCnpjAlfanumerico)(cnpjLimpo)) {
                    return res.status(400).json({
                        message: 'O CNPJ cadastrado na empresa é inválido. Verifique os dados da empresa para continuar.',
                    });
                }
            }
            else {
                if (!cpfLimpo || !validarCPF(cpfLimpo)) {
                    return res.status(400).json({
                        message: 'O CPF cadastrado na sua conta é inválido. Por favor, corrija o CPF em seus dados pessoais para continuar.',
                    });
                }
            }
            const nomeCompletoUser = `${user.nome || ''} ${user.sobrenome || ''}`.trim();
            const snapshotTipoFaturamento = usarPJ ? 'PJ' : 'PF';
            const snapshotClienteNome = usarPJ
                ? user.empresa.razaoSocial
                : String(clienteNomeBody || nomeCompletoUser || 'Cliente').trim();
            const snapshotClienteNomeFantasia = usarPJ ? user.empresa.nomeFantasia || null : null;
            const snapshotClienteCpf = usarPJ
                ? cnpjLimpo
                : String(clienteCpfBody || cpfLimpo || '').replace(/\D/g, '').trim();
            const snapshotClienteIndicadorIE = usarPJ ? user.empresa.indicadorIE : 'NAO_CONTRIBUINTE';
            const snapshotClienteInscricaoEstadual = usarPJ && user.empresa.indicadorIE === 'CONTRIBUINTE'
                ? user.empresa.inscricaoEstadual || null
                : null;
            const snapshotClienteEmail = String(clienteEmailBody || user.email || '').trim();
            const snapshotClienteFone = clienteFoneBody || user.telefone || null;
            let enderecoFiscalFinalId = null;
            if (enderecoFiscalIdBody) {
                enderecoFiscalFinalId = String(enderecoFiscalIdBody);
            }
            else if (usarPJ && user.empresa?.enderecoFiscalId) {
                enderecoFiscalFinalId = user.empresa.enderecoFiscalId;
            }
            const identificacaoMercadoPago = resolverDocumentoParaMercadoPago(usarPJ, cnpjLimpo, cpfLimpo);
            const subtotalCalculado = Number(items
                .reduce((acc, item) => {
                const precoUnit = Number(item.preco ?? item.precoUnitario ?? 0);
                const qtd = Number(item.quantidade ?? 0);
                return acc + precoUnit * qtd;
            }, 0)
                .toFixed(2));
            const subtotalFinal = subtotal !== undefined && subtotal !== null
                ? Number(Number(subtotal).toFixed(2))
                : subtotalCalculado;
            if (Math.abs(subtotalFinal - subtotalCalculado) > 0.02) {
                return res.status(400).json({
                    message: 'O subtotal informado não corresponde aos itens selecionados. Atualize a conferência do pedido.',
                });
            }
            const descontoNum = Number(descontoCupom || 0);
            const freteNum = Number(valorFrete || 0);
            const totalCalculado = Number((Math.max(0, subtotalFinal - descontoNum) + freteNum).toFixed(2));
            const valorCobranca = transaction_amount !== undefined && transaction_amount !== null
                ? Number(Number(transaction_amount).toFixed(2))
                : totalCalculado;
            if (Math.abs(valorCobranca - totalCalculado) > 0.02) {
                return res.status(400).json({
                    message: 'O valor total da cobrança divergiu do cálculo dos itens. Revise o pedido antes de pagar.',
                });
            }
            const isCartaoCredito = payment_method_id === 'credit_card' || (payment_method_id && payment_method_id !== 'pix');
            if (isCartaoCredito && valorCobranca < 1.0) {
                return res.status(400).json({
                    message: 'O valor mínimo para pagamentos com cartão de crédito é de R$ 1,00.',
                });
            }
            const itensIndisponiveis = [];
            const pedidoAntigoPre = pedidoParaRefazerId
                ? await prisma_1.prisma.pedido.findUnique({
                    where: { id: String(pedidoParaRefazerId) },
                    include: { itens: true },
                })
                : null;
            const reservaAntigaPorChave = new Map();
            if (pedidoAntigoPre &&
                (pedidoAntigoPre.status === 'PAGO' || pedidoAntigoPre.status === 'PENDENTE')) {
                for (const itemAntigo of pedidoAntigoPre.itens) {
                    if (itemAntigo.produtoId) {
                        const chave = `${String(itemAntigo.produtoId)}::${itemAntigo.tamanhoId ? String(itemAntigo.tamanhoId) : ''}::${itemAntigo.corId ? String(itemAntigo.corId) : ''}`;
                        reservaAntigaPorChave.set(chave, (reservaAntigaPorChave.get(chave) || 0) + Number(itemAntigo.quantidade || 0));
                    }
                }
            }
            for (const item of items) {
                if (item.produtoId) {
                    const estoqueDisponivel = await prisma_1.prisma.produtoEstoque.findFirst({
                        where: {
                            produtoId: String(item.produtoId),
                            ...(item.tamanhoId ? { tamanhoId: String(item.tamanhoId) } : {}),
                            ...(item.corId ? { corId: String(item.corId) } : {}),
                        },
                    });
                    const chave = `${String(item.produtoId)}::${item.tamanhoId ? String(item.tamanhoId) : ''}::${item.corId ? String(item.corId) : ''}`;
                    const estoqueFisico = estoqueDisponivel ? Number(estoqueDisponivel.estoque || 0) : 0;
                    const qtdEfetivaDisponivel = estoqueFisico + (reservaAntigaPorChave.get(chave) || 0);
                    const qtdSol = Number(item.quantidade || 0);
                    if (!estoqueDisponivel || qtdEfetivaDisponivel < qtdSol) {
                        itensIndisponiveis.push({
                            produtoId: String(item.produtoId),
                            nome: item.nome || 'Item',
                            quantidadeSolicitada: qtdSol,
                            quantidadeDisponivel: qtdEfetivaDisponivel,
                        });
                    }
                }
            }
            if (itensIndisponiveis.length > 0) {
                return res.status(409).json({
                    message: `Estoque insuficiente para: ${itensIndisponiveis.map((i) => i.nome).join(', ')}.`,
                    itensIndisponiveis,
                });
            }
            if (pedidoParaRefazerId && pedidoAntigoPre?.mpPaymentId) {
                try {
                    await paymentClient.cancel({ id: String(pedidoAntigoPre.mpPaymentId) });
                }
                catch (cancelErr) {
                    console.warn(`Não foi possível cancelar o pagamento anterior ${pedidoAntigoPre.mpPaymentId} no MP:`, cancelErr);
                }
            }
            const isSandbox = mpAccessToken.startsWith('TEST-');
            const payerData = {
                email: isSandbox && payment_method_id === 'pix'
                    ? 'TESTUSER312184413725449474@testuser.com'
                    : snapshotClienteEmail || user.email,
                first_name: usarPJ
                    ? snapshotClienteNome.trim().split(' ')[0]
                    : (user.nome || 'Cliente').trim(),
                last_name: usarPJ
                    ? snapshotClienteNome.trim().split(' ').slice(1).join(' ')
                    : (user.sobrenome || '').trim(),
                identification: {
                    type: identificacaoMercadoPago.type,
                    number: identificacaoMercadoPago.number,
                },
                address: {
                    zip_code: String(endereco.cep).replace(/\D/g, ''),
                    street_name: endereco.rua,
                    street_number: String(endereco.numero),
                    neighborhood: endereco.bairro,
                    city: endereco.cidade,
                    federal_unit: String(endereco.estado || '').trim().toUpperCase(),
                },
            };
            let paymentBody = {
                notification_url: `${BACKEND_URL}/api/webhooks/mercadopago`,
                ...(pedidoParaRefazerId ? { external_reference: String(pedidoParaRefazerId) } : {}),
            };
            if (payment_method_id === 'pix') {
                paymentBody = {
                    ...paymentBody,
                    transaction_amount: valorCobranca,
                    description: description || 'Compra Ninho de Promessas',
                    payment_method_id: 'pix',
                    payer: payerData,
                };
            }
            else {
                const bandeiraFinal = payment_method_id && payment_method_id !== 'credit_card'
                    ? payment_method_id
                    : 'master';
                paymentBody = {
                    ...paymentBody,
                    transaction_amount: valorCobranca,
                    token: token,
                    description: description || 'Compra Ninho de Promessas',
                    installments: Number(installments || 1),
                    payment_method_id: bandeiraFinal,
                    payer: payerData,
                };
                if (issuer_id)
                    paymentBody.issuer_id = issuer_id;
            }
            let mpResponse;
            try {
                mpResponse = await paymentClient.create({ body: paymentBody });
            }
            catch (firstErr) {
                const isTokenErr = firstErr?.causes?.some((c) => c.code === 2006 || String(c.description).includes('Card Token'));
                if (isTokenErr && paymentBody.payment_method_id && paymentBody.payment_method_id !== 'pix') {
                    delete paymentBody.payment_method_id;
                    mpResponse = await paymentClient.create({ body: paymentBody });
                }
                else {
                    throw firstErr;
                }
            }
            const mpStatusDetail = String(mpResponse.status_detail || '');
            const mensagemPagamento = obterMensagemStatusCartao(mpResponse.status, mpStatusDetail);
            let statusPedido = 'PENDENTE';
            if (mpResponse.status === 'approved') {
                statusPedido = 'PAGO';
            }
            else if (mpResponse.status === 'rejected') {
                statusPedido = 'RECUSADO';
            }
            else {
                statusPedido = 'PENDENTE';
            }
            const observacaoHistorico = statusPedido === 'RECUSADO'
                ? `Pagamento recusado pelo Mercado Pago (${mpStatusDetail || 'sem detalhe'}).`
                : pedidoParaRefazerId
                    ? 'Tentativa de pagamento refeita. Status reativado para PENDENTE e estoque reservado novamente.'
                    : 'Pedido criado. Estoque reservado temporariamente.';
            const resultado = await prisma_1.prisma.$transaction(async (tx) => {
                let snapshotAnteriorRefazer = null;
                if (pedidoParaRefazerId) {
                    const pedidoAntigo = await tx.pedido.findUnique({
                        where: { id: String(pedidoParaRefazerId) },
                        include: {
                            itens: {
                                include: {
                                    cor: true,
                                    tamanho: true,
                                    produto: true,
                                },
                            },
                        },
                    });
                    if (pedidoAntigo) {
                        snapshotAnteriorRefazer = montarSnapshotPedido(pedidoAntigo);
                        if (pedidoAntigo.status === 'PAGO' || pedidoAntigo.status === 'PENDENTE') {
                            for (const itemAntigo of pedidoAntigo.itens) {
                                if (itemAntigo.produtoId) {
                                    await tx.produtoEstoque.updateMany({
                                        where: {
                                            produtoId: itemAntigo.produtoId,
                                            ...(itemAntigo.tamanhoId ? { tamanhoId: itemAntigo.tamanhoId } : {}),
                                            ...(itemAntigo.corId ? { corId: itemAntigo.corId } : {}),
                                        },
                                        data: { estoque: { increment: itemAntigo.quantidade } },
                                    });
                                }
                            }
                        }
                        await tx.itemPedido.deleteMany({
                            where: { pedidoId: String(pedidoParaRefazerId) },
                        });
                    }
                }
                if (statusPedido !== 'RECUSADO') {
                    for (const item of items) {
                        if (item.produtoId) {
                            const qtdSol = Number(item.quantidade || 0);
                            const atualizadoEstoque = await tx.produtoEstoque.updateMany({
                                where: {
                                    produtoId: String(item.produtoId),
                                    ...(item.tamanhoId ? { tamanhoId: String(item.tamanhoId) } : {}),
                                    ...(item.corId ? { corId: String(item.corId) } : {}),
                                    estoque: { gte: qtdSol },
                                },
                                data: { estoque: { decrement: qtdSol } },
                            });
                            if (atualizadoEstoque.count === 0) {
                                throw new Error(`Estoque insuficiente para o produto: ${item.nome || 'Item'}`);
                            }
                        }
                    }
                }
                const expiraEm = new Date();
                if (payment_method_id === 'pix') {
                    expiraEm.setMinutes(expiraEm.getMinutes() + 15);
                }
                else {
                    expiraEm.setHours(expiraEm.getHours() + 48);
                }
                const ibgeRecebido = endereco.codigoIbge || endereco.codigo_ibge;
                const ibgeLimpo = ibgeRecebido ? String(ibgeRecebido).replace(/\D/g, '') : '';
                const novoEndereco = await tx.endereco.create({
                    data: {
                        tipo: 'ENTREGA',
                        cep: String(endereco.cep).replace(/\D/g, ''),
                        rua: endereco.logradouro || endereco.rua,
                        numero: String(endereco.numero),
                        complemento: endereco.complemento || null,
                        bairro: endereco.bairro,
                        cidade: endereco.cidade,
                        estado: String(endereco.estado || '').trim().toUpperCase(),
                        ...(ibgeLimpo.length === 7 ? { codigoIbge: ibgeLimpo } : {}),
                        destinatario: endereco.destinatario || snapshotClienteNome,
                        userId: user.id,
                    },
                });
                let pedidoFinal;
                const dadosPayloadPedido = {
                    status: statusPedido,
                    subtotal: subtotalFinal,
                    valorFrete: freteNum,
                    valorTotal: valorCobranca,
                    servicoFrete: servicoFrete || 'Padrão',
                    prazoEntrega: prazoEntrega || null,
                    metodoPagamento: payment_method_id === 'pix' ? 'pix' : 'credit_card',
                    mpPaymentId: String(mpResponse.id),
                    expiraEm: statusPedido === 'PAGO' ? null : expiraEm,
                    createdAt: new Date(),
                    enderecoId: novoEndereco.id,
                    ...(enderecoFiscalFinalId ? { enderecoFiscalId: enderecoFiscalFinalId } : {}),
                    tipoFaturamento: snapshotTipoFaturamento,
                    clienteNome: snapshotClienteNome,
                    clienteNomeFantasia: snapshotClienteNomeFantasia,
                    clienteEmail: snapshotClienteEmail,
                    clienteCpf: snapshotClienteCpf,
                    clienteIndicadorIE: snapshotClienteIndicadorIE,
                    clienteInscricaoEstadual: snapshotClienteInscricaoEstadual,
                    clienteFone: snapshotClienteFone,
                    itens: {
                        create: items.map((item) => ({
                            produtoId: String(item.produtoId),
                            tamanhoId: item.tamanhoId ? String(item.tamanhoId) : null,
                            corId: item.corId ? String(item.corId) : null,
                            nomeProduto: item.nome || 'Produto',
                            precoUnitario: Number(item.preco ?? item.precoUnitario ?? 0),
                            quantidade: Number(item.quantidade),
                        })),
                    },
                };
                const includeCompletoPedido = {
                    itens: {
                        include: {
                            cor: true,
                            tamanho: true,
                            produto: true,
                        },
                    },
                    endereco: true,
                    enderecoFiscal: true,
                    historicoStatus: true,
                };
                if (pedidoParaRefazerId) {
                    pedidoFinal = await tx.pedido.update({
                        where: { id: String(pedidoParaRefazerId) },
                        data: {
                            ...dadosPayloadPedido,
                            historicoStatus: {
                                create: {
                                    status: statusPedido,
                                    observacao: observacaoHistorico,
                                },
                            },
                        },
                        include: includeCompletoPedido,
                    });
                }
                else {
                    pedidoFinal = await tx.pedido.create({
                        data: {
                            ...dadosPayloadPedido,
                            userId: user.id,
                            historicoStatus: {
                                create: {
                                    status: statusPedido,
                                    observacao: observacaoHistorico,
                                },
                            },
                        },
                        include: includeCompletoPedido,
                    });
                }
                await registrarHistoricoPedido(tx, {
                    pedidoId: pedidoFinal.id,
                    tipo: pedidoParaRefazerId ? 'ATUALIZACAO' : 'CRIACAO',
                    observacao: observacaoHistorico,
                    snapshotAnterior: snapshotAnteriorRefazer,
                    snapshotAtual: montarSnapshotPedido(pedidoFinal),
                    pedidoRefNfe: pedidoFinal,
                });
                return pedidoFinal;
            });
            if (resultado.status === 'PAGO') {
                await enfileirarNfeAssincrona(resultado.id, 'pagamento-imediato');
            }
            const io = (0, socket_1.getIO)();
            if (io) {
                io.emit(pedidoParaRefazerId ? 'pedidoAtualizado' : 'novoPedido', resultado);
            }
            return res.status(201).json({
                success: true,
                sucesso: true,
                pedido: resultado,
                mpStatus: mpResponse.status,
                statusDetail: mpStatusDetail,
                mensagemPagamento,
                qrCode: mpResponse.point_of_interaction?.transaction_data?.qr_code,
                qrCodeBase64: mpResponse.point_of_interaction?.transaction_data?.qr_code_base64,
            });
        }
        catch (error) {
            console.error('Erro detalhado ao processar pagamento:', error?.response?.data || error?.message || error);
            const msg = String(error?.message || '');
            const isBusinessError = msg.includes('Estoque insuficiente') || msg.includes('MERCADOPAGO_ACCESS_TOKEN');
            return res.status(isBusinessError ? 400 : 500).json({
                message: error.message || 'Erro interno ao processar o pagamento e salvar o pedido.',
            });
        }
    },
    async webhookMercadoPago(req, res) {
        try {
            const paymentId = req.body?.data?.id ||
                req.body?.id ||
                req.query?.id ||
                req.query['data.id'];
            const topic = req.body?.type || req.body?.action || req.query?.topic;
            res.status(200).send('OK');
            if ((topic === 'payment' || topic === 'payment.updated' || !topic) && paymentId) {
                const mpPaymentId = String(paymentId);
                const paymentInfo = await paymentClient.get({ id: mpPaymentId });
                const externalRef = paymentInfo?.external_reference
                    ? String(paymentInfo.external_reference)
                    : null;
                let pedidoExistente = await prisma_1.prisma.pedido.findFirst({
                    where: { mpPaymentId },
                    include: {
                        itens: {
                            include: {
                                cor: true,
                                tamanho: true,
                                produto: true,
                            },
                        },
                    },
                });
                if (!pedidoExistente && externalRef) {
                    pedidoExistente = await prisma_1.prisma.pedido.findUnique({
                        where: { id: externalRef },
                        include: {
                            itens: {
                                include: {
                                    cor: true,
                                    tamanho: true,
                                    produto: true,
                                },
                            },
                        },
                    });
                }
                if (!pedidoExistente)
                    return;
                const valorEstornadoMp = Number(paymentInfo?.transaction_amount_refunded || 0);
                const jaTeveEstornoOuCancelamentoAdmin = Boolean(pedidoExistente.mpRefundId ||
                    pedidoExistente.motivoCancelamento ||
                    valorEstornadoMp > 0 ||
                    String(pedidoExistente.status) === 'ESTORNO_PARCIAL');
                if (jaTeveEstornoOuCancelamentoAdmin) {
                    return;
                }
                const snapshotAnteriorWebhook = montarSnapshotPedido(pedidoExistente);
                if (pedidoExistente.status === 'CANCELADO' && paymentInfo.status === 'approved') {
                    let marcouTardio = false;
                    const obsTardio = `Pagamento ${mpPaymentId} aprovado no Mercado Pago após expiração/cancelamento do pedido.`;
                    await prisma_1.prisma.$transaction(async (tx) => {
                        const atualizado = await tx.pedido.updateMany({
                            where: {
                                id: pedidoExistente.id,
                                status: 'CANCELADO',
                                mpRefundId: null,
                            },
                            data: {
                                status: 'PAGO_APOS_EXPIRACAO',
                                mpPaymentId,
                                expiraEm: null,
                            },
                        });
                        if (atualizado.count > 0) {
                            marcouTardio = true;
                            await tx.historicoStatusPedido.create({
                                data: {
                                    pedidoId: pedidoExistente.id,
                                    status: 'PAGO_APOS_EXPIRACAO',
                                    observacao: `${obsTardio} Aguardando conferência de estoque e decisão da administradora (não emitir NF-e automaticamente).`,
                                },
                            });
                            const pedidoPos = await tx.pedido.findUnique({
                                where: { id: pedidoExistente.id },
                                include: {
                                    itens: { include: { cor: true, tamanho: true, produto: true } },
                                },
                            });
                            if (pedidoPos) {
                                await registrarHistoricoPedido(tx, {
                                    pedidoId: pedidoPos.id,
                                    tipo: 'ATUALIZACAO',
                                    observacao: obsTardio,
                                    snapshotAnterior: snapshotAnteriorWebhook,
                                    snapshotAtual: montarSnapshotPedido(pedidoPos),
                                    pedidoRefNfe: pedidoPos,
                                });
                            }
                        }
                    });
                    if (marcouTardio) {
                        const io = (0, socket_1.getIO)();
                        if (io) {
                            const payloadTardio = {
                                id: pedidoExistente.id,
                                numeroPedido: pedidoExistente.numeroPedido,
                                status: 'PAGO_APOS_EXPIRACAO',
                                mpPaymentId,
                            };
                            io.emit('alertaPagamentoTardio', payloadTardio);
                            io.emit('pedidoAtualizado', payloadTardio);
                        }
                    }
                    return;
                }
                if (paymentInfo.status === 'approved' && pedidoExistente.status === 'PENDENTE') {
                    let foiAprovado = false;
                    const obsAprovado = 'Pagamento aprovado via Webhook do Mercado Pago.';
                    await prisma_1.prisma.$transaction(async (tx) => {
                        const atualizado = await tx.pedido.updateMany({
                            where: {
                                id: pedidoExistente.id,
                                status: 'PENDENTE',
                            },
                            data: {
                                status: 'PAGO',
                                mpPaymentId,
                                expiraEm: null,
                            },
                        });
                        if (atualizado.count > 0) {
                            foiAprovado = true;
                            await tx.historicoStatusPedido.create({
                                data: {
                                    pedidoId: pedidoExistente.id,
                                    status: 'PAGO',
                                    observacao: obsAprovado,
                                },
                            });
                            const pedidoPos = await tx.pedido.findUnique({
                                where: { id: pedidoExistente.id },
                                include: {
                                    itens: { include: { cor: true, tamanho: true, produto: true } },
                                },
                            });
                            if (pedidoPos) {
                                await registrarHistoricoPedido(tx, {
                                    pedidoId: pedidoPos.id,
                                    tipo: 'ATUALIZACAO',
                                    observacao: obsAprovado,
                                    snapshotAnterior: snapshotAnteriorWebhook,
                                    snapshotAtual: montarSnapshotPedido(pedidoPos),
                                    pedidoRefNfe: pedidoPos,
                                });
                            }
                        }
                    });
                    if (foiAprovado) {
                        await enfileirarNfeAssincrona(pedidoExistente.id, 'webhook-mp');
                        const io = (0, socket_1.getIO)();
                        if (io) {
                            if (pedidoExistente.userId) {
                                io.to(`usuario_${pedidoExistente.userId}`).emit('pedidoAtualizado', {
                                    id: pedidoExistente.id,
                                    status: 'PAGO',
                                });
                            }
                            io.emit('pedidoAtualizado', { id: pedidoExistente.id, status: 'PAGO' });
                        }
                    }
                }
                else if (['rejected', 'cancelled'].includes(String(paymentInfo.status)) &&
                    pedidoExistente.status === 'PENDENTE') {
                    const novoStatus = 'RECUSADO';
                    let foiRecusado = false;
                    const detalheWebhook = String(paymentInfo.status_detail || '').trim();
                    const obsRecusado = `Pagamento ${paymentInfo.status === 'rejected' ? 'recusado' : 'cancelado/expirado'} pelo Mercado Pago${detalheWebhook ? ` (${detalheWebhook})` : ''}.`;
                    await prisma_1.prisma.$transaction(async (tx) => {
                        const atualizado = await tx.pedido.updateMany({
                            where: {
                                id: pedidoExistente.id,
                                status: 'PENDENTE',
                            },
                            data: {
                                status: novoStatus,
                                mpPaymentId,
                                expiraEm: null,
                            },
                        });
                        if (atualizado.count === 0)
                            return;
                        foiRecusado = true;
                        await tx.historicoStatusPedido.create({
                            data: {
                                pedidoId: pedidoExistente.id,
                                status: novoStatus,
                                observacao: obsRecusado,
                            },
                        });
                        for (const item of pedidoExistente.itens) {
                            if (item.produtoId) {
                                await tx.produtoEstoque.updateMany({
                                    where: {
                                        produtoId: item.produtoId,
                                        ...(item.tamanhoId ? { tamanhoId: item.tamanhoId } : {}),
                                        ...(item.corId ? { corId: item.corId } : {}),
                                    },
                                    data: { estoque: { increment: item.quantidade } },
                                });
                            }
                        }
                        const pedidoPos = await tx.pedido.findUnique({
                            where: { id: pedidoExistente.id },
                            include: {
                                itens: { include: { cor: true, tamanho: true, produto: true } },
                            },
                        });
                        if (pedidoPos) {
                            await registrarHistoricoPedido(tx, {
                                pedidoId: pedidoPos.id,
                                tipo: 'ATUALIZACAO',
                                observacao: obsRecusado,
                                snapshotAnterior: snapshotAnteriorWebhook,
                                snapshotAtual: montarSnapshotPedido(pedidoPos),
                                pedidoRefNfe: pedidoPos,
                            });
                        }
                    });
                    if (foiRecusado) {
                        const io = (0, socket_1.getIO)();
                        if (io) {
                            if (pedidoExistente.userId) {
                                io.to(`usuario_${pedidoExistente.userId}`).emit('pedidoAtualizado', {
                                    id: pedidoExistente.id,
                                    status: novoStatus,
                                });
                            }
                            io.emit('pedidoAtualizado', { id: pedidoExistente.id, status: novoStatus });
                        }
                    }
                }
            }
        }
        catch (error) {
            console.error('Erro ao processar Webhook do Mercado Pago:', error);
        }
    },
};
