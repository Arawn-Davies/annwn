import type { BusEncounter } from "../../../src/region/api";

/** What people say on Avalon Island: fishing, visitors and the weather. */
export const dialogue = {
  greetings: [
    "Morning! Off the boat, are you?",
    "Hello there.",
    "Lovely day for it.",
    "Ahoy. No, sorry, I do that for the visitors.",
    "Alright?",
    "Welcome to the island.",
  ],
  tips: [
    "Go up to Cauldron Lake. They say it's got no bottom. It has, I've dropped a phone on it.",
    "Carrow Castle, out east. Go before the wind gets up.",
    "Port Sands, if it's warm. If it's not warm, still Port Sands, but take a coat.",
    "The railway goes right round the island. If you miss your stop, stay on.",
    "Climb to the White Cairn. You can see the whole island, and most of its weather.",
  ],
  cheerio: [
    "Fair winds.",
    "Mind the tide.",
    "See you about. It's an island, I've no choice.",
    "Bye now.",
  ],
  startled: [
    "Who let you in?!",
    "The guest house is next door. Everybody does it.",
    "Oh! I thought you were the wind.",
    "If you've come about the boat, I never touched it.",
    "Wipe your feet, you're half beach.",
  ],
  tea: [
    "Kettle's on. It's that or seawater.",
    "Sit down, I'll find you a clean cup. Cleanish.",
    "There's a biscuit in the tin, if the gulls haven't been in.",
  ],
  gossip: [
    "A gull had a whole fish supper off the Promenade yesterday. Box and all.",
    "Somebody's painted their house the same blue as next door. There've been words.",
    "The lighthouse was flashing funny on Friday. Turned out it was his birthday.",
    "They say there's a sword in the lake. There's a shopping trolley, I know that much.",
    "The ferry's late. There isn't a ferry. That's how late it is.",
  ],
  home: [
    "Thank you. I painted it myself. I had some left over from the boat.",
    "Sea view, if you stand on the bath.",
    "It creaks when the wind's in the west. The wind's always in the west.",
  ],
  shop: [
    "Hello! Come in out of the wind.",
    "Can I help you?",
    "Everything's half price till the season starts.",
    "Mind the lobster pots.",
  ],
  sells: [
    "Rock, postcards and fishing line. That's the whole economy, that is.",
    "Buckets, spades, and something for the sunburn.",
    "Fish. Was it not the smell?",
  ],
  jobs: [
    "Can you gut a fish? Can you smile while you do it?",
    "Come back in summer. In winter it's just me and the till.",
    "The lighthouse wants somebody. It's a job with prospects. Mostly of the sea.",
  ],
  craic: [
    "Come in, sit down, tell us about the mainland.",
    "You've got a stranger's hat on. Sit down anyway.",
    "We're just deciding whose round it is. It's yours.",
    "Quiet, he's about to do the one about the whale.",
  ],
  stories: [
    "So this knight walks in, soaking wet, asks for a towel and a sword. We only had the towel.",
    "My gran rowed to the mainland for a loaf once. Came back with the wrong sort and rowed out again.",
    "The fog came down so thick we had a football match with two balls and nobody noticed.",
    "He caught a fish so big the photograph weighed four pounds.",
    "Somebody moved the signpost at the crossroads in 1987. Half the village is still where it pointed.",
  ],
  jokes: [
    "Why don't lighthouse keepers argue? They always see the other side.",
    "What did the sea say to the island? Nothing. It just waved.",
    "I used to be a sailor, but I couldn't get on board with it.",
    "What's round and miserable? Our railway.",
  ],
  banter: [
    "You'll not find better chips. You'll not find other chips.",
    "I've been round the world. It's mostly sea. I came back.",
    "Storm's coming. You can tell, he's bought his own drink.",
    "The mountains are taller than they look. So am I.",
  ],
};

/** What people waiting at a bus stop say or do. */
export const busEncounters: BusEncounter[] = [
  { say: "The bus goes round the island. If you miss it, wait. It's the same one." },
  { say: "Here, have half my ice cream. A gull had the other half.", sanity: 4 },
  { say: "Found this on the beach. Finders keepers, and I'm giving it you.", cash: 5 },
  { say: "Spare a pound for the fare? I spent mine on rock.", cash: -1 },
  { say: "It doesn't run when it's windy. So I've never been on it." },
];
