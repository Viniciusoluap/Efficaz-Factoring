'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Save, Settings, AlertCircle, CheckCircle, Info, Building2, Sparkles, ChevronRight, PlugZap, BellRing, Loader2 } from 'lucide-react';

const defaultForm = {
  nomeEmpresa: 'Efficaz Factoring',
  cnpj: '04.578.232/0001-82',
  emailSistema: 'contato@grupoefficaz.com.br',
  telefone: '(99) 8139-2210',
  endereco: 'Rua Leôncio Pires Dourado, nº 840-A, Bairro Bacuri, Imperatriz – MA, CEP 65.901-020',
  taxaMinimaFiscal: '0.5',
  aliquotaImposto: '35',
  aliquotaPIS: '1.65',
  aliquotaCOFINS: '7.6',
  aliquotaIRPJ: '15',
  aliquotaCSLL: '9',
  aliquotaISS: '5',
  aliquotaIOF: '0.38',
  asaasApiKey: '',
  asaasSandbox: 'false',
};

export default function ConfiguracoesPage() {
  const [form, setForm] = useState(defaultForm);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'ok' | 'erro'>('idle');
  const [erroMsg, setErroMsg] = useState('');
  // Só permite salvar depois de ler a configuração atual (evita sobrescrever com os valores padrão)
  const [carregado, setCarregado] = useState(false);
  const [asaasSalvo, setAsaasSalvo] = useState({ chave: false, webhook: false });
  const [asaasMsg, setAsaasMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [asaasOcupado, setAsaasOcupado] = useState(false);

  useEffect(() => {
    fetch('/api/configuracoes').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then(d => {
      setCarregado(true);
      if (d) setAsaasSalvo({ chave: !!d.asaasConfigurado, webhook: !!d.asaasWebhookConfigurado });
      if (d) setForm({
        nomeEmpresa: d.nomeEmpresa ?? 'Efficaz Factoring',
        cnpj: d.cnpj ?? '04.578.232/0001-82',
        emailSistema: d.emailSistema ?? 'contato@grupoefficaz.com.br',
        telefone: d.telefone ?? '(99) 8139-2210',
        endereco: d.endereco ?? 'Rua Leôncio Pires Dourado, nº 840-A, Bairro Bacuri, Imperatriz – MA, CEP 65.901-020',
        taxaMinimaFiscal: String(d.taxaMinimaFiscal ?? 0.5),
        aliquotaImposto: String(d.aliquotaImposto ?? 35),
        aliquotaPIS: String(d.aliquotaPIS ?? 1.65),
        aliquotaCOFINS: String(d.aliquotaCOFINS ?? 7.6),
        aliquotaIRPJ: String(d.aliquotaIRPJ ?? 15),
        aliquotaCSLL: String(d.aliquotaCSLL ?? 9),
        aliquotaISS: String(d.aliquotaISS ?? 5),
        aliquotaIOF: String(d.aliquotaIOF ?? 0.38),
        // Segredos nunca vêm do servidor: em branco = manter o valor salvo
        asaasApiKey: '',
        asaasSandbox: d.asaasSandbox === true ? 'true' : 'false',
      });
    }).catch(() => {
      setErroMsg('Não foi possível carregar as configurações atuais. Recarregue a página antes de salvar.');
      setStatus('erro');
    });
  }, []);

  const set = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));
  const inputCls = 'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all';

  const totalImpostos = [
    parseFloat(form.aliquotaPIS) || 0,
    parseFloat(form.aliquotaCOFINS) || 0,
    parseFloat(form.aliquotaIRPJ) || 0,
    parseFloat(form.aliquotaCSLL) || 0,
    parseFloat(form.aliquotaISS) || 0,
    parseFloat(form.aliquotaIOF) || 0,
  ].reduce((a, b) => a + b, 0);

  // Salva tudo; devolve true se deu certo (usado pelo botão Salvar e pelo "Ativar aviso de pagamento")
  const salvarConfig = async (): Promise<boolean> => {
    if (!carregado) return false;
    setLoading(true); setStatus('idle'); setErroMsg('');
    try {
      const res = await fetch('/api/configuracoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          aliquotaImposto: String(totalImpostos.toFixed(2)),
          asaasSandbox: form.asaasSandbox === 'true',
        }),
      });
      if (res.ok) {
        const salvo = await res.json().catch(() => null);
        if (salvo) setAsaasSalvo({ chave: !!salvo.asaasConfigurado, webhook: !!salvo.asaasWebhookConfigurado });
        setForm(p => ({ ...p, asaasApiKey: '' }));
        setStatus('ok');
        return true;
      }
      const body = await res.json().catch(() => ({}));
      setErroMsg(`Erro ${res.status}: ${body?.error ?? 'desconhecido'}`);
      setStatus('erro');
      return false;
    } catch (err) {
      setErroMsg(err instanceof Error ? err.message : 'Erro de rede');
      setStatus('erro');
      return false;
    }
    finally { setLoading(false); }
  };

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    await salvarConfig();
  };

  const testarAsaas = async () => {
    setAsaasOcupado(true); setAsaasMsg(null);
    try {
      const r = await fetch('/api/asaas/testar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: form.asaasApiKey, sandbox: form.asaasSandbox === 'true' }),
      });
      const d = await r.json().catch(() => ({}));
      setAsaasMsg(d.ok
        ? { ok: true, texto: `Chave válida (${d.ambiente}). Saldo: ${Number(d.saldo).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.${form.asaasApiKey ? ' Agora toque em "Ativar aviso de pagamento" (ele já salva a chave).' : ''}` }
        : { ok: false, texto: d.error || `Erro ${r.status}` });
    } catch { setAsaasMsg({ ok: false, texto: 'Erro de rede.' }); }
    finally { setAsaasOcupado(false); }
  };

  const ativarAvisoAsaas = async () => {
    setAsaasOcupado(true); setAsaasMsg(null);
    try {
      // Chave digitada e ainda não salva: salva antes (num toque só)
      if (form.asaasApiKey || !asaasSalvo.chave) {
        if (!form.asaasApiKey && !asaasSalvo.chave) { setAsaasMsg({ ok: false, texto: 'Cole a chave do Asaas primeiro.' }); return; }
        const ok = await salvarConfig();
        if (!ok) { setAsaasMsg({ ok: false, texto: 'Não consegui salvar a chave. Veja a mensagem no fim da página.' }); return; }
      }
      const r = await fetch('/api/asaas/webhook', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { setAsaasSalvo(v => ({ ...v, webhook: true })); setAsaasMsg({ ok: true, texto: 'Aviso de pagamento ativado no Asaas.' }); }
      else setAsaasMsg({ ok: false, texto: d.error || `Erro ${r.status}` });
    } catch { setAsaasMsg({ ok: false, texto: 'Erro de rede.' }); }
    finally { setAsaasOcupado(false); }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <Link href="/sistema/configuracoes/menina" className="flex items-center gap-3 bg-white rounded-2xl p-4 border border-gray-100 shadow-sm hover:border-blue-200 transition-colors">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center shrink-0">
          <Sparkles className="w-5 h-5 text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-700 text-sm">Menina — Assistente de IA</p>
          <p className="text-xs text-gray-500">Motor, chave do Claude, números do admin e operadores, consumo e histórico</p>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-300" />
      </Link>

      <form onSubmit={salvar} className="space-y-5">
        {/* Empresa */}
        <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm space-y-4">
          <h2 className="font-semibold text-gray-700 flex items-center gap-2">
            <Settings className="w-4 h-4" /> Empresa
          </h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-600 mb-1">Nome da Empresa</label>
              <input className={inputCls} value={form.nomeEmpresa} onChange={e => set('nomeEmpresa', e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">CNPJ</label>
              <input className={inputCls} value={form.cnpj} onChange={e => set('cnpj', e.target.value)} placeholder="00.000.000/0001-00" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Telefone</label>
              <input className={inputCls} value={(form as any).telefone ?? ''} onChange={e => set('telefone', e.target.value)} placeholder="(99) 9999-9999" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">E-mail do Sistema</label>
              <input type="email" className={inputCls} value={form.emailSistema} onChange={e => set('emailSistema', e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Endereço Completo</label>
              <input className={inputCls} value={(form as any).endereco ?? ''} onChange={e => set('endereco', e.target.value)} placeholder="Rua, nº, Bairro, Cidade – UF, CEP" />
            </div>
          </div>
        </div>

        {/* Motor Fiscal */}
        <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-gray-700">Motor Fiscal — Lucro Presumido</h2>
            <span className="text-xs bg-blue-50 text-blue-700 font-semibold px-3 py-1 rounded-full border border-blue-100">
              Carga total: {totalImpostos.toFixed(2)}%
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Taxa Mínima Fiscal (% a.m.)</label>
            <input type="number" step="0.01" min="0" className={inputCls} value={form.taxaMinimaFiscal} onChange={e => set('taxaMinimaFiscal', e.target.value)} />
            <p className="text-xs text-gray-400 mt-1">Usada no espelho fiscal para reduzir a base tributária.</p>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <div className="flex items-center gap-2 mb-3">
              <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Impostos Individuais (Factoring — Fomento Mercantil)</p>
              <Info className="w-3.5 h-3.5 text-gray-400" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { key: 'aliquotaPIS', label: 'PIS (%)', hint: 'Padrão: 1,65%' },
                { key: 'aliquotaCOFINS', label: 'COFINS (%)', hint: 'Padrão: 7,60%' },
                { key: 'aliquotaIRPJ', label: 'IRPJ (%)', hint: 'Padrão: 15,00%' },
                { key: 'aliquotaCSLL', label: 'CSLL (%)', hint: 'Padrão: 9,00%' },
                { key: 'aliquotaISS', label: 'ISS (%)', hint: 'Máx. municipal: 5%' },
                { key: 'aliquotaIOF', label: 'IOF (%)', hint: 'Padrão: 0,38%' },
              ].map(({ key, label, hint }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">{label}</label>
                  <input
                    type="number" step="0.01" min="0" max="100"
                    className={inputCls}
                    value={(form as any)[key]}
                    onChange={e => set(key, e.target.value)}
                  />
                  <p className="text-xs text-gray-400 mt-0.5">{hint}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 flex items-center justify-between">
              <span className="text-xs text-blue-700 font-medium">Carga tributária efetiva total</span>
              <span className="text-sm font-bold text-blue-700">{totalImpostos.toFixed(2)}%</span>
            </div>
          </div>
        </div>

        {/* Asaas */}
        <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-700 flex items-center gap-2">
              <Building2 className="w-4 h-4" /> Asaas — boletos, saldo e extrato
            </h2>
            {asaasSalvo.chave && !form.asaasApiKey ? (
              <span className="text-xs bg-green-50 text-green-700 font-semibold px-3 py-1 rounded-full border border-green-200">Chave salva</span>
            ) : form.asaasApiKey ? (
              <span className="text-xs bg-amber-50 text-amber-700 font-semibold px-3 py-1 rounded-full border border-amber-200">Falta salvar</span>
            ) : (
              <span className="text-xs bg-gray-100 text-gray-500 font-semibold px-3 py-1 rounded-full border border-gray-200">Não configurado</span>
            )}
          </div>

          <div className="bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-xs text-blue-800 space-y-1">
            <p>No app do Asaas: <strong>menu do usuário › Integrações › Chaves de API › Gerar chave</strong>. Copie e cole aqui; depois de salva, ela não aparece mais.</p>
            <p>A conta precisa estar <strong>aprovada</strong> no Asaas para emitir boletos. O Asaas não manda e-mail nem SMS ao sacado: a cobrança fica com vocês.</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Chave da API do Asaas</label>
            <input
              type="password"
              className={inputCls}
              value={form.asaasApiKey}
              onChange={e => set('asaasApiKey', e.target.value)}
              placeholder={asaasSalvo.chave ? '•••••• salva (deixe em branco para manter)' : '$aact_…'}
              autoComplete="new-password"
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => set('asaasSandbox', form.asaasSandbox === 'true' ? 'false' : 'true')}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${form.asaasSandbox === 'true' ? 'bg-amber-400' : 'bg-blue-600'}`}
              aria-label="Alternar ambiente do Asaas"
            >
              <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${form.asaasSandbox === 'true' ? 'translate-x-1' : 'translate-x-4'}`} />
            </button>
            <span className="text-xs text-gray-600 font-medium">
              {form.asaasSandbox === 'true' ? 'Sandbox (testes) — boletos não são reais' : 'Produção — boletos reais'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={testarAsaas} disabled={asaasOcupado || (!form.asaasApiKey && !asaasSalvo.chave)}
              className="flex items-center gap-2 border border-gray-200 text-gray-700 hover:bg-gray-50 font-medium px-4 py-2 rounded-xl text-sm disabled:opacity-50">
              {asaasOcupado ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} Testar
            </button>
            <button type="button" onClick={ativarAvisoAsaas} disabled={asaasOcupado || loading || (!asaasSalvo.chave && !form.asaasApiKey)}
              className="flex items-center gap-2 border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 font-medium px-4 py-2 rounded-xl text-sm disabled:opacity-50">
              <BellRing className="w-4 h-4" /> {asaasSalvo.webhook ? 'Refazer aviso de pagamento' : 'Ativar aviso de pagamento'}
            </button>
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${asaasSalvo.webhook ? 'bg-green-50 text-green-700 border-green-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
              {asaasSalvo.webhook ? 'Baixa automática ligada' : 'Baixa automática desligada'}
            </span>
          </div>
          {!asaasSalvo.chave && !form.asaasApiKey && (
            <p className="text-xs text-amber-700">Cole a chave acima; depois toque em "Ativar aviso de pagamento" (ele salva a chave e liga a baixa automática).</p>
          )}
          <p className="text-xs text-gray-400">
            Com o aviso ativo, quando o sacado paga, o título vira LIQUIDADO sozinho e a Menina avisa a equipe no WhatsApp.
            <strong> Não crie o webhook no app do Asaas</strong>: o sistema cria sozinho, com o endereço e a senha certos.
            Se trocar a chave ou o ambiente, toque em "Ativar aviso de pagamento" de novo.
          </p>
          {asaasMsg && <p className={`text-xs ${asaasMsg.ok ? 'text-green-700' : 'text-red-600'}`}>{asaasMsg.texto}</p>}
        </div>

        {status === 'ok' && (
          <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-green-600 text-sm">
            <CheckCircle className="w-4 h-4" /> Configurações salvas com sucesso!
          </div>
        )}
        {status === 'erro' && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-600 text-sm">
            <AlertCircle className="w-4 h-4" /> {erroMsg || 'Erro ao salvar. Tente novamente.'}
          </div>
        )}

        <button type="submit" disabled={loading || !carregado}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-xl transition-colors disabled:opacity-60 text-sm shadow-sm">
          <Save className="w-4 h-4" /> {loading ? 'Salvando...' : 'Salvar Configurações'}
        </button>
      </form>
    </div>
  );
}
