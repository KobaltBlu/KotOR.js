import { isDialogAnimation } from "@engine/module/animation/animation2daFlag";
import { SWAnimation } from "@engine/rules/SWAnimation";

describe("dialog animation flag boolean parse", () => {
  it("accepts SWAnimation boolean dialog+fireforget without parseInt", () => {
    const anim = new SWAnimation();
    anim.dialog = true;
    anim.fireforget = true;
    anim.looping = false;
    // Legacy parseInt(String(true)) === NaN — must not be used.
    expect(!!parseInt(String(anim.dialog))).toBe(false);
    expect(isDialogAnimation(anim)).toBe(true);
  });
});
