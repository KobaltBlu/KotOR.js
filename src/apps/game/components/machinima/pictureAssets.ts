import * as KotOR from "@apps/game/KotOR";
import logo from "@assets/launcher/images/kotor-js-logo.png";
import trajan from "@assets/launcher/fonts/Trajan-Pro-Regular.woff2";
import oldRepublic from "@assets/launcher/fonts/OldRepublic-Bold.woff2";

/** The logo and fonts that come with the studio, for titles and the watermark. Each loads when something first draws with it. */
KotOR.registerImage(KotOR.LOGO_IMAGE, 'KotOR.js logo', logo);
KotOR.registerTitleFont('trajan', trajan);
KotOR.registerTitleFont('oldRepublic', oldRepublic);
