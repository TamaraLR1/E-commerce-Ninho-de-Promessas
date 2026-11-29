"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
const crypto_1 = __importDefault(require("crypto"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const nodemailer_1 = __importDefault(require("nodemailer"));
const prisma_1 = require("../lib/prisma");
const documento_1 = require("../utils/documento");
const UFS_VALIDAS = new Set([
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
    'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
    'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);
const onlyDigits = (value) => (value ? value.replace(/\D/g, '') : '');
const cleanText = (value) => (typeof value === 'string' ? value.trim() : '');
function validarCpf(cpfRaw) {
    const cpf = onlyDigits(cpfRaw);
    if (cpf.length !== 11)
        return false;
    if (/^(\d)\1{10}$/.test(cpf))
        return false;
    let soma = 0;
    for (let i = 0; i < 9; i++) {
        soma += Number(cpf[i]) * (10 - i);
    }
    let resto = (soma * 10) % 11;
    if (resto === 10)
        resto = 0;
    if (resto !== Number(cpf[9]))
        return false;
    soma = 0;
    for (let i = 0; i < 10; i++) {
        soma += Number(cpf[i]) * (11 - i);
    }
    resto = (soma * 10) % 11;
    if (resto === 10)
        resto = 0;
    return resto === Number(cpf[10]);
}
function validarTelefone(telRaw) {
    const digits = onlyDigits(telRaw);
    return digits.length === 10 || digits.length === 11;
}
function parseDataNascimento(valor) {
    if (!valor)
        return null;
    const texto = String(valor).trim();
    if (!texto)
        return null;
    const matchIsoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    if (matchIsoDate) {
        const ano = Number(matchIsoDate[1]);
        const mes = Number(matchIsoDate[2]) - 1;
        const dia = Number(matchIsoDate[3]);
        return new Date(Date.UTC(ano, mes, dia, 12, 0, 0));
    }
    const parsed = new Date(texto);
    return isNaN(parsed.getTime()) ? null : parsed;
}
function gerarTokenRecuperacao() {
    const tokenPuro = crypto_1.default.randomBytes(32).toString('hex');
    const tokenHash = crypto_1.default.createHash('sha256').update(tokenPuro).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutos
    return { tokenPuro, tokenHash, expiresAt };
}
async function enviarEmailRecuperacaoSenha(destinatario, nome, link) {
    const transporter = nodemailer_1.default.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
        },
    });
    const remetente = process.env.MAIL_FROM || process.env.SMTP_USER;
    await transporter.sendMail({
        from: remetente,
        to: destinatario,
        subject: 'Recuperação de senha - Ninho de Promessas',
        html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #222;">
        <p>Olá, ${nome}!</p>
        <p>Recebemos uma solicitação para redefinir a senha da sua conta.</p>
        <p>Clique no link abaixo para criar uma nova senha (válido por 30 minutos):</p>
        <p><a href="${link}">${link}</a></p>
        <p>Se você não solicitou a alteração, ignore este e-mail.</p>
      </div>
    `,
    });
}
class AuthController {
    async register(req, res) {
        const { tipoPessoa = 'PF', nome, sobrenome, cpf, email, telefone, senha, confirmarSenha, dataNascimento, sexo, receberNovidades, 
        // Campos PJ
        cnpj, razaoSocial, nomeFantasia, indicadorIE, inscricaoEstadual, 
        // Endereço Fiscal (obrigatório quando PJ; opcional quando PF)
        cep, rua, numero, complemento, bairro, cidade, estado, codigoIbge, } = req.body;
        const nomeLimpo = cleanText(nome);
        const sobrenomeLimpo = cleanText(sobrenome);
        const emailLimpo = cleanText(email).toLowerCase();
        const cleanCpf = onlyDigits(cpf);
        const cleanTelefone = onlyDigits(telefone);
        const cleanCnpj = (0, documento_1.limparDocumento)(cnpj);
        const cleanCep = onlyDigits(cep);
        const ufLimpa = cleanText(estado).toUpperCase();
        const razaoSocialLimpa = cleanText(razaoSocial);
        const nomeFantasiaLimpo = cleanText(nomeFantasia);
        const ruaLimpa = cleanText(rua);
        const numeroLimpo = cleanText(numero);
        const complementoLimpo = cleanText(complemento);
        const bairroLimpo = cleanText(bairro);
        const cidadeLimpa = cleanText(cidade);
        const ieLimpa = cleanText(inscricaoEstadual);
        const ibgeLimpo = onlyDigits(codigoIbge);
        if (!senha || senha.length < 8) {
            return res.status(400).json({ error: 'A senha deve ter no mínimo 8 dígitos.' });
        }
        if (senha !== confirmarSenha) {
            return res.status(400).json({ error: 'As senhas não conferem.' });
        }
        if (!nomeLimpo || !sobrenomeLimpo || !cleanCpf || !emailLimpo || !cleanTelefone) {
            return res.status(400).json({ error: 'Preencha todos os campos obrigatórios.' });
        }
        if (!validarCpf(cleanCpf)) {
            return res.status(400).json({ error: 'Informe um CPF válido.' });
        }
        if (!validarTelefone(cleanTelefone)) {
            return res.status(400).json({ error: 'Informe um telefone válido com DDD (10 ou 11 dígitos).' });
        }
        const temEnderecoFiscalPreenchido = cleanCep.length === 8 ||
            Boolean(ruaLimpa) ||
            Boolean(numeroLimpo) ||
            Boolean(bairroLimpo) ||
            Boolean(cidadeLimpa);
        if (tipoPessoa === 'PJ') {
            if (!cleanCnpj ||
                !razaoSocialLimpa ||
                cleanCep.length !== 8 ||
                !ruaLimpa ||
                !numeroLimpo ||
                !bairroLimpo ||
                !cidadeLimpa ||
                !UFS_VALIDAS.has(ufLimpa)) {
                return res.status(400).json({
                    error: 'Para Pessoa Jurídica, preencha CNPJ, Razão Social e o endereço fiscal completo com CEP (8 dígitos) e UF válidos.',
                });
            }
            if (!(0, documento_1.validarCnpjAlfanumerico)(cleanCnpj)) {
                return res.status(400).json({
                    error: 'Informe um CNPJ válido com 14 caracteres (números ou letras/números).',
                });
            }
            if (indicadorIE === 'CONTRIBUINTE' && ieLimpa.length < 2) {
                return res.status(400).json({
                    error: 'Informe uma Inscrição Estadual válida para contribuintes do ICMS.',
                });
            }
        }
        else if (temEnderecoFiscalPreenchido) {
            if (cleanCep.length !== 8 ||
                !ruaLimpa ||
                !numeroLimpo ||
                !bairroLimpo ||
                !cidadeLimpa ||
                !UFS_VALIDAS.has(ufLimpa)) {
                return res.status(400).json({
                    error: 'Preencha o endereço fiscal completo com CEP (8 dígitos), Rua, Número, Bairro, Cidade e UF válidos.',
                });
            }
        }
        try {
            const userByEmail = await prisma_1.prisma.user.findUnique({ where: { email: emailLimpo } });
            if (userByEmail) {
                return res.status(400).json({ error: 'E-mail já cadastrado.' });
            }
            const userByCpf = await prisma_1.prisma.user.findUnique({ where: { cpf: cleanCpf } });
            if (userByCpf) {
                return res.status(400).json({ error: 'Este CPF já está cadastrado em nossa base de dados.' });
            }
            if (tipoPessoa === 'PJ') {
                const empresaByCnpj = await prisma_1.prisma.empresa.findUnique({ where: { cnpj: cleanCnpj } });
                if (empresaByCnpj) {
                    return res.status(400).json({ error: 'Este CNPJ já está cadastrado em nossa base de dados.' });
                }
            }
            const senhaHash = await bcryptjs_1.default.hash(senha, 8);
            const formattedDataNascimento = parseDataNascimento(dataNascimento);
            const createdUser = await prisma_1.prisma.$transaction(async (tx) => {
                const newUser = await tx.user.create({
                    data: {
                        nome: nomeLimpo,
                        sobrenome: sobrenomeLimpo,
                        cpf: cleanCpf,
                        email: emailLimpo,
                        telefone: cleanTelefone,
                        senhaHash,
                        dataNascimento: formattedDataNascimento,
                        sexo: cleanText(sexo) || null,
                        receberNovidades: Boolean(receberNovidades),
                    },
                });
                let enderecoFiscalIdCriado = null;
                if (tipoPessoa === 'PJ' || temEnderecoFiscalPreenchido) {
                    const enderecoFiscal = await tx.endereco.create({
                        data: {
                            tipo: 'FISCAL',
                            principal: true,
                            destinatario: tipoPessoa === 'PJ' ? razaoSocialLimpa : `${nomeLimpo} ${sobrenomeLimpo}`,
                            cep: cleanCep,
                            rua: ruaLimpa,
                            numero: numeroLimpo,
                            complemento: complementoLimpo || null,
                            bairro: bairroLimpo,
                            cidade: cidadeLimpa,
                            estado: ufLimpa,
                            codigoIbge: ibgeLimpo.length === 7 ? ibgeLimpo : null,
                            userId: newUser.id,
                        },
                    });
                    enderecoFiscalIdCriado = enderecoFiscal.id;
                }
                if (tipoPessoa === 'PJ') {
                    await tx.empresa.create({
                        data: {
                            userId: newUser.id,
                            cnpj: cleanCnpj,
                            razaoSocial: razaoSocialLimpa,
                            nomeFantasia: nomeFantasiaLimpo || null,
                            indicadorIE: indicadorIE || 'NAO_CONTRIBUINTE',
                            inscricaoEstadual: indicadorIE === 'CONTRIBUINTE' ? ieLimpa : null,
                            enderecoFiscalId: enderecoFiscalIdCriado,
                        },
                    });
                }
                return newUser;
            });
            return res.status(201).json({
                message: 'Usuário cadastrado com sucesso!',
                user: {
                    id: createdUser.id,
                    nome: createdUser.nome,
                    email: createdUser.email,
                },
            });
        }
        catch (error) {
            if (error.code === 'P2002') {
                const campo = error.meta?.target?.[0];
                if (campo === 'cpf') {
                    return res.status(400).json({ error: 'Este CPF já está cadastrado em nossa base de dados.' });
                }
                if (campo === 'cnpj') {
                    return res.status(400).json({ error: 'Este CNPJ já está cadastrado em nossa base de dados.' });
                }
                if (campo === 'email') {
                    return res.status(400).json({ error: 'E-mail já cadastrado.' });
                }
                return res.status(400).json({ error: 'Este registro já existe no sistema.' });
            }
            console.error('Erro ao cadastrar usuário:', error);
            return res.status(500).json({ error: 'Erro interno ao cadastrar usuário.' });
        }
    }
    async login(req, res) {
        try {
            const { email, senha } = req.body;
            const emailLimpo = cleanText(email).toLowerCase();
            if (!emailLimpo || !senha) {
                return res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
            }
            const user = await prisma_1.prisma.user.findUnique({ where: { email: emailLimpo } });
            if (!user) {
                return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
            }
            const passwordMatch = await bcryptjs_1.default.compare(senha, user.senhaHash);
            if (!passwordMatch) {
                return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
            }
            const secret = process.env.JWT_SECRET;
            if (!secret) {
                console.error('JWT_SECRET não configurado no ambiente.');
                return res.status(500).json({ error: 'Erro de configuração de autenticação.' });
            }
            const token = jsonwebtoken_1.default.sign({ id: user.id }, secret, { expiresIn: '1d' });
            const isProduction = process.env.NODE_ENV === 'production';
            const oneDayInMs = 24 * 60 * 60 * 1000;
            res.cookie('token', token, {
                httpOnly: true,
                secure: isProduction,
                sameSite: 'lax',
                path: '/',
                maxAge: oneDayInMs,
            });
            return res.json({
                user: {
                    id: user.id,
                    nome: user.nome,
                    email: user.email,
                },
            });
        }
        catch (error) {
            console.error('Erro ao realizar login:', error);
            return res.status(500).json({ error: 'Erro interno ao realizar login.' });
        }
    }
    async logout(req, res) {
        try {
            const isProduction = process.env.NODE_ENV === 'production';
            res.clearCookie('token', {
                httpOnly: true,
                secure: isProduction,
                sameSite: 'lax',
                path: '/',
            });
            return res.status(200).json({ message: 'Logout realizado com sucesso.' });
        }
        catch (error) {
            console.error(error);
            return res.status(500).json({ message: 'Erro interno ao realizar logout.' });
        }
    }
    async forgotPassword(req, res) {
        const emailLimpo = cleanText(req.body?.email).toLowerCase();
        if (!emailLimpo) {
            return res.status(400).json({ error: 'Informe o seu e-mail.' });
        }
        const respostaPadrao = {
            message: 'Se este e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.',
        };
        try {
            const user = await prisma_1.prisma.user.findUnique({
                where: { email: emailLimpo },
                select: { id: true, nome: true, email: true },
            });
            if (!user) {
                return res.status(200).json(respostaPadrao);
            }
            const { tokenPuro, tokenHash, expiresAt } = gerarTokenRecuperacao();
            await prisma_1.prisma.$transaction([
                prisma_1.prisma.passwordResetToken.updateMany({
                    where: { userId: user.id, usedAt: null },
                    data: { usedAt: new Date() },
                }),
                prisma_1.prisma.passwordResetToken.create({
                    data: {
                        userId: user.id,
                        tokenHash,
                        expiresAt,
                    },
                }),
            ]);
            const originHeader = typeof req.headers.origin === 'string' && req.headers.origin.trim()
                ? req.headers.origin.trim()
                : '';
            const frontendUrl = (process.env.FRONTEND_URL ||
                originHeader ||
                'http://localhost:5173').replace(/\/+$/, '');
            const linkRecuperacao = `${frontendUrl}/redefinir-senha?token=${tokenPuro}`;
            await enviarEmailRecuperacaoSenha(user.email, user.nome, linkRecuperacao);
            return res.status(200).json(respostaPadrao);
        }
        catch (error) {
            console.error('Erro ao solicitar recuperação de senha:', error);
            return res.status(500).json({ error: 'Erro interno ao processar a solicitação de recuperação de senha.' });
        }
    }
    async resetPassword(req, res) {
        const tokenLimpo = cleanText(req.body?.token);
        const novaSenha = typeof req.body?.novaSenha === 'string' ? req.body.novaSenha : '';
        const confirmarSenha = req.body?.confirmarSenha;
        if (!tokenLimpo) {
            return res.status(400).json({ error: 'Token de recuperação ausente ou inválido.' });
        }
        if (!novaSenha || novaSenha.length < 8) {
            return res.status(400).json({ error: 'A nova senha deve ter no mínimo 8 dígitos.' });
        }
        if (confirmarSenha !== undefined && novaSenha !== confirmarSenha) {
            return res.status(400).json({ error: 'As senhas não conferem.' });
        }
        try {
            const tokenHash = crypto_1.default.createHash('sha256').update(tokenLimpo).digest('hex');
            const registroToken = await prisma_1.prisma.passwordResetToken.findUnique({
                where: { tokenHash },
            });
            if (!registroToken || registroToken.usedAt || registroToken.expiresAt <= new Date()) {
                return res.status(400).json({ error: 'Este link de recuperação é inválido ou já expirou.' });
            }
            const senhaHash = await bcryptjs_1.default.hash(novaSenha, 8);
            await prisma_1.prisma.$transaction([
                prisma_1.prisma.user.update({
                    where: { id: registroToken.userId },
                    data: { senhaHash },
                }),
                prisma_1.prisma.passwordResetToken.update({
                    where: { id: registroToken.id },
                    data: { usedAt: new Date() },
                }),
                prisma_1.prisma.passwordResetToken.updateMany({
                    where: {
                        userId: registroToken.userId,
                        usedAt: null,
                        id: { not: registroToken.id },
                    },
                    data: { usedAt: new Date() },
                }),
            ]);
            return res.json({ message: 'Senha redefinida com sucesso! Você já pode fazer login.' });
        }
        catch (error) {
            console.error('Erro ao redefinir senha:', error);
            return res.status(500).json({ error: 'Erro interno ao redefinir a senha.' });
        }
    }
    async getProfile(req, res) {
        try {
            const userId = req.userId;
            const user = await prisma_1.prisma.user.findUnique({
                where: { id: userId },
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
                    empresa: {
                        include: {
                            enderecoFiscal: true,
                        },
                    },
                    enderecos: {
                        orderBy: { createdAt: 'desc' },
                    },
                },
            });
            if (!user) {
                return res.status(404).json({ error: 'Usuário não encontrado.' });
            }
            return res.json({ user });
        }
        catch (error) {
            console.error('Erro ao buscar perfil:', error);
            return res.status(500).json({ error: 'Erro interno no servidor.' });
        }
    }
    async updateProfile(req, res) {
        try {
            const userId = req.userId;
            const { nome, sobrenome, telefone, dataNascimento, sexo, receberNovidades } = req.body;
            const nomeLimpo = cleanText(nome);
            const sobrenomeLimpo = cleanText(sobrenome);
            const cleanTelefone = onlyDigits(telefone);
            if (!nomeLimpo || !sobrenomeLimpo) {
                return res.status(400).json({ error: 'Nome e sobrenome são obrigatórios.' });
            }
            if (cleanTelefone && !validarTelefone(cleanTelefone)) {
                return res.status(400).json({ error: 'Informe um telefone válido com DDD (10 ou 11 dígitos).' });
            }
            const updatedUser = await prisma_1.prisma.user.update({
                where: { id: userId },
                data: {
                    nome: nomeLimpo,
                    sobrenome: sobrenomeLimpo,
                    telefone: cleanTelefone || undefined,
                    dataNascimento: parseDataNascimento(dataNascimento),
                    sexo: cleanText(sexo) || null,
                    receberNovidades: Boolean(receberNovidades),
                },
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
                },
            });
            return res.json({ message: 'Perfil atualizado com sucesso!', user: updatedUser });
        }
        catch (error) {
            console.error('Erro ao atualizar perfil:', error);
            return res.status(500).json({ error: 'Erro ao atualizar o perfil.' });
        }
    }
}
exports.AuthController = AuthController;
