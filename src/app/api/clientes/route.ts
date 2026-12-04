import { NextRequest, NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { gerarSenhaAcesso } from '@/lib/senha';

export async function GET(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const ativo = req.nextUrl.searchParams.get('ativo');
  const where = ativo ? { ativo: ativo === 'true' } : {};
  const clientes = await prisma.cliente.findMany({ where, orderBy: { nome: 'asc' } });
  return NextResponse.json(clientes);
}

export async function POST(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  try {
    const { nome, cpfCnpj, email, telefone, endereco, senhaPortal, representanteNome, representanteCpf } = await req.json();
    if (!nome || !cpfCnpj || !email) {
      return NextResponse.json({ error: 'Nome, CPF/CNPJ e e-mail são obrigatórios.' }, { status: 400 });
    }

    const senhaHash = senhaPortal
      ? await bcrypt.hash(senhaPortal, 10)
      : await bcrypt.hash(gerarSenhaAcesso(), 10); // acesso real é gerado depois em "Gerar senha do portal"

    const usuario = await prisma.usuario.create({
      data: { nome, email, senha: senhaHash, perfil: 'CLIENTE' },
    });

    const cliente = await prisma.cliente.create({
      data: {
        usuarioId: usuario.id, nome, cpfCnpj, email, telefone, endereco,
        ...(representanteNome ? { representanteNome } : {}),
        ...(representanteCpf ? { representanteCpf } : {}),
      },
    });

    return NextResponse.json(cliente, { status: 201 });
  } catch (err: any) {
    if (err.code === 'P2002') {
      return NextResponse.json({ error: 'CPF/CNPJ ou e-mail já cadastrado.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Erro ao criar cliente.' }, { status: 500 });
  }
}
