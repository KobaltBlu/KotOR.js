/**
 * Path-point DFS keeps deepening past nodes it reached in an earlier round
 * (TSL 002EBO: T3-M4 could not path across the hull and was teleported).
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { Vector3 } from '@math';
import { pathPointDfsSearch } from '@engine/pathfinding/pathPointDfs';
import { PathPointDfsTransTable } from '@engine/pathfinding/PathPointDfsTransTable';

type Node = { vector: Vector3; connections: Node[]; parent?: Node };

function node(x: number, y: number): Node {
  return { vector: new Vector3(x, y, 0), connections: [] };
}

function link(a: Node, b: Node){
  a.connections.push(b);
  b.connections.push(a);
}

describe('PathPointDfsTransTable', () => {
  test('the same cost reached again with more budget is not pruned', () => {
    const table = new PathPointDfsTransTable();
    table.reset();
    const g = 1.3 + 2.7 + 1.9;
    table.put(8.2, 2.2, g, 10.1);
    expect(table.shouldPrune(8.2, 2.2, g, 13.2)).toBe(false);
    expect(table.shouldPrune(8.2, 2.2, g, 10.1)).toBe(true);
    expect(table.shouldPrune(8.2, 2.2, g + 0.5, 13.2)).toBe(true);
  });
});

describe('pathPointDfsSearch', () => {
  test('reaches a goal that takes several deepening rounds', () => {
    // 002EBO hull path points: the route from the starboard side to the
    // midship waypoint swings out, so the first rounds' budgets run out on
    // the way and later rounds must expand the same nodes again.
    const pts = [
      [11.446691513061523, 4.841464996337891], [10.040572166442871, 2.6209635734558105],
      [12.19771671295166, 7.272799491882324], [12.327417373657227, 9.792619705200195],
      [11.928948402404785, 12.841962814331055], [8.235126495361328, 2.2143211364746094],
      [7.89900016784668, 0.3894062042236328], [8.280925750732422, 4.013919830322266],
      [6.189306259155273, 3.940645694732666], [5.837076187133789, 6.162282943725586],
      [5.325806140899658, 9.470623016357422], [5.348382949829102, 11.109189987182617],
      [5.238847255706787, 13.950994491577148], [8.648040771484375, 7.296095848083496],
      [8.423078536987305, 9.908927917480469], [8.496734619140625, 13.104263305664062],
      [8.848640441894531, -1.027890682220459], [5.632143497467041, -3.5258476734161377],
      [10.62431526184082, -3.953543186187744], [10.892227172851562, -1.0412967205047607],
      [13.913442611694336, -0.9129655361175537], [17.151554107666016, -0.9609818458557129],
      [8.973670959472656, -5.856781959533691], [10.226411819458008, -6.401113033294678],
      [4.161253452301025, -5.868943214416504], [16.82991600036621, -6.160221099853516],
      [13.523178100585938, -6.754603385925293], [8.321168899536133, -9.283586502075195],
    ];
    const links = [
      [0, 2], [1, 0], [2, 3], [4, 3], [5, 7], [5, 1], [6, 5], [6, 16], [7, 13], [8, 7],
      [9, 8], [10, 11], [10, 9], [12, 11], [14, 15], [14, 13], [16, 19], [17, 16], [17, 18],
      [18, 25], [19, 20], [20, 21], [22, 18], [22, 23], [23, 26], [24, 22], [26, 25], [27, 23],
    ];
    const nodes = pts.map(([x, y]) => node(x, y));
    for(const [a, b] of links) link(nodes[a], nodes[b]);
    const origin = node(12.1, 5.9);
    link(origin, nodes[0]);
    const destination = node(9.125665664672852, -5.8796491622924805);
    link(nodes[22], destination);

    const result = pathPointDfsSearch({
      origin: origin as any,
      destination: destination as any,
      evaluateEdge: (from: any, to: any) => ({ cost: from.vector.distanceTo(to.vector) }),
      timeBudgetMs: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.end).toBe(destination);
  });
});

describe('pathPointDfsSearch deepening', () => {
  const cost = (from: any, to: any) => ({ cost: from.vector.distanceTo(to.vector) });

  test('reaches a goal close in a straight line but a long walk round', () => {
    // TSL 101PER: the medbay console is a metre or two through the corridor
    // wall, but the walk goes round through the medbay door. Each round only
    // adds a quarter of the straight-line distance to the budget.
    const origin = node(0, 0);
    const destination = node(1, 0);
    const a = node(0, 20);
    const b = node(1, 20);
    link(origin, a);
    link(a, b);
    link(b, destination);

    const result = pathPointDfsSearch({
      origin: origin as any,
      destination: destination as any,
      evaluateEdge: cost,
      timeBudgetMs: 0,
    });

    expect(result.ok).toBe(true);
    expect(result.end).toBe(destination);
  });

  test('gives up on a goal it cannot reach', () => {
    const origin = node(0, 0);
    const a = node(0, 5);
    const b = node(5, 5);
    link(origin, a);
    link(a, b);
    link(b, origin);
    const destination = node(1, 0);

    const result = pathPointDfsSearch({
      origin: origin as any,
      destination: destination as any,
      evaluateEdge: cost,
      timeBudgetMs: 0,
    });

    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(false);
  });

  test('does not settle for a dead end near the goal', () => {
    const origin = node(0, 0);
    const near = node(9, 0);
    const destination = node(10, 0);
    link(origin, near);

    const result = pathPointDfsSearch({
      origin: origin as any,
      destination: destination as any,
      evaluateEdge: cost,
      timeBudgetMs: 0,
    });

    expect(result.ok).toBe(false);
  });

  test('a route limit stops routes that need more path points', () => {
    const search = (points: number, maxRoutePoints?: number) => {
      const chain = Array.from({ length: points + 2 }, (_, i) => node(i, 0));
      for(let i = 1; i < chain.length; i++) link(chain[i - 1], chain[i]);
      return pathPointDfsSearch({
        origin: chain[0] as any,
        destination: chain[chain.length - 1] as any,
        evaluateEdge: cost,
        timeBudgetMs: 0,
        maxRoutePoints,
      }).ok;
    };
    // The point next to the destination is not counted.
    expect(search(52, 51)).toBe(true);
    expect(search(53, 51)).toBe(false);
    expect(search(300)).toBe(true);
  });
});
