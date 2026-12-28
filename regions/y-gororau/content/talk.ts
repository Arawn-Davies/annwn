import type { BusEncounter } from "../../../src/region/api";

/** What people say in the Borders: farms and market towns, half of them with family on the other side. */
export const dialogue = {
  greetings: [
    "Hello there.",
    "How do.",
    "Alright?",
    "Morning. Or is it afternoon?",
    "Hiya.",
    "Now then.",
  ],
  tips: [
    "Follow the river. You can't get lost, and there's a pub at every bridge.",
    "Market day's the day to come. You can't park, mind.",
    "Get up on the hills. You can see two countries from the top.",
    "The old town's worth a walk. Look up: the best of it's above the shops.",
    "The canal's a nice flat walk, if your legs have had enough of hills.",
  ],
  cheerio: [
    "Ta-ra.",
    "Mind how you go.",
    "See you now.",
    "Cheerio.",
  ],
  startled: [
    "Who let you in?!",
    "Boots off! I've just done that floor.",
    "If it's about the tractor, he's out the back.",
    "You gave me a turn. Knock, next time.",
    "We've already got a Bible, thank you.",
  ],
  tea: [
    "Go on then. There's cake, if the dog's left any.",
    "Kettle's on the range. Sit down, not there, that's the cat's.",
    "Strong or weak? You'll get strong.",
  ],
  gossip: [
    "Him down the lane's moved the fence again. Six inches a year, regular as Christmas.",
    "River's up. It's always up. They've sandbagged the pub first, so that's something.",
    "They can't agree which country the bottom field's in. The sheep don't seem bothered.",
    "Somebody drove a combine through the ford. Tried to, anyway.",
    "The bypass was going to be finished when I was at school. I've retired.",
  ],
  home: [
    "Thank you. The beams are original. So's the draught.",
    "It floods to the second stair. After that it's lovely.",
    "It's been in the family since before the road was.",
  ],
  shop: [
    "Can I help you?",
    "We shut for dinner, so be quick.",
    "Have a look round. Mind the step, everyone falls down it.",
    "Morning. Is it wet out?",
  ],
  sells: [
    "Feed, rope, wellingtons and birthday cards. Something for everyone.",
    "Bit of everything. If we've not got it, you don't need it.",
    "Cheese, mostly. And things to put the cheese on.",
  ],
  jobs: [
    "Can you drive a tractor? No? Can you hold a gate?",
    "Come back at lambing. You'll wish you hadn't.",
    "We've only the one job here and I'm doing it.",
  ],
  craic: [
    "Pull up a stool. We're arguing about hedges.",
    "Come in, shut the door, you're letting the heat out.",
    "You're not from round here. That's all right, nor's he, he's from four miles off.",
    "Sit down, he's just getting to the bit about the bull.",
  ],
  stories: [
    "So the bull gets out, and it goes straight to the bank. Stood in the queue. Better manners than most.",
    "My grandad's kitchen was in one country and his bathroom in the other. He said it was a long walk home of a night.",
    "We had a tug of war across the river once. Nobody won. Everybody got wet.",
    "A lorry followed its satnav down our lane in March. We've made it into a tea room.",
    "He won the giant marrow three years running. Then somebody found the receipt.",
  ],
  jokes: [
    "Why did the scarecrow get a medal? He was outstanding in his field.",
    "What do you call a cow with no legs? Ground beef.",
    "I used to be a hedge trimmer, but I had to cut back.",
    "How do you know the river's rising? The ducks are at the bar.",
  ],
  banter: [
    "You'll not get a better pie this side of the border. Either side.",
    "It'll rain by three. My knee says so.",
    "Best thing about this town is the road out, and that's shut.",
    "I've been barred from here twice. Lovely place.",
  ],
};

/** What people waiting at a bus stop say or do. */
export const busEncounters: BusEncounter[] = [
  { say: "Bus comes Tuesdays. Is it Tuesday?" },
  { say: "Hold this a minute, would you? Keep it. It was my sister's.", cash: 2 },
  { say: "Have a mint. They're strong, mind.", sanity: 3 },
  { say: "Driver stops for sheep, tractors and a chat. We'll be there by dark." },
  { say: "Lend us a pound for the fare? I'll see you right.", cash: -1 },
  { say: "It was on time once. Nobody was here. They were all still at home." },
];
