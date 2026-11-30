/**
 * @jest-environment node
 *
 * TSL menus scale their panel to fill the viewport (Load Game at 1.495 on a
 * 1920x897 viewport). List boxes are built in the panel's unscaled space, so
 * the mouse has to be brought back into that space before rows are picked;
 * testing the raw screen mouse picked rows further from the panel centre the
 * further the cursor was from it.
 */
import { describe, expect, it } from "@jest/globals";
import {
  extentToCenteredPosition,
  hitCheckMouseLocal,
  hitCheckMouseWorldBox,
  listLocalFromWorldBox,
  truncDiv,
  unscaleCenteredUI,
} from "@engine/gui/GUICoord";

const panel = { width: 800, height: 600 };
const list = { left: 40, top: 100, width: 300, height: 400 };
const rowH = 30;

function listBox() {
  const widget = extentToCenteredPosition(list, panel.width, panel.height);
  return {
    minX: widget.x - truncDiv(list.width, 2),
    minY: widget.y - truncDiv(list.height, 2),
    maxX: widget.x + truncDiv(list.width, 2),
    maxY: widget.y + truncDiv(list.height, 2),
  };
}

/** Screen (centered UI) position of a panel-local point when the panel is scaled. */
function screenOf(panelX: number, panelY: number, scale: number) {
  return {
    x: (panelX - panel.width / 2) * scale,
    y: (panel.height / 2 - panelY) * scale,
  };
}

function pickedRow(uiX: number, uiY: number): number {
  const box = listBox();
  if (!hitCheckMouseWorldBox(uiX, uiY, box.minX, box.minY, box.maxX, box.maxY)) return -1;
  const local = listLocalFromWorldBox(uiX, uiY, box.minX, box.minY, box.maxY);
  for (let i = 0; i < truncDiv(list.height, rowH); i++) {
    if (hitCheckMouseLocal({ left: 0, top: i * rowH, width: list.width, height: rowH }, local.x, local.y)) return i;
  }
  return -1;
}

describe("unscaleCenteredUI", () => {
  it("leaves an unscaled panel alone", () => {
    expect(unscaleCenteredUI(123, -45, 0, 0, 1)).toEqual({ x: 123, y: -45 });
  });

  it("undoes the panel scale about the panel root", () => {
    expect(unscaleCenteredUI(300, -150, 0, 0, 1.5)).toEqual({ x: 200, y: -100 });
    expect(unscaleCenteredUI(110, 10, 10, 10, 2)).toEqual({ x: 60, y: 10 });
  });
});

describe("list row picking in a scaled menu", () => {
  const scale = 1.495;
  // Middle of the 13th row, panel-local, well below the panel centre.
  const panelX = list.left + 150;
  const panelY = list.top + 12 * rowH + 15;

  it("picks the row under the cursor", () => {
    const screen = screenOf(panelX, panelY, scale);
    const ui = unscaleCenteredUI(screen.x, screen.y, 0, 0, scale);
    expect(pickedRow(ui.x, ui.y)).toBe(12);
  });

  it("misses it when the screen mouse is tested against the unscaled box", () => {
    const screen = screenOf(panelX, panelY, scale);
    expect(pickedRow(screen.x, screen.y)).not.toBe(12);
  });
});
