import { afterEach, describe, expect, it } from "vitest";
import {
  CARDS_PER_DECK,
  CARD_BACKS,
  DEFAULT_BACK,
  HAND_SIZE,
  INITIAL_PEEKS,
  MAX_EXTRA_CARDS,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
} from "@cambio/shared";
import { harness, startGame, type Harness } from "./harness.js";

let h: Harness;
afterEach(async () => {
  await h?.close();
});

describe("creating and joining a table", () => {
  it("hands the creator a room code, a player id, and a session token", async () => {
    h = await harness();
    const host = await h.connect();
    host.send({ t: "room.create", name: "Ana" });
    const hello = await host.next("hello");

    expect(hello.code).toMatch(/^[A-Z2-9]{4}$/);
    expect(hello.playerId).toBeTruthy();
    expect(hello.token).toBeTruthy();
  });

  it("uses a code alphabet with no ambiguous characters", async () => {
    h = await harness();
    for (let i = 0; i < 12; i++) {
      const client = await h.connect();
      client.send({ t: "room.create", name: `P${i}` });
      const hello = await client.next("hello");
      // O/0 and I/1 are excluded so a code can be read aloud.
      expect(hello.code).not.toMatch(/[O0I1]/);
    }
  });

  it("shows every player to everyone at the table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy"]);

    for (const client of clients) {
      const view = await client.waitForState((v) => v.players.length === 3);
      expect(view.players.map((p) => p.name)).toEqual(["Ana", "Bo", "Cy"]);
      expect(view.phase).toBe("lobby");
    }
  });

  it("makes the creator the host and nobody else", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[1]!.waitForState((v) => v.players.length === 2);

    expect(view.players.filter((p) => p.isHost).map((p) => p.name)).toEqual(["Ana"]);
  });

  it("tells each player which seat is theirs", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    const anaView = await clients[0]!.waitForState((v) => v.players.length === 2);
    const boView = await clients[1]!.waitForState((v) => v.players.length === 2);
    expect(anaView.you).toBe(clients[0]!.playerId);
    expect(boView.you).toBe(clients[1]!.playerId);
    expect(anaView.you).not.toBe(boView.you);
  });

  it("accepts a lowercase room code", async () => {
    h = await harness();
    const { code } = await h.table(["Ana"]);

    const bo = await h.connect();
    bo.send({ t: "room.join", code: code.toLowerCase(), name: "Bo" });
    await bo.next("hello");
    expect(bo.code).toBe(code);
  });

  it("rejects an unknown room code", async () => {
    h = await harness();
    const client = await h.connect();
    client.send({ t: "room.join", code: "ZZZZZZ", name: "Ana" });

    const error = await client.next("error");
    expect(error.code).toBe("roomNotFound");
  });

  it("rejects a duplicate name at the same table", async () => {
    h = await harness();
    const { code } = await h.table(["Ana"]);

    const impostor = await h.connect();
    impostor.send({ t: "room.join", code, name: "ana" });
    const error = await impostor.next("error");
    expect(error.code).toBe("nameTaken");
  });

  it("rejects a join once the table is full", async () => {
    h = await harness();
    const names = Array.from({ length: MAX_PLAYERS }, (_, i) => `P${i}`);
    const { code } = await h.table(names);

    const extra = await h.connect();
    extra.send({ t: "room.join", code, name: "Latecomer" });
    const error = await extra.next("error");
    expect(error.code).toBe("roomFull");
  });

  it("rejects a join once the game has started", async () => {
    h = await harness();
    const { clients, code } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    const latecomer = await h.connect();
    latecomer.send({ t: "room.join", code, name: "Cy" });
    const error = await latecomer.next("error");
    expect(error.code).toBe("gameAlreadyStarted");
  });

  it("gives one connection exactly one seat", async () => {
    // The old server minted a second player id here and orphaned the first.
    h = await harness();
    const host = await h.connect();
    host.send({ t: "room.create", name: "Ana" });
    await host.next("hello");

    host.send({ t: "room.create", name: "Ana Again" });
    const error = await host.next("error");
    expect(error.code).toBe("illegalAction");

    const view = await host.waitForState(() => true);
    expect(view.players).toHaveLength(1);
  });

  it("answers a malformed message with an error rather than dropping the socket", async () => {
    h = await harness();
    const client = await h.connect();
    client.send({ t: "nonsense" } as never);

    const error = await client.next("error");
    expect(error.code).toBe("malformed");
  });
});

describe("starting the game", () => {
  it("deals every player a hand and seeds the discard pile", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });

    const view = await clients[0]!.waitForState((v) => v.phase === "study");
    expect(view.players.every((p) => p.slots.length === 4)).toBe(true);
    expect(view.discardTop).not.toBeNull(); // a slap is legal from move one
    expect(view.deckCount).toBe(54 - 2 * 4 - 1);
  });

  it("only lets the host start", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[1]!.send({ t: "lobby.start" });

    const error = await clients[1]!.next("error");
    expect(error.code).toBe("notHost");
  });

  it("refuses to start a one-player table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana"]);
    clients[0]!.send({ t: "lobby.start" });

    const error = await clients[0]!.next("error");
    expect(error.code).toBe("notEnoughPlayers");
  });

  it("lets each player study the configured number of their own cards", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });
    await clients[0]!.waitForState((v) => v.phase === "study");

    // The studiable cards are the bottom row - slots 1 and 3, labelled 2 and
            // 4 on screen - which are the two nearest the player.
    clients[0]!.act({ a: "initialPeek", slot: 1 });
    const first = await clients[0]!.next("card.revealed");
    expect(first.ownerId).toBe(clients[0]!.playerId);

    clients[0]!.act({ a: "initialPeek", slot: 3 });
    await clients[0]!.next("card.revealed");

    clients[0]!.act({ a: "initialPeek", slot: 1 });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });

  it("plays with one pack unless the host says otherwise", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[1]!.waitForState((v) => v.players.length === 2);
    expect(view.decks).toBe(1);
  });

  /*
   * One pack is the game up to four players; past that the deal takes too much
   * of it and the round is over too soon, so a bigger table starts on two.
   * This is a default and not a rule - it follows the table while nobody has
   * chosen, and stops the moment somebody does.
   */
  it("starts a fifth player's table on two packs", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy", "Di"]);
    const four = await clients[0]!.waitForState((v) => v.players.length === 4);
    expect(four.decks).toBe(1);

    const fifth = await h.connect();
    fifth.send({ t: "room.join", code: four.code, name: "Ed" });
    await fifth.next("hello");

    for (const client of [...clients, fifth]) {
      const view = await client.waitForState((v) => v.players.length === 5);
      expect(view.decks).toBe(2);
    }
  });

  it("puts the packs back when the table empties below five", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy", "Di", "Ed"]);
    await clients[0]!.waitForState((v) => v.decks === 2);

    clients[0]!.send({ t: "lobby.kick", playerId: clients[4]!.playerId });

    const view = await clients[0]!.waitForState((v) => v.players.length === 4);
    expect(view.decks).toBe(1);
  });

  it("leaves a host's own pack count alone however the table fills up", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const two = await clients[0]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 4 });
    await clients[0]!.waitForState((v) => v.decks === 4);

    for (const name of ["Cy", "Di", "Ed"]) {
      const joiner = await h.connect();
      joiner.send({ t: "room.join", code: two.code, name });
      await joiner.next("hello");
    }

    // Five at the table, which the default would put on two - but the host
    // picked four, and a default does not argue with a choice.
    const view = await clients[0]!.waitForState((v) => v.players.length === 5);
    expect(view.decks).toBe(4);
  });

  it("lets the host choose the number of packs, and shows it to everyone", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 3 });

    for (const client of clients) {
      const view = await client.waitForState((v) => v.decks === 3);
      expect(view.decks).toBe(3);
    }
  });

  it("deals from every chosen pack once the round starts", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 2 });
    await clients[0]!.waitForState((v) => v.decks === 2);
    clients[0]!.send({ t: "lobby.start" });

    const view = await clients[0]!.waitForState((v) => v.phase === "study");
    // Two packs, less the dealt hands and the card turned up to seed the pile.
    expect(view.deckCount).toBe(2 * CARDS_PER_DECK - 2 * HAND_SIZE - 1);
  });

  it("keeps the chosen pack count for the next round at the same table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 2 });
    await clients[0]!.waitForState((v) => v.decks === 2);
    clients[0]!.send({ t: "lobby.start" });

    const view = await clients[0]!.waitForState((v) => v.phase === "study");
    expect(view.decks).toBe(2);
  });

  it("lets nobody but the host change the packs", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[1]!.send({ t: "lobby.decks", decks: 3 });
    const error = await clients[1]!.next("error");
    expect(error.code).toBe("notHost");
    expect(clients[1]!.latestState()?.decks).toBe(1);
  });

  it("refuses a pack count outside the range on offer", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    for (const decks of [0, 5, 2.5]) {
      clients[0]!.send({ t: "lobby.decks", decks });
      const error = await clients[0]!.next("error");
      expect(error.code, String(decks)).toBe("malformed");
    }
    expect(clients[0]!.latestState()?.decks).toBe(1);
  });

  it("refuses to change the packs once the round is under way", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });
    await clients[0]!.waitForState((v) => v.phase === "study");

    clients[0]!.send({ t: "lobby.decks", decks: 3 });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
    expect(clients[0]!.latestState()?.decks).toBe(1);
  });

  it("makes powers compulsory unless the host says otherwise", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[1]!.waitForState((v) => v.players.length === 2);
    expect(view.optionalPowers).toBe(false);
  });

  it("lets the host make powers optional, and tells the whole table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.powers", optional: true });

    for (const client of clients) {
      const view = await client.waitForState((v) => v.optionalPowers);
      expect(view.optionalPowers).toBe(true);
    }
  });

  it("will not let a guest change the rules", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[1]!.send({ t: "lobby.powers", optional: true });

    const error = await clients[1]!.next("error");
    expect(error.code).toBe("notHost");
    expect(clients[1]!.latestState()?.optionalPowers).toBe(false);
  });

  it("refuses to change the rules once the round is under way", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });
    await clients[0]!.waitForState((v) => v.phase === "study");

    clients[0]!.send({ t: "lobby.powers", optional: true });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
    expect(clients[0]!.latestState()?.optionalPowers).toBe(false);
  });

  it("starts on the default card back", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[1]!.waitForState((v) => v.players.length === 2);
    expect(view.back).toBe(DEFAULT_BACK);
  });

  it("lets the host choose the card back, and deals it to everyone", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    const wanted = CARD_BACKS[3]!.id;
    clients[0]!.send({ t: "lobby.back", back: wanted });

    for (const client of clients) {
      const view = await client.waitForState((v) => v.back === wanted);
      expect(view.back).toBe(wanted);
    }
  });

  it("keeps the chosen back once the round is under way", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    const wanted = CARD_BACKS[2]!.id;
    clients[0]!.send({ t: "lobby.back", back: wanted });
    await clients[0]!.waitForState((v) => v.back === wanted);
    clients[0]!.send({ t: "lobby.start" });

    const view = await clients[0]!.waitForState((v) => v.phase === "study");
    expect(view.back).toBe(wanted);
  });

  it("lets the host restyle the cards mid-round - it gives nothing away", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });
    await clients[0]!.waitForState((v) => v.phase === "study");

    const wanted = CARD_BACKS[5]!.id;
    clients[0]!.send({ t: "lobby.back", back: wanted });
    const view = await clients[1]!.waitForState((v) => v.back === wanted);
    expect(view.back).toBe(wanted);
  });

  it("lets nobody but the host change the cards", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[1]!.send({ t: "lobby.back", back: CARD_BACKS[1]!.id });
    const error = await clients[1]!.next("error");
    expect(error.code).toBe("notHost");
    expect(clients[1]!.latestState()?.back).toBe(DEFAULT_BACK);
  });

  it("refuses a card back that does not exist", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.back", back: "../secrets" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("malformed");
    expect(clients[0]!.latestState()?.back).toBe(DEFAULT_BACK);
  });

  /** Looking at your bottom two is now the price of being allowed to start. */
  it("refuses to call a player ready before they have looked at their cards", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });
    await clients[0]!.waitForState((v) => v.phase === "study");

    clients[0]!.act({ a: "readyUp" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");

    const view = clients[0]!.latestState();
    expect(view?.players.every((p) => !p.ready)).toBe(true);
  });

  it("begins play only once everyone is ready", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    clients[0]!.send({ t: "lobby.start" });
    await Promise.all(clients.map((c) => c.waitForState((v) => v.phase === "study")));

    for (const client of clients) {
      for (const slot of [1, 3]) client.act({ a: "initialPeek", slot });
    }
    await Promise.all(
      clients.map((c) =>
        c.waitForState((v) => (v.players.find((p) => p.id === c.playerId)?.peeked.length ?? 0) === 2),
      ),
    );

    clients[0]!.act({ a: "readyUp" });
    const stillStudying = await clients[0]!.waitForState((v) => v.players.some((p) => p.ready));
    expect(stillStudying.phase).toBe("study");

    clients[1]!.act({ a: "readyUp" });
    const playing = await clients[0]!.waitForState((v) => v.phase === "awaitingAction");
    expect(playing.turnPlayerId).toBe(clients[0]!.playerId);
  });
});

describe("kicking", () => {
  it("removes the player and tells them why", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy"]);
    const [ana, bo] = clients;

    ana!.send({ t: "lobby.kick", playerId: bo!.playerId });

    const kicked = await bo!.next("kicked");
    expect(kicked.reason).toMatch(/host/i);

    const view = await ana!.waitForState((v) => v.players.length === 2);
    expect(view.players.map((p) => p.name)).toEqual(["Ana", "Cy"]);
  });

  it("stops a kicked player resuming back in with their old token", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const [ana, bo] = clients;
    const stolenToken = bo!.token;

    ana!.send({ t: "lobby.kick", playerId: bo!.playerId });
    await bo!.next("kicked");

    const sneaky = await h.connect();
    sneaky.send({ t: "room.resume", token: stolenToken });
    const error = await sneaky.next("error");
    expect(error.code).toBe("sessionInvalid");
  });

  it("only lets the host kick", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy"]);

    clients[1]!.send({ t: "lobby.kick", playerId: clients[2]!.playerId });
    const error = await clients[1]!.next("error");
    expect(error.code).toBe("notHost");
  });

  it("will not let the host kick themselves", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.kick", playerId: clients[0]!.playerId });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });

  it("rejects kicking someone who is not at the table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.kick", playerId: "nobody" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("badTarget");
  });
});

describe("leaving", () => {
  it("frees the seat immediately when a player leaves on purpose", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "room.leave" });
    const view = await clients[0]!.waitForState((v) => v.players.length === 1);
    expect(view.players.map((p) => p.name)).toEqual(["Ana"]);
  });

  it("promotes a new host when the host leaves, so the table is never stuck", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy"]);

    clients[0]!.send({ t: "room.leave" });
    const view = await clients[1]!.waitForState((v) => v.players.length === 2);

    expect(view.players.find((p) => p.isHost)?.name).toBe("Bo");
  });

  it("lets the promoted host actually start the game", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy"]);
    clients[0]!.send({ t: "room.leave" });
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[1]!.send({ t: "lobby.start" });
    const view = await clients[1]!.waitForState((v) => v.phase === "study");
    expect(view.phase).toBe("study");
  });

  it("closes the room once the last player leaves", async () => {
    h = await harness();
    const { clients, code } = await h.table(["Ana"]);

    clients[0]!.send({ t: "room.leave" });
    await clients[0]!.waitForState(() => true).catch(() => undefined);

    // Give the server a tick to tear the room down, then confirm it is gone.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const latecomer = await h.connect();
    latecomer.send({ t: "room.join", code, name: "Bo" });
    const error = await latecomer.next("error");
    expect(error.code).toBe("roomNotFound");
  });
});

describe("changing your name", () => {
  it("renames the player for the whole table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.name", name: "Bobby" });

    // Ana sees it too: a name is how everyone refers to everyone.
    const view = await clients[0]!.waitForState((v) => v.players[1]?.name === "Bobby");
    expect(view.players.map((p) => p.name)).toEqual(["Ana", "Bobby"]);
  });

  it("does not need the host: a name is not a table rule", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.name", name: "Bobby" });
    const view = await clients[1]!.waitForState((v) => v.players[1]?.name === "Bobby");
    expect(view.players[1]?.isHost).toBe(false);
  });

  it("renames nobody but the player who asked", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.name", name: "Anna" });
    const view = await clients[0]!.waitForState((v) => v.players[0]?.name === "Anna");
    expect(view.players[1]?.name).toBe("Bo");
  });

  it("refuses a name somebody at the table is already using", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    // Case does not get round it: a seat is reclaimed by name, and two
    // players answering to one name is a seat that cannot be got back into.
    clients[1]!.send({ t: "lobby.name", name: "ana" });
    const error = await clients[1]!.next("error");
    expect(error.code).toBe("nameTaken");
  });

  it("lets a player fix their own capitals", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.name", name: "ANA" });
    const view = await clients[0]!.waitForState((v) => v.players[0]?.name === "ANA");
    expect(view.players[0]?.name).toBe("ANA");
  });

  it("refuses an empty name", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.name", name: "   " });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("malformed");
  });

  it("cuts a name down to the length the field allows", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.name", name: "A".repeat(MAX_NAME_LENGTH + 9) });
    const view = await clients[0]!.waitForState((v) => v.players[0]?.name !== "Ana");
    expect(view.players[0]?.name).toBe("A".repeat(MAX_NAME_LENGTH));
  });

  it("refuses to rename once the hands are dealt", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    clients[0]!.send({ t: "lobby.name", name: "Anna" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });

  it("holds the renamed seat for the name it now answers to", async () => {
    h = await harness();
    const { clients, code } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.name", name: "Bobby" });
    await clients[0]!.waitForState((v) => v.players[1]?.name === "Bobby");
    clients[1]!.kill();

    /*
     * A seat is reclaimed by name, so renaming moves which name reclaims it.
     * Coming back as "Bobby" takes that seat back rather than opening a
     * third one, which is the whole reason a name in use is refused above.
     */
    const back = await h.connect();
    back.send({ t: "room.join", code, name: "Bobby" });
    await back.next("hello");
    const view = await back.waitForState((v) => v.players.every((p) => p.connected));
    expect(view.players.map((p) => p.name)).toEqual(["Ana", "Bobby"]);
  });
});

describe("picking teams", () => {
  it("starts everyone with no team", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[0]!.waitForState((v) => v.players.length === 2);

    expect(view.players.map((p) => p.team)).toEqual([null, null]);
  });

  it("shows the whole table who has joined which team", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy"]);

    clients[1]!.send({ t: "lobby.team", team: "A" });
    clients[2]!.send({ t: "lobby.team", team: "A" });

    // Bo and Cy are partners, and Ana - who set the table up - can see it.
    const view = await clients[0]!.waitForState(
      (v) => v.players.filter((p) => p.team === "A").length === 2,
    );
    expect(view.players.map((p) => p.team)).toEqual([null, "A", "A"]);
  });

  it("lets a player leave a team again", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.team", team: "B" });
    await clients[1]!.waitForState((v) => v.players[1]?.team === "B");
    clients[1]!.send({ t: "lobby.team", team: null });

    const view = await clients[1]!.waitForState((v) => v.players[1]?.team === null);
    expect(view.players[1]?.team).toBeNull();
  });

  it("does not need the host: every player picks their own side", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.team", team: "C" });
    const view = await clients[1]!.waitForState((v) => v.players[1]?.team === "C");
    expect(view.players[1]?.isHost).toBe(false);
  });

  it("rejects a team that does not exist", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.team", team: "Z" as "A" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("malformed");
  });

  it("refuses to move a side once the hands are dealt", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    clients[0]!.send({ t: "lobby.team", team: "A" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });

  it("keeps the sides for the next round", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.team", team: "A" });
    clients[1]!.send({ t: "lobby.team", team: "A" });
    await clients[0]!.waitForState((v) => v.players.every((p) => p.team === "A"));

    await startGame(clients);
    const view = await clients[0]!.waitForState((v) => v.phase !== "lobby");
    expect(view.players.every((p) => p.team === "A")).toBe(true);
  });
});

/*
 * Extra cards are a handicap a player sets for themselves, so they behave like
 * a team and not like a table rule: anybody may change their own, nobody may
 * change anybody else's, and the number is spent at the deal.
 */
describe("asking for extra cards", () => {
  it("starts everyone on none", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[0]!.waitForState((v) => v.players.length === 2);

    expect(view.players.map((p) => p.extraCards)).toEqual([0, 0]);
  });

  it("shows the whole table who took how many", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.extraCards", extra: 2 });

    const view = await clients[0]!.waitForState((v) => v.players[1]?.extraCards === 2);
    expect(view.players.map((p) => p.extraCards)).toEqual([0, 2]);
  });

  it("does not need the host: every player sets their own", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.extraCards", extra: 1 });
    const view = await clients[1]!.waitForState((v) => v.players[1]?.extraCards === 1);
    expect(view.players[1]?.isHost).toBe(false);
  });

  it("lets a player give them back", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.extraCards", extra: 3 });
    await clients[1]!.waitForState((v) => v.players[1]?.extraCards === 3);
    clients[1]!.send({ t: "lobby.extraCards", extra: 0 });

    const view = await clients[1]!.waitForState((v) => v.players[1]?.extraCards === 0);
    expect(view.players[1]?.extraCards).toBe(0);
  });

  it("refuses more than the cap", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.extraCards", extra: MAX_EXTRA_CARDS + 1 });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("malformed");
  });

  it("refuses a count that is not a whole number of cards", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.extraCards", extra: -1 });
    expect((await clients[0]!.next("error")).code).toBe("malformed");
    clients[0]!.send({ t: "lobby.extraCards", extra: 1.5 });
    expect((await clients[0]!.next("error")).code).toBe("malformed");
  });

  it("refuses to change once the hands are dealt", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    clients[0]!.send({ t: "lobby.extraCards", extra: 1 });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });

  it("deals the hands it was asked for", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.extraCards", extra: 3 });
    await clients[0]!.waitForState((v) => v.players[1]?.extraCards === 3);
    await startGame(clients);

    const view = await clients[0]!.waitForState((v) => v.phase !== "lobby");
    expect(view.players[0]?.slots).toHaveLength(HAND_SIZE);
    expect(view.players[1]?.slots).toHaveLength(HAND_SIZE + 3);
  });

  it("keeps the count for the next round", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.extraCards", extra: 2 });
    await clients[0]!.waitForState((v) => v.players[0]?.extraCards === 2);

    await startGame(clients);
    const view = await clients[0]!.waitForState((v) => v.phase !== "lobby");
    expect(view.players[0]?.extraCards).toBe(2);
  });

  /*
   * The extras come off the same deck everybody draws from, so a table can ask
   * for more cards than the packs hold. The player who asks for the one too
   * many is told so, and the deal is never left to run the deck out halfway
   * through dealing.
   */
  it("refuses extras the deck cannot cover", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy", "Di", "Ed", "Fi", "Gi", "Hal"]);
    await clients[0]!.waitForState((v) => v.players.length === 8);

    // A table this size starts on two packs, so the host has to ask for one
    // before there is a pack to run out of.
    clients[0]!.send({ t: "lobby.decks", decks: 1 });
    await clients[0]!.waitForState((v) => v.decks === 1);

    // Eight hands of four is 32 of 54, plus the card that seeds the pile and a
    // turn each left over. Four extras apiece does not fit in one pack.
    for (const client of clients) client.send({ t: "lobby.extraCards", extra: MAX_EXTRA_CARDS });

    const error = await clients[7]!.next("error");
    expect(error.code).toBe("illegalAction");
    expect(error.message).toMatch(/not enough cards/i);
  });

  it("lets a bigger table have its extras once the host adds a deck", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy", "Di", "Ed", "Fi", "Gi", "Hal"]);
    await clients[0]!.waitForState((v) => v.players.length === 8);

    clients[0]!.send({ t: "lobby.decks", decks: 1 });
    await clients[0]!.waitForState((v) => v.decks === 1);
    clients[0]!.send({ t: "lobby.decks", decks: 2 });
    await clients[0]!.waitForState((v) => v.decks === 2);
    for (const client of clients) client.send({ t: "lobby.extraCards", extra: MAX_EXTRA_CARDS });

    const view = await clients[0]!.waitForState((v) =>
      v.players.every((p) => p.extraCards === MAX_EXTRA_CARDS),
    );
    expect(view.players).toHaveLength(8);
  });
});

/*
 * How much of your own hand you study is the other half of the handicap, and
 * it behaves like the first half: your own to set, nobody else's to touch,
 * capped by the hand you will actually be dealt, and spent at the deal.
 */
/*
 * Fun mode is the card back's sort of setting: the host's, cosmetic, and
 * allowed at any point, because what it changes is what the cards look like
 * and what happens when a round is won.
 */
describe("fun mode", () => {
  it("starts on, which is the table this game deals", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[1]!.waitForState((v) => v.players.length === 2);

    expect(view.funMode).toBe(true);
  });

  it("lets the host turn it off for the whole table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.funMode", fun: false });

    for (const client of clients) {
      const view = await client.waitForState((v) => v.funMode === false);
      expect(view.funMode).toBe(false);
    }
  });

  it("can be switched mid-round - it gives nothing away", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    clients[0]!.send({ t: "lobby.funMode", fun: false });
    const view = await clients[1]!.waitForState((v) => v.funMode === false);
    expect(view.phase).not.toBe("lobby");
  });

  it("lets nobody but the host switch it", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[1]!.send({ t: "lobby.funMode", fun: false });
    const error = await clients[1]!.next("error");
    expect(error.code).toBe("notHost");
    expect(clients[1]!.latestState()?.funMode).toBe(true);
  });

  it("refuses anything that is not on or off", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.funMode", fun: "yes" } as never);
    expect((await clients[0]!.next("error")).code).toBe("malformed");
  });
});

describe("choosing how much to study", () => {
  it("starts everyone on the usual two", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const view = await clients[0]!.waitForState((v) => v.players.length === 2);

    expect(view.players.map((p) => p.initialPeeks)).toEqual([INITIAL_PEEKS, INITIAL_PEEKS]);
  });

  it("lets a player set their own, and shows the table what they picked", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.peeks", peeks: 4 });

    const view = await clients[0]!.waitForState((v) => v.players[1]?.initialPeeks === 4);
    expect(view.players.map((p) => p.initialPeeks)).toEqual([INITIAL_PEEKS, 4]);
  });

  it("caps the study at the hand that player will be dealt", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.peeks", peeks: HAND_SIZE + 1 });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("malformed");
  });

  it("lets a player who took extras study every card they will hold", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.extraCards", extra: MAX_EXTRA_CARDS });
    await clients[1]!.waitForState((v) => v.players[1]?.extraCards === MAX_EXTRA_CARDS);
    clients[1]!.send({ t: "lobby.peeks", peeks: HAND_SIZE + MAX_EXTRA_CARDS });

    const view = await clients[1]!.waitForState((v) => v.players[1]?.initialPeeks === HAND_SIZE + MAX_EXTRA_CARDS);
    expect(view.players[1]?.initialPeeks).toBe(HAND_SIZE + MAX_EXTRA_CARDS);
  });

  it("brings the study down with the hand when the extras go back", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[1]!.send({ t: "lobby.extraCards", extra: 2 });
    await clients[1]!.waitForState((v) => v.players[1]?.extraCards === 2);
    clients[1]!.send({ t: "lobby.peeks", peeks: HAND_SIZE + 2 });
    await clients[1]!.waitForState((v) => v.players[1]?.initialPeeks === HAND_SIZE + 2);

    clients[1]!.send({ t: "lobby.extraCards", extra: 0 });

    const view = await clients[1]!.waitForState((v) => v.players[1]?.extraCards === 0);
    expect(view.players[1]?.initialPeeks).toBe(HAND_SIZE);
  });

  it("refuses a count that is not a whole number of cards", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.peeks", peeks: -1 });
    expect((await clients[0]!.next("error")).code).toBe("malformed");
    clients[0]!.send({ t: "lobby.peeks", peeks: 1.5 });
    expect((await clients[0]!.next("error")).code).toBe("malformed");
  });

  it("refuses to change once the hands are dealt", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    clients[0]!.send({ t: "lobby.peeks", peeks: 1 });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });

  /*
   * Nothing to look at, so nothing to do: the whole point of asking for no
   * study is to be playing a round you have to work out from the first turn.
   */
  it("lets a player who studies nothing be ready without looking", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.peeks", peeks: 0 });
    await clients[0]!.waitForState((v) => v.players[0]?.initialPeeks === 0);

    clients[0]!.send({ t: "lobby.start" });
    await Promise.all(clients.map((c) => c.waitForState((v) => v.phase === "study")));

    clients[0]!.act({ a: "readyUp" });
    await clients[0]!.waitForState((v) => v.players[0]?.ready === true);

    for (const slot of [1, 3]) clients[1]!.act({ a: "initialPeek", slot });
    clients[1]!.act({ a: "readyUp" });

    const view = await clients[0]!.waitForState((v) => v.phase === "awaitingAction");
    expect(view.players[0]?.peeked).toEqual([]);
  });

  it("keeps the count for the next round", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);

    clients[0]!.send({ t: "lobby.peeks", peeks: 0 });
    await clients[0]!.waitForState((v) => v.players[0]?.initialPeeks === 0);

    clients[0]!.send({ t: "lobby.start" });
    const view = await clients[0]!.waitForState((v) => v.phase === "study");
    expect(view.players[0]?.initialPeeks).toBe(0);
  });
});

/*
 * Putting a group of settings back.
 *
 * The lobby is two people's settings in one list, so the reset is two
 * permissions as well: your own settings are yours whoever you are, and the
 * rules and the look of the table belong to the host. Each one lands as a single
 * change, so a table never passes through a state nobody chose on its way
 * back to the defaults.
 */
describe("resetting a group of settings", () => {
  it("puts your own settings back, whoever you are", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[1]!.send({ t: "lobby.team", team: "A" });
    clients[1]!.send({ t: "lobby.extraCards", extra: 3 });
    clients[1]!.send({ t: "lobby.peeks", peeks: 5 });
    await clients[1]!.waitForState((v) => v.players[1]?.initialPeeks === 5);

    clients[1]!.send({ t: "lobby.reset", what: "seat" });

    // Everyone sees it, because what a player asked for is on their row.
    for (const client of clients) {
      const view = await client.waitForState((v) => v.players[1]?.extraCards === 0);
      expect(view.players[1]?.team).toBeNull();
      expect(view.players[1]?.initialPeeks).toBe(INITIAL_PEEKS);
    }
  });

  it("leaves everyone else's settings exactly as they set them", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.extraCards", extra: 2 });
    clients[1]!.send({ t: "lobby.extraCards", extra: 1 });
    await clients[0]!.waitForState((v) => v.players[1]?.extraCards === 1);

    clients[0]!.send({ t: "lobby.reset", what: "seat" });

    const view = await clients[0]!.waitForState((v) => v.players[0]?.extraCards === 0);
    expect(view.players[1]?.extraCards).toBe(1);
  });

  it("puts the table's rules back, in one change", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 4 });
    clients[0]!.send({ t: "lobby.powers", optional: true });
    clients[0]!.send({ t: "lobby.chainSlaps", allow: true });
    const changed = await clients[1]!.waitForState((v) => v.chainSlaps);

    clients[0]!.send({ t: "lobby.reset", what: "rules" });

    const view = await clients[1]!.waitForState((v) => v.decks === 1);
    expect(view.optionalPowers).toBe(false);
    expect(view.chainSlaps).toBe(false);
    // Three settings, one version: the table never shows a half-reset.
    expect(view.version).toBe(changed.version + 1);
  });

  /*
   * Back to the default rather than back to one pack: a default that is a
   * function of how many are sitting down has to be worked out at the moment
   * it is asked for.
   */
  it("resets the packs to what a table of that size starts on", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo", "Cy", "Di", "Ed"]);
    await clients[0]!.waitForState((v) => v.decks === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 4 });
    await clients[0]!.waitForState((v) => v.decks === 4);
    clients[0]!.send({ t: "lobby.reset", what: "rules" });

    const view = await clients[0]!.waitForState((v) => v.decks === 2);
    expect(view.players).toHaveLength(5);
  });

  /* And the reset hands the count back to the table to follow, as a default. */
  it("lets the packs follow the table again after a reset", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    const two = await clients[0]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 3 });
    await clients[0]!.waitForState((v) => v.decks === 3);
    clients[0]!.send({ t: "lobby.reset", what: "rules" });
    await clients[0]!.waitForState((v) => v.decks === 1);

    for (const name of ["Cy", "Di", "Ed"]) {
      const joiner = await h.connect();
      joiner.send({ t: "room.join", code: two.code, name });
      await joiner.next("hello");
    }

    const view = await clients[0]!.waitForState((v) => v.players.length === 5);
    expect(view.decks).toBe(2);
  });

  it("puts the look of the table back", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.funMode", fun: false });
    clients[0]!.send({ t: "lobby.back", back: "red-grid" });
    await clients[1]!.waitForState((v) => v.back === "red-grid");

    clients[0]!.send({ t: "lobby.reset", what: "appearance" });

    const view = await clients[1]!.waitForState((v) => v.back === DEFAULT_BACK);
    expect(view.funMode).toBe(true);
  });

  /* The look and the rules are separate groups, so one reset leaves the other. */
  it("resets one group without touching the other", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 3 });
    clients[0]!.send({ t: "lobby.funMode", fun: false });
    await clients[1]!.waitForState((v) => v.funMode === false);

    clients[0]!.send({ t: "lobby.reset", what: "appearance" });

    const view = await clients[1]!.waitForState((v) => v.funMode === true);
    expect(view.decks).toBe(3);
  });

  it("lets nobody but the host reset the table", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    clients[0]!.send({ t: "lobby.decks", decks: 3 });
    await clients[1]!.waitForState((v) => v.decks === 3);

    clients[1]!.send({ t: "lobby.reset", what: "rules" });
    const rules = await clients[1]!.next("error");
    expect(rules.code).toBe("notHost");

    clients[1]!.send({ t: "lobby.reset", what: "appearance" });
    const look = await clients[1]!.next("error");
    expect(look.code).toBe("notHost");

    expect(clients[1]!.latestState()?.decks).toBe(3);
  });

  it("refuses a group it has never heard of", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await clients[1]!.waitForState((v) => v.players.length === 2);

    // Cast, because the point of the check is the message that does not come
    // from a client of ours.
    clients[0]!.send({ t: "lobby.reset", what: "everything" as "seat" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("malformed");
  });

  /* Settings are set before the deal, so a reset is too. */
  it("refuses a reset once the round is under way", async () => {
    h = await harness();
    const { clients } = await h.table(["Ana", "Bo"]);
    await startGame(clients);

    clients[0]!.send({ t: "lobby.reset", what: "rules" });
    const error = await clients[0]!.next("error");
    expect(error.code).toBe("illegalAction");
  });
});

describe("acting before joining", () => {
  it("rejects a game action from a socket with no seat", async () => {
    h = await harness();
    const client = await h.connect();
    client.act({ a: "drawDeck" });

    const error = await client.next("error");
    expect(error.code).toBe("sessionInvalid");
  });

  it("rejects a start from a socket with no seat", async () => {
    h = await harness();
    const client = await h.connect();
    client.send({ t: "lobby.start" });

    const error = await client.next("error");
    expect(error.code).toBe("sessionInvalid");
  });
});
