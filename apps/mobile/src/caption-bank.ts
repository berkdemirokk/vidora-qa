/**
 * The offline caption bank: per product category and language one ready text
 * (3 hooks, 2 bodies, 4 hashtag words). Every language mirrors the English one
 * slot for slot ({name} where English has it). Not checked by native speakers.
 */
import { type CategoryId } from "./product-catalog";

export type CaptionLang = "tr" | "en" | "de" | "es" | "fr" | "it" | "pt-BR";
export const CAPTION_LANGS: readonly CaptionLang[] = ["tr", "en", "de", "es", "fr", "it", "pt-BR"];
/** Instagram's caption limit. */
export const MAX_CAPTION_CHARS = 2200;

export type Bank = { hooks: string[]; bodies: string[]; tags: string[] };
export const BANK: Record<CategoryId, Record<CaptionLang, Bank>> = {
  cosmetics: {
    tr: {
      hooks: ["Cildin bunu çok sevecek.", "Bakım rutinine yeni favori.", "{name} ile kendine iyi bak."],
      bodies: [
        "{name} bakımını keyfe çeviriyor. Her gün kullanmak için tam kıvamında.",
        "Sade, temiz ve kullanımı kolay: {name}. Rutinine hemen eklenir.",
      ],
      tags: ["güzellik", "cilt bakımı", "kozmetik", "bakım rutini"],
    },
    en: {
      hooks: ["Your skin will love this.", "A new favourite for your routine.", "Treat yourself with {name}."],
      bodies: [
        "{name} turns care into a treat. Just right for every day.",
        "Simple, clean and easy to use: {name}. It fits your routine at once.",
      ],
      tags: ["beauty", "skincare", "selfcare", "beautyroutine"],
    },
    de: {
      hooks: ["Deine Haut wird es lieben.", "Neuer Liebling für deine Routine.", "Gönn dir was Gutes mit {name}."],
      bodies: ["{name} macht Pflege zum Genuss. Genau richtig für jeden Tag.", "Schlicht, klar und einfach anzuwenden: {name}. Passt sofort in deine Routine."],
      tags: ["schönheit", "hautpflege", "selfcare", "beautyroutine"],
    },
    es: {
      hooks: ["A tu piel le va a encantar.", "Un nuevo favorito para tu rutina.", "Date un capricho con {name}."],
      bodies: ["{name} convierte el cuidado en un placer. Justo lo que necesitas cada día.", "Simple, limpio y fácil de usar: {name}. Entra en tu rutina desde el primer día."],
      tags: ["belleza", "cuidadodelapiel", "autocuidado", "rutinadebelleza"],
    },
    fr: {
      hooks: ["Ta peau va adorer.", "Un nouveau favori pour ta routine.", "Fais-toi plaisir avec {name}."],
      bodies: ["{name} transforme le soin en plaisir. Idéal pour tous les jours.", "Simple, net et facile à utiliser : {name}. Il entre tout de suite dans ta routine."],
      tags: ["beauté", "soinsdelapeau", "selfcare", "routinebeauté"],
    },
    it: {
      hooks: ["La tua pelle ti ringrazierà.", "Un nuovo preferito per la tua routine.", "Coccolati con {name}."],
      bodies: ["{name} trasforma la cura in un piacere. Perfetto per ogni giorno.", "Semplice, pulito e facile da usare: {name}. Entra subito nella tua routine."],
      tags: ["bellezza", "curadellapelle", "selfcare", "beautyroutine"],
    },
    "pt-BR": {
      hooks: ["Sua pele vai adorar.", "Um novo favorito para a sua rotina.", "Se cuide com {name}."],
      bodies: ["{name} transforma o cuidado em um prazer. Na medida certa para o dia a dia.", "Simples, limpo e fácil de usar: {name}. Entra na sua rotina na hora."],
      tags: ["beleza", "skincare", "autocuidado", "rotinadebeleza"],
    },
  },
  jewellery: {
    tr: {
      hooks: ["Küçük bir detay, büyük fark.", "Işığı yakalayan bir parça.", "{name} ile tarzını tamamla."],
      bodies: [
        "{name} her kombine yakışıyor. Hem gün boyu hem özel anlar için.",
        "El emeği hissi veren detaylar: {name}. Hediye için de çok uygun.",
      ],
      tags: ["takı", "aksesuar", "tarz", "hediye"],
    },
    en: {
      hooks: ["A small detail, a big difference.", "A piece that catches the light.", "Finish your look with {name}."],
      bodies: [
        "{name} goes with every outfit, for the whole day and for special moments.",
        "Details that feel handmade: {name}. A great gift, too.",
      ],
      tags: ["jewellery", "accessories", "style", "giftidea"],
    },
    de: {
      hooks: ["Ein kleines Detail, ein großer Unterschied.", "Ein Stück, das das Licht einfängt.", "Komplettiere deinen Look mit {name}."],
      bodies: ["{name} passt zu jedem Outfit, den ganzen Tag und für besondere Momente.", "Details mit handgemachtem Charme: {name}. Auch als Geschenk ein Volltreffer."],
      tags: ["schmuck", "accessoires", "stil", "geschenkidee"],
    },
    es: {
      hooks: ["Un pequeño detalle, una gran diferencia.", "Una pieza que atrapa la luz.", "Completa tu look con {name}."],
      bodies: ["{name} combina con cualquier outfit, para todo el día y para momentos especiales.", "Detalles con aire artesanal: {name}. También es un gran regalo."],
      tags: ["joyería", "accesorios", "estilo", "ideaderegalo"],
    },
    fr: {
      hooks: ["Un petit détail, une grande différence.", "Une pièce qui capte la lumière.", "Complète ton look avec {name}."],
      bodies: ["{name} va avec toutes les tenues, pour la journée comme pour les moments spéciaux.", "Des détails qui ont un air fait main : {name}. Ça fait aussi un très beau cadeau."],
      tags: ["bijoux", "accessoires", "style", "idéecadeau"],
    },
    it: {
      hooks: ["Un piccolo dettaglio, una grande differenza.", "Un pezzo che cattura la luce.", "Completa il tuo look con {name}."],
      bodies: ["{name} sta bene con ogni outfit, per tutto il giorno e per i momenti speciali.", "Dettagli dal sapore artigianale: {name}. È anche un'ottima idea regalo."],
      tags: ["gioielli", "accessori", "stile", "idearegalo"],
    },
    "pt-BR": {
      hooks: ["Um pequeno detalhe, uma grande diferença.", "Uma peça que captura a luz.", "Complete o seu look com {name}."],
      bodies: ["{name} combina com qualquer look, para o dia todo e para momentos especiais.", "Detalhes com cara de feito à mão: {name}. Também é um ótimo presente."],
      tags: ["joias", "acessórios", "estilo", "ideiadepresente"],
    },
  },
  fashion: {
    tr: {
      hooks: ["Bugünün kombini hazır.", "Rahat, şık, tam sana göre.", "{name} dolabına yeni bir hava katıyor."],
      bodies: [
        "{name} gün boyu rahat, akşam için de şık. Farklı parçalarla kolay uyum sağlıyor.",
        "Kalıbı ve duruşuyla göz dolduruyor: {name}. Bedenleri için bize yaz.",
      ],
      tags: ["moda", "kombin", "stil", "yenisezon"],
    },
    en: {
      hooks: ["Today's outfit is ready.", "Comfortable, stylish, just for you.", "{name} gives your wardrobe a fresh feel."],
      bodies: [
        "{name} is easy all day and smart at night. It mixes with many pieces.",
        "The fit and the look speak for themselves: {name}. Message us for sizes.",
      ],
      tags: ["fashion", "outfit", "style", "newin"],
    },
    de: {
      hooks: ["Das Outfit für heute steht.", "Bequem, stilvoll, genau für dich.", "{name} bringt frischen Wind in deinen Kleiderschrank."],
      bodies: ["{name} ist tagsüber unkompliziert und abends schick. Lässt sich mit vielen Teilen kombinieren.", "Passform und Look sprechen für sich: {name}. Schreib uns für die Größen."],
      tags: ["mode", "outfit", "stil", "neuheit"],
    },
    es: {
      hooks: ["El outfit de hoy ya está listo.", "Cómodo, con estilo, justo para ti.", "{name} le da un aire fresco a tu armario."],
      bodies: ["{name} es práctico todo el día y elegante por la noche. Se combina con muchas prendas.", "El ajuste y el estilo hablan por sí solos: {name}. Escríbenos para conocer las tallas."],
      tags: ["moda", "outfit", "estilo", "novedades"],
    },
    fr: {
      hooks: ["La tenue du jour est prête.", "Confortable, stylé, rien que pour toi.", "{name} donne un souffle nouveau à ton dressing."],
      bodies: ["{name} se porte sans effort toute la journée et fait chic le soir. Ça se marie avec beaucoup de pièces.", "La coupe et le style parlent d'eux-mêmes : {name}. Écris-nous pour les tailles."],
      tags: ["mode", "tenue", "style", "nouveauté"],
    },
    it: {
      hooks: ["L'outfit di oggi è pronto.", "Comodo, di stile, proprio per te.", "{name} dà un tocco di freschezza al tuo guardaroba."],
      bodies: ["{name} è facile da indossare tutto il giorno ed elegante la sera. Si abbina a tanti capi.", "La vestibilità e lo stile parlano da soli: {name}. Scrivici per le taglie."],
      tags: ["moda", "outfit", "stile", "novità"],
    },
    "pt-BR": {
      hooks: ["O look de hoje está pronto.", "Confortável, estiloso, feito para você.", "{name} dá um ar novo ao seu guarda-roupa."],
      bodies: ["{name} é prático o dia todo e elegante à noite. Combina com muitas peças.", "O caimento e o estilo falam por si: {name}. Chame a gente para saber os tamanhos."],
      tags: ["moda", "look", "estilo", "novidade"],
    },
  },
  home: {
    tr: {
      hooks: ["Evin havası değişiyor.", "Eve yakışan küçük dokunuş.", "{name} ile köşen tamamlansın."],
      bodies: [
        "{name} evine sıcak bir hava getiriyor. Hem sade hem kullanışlı.",
        "Her odaya uyan bir detay: {name}. Hediye için de çok güzel.",
      ],
      tags: ["dekorasyon", "ev", "evdekorasyon", "evimevimgüzelevim"],
    },
    en: {
      hooks: ["Your home is about to feel different.", "A small touch that suits the room.", "Your corner is complete with {name}."],
      bodies: [
        "{name} brings a warm feel to your home. Simple and useful.",
        "A detail for every room: {name}. A lovely gift, too.",
      ],
      tags: ["homedecor", "home", "interior", "cozyhome"],
    },
    de: {
      hooks: ["Dein Zuhause fühlt sich bald anders an.", "Ein kleiner Akzent, der zum Raum passt.", "Mit {name} ist deine Ecke komplett."],
      bodies: ["{name} bringt Wärme in dein Zuhause. Schlicht und praktisch.", "Ein Detail für jeden Raum: {name}. Auch ein schönes Geschenk."],
      tags: ["wohndeko", "zuhause", "interior", "gemütlich"],
    },
    es: {
      hooks: ["Tu casa está a punto de sentirse distinta.", "Un pequeño toque que va con el espacio.", "Con {name}, tu rincón queda completo."],
      bodies: ["{name} le da calidez a tu hogar. Simple y útil.", "Un detalle para cada habitación: {name}. También es un lindo regalo."],
      tags: ["decoración", "hogar", "interiores", "hogardulcehogar"],
    },
    fr: {
      hooks: ["Ta maison est sur le point de changer d'ambiance.", "Une petite touche qui va bien dans la pièce.", "Avec {name}, ton coin est complet."],
      bodies: ["{name} apporte de la chaleur chez toi. Simple et pratique.", "Un détail pour chaque pièce : {name}. Ça fait aussi un joli cadeau."],
      tags: ["décoration", "maison", "intérieur", "cocooning"],
    },
    it: {
      hooks: ["La tua casa sta per cambiare aria.", "Un piccolo tocco che sta bene in ogni stanza.", "Con {name}, il tuo angolo è completo."],
      bodies: ["{name} porta calore in casa tua. Semplice e utile.", "Un dettaglio per ogni stanza: {name}. Anche un bel regalo."],
      tags: ["arredamento", "casa", "homedecor", "interni"],
    },
    "pt-BR": {
      hooks: ["Sua casa está prestes a mudar de clima.", "Um toque pequeno que combina com o ambiente.", "Com {name}, o seu cantinho fica completo."],
      bodies: ["{name} traz um clima aconchegante para a sua casa. Simples e útil.", "Um detalhe para cada cômodo: {name}. Também é um lindo presente."],
      tags: ["decoração", "casa", "interiores", "lardocelar"],
    },
  },
  food: {
    tr: {
      hooks: ["Bir tadımlık mutluluk.", "Sofranın yeni favorisi.", "{name} ile sofran şenlensin."],
      bodies: [
        "{name} özenle hazırlandı, ilk lokmada belli oluyor. Sofrana tat katar.",
        "Taze, doğal ve doyurucu: {name}. Sipariş için bize yaz.",
      ],
      tags: ["lezzet", "gıda", "sofra", "doğal"],
    },
    en: {
      hooks: ["A little bite of happiness.", "The new favourite on your table.", "Taste it with {name}."],
      bodies: [
        "{name} is made with care and you notice at the first bite.",
        "Fresh, natural and filling: {name}. Message us to order.",
      ],
      tags: ["foodie", "delicious", "homemade", "fresh"],
    },
    de: {
      hooks: ["Ein kleiner Bissen Glück.", "Der neue Liebling auf deinem Tisch.", "Genieße den Geschmack von {name}."],
      bodies: ["{name} ist mit Sorgfalt gemacht, das schmeckst du schon beim ersten Bissen.", "Frisch, natürlich und sättigend: {name}. Schreib uns zum Bestellen."],
      tags: ["lecker", "genuss", "hausgemacht", "frisch"],
    },
    es: {
      hooks: ["Un pequeño bocado de felicidad.", "El nuevo favorito de tu mesa.", "Prueba el sabor de {name}."],
      bodies: ["{name} se prepara con cariño y se nota desde el primer bocado.", "Sabor fresco, natural y que llena: {name}. Escríbenos para pedir."],
      tags: ["foodie", "delicioso", "casero", "fresco"],
    },
    fr: {
      hooks: ["Une petite bouchée de bonheur.", "Le nouveau favori de ta table.", "Découvre le goût de {name}."],
      bodies: ["{name}, c'est fait avec soin et ça se sent dès la première bouchée.", "Un goût frais et naturel, qui cale bien : {name}. Écris-nous pour commander."],
      tags: ["foodie", "gourmandise", "faitmaison", "frais"],
    },
    it: {
      hooks: ["Un piccolo morso di felicità.", "Il nuovo preferito della tua tavola.", "Scopri il gusto di {name}."],
      bodies: ["{name} nasce con cura e si sente fin dal primo assaggio.", "Gusto fresco e naturale, che sazia: {name}. Scrivici per ordinare."],
      tags: ["foodie", "buonissimo", "fattoincasa", "fresco"],
    },
    "pt-BR": {
      hooks: ["Uma mordida de felicidade.", "O novo favorito da sua mesa.", "Experimente o sabor de {name}."],
      bodies: ["{name} nasce com cuidado e dá para sentir já na primeira mordida.", "Sabor fresco e natural, que satisfaz: {name}. Chame a gente para encomendar."],
      tags: ["foodie", "gostoso", "caseiro", "fresco"],
    },
  },
  electronics: {
    tr: {
      hooks: ["Günlük hayatını kolaylaştıran parça.", "Küçük ama çok işe yarıyor.", "{name} ile işler hızlanıyor."],
      bodies: [
        "{name} kullanımı kolay, günlük işlerde güvenilir. Kutudan çıkar çıkmaz hazır.",
        "Sade tasarım, güçlü performans: {name}. Detaylar için bize yaz.",
      ],
      tags: ["teknoloji", "elektronik", "aksesuar", "günlükkullanım"],
    },
    en: {
      hooks: ["The gadget that makes the day easier.", "Small, but very useful.", "Things move faster with {name}."],
      bodies: [
        "{name} is easy to use and reliable every day. Ready right out of the box.",
        "Clean design, strong performance: {name}. Message us for details.",
      ],
      tags: ["tech", "gadgets", "electronics", "everydaycarry"],
    },
    de: {
      hooks: ["Das Gadget, das den Alltag leichter macht.", "Klein, aber richtig nützlich.", "Mit {name} geht alles schneller."],
      bodies: ["{name} ist einfach zu bedienen und im Alltag zuverlässig. Gleich nach dem Auspacken startklar.", "Klares Design, starke Leistung: {name}. Schreib uns für Details."],
      tags: ["technik", "gadgets", "elektronik", "alltag"],
    },
    es: {
      hooks: ["El gadget que te facilita el día.", "Pequeño, pero muy útil.", "Con {name}, todo va más rápido."],
      bodies: ["{name} es fácil de usar y confiable todos los días. Todo listo desde que abres la caja.", "Diseño limpio, gran rendimiento: {name}. Escríbenos para más detalles."],
      tags: ["tecnología", "gadgets", "electrónica", "díaadía"],
    },
    fr: {
      hooks: ["Le gadget qui te simplifie la journée.", "Petit, mais bien utile.", "Avec {name}, tout va plus vite."],
      bodies: ["{name} est simple à utiliser et fiable au quotidien. Tout est prêt dès l'ouverture de la boîte.", "Design épuré, belles performances : {name}. Écris-nous pour plus de détails."],
      tags: ["tech", "gadgets", "électronique", "quotidien"],
    },
    it: {
      hooks: ["Il gadget che ti semplifica la giornata.", "Piccolo, ma davvero utile.", "Con {name}, tutto va più veloce."],
      bodies: ["{name} è facile da usare e affidabile ogni giorno. Tutto pronto appena apri la scatola.", "Design pulito, ottime prestazioni: {name}. Scrivici per i dettagli."],
      tags: ["tecnologia", "gadget", "elettronica", "ognigiorno"],
    },
    "pt-BR": {
      hooks: ["O gadget que facilita o seu dia.", "Pequeno, mas muito útil.", "Com {name}, tudo fica mais rápido."],
      bodies: ["{name} é fácil de usar e confiável no dia a dia. Tudo pronto assim que você abre a caixa.", "Design limpo, ótimo desempenho: {name}. Chame a gente para saber mais detalhes."],
      tags: ["tecnologia", "gadgets", "eletrônicos", "diaadia"],
    },
  },
};

