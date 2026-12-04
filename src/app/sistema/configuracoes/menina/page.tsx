'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import {
  Sparkles, Save, AlertCircle, CheckCircle, KeyRound, Cpu, Phone, Plus, Trash2, MessageSquareText,
  BarChart3, History, ArrowLeft, Loader2, PlugZap, Smartphone, RefreshCw, Unplug, Users, Copy, ShieldAlert, Mic, BellRing, Brain,
} from 'lucide-react';
import { formatarDataHoraBR } from '@/lib/datas';

interface Preco { entrada: number; saida: number; cacheLeitura: number; cacheEscrita: number }
interface Contato { telefone: string; nome: string; papel: 'ADMIN' | 'OPERADOR' }

const inputCls = 'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all';
const card = 'bg-white rounded-2xl p-5 md:p-6 border border-gray-100 shadow-sm space-y-4';
const usd = (v: number, casas = 2) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;
const ESFORCO_LABEL: Record<string, string> = { low: 'Baixo — mais rápido e barato', medium: 'Médio — recomendado', high: 'Alto — pensa mais (mais lento e caro)' };
const FERRAMENTA_LABEL: Record<string, string> = {
  buscar_titulos: 'Buscou títulos', ver_titulo: 'Consultou título', ver_operacao: 'Consultou operação',
  listar_operacoes: 'Listou operações', vencimentos: 'Consultou vencimentos', resumo_periodo: 'Resumo do período',
  ver_cliente: 'Consultou cliente', ver_fornecedor: 'Consultou fornecedor', simular_operacao: 'Simulou operação',
  simular_prorrogacao: 'Simulou prorrogação', calcular_d2: 'Calculou D+2', dias_uteis: 'Contou dias úteis', calculadora: 'Calculadora HP 12C',
  criar_operacao: 'Preparou operação (aguardando SIM)', prorrogar_titulo: 'Preparou prorrogação (aguardando SIM)',
  registrar_pagamento_parcial: 'Preparou pagamento parcial (aguardando SIM)', dar_baixa_titulo: 'Preparou baixa (aguardando SIM)',
  agendar_lembrete: 'Preparou lembrete (aguardando SIM)', lembrar: 'Guardou na memória', esquecer: 'Apagou da memória', saldo_conta: 'Consultou saldo Asaas', erro_claude: '❌ Erro da API do Claude', extrato_conta: 'Consultou extrato Asaas', 'asaas:boleto_pago': '💰 Boleto pago (baixa automática)', lembretes: 'Enviou lembretes de vencimento',
  'executou:criar_operacao': '✅ Criou operação', 'executou:prorrogar_titulo': '✅ Prorrogou título',
  'executou:registrar_pagamento_parcial': '✅ Registrou pagamento parcial', 'executou:dar_baixa_titulo': '✅ Deu baixa',
  'executou:agendar_lembrete': '✅ Agendou lembrete',
};

function formatarTelefone(e164: string) {
  const d = e164.replace(/\D/g, '');
  if (d.startsWith('55') && d.length === 13) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.startsWith('55') && d.length === 12) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return e164;
}

const pick = (c: any) => ({
  whatsappStatus: c.whatsappStatus, whatsappNumero: c.whatsappNumero, whatsappQr: c.whatsappQr,
  whatsappCodigo: c.whatsappCodigo, whatsappCodigoErro: c.whatsappCodigoErro, whatsappAtualizadoEm: c.whatsappAtualizadoEm, whatsappCaiuEm: c.whatsappCaiuEm,
  whatsappGrupos: c.whatsappGrupos, ponteOnline: c.ponteOnline, ponteConfigurada: c.ponteConfigurada,
});

export default function MeninaConfigPage() {
  const { data: session } = useSession();
  const perfil = (session?.user as any)?.perfil;
  const [dados, setDados] = useState<any>(null);
  const [erroCarga, setErroCarga] = useState('');
  const [form, setForm] = useState<any>(null);
  const [precos, setPrecos] = useState<Record<string, Preco>>({});
  const [contatos, setContatos] = useState<Contato[]>([]);
  const [chave, setChave] = useState('');
  const [chaveT, setChaveT] = useState('');
  const [testeT, setTesteT] = useState<{ ok: boolean; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [teste, setTeste] = useState<{ ok: boolean; texto: string } | null>(null);
  const [testando, setTestando] = useState(false);
  const [grupos, setGrupos] = useState<{ jid: string; nome: string }[]>([]);
  const [tokenNovo, setTokenNovo] = useState('');
  const [trocandoToken, setTrocandoToken] = useState(false);
  const [confirmaToken, setConfirmaToken] = useState('');
  const [numeroChip, setNumeroChip] = useState('');
  const [pedindo, setPedindo] = useState<'' | 'qr' | 'codigo'>('');
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    try {
      const r = await fetch('/api/menina/config');
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d?.error || `Erro ${r.status}`);
      setDados(d);
      const c = d.config;
      setForm({ ativa: c.ativa, modelo: c.modelo, esforco: c.esforco, textoExterno: c.textoExterno, lembreteHorarios: c.lembreteHorarios, lembreteDias: c.lembreteDias, lembreteDestino: c.lembreteDestino });
      setPrecos(c.precos);
      setGrupos(d.grupos.map((g: any) => ({ jid: g.jid, nome: g.nome })));
      const admin = d.contatos.filter((x: any) => x.papel === 'ADMIN');
      const ops = d.contatos.filter((x: any) => x.papel !== 'ADMIN');
      setContatos([
        admin[0] ? { telefone: formatarTelefone(admin[0].telefone), nome: admin[0].nome, papel: 'ADMIN' } : { telefone: '', nome: '', papel: 'ADMIN' },
        ...ops.map((o: any) => ({ telefone: formatarTelefone(o.telefone), nome: o.nome, papel: 'OPERADOR' as const })),
      ]);
    } catch (e) {
      setErroCarga(e instanceof Error ? e.message : 'Erro ao carregar.');
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  // Enquanto o WhatsApp não conecta, atualiza o status (QR / código) a cada 3 s
  const statusWa = dados?.config?.whatsappStatus;
  const ponteOnline = dados?.config?.ponteOnline;
  useEffect(() => {
    if (!dados || (statusWa === 'conectado' && ponteOnline)) return;
    const t = setInterval(async () => {
      try {
        const r = await fetch('/api/menina/config');
        if (!r.ok) return;
        const d = await r.json();
        setDados((old: any) => ({ ...old, config: { ...old.config, ...pick(d.config) } }));
      } catch {}
    }, 3000);
    return () => clearInterval(t);
  }, [dados, statusWa, ponteOnline]);

  if (perfil && perfil !== 'ADMIN') {
    return <div className="max-w-2xl bg-white rounded-2xl p-6 border border-gray-100 text-sm text-gray-600">Só o administrador configura a Menina.</div>;
  }
  if (erroCarga) {
    return <div className="max-w-2xl bg-red-50 border border-red-200 rounded-2xl p-4 text-sm text-red-700">{erroCarga}</div>;
  }
  if (!dados || !form) {
    return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-gray-300 animate-spin" /></div>;
  }

  const cfg = dados.config;
  const motores: { id: string; nome: string; descricao: string }[] = cfg.motores;
  const estimativas: Record<string, { porMensagemUsd: number; mensalUsd: number }> =
    Object.fromEntries(dados.consumo.estimativa.motores.map((m: any) => [m.modelo, m]));
  const set = (k: string, v: unknown) => setForm((f: any) => ({ ...f, [k]: v }));
  const operadores = contatos.filter(c => c.papel === 'OPERADOR');
  const admin = contatos.find(c => c.papel === 'ADMIN')!;
  const setContato = (idx: number, campo: 'nome' | 'telefone', v: string) =>
    setContatos(cs => cs.map((c, i) => (i === idx ? { ...c, [campo]: v } : c)));

  const salvar = async (extra: Record<string, unknown> = {}) => {
    setSalvando(true); setMsg(null);
    try {
      const r = await fetch('/api/menina/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, precos, contatos, grupos, anthropicApiKey: chave, transcricaoApiKey: chaveT, ...extra }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `Erro ${r.status}`);
      setChave(''); setChaveT('');
      setMsg({ ok: true, texto: 'Configurações da Menina salvas.' });
      await carregar();
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Erro ao salvar.' });
    } finally {
      setSalvando(false);
    }
  };

  const gerarToken = async () => {
    // Trocar um token que já funciona exige confirmação digitada (derruba o WhatsApp até atualizar o Railway)
    if (cfg.ponteConfigurada && confirmaToken.trim().toUpperCase() !== 'TROCAR') {
      setAviso('Digite TROCAR para confirmar a troca do token.');
      return;
    }
    const r = await fetch('/api/menina/token', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { setTokenNovo(d.token); setTrocandoToken(false); setConfirmaToken(''); await carregar(); } else setAviso(d?.error || 'Erro ao gerar token.');
  };

  const comando = async (tipo: 'desconectar' | 'atualizar_grupos' | 'novo_qr' | 'codigo_pareamento') => {
    if (tipo === 'desconectar' && !confirm('Desconectar o WhatsApp da Menina? Será preciso conectar de novo.')) return;
    setAviso('');
    if (tipo === 'novo_qr' || tipo === 'codigo_pareamento') setPedindo(tipo === 'novo_qr' ? 'qr' : 'codigo');
    const r = await fetch('/api/menina/comando', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo, ...(tipo === 'codigo_pareamento' ? { numero: numeroChip } : {}) }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setPedindo(''); setAviso(d?.error || 'Erro ao enviar o pedido.'); return; }
    const msgs: Record<string, string> = {
      desconectar: 'Pedido enviado. Em alguns segundos o WhatsApp desconecta e aparece um QR novo.',
      atualizar_grupos: 'Pedido enviado. A lista de grupos atualiza em alguns segundos.',
      novo_qr: 'Gerando um QR novo… aparece aqui em até 10 segundos.',
      codigo_pareamento: 'Gerando o código… aparece aqui em até 15 segundos.',
    };
    setAviso(msgs[tipo]);
    setTimeout(() => setPedindo(''), 20000);
  };

  const apagarMemoria = async (id: string) => {
    if (!confirm('Apagar este item da memória da Menina?')) return;
    const r = await fetch(`/api/menina/memoria/${id}`, { method: 'DELETE' });
    if (r.ok) setDados((d: any) => ({ ...d, memorias: d.memorias.filter((m: any) => m.id !== id) }));
  };

  const testarTranscricao = async () => {
    setTesteT(null);
    const r = await fetch('/api/menina/testar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alvo: 'transcricao', transcricaoApiKey: chaveT }) });
    const d = await r.json().catch(() => ({}));
    setTesteT({ ok: !!d.ok, texto: d.ok ? d.mensagem : d.error || `Erro ${r.status}` });
  };

  const testar = async () => {
    setTestando(true); setTeste(null);
    try {
      const r = await fetch('/api/menina/testar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ anthropicApiKey: chave, modelo: form.modelo }),
      });
      const d = await r.json().catch(() => ({}));
      setTeste({ ok: !!d.ok, texto: d.ok ? d.mensagem : d.error || `Erro ${r.status}` });
    } catch {
      setTeste({ ok: false, texto: 'Erro de rede.' });
    } finally {
      setTestando(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-5">
      <Link href="/sistema/configuracoes" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft className="w-4 h-4" /> Configurações
      </Link>

      {/* Liga/desliga */}
      <div className={`${card} !space-y-0 flex items-center gap-4`}>
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center shrink-0">
          <Sparkles className="w-6 h-6 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-800">Menina</p>
          <p className="text-xs text-gray-500">
            {form.ativa ? 'Ligada — admin e operadores podem conversar com ela pelo botão "Menina" no sistema.' : 'Desligada — ninguém consegue conversar com ela.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => set('ativa', !form.ativa)}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${form.ativa ? 'bg-green-500' : 'bg-gray-300'}`}
          aria-label="Ligar ou desligar a Menina"
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${form.ativa ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </div>

      {/* Chave */}
      <div className={card}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-700 flex items-center gap-2"><KeyRound className="w-4 h-4" /> Chave da API do Claude</h2>
          {cfg.anthropicConfigurada
            ? <span className="text-xs bg-green-50 text-green-700 font-semibold px-3 py-1 rounded-full border border-green-200">Salva</span>
            : <span className="text-xs bg-gray-100 text-gray-500 font-semibold px-3 py-1 rounded-full border border-gray-200">Não cadastrada</span>}
        </div>
        <p className="text-xs text-gray-500">
          Crie em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-blue-600 underline">console.anthropic.com › API Keys</a> e cole aqui.
          Depois de salva, a chave não aparece mais na tela.
        </p>
        <input
          type="password"
          className={inputCls}
          value={chave}
          onChange={e => setChave(e.target.value)}
          placeholder={cfg.anthropicConfigurada ? '•••••• salva (deixe em branco para manter)' : 'sk-ant-…'}
          autoComplete="new-password"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={testar} disabled={testando || (!chave && !cfg.anthropicConfigurada)}
            className="flex items-center gap-2 border border-gray-200 text-gray-700 hover:bg-gray-50 font-medium px-4 py-2 rounded-xl text-sm disabled:opacity-50">
            {testando ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Testar
          </button>
          {teste && <span className={`text-xs ${teste.ok ? 'text-green-700' : 'text-red-600'}`}>{teste.texto}</span>}
        </div>
        <p className="text-[11px] text-gray-400">O Testar faz uma conversa completa com a Menina (com as ferramentas do sistema) no motor escolhido abaixo.</p>
        {dados.ultimoErro && (
          <div className="bg-red-50 border border-red-100 rounded-xl px-3 py-2 text-xs text-red-700">
            <strong>Último erro do Claude</strong> ({formatarDataHoraBR(dados.ultimoErro.criadoEm, ' ')}): {String(dados.ultimoErro.resultado?.erro ?? '').slice(0, 300)}
          </div>
        )}
      </div>

      {/* Motor */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><Cpu className="w-4 h-4" /> Motor (modelo do Claude)</h2>
        <p className="text-xs text-gray-500">
          Pode trocar quando quiser. Preço em dólar por milhão de tokens (editável). Estimativa mensal: {dados.consumo.estimativa.base}
          {' '}— cerca de {dados.consumo.estimativa.mensagensPorDia} mensagens/dia.
        </p>
        <div className="space-y-3">
          {motores.map(m => {
            const p = precos[m.id];
            const est = estimativas[m.id];
            const sel = form.modelo === m.id;
            return (
              <div key={m.id} className={`rounded-xl border p-3 ${sel ? 'border-blue-400 bg-blue-50/40' : 'border-gray-200'}`}>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="radio" name="modelo" checked={sel} onChange={() => set('modelo', m.id)} className="mt-1" />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="text-sm font-semibold text-gray-800">{m.nome}</p>
                      {est && <p className="text-xs text-gray-600">≈ <strong>{usd(est.mensalUsd)}</strong>/mês · {usd(est.porMensagemUsd, 4)}/mensagem</p>}
                    </div>
                    <p className="text-xs text-gray-500">{m.descricao}</p>
                  </div>
                </label>
                {p && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 pl-7">
                    {([['entrada', 'Entrada'], ['saida', 'Saída'], ['cacheLeitura', 'Cache (leitura)'], ['cacheEscrita', 'Cache (escrita)']] as const).map(([k, label]) => (
                      <label key={k} className="text-[11px] text-gray-500">
                        {label}
                        <input
                          inputMode="decimal"
                          className="w-full mt-0.5 px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white"
                          value={String(p[k])}
                          onChange={e => setPrecos(ps => ({ ...ps, [m.id]: { ...ps[m.id], [k]: e.target.value as any } }))}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Esforço de raciocínio</label>
          <select className={inputCls} value={form.esforco} onChange={e => set('esforco', e.target.value)}>
            {Object.entries(ESFORCO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>

      {/* Transcrição */}
      <div className={card}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-700 flex items-center gap-2"><Mic className="w-4 h-4" /> Transcrição de áudio</h2>
          {cfg.transcricaoConfigurada
            ? <span className="text-xs bg-green-50 text-green-700 font-semibold px-3 py-1 rounded-full border border-green-200">Salva</span>
            : <span className="text-xs bg-gray-100 text-gray-500 font-semibold px-3 py-1 rounded-full border border-gray-200">Não cadastrada</span>}
        </div>
        <p className="text-xs text-gray-500">
          O Claude não ouve áudio: os áudios do WhatsApp são transcritos antes pelo <strong>Groq (Whisper large v3, gratuito)</strong>.
          Crie uma chave grátis em <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer" className="text-blue-600 underline">console.groq.com › API Keys</a>.
          Só áudios do admin e dos operadores são transcritos.
        </p>
        <input type="password" className={inputCls} value={chaveT} onChange={e => setChaveT(e.target.value)} autoComplete="new-password"
          placeholder={cfg.transcricaoConfigurada ? '•••••• salva (deixe em branco para manter)' : 'gsk_…'} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={testarTranscricao} disabled={!chaveT && !cfg.transcricaoConfigurada}
            className="flex items-center gap-2 border border-gray-200 text-gray-700 hover:bg-gray-50 font-medium px-4 py-2 rounded-xl text-sm disabled:opacity-50">
            <PlugZap className="w-4 h-4" /> Testar
          </button>
          {testeT && <span className={`text-xs ${testeT.ok ? 'text-green-700' : 'text-red-600'}`}>{testeT.texto}</span>}
        </div>
      </div>

      {/* WhatsApp */}
      <div className={card}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-gray-700 flex items-center gap-2"><Smartphone className="w-4 h-4" /> WhatsApp</h2>
          {!cfg.ponteConfigurada ? <span className="text-xs bg-gray-100 text-gray-500 font-semibold px-3 py-1 rounded-full border border-gray-200">Não configurado</span>
            : !cfg.ponteOnline ? <span className="text-xs bg-red-50 text-red-600 font-semibold px-3 py-1 rounded-full border border-red-200">Serviço fora do ar</span>
            : cfg.whatsappStatus === 'conectado' ? <span className="text-xs bg-green-50 text-green-700 font-semibold px-3 py-1 rounded-full border border-green-200">Conectado {cfg.whatsappNumero ? formatarTelefone(cfg.whatsappNumero) : ''}</span>
            : cfg.whatsappStatus === 'qr' ? <span className="text-xs bg-amber-50 text-amber-700 font-semibold px-3 py-1 rounded-full border border-amber-200">Aguardando QR</span>
            : <span className="text-xs bg-gray-100 text-gray-600 font-semibold px-3 py-1 rounded-full border border-gray-200">Desconectado</span>}
        </div>

        {cfg.whatsappCaiuEm && cfg.whatsappStatus !== 'conectado' && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 text-sm text-red-700">
            <strong>WhatsApp desconectado desde {formatarDataHoraBR(cfg.whatsappCaiuEm, ' às ')}.</strong> A Menina não recebe mensagens
            até reconectar — use a Opção B (código) ou o QR abaixo.
          </div>
        )}

        <div className="flex gap-2 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5 text-xs text-amber-800">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>O WhatsApp Web não é a API oficial. Use um <strong>chip só para a Menina</strong> e não mande mensagens em massa para quem não salvou o número — isso pode bloquear o número.</span>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-600">1. Token da ponte (Railway)</p>
          {tokenNovo ? (
            <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 space-y-2">
              <p className="text-xs text-blue-800 font-semibold">Copie agora e cole no Railway em PONTE_TOKEN — ele não aparece de novo.</p>
              <div className="flex gap-2">
                <input readOnly value={tokenNovo} className="flex-1 min-w-0 px-2 py-1.5 border border-blue-200 rounded-lg text-xs font-mono bg-white" onFocus={e => e.target.select()} />
                <button type="button" onClick={() => navigator.clipboard?.writeText(tokenNovo).then(() => setAviso('Token copiado.'))}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1"><Copy className="w-3.5 h-3.5" /> Copiar</button>
              </div>
            </div>
          ) : !cfg.ponteConfigurada ? (
            <>
              <p className="text-xs text-gray-500">O serviço do WhatsApp roda no Railway e usa este token para falar com o sistema.</p>
              <button type="button" onClick={gerarToken} className="flex items-center gap-2 border border-gray-200 text-gray-700 hover:bg-gray-50 font-medium px-4 py-2 rounded-xl text-sm">
                <KeyRound className="w-4 h-4" /> Gerar token
              </button>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs bg-green-50 text-green-700 font-semibold px-2.5 py-1 rounded-full border border-green-200">Token configurado</span>
              {!trocandoToken ? (
                <button type="button" onClick={() => setTrocandoToken(true)} className="text-xs text-gray-400 underline hover:text-gray-600">Trocar token</button>
              ) : (
                <div className="w-full bg-red-50 border border-red-100 rounded-xl p-3 space-y-2">
                  <p className="text-xs text-red-700">
                    Trocar o token <strong>desliga o WhatsApp da Menina</strong> até você colar o token novo no Railway (PONTE_TOKEN).
                    Não resolve QR que não lê — para isso use os botões do passo 2. Para confirmar, digite <strong>TROCAR</strong>.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input value={confirmaToken} onChange={e => setConfirmaToken(e.target.value)} placeholder="TROCAR" autoCapitalize="characters"
                      className="w-32 px-2 py-1.5 border border-red-200 rounded-lg text-sm bg-white" />
                    <button type="button" onClick={gerarToken} disabled={confirmaToken.trim().toUpperCase() !== 'TROCAR'}
                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold disabled:opacity-40">Trocar token</button>
                    <button type="button" onClick={() => { setTrocandoToken(false); setConfirmaToken(''); }} className="px-3 py-1.5 rounded-lg text-xs text-gray-600">Cancelar</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {cfg.ponteConfigurada && cfg.ponteOnline && cfg.whatsappStatus !== 'conectado' && (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-gray-600">2. Conectar o número da Menina</p>

            <div className="rounded-xl border border-gray-200 p-3 space-y-2">
              <p className="text-xs font-semibold text-gray-700">Opção A — QR code</p>
              <p className="text-xs text-gray-500">
                No celular do chip: WhatsApp › Configurações › <strong>Dispositivos conectados</strong> › Conectar dispositivo, e aponte para o QR.
                Ele muda sozinho a cada ~20 s; se não ler, toque em &quot;Gerar novo QR code&quot; e aponte logo em seguida, com o brilho da tela no máximo.
              </p>
              {cfg.whatsappStatus === 'qr' && cfg.whatsappQr ? (
                <img src={cfg.whatsappQr} alt="QR code do WhatsApp" className="w-72 h-72 max-w-full bg-white border border-gray-200 rounded-xl" />
              ) : (
                <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="w-4 h-4 animate-spin" /> Preparando o QR…</p>
              )}
              <button type="button" onClick={() => comando('novo_qr')} disabled={pedindo !== ''}
                className="flex items-center gap-2 border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 font-medium px-4 py-2 rounded-xl text-sm disabled:opacity-50">
                {pedindo === 'qr' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Gerar novo QR code
              </button>
            </div>

            <div className="rounded-xl border border-gray-200 p-3 space-y-2">
              <p className="text-xs font-semibold text-gray-700">Opção B — código (sem QR)</p>
              <p className="text-xs text-gray-500">
                Digite o número do chip da Menina e toque em &quot;Gerar código&quot;. No celular: Dispositivos conectados › Conectar dispositivo ›
                <strong> Conectar com número de telefone</strong>, e digite o código que aparecer aqui.
              </p>
              <div className="flex flex-wrap gap-2">
                <input value={numeroChip} onChange={e => setNumeroChip(e.target.value)} placeholder="(99) 99999-9999" inputMode="tel"
                  className="w-48 px-3 py-2 border border-gray-200 rounded-xl text-sm bg-gray-50" />
                <button type="button" onClick={() => comando('codigo_pareamento')} disabled={pedindo !== '' || numeroChip.replace(/\D/g, '').length < 10}
                  className="flex items-center gap-2 border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 font-medium px-4 py-2 rounded-xl text-sm disabled:opacity-50">
                  {pedindo === 'codigo' ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} Gerar código
                </button>
              </div>
              {cfg.whatsappCodigo && (
                <div className="bg-gray-900 text-white rounded-xl px-4 py-3 inline-block">
                  <p className="text-[11px] text-gray-300">Código para digitar no celular</p>
                  <p className="text-3xl font-mono font-bold tracking-widest">{cfg.whatsappCodigo}</p>
                </div>
              )}
              {cfg.whatsappCodigoErro && <p className="text-xs text-red-600">{cfg.whatsappCodigoErro}</p>}
            </div>
          </div>
        )}
        {cfg.ponteConfigurada && !cfg.ponteOnline && (
          <p className="text-xs text-gray-500">O serviço do Railway ainda não deu sinal. Depois de publicado com o token, o QR aparece aqui em até 20 segundos.</p>
        )}

        {cfg.whatsappStatus === 'conectado' && cfg.ponteOnline && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-gray-600 flex items-center gap-1"><Users className="w-3.5 h-3.5" /> Grupos que a Menina acompanha</p>
              <button type="button" onClick={() => comando('atualizar_grupos')} className="text-xs text-blue-600 flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> Atualizar</button>
            </div>
            <p className="text-xs text-gray-500">Nos grupos marcados, ela lê as mensagens para ter contexto, mas só responde quando alguém da equipe a chama pelo nome ou responde a uma mensagem dela.</p>
            {cfg.whatsappGrupos.length === 0 && <p className="text-xs text-gray-400">Nenhum grupo encontrado no número conectado.</p>}
            {cfg.whatsappGrupos.map((g: any) => {
              const marcado = grupos.some(x => x.jid === g.jid);
              return (
                <label key={g.jid} className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={marcado} onChange={() => setGrupos(gs => marcado ? gs.filter(x => x.jid !== g.jid) : [...gs, g])} />
                  {g.nome}
                </label>
              );
            })}
            <button type="button" onClick={() => comando('desconectar')} className="flex items-center gap-2 text-xs text-red-600 hover:text-red-700 pt-1">
              <Unplug className="w-3.5 h-3.5" /> Desconectar WhatsApp
            </button>
          </div>
        )}
        {aviso && <p className="text-xs text-blue-700">{aviso}</p>}
      </div>

      {/* Números */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><Phone className="w-4 h-4" /> Números do WhatsApp</h2>
        <p className="text-xs text-gray-500">
          Só estes números podem pedir consultas e ações à Menina no WhatsApp. Qualquer outro número é tratado como contato externo
          e recebe apenas a apresentação da empresa (texto abaixo).
        </p>
        <div>
          <p className="text-xs font-semibold text-gray-600 mb-1">Administrador</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input className={inputCls} placeholder="Nome" value={admin.nome} onChange={e => setContato(contatos.indexOf(admin), 'nome', e.target.value)} />
            <input className={inputCls} placeholder="(99) 98139-2210" inputMode="tel" value={admin.telefone} onChange={e => setContato(contatos.indexOf(admin), 'telefone', e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-600">Operadores</p>
          {operadores.length === 0 && <p className="text-xs text-gray-400">Nenhum operador cadastrado.</p>}
          {operadores.map(op => {
            const idx = contatos.indexOf(op);
            return (
              <div key={idx} className="flex gap-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                  <input className={inputCls} placeholder="Nome" value={op.nome} onChange={e => setContato(idx, 'nome', e.target.value)} />
                  <input className={inputCls} placeholder="(99) 99999-9999" inputMode="tel" value={op.telefone} onChange={e => setContato(idx, 'telefone', e.target.value)} />
                </div>
                <button type="button" onClick={() => setContatos(cs => cs.filter((_, i) => i !== idx))}
                  className="p-2.5 self-start rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label="Remover operador">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
          <button type="button" onClick={() => setContatos(cs => [...cs, { nome: '', telefone: '', papel: 'OPERADOR' }])}
            className="flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700">
            <Plus className="w-4 h-4" /> Adicionar operador
          </button>
        </div>
      </div>

      {/* Lembretes */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><BellRing className="w-4 h-4" /> Lembretes no WhatsApp</h2>
        <p className="text-xs text-gray-500">
          Nos horários abaixo (Brasília) a Menina manda a agenda de vencimentos e pergunta sobre os títulos vencidos em aberto:
          "venceu, já recebeu?". Com <strong>SIM</strong>, ela dá baixa (LIQUIDADO). O mesmo aviso não se repete no mesmo dia.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-gray-600">Horários
            <input className={`${inputCls} mt-1`} value={form.lembreteHorarios} onChange={e => set('lembreteHorarios', e.target.value)} placeholder="08:00,14:00" />
          </label>
          <label className="text-xs font-semibold text-gray-600">Avisar com antecedência de (dias)
            <input className={`${inputCls} mt-1`} value={form.lembreteDias} onChange={e => set('lembreteDias', e.target.value)} placeholder="0,1,3" />
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-sm text-gray-700">
          {(['ADMIN', 'OPERADOR'] as const).map(p => {
            const lista = String(form.lembreteDestino || '').split(',').filter(Boolean);
            const marcado = lista.includes(p);
            return (
              <label key={p} className="flex items-center gap-2">
                <input type="checkbox" checked={marcado}
                  onChange={() => set('lembreteDestino', (marcado ? lista.filter(x => x !== p) : [...lista, p]).join(','))} />
                {p === 'ADMIN' ? 'Administrador recebe' : 'Operadores recebem'}
              </label>
            );
          })}
        </div>
      </div>

      {/* Texto externo */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><MessageSquareText className="w-4 h-4" /> Resposta para contatos externos</h2>
        <p className="text-xs text-gray-500">
          O que a Menina responde a números não cadastrados: quem somos, o que fazemos e o que precisamos para analisar o cadastro.
          Ela nunca passa dados do sistema para esses contatos. Revise a lista de documentos.
        </p>
        <textarea className={`${inputCls} min-h-[220px]`} value={form.textoExterno} onChange={e => set('textoExterno', e.target.value)} />
      </div>

      {/* Consumo */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><BarChart3 className="w-4 h-4" /> Consumo</h2>
        <div className="grid grid-cols-3 gap-3">
          {[
            ['Hoje', usd(dados.consumo.hoje.custoUsd), `${dados.consumo.hoje.mensagens} mensagens`],
            ['Este mês', usd(dados.consumo.mes.custoUsd), `${dados.consumo.mes.mensagens} mensagens`],
            ['Média', usd(dados.consumo.mediaPorMensagemUsd, 4), 'por mensagem'],
          ].map(([t, v, s]) => (
            <div key={t} className="bg-gray-50 rounded-xl p-3">
              <p className="text-[11px] text-gray-500">{t}</p>
              <p className="text-base font-bold text-gray-800">{v}</p>
              <p className="text-[11px] text-gray-400">{s}</p>
            </div>
          ))}
        </div>
        {dados.consumo.porModelo.length > 0 && (
          <div className="text-xs text-gray-600 space-y-1">
            {dados.consumo.porModelo.map((p: any) => (
              <div key={p.modelo} className="flex justify-between border-b border-gray-50 py-1">
                <span>{motores.find(m => m.id === p.modelo)?.nome ?? p.modelo}</span>
                <span>{p.mensagens} msg · {usd(p.custoUsd)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-gray-400">Custo calculado com o uso de tokens informado pela Anthropic e a tabela de preços acima. A fatura oficial fica no console da Anthropic.</p>
      </div>

      {/* Memória */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><Brain className="w-4 h-4" /> Memória</h2>
        <p className="text-xs text-gray-500">Fatos que a Menina guardou para lembrar nas próximas conversas. Peça "Menina, lembra que…" ou "esquece…", ou apague aqui.</p>
        {dados.memorias.length === 0 ? <p className="text-xs text-gray-400">Nada guardado ainda.</p> : (
          <div className="divide-y divide-gray-50">
            {dados.memorias.map((m: any) => (
              <div key={m.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="text-gray-700">{m.fato}</p>
                  <p className="text-gray-400">
                    {m.escopo === 'PESSOA' ? `sobre ${m.chave}` : m.escopo === 'GERAL' ? 'geral' : `${m.escopo.toLowerCase()} ${m.chave ?? ''}`}
                    {m.origem ? ` · ${m.origem}` : ''} · {formatarDataHoraBR(m.criadoEm, ' ')}
                  </p>
                </div>
                <button type="button" onClick={() => apagarMemoria(m.id)} className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 shrink-0" aria-label="Apagar">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Histórico */}
      <div className={card}>
        <h2 className="font-semibold text-gray-700 flex items-center gap-2"><History className="w-4 h-4" /> Registro de ações</h2>
        {dados.acoes.length === 0 ? (
          <p className="text-xs text-gray-400">Nada registrado ainda.</p>
        ) : (
          <div className="divide-y divide-gray-50">
            {dados.acoes.map((a: any) => (
              <div key={a.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="text-gray-700">
                    <span className={a.sucesso ? '' : 'text-red-600'}>{FERRAMENTA_LABEL[a.ferramenta] ?? a.ferramenta}</span>
                    <span className="text-gray-400"> · {a.solicitante} · {a.canal === 'SISTEMA' ? 'sistema' : 'WhatsApp'}</span>
                  </p>
                  <p className="text-gray-400 truncate">{JSON.stringify(a.parametros)}</p>
                </div>
                <span className="text-gray-400 shrink-0">{formatarDataHoraBR(a.criadoEm, ' ')}</span>
              </div>
            ))}
          </div>
        )}
        {dados.conversas.length > 0 && (
          <div className="pt-2">
            <p className="text-xs font-semibold text-gray-600 mb-1">Conversas recentes</p>
            {dados.conversas.map((c: any) => (
              <div key={c.id} className="flex justify-between text-xs text-gray-600 py-1">
                <span>{c.titulo ?? c.chave} <span className="text-gray-400">· {c.canal === 'SISTEMA' ? 'sistema' : 'WhatsApp'} · {c._count.mensagens} mensagens</span></span>
                <span className="text-gray-400">{formatarDataHoraBR(c.atualizadoEm, ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Salvar (fixo no rodapé, bom no iPhone) */}
      <div className="sticky bottom-0 z-30 -mx-4 md:mx-0 bg-white/95 backdrop-blur border-t md:border border-gray-100 md:rounded-2xl px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-3">
        <div className="flex flex-wrap items-center gap-3 pr-28 md:pr-0">
          <button type="button" onClick={() => salvar()} disabled={salvando}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-xl text-sm shadow-sm disabled:opacity-60">
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar
          </button>
          {msg && (
            <span className={`flex items-center gap-1.5 text-sm ${msg.ok ? 'text-green-600' : 'text-red-600'}`}>
              {msg.ok ? <CheckCircle className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />} {msg.texto}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
