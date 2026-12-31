import * as KotOR from "@apps/game/KotOR";
import menu from "@assets/game/fonts/ScienceGothic-Menu.woff2";
import bold from "@assets/game/fonts/Arimo-Bold.woff2";
import regular from "@assets/game/fonts/Arimo-Regular.woff2";

/** The fonts Sharp Text draws with. Each loads when text first needs it. */
KotOR.registerRealFont('menu', menu);
KotOR.registerRealFont('bold', bold);
KotOR.registerRealFont('regular', regular);
