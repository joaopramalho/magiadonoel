import {seller, policies} from './legal.ts'
export const checkoutOpen = false // Live checkout has not been implemented; do not disguise sandbox charges.
export const theme={name:'Magia do Noel',poster:'/miguel-poster.webp',sample:'/exemplo-miguel.mp4',audio:'',support:'',family:'/familia.webp',price:24.90,product:'Mensagem Especial do Papai Noel',title:'O Papai Noel chama seu filho ou neto',accent:'pelo nome.',description:'Surpreenda a criança com uma mensagem de Natal feita para ela, com sua idade, uma conquista e seu sonho de Natal.',cta:'Criar meu vídeo'}
export const price=theme.price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
export const steps=['Para quem é essa surpresa?','Como o Papai Noel deve chamar a criança?','Quantos anos a criança tem?','Qual conquista encheu você de orgulho este ano?','Qual é o sonho de Natal da criança?','Uma carta do Papai Noel','Quem vai receber o vídeo?']
export const recipients=['Meu filho','Minha filha','Meu neto','Minha neta','Meu afilhado ou afilhada','Outra pessoa']
export const achievements=['Aprendeu a andar de bicicleta','Foi muito bem na escola','Aprendeu a ler','Ajudou a família','Fez novos amigos','Demonstrou carinho','Quero escrever algo especial','Prefiro pular esta etapa']
export const wishes=['Uma bicicleta','Um telescópio','Uma boneca','Uma bola','Um passeio em família']
export const how=['Conte sobre a criança','O Papai Noel prepara a mensagem','Receba o vídeo para guardar e compartilhar']
export const faq=[
['Como vou receber o vídeo?','Assim que estiver pronto, você poderá assistir nesta página e receberá um link no seu e-mail. Não precisa ficar com o site aberto. Baixe o arquivo para guardar e enviar pelo WhatsApp.'],
['O Papai Noel fala o nome da criança mesmo?','Sim. Veja o vídeo do Miguel na página inicial. Ao criar o seu, informe o nome e a idade. Você também pode incluir uma conquista e um sonho de Natal.'],
['Qual é o valor? Preciso pagar todo mês?','Não. O valor de '+price+' é um pagamento único por vídeo personalizado, sem assinatura. '+(checkoutOpen?'Confira as formas de pagamento ao finalizar o pedido.':'As compras ainda não estão abertas.')],
['Preciso enviar uma foto da criança?','Não. Também não pedimos voz, endereço, escola ou data de nascimento.'],
['Posso fazer para meu neto ou neta?','Claro! Você pode fazer para seu filho, neto, afilhado ou outra criança querida. Cada vídeo é feito para uma criança.'],
['Posso assistir e enviar pelo WhatsApp?','Sim! Você pode assistir no celular, baixar o vídeo e enviar o arquivo pelo WhatsApp para a família. Também é possível compartilhar o link enquanto ele estiver válido.'],
['E se eu escrever o nome errado?','Antes de pagar, confira a carta e os dados. Toque em “Editar” para corrigir o nome ou outro detalhe.'],
['Como o vídeo é feito?','As imagens e a narração são produzidas com inteligência artificial e combinadas com cenas pré-produzidas. O vídeo do Miguel mostra o formato da mensagem final.'],
['Como meus dados são utilizados?','Usamos somente os dados necessários para personalizar a mensagem e entregar o pedido. A conquista e o desejo são opcionais. Consulte a Política de Privacidade.'],
['E se houver algum problema com meu vídeo?','Fale conosco pelo e-mail '+seller.email+'. Consulte também a Política de Reembolso.']]
export const info:Record<string,string>={'Atendimento':'Precisa de ajuda com sua mensagem, entrega, privacidade ou reembolso? Escreva para '+seller.email+'. Tenha em mãos o e-mail utilizado na compra e o número do pedido, se disponível.'}
export const legalLinks=Object.entries(policies).map(([title,p])=>({title,path:p.path}))

export const phases=['','Para quem','Nome','Idade','Conquista','Desejo','Revisão','Entrega']
export const nextLabels=['','Continuar','Escolher idade','Continuar','Continuar','Ver minha carta','Informar dados de entrega','Revisar pedido']


