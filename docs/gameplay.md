# How to play

Everything the game does, by subject. The keys and buttons are in [controls.md](controls.md).

## The world

Three maps from real ground, roads and buildings, and one that's made up:

- **Gogledd Cymru:** the six counties of North Wales. Harlech and the Ardudwy coast are where a new game starts and
  where most of the hand work is; round them are Eryri, Llŷn, Ynys Môn and Caergybi, the north coast by Conwy and
  Llandudno, Dyffryn Clwyd, Wrecsam and the Dee.
- **Y Gororau (the Marches):** Powys round Newtown and Welshpool, Shropshire to Shrewsbury and Oswestry, Chester and
  the Wirral.
- **Leicestershire:** Leicester, Loughborough, Hinckley, Melton Mowbray, Market Harborough and the country between. The
  Clock Tower, the cathedral, the market and the two stadiums are models of their own, and you can drive down into the
  underpass at St Nicholas Circle.
- **Avalon:** a made-up island about 15 km long and 10 across, south of Leicestershire over a channel. It has mountains,
  lakes, farmland and beaches, five towns and ten villages, an airfield, and a railway to eight stations.

**They are one map,** on everything the game runs on. Leicestershire stands just east of Shrewsbury, not at its true
distance, and the A5 runs across a short stretch of ordinary country between them. You can drive, walk or fly from
Harlech to Leicester without a break (see [Going to Leicestershire](#going-to-leicestershire)).
[Trains](#trains-and-coaches) run on the Cambrian Coast line, on the lines through Leicester and Shrewsbury, on the
Great Central and on Avalon's; the other railways have their tracks, stations and platforms, but no trains. You can
walk, ride and drive under every bridge that has the room.

Harlech, its castle, the reservoir and the Ardudwy towns have content of their own: named pubs, Dewi, dialogue, the
castle's real plan, Llanbedr's traffic. Elsewhere it's what the map gives: streets, buildings, people, traffic, and
places without stories yet.

The ground is the real one, from 1 m LiDAR. Roads, the railway, buildings, walls, fences, hedges, woods and water come
from OpenStreetMap. The hills beyond come from OS Terrain 50.

- **Streamed as you go.** Detailed ground is fetched near you and dropped far behind. Roads,
  buildings and plants are built in tile-sized pieces as you approach. Terrain gets coarser with
  distance.
- **Sheep.** Flocks graze the farmland and meadows: each sheep grazes a while, head down, then
  ambles a few metres and grazes again, keeping to its flock and its field. The same flocks in the web
  and desktop games.
- **Where you are.** It shows under the corner map: a named area you're in (Castell Harlech, Traeth
  Harlech, an estate, the golf course), else the nearest town, village or hamlet. Harlech itself
  splits into its Upper and Lower Town.
- **What's solid.** Buildings, the castle walls, walls, fences, hedges, tree trunks, lampposts and
  shelters are solid on foot and in a car. You stop against them and slide along them. What you see
  is what's solid: a building or the castle is a block from the ground (or an arch) to its top. Below
  that top you're stopped, from a step under it you stand on it, and under an arch you walk through.
  Come down onto a wall or a roof (out of the free camera) and you can walk along it, and off its end. A pitched roof is
  walked as it slopes: up from the eaves, over the ridge and down the other side.
  A small closed ring of wall (a plinth, a bin store) is one solid block. Parked aircraft and your own parked car are
  solid too. Only the free camera goes through things: no car or aircraft does, in God Mode or out of it.
- **Ways through.** Walls and fences always have a gap where a road or path crosses them. Every
  field and yard has at least one gateway.
- **Harlech castle.** Built to its real plan: G.T. Clark's measured description (1884), the old plans,
  and photographs (sources in `docs/castle-reference.md`). Its corner towers are drums 10.4 m
  across, with battered feet, string courses and battlements; the gatehouse's towers and stair
  turrets are round too, and the curtains are battlemented along their outer edges. (That's only
  how they're drawn: what you walk on and bump into is still the survey's.) Its gate passage runs through the gatehouse
  under an arch, from the inner ward to the bridge over the ditch. There's the hall's screens passage
  out to the west, and a postern in the north curtain. A stair climbs the gate porch to the gatehouse's
  first-floor door. Another climbs the inner faces of the east and south curtains, turning at a
  landing, to the wall-walk behind the parapet.
- **Slopes.** On foot you can climb a steep street but not a cliff (anything over about 48°). Kerbs
  and stairs are no trouble.
- **Terraces.** A row of houses mapped as one long building is split into its houses, each with its own
  door, colours, roof and chimneys. That's a row mapped as homes, or one mapped only as a building that
  stands two storeys high in a street: six houses' worth or more round it, a long row counting as the houses it
  holds, so an estate mapped as a few long rows (Penyrhwylfa's) is split too. Out in the fields a long building
  is a barn.
- **What buildings are made of.** Brick, stone, render, pebbledash, slate and tile, from real scans, chosen by where
  the building is and how old it looks: slate and stone in Harlech, red-brick terraces in Leicester. Windows are set
  into the walls. On the plainest graphics setting they're flat colours.
- **Streets.** Kerbs and pavements where it's built up, white lines on the bigger roads, and double yellow lines in the
  middle of towns.
- **Going in.** Most buildings have a front door facing the nearest road: E goes in. Inside is a room the shape of the
  building, fitted out for what it is: a counter and aisles in a shop, a bar in a pub, pews in a chapel, a reception and
  couches in a surgery, tables in a school, a table and sofa in a house. Taller houses have stairs to each floor. By day
  a room is lit through its windows, and after dark by its own lamps. In ERYRI you walk round the shelves, counters and
  tables of a shop, and there are goods on the shelves. You can see into buildings through their windows; the glass is
  clear up close and darkens with distance.
- **Real businesses.** Every bank, shop, garage, car dealer, café, takeaway and pub that OpenStreetMap has in a building
  you can go into is in that building, under its own name: about 21,000 of them. Each kind has its own insides, a sign
  over the door, and its own colour on the map and in the map's key.
- **Front doors.** About half the houses have something outside. Mostly it's what you'd expect (a
  wheelie bin, plant pots, a bike), sometimes odd (a shopping trolley, a gnome), and now and then
  bizarre (a bathtub of geraniums, a red dragon, a suit of armour).

## Time, weather and light

- **The clock.** Time passes at a minute every two seconds, so a day lasts 48 minutes. A new game
  starts on today's date.
- **Weather.** It turns between clear, cloudy, rain and fog. Rain can become a thunderstorm, and from December to
  February it's sometimes snow. Let go of God Mode's fixed weather and it turns again within a few minutes.
- **Haze and fog.** Light dies away with distance as it does in real air: you can see about 30 km on
  a clear day, 16 km when it's cloudy, 7 km in rain and 800 m in fog. The air thins with height, so
  on a clear day the far hills go blue-grey, and a fog lies in the valleys and over the bay with the
  hilltops standing out of it.
- **After dark.** Street lamps light the road, windows glow, cars run with their headlights on, and
  the castle is floodlit. Stars come out where the sky is clear, and the moon rises with its real
  phase for the date.
- **Natural disasters.** Once in a while (a chance in a hundred each game hour) a storm surge, an
  earthquake or a gale hits the coast, one at a time (starting another from God Mode or the console
  waits for the first to end). A gale brings the rain in over a minute or so.
- **Earthquakes.** How bad one is goes by its magnitude: one that comes of itself is anything from 4 to 8.5, more
  often small than great, and `/earthquake 1` to `10` sets one off. Under 5 it's a shaking, broken windows and
  fallen bins. From 5 up the ground splits open in cracks that run across fields, roads and tracks, buildings come
  down in heaps you can climb on, bricks and slates fall off the ones still standing, and gas mains and cars go up.
  What's burning burns for a minute or so, and sets you alight if you stand in it, as any fire does: get into water, or it burns itself out. From 6.5 there are aftershocks. People
  run for it, and are killed by all of this; so are you, unless God Mode's on. None of it counts as your crime. At
  the end you're told how many were hurt or killed and how many buildings are down. The building you're in, and the
  landmarks, are always left standing. At most 12 are down at once; the first is up again for a 13th, and all of
  them are when the game's next started.

## You

Pause menu → Character changes who you are at any time: a man or a woman, five builds (Regular, Slim, Athletic, Broad,
Full), skin, face, eyes, hair, and what you wear from hat to shoes, in any colour.

- **Your body is one piece.** Neck, shoulders, elbows, hips and knees bend as one surface, and every garment is cut
  from the body that's wearing it, so clothes fit all five builds and move with you.
- **Your face.** Ten ready-made faces for a man and ten for a woman, and a page of sliders for each part of it, 45 in all.
- **Skirts and dresses** hang from the hips and follow your stride.
- **Weather.** Outerwear left on Automatic puts a coat on when it rains.
- **Everyone else out of doors** has the same body as you, and clothes cut the same way: people in the street, dealers, the
  police, the army and the air force.

## Getting about

### Cars

A new game starts on foot by the health centre in Harlech, your car parked nearby (always on dry ground, never
in the reservoir); a saved game carries on
where you were, on your feet if you'd been flying. V brings the car to you on the nearest road.
Cars are hatchbacks (small, about 84 mph flat out) or SUVs (bigger and stronger, about 98 mph), and the garage has a
touring racer and a GT racer, faster again.

- **How it drives.** The car follows the terrain and feels the slope. Tyres have a grip limit: past
  it the front runs wide, and grass and mud slide where tarmac holds (roads, runways, taxiways and aprons). The GT racer's wings press it
  down harder the faster it goes, so it turns much quicker at speed than the rest.
- **Handbrake turns.** Steer and hold Space (A), and the back swings round: a tap takes you round a
  corner, and a second or so faces you the way you came. Let go with your foot down and it drives off
  the new way. Space with no steering just stops you.
- **In the air.** Cars leave the ground over a crest taken fast or off a wall, and a hard landing
  hurts.
- **Where it can't go.** Off the road it's slower and gives up on hills. You can't drive into the
  sea, the lakes or the reservoir. A car caught in a storm surge can drive out of the water, never
  deeper in.
- **Damage.** Cars take damage from what they hit. Past half-wrecked they lose power and smoke; when
  wrecked they catch fire and go up about six seconds later (not while paused), leaving a burnt-out
  shell.
- **A new car.** V offers the garage's terms for a wreck: £30 to repair it and bring it to you, or
  £10 to collect it yourself from the beach car park.
- **Garage and boot.** Stopped in your car or standing beside it, the pause menu's Garage & boot changes which vehicle
  it is and keeps things in its boot. Each kind has a boot of its own.
- **Anything else.** `/spawn` in the console brings any other vehicle to drive in place of your car: a tank (37 mph, turns on
  the spot, hardly marked by what it hits), a police car, ambulance or fire engine (their blue lights flash while you drive), a
  bus, a coach or the airfield's tug. The big ones need the room they look like they need: they don't fit through gaps a
  car does. `/spawn hatchback` gives you a car again.
- **The tank's gun.** The turret turns to where you look, no faster than a tank's does, and stays on its mark while the hull
  turns under it. Hold W and the hull comes slowly round to where the turret's aimed as you go. A shell takes about two
  seconds to load, and goes off where it lands: on people, cars, parked aircraft and those sent after you.
- **Damage.** Bodywork dents where it's hit, deeper the harder it is. Bumpers, doors and mirrors come off, lamps and
  glass break, and a car hit hard enough burns and blows up. Hit someone else's car and it's thrown as its
  weight says: a tank hardly notices a hatchback.
- **Shot at.** Bullets break a car's glass and go on through where it was. A tyre shot out goes down onto its rim, and
  the car pulls to that side.
- **Bullet holes.** A bullet leaves its hole in a building's wall or roof, in the ground, or in a vehicle, which carries
  it away with it, for three minutes or until there are 256.
- **Broken windows.** With the glass out you see the room behind it.
- **Drive-bys.** You can shoot from a car, a bus or a bike, at whoever's under the crosshair, with any gun you have.
- **Jumping out.** E gets you out at any speed: moving, you're thrown clear and tumble, and the car rolls on.
- **Taking one.** E next to a car in the traffic hauls the driver out onto the road, and you're in. They get up in a few
  seconds and run for it, or come at you. It's a crime if anyone sees. You get the kind of car it was.
- **Taking theirs.** So can the police cars, armed police vans, army jeeps and personnel carriers sent after you, once
  they've pulled up: E next to one. Whoever's still in it is thrown out, and that's an assault on the police; an empty
  one is only a car stolen, but they always know it's gone.
- **Parked ones.** Police cars stand by the road in the towns, and jeeps, personnel carriers and a tank at the military
  airfields. E next to one takes it.

### Bicycles

Bicycles stand about the towns (blue on the map). E gets on and off; it goes where you leave it. You pedal:
the cranks turn with the distance you ride, your feet on the pedals.

### BMXs

A few BMXs stand about the towns among the bicycles (`/spawn bmx` for one there and then). Hold Space and let go
to bunny hop, higher the longer you hold it, up to about 1.8 m. In the air, steer to spin and lean back or forward to flip;
the trick's named when you land it. Come down crooked and you're thrown off. Drops and crests give you longer in the air.

### Motorbikes

Motorbikes stand on their side stands about the towns, fewer than the bicycles, and show on the map as
bikes do. E gets on and off. A motorbike pulls a little harder than a car, tops out at about 105 mph, and leans
into the turns, more the faster and tighter you go.

### Nitrous

Hold Shift (L3 on a controller) in a car, on a bike or motorbike, or in an aircraft for a burst of power. The
tank lasts six seconds, fills again in fifteen, and run dry it waits for a fifth of a tank before it burns again.
It drinks fuel, ten times what the engine does flat out: one whole burn takes a twentieth of a car's petrol.
The vehicle line under the place name, and a NITROUS bar over the speed (blue, orange while it burns), show
how much is left. While it burns, flames roar from the exhausts and the view widens with the speed.

### Water

The sea, the lakes, the reservoir and the rivers are water. No car or bike drives into them; an aircraft that
lands on water, or rolls onto it, ditches. On foot you wade the shallows on the bottom and swim out of your
depth: slowly, your head and shoulders out, no jumping, and a fall into water doesn't hurt. Swim to a low bank and
you climb out.

### Boats

Boats lie at their moorings: a rowing boat on the reservoir, a motor launch, a yacht and a jet ski in
Porthmadog harbour, and two dinghies and a jet ski on Harlech beach. Stand on the bank or in the
shallows beside one and E (Y on a controller) gets you in; E again gets you out onto the bank if it's
in reach, or over the side to swim if it isn't. W and S (RT and LT) are the oars or the throttle, A and
D (the left stick) steer, and a boat runs aground at the shore. They ride the waves, the yacht's sail
trims to the wind, and the yacht can't sail within about 40° of it (the wind is from the south-west).

| Boat | Where | Top speed |
|---|---|---|
| Rowing boat | the reservoir | about 2 m/s |
| Dinghy | Harlech beach | about 4 m/s |
| Motor launch | Porthmadog harbour | about 9 m/s |
| Yacht | Porthmadog harbour | about 4.5 m/s, sailing across the wind |
| Jet ski | Porthmadog harbour, Harlech beach | about 14 m/s |

### Trains and coaches

The Cambrian Coast line runs through, with real stations, platforms, shelters and signs. The
platforms are as wide as OpenStreetMap maps them, stand 0.9 m high and clear of the train's side,
and you walk up the slope at either end to stand on them.

- **Departures.** Departure boards and J show the next departures. After midnight they still show the
  evening's late trains.
- **Trains.** One from each end of the line every hour, 06:00 to 22:00. Most run to time: about a
  quarter run a few minutes late, and one in twenty is a replacement coach instead, by road.
- **Buses.** A red bus runs the coast road every hour each way, 07:00 to 21:00, calling at every stop.
  A stop is a yellow BWS / BUS sign with its name, and BUS STOP painted on the road, by each station and
  on the main road of each town and village, in the same places in every game. At a stop, E (Y on
  a controller) gets you on a standing bus or coach (£20, or free if you're broke) to the next stop,
  where you get off by the kerb. J at a stop shows its times.
- **Riding.** At a station, E (Y on a controller) boards a standing train from anywhere along either
  carriage (£20, or free if you're broke), and you get off at the next stop. Don't stand on the line.
- **The other lines.** Through Leicester: the Midland Main Line, the stopping trains to Loughborough and the Birmingham
  line, every two hours each way by the game's clock. Through Shrewsbury: the same on the Marches line, the line to
  Chester and the Cambrian Line to Newtown and Caersws. Steam trains run on the Great Central, between Loughborough
  Central and Leicester North. Avalon has a line of its own.
- **Skipping the ride.** On a train or a bus, G (X on a controller) pays £100 to be at the next stop
  now. The train or bus goes on without you.

### Aircraft

Llanbedr airfield, from its real map: runways, taxiways, aprons and hangars. Nobody walks or drives
on the airside except the staff, a fire engine and an ambulance. The other maps' airfields have their runways, taxiways
and hangars too.

| Aircraft | Size | Top speed | Takes off at | Runway needed |
|---|---|---|---|---|
| Light aircraft | 8 m, high wing | about 140 knots | about 55 knots | very little |
| Twin-jet airliner | 33 m, 34 m span | about 440 knots | about 150 knots | about 1 km |
| Tri-jet wide-body | 55 m, 50 m span | about 440 knots | about 165 knots | about 0.9 km (in about 22 seconds) |

Those top speeds are with God Mode off. Its vehicle power goes for aircraft too, and a Creative game starts with it at six
times, which takes the light aircraft past 300 knots.

There's also a **fighter jet**, the quickest thing to turn or roll, which lifts off at about 145 knots; and a **jump
jet**. U (RB) switches it between hover mode, where it rises, hangs and lands straight up and down, and jet mode, where
it flies like the others and lifts off a runway at about 115 knots.

The **military helicopter** rises, hangs and lands straight up and down, and has no gear to raise.

The **helibike** (`/spawn helibike`) is a hover bike you sit astride, ridden like a motorbike rather than flown: let go of
everything and it stops and hangs where it is. Low down it skims over the ground, hills and water. It has a minigun on
one trigger and rockets on the other; a vehicle takes about a second of bullets. Touching a wall slowly only stops it,
and you can get off from a low hover: it's set down.

The fighter, the jump jet and the helicopter carry **rockets** (as the helibike does). They go where the ring is: along the nose, or a little off it as you look about (further at a
hover). Near an aircraft that's after you, a red mark shows on it and the rocket turns after it.

G (X) raises and lowers the landing gear on the jets. Gear up there's less drag; land without it and you're down on the
belly.

- **Parked planes.** The apron has an airliner, a wide-body, a fighter, a jump jet, a military helicopter and light aircraft, as room allows,
  and more stand outside the hangars. Take one and another is wheeled out shortly.
- **The tug.** Stopped on the ground at the airfield, V (R3) calls the tug. It tows you out to the
  end of the runway and lines you up for take-off. It takes the straight way there, across the
  grass and past whatever's parked.
- **Air traffic.** Flights come and go all the time, mostly light aircraft with the odd airliner.
  One in a hundred dives on wherever you are.
- **Stalling.** Pull up too steeply or fly too slowly and the wings let go: the nose drops and you fall until you've
  speed again. More engine doesn't hold you up. The height is yours to lose.
- **Landing and crashing.** Land gently with the wings level. Flying any of it (nose, tail or a wingtip) into a
  building or the castle below its top is a crash, and so is running into a parked aircraft or a car at speed; skimming
  low over fences, walls, hedges and trees isn't. A crash leaves a burnt, broken wreck where it came down.
- **Bailing out.** E gets you out, in the air or rolling along the ground. From more than about 25 m up you've a
  parachute on: you fall free until Space (A) opens it, and it opens itself in the end, 130 m up. E again cuts it away,
  and you fall. The aircraft flies on, nose dropping, until it comes down, and goes up in a fireball.
- **Falling.** Coming down harder than about 11 m/s (a 6 m drop) hurts, and from about 30 m it
  kills. Leaving the free camera puts you exactly where it was, even in mid-air; the first time, out
  of the view the game starts on, you're put on the ground below it.

### The jetpack

B puts it on or takes it off (or God Mode, or `spawn jetpack` in the console). Hold Space to rise and steer with
W A S D; let go and you come down. It never runs out, and wearing it, Space catches you out of any fall.

### Going to Leicestershire

- Drive or fly east. It's on the same map, past Shrewsbury on the A5.
- Or go straight there: `/tp leics`, `/tp avalon` and `/tp harlech` in the console, or a double-click on the big map.
  Somewhere far off, its map loads first, which takes a few seconds.
- Your money, health, weapons and clothes are the same everywhere. A game saved in Leicestershire when it was a map of
  its own opens at the same spot on this one.
- (Before 2026-12-25 the browser had separate maps, with a flight over the clouds between them. A Switch
  with a map on its card and no server still has one region.)

### The map

M opens a large map with a key to every symbol: drugs, cash, dealers, police, pubs, weapons,
aircraft, bicycles, bus stops, trains, your car, the traffic and Dewi (a big brown footprint). Both maps show the roads, buildings,
water and railway, and Llanbedr airfield's runways, taxiways, aprons and hangars. Islands in the
lakes are drawn as land.

- **Moving it.** Drag it anywhere, and zoom from a single street out to the whole map.
- **Finding a place.** `/` searches for a town, village or street by name, with or without its accents.
- **Waypoints.** Right-click a spot (Y on a controller, for the middle of the map) to mark it: both maps draw the way
  there by road and the HUD counts down the distance. Right-click it again to clear it; it clears itself when you
  arrive.
- **Travelling by map.** Double-click a spot to go straight there: in your car if you're driving,
  or to the nearest road if you pick the sea.

## People

1,400 people walk the streets and paths of all the towns, round the castle's walls and the buildings,
not through them. Traffic drives on the left, busiest in the morning and evening rush and thin in the
small hours.

- **Talking.** C talks to whoever's beside you, outdoors or in: locals, shop workers, pub regulars,
  dealers, the police. 1 to 4 choose your reply.
- **What they say.** Locals greet you, tell you what's worth seeing, might spare a pound, and may
  take offence. Pub regulars have stories and stand rounds.
- **They notice the state you're in.** Drunk or high, you talk differently: slurring after a few
  pints, telling everyone you love them on MDMA, insisting the castle is breathing on LSD.
- **Dewi.** A big hairy man, twice anyone else's size, runs about Harlech: round the castle for a
  few minutes, then down to the beach, and back. He's on both maps as a big brown footprint. Talk
  to him (C) and it's even odds: he gives you two bags of something, or he comes for you.
- **Pubs.** There's one wherever OpenStreetMap has one, under its own name; a few have the game's (Yr Hebog, Tafarn y
  Graig, Y Llong Lwyd, Bar y Seren). C at the bar orders from ten drinks; drink makes the world
  sway and wears off at a unit an hour. On 44% of visits the barman drops a glass and the whole pub
  cheers.

## Trouble

### Weapons

Weapons come in six slots: melee, pistols, shotguns, submachine guns, rifles and explosives.

- **What you start with.** Fists and a pistol. The rest lie about the streets, marked with a red
  star on the map; walk over one to pick it up.
- **Melee.** From the real (a cricket bat, a crowbar, a kitchen knife, a fire axe, a police baton) to the ridiculous
  (a frozen leek, a giant love spoon, an inflatable daffodil, a wet fish, a slab of Blaenau slate, a stale bara brith).
- **Guns.** From a stun gun to a light machine gun, by way of the farmer's shotgun, the police's carbine and the army's
  rifle. Rifles with a telescopic sight look closer as you aim, the sniper rifle closest. A long gun's held in both hands:
  up at your shoulder as you aim, low across you as you walk. Your fingers close round whatever you're holding, the first
  one on its trigger, and the police and soldiers hold theirs the same way. There's a six-barrelled minigun, a heavy
  sniper rifle that goes through an engine block, a marksman's rifle that fires as fast as you click, and a crossbow.
- **Explosives.** A hand grenade bounces and goes off after a few seconds; a petrol bomb breaks where it lands and burns.
  The grenade launcher lobs its rounds, and the rocket launcher's fly nearly straight. All of them hurt you as well, and
  wreck any vehicle well inside the blast.
- **Homing launcher.** Point it near an aircraft or a vehicle: a ring goes round what it's locked on to, and its missile
  goes after that.
- **Flamethrower.** One long stream of flame for as long as it's held, reaching 14 metres. Whoever it touches is set
  alight, and it's the burning that hurts: about half their health if it's left to burn out, all of it in four or five
  seconds if the flames are kept on them. Going into any water puts it out, and in the water you can't be set alight. The
  same goes for you when it's another player's. A vehicle takes a few seconds of it (a tank a lot longer).
- **Proximity mine.** Throw it and walk away: it's live after a moment, and goes off when anyone, or anything driven,
  comes near. Up to eight at once.
- **Nuclear launcher.** One slow, heavy round, and no more unless you find another. Where it lands, everything within 25
  miles is gone: there's a white flash, a cloud that climbs for over a minute, and a front that goes out at a kilometre a
  second, so you see it coming. Everyone and every animal it reaches is dead and every vehicle wrecked, and none come
  back; buildings and walls are pressed to rubble, trees blown over away from the middle, and the ground is burnt black.
  Roads, railways and bridges are left standing, but nothing runs on them. It kills you too, unless God Mode's infinite
  health is on. People leave their shadows, burnt into the ground where they stood and thrown away from where it went
  off: whoever died near you, and along the pavements of every town it reached. The maps show it: the land burnt black
  out to where it's got to, with a glowing line round the edge.
  A line at the end says how many it was. How far it reaches is **Nuke radius** in the Debug menu (or
  `/debug nukemiles 5`), from a tenth of a mile to a hundred, for the next one you fire, God Mode or not. **Undo the nuke** (or `/rebuild`) brings Dewi back if he's been killed, bomb or no bomb, and puts it all back in six seconds: the
  land, the houses and trees, the street furniture, then the people and the traffic, with the wrecks and fires cleared. Otherwise it stays like that in your
  saved game, until you start a new one.
- **Ammunition.** Guns carry a magazine and spare rounds, shown as "Pistol 9/36".
- **Aiming up.** You can look nearly straight up, and shots carry over the roofs: a helicopter comes down to a gun, given
  enough rounds.
- **Aiming.** The camera sits over your right shoulder and shots go through the crosshair; hold the
  right button to aim down the sights. Each gun has its crosshair: a shotgun's ring shows how far it spreads, and fists
  have only a dot.

### The police

Witnessed crimes raise your wanted level, up to five stars (Police, on the HUD). The stars are **blue** while it's
nothing violent: theft, damage, drugs, abuse, making off. That alone never passes two. Hurt anyone, or fire a gun, and they
turn **red**, and the more violence there is the higher it goes. One shotgun blast is one crime, however many pellets hit.

| What you've done | Stars |
|---|---|
| shots, or a grenade, that hurt nobody (any number of them) | 1 |
| hit or hurt a passer-by | 1 |
| robbed a shop | 1 |
| robbed a bank or a jeweller | 2 |
| killed someone | 2 |
| hurt a police officer | 2 |
| killed a police officer, or shot down their helicopter | 3 |
| killed five police officers | 4 |
| killed armed police, a soldier or an airman, or shot down a jet | 5 |

More of the same takes you no higher than two. Killing police, armed police or soldiers is known at once, whether or not
anybody saw.

| Stars | What happens |
|---|---|
| 1 | an officer stops you: pay a £1,000 fine, or be arrested. Walk off and it's two |
| 2 | they come to arrest you, and there's no paying your way out: held for a moment and a half, you're nicked |
| 3 | they draw their pistols and shoot, with a police helicopter overhead |
| 4 | armed police in SWAT vans as well, and the road ahead of you blocked |
| 5 | the army too: soldiers in jeeps, a personnel carrier with a gun on it, a fighter and a jump jet |

Arrested, you're **BUSTED**: your weapons, what you're carrying and your jetpack are gone, and you're let out in the
nearest town.

Stay out of sight for 20 seconds and a star goes, then another, until you're clear. Behave yourself in plain sight and they
lose interest more slowly, but never below two stars: for that you have to get away. Any new crime starts it all again.

They come by road, and get out when they reach you. Their vehicles are solid; a shell or a rocket wrecks one. You can drive
the same ones yourself (`/spawn swat`, `/spawn jeep`, `/spawn apc`).

Once you're wanted, only the police (and at five stars the army) fight you on the ground: bright yellow jackets with
POLICE front and back, and a chequered cap; armed police in black. Everyone else runs, and below five stars soldiers and
airmen keep to their posts. What's in the air sees you over the roofs, but not through a building or a hill. In the air
yourself, you get two police helicopters at four stars, and two fighters and a jump jet at five. A shell or a rocket brings
one down, and so do enough bullets. Another takes its place after half a minute, if you're still wanted.

Smashing into other people's cars, walls and buildings counts too. A knock or two is let go; about half a car's
worth of damage in a minute or so (one crash at 35 mph, three at 22) and someone calls them. A driver you've hit
always does. A wall's only reported if somebody's near enough to hear it.

### People in a fight

People who see trouble run, and while you're not wanted about one in four comes at you. Knocked down, they go as ragdolls,
thrown the way the blow came, and are back on their feet elsewhere after a while. Anyone you knock
out drops some cash.

### Blood and gore

How much there is of it is **Options → Blood and gore**:

| Setting | What you see |
|---|---|
| off | None |
| low | A few specks where someone's hit |
| full (to begin with) | Blood sprays, pools under whoever's lying there, smears where they slid, and comes off your tyres for 13 m once you've driven over them. Limbs come off |
| extreme | The same, with chunks and entrails: on the ground, and on the cars they land on, which carry them off |

- **Limbs.** A shotgun within 9 m takes off the arm, leg or head it hits, and a sniper rifle does from anywhere. The heavy
  pistol, the hunting rifle and the marksman rifle take off only a head; smaller guns, nothing. An axe, a machete, a spade or
  a slab of slate takes an arm or a head.
- **Explosions.** Within about 5 m of a rocket there are only pieces; a little further out, a limb or two goes. The dead can be
  blown up again.
- **Cars.** At 40 mph a leg can come off, and from 67 mph they come apart.
- **No blood** from a stun gun, a wet fish or an inflatable daffodil.

It dries brown in three minutes and is gone in five. The code is `src/combat/gore.ts` (what's drawn), `wounds.ts` (what does it)
and `src/npc/severed.ts` (the limbs).

### Health

Your health recovers when you're left alone. At none, the game slows and drains to grey and a
word for the state you're in slams onto the screen (PLASTERED, WANKERED, SHITFACED, LEGLESS...),
with what did it beneath. You come round at the nearest hospital or health centre: Ysbyty Alltwen in
Tremadog, or the health centre on Ffordd Morfa in Harlech. The slate is wiped clean. While the screen
is up you can't move, use anything or open the pause menu; you're out of any car, train or room
where you went down, and the garage's offer is withdrawn. Coming round puts you well and not
wanted, even from a save made on that screen: close or reload the page on it and you come round at the
health centre all the same. A wrecked car you left is a burnt-out shell when you come back to it.

## Money

Survival starts you with £100. Cash lies about the streets (£1 to £100, mostly small change).

**Petrol stations.** Most have a canopy and two pumps out in front, where there's room for them. Stop by a pump in a car
or on a motorbike and it fills, about nine seconds from empty and £70 for a whole tank: drive off when you've had enough
and you pay for what you took. (`/refuel` still works anywhere.)

**Robbing a shop.** Go into a shop, café, bank or any of the others with a till, and aim a gun at whoever's behind the
counter (or swing something heavy at them, close to). They put their hands up and hand it over a bit at a time; the alarm
goes as soon as you start, and the police know. Walk off early and you keep what you've got so far. The till's empty for
twelve hours on the game's clock after, about 24 minutes.

| Where | What's in the till | Stars |
|---|---|---|
| café, shop, off-licence, takeaway, petrol station | £60 to £450 | 1 |
| supermarket, fast-cash shop | £400 to £1,500 | 1 |
| jeweller | £1,500 to £4,500 | 2 |
| bank | £4,000 to £12,000 | 2 |

## Drugs and drink

Packets lie about the streets and on the floor in about one house in three, and about one person
in thirty is a dealer (dark hoodie, grey
joggers) working a street corner. E next to a dealer buys what they sell (£10 to £50), and with no
cash they give you one free every two minutes. U chooses what to take and G takes it.

- **The effects.** Each substance has stylised effects of its kind on speed, damage, healing, aim
  and the view, and many wear off into a come-down. Doubling up or mixing costs health, and too much at once is an
overdose: you're warned when you're close, and past it you go down (heroin gets you there soonest,
cannabis slowest).
- **Your hands and feet.** What you've taken (and drunk) gets into the controls too, as the real
  things do:
  - **Ketamine:** you trip over and go down for a moment, more often running; your walking and
    steering wander; your reactions are slow; left and right swap now and then.
  - **Heroin:** your reactions are slow, and you nod off, the screen dimming and the controls going
    for a second or three, whatever you're driving or flying.
  - **LSD and mushrooms:** left and right swap for a few seconds at a time, you wander, and now and
    then you trip.
  - **Speed, cocaine and MDMA:** the shakes, on your aim and the view.
  - **Cannabis:** a little slower to react.
  - **Drink:** past a couple of pints you wander and react slowly, and well gone you fall over.
  - **Come-downs:** shaky and slow.
  - Tripping takes a little health; you can't trip in mid-jump, falling, or on a train.
- **Taking them.** You can take what you carry on foot or driving (G; X on a controller), but not at the controls of
  an aircraft, where those are its gear and a jump jet's mode.
- **Sanity.** Drugs are what run it down: a dose lifts it, but once it wears off the come-down and then the craving for
  more take off more than it gave, for a minute or two after cannabis and four after heroin or LSD, and longer the more
  you've had. Clean again, it climbs slowly back. Low sanity sways, greys and shakes the view, and at none you black out and
  come round nearby. It never runs down while you're flying an aircraft. A big earthquake shakes it too.
- **The law.** Taking anything where the police can see is a crime.

## The reservoir

The reservoir is private: nobody else (walkers, police, traffic) goes on its land. You hold the
key to its gate. E at the gate unlocks it, opens it, shuts it and locks it, in turn, and you can only
cross onto or off the land through the open gate (Y on the Switch). Walk off with the gate open or
unlocked and you're reminded once.

## God Mode and the console

God Mode, in the pause menu, bends the rules while it's switched on. It's kept between visits. Its
quick actions come first, at the top: the spawns, every weapon, five of everything, full health,
£1,000, sobering up, mending the car and starting a disaster.
- **Rules you can switch off.** Infinite health, sanity, money, ammo or nitrous, rapid fire, indestructible vehicles (cars, bikes
  and aircraft: they bump down, stop at a wall, sit on a roof and float, and never wreck), and the
  wanted level held at any number of stars. Infinite health is on to start with, and `god on` in the
  console turns it on: then nothing hurts you at all, not a fall, a train or a burning car.
- **What you can tune.** The speed of time, walking speed, the free camera's speed, vehicle power, traffic, fixed
  weather and the time of day.
- **What it can hand you.** Every weapon, five of every substance (or five of one you choose), full
  health, £1,000, a repaired car, and teleporting to any town, station or pub.
- **Spawning.** A car, a bicycle, a BMX, any of the aircraft, the helibike or the jetpack. `/spawn` in the console has the
  rest.

The chat (T, or `/` to start a command) does much of the same from the keyboard. See
[controls.md](controls.md#chat-and-commands).

## Graphics

There are two renderers, Classic and **ERYRI**, under Video Settings. ERYRI has finer ground, trees and grass, and is slower
([eryri.md](eryri.md)). The desktop game starts on ERYRI, held to 30 frames a second unless you say otherwise; the web game
and the Switch start on Classic.

The web game's settings have five presets as well: ultra low, low, medium, high and ultra. The desktop game's are fewer:
the renderer, its frame rate limit, grass, clouds and texture quality, how far things are drawn, and adaptive resolution.

- **What things are made of.** In both renderers platforms have paving, edges and white lines, the track has
  sleepers, chairs and ballast, and walls, fences and hedges are stone, timber and leaf. In ERYRI trees and bushes
  have leaves and bark as well; Classic's keep their simple shapes.
- **Every setting on its own** (the web game). Render resolution, render distance, shadows, anti-aliasing, the
  night glow, sky lighting, how many buildings show their rooms, surfaces (plain, made-up detail or
  photographed) and tree detail.
- **Presets.** Change any setting and the preset becomes custom; all settings are kept.
- **Starting preset.** A console (Edge on Xbox) or a phone starts on ultra low, and a tablet on low;
  otherwise 2 GB of memory or less starts on ultra low and 4 GB on low.
- **Out of memory.** If the graphics run out of memory, the game drops to the next lighter preset by
  itself.

## Sound

You hear the place: the wind, louder in a storm and on the tops, the rain, and the sea as you near the shore; birds by
day, owls by night, gulls on the coast and sheep in the fields. Your footsteps change
with the ground. Cars rev and change gear, tyres hiss, skid and crunch on the rough, and traffic, trains, buses and
aircraft get louder as they come near and drop in pitch as they pass. Guns, blows, crashes and explosions come from where
they happen, late if they're far away, and everything's muffled from indoors. H sounds your horn.

Options has the volume, a separate one for the weather and wildlife, and whether you still hear the game with another
window in front (off to begin with). In a browser there's no sound until you first press a key, click or tap.

## Language

Options → Language · Iaith switches the interface between English and Welsh (Cymraeg): the menus,
the HUD, the map and its key, the hints, the clock panel and the going-down screen. The game reloads
to redraw everything, and the choice is kept. People's dialogue and passing messages are in English
for now.

## Creative, Survival and saving

New Game offers two ways to play:

- **Creative:** starts in Gogledd Cymru or Leicestershire with God Mode on: infinite health, money and ammunition,
  fast, indestructible vehicles and endless nitrous. Avalon's on the list too, where you have it.
- **Survival:** starts in Leicestershire with God Mode off and £100 (on Avalon, if that's the only one of the two you have).

The game saves itself every couple of seconds, so closing it puts you back where you were. Save Game keeps a copy that
the autosave won't touch, and Load Game goes back to one. A save covers every region. The browser keeps saves in its own
storage, the desktop app in your app folder, and the Switch on the SD card, all in the same format.

## Playing with others

A game that came from someone's [server](../server/README.md), or has a `server.txt` from them beside it, puts you in the
same world as everyone else on that server, whatever each is playing on: Windows, a Mac, Linux, a Switch or a
browser. There's nothing to press: you see them where they are, dressed as they are, walking, swimming, driving, riding
and flying, with their name over their head and on the maps. The chat says who comes and goes. **T** talks to everyone;
`/msg NAME` and something to say tells only them; `/who` says who's on, `/name NAME` changes what you're called, and
`/tp NAME` goes to someone. **Tab**, held, lists everyone: how far off, how many they've killed and how often they've died. (On a
controller: hold LB, then D-pad up, to chat; LB and D-pad down, held, for the list. On the Switch, LB is L.)

When a shot, a blast or your flamethrower lands on someone, four short strokes show round the crosshair, with a tick:
white if it hurt them, red if it killed them, gold if nothing can (they have God Mode's infinite health).

It doesn't stop for anyone's menu: with yours up, or the large map open, you're still there. What you were driving rolls on
with nobody at the controls, you still fall, and you can still be hurt; the game shows behind the menu, which goes away if
you're killed. (On your own, with no server, the menu stops everything.)

It's one world. Your health, sanity, money, weapons, packets, wanted level and garage are your own; the rest is the same
for everyone:

- **The time and the weather**: whoever's there first brings theirs, and anyone who changes it changes it for all.
- **People, traffic and the police**: the same ones, in the same places, for players near each other. Whoever's done
  something to one, it's done for everyone. The police after one player are seen, and can be shot, by the others.
- **Each other**: you can shoot, blow up and run over other players, and take their vehicles, parked or from under them.
- **Damage**: a nuclear bomb, the buildings an earthquake brings down and the cracks it opens, fires, broken windows,
  lampposts, bins and trees, and wrecks. Whoever comes later finds it as it was left. God Mode's `/rebuild` puts back
  what a bomb did, for everyone.
- **What's lying about**: a packet, weapon or note that's picked up is gone, a till that's been robbed is empty, and a
  bike, boat, aircraft or parked police car that's taken is gone from there and is wherever it was left.

Joining a world others are in, you leave your own saved game's bombs and time of day behind and take theirs. The server
forgets what's happened ten minutes after the last player's gone. What's still each game's own: planes flying in and out
of the airports, people inside shops, and trains and buses to within a few seconds. Someone on a train or a bus, or in
the free camera, isn't seen until they're off it. A player in God Mode with infinite health can't be hurt.

## Loading

While the world loads, the splash screen shows a bar and a line about what's going on round here
(nipping to the shop, filling up in Porthmadog because Harlech's fuel is daylight robbery, and the
like), in English or Welsh.
