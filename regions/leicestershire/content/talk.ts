import type { BusEncounter } from "../../../src/region/api";

/** What people say in Leicestershire: "me duck", chip cobs and the football. */
export const dialogue = {
  greetings: [
    "Ey up, me duck.",
    "Alright, duck?",
    "Hiya, love.",
    "Ey up.",
    "Alright, mate?",
    "Morning, me duck.",
  ],
  tips: [
    "Clock Tower, in the middle of town. Everybody meets there, and everybody's late.",
    "Get yourself round the market, duck. You'll not get fruit cheaper.",
    "Go for a curry, me duck. You've come to the right place for it.",
    "Get out in the county on a nice day. Villages, canals, and a pub at the end of it.",
    "There's a pork pie with your name on it somewhere round here.",
  ],
  cheerio: [
    "Ta-ra, duck.",
    "See you later, me duck.",
    "Tarrar a bit.",
    "Look after yourself.",
  ],
  startled: [
    "Who the heck are you?!",
    "Ey up! Have you never heard of knocking?",
    "You're not the gas man. Are you the gas man?",
    "If you're after our kid, he's at work.",
    "Shoes off, me duck, that carpet's new.",
  ],
  tea: [
    "Go on, duck. Sugar?",
    "I'm just mashing. Sit yourself down.",
    "There's a pot on the go. You can have the chipped mug.",
  ],
  gossip: [
    "Her over the road's had them windows done again. That's twice.",
    "Somebody's parked across our drive since Thursday. I've written a note. Two notes.",
    "They've dug the ring road up again. I think they've lost something down there.",
    "The chippy's put its prices up. There was nearly a march.",
    "Next door's having an extension. You can see it from the motorway.",
  ],
  home: [
    "Ta, duck. We did it all ourselves. You can tell by that corner.",
    "It's a good little house, this. You can hear everything next door says.",
    "We've been here thirty year. Still not finished the back bedroom.",
  ],
  shop: [
    "You alright there, duck?",
    "Can I help you, me duck?",
    "Just shout if you need owt.",
    "We're shutting in a bit, love.",
  ],
  sells: [
    "Bit of everything, me duck. Cobs, crisps, phone chargers.",
    "Cobs. Cheese cob, ham cob, chip cob. It's a cob, before you say anything else.",
    "All sorts, duck. Have a look on the top shelf, I can't reach it.",
  ],
  jobs: [
    "Ask us at Christmas, duck. We're rushed off our feet.",
    "There's a card in the window. It's been there since last year.",
    "Can you lift, and can you smile? Not at the same time, nobody can.",
  ],
  craic: [
    "Ey up, look what the cat's dragged in.",
    "Budge up, let the duck sit down.",
    "You've missed nowt. We're still on the ring road.",
    "Get that door shut, it's perishing.",
  ],
  stories: [
    "Five thousand to one, that was. Me brother-in-law had a tenner on it. The year before.",
    "They found a king under a car park, you know. I'd been parking on him for years.",
    "Our kid got lost on the ring road Friday teatime. We had a postcard off him Monday.",
    "I asked for a barm cake in here once. They still bring it up.",
    "He walked into the wrong wedding, had the dinner, did a speech. They've sent him a Christmas card since.",
  ],
  jokes: [
    "I went to the shop for a cob and it was shut. Crust me luck.",
    "What do you call a fox with a season ticket? Hoarse, by May.",
    "I tried to buy a clock tower. Too much time on my hands.",
    "Why did the king cross the car park? He'd run out of change.",
  ],
  banter: [
    "Best cobs in the county, here. I'll not be argued with.",
    "It's black over Bill's mother's. That's rain, that is.",
    "We'll do it again next season. You watch.",
    "Thirty years I've drunk in here, and I've never once been first to the bar.",
  ],
};

/** What people waiting at a bus stop say or do. */
export const busEncounters: BusEncounter[] = [
  { say: "Bus'll be along in a minute, me duck. They all come at once." },
  { say: "You look nesh, duck. Have a toffee.", sanity: 4 },
  { say: "Lend us a quid, duck? I've only got a twenty.", cash: -1 },
  { say: "Is this yours, duck? Well, it is now.", cash: 5 },
  { say: "Two buses went past full. The third one waved." },
  { say: "I could've walked it by now. I say that every day." },
];
