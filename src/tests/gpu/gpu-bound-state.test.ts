/**
 * @jest-environment node
 *
 * BoundState skips encoder calls that would rebind what the encoder already
 * has bound, tracked per encoder.
 */
import { describe, expect, it } from "@jest/globals";
import { BoundState } from "../../gpu/render/BoundState";

function encoder() {
  const calls: string[] = [];
  const enc = {
    calls,
    setPipeline: (p: any) => calls.push(`pipeline ${p.id}`),
    setBindGroup: (i: number, g: any) => calls.push(`group ${i} ${g.id}`),
    setVertexBuffer: (s: number, b: any, o: number) => calls.push(`vertex ${s} ${b.id} ${o}`),
    setIndexBuffer: (b: any, f: string) => calls.push(`index ${b.id} ${f}`),
  };
  return enc as any;
}

const obj = (id: string) => ({ id }) as any;

describe("BoundState", () => {
  it("skips a pipeline, group, vertex or index buffer that is already bound", () => {
    const bound = new BoundState();
    const pass = encoder();
    const p = obj("p"), g = obj("g"), v = obj("v"), i = obj("i");
    for (let n = 0; n < 3; n++) {
      bound.setPipeline(pass, p);
      bound.setBindGroup(pass, 2, g);
      bound.setVertexBuffer(pass, 0, v, 64);
      bound.setIndexBuffer(pass, i, "uint16");
    }
    expect(pass.calls).toEqual(["pipeline p", "group 2 g", "vertex 0 v 64", "index i uint16"]);
  });

  it("rebinds when the value, offset, slot or format changes", () => {
    const bound = new BoundState();
    const pass = encoder();
    const v = obj("v"), i = obj("i");
    bound.setVertexBuffer(pass, 0, v, 0);
    bound.setVertexBuffer(pass, 0, v, 32);
    bound.setVertexBuffer(pass, 1, v, 32);
    bound.setIndexBuffer(pass, i, "uint16");
    bound.setIndexBuffer(pass, i, "uint32");
    bound.setPipeline(pass, obj("a"));
    bound.setPipeline(pass, obj("b"));
    bound.setBindGroup(pass, 1, obj("g"));
    bound.setBindGroup(pass, 2, obj("g"));
    expect(pass.calls).toEqual([
      "vertex 0 v 0", "vertex 0 v 32", "vertex 1 v 32",
      "index i uint16", "index i uint32",
      "pipeline a", "pipeline b",
      "group 1 g", "group 2 g",
    ]);
  });

  it("tracks each encoder separately and starts over after forget", () => {
    const bound = new BoundState();
    const a = encoder(), b = encoder();
    const p = obj("p");
    bound.setPipeline(a, p);
    bound.setPipeline(b, p);
    bound.forget(a);
    bound.setPipeline(a, p);
    bound.setPipeline(b, p);
    expect(a.calls).toEqual(["pipeline p", "pipeline p"]);
    expect(b.calls).toEqual(["pipeline p"]);
  });
});
