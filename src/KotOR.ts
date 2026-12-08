export const VERSION = process.env.VERSION;
// @ts-ignore
export * as dxtJs from "dxt-js";
export * from "@core";
export * from "@engine";
// GUI enums stay out of @core (runtime enums), but Forge's GUI editor uses them.
export * from "@core/enums/gui";
