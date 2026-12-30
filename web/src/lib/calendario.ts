import type { Media, Post, Target } from './types';
import { dayKey } from './format';

// O Mês e a Semana do calendário, fora do componente: o que cada dia mostra é regra, e regra errada aqui não quebra
// nada na tela — só mostra o dia errado. Com teste em test/calendario.test.ts.

export interface Entrada {
  post: Post;
  target: Target;
}

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Os destinos de cada dia (a chave é a do `dayKey`), na ordem em que saem. */
export function porDia(posts: Post[]): Map<string, Entrada[]> {
  const dias = new Map<string, Entrada[]>();
  for (const post of posts) {
    const k = dayKey(new Date(post.scheduled_for));
    for (const target of post.targets) {
      const lista = dias.get(k) ?? [];
      lista.push({ post, target });
      dias.set(k, lista);
    }
  }
  for (const lista of dias.values()) lista.sort((a, b) => a.post.scheduled_for.localeCompare(b.post.scheduled_for));
  return dias;
}

/** Os quadros do mês, de domingo a sábado: `null` é o espaço antes do dia 1. */
export function quadrosDoMes(ano: number, mes: number): (number | null)[] {
  const antes = new Date(ano, mes, 1).getDay();
  const dias = new Date(ano, mes + 1, 0).getDate();
  return [...Array<null>(antes).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
}

export type EstadoDoDia = 'falhou' | 'fila' | 'rascunho' | 'publicado' | 'cancelado';

const ESTADO: Record<Target['status'], EstadoDoDia> = {
  failed: 'falhou',
  ambiguous: 'falhou',
  queued: 'fila',
  publishing: 'fila',
  processing: 'fila',
  draft: 'rascunho',
  published: 'publicado',
  canceled: 'cancelado',
};

// Do que mais precisa de alguém pro que menos precisa, a mesma ordem do anel de Stories (storyRing.ts).
const URGENCIA: EstadoDoDia[] = ['falhou', 'fila', 'rascunho', 'publicado', 'cancelado'];

export interface ResumoDoDia {
  estado: EstadoDoDia;
  /** A foto que representa o dia; `null` num dia só de texto. */
  capa: Media | null;
  quantos: number;
}

/**
 * O que um dia mostra no mês, ou `null` se não tem nada. Com vários posts, valem o estado mais urgente e a
 * foto do primeiro que tem uma, começando pelos desse estado: um dia vermelho com a foto do post que saiu
 * bem mandaria abrir o errado.
 */
export function resumoDoDia(entradas: Entrada[]): ResumoDoDia | null {
  if (entradas.length === 0) return null;
  const estados = entradas.map((e) => ESTADO[e.target.status]);
  const estado = URGENCIA.find((u) => estados.includes(u)) ?? 'publicado';
  const comFoto = entradas.filter((e) => e.target.media[0]?.public_url);
  const dona = comFoto.find((e) => ESTADO[e.target.status] === estado) ?? comFoto[0];
  return { estado, capa: dona?.target.media[0] ?? null, quantos: entradas.length };
}

/**
 * A hora que o editor sugere ao criar num dia do calendário, em "AAAA-MM-DDTHH:mm": 9h, ou a próxima hora
 * cheia quando é hoje e as 9h já passaram. `null` num dia que já foi: não há como agendar pra trás.
 */
export function horaSugerida(dia: Date, agora: Date): string | null {
  const nove = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), 9, 0);
  const fim = new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), 23, 59);
  if (fim <= agora) return null;
  let hora = nove;
  if (nove <= agora) {
    hora = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), agora.getHours() + 1, 0);
    if (hora > fim) hora = fim; // depois das 23h, a próxima hora cheia já seria amanhã
  }
  const p = (n: number) => String(n).padStart(2, '0');
  return `${hora.getFullYear()}-${p(hora.getMonth() + 1)}-${p(hora.getDate())}T${p(hora.getHours())}:${p(hora.getMinutes())}`;
}

/** O dia que abre selecionado num mês: hoje, se for o mês de hoje; senão o primeiro que tem post; senão o 1º. */
export function diaDeEntrada(ano: number, mes: number, hoje: Date, temPost: (dia: number) => boolean): number {
  if (hoje.getFullYear() === ano && hoje.getMonth() === mes) return hoje.getDate();
  return quadrosDoMes(ano, mes).find((d): d is number => d !== null && temPost(d)) ?? 1;
}

/** Os sete dias da semana de `d`, de domingo a sábado. `semanas` anda pra frente ou pra trás. */
export function diasDaSemana(d: Date, semanas = 0): Date[] {
  const domingo = d.getDate() - d.getDay() + semanas * 7;
  return Array.from({ length: 7 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), domingo + i));
}

/** "6 a 12 de dezembro", ou "27 dez a 2 jan" quando a semana pega dois meses. */
export function nomeDaSemana(dias: Date[]): string {
  const [a, b] = [dias[0], dias[dias.length - 1]];
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} a ${b.getDate()} de ${MESES[a.getMonth()]}`;
  const curto = (d: Date) => `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;
  return `${curto(a)} a ${curto(b)}`;
}

/** O dia que abre escolhido numa semana (0 é domingo), pela regra do mês: hoje, o primeiro com post, ou domingo. */
export function diaDeEntradaDaSemana(dias: Date[], hoje: Date, temPost: (dia: Date) => boolean): number {
  const deHoje = dias.findIndex((d) => dayKey(d) === dayKey(hoje));
  return deHoje !== -1 ? deHoje : Math.max(0, dias.findIndex(temPost));
}
