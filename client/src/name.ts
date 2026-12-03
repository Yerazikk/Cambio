/**
 * Where the name you play under is kept between visits.
 *
 * In `localStorage` rather than the `sessionStorage` the seat token uses, and
 * deliberately: a token belongs to one tab, because two tabs are two players,
 * but a name belongs to the person at the keyboard and should still be there
 * tomorrow. It is only ever filled in for them - the home screen's field stays
 * editable, and so does the name on their row in the lobby, so nobody is stuck
 * with a name they typed once.
 *
 * Its own module rather than a corner of the home screen, because the lobby
 * writes it too: a player who renames themselves at the table has renamed
 * themselves, and arriving at the next table under the old name would make the
 * change look like it had not taken.
 */
const NAME_KEY = "cambio.name";

export function rememberedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    // A private window still plays; it just will not recognise you next time.
    return "";
  }
}

export function rememberName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* nothing to do */
  }
}
