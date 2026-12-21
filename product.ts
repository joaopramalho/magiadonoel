import {seller, policies} from './legal.ts'
export const checkoutOpen = false // Live checkout has not been implemented; do not disguise sandbox charges.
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
['Como vou receber meu vídeo?','O vídeo aparece nesta página. O link de acesso por e-mail vale até o vencimento do pedido. Você também poderá baixar o arquivo para guardar.'],
['Posso assistir pelo celular?','Sim. Toque em “Assistir exemplo” ou baixe o arquivo MP4 na tela de entrega.'],
['Posso compartilhar pelo WhatsApp?','Sim. Você pode enviar o arquivo baixado ou compartilhar o link temporário. O link respeita as permissões de acesso do site.'],
['Posso fazer um vídeo para meus netos?','Sim! Escolha “Meu neto” ou “Minha neta” ao começar.'],
['Posso incluir mais de uma criança?','Esta mensagem é para uma criança. Para outra, crie um novo vídeo.'],
['Como funciona o pagamento?','O valor é um pagamento único de '+price+', sem assinatura. As formas de pagamento serão exibidas no checkout quando as compras estiverem disponíveis.'],
['E se eu escrever o nome errado?','Na revisão da carta, toque em “Editar” ao lado do nome. Você também pode voltar pelo resumo do pedido antes de confirmar.'],
['O vídeo é produzido com inteligência artificial?','Sim. As imagens são criadas com inteligência artificial. A narração é gerada por inteligência artificial e combinada com cenas pré-produzidas. A leitura da prévia da carta usa uma voz do dispositivo, quando disponível.'],
['Como os dados são utilizados?','Usamos somente os dados necessários para personalizar a mensagem e entregar o pedido. A conquista e o desejo são opcionais. Consulte a Política de Privacidade.'],
['E se houver algum problema com meu vídeo?','Fale conosco pelo e-mail '+seller.email+'. Consulte também a Política de Reembolso.']]
export const info:Record<string,string>={'Atendimento':'Precisa de ajuda com sua mensagem, entrega, privacidade ou reembolso? Escreva para '+seller.email+'. Tenha em mãos o e-mail utilizado na compra e o número do pedido, se disponível.'}
export const legalLinks=Object.entries(policies).map(([title,p])=>({title,path:p.path}))

export const phases=['','Para quem','Nome','Idade','Conquista','Desejo','Revisão','Entrega']
export const nextLabels=['','Continuar','Escolher idade','Continuar','Continuar','Ver minha carta','Informar dados de entrega','Revisar pedido']

