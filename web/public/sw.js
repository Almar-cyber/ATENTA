// Service worker do ATENTA — o que faz dele um app instalável (PWA).
//
// Faz UMA coisa: quando uma navegação falha por falta de rede, mostra a página "Sem conexão"
// (offline.html) em vez do erro do navegador. Ele NÃO guarda o site em cache, de propósito. Um
// service worker que guarda o index.html e o bundle continua entregando a versão velha depois de
// uma publicação, e a pessoa fica presa nela sem saber; aqui cada navegação vai à rede, como sem
// service worker nenhum, e a única coisa guardada é a página offline.
//
// Mudou a página offline? Troque VERSAO: é o que faz o navegador instalar o worker novo e apagar o
// cache antigo.
const VERSAO = 'atenta-offline-v2';
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // cache: 'reload' pula o cache HTTP: a cópia guardada é a do servidor, não uma velha do disco.
      const res = await fetch(OFFLINE, { cache: 'reload' });
      if (!res.ok) throw new Error(`offline.html respondeu ${res.status}`);
      // Guarda uma resposta NOVA, e não a que veio do fetch. Na Cloudflare, /offline.html responde
      // 307 pra /offline, e a resposta que segue esse redirecionamento sai marcada como
      // "redirecionada" — e o navegador se recusa a usar resposta assim no lugar de uma navegação:
      // a página "Sem conexão" virava o erro do navegador de novo. Copiar corpo e cabeçalhos tira a
      // marca, com ou sem redirecionamento no meio.
      const limpa = new Response(await res.blob(), { status: 200, headers: res.headers });
      const cache = await caches.open(VERSAO);
      await cache.put(OFFLINE, limpa);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const nome of await caches.keys()) {
        if (nome !== VERSAO) await caches.delete(nome);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Só navegação GET. Requisição de API, imagem, upload e vídeo seguem direto pra rede, sem passar
  // por aqui.
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  // /api e /oauth ficam de fora mesmo sendo navegação: é por eles que passa o vai-e-volta de
  // conectar uma rede (/api/connect → plataforma → /oauth/callback). Ali o código de autorização
  // vale uma vez só, e nada aqui deve encostar nele.
  //
  // E por isso não ligamos o navigationPreload: com ele, uma navegação que este worker deixa
  // passar sem responder vai à rede DUAS vezes (a pré-carga e a do navegador) — e o callback
  // trocaria o mesmo código duas vezes.
  const { pathname } = new URL(req.url);
  if (pathname.startsWith('/api/') || pathname.startsWith('/oauth/')) return;

  event.respondWith(
    (async () => {
      try {
        return await fetch(req);
      } catch {
        const cache = await caches.open(VERSAO);
        return (await cache.match(OFFLINE)) ?? Response.error();
      }
    })()
  );
});
