export const stages: Record<string, [number, string]> = {
  queued: [5, 'Na fila de produção'],
  processing: [10, 'Conferindo o pedido'],
  generating_voice: [25, 'Preparando a narração'],
  generating_lipsync: [45, 'Sincronizando a fala'],
  rendering: [70, 'Montando as cinco cenas'],
  uploading: [90, 'Salvando o vídeo privado'],
  ready: [100, 'Disponível'],
  failed: [0, 'Falha no processamento'],
  manual_review: [0, 'Aguardando revisão'],
}
export const reasons: Record<string, string> = {
  budget: 'Limite de gasto ou preço não configurado',
  uncertain: 'Cobrança incerta. Confira o provedor antes de repetir.',
  network: 'Falha de conexão ou de envio',
  lease_expired: 'O gerador perdeu a conexão',
  too_long: 'A narração ultrapassou o tempo disponível',
  invalid: 'Confira os dados do pedido',
  media: 'Erro no processamento de mídia',
  retry_limit: 'Limite de tentativas pagas',
  sync_failed: 'A sincronização falhou',
  voice_failed: 'Falha na geração da voz',
  download_host: 'Verifique os domínios de download autorizados',
}
