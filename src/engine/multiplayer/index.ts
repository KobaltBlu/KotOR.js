import { provideSecondHero } from "@engine/combat-sim/SecondHeroSeat";
import { SecondHero } from "@engine/multiplayer/hero/SecondHero";

export * from "@engine/multiplayer/game/MultiplayerManager";

provideSecondHero(() => new SecondHero());
