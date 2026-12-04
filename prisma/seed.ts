import { PrismaClient, Perfil } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// Seed só para ambiente novo (npm run db:seed). Não roda no build e nunca altera
// um usuário já existente. A senha inicial vem de variável de ambiente.
async function main() {
  console.log('Iniciando seed...');

  const senhaInicial = process.env.ADMIN_INITIAL_PASSWORD;
  if (!senhaInicial || senhaInicial.length < 10) {
    throw new Error('Defina ADMIN_INITIAL_PASSWORD (mínimo 10 caracteres) para criar o admin.');
  }
  const senhaHash = await bcrypt.hash(senhaInicial, 10);

  const admin = await prisma.usuario.upsert({
    where: { email: 'admin@grupoefficaz.com.br' },
    update: {},
    create: {
      nome: 'Administrador',
      email: 'admin@grupoefficaz.com.br',
      senha: senhaHash,
      perfil: Perfil.ADMIN,
    },
  });

  await prisma.configuracao.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      taxaMinimaFiscal: 0.5,
      aliquotaImposto: 38.63,
      nomeEmpresa: 'Efficaz Factoring',
      emailSistema: 'contato@grupoefficaz.com.br',
    },
  });

  console.log('Seed concluído! Admin:', admin.email);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
