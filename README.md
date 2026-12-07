# lily.mark

Um marcador de página pra séries e filmes. Guarda o episódio e o minuto em que você parou ("T2 E5 · 32:10"), não importa onde você assiste. E se você assiste junto com alguém, mostra onde cada um parou e avisa: "Não assiste sem mim!".

Faz parte do ecossistema Lily: https://lily-ecosystem.pages.dev

## O que faz

- **Marca em 3 segundos.** Um toque em **+1 ep** (no fim da temporada ele passa pra próxima sozinho) ou o teclado do minuto: digitou `3210`, virou 32:10.
- **Capas e episódios** vêm do TMDB, com o nome do episódio e a duração. Também dá pra adicionar só com o nome.
- **Onde você assiste:** Netflix, Prime Video, HBO Max, Disney+, Globoplay, Apple TV+, Paramount+, Crunchyroll, YouTube ou **Outro**, pra quem assiste em sites ou apps não oficiais. Essa escolha fica **só no celular** e nunca vai pro servidor.
- **Assistir junto:** divida uma série com um grupo por link ou QR code, sem conta. Cada um vê onde o outro parou.
- **Terminados:** o que você acabou vai pra uma aba separada, e o app avisa quando sai episódio novo.
- **Funciona sem internet** e instala na tela inicial (PWA).
- **Quatro temas:** Cinema (claro ou escuro), Locadora (anos 90, etiqueta amarela), Bilheteria (ingresso de papel e carimbo) e Madrugada (preto total, pra marcar no escuro sem acender a tela).

## Privacidade

O que você assiste sozinho fica só no seu celular. Só vai pro servidor o que você divide com um grupo: a série e onde cada pessoa parou. O servidor guarda só o hash do token de cada pessoa. Sem conta, sem anúncio.

## Como é feito

- `public/`: o app, em HTML, CSS e JavaScript puros, sem etapa de build. Fontes Big Shoulders Display, Figtree, Bungee, Courier Prime e Outfit (OFL) e [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) vêm junto, pra funcionar offline.
- `functions/api/`: a API (Cloudflare Pages Function): grupos, sincronização e a ponte pro TMDB, que esconde a chave.
- `schema.sql`: o banco (Cloudflare D1).

Capas e episódios: [TMDB](https://www.themoviedb.org/). Este app usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.

## Rodar no PC

```sh
npx wrangler d1 execute lily-mark --local --file schema.sql
echo 'TMDB_TOKEN=<token de leitura da API do TMDB>' > .dev.vars   # opcional
npx wrangler pages dev --port 8789
```

Autor: Anarkia
