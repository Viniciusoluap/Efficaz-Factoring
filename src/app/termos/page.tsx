import type { Metadata } from 'next';
import PaginaLegal from '@/components/PaginaLegal';

export const metadata: Metadata = {
  title: 'Termos de Uso | Efficaz Factoring',
  description: 'Condições de uso do site e do portal de clientes e fornecedores da Efficaz Factoring.',
};

export default function TermosPage() {
  return (
    <PaginaLegal titulo="Termos de Uso" atualizadoEm="dezembro de 2026">
      <p>
        Estes termos regulam o uso do site <strong>grupoefficaz.com.br</strong> e do portal de clientes e fornecedores
        da <strong>EFFICAZ SERVIÇOS FINANCEIROS LTDA</strong> (&quot;Efficaz Factoring&quot;), CNPJ 04.578.232/0001-82,
        com sede em Imperatriz – MA. Ao usar o site ou o portal, você concorda com estes termos.
      </p>

      <h2>1. Sobre os serviços</h2>
      <p>
        A Efficaz Factoring atua no fomento mercantil (factoring), com antecipação de recebíveis e serviços correlatos.
        As informações do site têm caráter informativo e não constituem oferta. Condições, taxas e prazos de cada operação
        são definidos em proposta e contrato próprios, sujeitos à análise de crédito.
      </p>

      <h2>2. Acesso ao portal</h2>
      <ul>
        <li>O acesso é pessoal e intransferível. Guarde sua senha em sigilo e não a compartilhe.</li>
        <li>Você responde pelas ações feitas com seu acesso. Em caso de suspeita de uso indevido, troque a senha e avise a empresa.</li>
        <li>O acesso pode ser suspenso em caso de uso indevido, tentativa de fraude ou encerramento da relação comercial.</li>
      </ul>

      <h2>3. Informações enviadas</h2>
      <p>
        Você se compromete a fornecer informações verdadeiras e atualizadas e a enviar apenas documentos que tenha direito
        de compartilhar. Documentos e títulos enviados podem ser usados na análise e na formalização das operações.
      </p>

      <h2>4. Uso permitido</h2>
      <p>
        É proibido usar o site ou o portal para fins ilícitos, tentar acessar áreas ou dados de outros usuários, testar
        vulnerabilidades sem autorização, enviar conteúdo malicioso ou sobrecarregar os sistemas.
      </p>

      <h2>5. Disponibilidade</h2>
      <p>
        Buscamos manter o site e o portal disponíveis, mas pode haver interrupções para manutenção ou por fatores externos.
        Valores e documentos exibidos no portal têm caráter informativo; prevalecem os contratos e documentos formalizados.
      </p>

      <h2>6. Propriedade intelectual</h2>
      <p>
        Marcas, textos, layout e sistemas pertencem à Efficaz Factoring ou a seus licenciadores e não podem ser copiados
        ou reutilizados sem autorização.
      </p>

      <h2>7. Dados pessoais</h2>
      <p>
        O tratamento de dados pessoais segue a nossa <a href="/privacidade">Política de Privacidade</a>.
      </p>

      <h2>8. Alterações e foro</h2>
      <p>
        Estes termos podem ser atualizados; a versão vigente fica sempre nesta página. Fica eleito o foro da Comarca de
        Imperatriz – MA para dirimir questões relativas a estes termos, salvo disposição legal em contrário.
      </p>

      <h2>9. Contato</h2>
      <p>
        <a href="mailto:contato@grupoefficaz.com.br">contato@grupoefficaz.com.br</a> · (99) 8139-2210
      </p>
    </PaginaLegal>
  );
}
