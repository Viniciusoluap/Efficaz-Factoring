import type { Metadata } from 'next';
import PaginaLegal from '@/components/PaginaLegal';

export const metadata: Metadata = {
  title: 'Política de Privacidade | Efficaz Factoring',
  description: 'Como a Efficaz Factoring trata dados pessoais, conforme a Lei Geral de Proteção de Dados (LGPD).',
};

export default function PrivacidadePage() {
  return (
    <PaginaLegal titulo="Política de Privacidade" atualizadoEm="dezembro de 2026">
      <p>
        Esta política explica como a <strong>EFFICAZ SERVIÇOS FINANCEIROS LTDA</strong> (&quot;Efficaz Factoring&quot;),
        inscrita no CNPJ sob o nº 04.578.232/0001-82, com sede na Rua Leôncio Pires Dourado, nº 840-A, Bairro Bacuri,
        Imperatriz – MA, CEP 65.901-020, trata os dados pessoais de quem usa este site e os sistemas da empresa, de acordo
        com a Lei nº 13.709/2018 (Lei Geral de Proteção de Dados – LGPD).
      </p>

      <h2>1. Quem é o responsável pelos dados</h2>
      <p>
        A Efficaz Factoring é a controladora dos dados pessoais tratados neste site e em seus sistemas. Dúvidas e
        solicitações sobre dados pessoais podem ser enviadas ao canal do encarregado pelo e-mail{' '}
        <a href="mailto:contato@grupoefficaz.com.br">contato@grupoefficaz.com.br</a> ou pelo telefone (99) 8139-2210.
      </p>

      <h2>2. Quais dados coletamos</h2>
      <ul>
        <li><strong>Formulário de contato do site:</strong> nome, empresa, e-mail, telefone/WhatsApp, porte da empresa, serviço de interesse e a mensagem enviada.</li>
        <li><strong>Clientes e fornecedores (cadastro e portal):</strong> nome ou razão social, CPF ou CNPJ, e-mail, telefone, endereço, dados do representante legal e credenciais de acesso ao portal (a senha é guardada de forma criptografada).</li>
        <li><strong>Operações de antecipação:</strong> dados dos títulos negociados (cheques, boletos e notas promissórias), incluindo nome e CPF/CNPJ de emitentes e sacados, valores, datas e documentos anexados, como contratos assinados e imagens de cheques.</li>
        <li><strong>Dados de uso:</strong> cookies estritamente necessários para manter a sessão de login e registros técnicos de acesso para segurança.</li>
      </ul>

      <h2>3. Para que usamos os dados e com qual base legal</h2>
      <ul>
        <li><strong>Responder solicitações de contato e propostas</strong> — procedimentos preliminares a contrato, a pedido do titular (art. 7º, V).</li>
        <li><strong>Realizar operações de fomento mercantil, emitir contratos, boletos e documentos de cobrança</strong> — execução de contrato (art. 7º, V).</li>
        <li><strong>Cumprir obrigações legais, fiscais e regulatórias</strong>, como escrituração e prevenção à lavagem de dinheiro — obrigação legal (art. 7º, II).</li>
        <li><strong>Cobrar títulos e defender direitos em processos</strong> — exercício regular de direitos (art. 7º, VI) e proteção do crédito (art. 7º, X).</li>
        <li><strong>Manter a segurança dos sistemas e evitar fraudes</strong> — legítimo interesse (art. 7º, IX).</li>
      </ul>

      <h2>4. Com quem compartilhamos</h2>
      <p>Os dados são compartilhados apenas quando necessário para as finalidades acima, com:</p>
      <ul>
        <li>instituições financeiras e de pagamento, para emissão e liquidação de boletos e transferências;</li>
        <li>fornecedores de recursos (cessionários) que participam da operação;</li>
        <li>contabilidade e assessoria jurídica da empresa;</li>
        <li>prestadores de tecnologia que operam em nosso nome: hospedagem e banco de dados em nuvem, envio de e-mails e mensagens e leitura automática de imagens de cheques;</li>
        <li>autoridades públicas, quando exigido por lei ou ordem judicial.</li>
      </ul>
      <p>
        Alguns prestadores de tecnologia podem armazenar ou processar dados fora do Brasil. Nesses casos, a transferência
        segue o art. 33 da LGPD, com prestadores que adotam padrões de proteção compatíveis.
      </p>

      <h2>5. Por quanto tempo guardamos</h2>
      <p>
        Mantemos os dados pelo tempo necessário para cumprir as finalidades desta política e as obrigações legais e
        regulatórias, em regra por no mínimo 5 (cinco) anos após o encerramento da relação ou da operação, e enquanto houver
        prazo para exercício de direitos em processos. Dados de contato de quem não se tornou cliente são eliminados quando
        deixam de ser necessários.
      </p>

      <h2>6. Como protegemos</h2>
      <p>
        Usamos conexão criptografada (HTTPS), senhas guardadas com criptografia, acesso aos sistemas restrito por perfil
        e registro de acessos. Nenhum sistema é totalmente imune a incidentes; se ocorrer um incidente relevante,
        comunicaremos os titulares e a ANPD conforme a lei.
      </p>

      <h2 id="direitos">7. Seus direitos (LGPD, art. 18)</h2>
      <p>Você pode, a qualquer momento e sem custo:</p>
      <ul>
        <li>confirmar se tratamos seus dados e ter acesso a eles;</li>
        <li>corrigir dados incompletos, inexatos ou desatualizados;</li>
        <li>pedir anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade com a lei;</li>
        <li>pedir a portabilidade dos dados a outro fornecedor;</li>
        <li>saber com quem compartilhamos seus dados;</li>
        <li>revogar consentimento, quando o tratamento se basear nele;</li>
        <li>apresentar reclamação à Autoridade Nacional de Proteção de Dados (ANPD).</li>
      </ul>
      <p>
        Para exercer seus direitos, escreva para <a href="mailto:contato@grupoefficaz.com.br">contato@grupoefficaz.com.br</a>.
        Podemos pedir informações para confirmar sua identidade. Alguns dados precisam ser mantidos mesmo após o pedido,
        quando a lei exigir.
      </p>

      <h2>8. Cookies</h2>
      <p>
        O site e o sistema usam apenas cookies necessários para o funcionamento, como o que mantém você conectado ao sistema.
        Não usamos cookies de publicidade.
      </p>

      <h2>9. Alterações</h2>
      <p>
        Esta política pode ser atualizada. A data da última atualização fica no topo desta página.
      </p>
    </PaginaLegal>
  );
}
