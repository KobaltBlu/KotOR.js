import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import { showNotice } from "@engine/multiplayer/multiplayerRole";
import type { TradeNews } from "@engine/multiplayer/trade/HostTrade";
import { GameState } from "@engine/runtime/GameState";

/** The user-defined event with which a script has one player ask another to trade. Mods use it, so never renumber it. */
export const TRADE_EVENT = 21001;

/** Tells this player how a trade went. */
export function showTradeNews({ words, received }: TradeNews): void {
  if(received) GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.ITEM_RECEIVED);
  showNotice(words);
}
