'use client';

import { useEffect, useState, useCallback } from 'react';
import { formatarMoeda, ALIQUOTA_PADRAO, TAXA_MINIMA_PADRAO } from '@/lib/calculos';
import { BarChart3, FileDown, Filter, RefreshCw, Pencil, Trash2, Loader2, AlertTriangle, CheckCircle2, Scale, DollarSign } from 'lucide-react';
import Link from 'next/link';
import ProrrogarBtn from '@/components/sistema/ProrrogarBtn';
import PagamentoParcialBtn from '@/components/sistema/PagamentoParcialBtn';
import { format } from 'date-fns';
import { formatarDataBR, hojeBR } from '@/lib/datas';
import { lerJson } from '@/lib/http';

const MESES = [
  'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
  'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro',
];
// Ano e mês atuais no horário de Brasília, calculados quando a tela abre
const anoAtualBR = () => Number(hojeBR().slice(0, 4));
const mesAtualBR = () => Number(hojeBR().slice(5, 7));
const anosFiltro = () => Array.from({ length: 8 }, (_, i) => anoAtualBR() - 2 + i);

type Dados = {
  totaisGeral: any;
  totaisPeriodo: any;
  porTipo: any[];
  titulos: any[];
  clientes: { id: string; nome: string }[];
  fornecedores: { id: string; nome: string }[];
  config?: { aliquotaImposto: number; taxaMinimaFiscal?: number } | null;
  totalProrrogacoes?: number;
  // Calculados no servidor com a configuração atual (cancelados fora das somas)
  fiscalPeriodo?: Totais;
  fiscalGeral?: Totais;
};
type Totais = { baseEspelho: number; imposto: number; spreadLiquido: number };
const ZERO: Totais = { baseEspelho: 0, imposto: 0, spreadLiquido: 0 };
function valorFontClass(value: string): string {
  const len = value.replace(/\s/g, '').length;
  if (len <= 4)  return 'text-2xl';
  if (len <= 7)  return 'text-xl';
  if (len <= 10) return 'text-lg';
  if (len <= 13) return 'text-base';
  return 'text-sm';
}

export default function RelatoriosPage() {
  const [mes, setMes] = useState<number | ''>(() => mesAtualBR());
  const [ano, setAno] = useState<number | ''>(() => anoAtualBR());
  const [clienteId, setClienteId] = useState('');
  const [fornecedorId, setFornecedorId] = useState('');
  const [status, setStatus] = useState('');
  const [dados, setDados] = useState<Dados | null>(null);
  const [loading, setLoading] = useState(true);
  const [gerando, setGerando] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [baixandoId, setBaixandoId] = useState<string | null>(null);
  const [espelho, setEspelho] = useState(false);
  const [gerandoFat, setGerandoFat] = useState(false);
  const taxaMinima = Number(dados?.config?.taxaMinimaFiscal ?? TAXA_MINIMA_PADRAO);

  const carregar = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (mes) params.set('mes', String(mes));
    if (ano) params.set('ano', String(ano));
    if (clienteId) params.set('clienteId', clienteId);
    if (fornecedorId) params.set('fornecedorId', fornecedorId);
    if (status) params.set('status', status);
    fetch(`/api/relatorios?${params}`)
      .then(lerJson)
      .then(d => { setDados(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [mes, ano, clienteId, fornecedorId, status]);

  useEffect(() => { carregar(); }, [carregar]);

  const excluirTitulo = async (id: string) => {
    setDeletingId(id);
    const res = await fetch(`/api/titulos/${id}`, { method: 'DELETE' }).catch(() => null);
    setDeletingId(null);
    setConfirmDelId(null);
    if (!res || !res.ok) {
      const b: any = res ? await res.json().catch(() => ({})) : {};
      alert(b.error === 'Acesso negado.' ? 'Só o administrador pode excluir títulos.' : (b.error ?? 'Erro ao excluir o título.'));
    }
    carregar();
  };

  const darBaixa = async (id: string) => {
    setBaixandoId(id);
    const res = await fetch(`/api/titulos/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'LIQUIDADO' }),
    }).catch(() => null);
    setBaixandoId(null);
    if (!res || !res.ok) {
      const b: any = res ? await res.json().catch(() => ({})) : {};
      alert(b.error ?? 'Erro ao dar baixa no título.');
    }
    carregar();
  };

  const periodoLabel = mes && ano
    ? `${MESES[mes - 1]} de ${ano}`
    : ano
    ? `Ano de ${ano}`
    : mes
    ? `${MESES[mes - 1]} (todos os anos)`
    : 'Todo o período';

  const gerarPDF = async () => {
    if (!dados) return;
    setGerando(true);
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      const periodoLabel = mes && ano
        ? `${MESES[mes - 1]} de ${ano}`
        : ano
        ? `Ano ${ano}`
        : mes
        ? `${MESES[mes - 1]} (todos os anos)`
        : 'Todo o período';
      const clienteNome = dados.clientes.find(c => c.id === clienteId)?.nome ?? 'Todos';
      const fornecedorNome = dados.fornecedores.find(f => f.id === fornecedorId)?.nome ?? 'Todos';

      // Header
      doc.setFillColor(29, 78, 216);
      doc.rect(0, 0, 210, 30, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.text('EFFICAZ FACTORING', 14, 13);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`${espelho ? 'Relatório Espelho Fiscal' : 'Relatório Financeiro'} — ${periodoLabel}`, 14, 22);
      doc.text(`Gerado em ${format(new Date(), "dd/MM/yyyy 'às' HH:mm")}`, 140, 22);

      // Filtros
      doc.setTextColor(80, 80, 80);
      doc.setFontSize(9);
      doc.text(`Cliente: ${clienteNome}   |   Fornecedor: ${fornecedorNome}`, 14, 37);

      // Resumo do período
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 30, 30);
      doc.text(`Resumo — ${periodoLabel}${espelho ? ' (Espelho Fiscal)' : ''}`, 14, 46);

      const pdfRate = Number(dados.config?.aliquotaImposto ?? ALIQUOTA_PADRAO) / 100;
      const pdfTaxaMinima = taxaMinima;
      const tp = dados.totaisPeriodo;
      const fp = dados.fiscalPeriodo ?? ZERO;
      const spreadBrutoPDF = Number(tp._sum?.spreadBruto ?? 0);
      const baseEspelhoPDF = fp.baseEspelho;
      const impostoPDF = fp.imposto;
      const spreadLiquidoPDF = espelho ? baseEspelhoPDF - impostoPDF : spreadBrutoPDF - impostoPDF;
      const totalProrrgPDF = Number(dados.totalProrrogacoes ?? 0);
      autoTable(doc, {
        startY: 50,
        head: [['Indicador', 'Valor']],
        body: espelho ? [
          ['Títulos no período', String(tp._count?.id ?? 0)],
          ['Volume', formatarMoeda(Number(tp._sum?.valor ?? 0))],
          [`Spread Fiscal (${pdfTaxaMinima}% a.m.)`, formatarMoeda(baseEspelhoPDF)],
          [`Imposto (${(pdfRate * 100).toFixed(2)}%)`, formatarMoeda(impostoPDF)],
          ['Spread Líquido Fiscal', formatarMoeda(spreadLiquidoPDF)],
        ] : [
          ['Títulos no período', String(tp._count?.id ?? 0)],
          ['Volume', formatarMoeda(Number(tp._sum?.valor ?? 0))],
          ['Encargos', formatarMoeda(Number(tp._sum?.encargo ?? 0))],
          ...(totalProrrgPDF > 0 ? [['Encargos de Prorrogação', formatarMoeda(totalProrrgPDF)]] : []),
          ['Spread Bruto', formatarMoeda(spreadBrutoPDF)],
          [`Imposto (${(pdfRate * 100).toFixed(2)}%)`, formatarMoeda(impostoPDF)],
          ['Spread Líquido', formatarMoeda(spreadLiquidoPDF)],
        ],
        styles: { fontSize: 9 },
        headStyles: { fillColor: espelho ? [88, 28, 135] : [29, 78, 216] },
        alternateRowStyles: { fillColor: espelho ? [250, 245, 255] : [245, 247, 255] },
        columnStyles: { 1: { halign: 'right' } },
        margin: { left: 14, right: 14 },
      });

      // Totais gerais
      const yGeral = (doc as any).lastAutoTable.finalY + 8;
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text('Totais Gerais (acumulado)', 14, yGeral);

      const tg = dados.totaisGeral;
      const fg = dados.fiscalGeral ?? ZERO;
      const spreadBrutoGeralPDF = Number(tg._sum?.spreadBruto ?? 0);
      const baseEspelhoGeralPDF = fg.baseEspelho;
      const impostoGeralPDF = fg.imposto;
      const spreadLiquidoGeralPDF = espelho ? baseEspelhoGeralPDF - impostoGeralPDF : spreadBrutoGeralPDF - impostoGeralPDF;
      autoTable(doc, {
        startY: yGeral + 4,
        head: [['Indicador', 'Valor']],
        body: espelho ? [
          ['Total de Títulos', String(tg._count?.id ?? 0)],
          ['Volume Total', formatarMoeda(Number(tg._sum?.valor ?? 0))],
          ['Spread Fiscal Total', formatarMoeda(baseEspelhoGeralPDF)],
          [`Imposto Total (${(pdfRate * 100).toFixed(2)}%)`, formatarMoeda(impostoGeralPDF)],
          ['Spread Líquido Fiscal Total', formatarMoeda(spreadLiquidoGeralPDF)],
        ] : [
          ['Total de Títulos', String(tg._count?.id ?? 0)],
          ['Volume Total', formatarMoeda(Number(tg._sum?.valor ?? 0))],
          ['Spread Bruto Total', formatarMoeda(spreadBrutoGeralPDF)],
          [`Imposto Total (${(pdfRate * 100).toFixed(2)}%)`, formatarMoeda(impostoGeralPDF)],
          ['Spread Líquido Total', formatarMoeda(spreadLiquidoGeralPDF)],
        ],
        styles: { fontSize: 9 },
        headStyles: { fillColor: [88, 28, 135] },
        alternateRowStyles: { fillColor: [250, 245, 255] },
        columnStyles: { 1: { halign: 'right' } },
        margin: { left: 14, right: 14 },
      });

      // Títulos do período
      if (dados.titulos.length > 0) {
        const yTitulos = (doc as any).lastAutoTable.finalY + 8;
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text(`Títulos do Período (${dados.titulos.length})`, 14, yTitulos);

        autoTable(doc, {
          startY: yTitulos + 4,
          head: [['Nº', 'Tipo', 'Vencimento', 'Valor', espelho ? 'Spread Fiscal' : 'Encargo', espelho ? 'Spread Líq. Fiscal' : 'Spread Líq.', 'Status']],
          body: dados.titulos.map(t => [
            t.numero,
            t.tipo,
            formatarDataBR(t.dataVencimento),
            formatarMoeda(Number(t.valor)),
            espelho ? formatarMoeda(Number(t.fiscalBaseEspelho ?? 0)) : formatarMoeda(Number(t.encargo)),
            espelho ? formatarMoeda(Number(t.fiscalBaseEspelho ?? 0) - Number(t.fiscalImposto ?? 0)) : formatarMoeda(Number(t.fiscalSpreadLiquido ?? 0)),
            t.status === 'LIQUIDADO' ? 'Pago' : t.status === 'VENCIDO' ? 'Vencido' : 'Pendente',
          ]),
          styles: { fontSize: 7.5, cellPadding: 2 },
          headStyles: { fillColor: espelho ? [88, 28, 135] : [15, 118, 110] },
          alternateRowStyles: { fillColor: espelho ? [250, 245, 255] : [240, 253, 250] },
          columnStyles: {
            3: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
          },
          margin: { left: 14, right: 14 },
        });
      }

      // Footer
      const pageCount = doc.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(`Efficaz Factoring — CNPJ 04.578.232/0001-82`, 14, 290);
        doc.text(`Página ${i} de ${pageCount}`, 190, 290, { align: 'right' });
      }

      const sufixo = espelho ? 'espelho-fiscal' : 'financeiro';
      doc.save(`relatorio-efficaz-${sufixo}-${ano}-${String(mes).padStart(2, '0')}.pdf`);
    } finally {
      setGerando(false);
    }
  };

  const gerarFaturamentoPDF = async () => {
    if (!dados) return;
    setGerandoFat(true);
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      const periodoLabelLocal = mes && ano
        ? `${MESES[mes - 1]} de ${ano}`
        : ano ? `Ano ${ano}` : mes ? `${MESES[mes - 1]} (todos os anos)` : 'Todo o período';
      const clienteNome = dados.clientes.find(c => c.id === clienteId)?.nome ?? 'Todos';
      const fornecedorNome = dados.fornecedores.find(f => f.id === fornecedorId)?.nome ?? 'Todos';

      const rate = Number(dados.config?.aliquotaImposto ?? ALIQUOTA_PADRAO) / 100;
      const taxaMin = taxaMinima;
      const tp = dados.totaisPeriodo;
      const fp = dados.fiscalPeriodo ?? ZERO;
      const spreadBrutoTotal = Number(tp._sum?.spreadBruto ?? 0);
      const baseEspelhoTotal = fp.baseEspelho;
      const impostoTotal = fp.imposto;
      const lucroLiquidoTotal = spreadBrutoTotal - impostoTotal;

      doc.setFillColor(15, 118, 110);
      doc.rect(0, 0, 210, 30, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.text('EFFICAZ FACTORING', 14, 13);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`Relatório de Faturamento Real — ${periodoLabelLocal}`, 14, 22);
      doc.text(`Gerado em ${format(new Date(), "dd/MM/yyyy 'às' HH:mm")}`, 140, 22);

      doc.setTextColor(80, 80, 80);
      doc.setFontSize(9);
      doc.text(`Cliente: ${clienteNome}   |   Fornecedor: ${fornecedorNome}`, 14, 37);

      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(30, 30, 30);
      doc.text(`Resumo — ${periodoLabelLocal} (Faturamento Real)`, 14, 46);

      autoTable(doc, {
        startY: 50,
        head: [['Indicador', 'Valor']],
        body: [
          ['Títulos no período', String(tp._count?.id ?? 0)],
          ['Volume Total', formatarMoeda(Number(tp._sum?.valor ?? 0))],
          ['Encargos Totais', formatarMoeda(Number(tp._sum?.encargo ?? 0))],
          ['Spread Bruto (Faturamento Normal)', formatarMoeda(spreadBrutoTotal)],
          [`Base Espelho Fiscal (${taxaMin}% a.m.)`, formatarMoeda(baseEspelhoTotal)],
          [`Imposto Espelho (${(rate * 100).toFixed(2)}%)`, formatarMoeda(impostoTotal)],
          ['Lucro Líquido Real', formatarMoeda(lucroLiquidoTotal)],
        ],
        styles: { fontSize: 9 },
        headStyles: { fillColor: [15, 118, 110] },
        alternateRowStyles: { fillColor: [240, 253, 250] },
        columnStyles: { 1: { halign: 'right' } },
        margin: { left: 14, right: 14 },
      });

      if (dados.titulos.length > 0) {
        const yTitulos = (doc as any).lastAutoTable.finalY + 8;
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text(`Títulos do Período (${dados.titulos.length})`, 14, yTitulos);
        autoTable(doc, {
          startY: yTitulos + 4,
          head: [['Nº', 'Tipo', 'Vencimento', 'Valor', 'Spread Bruto', 'Imposto Esp.', 'Lucro Líq.', 'Status']],
          body: dados.titulos.map(t => {
            const imposto = Number(t.fiscalImposto ?? 0);
            const spreadBruto = Number(t.spreadBruto ?? 0);
            return [
              t.numero, t.tipo,
              formatarDataBR(t.dataVencimento),
              formatarMoeda(Number(t.valor)),
              formatarMoeda(spreadBruto),
              formatarMoeda(imposto),
              formatarMoeda(spreadBruto - imposto),
              t.status === 'LIQUIDADO' ? 'Pago' : t.status === 'VENCIDO' ? 'Vencido' : 'Pendente',
            ];
          }),
          styles: { fontSize: 7.5, cellPadding: 2 },
          headStyles: { fillColor: [15, 118, 110] },
          alternateRowStyles: { fillColor: [240, 253, 250] },
          columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
          margin: { left: 14, right: 14 },
        });
      }

      const pageCount = doc.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(`Efficaz Factoring — CNPJ 04.578.232/0001-82`, 14, 290);
        doc.text(`Página ${i} de ${pageCount}`, 190, 290, { align: 'right' });
      }
      doc.save(`relatorio-faturamento-real-${ano}-${String(mes).padStart(2, '0')}.pdf`);
    } finally {
      setGerandoFat(false);
    }
  };

  const selCls = 'px-3 py-2 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400';

  return (
    <div className="space-y-5">
      {/* Filtros */}
      <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
        <div className="flex items-center gap-2 mb-4">
          <Filter className="w-4 h-4 text-blue-600" />
          <h2 className="font-semibold text-gray-700 text-sm">Filtros</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Mês</label>
            <select className={`${selCls} w-full`} value={mes} onChange={e => setMes(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Todos os meses</option>
              {MESES.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Ano</label>
            <select className={`${selCls} w-full`} value={ano} onChange={e => setAno(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Todos os anos</option>
              {anosFiltro().map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Status</label>
            <select className={`${selCls} w-full`} value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">Todos os status</option>
              <option value="PENDENTE">Pendente</option>
              <option value="LIQUIDADO">Pago</option>
              <option value="VENCIDO">Vencido</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Cliente</label>
            <select className={`${selCls} w-full`} value={clienteId} onChange={e => setClienteId(e.target.value)}>
              <option value="">Todos os clientes</option>
              {dados?.clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Fornecedor</label>
            <select className={`${selCls} w-full`} value={fornecedorId} onChange={e => setFornecedorId(e.target.value)}>
              <option value="">Todos os fornecedores</option>
              {dados?.fornecedores.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </div>
        </div>

        {/* Espelho Fiscal Toggle — visualmente separado */}
        <div className="mt-4 pt-4 border-t border-gray-100">
          <button
            type="button"
            onClick={() => setEspelho(v => !v)}
            className={`inline-flex items-center gap-3 px-4 py-3 rounded-xl border-2 transition-all font-medium text-sm ${
              espelho
                ? 'border-purple-400 bg-purple-50 text-purple-800'
                : 'border-dashed border-gray-300 bg-white text-gray-500 hover:border-purple-300 hover:text-purple-600'
            }`}
          >
            <div className={`w-5 h-5 rounded flex items-center justify-center border-2 flex-shrink-0 transition-all ${
              espelho ? 'bg-purple-600 border-purple-600' : 'border-gray-400'
            }`}>
              {espelho && <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
            </div>
            <Scale className={`w-4 h-4 flex-shrink-0 ${espelho ? 'text-purple-600' : 'text-gray-400'}`} />
            <span>
              <span className="font-semibold">Modo Espelho Fiscal</span>
              <span className={`ml-2 text-xs ${espelho ? 'text-purple-600' : 'text-gray-400'}`}>
                {espelho ? 'ATIVO — exibindo dados para declaração (Lucro Presumido)' : 'Exibir dados fiscais para declaração de IR'}
              </span>
            </span>
          </button>
        </div>

        <div className="flex gap-3 mt-4">
          <button onClick={carregar}
            className="flex items-center gap-2 text-sm text-gray-600 hover:text-blue-600 bg-gray-50 border border-gray-200 px-4 py-2 rounded-xl transition-colors">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Atualizar
          </button>
          <button onClick={gerarPDF} disabled={gerando || loading || !dados}
            className={`flex items-center gap-2 text-sm font-semibold text-white px-4 py-2 rounded-xl transition-colors disabled:opacity-60 shadow-sm ${
              espelho ? 'bg-purple-600 hover:bg-purple-700' : 'bg-blue-600 hover:bg-blue-700'
            }`}>
            <FileDown className="w-4 h-4" />
            {gerando ? 'Gerando PDF...' : espelho ? 'Baixar PDF Espelho' : 'Baixar PDF'}
          </button>
          <button onClick={gerarFaturamentoPDF} disabled={gerandoFat || loading || !dados}
            className="flex items-center gap-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 px-4 py-2 rounded-xl transition-colors disabled:opacity-60 shadow-sm">
            <DollarSign className="w-4 h-4" />
            {gerandoFat ? 'Gerando...' : 'Faturamento Real'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-12 text-center text-gray-400">
          Carregando...
        </div>
      ) : dados ? (
        <>
          {/* Banner espelho ativo */}
          {espelho && (
            <div className="flex items-center gap-3 bg-purple-50 border border-purple-200 rounded-2xl px-5 py-3">
              <Scale className="w-4 h-4 text-purple-600 flex-shrink-0" />
              <p className="text-sm text-purple-800">
                <strong>Modo Espelho Fiscal ativo</strong> — valores calculados com taxa mínima de {taxaMinima.toFixed(1).replace('.', ',')}% a.m. (Lucro Presumido). Use estes dados para declaração ao contador.
              </p>
            </div>
          )}

          {/* Resumo geral */}
          <div className={`grid grid-cols-2 md:grid-cols-3 ${espelho ? 'lg:grid-cols-5' : 'lg:grid-cols-6'} gap-4`}>
            {(() => {
              const tp = dados.totaisPeriodo;
              const fp = dados.fiscalPeriodo ?? ZERO;
              const spreadBruto = Number(tp._sum?.spreadBruto ?? 0);
              const baseEsp = fp.baseEspelho;
              const imposto = fp.imposto;
              const spreadLiquido = espelho ? baseEsp - imposto : spreadBruto - imposto;
              const cards = espelho ? [
                { label: 'Total de Títulos', value: String(tp._count?.id ?? 0), cor: 'text-gray-800' },
                { label: 'Volume Total', value: formatarMoeda(Number(tp._sum?.valor ?? 0)), cor: 'text-blue-600' },
                { label: `Spread Fiscal (${taxaMinima}%)`, value: formatarMoeda(baseEsp), cor: 'text-purple-600' },
                { label: 'Imposto', value: formatarMoeda(imposto), cor: 'text-red-600' },
                { label: 'Spread Líquido Fiscal', value: formatarMoeda(spreadLiquido), cor: 'text-green-700' },
              ] : [
                { label: 'Total de Títulos', value: String(tp._count?.id ?? 0), cor: 'text-gray-800' },
                { label: 'Volume Total', value: formatarMoeda(Number(tp._sum?.valor ?? 0)), cor: 'text-blue-600' },
                { label: 'Total Antecipado', value: formatarMoeda(Number(tp._sum?.valorLiquidoCliente ?? 0)), cor: 'text-green-600' },
                { label: 'Encargos Totais', value: formatarMoeda(Number(tp._sum?.encargo ?? 0)), cor: 'text-amber-600' },
                { label: 'Spread Bruto Total', value: formatarMoeda(spreadBruto), cor: 'text-purple-600' },
                { label: 'Spread Líquido Total', value: formatarMoeda(spreadLiquido), cor: 'text-green-700' },
              ];
              return cards.map(({ label, value, cor }) => (
                <div key={label} className={`rounded-2xl p-4 border shadow-sm overflow-hidden min-w-0 ${espelho ? 'bg-purple-50 border-purple-100' : 'bg-white border-gray-100'}`}>
                  <p className={`${valorFontClass(value)} font-bold ${cor} leading-tight`}>{value}</p>
                  <p className="text-xs text-gray-500 mt-1 truncate">{label}</p>
                </div>
              ));
            })()}
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            {/* Período selecionado */}
            <div className={`rounded-2xl p-5 border shadow-sm ${espelho ? 'bg-purple-50 border-purple-100' : 'bg-white border-gray-100'}`}>
              <h3 className="font-semibold text-gray-700 mb-4 capitalize flex items-center gap-2">
                {espelho && <Scale className="w-4 h-4 text-purple-600" />}
                {periodoLabel}{espelho ? ' — Espelho Fiscal' : ''}
              </h3>
              <div className="space-y-3">
                {(() => {
                  const rate = Number(dados.config?.aliquotaImposto ?? ALIQUOTA_PADRAO) / 100;
                  const tp = dados.totaisPeriodo;
                  const fp = dados.fiscalPeriodo ?? ZERO;
                  const spreadBruto = Number(tp._sum?.spreadBruto ?? 0);
                  const baseEspelho = fp.baseEspelho;
                  const imposto = fp.imposto;
                  const spreadLiquido = espelho ? baseEspelho - imposto : spreadBruto - imposto;
                  const aliqLabel = `(${(rate * 100).toFixed(2)}%)`;
                  const totalProrrg = Number(dados.totalProrrogacoes ?? 0);
                  return espelho ? [
                    { label: 'Títulos', value: String(tp._count?.id ?? 0) },
                    { label: 'Volume', value: formatarMoeda(Number(tp._sum?.valor ?? 0)) },
                    { label: `Spread Fiscal (${taxaMinima}% a.m.)`, value: formatarMoeda(baseEspelho) },
                    { label: `Imposto ${aliqLabel}`, value: formatarMoeda(imposto) },
                    { label: 'Spread Líquido Fiscal', value: formatarMoeda(spreadLiquido) },
                  ] : [
                    { label: 'Títulos', value: String(tp._count?.id ?? 0) },
                    { label: 'Volume', value: formatarMoeda(Number(tp._sum?.valor ?? 0)) },
                    { label: 'Total Antecipado', value: formatarMoeda(Number(tp._sum?.valorLiquidoCliente ?? 0)) },
                    { label: 'Spread Bruto', value: formatarMoeda(spreadBruto) },
                    { label: `Imposto ${aliqLabel}`, value: formatarMoeda(imposto) },
                    { label: 'Spread Líquido', value: formatarMoeda(spreadLiquido) },
                    ...(totalProrrg > 0 ? [{ label: 'Encargos de Prorrogação', value: formatarMoeda(totalProrrg) }] : []),
                  ];
                })().map(({ label, value }) => (
                  <div key={label} className="flex justify-between items-center py-2 border-b border-gray-50 last:border-0">
                    <span className="text-sm text-gray-600">{label}</span>
                    <span className="text-sm font-semibold text-gray-800">{value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Por tipo */}
            <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
              <h3 className="font-semibold text-gray-700 mb-4">Volume por Tipo de Título</h3>
              {dados.porTipo.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-8">Sem dados no período.</p>
              ) : (
                <div className="space-y-3">
                  {dados.porTipo.map(t => {
                    const tipoLabel: Record<string, string> = { CHEQUE: 'Cheque', BOLETO: 'Boleto', PROMISSORIA: 'Promissória' };
                    const total = Number(dados.totaisPeriodo._sum?.valor ?? 1);
                    const v = Number(t._sum?.valor ?? 0);
                    const pct = total > 0 ? (v / total) * 100 : 0;
                    return (
                      <div key={t.tipo}>
                        <div className="flex justify-between text-xs text-gray-600 mb-1">
                          <span>{tipoLabel[t.tipo] ?? t.tipo}</span>
                          <span>{formatarMoeda(v)} ({pct.toFixed(1)}%)</span>
                        </div>
                        <div className="w-full h-2 bg-gray-100 rounded-full">
                          <div className="h-2 bg-blue-500 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Títulos do período */}
          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm">
            <h3 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
              {espelho ? <Scale className="w-4 h-4 text-purple-600" /> : <BarChart3 className="w-4 h-4 text-blue-600" />}
              Títulos — {periodoLabel}{espelho ? ' — Espelho Fiscal' : ''}
              <span className="ml-auto text-xs text-gray-400 font-normal">{dados.titulos.length} título{dados.titulos.length !== 1 ? 's' : ''}</span>
            </h3>
            {dados.titulos.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">Nenhum título no período com os filtros selecionados.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className={espelho ? 'bg-purple-50' : 'bg-gray-50'}>
                      {['Número', 'Tipo', 'Cliente', 'Vencimento', 'Valor', espelho ? 'Spread Fiscal' : 'Encargo', espelho ? 'Spread Líq. Fiscal' : 'Spread Líq.', 'Status', ''].map(h => (
                        <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {dados.titulos.map(t => (
                      <tr key={t.id} className="hover:bg-gray-50/50">
                        <td className="px-3 py-2.5 font-mono text-gray-600">{t.numero}</td>
                        <td className="px-3 py-2.5 text-gray-600">{t.tipo}</td>
                        <td className="px-3 py-2.5 text-gray-700">{t.cliente?.nome ?? '—'}</td>
                        <td className="px-3 py-2.5 text-gray-600">{formatarDataBR(t.dataVencimento)}</td>
                        <td className="px-3 py-2.5 text-blue-600 font-semibold">{formatarMoeda(Number(t.valor))}</td>
                        <td className={`px-3 py-2.5 ${espelho ? 'text-purple-600' : 'text-amber-600'}`}>
                          {espelho ? formatarMoeda(Number(t.fiscalBaseEspelho ?? 0)) : formatarMoeda(Number(t.encargo))}
                        </td>
                        <td className="px-3 py-2.5 text-green-600 font-semibold">
                          {espelho
                            ? formatarMoeda(Number(t.fiscalBaseEspelho ?? 0) - Number(t.fiscalImposto ?? 0))
                            : formatarMoeda(Number(t.fiscalSpreadLiquido ?? 0))
                          }
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            t.status === 'APROVADO' ? 'bg-green-100 text-green-700' :
                            t.status === 'LIQUIDADO' ? 'bg-blue-100 text-blue-700' :
                            t.status === 'PENDENTE' ? 'bg-amber-100 text-amber-700' :
                            t.status === 'VENCIDO' ? 'bg-red-100 text-red-700' :
                            'bg-gray-100 text-gray-600'
                          }`}>{t.status === 'LIQUIDADO' ? 'Pago' : t.status === 'PENDENTE' ? 'Pendente' : t.status === 'VENCIDO' ? 'Vencido' : t.status}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          {confirmDelId === t.id ? (
                            <div className="flex items-center gap-1 whitespace-nowrap">
                              <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />
                              <button
                                onClick={() => excluirTitulo(t.id)}
                                disabled={deletingId === t.id}
                                className="text-xs text-white bg-red-600 hover:bg-red-700 px-2 py-1 rounded-lg font-semibold disabled:opacity-60 inline-flex items-center gap-1"
                              >
                                {deletingId === t.id && <Loader2 className="w-3 h-3 animate-spin" />}
                                Excluir
                              </button>
                              <button
                                onClick={() => setConfirmDelId(null)}
                                className="text-xs text-gray-500 hover:text-gray-700 px-1.5 py-1 rounded-lg"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-1">
                              {t.status !== 'LIQUIDADO' && (
                                <>
                                  <ProrrogarBtn
                                    tituloId={t.id}
                                    tituloNumero={t.numero}
                                    tituloTipo={t.tipo}
                                    valor={Number(t.valor)}
                                    taxaClienteAtual={Number(t.taxaCliente)}
                                    taxaFornecedorAtual={Number(t.taxaFornecedor)}
                                    dataVencimentoAtual={formatarDataBR(t.dataVencimento)}
                                    dataVencimentoISO={format(new Date(t.dataVencimento), 'yyyy-MM-dd')}
                                    emitenteNome={t.emitenteNome}
                                    emitenteCpfCnpj={t.emitenteCpfCnpj}
                                    sacadoNome={t.sacadoNome}
                                    sacadoCpfCnpj={t.sacadoCpfCnpj}
                                    clienteNome={t.cliente?.nome}
                                    clienteCpfCnpj={t.cliente?.cpfCnpj}
                                    onSuccess={carregar}
                                  />
                                  <PagamentoParcialBtn
                                    tituloId={t.id}
                                    valorAtual={Number(t.saldo ?? t.valor)}
                                    onSuccess={carregar}
                                  />
                                </>
                              )}
                              <div className="flex items-center gap-1">
                                <Link
                                  href={`/sistema/titulos/${t.id}/editar`}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                                  title="Editar"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </Link>
                                {t.status !== 'LIQUIDADO' && (
                                  <button
                                    onClick={() => darBaixa(t.id)}
                                    disabled={baixandoId === t.id}
                                    className="p-1.5 rounded-lg text-gray-400 hover:text-green-600 hover:bg-green-50 transition-colors disabled:opacity-50"
                                    title="Dar baixa (marcar como pago)"
                                  >
                                    {baixandoId === t.id
                                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      : <CheckCircle2 className="w-3.5 h-3.5" />}
                                  </button>
                                )}
                                <button
                                  onClick={() => setConfirmDelId(t.id)}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                  title="Excluir"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
