"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.clienteAdminController = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma_1 = require("../lib/prisma");
const documento_1 = require("../utils/documento");
const STATUS_CONSIDERADOS_LT = ['PAGO', 'EM_SEPARACAO', 'ENVIADO', 'ENTREGUE'];
const onlyDigits = (value) => (value ? String(value).replace(/\D/g, '') : '');
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');
function normalizarTipoEndereco(tipo) {
    const upper = String(tipo || '').trim().toUpperCase();
    if (upper === 'FISCAL')
        return 'FISCAL';
    if (upper === 'ENTREGA')
        return 'ENTREGA';
    return 'AMBOS';
}
function extrairEnderecosPorTipo(enderecos = [], enderecoFiscalEmpresa) {
    const ordenados = [...enderecos].sort((a, b) => {
        if (Boolean(b?.principal) !== Boolean(a?.principal)) {
            return Number(Boolean(b?.principal)) - Number(Boolean(a?.principal));
        }
        return new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime();
    });
    const ultimoEnderecoFiscal = enderecoFiscalEmpresa ||
        ordenados.find((e) => {
            const t = normalizarTipoEndereco(e?.tipo);
            return t === 'FISCAL' || t === 'AMBOS';
        }) ||
        ordenados[0] ||
        null;
    const ultimoEnderecoEntrega = ordenados.find((e) => normalizarTipoEndereco(e?.tipo) === 'ENTREGA') ||
        ordenados.find((e) => normalizarTipoEndereco(e?.tipo) === 'AMBOS') ||
        ultimoEnderecoFiscal ||
        null;
    return {
        enderecos: ordenados,
        ultimoEnderecoFiscal,
        ultimoEnderecoEntrega,
    };
}
function validarCpf(cpfRaw) {
    const cpf = onlyDigits(cpfRaw);
    if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf))
        return false;
    let soma = 0;
    for (let i = 0; i < 9; i++) {
        soma += Number(cpf[i]) * (10 - i);
    }
    let resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    if (resto !== Number(cpf[9]))
        return false;
    soma = 0;
    for (let i = 0; i < 10; i++) {
        soma += Number(cpf[i]) * (11 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11)
        resto = 0;
    return resto === Number(cpf[10]);
}
function obterAdminId(req) {
    const raw = req.admin?.id ||
        req.admin?.adminId ||
        req.user?.id ||
        req.user?.adminId;
    const num = raw ? Number(raw) : NaN;
    return Number.isInteger(num) && num > 0 ? num : null;
}
exports.clienteAdminController = {
    async listarClientes(req, res) {
        try {
            const busca = cleanText(String(req.query.busca || ''));
            const segmento = cleanText(String(req.query.segmento || 'todos'));
            const tamanho = cleanText(String(req.query.tamanho || '')).toUpperCase();
            const diasInativo = Number(req.query.diasInativo || 30);
            const buscaDigitos = onlyDigits(busca);
            const buscaAlfanum = (0, documento_1.limparDocumento)(busca);
            const where = {};
            if (busca) {
                where.OR = [
                    { nome: { contains: busca } },
                    { sobrenome: { contains: busca } },
                    { email: { contains: busca } },
                    { telefone: { contains: busca } },
                    ...(buscaDigitos ? [{ cpf: { contains: buscaDigitos } }] : []),
                    ...(buscaAlfanum
                        ? [{ empresa: { is: { cnpj: { contains: buscaAlfanum } } } }]
                        : []),
                ];
            }
            const clientes = await prisma_1.prisma.user.findMany({
                where,
                select: {
                    id: true,
                    nome: true,
                    sobrenome: true,
                    cpf: true,
                    email: true,
                    telefone: true,
                    dataNascimento: true,
                    sexo: true,
                    receberNovidades: true,
                    createdAt: true,
                    empresa: {
                        select: {
                            id: true,
                            cnpj: true,
                            razaoSocial: true,
                            nomeFantasia: true,
                            indicadorIE: true,
                            inscricaoEstadual: true,
                            enderecoFiscal: true,
                        },
                    },
                    enderecos: {
                        orderBy: [{ principal: 'desc' }, { createdAt: 'desc' }],
                    },
                    pedidos: {
                        select: {
                            id: true,
                            numeroPedido: true,
                            status: true,
                            valorTotal: true,
                            createdAt: true,
                            itens: {
                                select: {
                                    quantidade: true,
                                    tamanho: { select: { nome: true } },
                                },
                            },
                        },
                        orderBy: { createdAt: 'desc' },
                    },
                    _count: {
                        select: {
                            pedidos: true,
                            anotacoes: true,
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
            });
            const limiteInatividade = new Date(Date.now() - (Number.isFinite(diasInativo) && diasInativo > 0 ? diasInativo : 30) * 24 * 60 * 60 * 1000);
            let enriquecidos = clientes.map((c) => {
                const pedidosValidos = c.pedidos.filter((p) => STATUS_CONSIDERADOS_LT.includes(p.status));
                const ltv = pedidosValidos.reduce((acc, p) => acc + Number(p.valorTotal || 0), 0);
                const ultimoPedido = c.pedidos[0] || null;
                const ultimoPedidoPago = pedidosValidos[0] || null;
                const tamanhosComprados = Array.from(new Set(pedidosValidos.flatMap((p) => p.itens.map((i) => i.tamanho?.nome).filter((n) => Boolean(n)))));
                const { enderecos: enderecosInfo } = extrairEnderecosPorTipo(c.enderecos || [], c.empresa?.enderecoFiscal || null);
                const { pedidos, ...restoCliente } = c;
                return {
                    ...restoCliente,
                    ativo: restoCliente.ativo !== undefined ? Boolean(restoCliente.ativo) : true,
                    enderecos: enderecosInfo,
                    ultimoEnderecoFiscal: enderecosInfo.find((e) => {
                        const t = normalizarTipoEndereco(e?.tipo);
                        return t === 'FISCAL' || t === 'AMBOS';
                    }) || c.empresa?.enderecoFiscal || enderecosInfo[0] || null,
                    ultimoEnderecoEntrega: enderecosInfo.find((e) => normalizarTipoEndereco(e?.tipo) === 'ENTREGA') ||
                        enderecosInfo.find((e) => normalizarTipoEndereco(e?.tipo) === 'AMBOS') ||
                        enderecosInfo[0] ||
                        null,
                    ltv: Number(ltv.toFixed(2)),
                    totalPedidos: c._count.pedidos,
                    totalPedidosPagos: pedidosValidos.length,
                    totalAnotacoes: c._count.anotacoes,
                    ultimoPedidoData: ultimoPedido?.createdAt || ultimoPedidoPago?.createdAt || null,
                    ultimoPedidoNumero: ultimoPedido?.numeroPedido || ultimoPedidoPago?.numeroPedido || null,
                    tamanhosComprados,
                };
            });
            if (tamanho && tamanho !== 'TODOS') {
                enriquecidos = enriquecidos.filter((c) => c.tamanhosComprados.some((t) => t.toUpperCase() === tamanho));
            }
            if (segmento === 'vip') {
                enriquecidos = enriquecidos
                    .filter((c) => c.totalPedidosPagos >= 2 || c.ltv >= 200)
                    .sort((a, b) => b.ltv - a.ltv);
            }
            else if (segmento === 'inativos') {
                enriquecidos = enriquecidos.filter((c) => {
                    if (!c.ultimoPedidoData)
                        return new Date(c.createdAt) < limiteInatividade;
                    return new Date(c.ultimoPedidoData) < limiteInatividade;
                });
            }
            else if (segmento === 'com_empresa') {
                enriquecidos = enriquecidos.filter((c) => Boolean(c.empresa));
            }
            else if (segmento === 'recebe_novidades') {
                enriquecidos = enriquecidos.filter((c) => c.receberNovidades);
            }
            return res.status(200).json(enriquecidos);
        }
        catch (error) {
            console.error('Erro ao listar clientes no admin:', error);
            return res.status(500).json({ message: 'Erro interno ao buscar clientes.' });
        }
    },
    async buscarFichaCompleta(req, res) {
        try {
            const clienteId = Number(req.params.id);
            if (!Number.isInteger(clienteId) || clienteId <= 0) {
                return res.status(400).json({ message: 'ID do cliente inválido.' });
            }
            const cliente = await prisma_1.prisma.user.findUnique({
                where: { id: clienteId },
                select: {
                    id: true,
                    nome: true,
                    sobrenome: true,
                    cpf: true,
                    email: true,
                    telefone: true,
                    dataNascimento: true,
                    sexo: true,
                    receberNovidades: true,
                    blingContatoId: true,
                    createdAt: true,
                    updatedAt: true,
                    empresa: {
                        include: {
                            enderecoFiscal: true,
                        },
                    },
                    enderecos: {
                        orderBy: [{ principal: 'desc' }, { createdAt: 'desc' }],
                    },
                    anotacoes: {
                        include: {
                            admin: { select: { id: true, nome: true } },
                        },
                        orderBy: { createdAt: 'desc' },
                    },
                    pedidos: {
                        include: {
                            endereco: true,
                            enderecoFiscal: true,
                            itens: {
                                include: {
                                    produto: {
                                        select: {
                                            id: true,
                                            nome: true,
                                            imagens: { orderBy: { ordem: 'asc' }, take: 1 },
                                        },
                                    },
                                    tamanho: { select: { id: true, nome: true } },
                                    cor: { select: { id: true, nome: true, hex: true } },
                                },
                            },
                            historicoStatus: {
                                orderBy: { data: 'desc' },
                            },
                        },
                        orderBy: { createdAt: 'desc' },
                    },
                },
            });
            if (!cliente) {
                return res.status(404).json({ message: 'Cliente não encontrado.' });
            }
            const pedidosValidos = cliente.pedidos.filter((p) => STATUS_CONSIDERADOS_LT.includes(p.status));
            const ltv = pedidosValidos.reduce((acc, p) => acc + Number(p.valorTotal || 0), 0);
            const ticketMedio = pedidosValidos.length > 0 ? ltv / pedidosValidos.length : 0;
            const ultimoPedido = cliente.pedidos[0] || null;
            const ultimoPedidoPago = pedidosValidos[0] || null;
            const ultimoPedidoData = ultimoPedido?.createdAt || ultimoPedidoPago?.createdAt || null;
            const ultimoPedidoNumero = ultimoPedido?.numeroPedido || ultimoPedidoPago?.numeroPedido || null;
            const { enderecos: enderecosInfo, ultimoEnderecoFiscal, ultimoEnderecoEntrega } = extrairEnderecosPorTipo(cliente.enderecos || [], cliente.empresa?.enderecoFiscal || null);
            const serializado = {
                ...cliente,
                ativo: cliente.ativo !== undefined ? Boolean(cliente.ativo) : true,
                blingContatoId: cliente.blingContatoId ? cliente.blingContatoId.toString() : null,
                enderecos: enderecosInfo,
                ultimoEnderecoFiscal,
                ultimoEnderecoEntrega,
                ultimoPedidoData,
                ultimoPedidoNumero,
                empresa: cliente.empresa
                    ? {
                        ...cliente.empresa,
                        blingContatoId: cliente.empresa.blingContatoId
                            ? cliente.empresa.blingContatoId.toString()
                            : null,
                    }
                    : null,
                pedidos: cliente.pedidos.map((p) => ({
                    ...p,
                    blingNfeId: p.blingNfeId ? p.blingNfeId.toString() : null,
                })),
                resumoCrm: {
                    ltv: Number(ltv.toFixed(2)),
                    ticketMedio: Number(ticketMedio.toFixed(2)),
                    totalPedidos: cliente.pedidos.length,
                    totalPedidosPagos: pedidosValidos.length,
                    ultimoPedidoData,
                    ultimoPedidoNumero,
                },
            };
            return res.status(200).json(serializado);
        }
        catch (error) {
            console.error('Erro ao buscar ficha completa do cliente:', error);
            return res.status(500).json({ message: 'Erro interno ao carregar ficha do cliente.' });
        }
    },
    async atualizarCliente(req, res) {
        try {
            const clienteId = Number(req.params.id);
            if (!Number.isInteger(clienteId) || clienteId <= 0) {
                return res.status(400).json({ message: 'ID do cliente inválido.' });
            }
            const adminId = obterAdminId(req);
            const clienteAtual = await prisma_1.prisma.user.findUnique({
                where: { id: clienteId },
                include: { empresa: true },
            });
            if (!clienteAtual) {
                return res.status(404).json({ message: 'Cliente não encontrado.' });
            }
            const { nome, sobrenome, cpf, email, telefone, dataNascimento, sexo, receberNovidades, novaSenha, empresa, } = req.body;
            const updateUserData = {};
            if (nome !== undefined) {
                const nomeLimpo = cleanText(nome);
                if (!nomeLimpo)
                    return res.status(400).json({ message: 'Nome é obrigatório.' });
                updateUserData.nome = nomeLimpo;
            }
            if (sobrenome !== undefined) {
                const sobrenomeLimpo = cleanText(sobrenome);
                if (!sobrenomeLimpo)
                    return res.status(400).json({ message: 'Sobrenome é obrigatório.' });
                updateUserData.sobrenome = sobrenomeLimpo;
            }
            if (email !== undefined) {
                const emailLimpo = cleanText(email).toLowerCase();
                if (!emailLimpo || !emailLimpo.includes('@')) {
                    return res.status(400).json({ message: 'E-mail inválido.' });
                }
                const emailDuplicado = await prisma_1.prisma.user.findFirst({
                    where: { email: emailLimpo, id: { not: clienteId } },
                    select: { id: true },
                });
                if (emailDuplicado) {
                    return res.status(409).json({ message: 'Já existe outro cliente cadastrado com este e-mail.' });
                }
                updateUserData.email = emailLimpo;
            }
            if (telefone !== undefined) {
                updateUserData.telefone = onlyDigits(telefone);
            }
            if (dataNascimento !== undefined) {
                updateUserData.dataNascimento = dataNascimento ? new Date(dataNascimento) : null;
            }
            if (sexo !== undefined) {
                updateUserData.sexo = cleanText(sexo) || null;
            }
            if (receberNovidades !== undefined) {
                updateUserData.receberNovidades = Boolean(receberNovidades);
            }
            if (cpf !== undefined) {
                const cpfLimpo = onlyDigits(cpf);
                if (!validarCpf(cpfLimpo)) {
                    return res.status(400).json({ message: 'CPF inválido. Verifique os dígitos informados.' });
                }
                const cpfDuplicado = await prisma_1.prisma.user.findFirst({
                    where: { cpf: cpfLimpo, id: { not: clienteId } },
                    select: { id: true },
                });
                if (cpfDuplicado) {
                    return res.status(409).json({ message: 'Já existe outro cliente cadastrado com este CPF.' });
                }
                updateUserData.cpf = cpfLimpo;
            }
            if (novaSenha !== undefined && String(novaSenha).trim() !== '') {
                const senhaTexto = String(novaSenha);
                if (senhaTexto.length < 8) {
                    return res.status(400).json({ message: 'A nova senha deve ter no mínimo 8 dígitos.' });
                }
                updateUserData.senhaHash = await bcryptjs_1.default.hash(senhaTexto, 8);
            }
            await prisma_1.prisma.$transaction(async (tx) => {
                if (Object.keys(updateUserData).length > 0) {
                    await tx.user.update({
                        where: { id: clienteId },
                        data: updateUserData,
                    });
                }
                if (empresa && typeof empresa === 'object') {
                    const cnpjLimpo = (0, documento_1.limparDocumento)(empresa.cnpj);
                    const razaoSocial = cleanText(empresa.razaoSocial);
                    if (!cnpjLimpo && !razaoSocial && !clienteAtual.empresa) {
                        return;
                    }
                    if (!(0, documento_1.validarCnpjAlfanumerico)(cnpjLimpo)) {
                        throw new Error('CNPJ_INVALIDO');
                    }
                    if (!razaoSocial) {
                        throw new Error('RAZAO_SOCIAL_OBRIGATORIA');
                    }
                    const cnpjDuplicado = await tx.empresa.findFirst({
                        where: {
                            cnpj: cnpjLimpo,
                            userId: { not: clienteId },
                        },
                        select: { id: true },
                    });
                    if (cnpjDuplicado) {
                        throw new Error('CNPJ_DUPLICADO');
                    }
                    const indicadorIE = empresa.indicadorIE || 'NAO_CONTRIBUINTE';
                    const dadosEmpresa = {
                        cnpj: cnpjLimpo,
                        razaoSocial,
                        nomeFantasia: cleanText(empresa.nomeFantasia) || null,
                        indicadorIE,
                        inscricaoEstadual: indicadorIE === 'CONTRIBUINTE'
                            ? cleanText(empresa.inscricaoEstadual) || null
                            : null,
                    };
                    if (clienteAtual.empresa) {
                        await tx.empresa.update({
                            where: { userId: clienteId },
                            data: dadosEmpresa,
                        });
                    }
                    else {
                        await tx.empresa.create({
                            data: {
                                userId: clienteId,
                                ...dadosEmpresa,
                            },
                        });
                    }
                }
                if (adminId) {
                    await tx.logAtividade.create({
                        data: {
                            adminId,
                            acao: `Alterou dados cadastrais do cliente #${clienteId} (${updateUserData.nome || clienteAtual.nome})`,
                        },
                    });
                }
            });
            const atualizado = await prisma_1.prisma.user.findUnique({
                where: { id: clienteId },
                select: {
                    id: true,
                    nome: true,
                    sobrenome: true,
                    cpf: true,
                    email: true,
                    telefone: true,
                    dataNascimento: true,
                    sexo: true,
                    receberNovidades: true,
                    empresa: true,
                    enderecos: {
                        orderBy: [{ principal: 'desc' }, { createdAt: 'desc' }],
                    },
                },
            });
            return res.status(200).json({
                message: 'Dados do cliente atualizados com sucesso.',
                cliente: atualizado,
            });
        }
        catch (error) {
            if (error?.message === 'CNPJ_INVALIDO') {
                return res.status(400).json({
                    message: 'CNPJ inválido. Informe um CNPJ válido com 14 caracteres (números ou letras/números).',
                });
            }
            if (error?.message === 'RAZAO_SOCIAL_OBRIGATORIA') {
                return res.status(400).json({ message: 'Razão social é obrigatória para cadastro PJ.' });
            }
            if (error?.message === 'CNPJ_DUPLICADO') {
                return res.status(409).json({ message: 'Já existe outro cliente cadastrado com este CNPJ.' });
            }
            console.error('Erro ao atualizar dados do cliente:', error);
            return res.status(500).json({ message: 'Erro interno ao atualizar dados do cliente.' });
        }
    },
    async criarAnotacao(req, res) {
        try {
            const clienteId = Number(req.params.id);
            if (!Number.isInteger(clienteId) || clienteId <= 0) {
                return res.status(400).json({ message: 'ID do cliente inválido.' });
            }
            const adminId = obterAdminId(req);
            if (!adminId) {
                return res.status(401).json({ message: 'Administrador não autenticado.' });
            }
            const texto = cleanText(req.body?.texto);
            const tipo = cleanText(req.body?.tipo || 'OBSERVACAO').toUpperCase();
            if (!texto) {
                return res.status(400).json({ message: 'O texto da anotação é obrigatório.' });
            }
            const clienteExiste = await prisma_1.prisma.user.findUnique({
                where: { id: clienteId },
                select: { id: true, nome: true },
            });
            if (!clienteExiste) {
                return res.status(404).json({ message: 'Cliente não encontrado.' });
            }
            const anotacao = await prisma_1.prisma.clienteAnotacao.create({
                data: {
                    clienteId,
                    adminId,
                    tipo,
                    texto,
                },
                include: {
                    admin: { select: { id: true, nome: true } },
                },
            });
            await prisma_1.prisma.logAtividade.create({
                data: {
                    adminId,
                    acao: `Registrou anotação no CRM do cliente #${clienteId} (${clienteExiste.nome})`,
                },
            });
            return res.status(201).json(anotacao);
        }
        catch (error) {
            console.error('Erro ao criar anotação do cliente:', error);
            return res.status(500).json({ message: 'Erro interno ao salvar anotação.' });
        }
    },
    async excluirAnotacao(req, res) {
        try {
            const clienteId = Number(req.params.id);
            const anotacaoId = cleanText(String(req.params.anotacaoId || ''));
            if (!Number.isInteger(clienteId) || clienteId <= 0 || !anotacaoId) {
                return res.status(400).json({ message: 'Parâmetros inválidos.' });
            }
            const existente = await prisma_1.prisma.clienteAnotacao.findFirst({
                where: { id: anotacaoId, clienteId },
            });
            if (!existente) {
                return res.status(404).json({ message: 'Anotação não encontrada.' });
            }
            await prisma_1.prisma.clienteAnotacao.delete({
                where: { id: anotacaoId },
            });
            return res.status(200).json({ message: 'Anotação removida com sucesso.' });
        }
        catch (error) {
            console.error('Erro ao excluir anotação do cliente:', error);
            return res.status(500).json({ message: 'Erro interno ao remover anotação.' });
        }
    },
};
