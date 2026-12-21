# Gerador Magia do Noel

## Instalação no Mac Apple Silicon

Na pasta generator, com Homebrew e ferramentas de linha de comando da Apple instaladas, rode os comandos abaixo. Use um diretório privado local fora do iCloud. O FFmpeg precisa dos filtros ass e sidechaincompress e de libx264 e AAC.

```sh
brew install python@3.12 ffmpeg-full
export PATH="$(brew --prefix ffmpeg-full)/bin:$PATH"
make setup PYTHON="$(brew --prefix python@3.12)/bin/python3.12"
umask 077
test -e .env || cp .env.example .env
make doctor
make test
make demo
make generate INPUT=fixtures/miguel.json
```

Se já tiver um FFmpeg compatível, mantenha a instalação existente. O doctor verifica binários, encoders, assets, fontes, espaço e escrita. Em modo worker testa a autenticação com o backend. Com provedores habilitados testa conectividade por HEAD, sem gerar fala nem validar saldo. O projeto usa Python 3.11 ou posterior. Os testes bloqueiam HTTP externo do gerador e incluem uma renderização real.

A saída padrão é `output/test_001.mp4`. São 960 quadros, 1080 × 1920, 24 fps, H.264 yuv420p, AAC 48 kHz e faststart. O gerador valida os streams, duração, tamanho e decodificação completa antes de substituir a saída. Para testar aceleração, configure `VIDEO_ENCODER=h264_videotoolbox`. Se a codificação ou validação falhar, tentará libx264. O limite padrão é 90 MB.

### Entrada e modos

Use `fixtures/miguel.json` como modelo. O identificador deve ter 1 a 80 letras ASCII, dígitos, traços ou sublinhados, sem dados pessoais. Use um identificador único por pedido. Informe nome, idade inteira de 0 a 17, e opcionalmente conquista, desejo, pronúncia em `pronunciation` e locale pt-BR. O nome do arquivo final corresponde ao identificador. Não guarde pedidos particulares no repositório.

- **Mock** é o padrão. `make demo` sempre força esse modo. Miguel usa a abertura sincronizada e as falas de exemplo fornecidas. Para outros textos, o eSpeak NG produz fala de teste offline. O começo usa a cena original sem sincronização personalizada quando o nome ou pronúncia muda. A despedida já tem áudio fixo.
- **Local** usa `GENERATION_MODE=local` e `make generate INPUT=/caminho/privado/pedido.json`. Exige habilitar IA e orçamento. Não precisa da Cloudflare.
- **Worker** usa `make worker` ou `.venv/bin/python -m src.cli worker --once`. Configure `GENERATION_MODE=worker`, `CLOUDFLARE_API_URL` e o mesmo `GENERATOR_TOKEN` privado de 32 caracteres ou mais do Worker. Veja o [guia da raiz](../README.md) para configurar a fila. Se já criou .env aqui, copie apenas a linha GENERATOR_TOKEN de .dev.vars para o lugar da linha vazia. Com ALLOW_PAID_API_CALLS=false, o processamento continua simulado, com tráfego somente para o backend. O intervalo de consulta cresce de 5 até 45 s quando ocioso. Use um único Mac com armazenamento persistente.

### Composição

| Intervalo | Conteúdo | Trabalho personalizado |
| --- | --- | --- |
| 0–8 s | intro.mp4 | Abertura original com voz personalizada |
| 8–16 s | letter.mp4 | Cartinha e áudio fixos |
| 16–24 s | book.mp4 | Voz, nome, idade e conquista ou mensagem alternativa |
| 24–32 s | elves.mp4 | Narração com ou sem desejo |
| 32–40 s | outro_synced.mp4 | Aceno com áudio fixo e saudação dourada |

Edite `assets/templates/layout.json`. Cada caixa usa centro x e y, largura e altura em pixels, nome do arquivo de fonte sem extensão, tamanho máximo, cor hexadecimal, início e duração da revelação em segundos relativos à cena. Rotação e perspectiva são em graus. Para movimentos use keyframes crescentes no formato [segundo, deltaX, deltaY] entre 0 e 8. A composição usa Pillow para medir e libass para desenhar. Verifique os frames ao trocar fontes ou câmeras. Pode-se incluir um vídeo transparente de até 8 s em assets/overlays e informar seu nome em overlay. Não há overlay externo obrigatório. Ajuste music_gain e effects no mesmo JSON. Use apenas arquivos locais confiáveis.

As falas são encurtadas antes da síntese quando possível. O áudio pode ser acelerado até 15%. Acima do limite, o gerador sinaliza too_long para revisão. Não corta a voz do pedido. As legendas fixas estão em captions.ass. Os demais trechos usam alinhamento do ElevenLabs ou distribuição proporcional quando faltam tempos ou há substituição de pronúncia. A música abaixa com a voz e a mixagem final usa loudnorm. Há um único encode de vídeo no caminho normal.

## Abertura sem sincronização labial

Por padrão, ENABLE_LIPSYNC=false usa intro.mp4 com a voz personalizada. Os movimentos da boca permanecem os do vídeo original. A despedida continua pré-gravada. A configuração anterior LIPSYNC_PROVIDER=varg sozinha não ativa a sincronização. O gerador ignora aberturas sincronizadas em cache e preserva o cache das vozes. Reinicie o processo do Mac depois de atualizar o código.

## APIs e orçamento

Chamadas pagas exigem **ALLOW_PAID_API_CALLS=true** e modo local ou worker explícito. Não habilite isso em uma fila pública de demonstração. Inclusive testes administrativos e pagamentos confirmados em sandbox podem acionar geração paga quando habilitada.

1. Configure ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID e o modelo da voz aprovada. Confira STABILITY, SIMILARITY, STYLE, SPEED, LANGUAGE=pt e OUTPUT_FORMAT. O modelo padrão é uma configuração inicial, não há confirmação de que foi o modelo da voz fornecida.
2. Somente para reativar Sync direto, configure ENABLE_LIPSYNC=true, SYNC_API_KEY, LIPSYNC_PROVIDER=sync, SYNC_MODEL=lipsync-2 e SYNC_DOWNLOAD_HOSTS com hosts HTTPS exatos autorizados pelo fornecedor separados por vírgula, sem esquema, espaços, curingas ou caminhos. A chave da API não acompanha o download. Redirecionamentos são recusados. O limite de polling padrão é 600 s.
3. Preencha USD_PER_1000_CHARS, USD_PER_SYNC_SECOND (somente Sync direto ativado) e BRL_PER_USD conforme seu plano e câmbio. Configure MAX_COST_PER_ORDER_USD e MAX_DAILY_COST_USD positivos. Zero bloqueia o uso pago. O cálculo é caracteres × preço por mil ÷ 1000 + segundos × preço por segundo, multiplicado pelo câmbio para BRL. A estimativa exclui infraestrutura, gateway, impostos, arredondamentos e mensalidades.
4. Antes de usar dados reais, homologue uma amostra fictícia autorizada e confira os valores no painel dos fornecedores. As integrações foram conferidas com a documentação dos SDKs oficiais elevenlabs 2.85.0 e syncsdk 0.5.0 e respostas simuladas. Consulte [ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps) e [Sync](https://docs.sync.so/) para o contrato do seu plano.

### Varg com Sync v2

Para usar [sync_v2](https://varg.ai/models/sync_v2) na abertura de oito segundos, edite o arquivo local generator/.env. Mantenha a chave fora do Git e da Cloudflare.

```dotenv
GENERATION_MODE=mock
ALLOW_PAID_API_CALLS=false
ENABLE_LIPSYNC=true
LIPSYNC_PROVIDER=varg
VARG_API_KEY=
VARG_DOWNLOAD_HOSTS=s3.varg.ai
VARG_MAX_CREDITS=50
```

Preencha VARG_API_KEY e execute `make varg-quote`. Esse comando consulta o saldo, envia a abertura e o áudio de exemplo do Miguel à Varg e pede uma estimativa sem iniciar geração. Se o formato da estimativa ou o domínio de mídia forem desconhecidos, confira o contrato da API antes de prosseguir. Autorize apenas hosts exatos de confiança.

Para uma geração paga, configure a voz ElevenLabs, USD_PER_1000_CHARS, BRL_PER_USD e limites positivos por pedido e por dia. O gerador reserva o teto de créditos dividido por 100 em dólares por abertura sem cache. Essa reserva é conservadora. O preço final deve ser conferido no painel da Varg. A voz pode ser cobrada antes da consulta de preço da abertura. O gerador bloqueia a submissão do vídeo se faltar saldo ou se a cotação exceder o teto.

Com os valores revisados, rode uma vez `GENERATION_MODE=local ALLOW_PAID_API_CALLS=true make generate INPUT=fixtures/miguel.json`. Confira o vídeo e o custo antes de ativar a fila. A integração foi testada com respostas simuladas.

### Cache, tentativas e recuperação

O cache diferencia mock e APIs. SHA-256 cobre texto normalizado, pronúncia, opções de voz, versões e, na abertura, vídeo e voz ajustada. As vozes são pacotes JSON com áudio em base64, checksum e alinhamento. O cache de introduções é MP4. O bloqueio de arquivo serializa execuções no mesmo STATE. No worker, os dois caches também ficam no R2 privado. Os vídeos completos usam uma chave distinta por pedido e concessão. Incremente VERSION ou SCRIPT em src/pipeline.py quando trocar materiais ou regras de roteiro.

O SQLite em cache/usage.db reserva custo antes de cada POST e soma uma janela móvel de 24 h. Mantenha esse arquivo e o mesmo STATE após reinícios. As estimativas incluem reservas incertas, mesmo que uma chamada possa ter sido rejeitada. As chamadas contabilizam POSTs reservados e consultas de sincronização na execução atual. MAX_PAID_RETRIES=0 impede repetir um POST já registrado para a mesma chave do pedido. Consultas de um ID Sync conhecido podem ser retomadas sem outro POST. Em falha de rede, restaure a conexão e acompanhe a fila. Uma concessão expirada pode ser retomada. Em uncertain sem ID, confira a transação nos fornecedores antes de qualquer nova autorização. O botão de reprocessamento não libera essa reserva. Não apague o banco para tentar novamente. O controle de gastos é local e depende da persistência do disco.

O estado fica em cache, temp e output, relativos a generator, ou no caminho absoluto privado de STATE. Há limpeza a cada geração e a cada hora no processo contínuo. RETENTION_DAYS vale de 1 a 90. Com o Mac desligado a limpeza aguarda a próxima execução. Não sincronize esses diretórios para serviços públicos. Os prazos de exclusão dos provedores devem ser configurados separadamente.

## Operação contínua

Após validar make worker em primeiro plano e encerrá-lo, use o LaunchAgent opcional na sessão do usuário. Ele roda após login, reinicia em caso de saída e herda o PATH da instalação. Não precisa de sudo. Evite parar ou reiniciar durante uma chamada paga. O caffeinate impede o repouso ocioso apenas durante o trabalho. Mantenha o Mac ligado e a tampa aberta.

```sh
scripts/noel.sh install
scripts/noel.sh status
scripts/noel.sh logs
scripts/noel.sh stop
scripts/noel.sh start
scripts/noel.sh restart
scripts/noel.sh uninstall
```

O arquivo do serviço fica em ~/Library/LaunchAgents/br.magiadonoel.generator.plist e o log em ~/Library/Logs/br.magiadonoel.generator.log. Se mudar a pasta ou PATH, desinstale e reinstale. Não publique logs.

## Docker para Linux

```sh
docker build -t noel-generator .
docker run --rm --network none noel-generator doctor
docker run --rm --network none -v noel-state:/data noel-generator demo
docker run --rm --env-file .env -v noel-state:/data noel-generator worker
```

Use BuildKit. Em redes com CA própria, o build aceita o segredo opcional `--secret id=pip_ca,src=/caminho/ca-bundle.pem`. O modo worker no contêiner requer URL alcançável a partir dele. Para um Wrangler no host em Docker Desktop, use um endereço HTTPS de homologação autorizado ou execute o worker nativo. Não exponha portas do Mac para o gerador.

## Pendências para venda

Os arquivos sincronizados do exemplo e da despedida exibem a marca Sync. Obtenha os originais licenciados e confirme também os direitos dos demais vídeos, vozes, trilha e efeitos. O vídeo intro_mock.mp4 só é usado no mock de Miguel com sincronização ativada. Faltam as credenciais, valores, domínio de download e parâmetros exatos da voz de produção. Valide o lançamento automático, VideoToolbox e reprodução em iPhone e Android reais. O desenvolvimento e os testes locais foram feitos em Linux.

### Reutilização por cena e por filme

As falas da abertura, livro e elfos são independentes e ficam no Mac e no R2 privado. O nome falado normaliza caixa alta e baixa, espaços e Unicode. Acentos, pronúncia, voz, modelo e o conteúdo de cada fala diferenciam as entradas. A grafia do pedido continua na tela. A carta e a despedida usam os arquivos fixos.

O cache local em cache/films guarda até dez MP4 com a mesma retenção do gerador. A chave inclui a personalização completa sem o número do pedido, as trilhas, as legendas, os materiais e o renderizador. A integridade é verificada antes do uso. Cada pedido recebe sua própria cópia e autorização de acesso. O campo film_hit indica se o gerador evitou a renderização. Os contadores hits e misses continuam medindo as partes.
