# AWS Student Community Day Rio Branco 2026

Site de divulgação do **AWS Student Community Day Rio Branco - Acre**, organizado pelo AWS Student Builder Group at Federal University of Acre (UFAC).

- **Data:** sexta-feira, 18 de dezembro de 2026, das 07:30 às 17:00 (horário do Acre)
- **Local:** Sala Manuel Alves, Centro de Convenções da Ufac, Rodovia BR-364, Km 04, Rio Branco - AC ([mapa](https://maps.app.goo.gl/73NCUNHmc8hZqmF28))
- **Inscrição (gratuita):** [Meetup](https://www.meetup.com/pt-BR/aws-sbg-at-ufac-federal-university-of-acre/events/317016378/)

Site estático: só HTML, CSS e JavaScript, sem build e sem dependências.

## Estrutura

```
.
├── index.html                  Página única do evento
├── assets/
│   ├── css/style.css           Estilos (visual inspirado no AWS Builder Center)
│   ├── js/main.js              Animações e interações
│   ├── fonts/                  IBM Plex Mono e IBM Plex Sans (licença OFL)
│   ├── files/                  Arquivo de agenda (.ics)
│   └── img/
│       ├── icons/              Favicon e ícone para celular
│       ├── partners/           Logos dos parceiros (PNG com fundo transparente)
│       ├── speakers/           Fotos dos convidados
│       └── social/             Imagem de compartilhamento (WhatsApp, redes)
```

Os arquivos-fonte de identidade visual e as artes do Instagram ficam na pasta `design/`, que não vai para o repositório (está no `.gitignore`).

## Ver no computador

Abra o `index.html` no navegador. Para testar como no servidor:

```bash
python -m http.server 8000
# acesse http://localhost:8000
```

## Publicar no GitHub Pages

Repositório: <https://github.com/AWSSBGUFAC/AWSSCD>

1. No repositório, vá em **Settings → Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
2. Em alguns minutos o site fica em <https://awssbgufac.github.io/AWSSCD/>.
3. A imagem de prévia (WhatsApp e redes) já aponta para esse endereço no `index.html` (`og:image`). Se o site mudar de endereço, atualize ali.

## Como editar

| O quê | Onde |
| --- | --- |
| Programação | `index.html`, seção `02 PROGRAMAÇÃO`. `data-start` e `data-end` (HH:MM) controlam o destaque "agora" no dia. |
| Convidados | `index.html`, seção `03 CONVIDADOS`. Há um modelo comentado. Fotos quadradas em `assets/img/speakers/`. |
| Parceiros | `index.html`, seção `06 PARCEIROS`. Há um modelo comentado. Logos em `assets/img/partners/`. |
| Cotas | Diamante, Platinum, Esmeralda, Ouro, Prata e Bronze. As cores ficam em `assets/css/style.css` (`--t-diamante` etc.). |
| Data da contagem regressiva | `index.html`, atributos `data-start` e `data-end` do bloco `data-countdown`. |
| Link de convite do AWS Builder Center | `index.html`, busque por `inviteId`. |

## Créditos

- Fontes IBM Plex: © IBM Corp., [SIL Open Font License 1.1](assets/fonts/OFL.txt).
- Amazon Web Services, AWS e o logotipo da AWS são marcas da Amazon.com, Inc. ou de suas afiliadas. Os logos dos parceiros pertencem aos respectivos donos.
