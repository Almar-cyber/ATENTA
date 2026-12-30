import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { reservaSemData } from '../src/lib/dataDoPost.js';
import { installFakeAdapter, resetDb } from './helpers.js';

// Rascunho sem data. Antes, salvar sem escolher quando gravava "amanhã, 9h": a tela mostrava essa hora
// como se fosse escolha da pessoa, "p/ fila" a aceitava com um clique, e se ela já tivesse passado o
// post saía na varredura seguinte. Agora o post diz que não tem data, e só entra na fila com um
// horário que alguém escolheu e que ainda não passou.

const ORIGIN = 'https://atenta.omangue.co';
const EMAIL = 'rascunho@exemplo.com';

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function register(email: string): Promise<string> {
  await env.DB.prepare(`insert into signup_invites (email) values (?)`).bind(email).run();
  const res = await call(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'senha-de-teste-123', name: email }),
    })
  );
  if (!res.ok) throw new Error(`sign-up falhou (${res.status}): ${await res.text()}`);
  return res.headers.get('set-cookie')!.split(';')[0];
}

const horas = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const maisMinutos = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

interface PostApi {
  id: string;
  body: string;
  scheduled_for: string;
  sem_data: boolean;
  targets: Array<{ id: string; status: string; account_id: string }>;
}

describe('rascunho sem data', () => {
  let cookie: string;
  const restores: Array<() => void> = [];

  const api = (path: string, method = 'GET', body?: unknown) =>
    call(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    );
  const posts = async () => ((await (await api('/api/posts')).json()) as { posts: PostApi[] }).posts;
  const post = async (id: string) => (await posts()).find((p) => p.id === id)!;

  async function criar(payload: Record<string, unknown> = {}): Promise<string> {
    const res = await api('/api/posts', 'POST', { body: 'uma ideia', target_account_ids: ['acc-fb'], save_as: 'draft', ...payload });
    if (res.status !== 201) throw new Error(`${res.status}: ${await res.text()}`);
    return ((await res.json()) as { id: string }).id;
  }
  const praFila = async (id: string, quando?: string, conta?: string) => {
    const alvo = (await post(id)).targets.find((t) => !conta || t.account_id === conta)!;
    return api(`/api/post-targets/${alvo.id}/queue`, 'POST', quando ? { scheduled_for: quando } : undefined);
  };
  const erro = async (res: Response) => ((await res.json()) as { error: string }).error;

  beforeEach(async () => {
    await resetDb();
    cookie = await register(EMAIL);
    for (const [id, rede] of [
      ['acc-fb', 'facebook'],
      ['acc-li', 'linkedin'],
      ['acc-ig', 'instagram'],
    ]) {
      await env.DB.prepare(
        `insert into accounts (id, platform, display_name, external_account_id, status, extra, owner_id)
         values (?, ?, 'Conta', ?, 'active', '{}', (select id from user where email = ?))`
      )
        .bind(id, rede, `ext-${id}`, EMAIL)
        .run();
    }
    await env.DB.prepare(
      `insert into media_assets (id, storage_key, public_url, mime_type, size_bytes, owner_id)
       values ('m-1', 'k-1.jpg', 'https://m.exemplo/1.jpg', 'image/jpeg', 1000, (select id from user where email = ?))`
    )
      .bind(EMAIL)
      .run();
  });
  afterEach(() => {
    while (restores.length) restores.pop()!();
  });

  it('salvar sem escolher quando não inventa horário', async () => {
    const id = await criar();
    expect(await post(id)).toMatchObject({ sem_data: true, targets: [{ status: 'draft' }] });
  });

  it('salvar com data guarda a data', async () => {
    const quando = horas(30);
    expect(await post(await criar({ scheduled_for: quando }))).toMatchObject({ sem_data: false, scheduled_for: quando });
  });

  it('pra entrar direto na fila a data continua obrigatória', async () => {
    const res = await api('/api/posts', 'POST', { body: 'oi', target_account_ids: ['acc-fb'] });
    expect(res.status).toBe(400);
  });

  it('não entra na fila sem alguém escolher a hora', async () => {
    const id = await criar();
    const res = await praFila(id);
    expect(res.status).toBe(409);
    expect(await erro(res)).toContain('ainda não tem data');
    expect((await post(id)).targets[0].status).toBe('draft');
  });

  it('entra na fila com a hora escolhida', async () => {
    const id = await criar();
    const quando = horas(5);
    const res = await praFila(id, quando);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ scheduled_for: quando });
    expect(await post(id)).toMatchObject({ sem_data: false, scheduled_for: quando, targets: [{ status: 'queued' }] });
  });

  it('data que já passou também pede uma nova, em vez de publicar no minuto seguinte', async () => {
    const id = await criar({ scheduled_for: horas(-2) });
    const res = await praFila(id);
    expect(res.status).toBe(409);
    expect(await erro(res)).toContain('já passou');

    expect((await praFila(id, horas(3))).status).toBe(200);
  });

  it('data que ainda vai chegar segue num clique só', async () => {
    const quando = horas(8);
    const id = await criar({ scheduled_for: quando });
    expect((await praFila(id)).status).toBe(200);
    expect(await post(id)).toMatchObject({ scheduled_for: quando, targets: [{ status: 'queued' }] });
  });

  it('recusa escolher uma hora do passado, mas não quem escolheu "agora" há instantes', async () => {
    const id = await criar();
    expect((await praFila(id, horas(-1))).status).toBe(409);
    expect((await praFila(id, new Date(Date.now() - 5_000).toISOString())).status).toBe(200);
  });

  it('o poller não o publica, nem por um caminho que esqueça da marca', async () => {
    const { spy, restore } = installFakeAdapter('facebook', { onPublish: () => ({ state: 'published', externalId: 'x' }) });
    restores.push(restore);
    const id = await criar();
    await env.DB.prepare(`update post_targets set status = 'queued' where scheduled_post_id = ?`).bind(id).run();

    const ctx = createExecutionContext();
    await worker.scheduled({} as ScheduledEvent, env, ctx);
    await waitOnExecutionContext(ctx);

    expect(spy.publishCalls).toHaveLength(0);
  });

  it('no Painel não conta como rascunho que ficou pra trás', async () => {
    await criar();
    const s = (await (await api('/api/summary')).json()) as { por_status: Record<string, number>; atencao: { rascunhos_vencidos: number } };
    expect(s.por_status.draft).toBe(1);
    expect(s.atencao.rascunhos_vencidos).toBe(0);
  });

  it('a reordenação da grade não distribui a data de quem não tem', async () => {
    const semData = await criar();
    const quando = horas(4);
    const comData = await criar({ scheduled_for: quando });
    const res = await api('/api/posts/reschedule', 'POST', { ordered_post_ids: [semData, comData] });
    expect(res.status).toBe(400);
    expect((await post(comData)).scheduled_for).toBe(quando);
  });

  it('reordenar não passa a data vencida de um rascunho pra um post da fila, que sairia na hora', async () => {
    const futuro = horas(30);
    const naFila = await criar({ scheduled_for: futuro });
    expect((await praFila(naFila)).status).toBe(200);
    const vencido = await criar({ scheduled_for: horas(5) });
    const passado = horas(-48);
    await env.DB.prepare(`update scheduled_posts set scheduled_for = ? where id = ?`).bind(passado, vencido).run();

    // O primeiro da lista fica com o horário mais cedo: aqui, o que já passou iria pro post da fila.
    const res = await api('/api/posts/reschedule', 'POST', { ordered_post_ids: [naFila, vencido] });
    expect(res.status).toBe(409);
    expect(await erro(res)).toMatch(/sairia na hora/);
    expect((await post(naFila)).scheduled_for).toBe(futuro);
    expect((await post(vencido)).scheduled_for).toBe(passado);

    // Na ordem em que já estão ninguém herda nada: é o que acontece ao arrastar só uma ideia.
    expect((await api('/api/posts/reschedule', 'POST', { ordered_post_ids: [vencido, naFila] })).status).toBe(200);
    expect((await post(naFila)).scheduled_for).toBe(futuro);
  });

  it('reordenar troca os horários entre os posts, sem inventar nem perder nenhum', async () => {
    const quando = [horas(3), horas(4), horas(5)];
    const ids = [];
    for (const q of quando) ids.push(await criar({ scheduled_for: q }));

    // O último passa pro começo: o primeiro da lista fica com o horário mais cedo.
    const res = await api('/api/posts/reschedule', 'POST', { ordered_post_ids: [ids[2], ids[0], ids[1]] });
    expect(res.status).toBe(200);
    expect((await post(ids[2])).scheduled_for).toBe(quando[0]);
    expect((await post(ids[0])).scheduled_for).toBe(quando[1]);
    expect((await post(ids[1])).scheduled_for).toBe(quando[2]);
  });

  describe('editar', () => {
    it('continua sem data se ninguém escolheu uma', async () => {
      const id = await criar();
      expect((await api(`/api/posts/${id}`, 'PATCH', { body: 'melhor', target_account_ids: ['acc-fb'] })).status).toBe(200);
      expect(await post(id)).toMatchObject({ body: 'melhor', sem_data: true });
    });

    it('escolher a data tira a marca', async () => {
      const id = await criar();
      const quando = horas(9);
      await api(`/api/posts/${id}`, 'PATCH', { scheduled_for: quando });
      expect(await post(id)).toMatchObject({ sem_data: false, scheduled_for: quando });
    });

    it('acrescentar uma conta a um rascunho não a manda pra fila sozinha', async () => {
      const id = await criar({ scheduled_for: horas(-1) });
      await api(`/api/posts/${id}`, 'PATCH', { body: 'oi', target_account_ids: ['acc-fb', 'acc-li'] });
      expect((await post(id)).targets.map((t) => t.status)).toEqual(['draft', 'draft']);
    });

    it('acrescentar uma conta ao que já está na fila entra na fila junto', async () => {
      const id = await criar({ scheduled_for: horas(5), save_as: undefined });
      await api(`/api/posts/${id}`, 'PATCH', { body: 'oi', target_account_ids: ['acc-fb', 'acc-li'] });
      expect((await post(id)).targets.map((t) => t.status)).toEqual(['queued', 'queued']);
    });

    it('"Salvar como rascunho" tira da fila', async () => {
      const id = await criar({ scheduled_for: horas(5), save_as: undefined });
      await api(`/api/posts/${id}`, 'PATCH', { body: 'oi', target_account_ids: ['acc-fb'], save_as: 'draft' });
      expect((await post(id)).targets[0].status).toBe('draft');
    });
  });

  it('dar data a um destino não mexe na do outro que já saiu', async () => {
    const antiga = horas(-20);
    const id = await criar({ scheduled_for: antiga, target_account_ids: ['acc-fb', 'acc-li'] });
    await env.DB.prepare(`update post_targets set status = 'published' where scheduled_post_id = ? and account_id = 'acc-fb'`).bind(id).run();

    const quando = horas(6);
    expect((await praFila(id, quando, 'acc-li')).status).toBe(200);

    const todos = await posts();
    const doFacebook = todos.find((p) => p.targets.some((t) => t.account_id === 'acc-fb'))!;
    const doLinkedin = todos.find((p) => p.targets.some((t) => t.account_id === 'acc-li'))!;
    expect(doFacebook).toMatchObject({ scheduled_for: antiga, targets: [{ status: 'published' }] });
    expect(doLinkedin).toMatchObject({ scheduled_for: quando, body: 'uma ideia', targets: [{ status: 'queued' }] });
  });

  describe('sequência de Stories', () => {
    const quadro = (n: number, extra: Record<string, unknown> = {}) =>
      criar({
        body: `quadro ${n}`,
        target_account_ids: ['acc-ig'],
        media_asset_ids: ['m-1'],
        instagram_format: 'story',
        instagram_story_sequence: 'seq-abcdef12',
        ...extra,
      });
    const datas = async (ids: string[]) => {
      const todos = await posts();
      return ids.map((id) => todos.find((p) => p.id === id)!.scheduled_for);
    };

    it('um horário vale pra todos os quadros, na ordem em que foram criados', async () => {
      const ids = [await quadro(1), await quadro(2), await quadro(3)];
      const quando = horas(5);

      // Pelo do MEIO: a hora escolhida é a do começo da sequência, seja qual for o quadro tocado.
      const res = await praFila(ids[1], quando);
      expect(await res.json()).toMatchObject({ scheduled_for: maisMinutos(quando, 1) });

      expect(await datas(ids)).toEqual([quando, maisMinutos(quando, 1), maisMinutos(quando, 2)]);
      expect((await posts()).every((p) => !p.sem_data)).toBe(true);
      // Só o tocado entra na fila; os outros continuam rascunho, agora com hora.
      expect((await post(ids[1])).targets[0].status).toBe('queued');
      expect((await post(ids[0])).targets[0].status).toBe('draft');
    });

    it('o mesmo pelo compositor, editando um quadro', async () => {
      const ids = [await quadro(1), await quadro(2)];
      const quando = horas(5);
      await api(`/api/posts/${ids[0]}`, 'PATCH', { scheduled_for: quando });
      expect(await datas(ids)).toEqual([quando, maisMinutos(quando, 1)]);
    });

    it('vencida no meio, só anda quem precisa', async () => {
      const inicio = horas(-1);
      const ids = [
        await quadro(1, { scheduled_for: inicio }),
        await quadro(2, { scheduled_for: maisMinutos(inicio, 1) }),
        await quadro(3, { scheduled_for: horas(48) }),
      ];
      await env.DB.prepare(`update post_targets set status = 'published' where scheduled_post_id = ?`).bind(ids[0]).run();

      const quando = horas(5);
      const terceiro = (await post(ids[2])).scheduled_for;
      expect((await praFila(ids[1], quando)).status).toBe(200);
      expect(await datas(ids)).toEqual([inicio, quando, terceiro]);
    });
  });
});

describe('reservaSemData', () => {
  it('fica no futuro distante, guarda a ordem de criação e continua comparável como texto', () => {
    const a = reservaSemData(Date.parse('2026-12-28T10:00:00.000Z'));
    const b = reservaSemData(Date.parse('2026-12-28T10:00:00.001Z'));
    expect(a).toBe('9026-12-28T10:00:00.000Z');
    expect(a < b).toBe(true);
  });
});
