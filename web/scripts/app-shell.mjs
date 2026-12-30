// Monta a pasta local do app de iPhone (webDir do Capacitor, ver capacitor.config.ts).
//
// O app carrega o site da rede, então quase nada mora aqui. O que mora é a página "Sem conexão",
// que o Capacitor mostra quando o site não carrega (server.errorPath). Ela é a MESMA do PWA
// (public/offline.html), copiada daqui pra não existirem duas versões do texto, com uma diferença:
// o "Tentar de novo" do site recarrega o endereço em que a pessoa estava, e no app esse endereço é
// a própria página local — recarregá-la não tentaria nada. No app ele leva ao site.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import config, { SITE } from '../capacitor.config.ts';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'app-shell');
mkdirSync(destino, { recursive: true });

const offline = readFileSync(join(raiz, 'public/offline.html'), 'utf8');
const tentarDeNovo = '<a href="">';
if (!offline.includes(tentarDeNovo)) {
  throw new Error('public/offline.html mudou: o link "Tentar de novo" não foi achado. Ajuste scripts/app-shell.mjs.');
}
writeFileSync(join(destino, 'offline.html'), offline.replace(tentarDeNovo, `<a href="${SITE}/app">`));

// O Capacitor exige no webDir o arquivo do caminho inicial, mesmo sem usá-lo: com server.url o app
// abre o site, mas antes ele confere se `webDir/<appStartPath>` existe aqui e, se não existir,
// ENCERRA o app (exit(1) em CAPBridgeViewController.loadWebView). Com appStartPath 'app', é a pasta
// app/ que precisa existir; o index.html da raiz fica pro caso de o caminho inicial sair um dia.
const redireciona = `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${SITE}/app"><title>ATENTA</title>\n`;
writeFileSync(join(destino, 'index.html'), redireciona);
const inicio = config.server?.appStartPath?.replace(/^\/+|\/+$/g, '');
if (inicio) {
  mkdirSync(join(destino, inicio), { recursive: true });
  writeFileSync(join(destino, inicio, 'index.html'), redireciona);
}
console.log('app-shell/ pronto');
