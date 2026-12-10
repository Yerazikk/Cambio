# The rules of Cambio

This is the rule book this implementation plays by. Where the README describes
how the thing is built, this describes what the game *is* — it is the reference
the engine, the tests and the in-game help screen all agree with.

## The aim

End the round with the fewest points. You are dealt four cards face down, you
may study two of them before play starts, and after that remembering what you
hold is your problem: the server shows a peeked card once and never again.

A round ends two ways and no others: somebody **calls Cambio**, or somebody
reaches for a card and the **deck has nothing left in it**. Either way the
table gets a few seconds to slap before the hands go over — see
[Last call](#last-call).

## Scoring

| Card | Points |
| --- | --- |
| Ace | 1 |
| 2–10 | Face value |
| Jack, Queen | 10 |
| Black King | 10 |
| Red King | **-1** |
| Joker | 0 |

A black king costs what a jack, a queen or a ten costs. The split that matters
is the one between the two colours of king, and pricing the black one above
every other card in the deck turned drawing it into a round lost rather than a
hand to be played out of.

A pack is 54 cards. The host picks one to four packs before the round
starts; more packs means more of every rank in play, so slaps come up far more
often and the deck runs down more slowly.

A table of up to four plays with **one pack**, and a table of five or more with
**two**. That is a default rather than a rule - it follows the table as players
sit down and stand up, and the host may set any count they like instead, which
then stays put. One pack is the game at four: the deal leaves a long deck to
draw down and ranks scarce enough that a slap is something you spot. A fifth
seat takes more off the deck at the deal and more off it per lap, and the
round is over before it has been played.

**The deck is dealt once and never comes back.** The discard pile is not
shuffled back into it, so every turn spent drawing is a turn off the round's
length, and running the deck dry is one of the two things that ends a round.
The other is a Cambio call.

## The deal

Four cards each, face down, two by two. A hand is laid out in columns of two,
so it reads

```
  1  3
  2  4
```

and the bottom row — **2 and 4**, the two nearest you — is the row you may
study before the first turn. The same two positions for every player, so the
opening is the same deal for everyone.

Four cards each, unless somebody asked for more: see
[Extra cards](#extra-cards).

**How many you study is each player's own choice**, set in the lobby beside
their name and running from **none to the whole hand**. Two is the default and
what the game is balanced around; the two ends of the range are the point of
the control. Start on none and you play the round blind from the first turn;
start on your whole hand and you begin knowing every card you hold. Either way
the slots are fixed rather than chosen — the bottom row first, then the top row
from the left — so a study is always the cards nearest you, and nobody gets to
pick which of their unknowns to learn.

You cannot hit **Ready** until you have looked at all of the ones you asked
for. They are not an optional extra, they are the hand you play from, and a
player who skipped them had thrown the round away before the first turn. A
player who set their study to none has nothing to look at and is ready at once.

Both cards **stay face up until the whole table has hit Ready**. There is no
timer on them: they are what you play the round from, and a clock there only
punished whoever was slowest to find the table. The moment the last player is
ready they all go down at once, and from then on remembering them is your job.

**Who opens is drawn at the deal**, not handed to whoever made the table.
Opening is worth something — you act on a table nobody has touched, and you can
call Cambio before anyone has improved a hand — so it goes to a random seat
each round.

## A turn

Each turn has a clock on it, and **every move you make puts fifteen seconds
back on it**. A turn is not one decision but a chain of them — draw, decide
what to do with it, play out whatever power that fired — and running all of
those off a single budget punishes the turns with the most to think about. The
clock is there to move along a seat nobody is sitting in; somebody who is
plainly playing is not that seat.

On your turn, either:

- **Draw from the deck.** Then swap it into your hand — the card it displaces
  goes face up on the discard pile — or discard it outright. Discarding a card
  drawn from the deck triggers its power.
- **Take the discard top.** It must go into your hand, and it grants no power:
  it was face up, so the whole table already knows what you took. With no
  cards left in your hand there is nothing to swap it against, so this one is
  closed to you and the deck is the move.
- **Call Cambio.** See below.

### Powers

A power fires only when the card was drawn from the deck and then discarded.

**A power you trigger is a power you use.** Discarding a seven from the deck is
a decision, and the look that follows is its consequence — you do not get to
take the discard and leave the power on the table. A jack must swap.

| Card | Power |
| --- | --- |
| 7, 8 | Look at one of your own cards |
| 9, 10 | Look at one of another player's cards |
| J, Q | Swap any two cards on the table — two of yours, two of theirs, or one of each |
| K | Look at any two cards, then choose whether to swap them |

### The king

A king names **two** cards anywhere on the table, is shown **both at once**,
and only then is asked whether to trade them. Swap, or keep both — either
answer ends the turn.

The order matters. Looking at one card and having to commit before seeing the
other was never the bargain: the whole value of a king is that it gets to
compare, and comparing means both faces up at the same moment.

**Both cards stay face up until you answer.** Every other peek is a glance on a
short clock that you have to remember afterwards; a king's look is the input to
a question it is still being asked, so it has no clock of its own and the two
cards only go back over once you have swapped or kept them. The turn clock
still runs, and if that runs out the turn ends and they go down with it.

A king is therefore the one power whose "keep both" is not a decline. Deciding
*is* the power, so the choice is offered at every table, whatever the host has
set Powers to below.

Everyone sees *which* card you looked at and *which* two you swapped. Nobody
but you sees a face you were not entitled to.

#### Optional powers

The host may turn this off in the lobby, before the round. Set **Powers** to
*Optional* and a power becomes an offer: decline it and the turn simply ends.
It is the same game otherwise, and the rule book on the table says whichever
one you are playing. The king is unaffected either way — keeping both cards is
an answer to its question rather than a refusal to answer it.

The one exception in either case is the turn clock. A seat nobody is sitting in
would hold the table for the rest of the round, so when the clock runs out on
an unresolved power the server ends the turn — that is the clock unsticking the
table, not a player declining.

## Slapping

At any time, if a card in any hand matches the **rank** of the discard top, you
can slap it. Suit does not matter; a joker matches only a joker.

- Slap **your own** card and it goes on the discard pile, face up for the whole
  table to see.
- Slap **someone else's** and theirs goes on the pile, but you owe them one of
  yours — you choose which, and play stops until you hand it over. It goes into
  the hole you just made in their hand.
- Slap the **wrong rank** and you take a penalty card off the deck, face down,
  on the end of your hand. You do not get to see what you were given.
- Empty your hand and you have the best hand at the table — there is nothing
  left in it to score against you — but the round does not stop and you are
  not out of it; see [An empty hand keeps playing](#an-empty-hand-keeps-playing).

**Every slap turns its card face up for the whole table**, right or wrong. A
slap is a card being flipped in front of everybody, so everybody reads it. A
wrong slap puts the card back in the hand it came from, but it cannot put the
secret back — which is usually a steeper price than the penalty card.

### A slapped card closes the pile

A card that reached the discard pile by being *slapped* is not itself a slap
target. The slap answered the card underneath it, and what it puts down settles
the matter: two players cannot pile onto the same spot one after the other.
Play any card over it and the pile is live again at once.

The host can turn this off in the lobby (**Slapping: Chained**), and then a ten
slapped onto a ten can be slapped onto in turn.

### A hand never closes up

A card that leaves a hand leaves a **hole** where it was, and the hole stays
for the rest of the round. Slap your card 1 away and your card 2 is still your
card 2.

This is not decoration. Cambio is a memory game, and sliding the rest of a hand
down to fill a gap would move every card its owner had committed to memory —
punishing them for something that happened to a different card. Penalties grow
the hand off the end for the same reason, rather than filling a hole in.

### An empty hand keeps playing

**Running out of cards does not end the round and does not end your turn.** You
hold the best hand there is, and you hold it until Cambio is called or the deck
runs dry — which means you sit through the rest of the round like everybody
else, and so do the risks.

Your turn comes round as normal:

- **Draw from the deck**, then discard it — there is nothing to swap it into —
  and play out whatever power that fires. Peeking at your own card is the one
  power with nothing to point at, and the server passes over it rather than
  leaving your turn waiting on a look you cannot take. Every other power works:
  a nine still reads an opponent, a jack and a king still trade other people's
  cards around.
- **Taking the discard top** is closed to you, for want of anywhere to put it.
- **Calling Cambio** is yours to call like anyone's, and on nothing it is as
  safe a call as the game has.

And you can still slap — the whole reason to be in the round. Slap a wrong rank
and the penalty card lands on the end of your hand, which puts you back in with
one card to lose again.

Slap **someone else's** card correctly and theirs goes on the pile as usual,
but you have nothing to hand them in its place — so **the top of the deck pays
instead**, face down into the hole the slap just made. Neither of you sees what
it is. That keeps the slap honest: a player with no cards is the one player a
debt could not touch, and without it an empty hand would be the best place in
the round to slap from.

**Your own partner is the exception.** With nothing in your hand you cannot
slap a player you are totalled with — the two of you are one side, so it would
be a way to shed your own side's points for nothing. The slap is waved away
and costs nothing, the same as slapping at a sealed pile, and the card is not
turned over. Pick up a card and you may slap them like anybody else.

### The slap stops the table

Slapping is not something that happens alongside the game. It interrupts it.

**The moment you slap, the table stops and waits for you to turn a card over.**
Nobody draws, nobody plays a power, nobody calls Cambio. The clock on the turn
you interrupted is held exactly where it was and handed back afterwards, so
nobody loses their turn to somebody else's slap.

**There is no clock on naming the card.** The table waits. Slapping is already
the most frantic moment in the game, and a timer on top of it was costing
people cards for being half a second slow on a gesture they had committed to
the instant they pressed the button.

The one way out of the pause that is not naming a card is the slapper
*leaving*: a slap whose owner drops is given up, and the table goes on. That is
a disconnection being handled, not a clock.

There are two ways to make a slap, and they are the same slap:

- Press **SLAP**, which claims the table, and then click the card. Two steps,
  and the game is stopped for the second one.
- Press a **number key** for one of your own cards, which claims and names in
  one stroke. The table still stops — for no time at all, because the card is
  already named.

There is no backing out. Pressing SLAP is the slap.

### Slapping at the same moment as someone else

Two people going for the same card is a queue, not a duel. **A faster slap does
not cancel a slower one — it only goes first.**

1. Every slap made in the same instant is put in order, earliest first.
2. The first slap in the queue is played out. The table stays stopped until it
   is: that player turns their card over while everyone else waits.
3. **If it was right, the queue stops.** Everyone behind it keeps their card and
   pays nothing — they are never even asked to turn one over. Being second
   costs you nothing at all.
4. **If it was wrong**, the slapper takes their penalty card and the table
   turns to the next slap in the queue, which now has to be answered the same
   way: that player turns a card over, and everyone waits again. Then the
   third, and so on, until one of them is right or the queue runs out.

Somebody slapping while you hold the table does not jump you — it joins the
back of your queue. Whether they ever have to turn a card over depends entirely
on whether you got yours right.

So slapping just after someone else is never punished for being late. It is
only ever a bet that the player ahead of you got it wrong — and if they did,
your slap still stands.

A wrong slap discards nothing, so the discard top does not change and the slap
behind it is judged against exactly the same card. A right slap *does* change
the top, which is the other reason the queue stops there.

One slap per player per queue: a double-tap counts once, so a slip of the
finger costs one card, not two.

## Last call

**No round ends on the move that ended it.** Whether it was the last turn after
a Cambio call or a draw against an empty deck, the move is played out in full
and then the table stops with the cards still down.

For a few seconds after that, the only legal move is a slap. That window exists
because the move that ends a round is the one most worth slapping — the rank
that just landed on the pile is still sitting there, and settling in the same
breath took it away from everyone. Slap in it and it counts, debts and all.

Then every hand goes face up **on the table** and stays there until the host
ends the game. The scoreboard comes after that, not instead of it: the one look
at the hands everybody spent the round guessing at is worth more than getting to
the numbers half a second sooner.

### How the order is decided

Slapping is the only part of the game where latency could decide the outcome,
so it is not first-packet-wins. The server probes each client with a nonce and
times the echo itself — the client never reports a clock, so there is nothing
to misreport. When the first slap lands, a 200ms window opens; every slap
arriving inside it joins the same queue, ordered by the earliest
`arrival − rtt / 2`:

```
first slap arrives -> open 200ms window

  Ana   arrival 1000ms  rtt 40ms  -> 980    2nd in the queue
  Bo    arrival 1010ms  rtt 90ms  -> 965    1st in the queue
  Cy    arrival 1180ms  rtt 30ms  -> 1165   3rd in the queue
```

Bo's packet landed later but Bo hit the table first. Ties break on raw arrival
and then on player id, so the order never depends on map iteration order and
every client is told the same thing. Compensation is capped at 150ms, so an
extreme round trip cannot buy an arbitrary head start.

## Leaving, and coming back

**A seat in a round is yours until the round ends.** There is no timer on it.
Close the tab, lose signal, hit Leave by mistake — the seat waits, the turn
order steps over the empty chair, and you walk back into it whenever you
manage to get back.

Getting back takes the table code and the name you were playing under; the
session you had is used first if the tab still has it, and the name is what
works after clearing storage or picking up a different device. A seat somebody
is still sitting in is never handed over, so this cannot be used to take one.

Losing a game to a flaky connection is the worst thing this can do to someone,
so it does not do it. The host can still remove a player who is plainly not
coming back, and a lobby seat — cheap to give up, cheap to retake — is cleared
a couple of minutes after its player drops.

**Play again** takes the whole table back to its lobby rather than straight
into another deal, and any player may press it. Between rounds is when a table
changes its mind — another pack, a different back, somebody joining or going —
and it is where a player who dropped last round is picked back up.

## Calling Cambio

Instead of drawing, call Cambio. Everyone else takes one final turn, then every
hand is revealed and scored.

- Lowest total wins.
- **Calling costs you nothing.** Your score is the hand you are holding and
  nothing else, whether the call came off or not — a caller sitting on a ten
  finishes the round on ten.
- What the call is worth is the **tiebreak**: the caller wins ties, because
  taking the risk is what earns it. Call without the lowest hand and you
  forfeit that, and a tie settles by seat order like anybody else's.

Being wrong is its own answer. A caller who was not lowest has ended the round
holding a hand that loses, which is the price of calling badly — charging them
on top of it only punished the one move that makes a round end.

Slapping stays live through the final turns.

## Extra cards

**Each player may ask to be dealt more than four**, up to four extra, and they
ask for themselves in the lobby — not the host on their behalf. Everyone can
see who took how many before the deal; the lobby prints it beside the name and
the hand is plainly wider on the felt.

It is a handicap and nothing else. More cards is strictly worse:

- More points to shed, and more places to remember them in.
- **The study does not grow with them on its own.** It stays at two unless that
  player also moves it, so an eight-card hand opens as six unknowns where a
  four-card hand opens as two. The study is its own setting and it can go up to
  the whole hand — but it is a second decision, taken separately, and a player
  who takes the extra cards without touching it is simply playing six unknowns.
- The extras come off the same deck everybody draws from, so asking for them
  shortens the round for the whole table.

That last one has a floor: the deal has to leave a turn each behind it, so a
table cannot ask for more cards than the packs hold. Ask for one too many and
you are told at the moment you ask; the host can add a deck instead.

It is there so a table of uneven players can even itself up without
house-ruling the scoring — the stronger player takes six and the round is
still the ordinary round.

## Teams

A table may play as sides. In the lobby each player picks a letter — **A** to
**D** — or stays solo, and every player picks their own: the lobby prints the
letter each seat holds, so joining somebody is tapping theirs.

Nothing inside a round changes. You hold your own cards, you slap for
yourself, and you call Cambio for yourself. What changes is the count at the
end:

- The hands on a letter are **added together**, and the lowest total takes the
  round.
- A player on no letter is a side of one, which is why a table that picks no
  teams needs no special case: it is every player as their own side, and that
  is the ordinary game.
- A letter only one player holds is not a team either — it would score exactly
  as that player does alone.
- Ties go to the caller's side, exactly as they go to a caller playing alone.
- **Calling Cambio is still a bet on your own hand.** A caller who was not
  lowest at the table forfeits the tiebreak for their whole side, whether or
  not their partner's hand saved it.

The sides are kept between rounds, so a table that picked partners can play
another hand as them without picking again.

## The controls

| Key | What it does |
| --- | --- |
| `S` | Slap — stops the table, then click any card on it to name yours |
| `1`–`4` | Slap your own card in that position outright, with no arming click |
| `Esc` | Cancel slapping, or a half-made choice |
| `I` | Open and close this help |

Arming disarms itself after a few seconds, so a stray later click cannot slap
by accident.
