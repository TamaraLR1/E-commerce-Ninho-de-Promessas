"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.pedidoController = void 0;
const mercadopago_1 = require("mercadopago");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = require("../lib/prisma");
const socket_1 = require("../socket");
const notaFiscalController_1 = require("./notaFiscalController");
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
const preferenceClient = new mercadopago_1.Preference(client);
const BACKEND_URL = (process.env.BACKEND_URL ||
    process.env.API_URL ||
    `http://localhost:${Number(process.env.PORT) || 3333}`).replace(/\/+$/, '');
const FRONTEND_URL = (process.env.FRONTEND_URL ||
    process.env.STORE_URL ||
    'https://ninho.tamaralr.com.br').replace(/\/+$/, '');
function normalizarTipoEndereco(tipo) {
    const upper = String(tipo || '').trim().toUpperCase();
    if (upper === 'FISCAL')
        return 'FISCAL';
    if (upper === 'ENTREGA')
        return 'ENTREGA';
    return 'AMBOS';
}
function validarCpfMatematica(cpfRaw) {
    const cpf = String(cpfRaw || '').replace(/\D/g, '');
    if (cpf.length !== 11)
        return false;
    if (/^(\d)\1{10}$/.test(cpf))
        return false;
    let soma = 0;
    for (let i = 1; i <= 9; i++) {
        soma += parseInt(cpf.substring(i - 1, i), 10) * (11 - i);
    }
    let resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    if (resto !== parseInt(cpf.substring(9, 10), 10))
        return false;
    soma = 0;
    for (let i = 1; i <= 10; i++) {
        soma += parseInt(cpf.substring(i - 1, i), 10) * (12 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    return resto === parseInt(cpf.substring(10, 11), 10);
}
async function registrarLogAdminSeguro(req, acao, detalhes, pedidoId) {
    try {
        const adminId = Number(req.user?.id || req.userId || req.user?.userId || 0);
        const logModel = prisma_1.prisma.logAtividade;
        if (logModel && typeof logModel.create === 'function') {
            await logModel.create({
                data: {
                    acao,
                    descricao: detalhes,
                    ...(adminId ? { userId: adminId } : {}),
                    ...(pedidoId ? { pedidoId } : {}),
                },
            });
        }
    }
    catch (err) {
        console.warn('[LogAtividade Balcão] Não foi possível gravar log opcional:', err);
    }
}
async function enfileirarNfeAssincrona(pedidoId, origem) {
    try {
        await (0, blingService_1.enfileirarNfeDoPedido)(pedidoId);
    }
    catch (err) {
        console.error(`[NF-e Fila ${origem}] Falha ao enfileirar pedido ${pedidoId}:`, err?.response?.data || err?.message || err);
    }
}
function valorCaractereCnpjMp(char) {
    const code = char.charCodeAt(0);
    if (code >= 48 && code <= 57)
        return code - 48;
    if (code >= 65 && code <= 90)
        return code - 48;
    return 0;
}
/**
 * Preserva o documento original no pedido/NF-e, mas gera CPF (11 dígitos) ou
 * CNPJ numérico (14 dígitos) para o campo identification do Mercado Pago.
 */
function resolverIdentificacaoMercadoPago(isCnpj, documentoBruto) {
    if (!isCnpj) {
        return {
            type: 'CPF',
            number: String(documentoBruto || '').replace(/\D/g, '').slice(0, 11),
        };
    }
    const limpo = (0, documento_1.limparDocumento)(documentoBruto);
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
exports.pedidoController = {
    // 0. Método para Criar Pedido (ou Atualizar se vier de "Refazer Pagamento" via Checkout)
    async criarPedido(req, res) {
        try {
            const rawUserId = req.user?.id || req.userId || req.user?.userId;
            const userId = rawUserId ? Number(rawUserId) : null;
            const { itens, enderecoId, enderecoFiscalId: enderecoFiscalIdBody, faturarParaEmpresa, tipoFaturamento: tipoFaturamentoBody, subtotal, valorTotal, valorFrete, servicoFrete, metodoPagamento, payment_method_id, pedidoParaRefazerId, transaction_amount, token, installments, issuer_id, description, clienteNome: clienteNomeBody, clienteEmail: clienteEmailBody, clienteCpf: clienteCpfBody, clienteFone: clienteFoneBody, } = req.body;
            const freteFinal = Number(valorFrete || 0);
            const valorFinalPedido = Number(valorTotal || transaction_amount || 0);
            const subtotalFinal = subtotal !== undefined && subtotal !== null
                ? Number(subtotal)
                : Math.max(0, Number((valorFinalPedido - freteFinal).toFixed(2)));
            if (!itens || !Array.isArray(itens) || itens.length === 0) {
                return res.status(400).json({ message: 'O carrinho está vazio.' });
            }
            if (pedidoParaRefazerId) {
                const pedidoExistente = await prisma_1.prisma.pedido.findFirst({
                    where: { id: String(pedidoParaRefazerId), userId: userId ? Number(userId) : undefined },
                    include: { itens: true },
                });
                if (!pedidoExistente) {
                    return res.status(404).json({ message: 'Pedido original para refazer não encontrado.' });
                }
                const user = userId
                    ? await prisma_1.prisma.user.findUnique({ where: { id: Number(userId) } })
                    : null;
                const isPix = metodoPagamento === 'pix' || payment_method_id === 'pix';
                const isCartao = !isPix;
                if (isCartao && !token) {
                    return res.status(400).json({
                        message: 'Token do cartão não informado. Preencha os dados do cartão novamente.',
                    });
                }
                const docBruto = pedidoExistente.clienteCpf || user?.cpf || '';
                const documentoLimpo = (0, documento_1.limparDocumento)(docBruto);
                const isCnpj = pedidoExistente.tipoFaturamento === 'PJ' || (0, documento_1.validarCnpjAlfanumerico)(documentoLimpo);
                const identificacaoMp = resolverIdentificacaoMercadoPago(isCnpj, documentoLimpo);
                const paymentBody = {
                    external_reference: pedidoExistente.id,
                    transaction_amount: Number(pedidoExistente.valorTotal),
                    description: description || `Refazendo pagamento Pedido #${pedidoExistente.id.slice(0, 8)}`,
                    notification_url: `${BACKEND_URL}/api/webhooks/mercadopago`,
                    payer: {
                        email: pedidoExistente.clienteEmail || user?.email || 'cliente@ninhodepromessas.com.br',
                        first_name: (user?.nome || pedidoExistente.clienteNome || 'Cliente').trim().split(' ')[0],
                        last_name: (user?.sobrenome || '').trim(),
                        identification: {
                            type: identificacaoMp.type,
                            number: identificacaoMp.number,
                        },
                    },
                };
                if (isCartao) {
                    paymentBody.payment_method_id =
                        payment_method_id && payment_method_id !== 'credit_card'
                            ? payment_method_id
                            : 'master';
                    paymentBody.token = token;
                    paymentBody.installments = Number(installments || 1);
                    if (issuer_id)
                        paymentBody.issuer_id = Number(issuer_id);
                }
                else {
                    paymentBody.payment_method_id = 'pix';
                    paymentBody.date_of_expiration = new Date(Date.now() + 15 * 60 * 1000).toISOString();
                }
                const mpResponse = await paymentClient.create({ body: paymentBody });
                const mpStatusDetail = String(mpResponse.status_detail || '');
                const mensagemPagamento = obterMensagemStatusCartao(mpResponse.status, mpStatusDetail);
                const statusMapeado = mpResponse.status === 'approved'
                    ? 'PAGO'
                    : mpResponse.status === 'rejected'
                        ? 'RECUSADO'
                        : 'PENDENTE';
                const observacaoRefazer = statusMapeado === 'PAGO'
                    ? 'Pagamento aprovado via Cartão de Crédito no Checkout.'
                    : statusMapeado === 'RECUSADO'
                        ? `Pagamento recusado pelo Mercado Pago (${mpStatusDetail || 'sem detalhe'}).`
                        : 'Novo código PIX gerado no Checkout.';
                const pedidoAtualizado = await prisma_1.prisma.pedido.update({
                    where: { id: pedidoExistente.id },
                    data: {
                        mpPaymentId: String(mpResponse.id),
                        status: statusMapeado,
                        expiraEm: statusMapeado === 'PAGO'
                            ? null
                            : isPix
                                ? new Date(Date.now() + 15 * 60 * 1000)
                                : pedidoExistente.expiraEm,
                        metodoPagamento: isCartao ? 'credit_card' : 'pix',
                        createdAt: new Date(),
                        historicoStatus: {
                            create: {
                                status: statusMapeado,
                                observacao: observacaoRefazer,
                            },
                        },
                    },
                    include: {
                        itens: true,
                        historicoStatus: { orderBy: { data: 'asc' } },
                        endereco: true,
                        enderecoFiscal: true,
                    },
                });
                if (statusMapeado === 'PAGO' && pedidoExistente.status !== 'PAGO') {
                    await enfileirarNfeAssincrona(pedidoAtualizado.id, 'refazer-pagamento-cartao');
                }
                const io = (0, socket_1.getIO)();
                if (io && userId) {
                    io.to(`usuario_${userId}`).emit('pedidoAtualizado', pedidoAtualizado);
                    io.emit('pedidoAtualizado', pedidoAtualizado);
                }
                return res.status(200).json({
                    success: true,
                    sucesso: true,
                    mpStatus: mpResponse.status,
                    statusDetail: mpStatusDetail,
                    mensagemPagamento,
                    pedido: {
                        ...pedidoAtualizado,
                        ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoAtualizado),
                        qrCodePix: mpResponse.point_of_interaction?.transaction_data?.qr_code,
                        qrCodeBase64Pix: mpResponse.point_of_interaction?.transaction_data?.qr_code_base64,
                    },
                });
            }
            const usuarioLogado = userId
                ? await prisma_1.prisma.user.findUnique({
                    where: { id: Number(userId) },
                    include: {
                        empresa: {
                            include: { enderecoFiscal: true },
                        },
                    },
                })
                : null;
            const desejaPJ = Boolean(faturarParaEmpresa) || tipoFaturamentoBody === 'PJ';
            const usarPJ = Boolean(desejaPJ && usuarioLogado?.empresa);
            if (desejaPJ && !usuarioLogado?.empresa) {
                return res.status(400).json({
                    message: 'Nenhuma empresa vinculada encontrada para faturamento em Pessoa Jurídica.',
                });
            }
            const nomeCompletoUser = usuarioLogado
                ? `${usuarioLogado.nome || ''} ${usuarioLogado.sobrenome || ''}`.trim()
                : '';
            const snapshotTipoFaturamento = usarPJ ? 'PJ' : 'PF';
            const snapshotClienteNome = usarPJ
                ? usuarioLogado.empresa.razaoSocial
                : String(clienteNomeBody || nomeCompletoUser || 'Cliente').trim();
            const snapshotClienteNomeFantasia = usarPJ
                ? usuarioLogado.empresa.nomeFantasia || null
                : null;
            const snapshotClienteCpf = usarPJ
                ? (0, documento_1.limparDocumento)(usuarioLogado.empresa.cnpj)
                : String(clienteCpfBody || usuarioLogado?.cpf || '').replace(/\D/g, '');
            const snapshotClienteIndicadorIE = usarPJ
                ? usuarioLogado.empresa.indicadorIE
                : 'NAO_CONTRIBUINTE';
            const snapshotClienteInscricaoEstadual = usarPJ && usuarioLogado.empresa.indicadorIE === 'CONTRIBUINTE'
                ? usuarioLogado.empresa.inscricaoEstadual || null
                : null;
            const snapshotClienteEmail = String(clienteEmailBody || usuarioLogado?.email || '').trim();
            const snapshotClienteFone = clienteFoneBody || usuarioLogado?.telefone || null;
            let enderecoFiscalFinalId = null;
            if (enderecoFiscalIdBody) {
                enderecoFiscalFinalId = String(enderecoFiscalIdBody);
            }
            else if (usarPJ && usuarioLogado?.empresa?.enderecoFiscalId) {
                enderecoFiscalFinalId = usuarioLogado.empresa.enderecoFiscalId;
            }
            const novoPedido = await prisma_1.prisma.$transaction(async (tx) => {
                for (const item of itens) {
                    const produtoId = String(item.produtoId || item.id);
                    const corNome = item.corNome || 'Padrão';
                    const tamanhoNome = item.tamanho || item.tamanhoNome || 'Único';
                    const qtdSolicitada = Number(item.quantidade || 1);
                    const produtoEstoque = await tx.produtoEstoque.findFirst({
                        where: {
                            produtoId,
                            ...(item.corId
                                ? { corId: String(item.corId) }
                                : corNome !== 'Padrão'
                                    ? { cor: { nome: corNome } }
                                    : {}),
                            ...(item.tamanhoId
                                ? { tamanhoId: String(item.tamanhoId) }
                                : { tamanho: { nome: tamanhoNome } }),
                            ativo: true,
                        },
                        include: {
                            produto: { select: { nome: true } },
                        },
                    });
                    if (!produtoEstoque) {
                        throw new Error(`A variação (Cor: ${corNome}, Tam: ${tamanhoNome}) não foi encontrada ou está indisponível.`);
                    }
                    const baixou = await tx.produtoEstoque.updateMany({
                        where: {
                            id: produtoEstoque.id,
                            estoque: { gte: qtdSolicitada },
                        },
                        data: {
                            estoque: { decrement: qtdSolicitada },
                        },
                    });
                    if (baixou.count === 0) {
                        const nomeProd = produtoEstoque.produto?.nome || 'Produto';
                        throw new Error(`Ops! O item "${nomeProd}" (${corNome}/${tamanhoNome}) esgotou no estoque e não é mais possível concluir a compra.`);
                    }
                }
                const pedidoCriado = await tx.pedido.create({
                    data: {
                        subtotal: subtotalFinal,
                        valorFrete: freteFinal,
                        valorTotal: Number(valorFinalPedido),
                        servicoFrete: servicoFrete || 'Entrega Padrão',
                        metodoPagamento: metodoPagamento || 'PIX',
                        status: 'PENDENTE',
                        tipoFaturamento: snapshotTipoFaturamento,
                        clienteNome: snapshotClienteNome,
                        clienteNomeFantasia: snapshotClienteNomeFantasia,
                        clienteEmail: snapshotClienteEmail,
                        clienteCpf: snapshotClienteCpf,
                        clienteIndicadorIE: snapshotClienteIndicadorIE,
                        clienteInscricaoEstadual: snapshotClienteInscricaoEstadual,
                        clienteFone: snapshotClienteFone,
                        ...(userId && {
                            user: { connect: { id: Number(userId) } },
                        }),
                        ...(enderecoId && {
                            endereco: { connect: { id: String(enderecoId) } },
                        }),
                        ...(enderecoFiscalFinalId && {
                            enderecoFiscal: { connect: { id: enderecoFiscalFinalId } },
                        }),
                        historicoStatus: {
                            create: {
                                status: 'PENDENTE',
                                observacao: 'Pedido realizado aguardando confirmação de pagamento.',
                            },
                        },
                        itens: {
                            create: itens.map((i) => ({
                                nomeProduto: String(i.nomeProduto || i.nome || 'Produto'),
                                quantidade: Number(i.quantidade),
                                precoUnitario: Number(i.precoUnitario || i.preco),
                                produto: {
                                    connect: { id: String(i.produtoId || i.id) },
                                },
                                ...(i.tamanhoId && {
                                    tamanho: { connect: { id: String(i.tamanhoId) } },
                                }),
                                ...(i.corId && {
                                    cor: { connect: { id: String(i.corId) } },
                                }),
                            })),
                        },
                    },
                    include: {
                        itens: true,
                        endereco: true,
                        enderecoFiscal: true,
                        historicoStatus: {
                            orderBy: { data: 'asc' },
                        },
                    },
                });
                return pedidoCriado;
            });
            const io = (0, socket_1.getIO)();
            if (io) {
                if (userId) {
                    io.to(`usuario_${userId}`).emit('novoPedidoCriado', novoPedido);
                }
                io.emit('novoPedidoCriado', novoPedido);
            }
            return res.status(201).json({
                message: 'Pedido gerado com sucesso!',
                pedido: {
                    ...novoPedido,
                    ...(0, notaFiscalController_1.formatarPedidoFiscal)(novoPedido),
                },
            });
        }
        catch (error) {
            if (error?.message?.includes('estoque') || error?.message?.includes('variação')) {
                return res.status(400).json({ message: error.message });
            }
            console.error('Erro ao criar pedido:', error);
            return res.status(500).json({ message: 'Erro interno ao processar a criação do pedido.' });
        }
    },
    // 0.1 Bloco 2 — Registrar Compra no Balcão / WhatsApp pelo Admin (Tarefa 2)
    async criarPedidoBalcao(req, res) {
        try {
            const { clienteId, cadastroRapido, cadastroCompleto, itens, valorFrete, servicoFrete, retiradaNoBalcao, formaPagamentoBalcao, // 'PAGO_BALCAO' | 'PIX_MP' | 'LINK_MP'
            observacaoBalcao, enderecoEntrega, enderecoCliente, endereco, } = req.body;
            if (!Array.isArray(itens) || itens.length === 0) {
                return res
                    .status(400)
                    .json({ message: 'Selecione ao menos um produto para a venda no balcão.' });
            }
            let clienteFinal = null;
            let enderecoCadastroId;
            if (clienteId) {
                clienteFinal = await prisma_1.prisma.user.findUnique({
                    where: { id: Number(clienteId) },
                    include: {
                        empresa: { include: { enderecoFiscal: true } },
                        enderecos: { orderBy: { createdAt: 'desc' } },
                    },
                });
                if (!clienteFinal) {
                    return res.status(404).json({ message: 'Cliente selecionado não encontrado.' });
                }
                const listaEnd = clienteFinal.enderecos || [];
                const endFiscal = clienteFinal.empresa?.enderecoFiscal ||
                    listaEnd.find((e) => {
                        const t = normalizarTipoEndereco(e.tipo);
                        return t === 'FISCAL' || t === 'AMBOS';
                    }) ||
                    listaEnd[0];
                enderecoCadastroId = clienteFinal.empresa?.enderecoFiscalId || endFiscal?.id;
            }
            else if ((cadastroCompleto && typeof cadastroCompleto === 'object') ||
                (cadastroRapido && typeof cadastroRapido === 'object')) {
                const src = cadastroCompleto || cadastroRapido;
                const tipoFat = src.tipoFaturamento === 'PJ' ? 'PJ' : 'PF';
                const nomeLimpo = String(src.nome || '').trim();
                const sobrenomeLimpo = String(src.sobrenome || '').trim();
                const telefoneLimpo = String(src.telefone || '').trim().replace(/\D/g, '');
                const emailBruto = String(src.email || '').trim().toLowerCase();
                const cpfLimpo = (0, documento_1.limparDocumento)(src.cpf || src.documento || '').replace(/\D/g, '');
                const [primeiroNome, ...restoNome] = nomeLimpo.split(/\s+/);
                const nomeFinal = primeiroNome || '';
                const sobrenomeFinal = sobrenomeLimpo || restoNome.join(' ');
                if (!nomeFinal) {
                    return res.status(400).json({ message: 'Informe o nome do cliente.' });
                }
                if (!sobrenomeFinal) {
                    return res.status(400).json({ message: 'Informe o sobrenome do cliente.' });
                }
                if (!cpfLimpo || cpfLimpo.length !== 11 || !validarCpfMatematica(cpfLimpo)) {
                    return res.status(400).json({
                        message: 'Informe um CPF válido com 11 dígitos para o cadastro do cliente.',
                    });
                }
                if (!emailBruto || !emailBruto.includes('@')) {
                    return res.status(400).json({
                        message: 'Informe um e-mail válido para o cadastro e envio da NF-e.',
                    });
                }
                if (!telefoneLimpo || telefoneLimpo.length < 10) {
                    return res.status(400).json({
                        message: 'Informe um WhatsApp / telefone válido com DDD.',
                    });
                }
                const cpfDuplicado = await prisma_1.prisma.user.findUnique({
                    where: { cpf: cpfLimpo },
                });
                if (cpfDuplicado) {
                    return res.status(409).json({ message: 'Já existe um cliente cadastrado com este CPF.' });
                }
                const emailExistente = await prisma_1.prisma.user.findUnique({
                    where: { email: emailBruto },
                });
                if (emailExistente) {
                    return res.status(409).json({ message: 'Já existe um cliente cadastrado com este e-mail.' });
                }
                let empresaPayload = undefined;
                if (tipoFat === 'PJ') {
                    const emp = src.empresa || {};
                    const cnpjLimpo = (0, documento_1.limparDocumento)(emp.cnpj || '');
                    const razaoSocialLimpa = String(emp.razaoSocial || '').trim();
                    const nomeFantasiaLimpo = emp.nomeFantasia ? String(emp.nomeFantasia).trim() : null;
                    const indicadorIEFinal = emp.indicadorIE === 'CONTRIBUINTE' || emp.indicadorIE === 'ISENTO'
                        ? emp.indicadorIE
                        : 'NAO_CONTRIBUINTE';
                    const ieLimpa = indicadorIEFinal === 'CONTRIBUINTE'
                        ? String(emp.inscricaoEstadual || '').trim()
                        : null;
                    if (!cnpjLimpo || !(0, documento_1.validarCnpjAlfanumerico)(cnpjLimpo)) {
                        return res.status(400).json({ message: 'Informe um CNPJ válido para a empresa.' });
                    }
                    if (!razaoSocialLimpa) {
                        return res.status(400).json({ message: 'Informe a Razão Social da empresa.' });
                    }
                    if (indicadorIEFinal === 'CONTRIBUINTE' && !ieLimpa) {
                        return res.status(400).json({
                            message: 'Informe a Inscrição Estadual para empresa contribuinte de ICMS.',
                        });
                    }
                    const cnpjDuplicado = await prisma_1.prisma.empresa.findUnique({
                        where: { cnpj: cnpjLimpo },
                    });
                    if (cnpjDuplicado) {
                        return res.status(409).json({ message: 'Já existe uma empresa cadastrada com este CNPJ.' });
                    }
                    empresaPayload = {
                        create: {
                            cnpj: cnpjLimpo,
                            razaoSocial: razaoSocialLimpa,
                            nomeFantasia: nomeFantasiaLimpo,
                            indicadorIE: indicadorIEFinal,
                            inscricaoEstadual: ieLimpa,
                        },
                    };
                }
                const end = src.endereco || src.enderecoFiscal || {};
                const tipoEnderecoCadastro = normalizarTipoEndereco(end.tipo || 'FISCAL');
                const cepLimpo = String(end.cep || '').replace(/\D/g, '');
                const ruaLimpa = String(end.rua || end.logradouro || '').trim();
                const numeroLimpo = String(end.numero || '').trim();
                const bairroLimpo = String(end.bairro || '').trim();
                const cidadeLimpa = String(end.cidade || '').trim();
                const estadoLimpo = String(end.estado || end.uf || '').trim().toUpperCase();
                const ibgeLimpo = end.codigoIbge ? String(end.codigoIbge).replace(/\D/g, '') : '';
                if (cepLimpo.length !== 8 ||
                    !ruaLimpa ||
                    !numeroLimpo ||
                    !bairroLimpo ||
                    !cidadeLimpa ||
                    estadoLimpo.length !== 2) {
                    return res.status(400).json({
                        message: 'Preencha o endereço completo (CEP, Rua, Número, Bairro, Cidade e UF) para emissão de NF-e.',
                    });
                }
                const senhaHashGerada = await bcryptjs_1.default.hash(crypto_1.default.randomBytes(12).toString('hex'), 10);
                const criado = await prisma_1.prisma.$transaction(async (tx) => {
                    const novoUser = await tx.user.create({
                        data: {
                            nome: nomeFinal,
                            sobrenome: sobrenomeFinal,
                            cpf: cpfLimpo,
                            email: emailBruto,
                            telefone: telefoneLimpo,
                            senhaHash: senhaHashGerada,
                            ...(empresaPayload ? { empresa: empresaPayload } : {}),
                        },
                        include: { empresa: true },
                    });
                    const novoEnderecoCadastro = await tx.endereco.create({
                        data: {
                            userId: novoUser.id,
                            tipo: tipoEnderecoCadastro,
                            principal: true,
                            cep: cepLimpo,
                            rua: ruaLimpa,
                            numero: numeroLimpo,
                            complemento: end.complemento ? String(end.complemento).trim() : null,
                            bairro: bairroLimpo,
                            cidade: cidadeLimpa,
                            estado: estadoLimpo,
                            codigoIbge: ibgeLimpo.length === 7 ? ibgeLimpo : null,
                            destinatario: tipoFat === 'PJ'
                                ? src.empresa?.razaoSocial || `${nomeFinal} ${sobrenomeFinal}`
                                : `${nomeFinal} ${sobrenomeFinal}`,
                        },
                    });
                    if (tipoFat === 'PJ' && novoUser.empresa) {
                        await tx.empresa.update({
                            where: { id: novoUser.empresa.id },
                            data: { enderecoFiscalId: novoEnderecoCadastro.id },
                        });
                    }
                    const userCompleto = await tx.user.findUnique({
                        where: { id: novoUser.id },
                        include: {
                            empresa: { include: { enderecoFiscal: true } },
                            enderecos: { orderBy: { createdAt: 'desc' } },
                        },
                    });
                    return { userCompleto, enderecoId: novoEnderecoCadastro.id };
                });
                clienteFinal = criado.userCompleto;
                enderecoCadastroId = criado.enderecoId;
            }
            else {
                return res.status(400).json({
                    message: 'Selecione um cliente existente ou preencha os dados do cadastro para NF-e.',
                });
            }
            const formaPgto = formaPagamentoBalcao === 'PIX_MP' || formaPagamentoBalcao === 'LINK_MP'
                ? formaPagamentoBalcao
                : 'PAGO_BALCAO';
            const freteFinal = retiradaNoBalcao ? 0 : Number(valorFrete || 0);
            const servicoFreteFinal = retiradaNoBalcao
                ? 'Retirada no Balcão'
                : String(servicoFrete || 'Entrega Combinada / WhatsApp');
            const enderecoInformadoPayload = enderecoEntrega || enderecoCliente || endereco || null;
            const pedidoCriado = await prisma_1.prisma.$transaction(async (tx) => {
                let subtotalCalculado = 0;
                const itensParaCriar = [];
                for (const item of itens) {
                    const produtoId = String(item.produtoId || item.id);
                    const corNome = String(item.corNome || 'Padrão');
                    const tamanhoNome = String(item.tamanho || item.tamanhoNome || 'Único');
                    const qtdSolicitada = Math.max(1, Number(item.quantidade || 1));
                    const produtoEstoque = await tx.produtoEstoque.findFirst({
                        where: {
                            produtoId,
                            ...(item.corId
                                ? { corId: String(item.corId) }
                                : corNome !== 'Padrão'
                                    ? { cor: { nome: corNome } }
                                    : {}),
                            ...(item.tamanhoId
                                ? { tamanhoId: String(item.tamanhoId) }
                                : { tamanho: { nome: tamanhoNome } }),
                            ativo: true,
                        },
                        include: {
                            produto: { select: { id: true, nome: true, preco: true } },
                            cor: true,
                            tamanho: true,
                        },
                    });
                    if (!produtoEstoque) {
                        throw new Error(`Variação não encontrada ou inativa para o produto (${corNome}/${tamanhoNome}).`);
                    }
                    const baixou = await tx.produtoEstoque.updateMany({
                        where: {
                            id: produtoEstoque.id,
                            estoque: { gte: qtdSolicitada },
                        },
                        data: {
                            estoque: { decrement: qtdSolicitada },
                        },
                    });
                    if (baixou.count === 0) {
                        throw new Error(`Estoque insuficiente para "${produtoEstoque.produto?.nome || 'Produto'}" (${corNome}/${tamanhoNome}).`);
                    }
                    const precoUnit = item.precoUnitario !== undefined && item.precoUnitario !== null
                        ? Number(item.precoUnitario)
                        : Number(produtoEstoque.produto?.preco || 0);
                    subtotalCalculado += precoUnit * qtdSolicitada;
                    itensParaCriar.push({
                        nomeProduto: String(item.nomeProduto || produtoEstoque.produto?.nome || 'Produto'),
                        quantidade: qtdSolicitada,
                        precoUnitario: precoUnit,
                        produto: { connect: { id: produtoId } },
                        ...(produtoEstoque.tamanhoId && {
                            tamanho: { connect: { id: produtoEstoque.tamanhoId } },
                        }),
                        ...(produtoEstoque.corId && {
                            cor: { connect: { id: produtoEstoque.corId } },
                        }),
                    });
                }
                const totalFinal = Number((subtotalCalculado + freteFinal).toFixed(2));
                const statusInicial = formaPgto === 'PAGO_BALCAO' ? 'PAGO' : 'PENDENTE';
                const usarPJ = Boolean(clienteFinal.empresa);
                const nomeClienteSnapshot = usarPJ
                    ? clienteFinal.empresa.razaoSocial
                    : `${clienteFinal.nome || ''} ${clienteFinal.sobrenome || ''}`.trim() || 'Cliente Balcão';
                const docSnapshot = usarPJ
                    ? (0, documento_1.limparDocumento)(clienteFinal.empresa.cnpj)
                    : String(clienteFinal.cpf || '').replace(/\D/g, '');
                const listaEnderecosUser = clienteFinal.enderecos || [];
                const enderecoFiscalRegistro = clienteFinal.empresa?.enderecoFiscal ||
                    listaEnderecosUser.find((e) => {
                        const t = normalizarTipoEndereco(e.tipo);
                        return t === 'FISCAL' || t === 'AMBOS';
                    }) ||
                    listaEnderecosUser[0];
                const enderecoFiscalPedidoId = clienteFinal.empresa?.enderecoFiscalId || enderecoFiscalRegistro?.id || enderecoCadastroId;
                const ultimoEnderecoEntregaUser = listaEnderecosUser.find((e) => normalizarTipoEndereco(e.tipo) === 'ENTREGA') ||
                    listaEnderecosUser.find((e) => normalizarTipoEndereco(e.tipo) === 'AMBOS') ||
                    enderecoFiscalRegistro;
                let enderecoEntregaFinalId = ultimoEnderecoEntregaUser?.id || enderecoFiscalPedidoId || enderecoCadastroId;
                const cepInformado = String(enderecoInformadoPayload?.cep || '').replace(/\D/g, '');
                const ruaInformada = String(enderecoInformadoPayload?.rua || enderecoInformadoPayload?.logradouro || '').trim();
                if (cepInformado.length === 8 && ruaInformada) {
                    const tipoSolicitado = normalizarTipoEndereco(enderecoInformadoPayload?.tipo || 'ENTREGA');
                    const ibgeEnt = enderecoInformadoPayload?.codigoIbge
                        ? String(enderecoInformadoPayload.codigoIbge).replace(/\D/g, '')
                        : '';
                    const endEntregaCriado = await tx.endereco.create({
                        data: {
                            userId: Number(clienteFinal.id),
                            tipo: tipoSolicitado,
                            principal: !enderecoFiscalPedidoId,
                            cep: cepInformado,
                            rua: ruaInformada,
                            numero: String(enderecoInformadoPayload?.numero || 'S/N').trim(),
                            complemento: enderecoInformadoPayload?.complemento
                                ? String(enderecoInformadoPayload.complemento).trim()
                                : null,
                            bairro: String(enderecoInformadoPayload?.bairro || '').trim(),
                            cidade: String(enderecoInformadoPayload?.cidade || '').trim(),
                            estado: String(enderecoInformadoPayload?.estado || enderecoInformadoPayload?.uf || 'SC')
                                .trim()
                                .toUpperCase(),
                            codigoIbge: ibgeEnt.length === 7 ? ibgeEnt : null,
                            destinatario: nomeClienteSnapshot,
                        },
                    });
                    enderecoEntregaFinalId = endEntregaCriado.id;
                }
                if (!enderecoEntregaFinalId) {
                    throw new Error('Não foi possível vincular um endereço ao pedido. Cadastre ou preencha um endereço válido.');
                }
                const expiraEmData = statusInicial === 'PENDENTE'
                    ? formaPgto === 'PIX_MP'
                        ? new Date(Date.now() + 15 * 60 * 1000)
                        : new Date(Date.now() + 48 * 60 * 60 * 1000)
                    : null;
                const obsHistorico = formaPgto === 'PAGO_BALCAO'
                    ? `Venda no balcão/WhatsApp confirmada como PAGA.${observacaoBalcao ? ` Obs: ${observacaoBalcao}` : ''}`
                    : `Venda no balcão/WhatsApp criada aguardando pagamento (${formaPgto}).${observacaoBalcao ? ` Obs: ${observacaoBalcao}` : ''}`;
                return tx.pedido.create({
                    data: {
                        subtotal: Number(subtotalCalculado.toFixed(2)),
                        valorFrete: freteFinal,
                        valorTotal: totalFinal,
                        servicoFrete: servicoFreteFinal,
                        metodoPagamento: formaPgto === 'PAGO_BALCAO'
                            ? 'balcao_confirmado'
                            : formaPgto === 'PIX_MP'
                                ? 'pix'
                                : 'checkout_link',
                        status: statusInicial,
                        expiraEm: expiraEmData,
                        tipoFaturamento: usarPJ ? 'PJ' : 'PF',
                        clienteNome: nomeClienteSnapshot,
                        clienteNomeFantasia: usarPJ ? clienteFinal.empresa.nomeFantasia || null : null,
                        clienteEmail: clienteFinal.email || '',
                        clienteCpf: docSnapshot,
                        clienteIndicadorIE: usarPJ ? clienteFinal.empresa.indicadorIE : 'NAO_CONTRIBUINTE',
                        clienteInscricaoEstadual: usarPJ && clienteFinal.empresa.indicadorIE === 'CONTRIBUINTE'
                            ? clienteFinal.empresa.inscricaoEstadual || null
                            : null,
                        clienteFone: clienteFinal.telefone || null,
                        user: { connect: { id: Number(clienteFinal.id) } },
                        endereco: { connect: { id: String(enderecoEntregaFinalId) } },
                        ...(enderecoFiscalPedidoId
                            ? { enderecoFiscal: { connect: { id: String(enderecoFiscalPedidoId) } } }
                            : {}),
                        historicoStatus: {
                            create: {
                                status: statusInicial,
                                observacao: obsHistorico,
                            },
                        },
                        itens: {
                            create: itensParaCriar,
                        },
                    },
                    include: {
                        itens: {
                            include: {
                                produto: { include: { imagens: true } },
                                cor: true,
                                tamanho: true,
                            },
                        },
                        endereco: true,
                        enderecoFiscal: true,
                        historicoStatus: { orderBy: { data: 'asc' } },
                    },
                });
            });
            let qrCodePix;
            let qrCodeBase64Pix;
            let paymentLink;
            let mpPaymentIdGerado;
            const docLimpoPedido = (0, documento_1.limparDocumento)(pedidoCriado.clienteCpf || '');
            const isCnpjPedido = pedidoCriado.tipoFaturamento === 'PJ' || (0, documento_1.validarCnpjAlfanumerico)(docLimpoPedido);
            const identificacaoMp = resolverIdentificacaoMercadoPago(isCnpjPedido, docLimpoPedido);
            if (formaPgto === 'PIX_MP') {
                const expiracaoPixIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
                const mpPix = await paymentClient.create({
                    body: {
                        external_reference: pedidoCriado.id,
                        transaction_amount: Number(pedidoCriado.valorTotal),
                        description: `Pedido #${pedidoCriado.id.slice(0, 8)} - Ninho de Promessas`,
                        notification_url: `${BACKEND_URL}/api/webhooks/mercadopago`,
                        payment_method_id: 'pix',
                        date_of_expiration: expiracaoPixIso,
                        payer: {
                            email: pedidoCriado.clienteEmail || 'cliente@ninhodepromessas.com.br',
                            first_name: (clienteFinal.nome || pedidoCriado.clienteNome || 'Cliente')
                                .trim()
                                .split(' ')[0],
                            last_name: (clienteFinal.sobrenome || '').trim(),
                            identification: {
                                type: identificacaoMp.type,
                                number: identificacaoMp.number,
                            },
                        },
                    },
                });
                mpPaymentIdGerado = String(mpPix.id);
                qrCodePix = mpPix.point_of_interaction?.transaction_data?.qr_code;
                qrCodeBase64Pix = mpPix.point_of_interaction?.transaction_data?.qr_code_base64;
                await prisma_1.prisma.pedido.update({
                    where: { id: pedidoCriado.id },
                    data: { mpPaymentId: mpPaymentIdGerado },
                });
            }
            else if (formaPgto === 'LINK_MP') {
                const pref = await preferenceClient.create({
                    body: {
                        external_reference: pedidoCriado.id,
                        notification_url: `${BACKEND_URL}/api/webhooks/mercadopago`,
                        back_urls: {
                            success: `${FRONTEND_URL}/minha-conta/pedidos`,
                            pending: `${FRONTEND_URL}/minha-conta/pedidos`,
                            failure: `${FRONTEND_URL}/minha-conta/pedidos`,
                        },
                        auto_return: 'approved',
                        payer: {
                            name: clienteFinal.nome || pedidoCriado.clienteNome || 'Cliente',
                            surname: clienteFinal.sobrenome || '',
                            email: pedidoCriado.clienteEmail || 'cliente@ninhodepromessas.com.br',
                            identification: {
                                type: identificacaoMp.type,
                                number: identificacaoMp.number,
                            },
                        },
                        items: [
                            ...pedidoCriado.itens.map((it) => ({
                                id: it.produtoId || it.id,
                                title: `${it.nomeProduto}${it.cor?.nome ? ` (${it.cor.nome}` : ''}${it.tamanho?.nome ? ` - ${it.tamanho.nome})` : it.cor?.nome ? ')' : ''}`,
                                quantity: Number(it.quantidade),
                                unit_price: Number(it.precoUnitario),
                                currency_id: 'BRL',
                            })),
                            ...(Number(pedidoCriado.valorFrete) > 0
                                ? [
                                    {
                                        id: 'frete',
                                        title: `Frete (${pedidoCriado.servicoFrete || 'Entrega'})`,
                                        quantity: 1,
                                        unit_price: Number(pedidoCriado.valorFrete),
                                        currency_id: 'BRL',
                                    },
                                ]
                                : []),
                        ],
                    },
                });
                paymentLink = pref.init_point || pref.sandbox_init_point;
            }
            else if (formaPgto === 'PAGO_BALCAO') {
                await enfileirarNfeAssincrona(pedidoCriado.id, 'venda-balcao-paga');
            }
            await registrarLogAdminSeguro(req, 'VENDA_BALCAO_WHATSAPP', `Pedido #${pedidoCriado.id.slice(0, 8)} criado para ${pedidoCriado.clienteNome} (R$ ${Number(pedidoCriado.valorTotal).toFixed(2)}) via ${formaPgto}.`, pedidoCriado.id);
            const io = (0, socket_1.getIO)();
            if (io) {
                io.to(`usuario_${clienteFinal.id}`).emit('novoPedidoCriado', pedidoCriado);
                io.emit('novoPedidoCriado', pedidoCriado);
            }
            return res.status(201).json({
                message: 'Pedido de balcão / WhatsApp registrado com sucesso!',
                pedido: {
                    ...pedidoCriado,
                    ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoCriado),
                    mpPaymentId: mpPaymentIdGerado || pedidoCriado.mpPaymentId,
                    qrCodePix,
                    qrCodeBase64Pix,
                    paymentLink,
                },
                pagamento: {
                    tipo: formaPgto,
                    qrCodePix,
                    qrCodeBase64Pix,
                    paymentLink,
                },
            });
        }
        catch (error) {
            if (error?.message?.includes('Estoque') ||
                error?.message?.includes('Variação') ||
                error?.message?.includes('CPF') ||
                error?.message?.includes('CNPJ') ||
                error?.message?.includes('e-mail') ||
                error?.message?.includes('nome') ||
                error?.message?.includes('sobrenome') ||
                error?.message?.includes('WhatsApp') ||
                error?.message?.includes('endereço') ||
                error?.message?.includes('Inscrição Estadual') ||
                error?.message?.includes('MERCADOPAGO_ACCESS_TOKEN')) {
                return res.status(400).json({ message: error.message });
            }
            console.error('Erro ao registrar venda no balcão:', error);
            return res.status(500).json({ message: 'Erro interno ao registrar compra no balcão.' });
        }
    },
    // 1. Método para o Painel Admin (Lista TODOS os pedidos da loja)
    async listarTodosPedidos(req, res) {
        try {
            const pedidos = await prisma_1.prisma.pedido.findMany({
                orderBy: { createdAt: 'desc' },
                include: {
                    user: {
                        select: { nome: true, sobrenome: true, email: true, telefone: true, cpf: true },
                    },
                    endereco: true,
                    enderecoFiscal: true,
                    historicoStatus: {
                        orderBy: { data: 'asc' },
                    },
                    itens: {
                        include: {
                            produto: {
                                include: { imagens: true },
                            },
                            tamanho: true,
                            cor: true,
                        },
                    },
                },
            });
            const pedidosFormatados = pedidos.map((p) => ({
                id: p.id,
                codigoPedido: p.numeroPedido
                    ? String(p.numeroPedido)
                    : p.codigoPedido || p.id.slice(0, 8),
                tipoFaturamento: p.tipoFaturamento || 'PF',
                clienteNome: p.clienteNome || p.user?.nome || 'Cliente Não Identificado',
                clienteNomeFantasia: p.clienteNomeFantasia || '',
                clienteEmail: p.clienteEmail || p.user?.email || '',
                clienteTelefone: p.clienteFone || p.clienteTelefone || p.user?.telefone || p.telefone,
                cpf: p.clienteCpf || p.user?.cpf || p.cpf,
                clienteIndicadorIE: p.clienteIndicadorIE || null,
                clienteInscricaoEstadual: p.clienteInscricaoEstadual || null,
                status: p.status,
                total: Number(p.valorTotal ?? p.total ?? p.subtotal ?? 0),
                freteValor: Number(p.valorFrete ?? p.freteValor ?? 0),
                metodoPagamento: p.metodoPagamento || p.formaPagamento || 'PIX / Cartão',
                mpPaymentId: p.mpPaymentId || null,
                mpRefundId: p.mpRefundId || null,
                motivoCancelamento: p.motivoCancelamento || null,
                canceladoPorAdminId: p.canceladoPorAdminId ?? null,
                dataCancelamento: p.dataCancelamento || null,
                servicoFrete: p.servicoFrete || p.metodoFrete || p.transportadora || 'Retirar na Loja',
                rastreioCodigo: p.codigoRastreio || p.rastreioCodigo || '',
                dataCriacao: p.createdAt || p.dataCriacao,
                pesoTotal: Number(p.pesoTotal ?? 0.3),
                alturaCaixa: Number(p.alturaCaixa ?? 8.0),
                larguraCaixa: Number(p.larguraCaixa ?? 16.0),
                comprimentoCaixa: Number(p.comprimentoCaixa ?? 24.0),
                ...(0, notaFiscalController_1.formatarPedidoFiscal)(p),
                enderecoEntrega: p.endereco
                    ? {
                        tipo: normalizarTipoEndereco(p.endereco.tipo),
                        logradouro: p.endereco.rua || p.endereco.logradouro || '',
                        numero: p.endereco.numero || '',
                        complemento: p.endereco.complemento || '',
                        bairro: p.endereco.bairro || '',
                        cidade: p.endereco.cidade || '',
                        uf: p.endereco.estado || p.endereco.uf || '',
                        cep: p.endereco.cep || '',
                    }
                    : undefined,
                enderecoFiscal: p.enderecoFiscal
                    ? {
                        tipo: normalizarTipoEndereco(p.enderecoFiscal.tipo),
                        logradouro: p.enderecoFiscal.rua || '',
                        numero: p.enderecoFiscal.numero || '',
                        complemento: p.enderecoFiscal.complemento || '',
                        bairro: p.enderecoFiscal.bairro || '',
                        cidade: p.enderecoFiscal.cidade || '',
                        uf: p.enderecoFiscal.estado || '',
                        cep: p.enderecoFiscal.cep || '',
                    }
                    : undefined,
                historicoStatus: p.historicoStatus || [],
                itens: (p.itens || []).map((i) => ({
                    id: i.id,
                    produtoId: i.produtoId || i.produto?.id || null,
                    tamanhoId: i.tamanhoId || i.tamanho?.id || null,
                    corId: i.corId || i.cor?.id || null,
                    nomeProduto: i.produto?.nome || i.nomeProduto || 'Produto sem nome',
                    imagemUrl: i.produto?.imagens?.[0]?.url || i.imagemUrl || '',
                    corNome: i.cor?.nome || i.corNome || '',
                    tamanho: i.tamanho?.nome || i.tamanho || '',
                    quantidade: i.quantidade,
                    precoUnitario: Number(i.precoUnitario || i.preco || 0),
                })),
            }));
            return res.status(200).json(pedidosFormatados);
        }
        catch (error) {
            console.error('Erro ao buscar todos os pedidos para o admin:', error);
            return res.status(500).json({ message: 'Erro ao buscar lista global de pedidos.' });
        }
    },
    // 2. Método para a Área do Cliente (listarMeusPedidos)
    async listarMeusPedidos(req, res) {
        try {
            const rawUserId = req.user?.id || req.userId || req.user?.userId;
            if (!rawUserId) {
                return res.status(401).json({ message: 'Utilizador não autenticado.' });
            }
            const userId = Number(rawUserId);
            if (isNaN(userId)) {
                return res.status(400).json({ message: 'ID de utilizador inválido.' });
            }
            const pedidos = await prisma_1.prisma.pedido.findMany({
                where: { userId },
                include: {
                    itens: {
                        include: {
                            produto: {
                                include: { imagens: true },
                            },
                            cor: true,
                            tamanho: true,
                        },
                    },
                    endereco: true,
                    enderecoFiscal: true,
                    historicoStatus: {
                        orderBy: { data: 'asc' },
                    },
                },
                orderBy: { createdAt: 'desc' },
            });
            if (!pedidos || pedidos.length === 0) {
                return res.status(200).json([]);
            }
            const pedidosFormatados = pedidos.map((p) => ({
                id: p.id,
                codigoPedido: p.codigoPedido ||
                    (p.numeroPedido ? String(p.numeroPedido) : p.id.slice(0, 8)),
                tipoFaturamento: p.tipoFaturamento || 'PF',
                clienteNome: p.clienteNome || '',
                clienteNomeFantasia: p.clienteNomeFantasia || '',
                clienteCpf: p.clienteCpf || '',
                clienteIndicadorIE: p.clienteIndicadorIE || null,
                clienteInscricaoEstadual: p.clienteInscricaoEstadual || null,
                status: p.status,
                total: Number(p.total || p.valorTotal || 0),
                valorFrete: Number(p.valorFrete || p.freteValor || 0),
                servicoFrete: p.servicoFrete || p.metodoFrete || 'Entrega Padrão',
                codigoRastreio: p.codigoRastreio || p.rastreioCodigo || '',
                createdAt: p.createdAt,
                ...(0, notaFiscalController_1.formatarPedidoFiscal)(p),
                historicoStatus: p.historicoStatus || [],
                itens: p.itens.map((item) => {
                    const primeiraImagem = item.produto?.imagens?.[0]?.url || '';
                    return {
                        id: item.id,
                        produtoId: item.produtoId || item.produto?.id || null,
                        tamanhoId: item.tamanhoId || item.tamanho?.id || null,
                        corId: item.corId || item.cor?.id || null,
                        nomeProduto: item.produto?.nome || item.nomeProduto || 'Produto',
                        corNome: item.cor?.nome || item.corNome || '',
                        tamanho: item.tamanho?.nome || item.tamanho || item.tamanhoNome || '',
                        quantidade: item.quantidade,
                        precoUnitario: Number(item.precoUnitario),
                        imagemUrl: primeiraImagem || item.imagemUrl || '',
                    };
                }),
            }));
            return res.status(200).json(pedidosFormatados);
        }
        catch (error) {
            console.error('Erro ao buscar pedidos do utilizador:', error);
            return res.status(500).json({ message: 'Erro ao buscar histórico de pedidos.' });
        }
    },
    // 3. Detalhes de um Pedido Específico
    async buscarPorId(req, res) {
        try {
            const id = String(req.params.id);
            const pedido = await prisma_1.prisma.pedido.findUnique({
                where: { id },
                include: {
                    itens: {
                        include: {
                            produto: {
                                include: { imagens: true },
                            },
                            tamanho: true,
                            cor: true,
                        },
                    },
                    endereco: true,
                    enderecoFiscal: true,
                    user: true,
                    historicoStatus: {
                        orderBy: { data: 'asc' },
                    },
                },
            });
            if (!pedido) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            return res.status(200).json({
                ...pedido,
                ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedido),
            });
        }
        catch (error) {
            console.error('Erro ao buscar pedido por ID:', error);
            return res.status(500).json({ message: 'Erro interno ao buscar o pedido.' });
        }
    },
    // 4. Atualizar Status do Pedido
    async atualizarStatus(req, res) {
        try {
            const id = String(req.params.id);
            const { status, codigoRastreio, rastreioCodigo, observacao } = req.body;
            const codigoFinal = codigoRastreio || rastreioCodigo;
            const pedidoExistente = await prisma_1.prisma.pedido.findUnique({
                where: { id },
            });
            if (!pedidoExistente) {
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            }
            const dataUpdate = {
                ...(codigoFinal && { codigoRastreio: codigoFinal }),
            };
            if (status && status !== pedidoExistente.status) {
                dataUpdate.status = status;
                if (status === 'PAGO') {
                    dataUpdate.expiraEm = null;
                }
                dataUpdate.historicoStatus = {
                    create: {
                        status: status,
                        observacao: observacao || `Status atualizado para ${status}`,
                    },
                };
            }
            const pedidoAtualizado = await prisma_1.prisma.pedido.update({
                where: { id },
                data: dataUpdate,
                include: {
                    itens: {
                        include: {
                            produto: {
                                include: { imagens: true },
                            },
                            cor: true,
                            tamanho: true,
                        },
                    },
                    endereco: true,
                    enderecoFiscal: true,
                    historicoStatus: {
                        orderBy: { data: 'asc' },
                    },
                },
            });
            if (status === 'PAGO' && pedidoExistente.status !== 'PAGO') {
                await enfileirarNfeAssincrona(pedidoAtualizado.id, 'atualizar-status-admin');
            }
            const pedidoFormatado = {
                id: pedidoAtualizado.id,
                codigoPedido: pedidoAtualizado.codigoPedido ||
                    (pedidoAtualizado.numeroPedido
                        ? String(pedidoAtualizado.numeroPedido)
                        : pedidoAtualizado.id.slice(0, 8)),
                status: pedidoAtualizado.status,
                total: Number(pedidoAtualizado.total || pedidoAtualizado.valorTotal || 0),
                valorFrete: Number(pedidoAtualizado.valorFrete || pedidoAtualizado.freteValor || 0),
                servicoFrete: pedidoAtualizado.servicoFrete ||
                    pedidoAtualizado.metodoFrete ||
                    'Entrega Padrão',
                codigoRastreio: pedidoAtualizado.codigoRastreio ||
                    pedidoAtualizado.rastreioCodigo ||
                    '',
                mpPaymentId: pedidoAtualizado.mpPaymentId || null,
                mpRefundId: pedidoAtualizado.mpRefundId || null,
                motivoCancelamento: pedidoAtualizado.motivoCancelamento || null,
                canceladoPorAdminId: pedidoAtualizado.canceladoPorAdminId ?? null,
                dataCancelamento: pedidoAtualizado.dataCancelamento || null,
                createdAt: pedidoAtualizado.createdAt,
                userId: pedidoAtualizado.userId,
                ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoAtualizado),
                historicoStatus: pedidoAtualizado.historicoStatus || [],
                itens: pedidoAtualizado.itens.map((item) => ({
                    id: item.id,
                    produtoId: item.produtoId || item.produto?.id || null,
                    tamanhoId: item.tamanhoId || item.tamanho?.id || null,
                    corId: item.corId || item.cor?.id || null,
                    nomeProduto: item.produto?.nome || item.nomeProduto || 'Produto',
                    corNome: item.cor?.nome || item.corNome || '',
                    tamanho: item.tamanho?.nome || item.tamanho || '',
                    quantidade: item.quantidade,
                    precoUnitario: Number(item.precoUnitario),
                    imagemUrl: item.produto?.imagens?.[0]?.url || item.imagemUrl || '',
                })),
            };
            const io = (0, socket_1.getIO)();
            if (io) {
                if (pedidoAtualizado.userId) {
                    io.to(`usuario_${pedidoAtualizado.userId}`).emit('pedidoAtualizado', pedidoFormatado);
                }
                io.emit('pedidoAtualizado', pedidoFormatado);
            }
            return res.status(200).json({
                message: 'Status do pedido atualizado com sucesso!',
                pedido: pedidoFormatado,
            });
        }
        catch (error) {
            console.error('Erro ao atualizar status do pedido:', error);
            return res.status(500).json({ message: 'Erro ao atualizar o status do pedido.' });
        }
    },
    // 5. Atualizar Código de Rastreio
    async atualizarRastreio(req, res) {
        try {
            const id = String(req.params.id);
            const { rastreioCodigo, codigoRastreio } = req.body;
            const codigoFinal = rastreioCodigo || codigoRastreio;
            const pedidoAtualizado = await prisma_1.prisma.pedido.update({
                where: { id },
                data: {
                    codigoRastreio: codigoFinal,
                },
            });
            const io = (0, socket_1.getIO)();
            if (io) {
                if (pedidoAtualizado.userId) {
                    io.to(`usuario_${pedidoAtualizado.userId}`).emit('pedidoRastreioAtualizado', pedidoAtualizado);
                }
                io.emit('pedidoRastreioAtualizado', pedidoAtualizado);
            }
            return res.status(200).json({
                message: 'Código de rastreio atualizado com sucesso!',
                pedido: pedidoAtualizado,
            });
        }
        catch (error) {
            console.error('Erro ao atualizar código de rastreio:', error);
            return res.status(500).json({ message: 'Erro ao salvar o código de rastreio.' });
        }
    },
    // 6. Atualizar Pagamento Existente (PIX direto no modal)
    async atualizarPagamentoExistente(req, res) {
        try {
            const { id } = req.params;
            const userIdLogado = req.userId || req.user?.id || req.user?.userId;
            const pedido = await prisma_1.prisma.pedido.findFirst({
                where: { id: String(id), userId: Number(userIdLogado) },
                include: { itens: true },
            });
            if (!pedido)
                return res.status(404).json({ message: 'Pedido não encontrado.' });
            const user = await prisma_1.prisma.user.findUnique({ where: { id: Number(userIdLogado) } });
            const docBruto = pedido.clienteCpf || user?.cpf || '';
            const documentoLimpo = (0, documento_1.limparDocumento)(docBruto);
            const isCnpj = pedido.tipoFaturamento === 'PJ' || (0, documento_1.validarCnpjAlfanumerico)(documentoLimpo);
            const identificacaoMp = resolverIdentificacaoMercadoPago(isCnpj, documentoLimpo);
            const expiracaoPixDate = new Date(Date.now() + 15 * 60 * 1000);
            const paymentBody = {
                external_reference: pedido.id,
                transaction_amount: Number(pedido.valorTotal),
                description: `Refazendo pagamento Pedido #${pedido.id.slice(0, 8)}`,
                notification_url: `${BACKEND_URL}/api/webhooks/mercadopago`,
                payment_method_id: 'pix',
                date_of_expiration: expiracaoPixDate.toISOString(),
                payer: {
                    email: pedido.clienteEmail || user?.email || 'cliente@ninhodepromessas.com.br',
                    first_name: (user?.nome || pedido.clienteNome || 'Cliente').trim().split(' ')[0],
                    last_name: (user?.sobrenome || '').trim(),
                    identification: {
                        type: identificacaoMp.type,
                        number: identificacaoMp.number,
                    },
                },
            };
            const mpResponse = await paymentClient.create({ body: paymentBody });
            const pedidoAtualizado = await prisma_1.prisma.pedido.update({
                where: { id: pedido.id },
                data: {
                    mpPaymentId: String(mpResponse.id),
                    status: 'PENDENTE',
                    expiraEm: expiracaoPixDate,
                    metodoPagamento: 'pix',
                    createdAt: new Date(),
                    historicoStatus: {
                        create: {
                            status: 'PENDENTE',
                            observacao: 'Novo código PIX gerado para nova tentativa de pagamento (expira em 15 min).',
                        },
                    },
                },
                include: { itens: true, historicoStatus: { orderBy: { data: 'asc' } } },
            });
            const io = (0, socket_1.getIO)();
            if (io && userIdLogado) {
                io.to(`usuario_${Number(userIdLogado)}`).emit('pedidoAtualizado', pedidoAtualizado);
                io.emit('pedidoAtualizado', pedidoAtualizado);
            }
            return res.status(200).json({
                success: true,
                sucesso: true,
                pedido: {
                    ...pedidoAtualizado,
                    ...(0, notaFiscalController_1.formatarPedidoFiscal)(pedidoAtualizado),
                    qrCodePix: mpResponse.point_of_interaction?.transaction_data?.qr_code,
                    qrCodeBase64Pix: mpResponse.point_of_interaction?.transaction_data?.qr_code_base64,
                },
            });
        }
        catch (error) {
            console.error('Erro ao atualizar pagamento:', error);
            return res
                .status(500)
                .json({ message: 'Erro ao processar pagamento.', error: error.message });
        }
    },
};
