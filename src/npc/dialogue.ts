/**
 * What people say. Each conversation is a small tree: a node is a line and up
 * to four replies; a reply leads to another node or asks the game to act.
 * Everyone here is generic: no real people.
 */

import type { SubstanceId } from "../items/substances";
import { region, regionAt } from "../region/active";
import type { DialogueSet } from "../region/api";

export type Action = "end" | "beg" | "insult" | "buy" | "wanted" | "round" | "fine" | "nicked" | "run";
export type Choice = { text: string; next?: string; action?: Action };
export type Node = { say: string; choices: Choice[] };
export type Tree = Record<string, Node>;

type Lines = Record<DialogueSet, string[]>;
/** What people say in a region that gives a set no lines of its own. */
const PLAIN: Lines = {
  greetings: ["Hello."],
  tips: ["Have a look round. There's plenty to see."],
  cheerio: ["Bye now."],
  startled: ["Who let you in?!"],
  tea: ["Go on then, I'll put the kettle on."],
  gossip: ["Nothing much happens round here."],
  home: ["Thank you. It's home."],
  shop: ["Can I help you?"],
  sells: ["Bits and pieces, mostly."],
  jobs: ["Busy day."],
  craic: ["Quiet in here tonight."],
  stories: ["I could tell you stories."],
  jokes: ["Heard the one about the sheep? Never mind."],
  banter: ["Your round, is it?"],
  thanks: ["Thanks"],
  cheers: ["Cheers"],
  sport: ["football"],
};
type Place = { x: number; z: number };
/** The lines of the region a place is in (regions/<id>/content), the map's own if no place is given. */
const linesAt = (at?: Place): Lines => ({ ...PLAIN, ...(at ? regionAt(at.x, at.z) : region()).dialogue });
/** What's said over a drink there. */
export const cheersAt = (at: Place): string => `${linesAt(at).cheers[0]}!`;

const pick = <T>(list: T[], seed: number, salt = 0) => list[Math.abs(Math.imul(seed + 1, 2654435761) ^ (salt * 97)) % list.length];


/** Your state of mind: how drunk (0 to 1) and what you're on (strongest first). */
export type Mind = { drunk: number; on: SubstanceId[] };

/** How you talk in a given state, and what people make of it. */
type Voice = { you: (text: string, i: number) => string; local: string[]; police: string[] };

const slur = (t: string) =>
  t.replace(/s(?=[aeiou ]|$)/gi, (m) => (m === "S" ? "Sh" : "sh")).replace(/([.?!])$/, "... *hic*$1");

const VOICES: Record<SubstanceId | "drunk", Voice> = {
  drunk: {
    you: (t) => slur(t),
    local: ["You've had a few, haven't you?", "Steady on, butt. Mind the kerb.", "Been on the pop, have we?"],
    police: ["Have you been drinking, sir?", "You're in a state. Had a few, have we?"],
  },
  cannabis: {
    you: (t, i) => (i === 0 ? `Duuude... ${t.toLowerCase()} Also, crisps?` : `${t.replace(/[.?!]$/, "")}... man.`),
    local: ["You smell like a festival.", "Your eyes are like two pickled onions, love.", "Someone's been at the herbal tea."],
    police: ["Is that cannabis I can smell?", "Your eyes are very red. Taken something, have you?"],
  },
  cocaine: {
    you: (t, i) => (i === 0 ? `${t.toUpperCase()} I've got IDEAS. Loads. Do you want to hear them?` : `${t} Yeah? Yeah. Yeah!`),
    local: ["Calm down, you're grinding your teeth.", "Why are you sniffing like that?", "You're talking at a hundred mile an hour."],
    police: ["You keep sniffing. What have you taken?", "Your pupils are like dinner plates. Taken something?"],
  },
  speed: {
    you: (t) => `${t} ${t} Sorry. ${t}`,
    local: ["Slow down, I can't follow you.", "You've not slept in days, have you?"],
    police: ["You're very jittery. Taken anything today?"],
  },
  mdma: {
    you: (t, i) => (i === 0 ? `I love this town. I love YOU. ${t}` : `${t} You're gorgeous, you are.`),
    local: ["Get off, you're hugging me!", "Somebody's loved up.", "Your jaw's going like a cement mixer."],
    police: ["You're sweating and grinning. What have you taken?"],
  },
  ketamine: {
    you: (t) => `...${t.toLowerCase().replace(/[.?!]$/, "")}... is that... a wall...`,
    local: ["Are you all right? You've gone very far away.", "Hello? Anyone in there?"],
    police: ["You're barely standing. What have you taken?"],
  },
  heroin: {
    you: (t) => `mm... ${t.toLowerCase().replace(/[.?!]$/, "")}... mm`,
    local: ["You're nodding off on your feet.", "You look terrible, love. Do you need help?"],
    police: ["Pin-prick pupils. Taken something, have you?"],
  },
  lsd: {
    you: (t, i) => (i === 0 ? `The castle is breathing. ${t}` : `${t} The colours! Can you hear the colours?`),
    local: ["The castle is not breathing. Go home.", "What are you staring at? There's nothing there."],
    police: ["What are you staring at? Your eyes are huge. Taken something?"],
  },
  mushrooms: {
    you: (t, i) => (i === 0 ? `The sheep told me to ask you: ${t.toLowerCase()}` : `${t} The hills have faces.`),
    local: ["The sheep did not tell you anything.", "You've been picking mushrooms up the mountain, haven't you?"],
    police: ["Picked a few mushrooms, have we? You're in a right state."],
  },
};

/** The voice for your state: the strongest thing you're on, else drink if you've had enough. */
function voiceOf(mind: Mind | undefined): Voice | undefined {
  if (!mind) return undefined;
  if (mind.on.length) return VOICES[mind.on[0]];
  return mind.drunk >= 0.3 ? VOICES.drunk : undefined;
}

/** A conversation with someone of `kind`; `seed` varies what they say; `mind` is your state. */
/** Who you're talking to: out on the street, at home, at work, or propping up the bar. */
export type Speaker = "local" | "dealer" | "police" | "resident" | "worker" | "regular";

export function treeFor(
  kind: Speaker,
  seed: number,
  ctx: { offer?: string; price?: number; mind?: Mind; /** Where they are: they talk as people do there. */ at?: Place },
): Tree {
  const tree = soberTree(kind, seed, ctx);
  const voice = voiceOf(ctx.mind);
  if (!voice) return tree;
  // you say things differently, and they notice: same replies, same outcomes
  for (const node of Object.values(tree)) node.choices = node.choices.map((c, i) => ({ ...c, text: voice.you(c.text, i) }));
  const remark = pick(kind === "police" ? voice.police : voice.local, seed, 5);
  tree.start = { ...tree.start, say: `${remark} ${tree.start.say}` };
  return tree;
}

/** An officer stopping you for something petty: pay (if you can), go with him, or make a run for it. */
export function stopTree(seed: number, canPay: boolean, fine: number): Tree {
  const money = `£${fine}`;
  return {
    start: {
      say: canPay
        ? pick([`Stop there. That's a ${money} fine, or you're coming with me.`, `Right, you. ${money} on the spot, or it's the station.`], seed)
        : pick([`Stop there. That's a ${money} fine. Haven't got it? Then you're nicked.`, `Right, you. ${money}, and you can't pay it. The station it is.`], seed),
      choices: [
        ...(canPay ? [{ text: `Pay the fine · ${money}`, action: "fine" as const }] : []),
        { text: "Go quietly", action: "nicked" },
        { text: "Make a run for it", action: "run" },
      ],
    },
  };
}

function soberTree(kind: Speaker, seed: number, ctx: { offer?: string; price?: number; at?: Place }): Tree {
  const lines = linesAt(ctx.at), thanks = lines.thanks[0];
  if (kind === "resident") return residentTree(seed, lines);
  if (kind === "worker") return workerTree(seed, lines);
  if (kind === "regular") return regularTree(seed, lines);
  const bye = pick(lines.cheerio, seed, 3);
  if (kind === "dealer") {
    return {
      start: {
        say: pick(["You after something?", "Psst. Need anything?", "Looking for something, are you?"], seed),
        choices: [
          { text: "What have you got?", next: "offer" },
          { text: "No, you're all right.", action: "end" },
          { text: "Get lost.", action: "insult" },
        ],
      },
      offer: {
        say: `${ctx.offer ?? "Something nice"}, £${ctx.price ?? "?"}. Can't say fairer than that.`,
        choices: [
          { text: "Go on then.", action: "buy" },
          { text: "Not today.", action: "end" },
        ],
      },
    };
  }
  if (kind === "police") {
    return {
      start: {
        say: pick(["Everything all right?", "Afternoon. Keeping out of trouble?", "Can I help you?"], seed),
        choices: [
          { text: "Am I in any trouble?", action: "wanted" },
          { text: "Just passing, officer.", action: "end" },
          { text: "Mind your own business.", action: "insult" },
        ],
      },
    };
  }
  return {
    start: {
      say: pick(lines.greetings, seed),
      choices: [
        { text: "Anywhere good to go round here?", next: "tip" },
        { text: "Got any spare change?", action: "beg" },
        { text: "What are you looking at?", action: "insult" },
        { text: bye, action: "end" },
      ],
    },
    tip: {
      say: pick(lines.tips, seed, 1),
      choices: [
        { text: `${thanks}, I'll have a look.`, action: "end" },
        { text: "Anything else?", next: "tip2" },
      ],
    },
    tip2: {
      say: pick(lines.tips, seed, 2),
      choices: [{ text: `${thanks}.`, action: "end" }],
    },
  };
}

/** Reply `index` at `node`: where the conversation goes next, or what the game should do. */
export function choose(tree: Tree, node: string, index: number): { node?: string; action?: Action } {
  const c = tree[node]?.choices[index];
  if (!c) return {};
  return c.next ? { node: c.next } : { action: c.action };
}

// Indoors: people at home, at work, and in the pub


function residentTree(seed: number, lines: Lines): Tree {
  return {
    start: {
      say: pick(lines.startled, seed),
      choices: [
        { text: "Sorry, wrong house.", action: "end" },
        { text: "Any chance of a cuppa?", next: "tea" },
        { text: "Nice place you've got.", next: "home" },
        { text: "Got any spare change?", action: "beg" },
      ],
    },
    tea: {
      say: pick(lines.tea, seed, 1),
      choices: [
        { text: `${lines.thanks[0]}. Any news?`, next: "gossip" },
        { text: "Actually, I'd better be off.", action: "end" },
      ],
    },
    home: {
      say: pick(lines.home, seed, 2),
      choices: [
        { text: "Heard anything interesting lately?", next: "gossip" },
        { text: "What are you looking at?", action: "insult" },
        { text: "I'll leave you be.", action: "end" },
      ],
    },
    gossip: {
      say: pick(lines.gossip, seed, 3),
      choices: [
        { text: "Anything else?", next: "gossip2" },
        { text: "Ta-ra.", action: "end" },
      ],
    },
    gossip2: { say: pick(lines.gossip, seed, 4), choices: [{ text: "Right, I'm off.", action: "end" }] },
  };
}


function workerTree(seed: number, lines: Lines): Tree {
  return {
    start: {
      say: pick(lines.shop, seed),
      choices: [
        { text: `Just looking, ${lines.thanks[0].toLowerCase()}.`, action: "end" },
        { text: "What do you sell here?", next: "sells" },
        { text: "Any jobs going?", next: "job" },
        { text: "Hand over the till.", action: "insult" },
      ],
    },
    sells: { say: pick(lines.sells, seed, 1), choices: [{ text: "I'll have a think.", action: "end" }, { text: "Any jobs going?", next: "job" }] },
    job: { say: pick(lines.jobs, seed, 2), choices: [{ text: "Fair enough.", action: "end" }] },
  };
}


function regularTree(seed: number, lines: Lines): Tree {
  return {
    start: {
      say: pick(lines.craic, seed),
      choices: [
        { text: "Go on, tell us a story.", next: "story" },
        { text: "Heard any good jokes?", next: "joke" },
        { text: "I'll get a round in. (£12)", action: "round" },
        { text: "I'll leave you to it.", action: "end" },
      ],
    },
    story: {
      say: pick(lines.stories, seed, 1),
      choices: [
        { text: "No way! Another one?", next: "story2" },
        { text: "Got any jokes?", next: "joke" },
        { text: `What's your take on the ${lines.sport[0]}?`, next: "banter" },
        { text: `${lines.cheers[0]}.`, action: "end" },
      ],
    },
    story2: {
      say: pick(lines.stories, seed, 2),
      choices: [
        { text: "That's brilliant. A joke now!", next: "joke" },
        { text: "Round's on me. (£12)", action: "round" },
        { text: `${lines.cheers[0]}.`, action: "end" },
      ],
    },
    joke: {
      say: pick(lines.jokes, seed, 3),
      choices: [
        { text: "Groan. Another!", next: "joke2" },
        { text: "Tell us a story instead.", next: "story" },
        { text: "That's awful. Cheers.", action: "end" },
      ],
    },
    joke2: {
      say: pick(lines.jokes, seed, 4),
      choices: [
        { text: "You should be on the telly.", next: "banter" },
        { text: "I'm off.", action: "end" },
      ],
    },
    banter: {
      say: pick(lines.banter, seed, 5),
      choices: [
        { text: "You're not wrong.", action: "end" },
        { text: "Rubbish!", action: "insult" },
        { text: "I'll get a round in. (£12)", action: "round" },
      ],
    },
  };
}
