import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { DEVEDOR_SIGILOSO } from '@/lib/sigilo';

export async function GET() {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || user?.perfil !== 'FORNECEDOR') {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  const fornecedorId = user?.fornecedorId as string | null;
  if (!fornecedorId) return NextResponse.json({ error: 'Fornecedor não vinculado.' }, { status: 403 });

  const [fornecedor, titulos] = await Promise.all([
    prisma.fornecedor.findUnique({
      where: { id: fornecedorId },
      select: { id: true, nome: true, cpfCnpj: true, email: true, telefone: true, capitalTotal: true },
    }),
    prisma.titulo.findMany({
      where: { fornecedorId },
      orderBy: [{ dataVencimento: 'asc' }],
      select: {
        id: true, numero: true, tipo: true, status: true,
        valor: true, custoCedente: true, dataVencimento: true,
        prazo: true, emitenteNome: true, emitenteCpfCnpj: true, sacadoNome: true, sacadoCpfCnpj: true,
        cliente: { select: { cpfCnpj: true } },
      },
    }),
  ]);

  // Sigilo: o investidor não vê quem é o cliente (cedente). Quando emitente ou sacado é o próprio
  // cliente, o nome é trocado; nenhum CPF/CNPJ e nenhum dado do cliente vão para o navegador.
  const doc = (v?: string | null) => String(v ?? '').replace(/\D/g, '');
  const seguro = titulos.map(({ emitenteCpfCnpj, sacadoCpfCnpj, cliente, ...t }) => {
    const cli = doc(cliente?.cpfCnpj);
    return {
      ...t,
      emitenteNome: cli && doc(emitenteCpfCnpj) === cli ? DEVEDOR_SIGILOSO : t.emitenteNome,
      sacadoNome: cli && doc(sacadoCpfCnpj) === cli ? DEVEDOR_SIGILOSO : t.sacadoNome,
    };
  });

  return NextResponse.json({ fornecedor, titulos: seguro });
}
