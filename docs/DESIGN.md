# How Cambio is drawn

Why the table looks and behaves the way it does. The rules themselves are in
[`RULES.md`](RULES.md); the engine and the protocol are in
[`ARCHITECTURE.md`](ARCHITECTURE.md).

## The table

You are looking down at one table from above. Everyone has a seat on its rim,
spaced evenly round it - four players make a square, five a pentagon, eight an
octagon - and the seats keep the order the players are listed in, so the person
who plays after you is on your left and play runs clockwise. You are always at
the bottom, facing your own hand, which means every player learns the same
layout and the same place to look for their own cards.

Your hand sits above the card you have temporarily drawn, and everyone else's
drawn card sits beside theirs, out towards the middle of the felt. That is both
where you would put a card down at a real table and the one direction a seat
can grow without crowding its neighbour.

### How it is drawn

The table wears the Yass kit (Natural OS 3.0). Ink carries every decision, the
accent only ever marks what is live, ember says "needs you" and leaf says
"working", and all of it stands on a soft ground with a bloom in two corners.
Nothing you can touch has an outline - it has a veil fill and a capsule edge -
and nothing has a corner under 24. The type is Inter at 500, 300 for the one
big thing on a screen, 400 for running text; there is no bold anywhere.

So the only coloured things on the table are the cards themselves, which are
printed objects and keep their own white and their own red, and the three marks
that mean something: the accent for a card that is live and yours to click, ink
for one you have chosen - chosen is never a colour - and ember for a slap or a
penalty. Whose turn it is, and who won the round, are said the kit's way: one
row is lit at a time, and it is the brightest thing on the screen.

| The same table, the same moment, both lights |
| --- |
| ![The table in the light theme](images/table.png) |
| ![The same table in the dark theme: the ground goes black, the cards keep their paper](images/table-dark.png) |

**Changing the theme is three words.** `client/src/theme.css` is the only file
in the client with a colour in it, and `client/index.html` picks from it:

```html
<html lang="en" data-tint="moss" data-ground="sheet" data-mode="auto">
```

`data-tint` is the colourway - `moss`, `blue`, `gold`, `violet`, `rose`, `sea`
or `slate` - and `data-ground` is the surface the page stands on: `sheet`,
`air` or `cool`. A colourway is six hex values; everything else on the page,
from the ground ramp to every shadow, is worked out from those six, so a new
theme is a seven-line block in part 1 of that file.

`data-mode` is which light the page is under - `auto`, `light` or `dark` - and
it is the one of the three a player gets an opinion about, because it is about
the room they are sitting in rather than about the game. `auto` follows the
device and goes on following it, so a phone that turns itself dark at sunset
turns the table with it mid-round; the pip beside the rule book is a player's
own answer, and once given it outranks both. The dark theme is not a second
palette. It is the same six colours of whichever colourway is in force under a
light that comes up out of the page instead of down onto it, which is why there
is not one new hex value in part 4 and why all seven colourways have a dark one
without being asked.

What does not turn round after dark is anything printed: a playing card keeps
its paper, its red and its hairlines at midnight, ember and leaf go on meaning
"needs you" and "working" in the same two colours, and the lit row is still the
brightest thing on the screen - which makes it the one pale surface on a dark
page, so the words on it are the only ones in the interface that do not follow
the theme.

A card is an object with two sides rather than two pieces of markup. Face up or
face down is one class on its frame, and inside the frame the two faces sit back
to back on a plane that turns, so every reveal in the game is the same
half-second flip: your own study, a seven, a nine played across the table, every
hand at the final show. The gestures move the frame and the flip turns the plane
inside it, which is what lets both run at once - the player who plays a seven
watches their own card lift off the table and turn over in one movement, and
everyone else watches the same lift with the card staying face down.

A fresh hand is dealt the way it would be dealt: out of the middle, a card at a
time, round the ring in turn order. It is the clearest statement the screen can
make about who is playing and in what order, and it is made once, before anyone
has looked at anything.

### What everyone can see

Cambio is played face down, which could make it opaque - someone across the
table does something, and all you get is a new discard. So every move is
broadcast in public terms and animates on every screen at the same moment:

| You see | Because at a real table |
| --- | --- |
| A card lift and tip as someone looks at it | You watch them pick it up |
| Both ends of a swap flip and settle | You watch the two cards cross |
| A drawn card appear at a player's seat | You watch it leave the pile |
| The face of a card taken off the discard | It was face up on the way out |
| The slapped card shake, red | Someone slapped the table |

What is never sent is the face of a card the viewer has not earned. The server
announces the gesture and the slots it landed on - `{ kind, byId, slots }` - and
nothing else, so you can see exactly which of someone's cards they just looked
at and still have no idea what it was. Remembering it is their problem, and
remembering that they looked is yours. A running log in the corner of the felt
names the last few moves in words, for the half-second after one lands.

When the round ends every hand goes over at once and stays on the table, and
the scoreboard after it says what each one was worth and who took the round.

![The scoreboard: four players ranked by hand total, the winner's row lit, with the Cambio caller marked](images/scoreboard.png)

The rule book is on the table too, behind the pip in the corner: the same rules
as [`RULES.md`](RULES.md), over a blur of the game you are in the middle of.

![The in-game rule book open over a blurred table, listing the powers and the points](images/rules-help.png)

## The lobby

**Who sets what.** The lobby is two screens, not one screen with half of it
greyed out. Decks, powers, slapping, fun mode and the card back are the host's,
and they are on the host's screen alone. A player keeps what is theirs - their
team, their extra cards, their study, and the name they play under - and reads
the rest as four plain lines under "Game rules": decks, powers, slapping and
fun. The back needs no line, because it is printed on every card they are about
to hold. A control nobody at that screen can move is the interface asking a
question it will not take an answer to, so there are none.

**Names.** Click your own name on the list to change it, up to the moment the
cards go out. Nobody else's is yours to touch, and a name somebody at the table
already answers to is refused - a seat is reclaimed by name, so two players
under one name is a seat that cannot be got back into. Lobby only, for the same
reason: the table log and every seat refer to a player by name, and a rename
mid-round would rewrite the record of who did what while it was being written.

