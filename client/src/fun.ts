import { createContext, useContext } from "react";

/**
 * Whether the table is wearing its character.
 *
 * A context rather than a prop, for the reason the card back is a custom
 * property: it is one table-wide setting that the smallest, most-rendered
 * thing on the screen needs to know, and threading it through every hand,
 * pile and flight to reach a card would be a prop in ten signatures that no
 * caller has an opinion about.
 *
 * True where there is no table at all - the fan on the home screen is dealt
 * off an imaginary pack, and that pack has its joker.
 */
export const FunContext = createContext(true);

export function useFun(): boolean {
  return useContext(FunContext);
}
