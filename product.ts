export const theme={name:'Magia do Noel',poster:'/noel.webp',sample:'/exemplo.mp4',audio:'',support:'',family:'/familia.webp',price:24.90,product:'Mensagem Especial do Papai Noel',title:'Imagine a surpresa quando o Papai Noel chamar seu pequeno',accent:'pelo nome.',description:'O Papai Noel fala o nome da criança, celebra uma conquista e conta que soube do seu sonho de Natal.',cta:'Criar meu vídeo personalizado'}
export const price=theme.price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
export const steps=['Para quem é essa surpresa?','Como o Papai Noel deve chamar a criança?','Quantos anos a criança tem?','Qual conquista encheu você de orgulho este ano?','Qual é o sonho de Natal da criança?','Uma carta do Papai Noel','Quem vai receber o vídeo?']
export const recipients=['Meu filho','Minha filha','Meu neto','Minha neta','Meu afilhado ou afilhada','Outra pessoa']
export const achievements=['Aprendeu a andar de bicicleta','Foi muito bem na escola','Aprendeu a ler','Ajudou a família','Fez novos amigos','Demonstrou carinho','Quero escrever algo especial','Prefiro pular esta etapa']
export const wishes=['Uma bicicleta','Um telescópio','Uma boneca','Uma bola','Um passeio em família']
export const how=['Conte sobre a criança','O Papai Noel prepara a mensagem','Receba o vídeo para guardar e compartilhar']
export const faq=[
['Como o vídeo é personalizado?','Você escolhe como chamar a criança e informa a idade. Pode incluir uma conquista e um sonho. A carta muda com as respostas. A página inicial mostra o exemplo do Miguel. O gerador monta o vídeo do pedido com os dados escolhidos.'],
['Preciso enviar uma foto da criança?','Não. Também não pedimos voz, endereço, escola ou data de nascimento.'],
['Como vou receber meu vídeo?','O vídeo aparece nesta página. O link de acesso por e-mail vale até o vencimento do pedido. Nesta simulação, o envio é limitado ao endereço autorizado para testes.'],
['Posso assistir pelo celular?','Sim. Toque em “Assistir exemplo” ou baixe o arquivo MP4 na tela de entrega.'],
['Posso compartilhar pelo WhatsApp?','Sim. Você pode enviar o arquivo baixado ou compartilhar o link temporário. O link respeita as permissões de acesso do site.'],
['Posso fazer um vídeo para meus netos?','Sim! Escolha “Meu neto” ou “Minha neta” ao começar.'],
['Posso incluir mais de uma criança?','Esta mensagem é para uma criança. Para outra, crie um novo vídeo.'],
['Como funciona o pagamento?','A proposta é um pagamento único de '+price+'. O Pix usa a AbacatePay em ambiente de teste. Para cartão, use apenas dados fictícios no Stripe Checkout em modo de teste. Você não será cobrado.'],
['E se eu escrever o nome errado?','Na revisão da carta, toque em “Editar” ao lado do nome. Você também pode voltar pelo resumo do pedido antes de confirmar.'],
['O vídeo é produzido com inteligência artificial?','Sim. As imagens são criadas com inteligência artificial. A amostra tem música e legendas. A leitura da carta usa uma voz do dispositivo, quando disponível.'],
['Como os dados são utilizados?','As respostas personalizam a carta nesta aba. Ao iniciar o pagamento, o servidor guarda suas respostas e contato por até sete dias. A ElevenLabs processa a narração. O gerador pode reutilizar falas e vídeos idênticos durante esse prazo. O Resend processa o e-mail do adulto e o link privado quando o envio está ativo. Use apenas dados fictícios. Guardamos a etapa e a forma de pagamento no navegador e os identificadores do checkout nesta aba. Use dados fictícios para testar.']]
export const info:Record<string,string>={'Atendimento':'Consulte as dúvidas frequentes na página inicial ou retome a simulação em Meu pedido. O atendimento por WhatsApp ainda não está disponível.','Política de Privacidade':faq[10][1]+' Com seu consentimento, a Meta recebe eventos de navegação e compras de teste. Não incluímos suas respostas nesses eventos. Você pode mudar as preferências no rodapé. Você pode apagar o progresso em Meu pedido.','Termos de Uso':'Esta demonstração é para adultos autorizados. Use informações fictícias. Não há cobrança. Somente o endereço de teste autorizado pode receber e-mails. O vídeo é para uso pessoal.','Política de Reembolso':'Nenhum valor é cobrado nesta demonstração. Não existe transação financeira para reembolsar.'}

export const phases=['','Para quem','Nome','Idade','Conquista','Desejo','Revisão','Entrega']
export const nextLabels=['','Continuar','Escolher idade','Continuar','Continuar','Ver minha carta','Informar dados de entrega','Revisar pedido']
