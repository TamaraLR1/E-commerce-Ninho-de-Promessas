import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import styles from './ClienteFichaModal.module.css';
import { triggerAdminSessionExpired } from '../../../../App';

export interface ClienteResumoCrm {
  id: number;
  nome: string;
  sobrenome: string;
  email: string;
  telefone?: string | null;
  cpf?: string | null;
  ativo?: boolean;
  totalPedidos: number;
  totalPedidosPagos: number;
  ltv: number;
  ultimoPedidoData?: string | null;
  ultimoPedidoNumero?: string | null;
  empresa?: {
    cnpj: string;
    razaoSocial: string;
    nomeFantasia?: string | null;
    inscricaoEstadual?: string | null;
    indicadorIE?: string | null;
  } | null;
}

interface EnderecoCliente {
  id?: string;
  apelido?: string | null;
  cep?: string | null;
  logradouro?: string | null;
  rua?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
  estado?: string | null;
  principal?: boolean;
  fiscal?: boolean;
}

interface ItemPedidoDetalhe {
  id?: string | number;
  produtoId?: string | number;
  nomeProduto?: string | null;
  produtoNome?: string | null;
  corNome?: string | { id?: number | string; nome?: string } | null;
  tamanho?: string | { id?: number | string; nome?: string } | null;
  tamanhoNome?: string | { id?: number | string; nome?: string } | null;
  quantidade?: number | string | null;
  precoUnitario?: number | string | null;
  valorUnitario?: number | string | null;
  imagemUrl?: string | null;
  produto?: {
    id?: number | string;
    nome?: string;
    imagens?: Array<{ url?: string; caminho?: string }>;
  } | null;
  tamanhoObj?: { id?: number | string; nome?: string } | null;
  cor?: { id?: number | string; nome?: string; hex?: string | null } | null;
}

interface HistoricoStatusPedido {
  id?: string | number;
  status?: string | { id?: number | string; nome?: string } | null;
  observacao?: string | { id?: number | string; nome?: string } | null;
  data?: string | null;
  createdAt?: string | null;
}

interface SnapshotItemResumo {
  itemPedidoId?: string;
  produtoId?: string | null;
  nomeProduto?: string;
  corNome?: string | null;
  tamanhoNome?: string | null;
  quantidade?: number;
  precoUnitario?: number;
}

interface SnapshotNfeResumo {
  blingNfeId?: string | null;
  nfeNumero?: string | null;
  nfeSerie?: string | null;
  chaveAcessoNfe?: string | null;
  nfeStatus?: string | null;
}

interface SnapshotPedidoResumo {
  status?: string;
  subtotal?: number;
  valorFrete?: number;
  valorTotal?: number;
  codigoRastreio?: string | null;
  nfe?: SnapshotNfeResumo | null;
  itens?: SnapshotItemResumo[] | null;
}

interface HistoricoPedidoRegistro {
  id: string;
  pedidoId: string;
  tipo: string;
  observacao?: string | null;
  adminId?: number | null;
  snapshotAnterior?: SnapshotPedidoResumo | null;
  snapshotAtual?: SnapshotPedidoResumo | null;
  blingNfeId?: string | null;
  nfeNumero?: string | null;
  chaveAcessoNfe?: string | null;
  nfeStatus?: string | null;
  createdAt?: string | null;
}

interface PedidoCliente {
  id: string | number;
  userId?: string | number | null;
  numeroPedido?: string | null;
  codigoPedido?: string | null;
  tipoFaturamento?: 'PF' | 'PJ' | string | null;
  clienteNome?: string | null;
  clienteNomeFantasia?: string | null;
  clienteEmail?: string | null;
  clienteTelefone?: string | null;
  clienteFone?: string | null;
  cpf?: string | null;
  clienteCpf?: string | null;
  clienteIndicadorIE?: string | null;
  clienteInscricaoEstadual?: string | null;
  status?: string | { id?: number | string; nome?: string } | null;
  total?: number | string | null;
  valorTotal?: number | string | null;
  freteValor?: number | string | null;
  valorFrete?: number | string | null;
  frete?: number | string | null;
  metodoPagamento?: string | null;
  servicoFrete?: string | null;
  rastreioCodigo?: string | null;
  codigoRastreio?: string | null;
  dataCriacao?: string | null;
  createdAt?: string | null;
  pesoTotal?: number | string | null;
  alturaCaixa?: number | string | null;
  larguraCaixa?: number | string | null;
  comprimentoCaixa?: number | string | null;

  blingNfeId?: string | number | null;
  nfeNumero?: string | null;
  nfeSerie?: string | null;
  chaveAcessoNfe?: string | null;
  nfeStatus?: string | null;
  nfeLinkDanfe?: string | null;
  nfeLinkXml?: string | null;
  nfeErroMensagem?: string | null;
  temNfeAutorizada?: boolean;

  enderecoEntrega?: EnderecoCliente | null;
  endereco?: EnderecoCliente | null;
  enderecoFiscal?: EnderecoCliente | null;
  itens?: ItemPedidoDetalhe[] | null;
  historicoStatus?: HistoricoStatusPedido[] | null;
  historicoPedido?: HistoricoPedidoRegistro[] | null;
}

interface AnotacaoCrm {
  id: string;
  texto?: string;
  conteudo?: string;
  createdAt: string;
  admin?: {
    nome: string;
  } | null;
}

interface ClienteDetalhado extends ClienteResumoCrm {
  dataNascimento?: string | null;
  createdAt?: string;
  enderecos?: EnderecoCliente[];
  pedidos?: PedidoCliente[];
  anotacoes?: AnotacaoCrm[];
  notasCrm?: AnotacaoCrm[];
}

interface ClienteFichaModalProps {
  clienteId: number | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated?: () => void;
}

const API_URL = (() => {
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    const envMode = import.meta.env.VITE_APP_ENV;
    if (envMode === 'development' && import.meta.env.VITE_API_URL_DEV) {
      return import.meta.env.VITE_API_URL_DEV;
    }
    if (import.meta.env.VITE_API_URL) {
      return import.meta.env.VITE_API_URL;
    }
  }
  if (typeof window !== 'undefined') {
    const isLocalhost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    return isLocalhost
      ? 'http://localhost:3333/api'
      : 'https://api.ninhodepromessas.com.br/api';
  }
  return 'https://api.ninhodepromessas.com.br/api';
})();

const BASE_ORIGIN = API_URL.replace(/\/api\/?$/, '');

const toSafeText = (val: unknown, fallback = ''): string => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.nome === 'string') return obj.nome;
    if (typeof obj.name === 'string') return obj.name;
    if (obj.id !== undefined) return String(obj.id);
    return fallback;
  }
  return fallback;
};

const toSafeNumber = (val: unknown, fallback = 0): number => {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const normalized = val.replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
};

const formatBRL = (val: unknown): string => {
  const num = toSafeNumber(val, 0);
  try {
    return num.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
  } catch {
    return `R$ ${num.toFixed(2)}`;
  }
};

const formatDateBR = (raw?: string | null): string | null => {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('pt-BR');
};

const formatDateTimeBR = (raw?: string | null): string => {
  if (!raw) return 'Data não informada';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Data não informada';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatarTipoEventoHistorico = (tipo?: string | null): string => {
  switch (tipo) {
    case 'CRIACAO':
      return 'Criação do Pedido';
    case 'TROCA':
      return 'Troca de Itens';
    case 'DEVOLUCAO_PARCIAL':
      return 'Devolução Parcial';
    case 'DEVOLUCAO_TOTAL':
      return 'Devolução Total';
    case 'CANCELAMENTO_PARCIAL':
      return 'Cancelamento Parcial';
    case 'ATUALIZACAO_NFE':
      return 'Atualização NF-e';
    default:
      return toSafeText(tipo, 'Atualização');
  }
};

export const ClienteFichaModal: React.FC<ClienteFichaModalProps> = ({
  clienteId,
  isOpen,
  onClose,
  onUpdated,
}) => {
  const [abaAtiva, setAbaAtiva] = useState<'dados' | 'enderecos' | 'pedidos' | 'notas'>('dados');
  const [loading, setLoading] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);

  const [cliente, setCliente] = useState<ClienteDetalhado | null>(null);
  const [pedidoDetalhe, setPedidoDetalhe] = useState<PedidoCliente | null>(null);
  const [chaveCopiada, setChaveCopiada] = useState(false);

  const [nome, setNome] = useState('');
  const [sobrenome, setSobrenome] = useState('');
  const [email, setEmail] = useState('');
  const [telefone, setTelefone] = useState('');
  const [cpf, setCpf] = useState('');

  const [cnpj, setCnpj] = useState('');
  const [razaoSocial, setRazaoSocial] = useState('');
  const [nomeFantasia, setNomeFantasia] = useState('');
  const [inscricaoEstadual, setInscricaoEstadual] = useState('');
  const [indicadorIE, setIndicadorIE] = useState('NAO_CONTRIBUINTE');

  const [novaNota, setNovaNota] = useState('');
  const [salvandoNota, setSalvandoNota] = useState(false);

  const fetchComSessao = async (url: string, init?: RequestInit) => {
    const res = await fetch(url, {
      ...init,
      credentials: 'include',
    });
    if (res.status === 401) {
      triggerAdminSessionExpired();
      throw new Error('Sessão expirada');
    }
    return res;
  };

  const formatarDocumento = (doc?: string | null, isPj?: boolean) => {
    if (!doc) return '';
    const clean = String(doc).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (isPj || clean.length === 14) {
      return clean.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
    }
    const digits = clean.replace(/\D/g, '');
    if (digits.length === 11) {
      return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    }
    return String(doc);
  };

  const formatarIndicadorIE = (ind?: string | null) => {
    if (ind === 'CONTRIBUINTE') return 'Contribuinte ICMS';
    if (ind === 'ISENTO') return 'Isento';
    if (ind === 'NAO_CONTRIBUINTE') return 'Não contribuinte';
    return ind || 'Não informado';
  };

  const resolveImageUrl = (url?: string | null): string => {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return trimmed;

    if (trimmed.includes('ninhoback.tamaralr.com.br') || trimmed.includes('tamaralr.com.br')) {
      try {
        const parsed = new URL(trimmed);
        return `${BASE_ORIGIN}${parsed.pathname}${parsed.search}`;
      } catch {
        const idx = trimmed.indexOf('/uploads/');
        if (idx !== -1) {
          return `${BASE_ORIGIN}${trimmed.slice(idx)}`;
        }
      }
    }

    if (trimmed.startsWith('/')) {
      return `${BASE_ORIGIN}${trimmed}`;
    }

    if (trimmed.startsWith('uploads/')) {
      return `${BASE_ORIGIN}/${trimmed}`;
    }

    return trimmed;
  };

  const carregarFichaCliente = async (id: number) => {
    setLoading(true);
    setFeedback(null);
    setPedidoDetalhe(null);
    try {
      const response = await fetchComSessao(`${API_URL}/clientes/${id}/ficha`);
      const text = await response.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(
          `Resposta inválida do servidor (HTTP ${response.status}). Verifique se o backend está atualizado e expondo /api/clientes/${id}/ficha.`
        );
      }

      if (!response.ok) {
        throw new Error(data?.message || 'Não foi possível carregar a ficha do cliente.');
      }

      const dadosCliente: ClienteDetalhado = data?.cliente || data;
      const listaAnotacoes = dadosCliente.anotacoes || dadosCliente.notasCrm || [];
      const resumo = (data as any)?.resumoCrm;

      const normalizado: ClienteDetalhado = {
        ...dadosCliente,
        ltv: toSafeNumber(resumo?.ltv ?? dadosCliente.ltv ?? 0, 0),
        totalPedidos: toSafeNumber(
          resumo?.totalPedidos ?? dadosCliente.totalPedidos ?? dadosCliente.pedidos?.length ?? 0,
          0
        ),
        totalPedidosPagos: toSafeNumber(
          resumo?.totalPedidosPagos ?? dadosCliente.totalPedidosPagos ?? 0,
          0
        ),
        ultimoPedidoData:
          resumo?.ultimoPedidoData ?? dadosCliente.ultimoPedidoData ?? null,
        ultimoPedidoNumero:
          resumo?.ultimoPedidoNumero ?? dadosCliente.ultimoPedidoNumero ?? null,
        anotacoes: listaAnotacoes,
        notasCrm: listaAnotacoes,
      };

      setCliente(normalizado);

      setNome(normalizado.nome || '');
      setSobrenome(normalizado.sobrenome || '');
      setEmail(normalizado.email || '');
      setTelefone(normalizado.telefone || '');
      setCpf(formatarDocumento(normalizado.cpf, false));

      if (normalizado.empresa) {
        setCnpj(formatarDocumento(normalizado.empresa.cnpj, true));
        setRazaoSocial(normalizado.empresa.razaoSocial || '');
        setNomeFantasia(normalizado.empresa.nomeFantasia || '');
        setInscricaoEstadual(normalizado.empresa.inscricaoEstadual || '');
        setIndicadorIE(normalizado.empresa.indicadorIE || 'NAO_CONTRIBUINTE');
      } else {
        setCnpj('');
        setRazaoSocial('');
        setNomeFantasia('');
        setInscricaoEstadual('');
        setIndicadorIE('NAO_CONTRIBUINTE');
      }
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err.message || 'Erro ao carregar cliente.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && clienteId !== null) {
      setAbaAtiva('dados');
      carregarFichaCliente(clienteId);
    }
  }, [isOpen, clienteId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pedidoDetalhe) {
          setPedidoDetalhe(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, pedidoDetalhe]);

  if (!isOpen || clienteId === null) return null;

  const handleSalvarDados = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliente) return;

    setSalvando(true);
    setFeedback(null);
    try {
      const payload: Record<string, any> = {
        nome: nome.trim(),
        sobrenome: sobrenome.trim(),
        email: email.trim(),
        telefone: telefone.trim(),
      };

      const cpfLimpo = cpf.replace(/\D/g, '');
      if (cpfLimpo) {
        payload.cpf = cpfLimpo;
      }

      if (cliente.empresa) {
        const cnpjLimpo = cnpj.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        payload.empresa = {
          cnpj: cnpjLimpo,
          razaoSocial: razaoSocial.trim(),
          nomeFantasia: nomeFantasia.trim() || null,
          inscricaoEstadual:
            indicadorIE === 'CONTRIBUINTE' ? inscricaoEstadual.trim() : null,
          indicadorIE,
        };
      }

      const response = await fetchComSessao(`${API_URL}/clientes/${cliente.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || 'Erro ao atualizar dados do cliente.');
      }

      setFeedback({ tipo: 'sucesso', texto: 'Dados do cliente atualizados com sucesso!' });
      await carregarFichaCliente(cliente.id);
      if (onUpdated) onUpdated();
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err.message || 'Erro ao salvar alterações.' });
    } finally {
      setSalvando(false);
    }
  };

  const handleAdicionarNota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliente || !novaNota.trim()) return;

    setSalvandoNota(true);
    setFeedback(null);
    try {
      const response = await fetchComSessao(`${API_URL}/clientes/${cliente.id}/anotacoes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: novaNota.trim() }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.message || 'Erro ao registrar anotação.');
      }

      setNovaNota('');
      setFeedback({ tipo: 'sucesso', texto: 'Anotação interna registrada.' });
      await carregarFichaCliente(cliente.id);
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err.message || 'Erro ao salvar nota.' });
    } finally {
      setSalvandoNota(false);
    }
  };

  const handleExcluirNota = async (notaId: string) => {
    if (!cliente) return;
    if (!window.confirm('Excluir esta anotação interna?')) return;

    try {
      const response = await fetchComSessao(
        `${API_URL}/clientes/${cliente.id}/anotacoes/${notaId}`,
        { method: 'DELETE' }
      );
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data?.message || 'Erro ao excluir nota.');
      }
      await carregarFichaCliente(cliente.id);
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err.message || 'Erro ao remover nota.' });
    }
  };

  const handleCopiarChave = (chave: string) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(chave).catch(() => {});
    }
    setChaveCopiada(true);
    setTimeout(() => setChaveCopiada(false), 1500);
  };

  const getValorTotalPedido = (p: PedidoCliente): number => {
    return toSafeNumber(p.total ?? p.valorTotal ?? 0, 0);
  };

  const getFretePedido = (p: PedidoCliente): number => {
    return toSafeNumber(p.freteValor ?? p.valorFrete ?? p.frete ?? 0, 0);
  };

  const renderBadgeStatus = (status?: unknown) => {
    const st = toSafeText(status, 'PENDENTE');
    switch (st) {
      case 'PENDENTE':
        return <span className={`${styles.orderStatusBadge} ${styles.statusPendente}`}>⏳ Pendente</span>;
      case 'PAGO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusPago}`}>💳 Pago</span>;
      case 'EM_SEPARACAO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusSeparacao}`}>📦 Em Separação</span>;
      case 'ENVIADO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusEnviado}`}>🚚 Enviado</span>;
      case 'ENTREGUE':
        return <span className={`${styles.orderStatusBadge} ${styles.statusEntregue}`}>✅ Entregue</span>;
      case 'CANCELADO':
        return <span className={`${styles.orderStatusBadge} ${styles.statusCancelado}`}>❌ Cancelado</span>;
      default:
        return <span className={styles.orderStatusBadge}>{st}</span>;
    }
  };

  const renderBadgeNfe = (ped: PedidoCliente) => {
    const autorizada = Boolean(
      ped.temNfeAutorizada || (ped.nfeStatus === 'AUTORIZADA' && ped.chaveAcessoNfe)
    );
    if (autorizada) {
      return <span className={`${styles.nfeBadge} ${styles.nfeAutorizada}`}>✅ AUTORIZADA</span>;
    }
    if (ped.nfeStatus === 'FILA') {
      return <span className={`${styles.nfeBadge} ${styles.nfeFila}`}>🕒 NA FILA</span>;
    }
    if (ped.nfeStatus === 'PROCESSANDO') {
      return <span className={`${styles.nfeBadge} ${styles.nfeProcessando}`}>⏳ PROCESSANDO</span>;
    }
    if (ped.nfeStatus === 'REJEITADA') {
      return <span className={`${styles.nfeBadge} ${styles.nfeRejeitada}`}>❌ REJEITADA</span>;
    }
    return <span className={`${styles.nfeBadge} ${styles.nfeNaoEmitida}`}>📄 NÃO EMITIDA</span>;
  };

  const renderResumoSnapshot = (snap?: SnapshotPedidoResumo | null, titulo?: string) => {
    if (!snap) return null;
    const itensSnap = Array.isArray(snap.itens) ? snap.itens : [];
    const nfeSnap = snap.nfe;

    return (
      <div className={styles.snapshotBox}>
        {titulo && <div className={styles.snapshotTitulo}>{titulo}</div>}
        <div className={styles.snapshotMetaLinha}>
          <span>Status: <strong>{toSafeText(snap.status, '—')}</strong></span>
          <span>Total: <strong>{formatBRL(snap.valorTotal ?? 0)}</strong></span>
          {(nfeSnap?.nfeNumero || nfeSnap?.chaveAcessoNfe) && (
            <span>
              NF-e: <strong>{nfeSnap.nfeNumero ? `#${nfeSnap.nfeNumero}` : 'Vinculada'}</strong>
              {nfeSnap.chaveAcessoNfe ? ` · Chave ${String(nfeSnap.chaveAcessoNfe).slice(0, 12)}...` : ''}
            </span>
          )}
        </div>
        {itensSnap.length > 0 && (
          <ul className={styles.snapshotItensLista}>
            {itensSnap.map((it, i) => (
              <li key={it.itemPedidoId || i}>
                {toSafeNumber(it.quantidade, 1)}x {toSafeText(it.nomeProduto, 'Produto')}
                {it.corNome || it.tamanhoNome
                  ? ` (${[it.corNome, it.tamanhoNome].filter(Boolean).join(' / ')})`
                  : ''}{' '}
                — {formatBRL(it.precoUnitario ?? 0)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderModalDetalhesPedido = () => {
    if (!pedidoDetalhe || typeof document === 'undefined') return null;

    const idPedidoStr = toSafeText(
      pedidoDetalhe.codigoPedido || pedidoDetalhe.numeroPedido || pedidoDetalhe.id,
      ''
    );
    const dataPedidoFmt = formatDateTimeBR(pedidoDetalhe.dataCriacao || pedidoDetalhe.createdAt);

    const ehPjPedido =
      pedidoDetalhe.tipoFaturamento === 'PJ' ||
      (!pedidoDetalhe.tipoFaturamento && isPj);

    const nomeDest =
      toSafeText(pedidoDetalhe.clienteNome) ||
      (cliente ? `${toSafeText(cliente.nome)} ${toSafeText(cliente.sobrenome)}`.trim() : '') ||
      'Não informado';
    const emailDest = toSafeText(pedidoDetalhe.clienteEmail || cliente?.email, 'Não informado');
    const telDest = toSafeText(
      pedidoDetalhe.clienteTelefone || pedidoDetalhe.clienteFone || cliente?.telefone,
      'Não informado'
    );
    const docBruto = ehPjPedido
      ? pedidoDetalhe.cpf || pedidoDetalhe.clienteCpf || cliente?.empresa?.cnpj
      : pedidoDetalhe.cpf || pedidoDetalhe.clienteCpf || cliente?.cpf;
    const docFmt = formatarDocumento(toSafeText(docBruto), ehPjPedido);
    const indIE = toSafeText(
      pedidoDetalhe.clienteIndicadorIE || cliente?.empresa?.indicadorIE
    );
    const ieVal = toSafeText(
      pedidoDetalhe.clienteInscricaoEstadual || cliente?.empresa?.inscricaoEstadual
    );

    const end =
      pedidoDetalhe.enderecoEntrega ||
      pedidoDetalhe.endereco ||
      cliente?.enderecos?.[0] ||
      null;
    const endFisc = pedidoDetalhe.enderecoFiscal;
    const logrFisc = toSafeText(endFisc?.logradouro || endFisc?.rua);
    const ufFisc = toSafeText(endFisc?.uf || endFisc?.estado);
    const temEndFiscalDif =
      Boolean(endFisc && logrFisc) &&
      (!endFisc?.id || endFisc.id !== end?.id) &&
      `${logrFisc}|${toSafeText(endFisc?.numero)}|${toSafeText(endFisc?.cep)}` !==
        `${toSafeText(end?.logradouro || end?.rua)}|${toSafeText(end?.numero)}|${toSafeText(end?.cep)}`;

    const itensPedido = Array.isArray(pedidoDetalhe.itens) ? pedidoDetalhe.itens : [];
    const totalGeral = getValorTotalPedido(pedidoDetalhe);
    const valorFrete = getFretePedido(pedidoDetalhe);
    const subtotalCalculado = Math.max(0, totalGeral - valorFrete);
    const historicoLista = Array.isArray(pedidoDetalhe.historicoStatus)
      ? pedidoDetalhe.historicoStatus
      : [];
    const historicoSnapshots = Array.isArray(pedidoDetalhe.historicoPedido)
      ? pedidoDetalhe.historicoPedido
      : [];

    return createPortal(
      <div
        className={styles.pedidoModalOverlay}
        onClick={() => setPedidoDetalhe(null)}
      >
        <div
          className={styles.pedidoModalContent}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={styles.pedidoModalClose}
            onClick={() => setPedidoDetalhe(null)}
            aria-label="Fechar detalhes do pedido"
          >
            ✕
          </button>

          <div className={styles.pedidoModalHeader}>
            <div className={styles.pedidoModalHeaderInfo}>
              <h3 className={styles.pedidoModalTitle}>
                Detalhes do Pedido #{idPedidoStr}
              </h3>
              <p className={styles.pedidoModalDate}>
                Realizado em {dataPedidoFmt}
              </p>
            </div>
            <div className={styles.pedidoModalBadges}>
              {renderBadgeStatus(pedidoDetalhe.status)}
              {renderBadgeNfe(pedidoDetalhe)}
            </div>
          </div>

          <div className={styles.pedidoDetailsStack}>
            <div className={styles.pedidoInfoBlock}>
              <h4 className={styles.pedidoInfoTitle}>
                🧾 Nota Fiscal Eletrônica (NF-e · Bling)
              </h4>

              <div className={styles.pedidoFieldsGrid}>
                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>Número / Série:</span>
                  <span className={styles.pedidoFieldValue}>
                    {pedidoDetalhe.nfeNumero
                      ? `${toSafeText(pedidoDetalhe.nfeNumero)}${
                          pedidoDetalhe.nfeSerie ? ` · Série ${toSafeText(pedidoDetalhe.nfeSerie)}` : ''
                        }`
                      : 'Não emitida'}
                  </span>
                </div>

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>ID na Bling:</span>
                  <span className={styles.pedidoFieldValue}>
                    {pedidoDetalhe.blingNfeId ? toSafeText(pedidoDetalhe.blingNfeId) : '—'}
                  </span>
                </div>

                <div className={`${styles.pedidoFieldItem} ${styles.pedidoFieldFull}`}>
                  <span className={styles.pedidoFieldLabel}>Chave de Acesso:</span>
                  <div className={styles.chaveAcessoRow}>
                    <code className={styles.chaveAcessoCode}>
                      {toSafeText(pedidoDetalhe.chaveAcessoNfe, 'Aguardando autorização da SEFAZ')}
                    </code>
                    {pedidoDetalhe.chaveAcessoNfe && (
                      <button
                        type="button"
                        className={styles.btnCopiarChave}
                        onClick={() => handleCopiarChave(toSafeText(pedidoDetalhe.chaveAcessoNfe))}
                      >
                        {chaveCopiada ? '✅ Copiada!' : '📋 Copiar Chave'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {(pedidoDetalhe.nfeLinkDanfe || pedidoDetalhe.nfeLinkXml) && (
                <div className={styles.nfeLinksRow}>
                  {pedidoDetalhe.nfeLinkDanfe && (
                    <a
                      href={toSafeText(pedidoDetalhe.nfeLinkDanfe)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.btnDanfeLink}
                    >
                      📄 Abrir / Baixar DANFE (PDF)
                    </a>
                  )}
                  {pedidoDetalhe.nfeLinkXml && (
                    <a
                      href={toSafeText(pedidoDetalhe.nfeLinkXml)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.btnXmlLink}
                    >
                      📥 Baixar XML
                    </a>
                  )}
                </div>
              )}

              {pedidoDetalhe.nfeErroMensagem && (
                <div className={styles.nfeErroBox}>
                  <strong>⚠️ Detalhe / Erro NF-e:</strong> {toSafeText(pedidoDetalhe.nfeErroMensagem)}
                </div>
              )}
            </div>

            <div className={styles.pedidoInfoBlock}>
              <h4 className={styles.pedidoInfoTitle}>
                <span>👤 Dados do Destinatário / Cliente</span>
                {(pedidoDetalhe.tipoFaturamento || isPj) && (
                  <span className={ehPjPedido ? styles.badgeTipoPj : styles.badgeTipoPf}>
                    {ehPjPedido ? 'Pessoa Jurídica (PJ)' : 'Pessoa Física (PF)'}
                  </span>
                )}
              </h4>

              <div className={styles.pedidoFieldsGrid}>
                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>
                    {ehPjPedido ? 'Razão Social:' : 'Nome Completo:'}
                  </span>
                  <span className={styles.pedidoFieldValue}>{nomeDest}</span>
                </div>

                {ehPjPedido &&
                  (pedidoDetalhe.clienteNomeFantasia || cliente?.empresa?.nomeFantasia) && (
                    <div className={styles.pedidoFieldItem}>
                      <span className={styles.pedidoFieldLabel}>Nome Fantasia:</span>
                      <span className={styles.pedidoFieldValue}>
                        {toSafeText(
                          pedidoDetalhe.clienteNomeFantasia || cliente?.empresa?.nomeFantasia
                        )}
                      </span>
                    </div>
                  )}

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>E-mail:</span>
                  <span className={styles.pedidoFieldValue}>{emailDest}</span>
                </div>

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>
                    {ehPjPedido ? 'CNPJ:' : 'CPF:'}
                  </span>
                  <span className={styles.pedidoFieldValue}>
                    {docFmt || 'Não informado'}
                  </span>
                </div>

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>Telefone/WhatsApp:</span>
                  <span className={styles.pedidoFieldValue}>{telDest}</span>
                </div>

                {ehPjPedido && (
                  <>
                    <div className={styles.pedidoFieldItem}>
                      <span className={styles.pedidoFieldLabel}>Indicador IE:</span>
                      <span className={styles.pedidoFieldValue}>
                        {formatarIndicadorIE(indIE)}
                      </span>
                    </div>
                    {ieVal && (
                      <div className={styles.pedidoFieldItem}>
                        <span className={styles.pedidoFieldLabel}>Inscrição Estadual:</span>
                        <span className={styles.pedidoFieldValue}>{ieVal}</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {end && (
                <div className={styles.pedidoAddressBox}>
                  <strong className={styles.pedidoAddressHeading}>
                    📍 Endereço de Entrega:
                  </strong>
                  <p className={styles.pedidoAddressLine}>
                    {toSafeText(end.logradouro || end.rua)}
                    {end.numero ? `, ${toSafeText(end.numero)}` : ''}
                    {end.complemento ? ` - ${toSafeText(end.complemento)}` : ''}
                  </p>
                  <p className={styles.pedidoAddressLine}>
                    {end.bairro ? `Bairro ${toSafeText(end.bairro)} — ` : ''}
                    {toSafeText(end.cidade)}/{toSafeText(end.uf || end.estado)}
                  </p>
                  <p className={styles.pedidoAddressLine}>
                    <strong>CEP:</strong> {toSafeText(end.cep, 'Não informado')}
                  </p>
                </div>
              )}

              {temEndFiscalDif && endFisc && (
                <div className={styles.pedidoAddressFiscalBox}>
                  <strong className={styles.pedidoAddressFiscalHeading}>
                    🧾 Endereço Fiscal (NF-e):
                  </strong>
                  <p className={styles.pedidoAddressLine}>
                    {logrFisc}
                    {endFisc.numero ? `, ${toSafeText(endFisc.numero)}` : ''}
                    {endFisc.complemento ? ` - ${toSafeText(endFisc.complemento)}` : ''}
                  </p>
                  <p className={styles.pedidoAddressLine}>
                    {endFisc.bairro ? `Bairro ${toSafeText(endFisc.bairro)} — ` : ''}
                    {toSafeText(endFisc.cidade)}/{ufFisc}
                  </p>
                  <p className={styles.pedidoAddressLine}>
                    <strong>CEP:</strong> {toSafeText(endFisc.cep, 'Não informado')}
                  </p>
                </div>
              )}
            </div>

            <div className={`${styles.pedidoInfoBlock} ${styles.pedidoEnvioBlock}`}>
              <h4 className={`${styles.pedidoInfoTitle} ${styles.pedidoEnvioTitle}`}>
                🚚 Dados de Envio, Embalagem e Rastreio
              </h4>

              <div className={styles.pedidoFieldsGrid}>
                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>Transportadora / Serviço:</span>
                  <span className={`${styles.pedidoFieldValue} ${styles.pedidoServicoDestaque}`}>
                    {toSafeText(pedidoDetalhe.servicoFrete, 'Retirar na Loja')}
                  </span>
                </div>

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>Forma de Pagamento:</span>
                  <span className={styles.pedidoPagamentoPill}>
                    💳 {toSafeText(pedidoDetalhe.metodoPagamento, 'PIX / Cartão')}
                  </span>
                </div>

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>Dimensões (A x L x C):</span>
                  <span className={styles.pedidoFieldValue}>
                    {pedidoDetalhe.alturaCaixa ?? 8}cm x {pedidoDetalhe.larguraCaixa ?? 16}cm x{' '}
                    {pedidoDetalhe.comprimentoCaixa ?? 24}cm ({pedidoDetalhe.pesoTotal ?? 0.3} kg)
                  </span>
                </div>

                <div className={styles.pedidoFieldItem}>
                  <span className={styles.pedidoFieldLabel}>Código de Rastreio:</span>
                  <span className={styles.pedidoFieldValue}>
                    {toSafeText(
                      pedidoDetalhe.rastreioCodigo || pedidoDetalhe.codigoRastreio,
                      'Não informado'
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className={styles.pedidoInfoBlock}>
              <h4 className={styles.pedidoInfoTitle}>
                🛍️ Produtos Comprados ({itensPedido.length})
              </h4>

              {itensPedido.length === 0 ? (
                <p className={styles.fichaEmptyText}>
                  Itens detalhados não disponíveis para este pedido.
                </p>
              ) : (
                <div className={styles.pedidoItemList}>
                  {itensPedido.map((item, idx) => {
                    const nomeProd = toSafeText(
                      item.nomeProduto || item.produtoNome || item.produto?.nome,
                      'Produto sem nome'
                    );
                    const imgRaw = toSafeText(
                      item.imagemUrl ||
                        item.produto?.imagens?.[0]?.url ||
                        item.produto?.imagens?.[0]?.caminho
                    );
                    const imagemCapa = resolveImageUrl(imgRaw);
                    const produtoIdExibicao = toSafeText(
                      item.produtoId ?? item.produto?.id,
                      '—'
                    );
                    const corExibicao = toSafeText(
                      item.corNome || item.cor,
                      'Padrão'
                    );
                    const tamanhoExibicao = toSafeText(
                      item.tamanho || item.tamanhoNome || item.tamanhoObj,
                      'Único'
                    );
                    const qtdNum = Math.max(1, toSafeNumber(item.quantidade, 1));
                    const precoUnit = toSafeNumber(
                      item.precoUnitario ?? item.valorUnitario ?? 0,
                      0
                    );
                    const subtotalItem = precoUnit * qtdNum;

                    return (
                      <div key={toSafeText(item.id, String(idx))} className={styles.pedidoItemRow}>
                        {imagemCapa && (
                          <img
                            src={imagemCapa}
                            alt={nomeProd}
                            className={styles.pedidoItemThumb}
                          />
                        )}

                        <div className={styles.pedidoItemDetails}>
                          <div className={styles.pedidoItemName}>{nomeProd}</div>
                          <div className={styles.pedidoItemIdWrap}>
                            <code className={styles.pedidoItemIdCode}>
                              ID Produto: {produtoIdExibicao}
                            </code>
                          </div>
                          <div className={styles.pedidoItemSub}>
                            Cor: <strong>{corExibicao}</strong> &nbsp;|&nbsp; Tam:{' '}
                            <strong>{tamanhoExibicao}</strong> &nbsp;|&nbsp; Qtd:{' '}
                            <strong>{qtdNum} un</strong>
                          </div>
                        </div>

                        <div className={styles.pedidoItemPrice}>
                          {formatBRL(subtotalItem)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className={styles.pedidoTotaisBox}>
                <span className={styles.pedidoTotalLinhaSecundaria}>
                  Subtotal dos produtos: {formatBRL(subtotalCalculado)}
                </span>
                <span className={styles.pedidoTotalLinhaSecundaria}>
                  Frete / Envio: {formatBRL(valorFrete)}
                </span>
                <span className={styles.pedidoTotalGeral}>
                  Total: {formatBRL(totalGeral)}
                </span>
              </div>
            </div>

            <div className={styles.pedidoInfoBlock}>
              <h4 className={styles.pedidoInfoTitle}>
                🔄 Histórico de Alterações e Snapshots ({historicoSnapshots.length})
              </h4>

              {historicoSnapshots.length === 0 ? (
                <p className={styles.pedidoHistoricoVazio}>
                  Nenhum snapshot de alteração/troca registrado para este pedido ainda.
                </p>
              ) : (
                <div className={styles.snapshotLista}>
                  {historicoSnapshots.map((reg) => (
                    <div key={reg.id} className={styles.snapshotCard}>
                      <div className={styles.snapshotCardHeader}>
                        <span className={styles.snapshotTipoBadge}>
                          {formatarTipoEventoHistorico(reg.tipo)}
                        </span>
                        <span className={styles.pedidoHistoricoData}>
                          {formatDateTimeBR(reg.createdAt)}
                        </span>
                        {(reg.nfeNumero || reg.chaveAcessoNfe) && (
                          <span className={styles.snapshotNfeTag}>
                            NF-e {reg.nfeNumero ? `#${reg.nfeNumero}` : ''}
                            {reg.chaveAcessoNfe ? ` · ${String(reg.chaveAcessoNfe).slice(0, 14)}...` : ''}
                          </span>
                        )}
                      </div>

                      {reg.observacao && (
                        <p className={styles.snapshotObs}>{reg.observacao}</p>
                      )}

                      <div className={styles.snapshotComparativoGrid}>
                        {reg.snapshotAnterior &&
                          renderResumoSnapshot(reg.snapshotAnterior, 'Antes da alteração')}
                        {reg.snapshotAtual &&
                          renderResumoSnapshot(reg.snapshotAtual, 'Após a alteração')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.pedidoInfoBlock}>
              <h4 className={styles.pedidoInfoTitle}>⏱️ Histórico de Status</h4>
              {historicoLista.length > 0 ? (
                <div className={styles.pedidoHistoricoList}>
                  {historicoLista.map((hist, idx) => {
                    const dt = hist?.data || hist?.createdAt;
                    const obsTexto = toSafeText(hist?.observacao);
                    return (
                      <div key={toSafeText(hist?.id, String(idx))} className={styles.pedidoHistoricoItem}>
                        <span className={styles.pedidoHistoricoData}>
                          {formatDateTimeBR(dt)}
                        </span>
                        {renderBadgeStatus(hist?.status)}
                        {obsTexto && (
                          <span className={styles.pedidoHistoricoObs}>
- {obsTexto}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className={styles.pedidoHistoricoVazio}>
                  O histórico detalhado de status não está disponível para este pedido.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>,
      document.body
    );
  };

  const isPj = Boolean(cliente?.empresa);
  const estaAtivo = cliente?.ativo !== false;
  const anotacoesExibidas = cliente?.anotacoes || cliente?.notasCrm || [];
  const pedidosLista = Array.isArray(cliente?.pedidos) ? cliente.pedidos : [];
  const enderecosLista = Array.isArray(cliente?.enderecos) ? cliente.enderecos : [];

  const ltvNum = toSafeNumber(cliente?.ltv, 0);
  const pedidosPagosNum = toSafeNumber(cliente?.totalPedidosPagos, 0);
  const ticketMedio = pedidosPagosNum > 0 ? ltvNum / pedidosPagosNum : 0;

  const dataUltimaCompra =
    cliente?.ultimoPedidoData ||
    (pedidosLista.length > 0
      ? pedidosLista
          .map((p) => p.dataCriacao || p.createdAt)
          .filter((d): d is string => Boolean(d && !Number.isNaN(new Date(d).getTime())))
          .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0]
      : null);

  const dataClienteDesde = formatDateBR(cliente?.createdAt);
  const dataUltimaCompraFmt = formatDateBR(dataUltimaCompra);

  return (
    <>
      <div className={styles.fichaOverlay} onClick={onClose}>
        <div className={styles.fichaModal} onClick={(e) => e.stopPropagation()}>
          <div className={styles.fichaHeader}>
            <div>
              <div className={styles.fichaTitleRow}>
                <h3 className={styles.fichaTitle}>
                  {cliente
                    ? `${cliente.nome || ''} ${cliente.sobrenome || ''}`.trim()
                    : 'Carregando Ficha...'}
                </h3>
                {cliente && (
                  <>
                    <span className={isPj ? styles.badgeTipoPj : styles.badgeTipoPf}>
                      {isPj ? 'Pessoa Jurídica (PJ)' : 'Pessoa Física (PF)'}
                    </span>
                    <span className={estaAtivo ? styles.badgeAtivo : styles.badgeInativo}>
                      {estaAtivo ? 'Ativo' : 'Desativado'}
                    </span>
                  </>
                )}
              </div>
              <p className={styles.fichaSubtitle}>
                {cliente
                  ? `ID #${cliente.id} · ${cliente.email}${
                      dataClienteDesde ? ` · Cliente desde ${dataClienteDesde}` : ''
                    }`
                  : 'Buscando informações cadastrais e histórico de compras'}
              </p>
            </div>

            <div className={styles.fichaHeaderActions}>
              <button
                type="button"
                className={styles.btnCloseFicha}
                onClick={onClose}
                aria-label="Fechar ficha do cliente"
              >
                ✕
              </button>
            </div>
          </div>

          {cliente && (
            <div className={styles.fichaKpiGrid}>
              <div className={styles.fichaKpiCard}>
                <span className={styles.fichaKpiLabel}>LTV (Total Comprado)</span>
                <strong className={`${styles.fichaKpiValue} ${styles.fichaKpiGold}`}>
                  {formatBRL(ltvNum)}
                </strong>
              </div>
              <div className={styles.fichaKpiCard}>
                <span className={styles.fichaKpiLabel}>Pedidos Pagos / Total</span>
                <strong className={styles.fichaKpiValue}>
                  {pedidosPagosNum} / {toSafeNumber(cliente.totalPedidos, 0)}
                </strong>
              </div>
              <div className={styles.fichaKpiCard}>
                <span className={styles.fichaKpiLabel}>Ticket Médio</span>
                <strong className={styles.fichaKpiValue}>
                  {formatBRL(ticketMedio)}
                </strong>
              </div>
              <div className={styles.fichaKpiCard}>
                <span className={styles.fichaKpiLabel}>Última Compra</span>
                <strong className={styles.fichaKpiValue}>
                  {dataUltimaCompraFmt || 'Nenhuma'}
                </strong>
              </div>
            </div>
          )}

          <div className={styles.fichaTabsBar}>
            <button
              type="button"
              className={`${styles.fichaTabBtn} ${abaAtiva === 'dados' ? styles.fichaTabActive : ''}`}
              onClick={() => setAbaAtiva('dados')}
            >
              👤 Dados Cadastrais
            </button>
            <button
              type="button"
              className={`${styles.fichaTabBtn} ${abaAtiva === 'enderecos' ? styles.fichaTabActive : ''}`}
              onClick={() => setAbaAtiva('enderecos')}
            >
              📍 Endereços ({enderecosLista.length})
            </button>
            <button
              type="button"
              className={`${styles.fichaTabBtn} ${abaAtiva === 'pedidos' ? styles.fichaTabActive : ''}`}
              onClick={() => setAbaAtiva('pedidos')}
            >
              🛍️ Histórico de Pedidos ({pedidosLista.length})
            </button>
            <button
              type="button"
              className={`${styles.fichaTabBtn} ${abaAtiva === 'notas' ? styles.fichaTabActive : ''}`}
              onClick={() => setAbaAtiva('notas')}
            >
              📝 Anotações CRM ({anotacoesExibidas.length})
            </button>
          </div>

          <div className={styles.fichaBody}>
            {feedback && (
              <div
                className={
                  feedback.tipo === 'erro' ? styles.fichaErrorBox : styles.fichaSectionCard
                }
              >
                {feedback.texto}
              </div>
            )}

            {loading ? (
              <p className={styles.fichaLoadingBox}>Carregando dados do cliente...</p>
            ) : !cliente ? (
              <p className={styles.fichaEmptyText}>Não foi possível exibir os dados deste cliente.</p>
            ) : (
              <>
                {abaAtiva === 'dados' && (
                  <form onSubmit={handleSalvarDados} className={styles.fichaSectionCard}>
                    <h4 className={styles.fichaSectionTitle}>Informações Principais</h4>

                    <div className={styles.fichaFieldsGrid}>
                      <div className={styles.fichaField}>
                        <label className={styles.fichaLabel}>Nome</label>
                        <input
                          type="text"
                          className={styles.fichaInput}
                          value={nome}
                          onChange={(e) => setNome(e.target.value)}
                          required
                        />
                      </div>

                      <div className={styles.fichaField}>
                        <label className={styles.fichaLabel}>Sobrenome</label>
                        <input
                          type="text"
                          className={styles.fichaInput}
                          value={sobrenome}
                          onChange={(e) => setSobrenome(e.target.value)}
                          required
                        />
                      </div>

                      <div className={styles.fichaField}>
                        <label className={styles.fichaLabel}>E-mail</label>
                        <input
                          type="email"
                          className={styles.fichaInput}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                        />
                      </div>

                      <div className={styles.fichaField}>
                        <label className={styles.fichaLabel}>Telefone / WhatsApp</label>
                        <input
                          type="text"
                          className={styles.fichaInput}
                          value={telefone}
                          onChange={(e) => setTelefone(e.target.value)}
                          placeholder="(48) 99999-9999"
                        />
                      </div>

                      <div className={styles.fichaField}>
                        <label className={styles.fichaLabel}>CPF do Titular</label>
                        <input
                          type="text"
                          className={styles.fichaInput}
                          value={cpf}
                          onChange={(e) => setCpf(e.target.value)}
                          placeholder="000.000.000-00"
                        />
                      </div>
                    </div>

                    {cliente.empresa && (
                      <>
                        <h4 className={styles.fichaSectionTitleSpaced}>
                          Dados Empresariais (NF-e / PJ)
                        </h4>

                        <div className={styles.fichaFieldsGrid}>
                          <div className={styles.fichaField}>
                            <label className={styles.fichaLabel}>CNPJ</label>
                            <input
                              type="text"
                              className={styles.fichaInput}
                              value={cnpj}
                              onChange={(e) => setCnpj(e.target.value)}
                              placeholder="00.000.000/0000-00"
                              required
                            />
                          </div>

                          <div className={styles.fichaField}>
                            <label className={styles.fichaLabel}>Razão Social</label>
                            <input
                              type="text"
                              className={styles.fichaInput}
                              value={razaoSocial}
                              onChange={(e) => setRazaoSocial(e.target.value)}
                              required
                            />
                          </div>

                          <div className={styles.fichaField}>
                            <label className={styles.fichaLabel}>Nome Fantasia</label>
                            <input
                              type="text"
                              className={styles.fichaInput}
                              value={nomeFantasia}
                              onChange={(e) => setNomeFantasia(e.target.value)}
                            />
                          </div>

                          <div className={styles.fichaField}>
                            <label className={styles.fichaLabel}>Indicador de IE</label>
                            <select
                              className={styles.fichaSelect}
                              value={indicadorIE}
                              onChange={(e) => setIndicadorIE(e.target.value)}
                            >
                              <option value="NAO_CONTRIBUINTE">Não Contribuinte</option>
                              <option value="CONTRIBUINTE">Contribuinte ICMS</option>
                              <option value="ISENTO">Isento de IE</option>
                            </select>
                          </div>

                          {indicadorIE === 'CONTRIBUINTE' && (
                            <div className={styles.fichaField}>
                              <label className={styles.fichaLabel}>Inscrição Estadual (IE)</label>
                              <input
                                type="text"
                                className={styles.fichaInput}
                                value={inscricaoEstadual}
                                onChange={(e) => setInscricaoEstadual(e.target.value)}
                                required
                              />
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    <div className={styles.fichaActionsRow}>
                      <button type="button" className={styles.btnOutlineSoft} onClick={onClose}>
                        Fechar
                      </button>
                      <button type="submit" className={styles.btnGoldPrimary} disabled={salvando}>
                        {salvando ? 'Salvando...' : '💾 Salvar Alterações'}
                      </button>
                    </div>
                  </form>
                )}

                {abaAtiva === 'enderecos' && (
                  <div className={styles.fichaSectionCard}>
                    <h4 className={styles.fichaSectionTitle}>Endereços Cadastrados</h4>

                    {enderecosLista.length === 0 ? (
                      <p className={styles.fichaEmptyText}>
                        Nenhum endereço cadastrado para este cliente.
                      </p>
                    ) : (
                      <div className={styles.fichaEnderecoList}>
                        {enderecosLista.map((end, i) => {
                          const ruaExibicao =
                            end.rua || end.logradouro || 'Logradouro não informado';
                          const ufExibicao = end.estado || end.uf || '';

                          return (
                            <div key={end.id ?? i} className={styles.fichaEnderecoCard}>
                              <div className={styles.fichaEnderecoTitle}>
                                <span>
                                  {end.fiscal
                                    ? '🧾 Endereço Fiscal'
                                    : end.principal
                                    ? '⭐ Entrega Principal'
                                    : end.apelido || '📍 Endereço'}
                                </span>
                              </div>
                              <div>
                                <strong>
                                  {ruaExibicao}, {end.numero}
                                </strong>
                                {end.complemento ? ` — ${end.complemento}` : ''}
                              </div>
                              <div>
                                {end.bairro} · {end.cidade}
                                {ufExibicao ? `/${ufExibicao}` : ''}
                              </div>
                              <div>CEP: {end.cep}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {abaAtiva === 'pedidos' && (
                  <div className={styles.fichaSectionCard}>
                    <h4 className={styles.fichaSectionTitle}>Histórico de Compras</h4>

                    {pedidosLista.length === 0 ? (
                      <p className={styles.fichaEmptyText}>
                        Este cliente ainda não realizou pedidos na loja.
                      </p>
                    ) : (
                      <div className={styles.fichaTableWrap}>
                        <table className={styles.fichaTable}>
                          <thead>
                            <tr>
                              <th>Pedido</th>
                              <th>Data</th>
                              <th>Pagamento</th>
                              <th>Status</th>
                              <th>Valor Total</th>
                              <th>Ações</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pedidosLista.map((ped) => {
                              const valor = getValorTotalPedido(ped);
                              const dataStr = formatDateBR(ped.dataCriacao || ped.createdAt);
                              const rawId = toSafeText(
                                ped.codigoPedido || ped.numeroPedido || ped.id,
                                ''
                              );
                              const codigoExibicao = rawId.slice(0, 8) || '—';
                              const qtdSnapshots = Array.isArray(ped.historicoPedido)
                                ? ped.historicoPedido.length
                                : 0;

                              return (
                                <tr key={toSafeText(ped.id, codigoExibicao)}>
                                  <td>
                                    <strong>#{codigoExibicao}</strong>
                                    {qtdSnapshots > 0 && (
                                      <div className={styles.fichaSubBadge}>
                                        {qtdSnapshots} {qtdSnapshots === 1 ? 'registro' : 'registros'} no histórico
                                      </div>
                                    )}
                                  </td>
                                  <td>{dataStr || '—'}</td>
                                  <td>{toSafeText(ped.metodoPagamento, '—')}</td>
                                  <td>{toSafeText(ped.status, '—')}</td>
                                  <td>
                                    <strong>{formatBRL(valor)}</strong>
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className={styles.btnVerDetalhesPedido}
                                      onClick={() => {
                                        setChaveCopiada(false);
                                        setPedidoDetalhe(ped);
                                      }}
                                    >
                                      👁️ Ver Detalhes
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {abaAtiva === 'notas' && (
                  <div className={styles.fichaSectionCard}>
                    <h4 className={styles.fichaSectionTitle}>Anotações Internas (CRM)</h4>

                    <form onSubmit={handleAdicionarNota} className={styles.fichaField}>
                      <label className={styles.fichaLabel}>
                        Nova observação (preferências, tamanho do bebê, atendimento WhatsApp)
                      </label>
                      <textarea
                        rows={3}
                        className={styles.fichaTextarea}
                        placeholder="Ex: Cliente prefere peças RN em algodão suedine; comprou presente para chá de bebê..."
                        value={novaNota}
                        onChange={(e) => setNovaNota(e.target.value)}
                        required
                      />
                      <div className={styles.fichaActionsRow}>
                        <button
                          type="submit"
                          className={styles.btnGoldPrimary}
                          disabled={salvandoNota || !novaNota.trim()}
                        >
                          {salvandoNota ? 'Registrando...' : '➕ Adicionar Anotação'}
                        </button>
                      </div>
                    </form>

                    {anotacoesExibidas.length === 0 ? (
                      <p className={styles.fichaEmptyText}>
                        Nenhuma anotação interna registrada para este cliente.
                      </p>
                    ) : (
                      <div className={styles.fichaNotasList}>
                        {anotacoesExibidas.map((nota) => (
                          <div key={nota.id} className={styles.fichaEnderecoCard}>
                            <div className={styles.fichaEnderecoTitle}>
                              <span className={styles.fichaNotaMeta}>
                                <strong>{nota.admin?.nome || 'Administrador'}</strong> ·{' '}
                                {formatDateTimeBR(nota.createdAt)}
                              </span>
                              <button
                                type="button"
                                className={styles.btnDangerSoft}
                                onClick={() => handleExcluirNota(nota.id)}
                              >
                                Excluir
                              </button>
                            </div>
                            <div className={styles.fichaNotaTexto}>
                              {nota.texto || nota.conteudo}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {renderModalDetalhesPedido()}
    </>
  );
};