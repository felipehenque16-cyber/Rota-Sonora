# Trilhê — sua trilha de viagem

O Trilhê cria uma trilha sonora para acompanhar o tempo de uma viagem. A primeira versão será integrada exclusivamente ao **YouTube Music**, usando a conta Google autorizada pelo próprio usuário.

## O que já funciona
1. Abra a página inicial e selecione **Calcular meu trajeto**.
2. Digite cidades com estado ou pontos de referência públicos e selecione **Buscar locais**.
3. Confirme os pontos encontrados e selecione **Calcular tempo de carro**.
4. Veja a distância por estrada e a duração estimada. A estimativa não inclui trânsito em tempo real nem paradas.

Este fluxo não exige login ou chaves. Usa a API pública do [Photon](https://github.com/komoot/photon) para buscar os locais e o [servidor OSRM da FOSSGIS](https://routing.openstreetmap.de/about.html) para calcular a rota, sobre dados do [OpenStreetMap](https://www.openstreetmap.org/copyright). Na versão hospedada no Vercel, a função sem chave `/api/mapa` encaminha o texto ao Photon e as coordenadas à FOSSGIS. Fora do Vercel, o navegador consulta diretamente os provedores. Não envie endereços particulares. A busca é enviada apenas ao confirmar, sem sugestões enquanto se digita. Os serviços públicos são adequados para testes e baixo volume, sem garantia de disponibilidade; não use esses endpoints como dependência de alto tráfego.

Para testar localmente com internet: `python3 -m http.server 8000`, e abra `http://localhost:8000`. O cálculo é compatível com hospedagem estática por caminhos relativos.

## Estrutura atual
- `index.html`: página inicial.
- `travel.html`: formulário de origem e destino.
- `css/style.css`: estilos responsivos.
- `js/`: interações do navegador.

## Integração com YouTube Music

Não existe uma API pública independente do YouTube Music para todas as funções de biblioteca. A integração será feita pela **YouTube Data API v3**, com OAuth 2.0 do Google. A API oficial permite criar playlists no canal autenticado e adicionar vídeos a elas. A disponibilidade de uma faixa dentro da experiência do YouTube Music depende do catálogo e das regras do próprio serviço.

Documentação:
- [YouTube Data API — criar playlists](https://developers.google.com/youtube/data/guides/implementation/playlists)
- [YouTube Data API — criar uma playlist](https://developers.google.com/youtube/data/reference/rest/v3/playlists/insert)
- [YouTube Data API — adicionar vídeos à playlist](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/insert)

## Backend necessário

O repositório ainda precisa do backend para concluir a autenticação e a criação real das playlists. O cálculo usa uma função leve de mapas no Vercel; ela não implementa login nem acesso ao YouTube. As próximas rotas serão:
- `GET /api/auth`: inicia o OAuth do Google.
- `GET /api/auth/callback`: recebe o retorno da autorização.
- `POST /api/travel`: calcula a rota e sua duração.
- `POST /api/create-playlist`: cria a playlist e adiciona os vídeos selecionados.

As credenciais OAuth, chaves e tokens devem ficar exclusivamente no servidor, em variáveis de ambiente. Nunca coloque segredos no HTML ou JavaScript do navegador.

## Configuração e publicação

A integração exige um projeto no [Google Cloud Console](https://console.cloud.google.com/), a YouTube Data API v3 ativada e credenciais OAuth configuradas. O domínio publicado também precisará ser cadastrado nas origens e URLs de redirecionamento autorizadas do OAuth.

## Ativar o YouTube Music no Vercel

1. Em um projeto no Google Cloud, ative **YouTube Data API v3** e configure a tela de consentimento. Para o primeiro teste de um app externo, adicione a conta que vai testar em **Público → Usuários de teste**.
2. Crie um cliente OAuth do tipo **Aplicativo da Web**. Em **URIs de redirecionamento autorizados**, cadastre exatamente `https://rota-sonora1.vercel.app/api/youtube`.
3. Nas variáveis de ambiente de **Production** do Vercel, salve `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `TRILHE_SESSION_SECRET`. Para a última, gere 32 bytes aleatórios (por exemplo, `openssl rand -hex 32`). Não envie o segredo em chat nem adicione ao Git. Faça um novo deploy para aplicar as variáveis.
4. Calcule uma rota, conecte uma conta autorizada, escolha um estilo, revise as faixas e confirme **Criar playlist privada**. O app usa a API oficial do YouTube, não uma API independente do YouTube Music. Algumas músicas podem não aparecer no Music; o app também oferece o link do YouTube.

A versão inicial solicita o escopo `youtube.force-ssl` exigido pelas operações de playlist. O app usa a autorização para buscar vídeos públicos e criar a playlist que a pessoa confirmar. Não lê histórico nem favoritos. Guarda o token de sessão em cookie criptografado, seguro e inacessível ao JavaScript, sem token de atualização e sem banco de dados. A desconexão encerra a sessão local; a revogação da autorização pode ser feita na conta do Google. A criação é limitada a 32 faixas por vez e usa a cota da API; a interface informa quando há cobertura menor ou criação parcial. A conexão real só pode ser testada depois da configuração acima.
