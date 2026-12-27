import { Line3, Vector3 } from "@math";
import { ResourceLoader } from "@engine/loaders";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GameState } from "@engine/runtime/GameState";
import { PathPoint } from "@engine/pathfinding/PathPoint";
import { ComputedPath } from "@engine/pathfinding/ComputedPath";
import type { PathPointDfsResume } from "@engine/pathfinding/ComputedPath";
import { SMOOTH_SELECTION_BUDGET_MS } from "@engine/pathfinding/smoothNodeSelection";
import type { SmoothSelectionResume } from "@engine/pathfinding/smoothNodeSelection";
import type { SmoothCornerResume } from "@engine/pathfinding/cornerSmoothing";
import { IClosestPathPointData } from "@engine/interface/engine/pathfinding/IClosestPathPointData";
import type { Area } from "@engine/module/area/Area";
import { Utility } from "@core/utility/Utility";
import type { WalkmeshEdge } from "@engine/odyssey/WalkmeshEdge";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { EngineDebugType } from "@engine/enums/engine";
import { EngineDebugController } from "@engine/runtime/EngineDebugController";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { farthestClearPoint, hasClearWalkLine, hasWalkLineClear, WalkLineHitCode } from "@engine/pathfinding/walkLineClear";
import { buildGridPath } from "@engine/pathfinding/gridPath";
import { getPathPersonalSpace } from "@engine/combat/attackRange";
import type { Creature } from "@engine/module/creature/Creature";
import {
  isPathPlanBudgetExhausted,
  pathPlanBudgetRemainingMs,
  PATH_PLAN_SEARCH_SLICE_MS,
  takePathPlanSearchBudgetMs,
} from "@engine/pathfinding/pathPlanBudget";
import { ensurePthStaticEdgeTable } from "@engine/pathfinding/pthEdgeClear";
import { isWalkmeshEdgeWalkClear, isWalkmeshLineClear } from "@engine/pathfinding/pathHopsClear";

/** The square searched for the closest path point reaches this much farther each time, this many times. */
const CLOSEST_POINT_SQUARE_STEP = 10;
const CLOSEST_POINT_SQUARES = 50;

/** Same tolerance ComputedPath.search uses to accept a resume. */
const DFS_RESUME_ENDPOINT_EPS = 0.01;

function dfsResumeMatches(
  resume: PathPointDfsResume,
  origin: Vector3,
  dest: Vector3
): boolean {
  return (
    Math.hypot(origin.x - resume.startX, origin.y - resume.startY) < DFS_RESUME_ENDPOINT_EPS &&
    Math.hypot(dest.x - resume.endX, dest.y - resume.endY) < DFS_RESUME_ENDPOINT_EPS
  );
}

type SmoothSessionStage = "selection" | "corner";

type SmoothSession = {
  origin: Vector3;
  dest: Vector3;
  points: Vector3[];
  stage: SmoothSessionStage;
  cornerResume?: SmoothCornerResume;
};

/**
* AreaPath class.
*
* Class representing all of the points and connections fro pathfinding in a module area.
*
* KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
*
* @file AreaPath.ts
* @author KobaltBlu <https://github.com/KobaltBlu>
* @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
* @memberof KotOR
*/
/** Write vertex `i` (xyz or rgb) into a flat 3-component array. */
function setVertex(array: Float32Array, i: number, x: number, y: number, z: number){
  const o = i * 3;
  array[o] = x;
  array[o + 1] = y;
  array[o + 2] = z;
}

export class AreaPath {
  area: Area;
  _tmpVector: Vector3;
  points: PathPoint[];
  template: GFFObject;
  name: string;
  initialized: boolean;

  walkEdges: WalkmeshEdge[] = [];

  pointCount: number = 0;
  connectionCount: number = 0;

  /**
   * Per-owner DFS TransTable resume (path-point DFS).
   * Survives ComputedPath teardown when MoveTo clears realtime paths.
   */
  private dfsResumeByOwner = new Map<number, PathPointDfsResume>();

  /**
   * Per-owner SmoothSelectionRestartable resume (+ densify cursor).
   * Survives MoveTo realtime clear so smooth continues without re-DFS.
   */
  private smoothResumeByOwner = new Map<number, SmoothSelectionResume>();
  private smoothCornerResumeByOwner = new Map<number, SmoothCornerResume>();
  private smoothSessionByOwner = new Map<number, SmoothSession>();

  /** Debug lines: a vertical tick per point plus one segment per connection. */
  helperColors: Float32Array;
  helperPositions: Float32Array;
  readonly debugDrawId = DebugDraw.newId('areapath');

  constructor(area: Area){
    this._tmpVector = new Vector3(0, 0, 0);
    this.points = [];
    this.template = new GFFObject();
    this.area = area;
    this.name = area.name;
  }

  async load(){
    const buffer = await ResourceLoader.loadResource(ResourceTypes['pth'], this.name).catch((): undefined => undefined);
    if(buffer){
      this.template = new GFFObject(buffer);
    }else{
      console.error('Failed to load AreaPath template');
    }

    if(this.template instanceof GFFObject){
      this.initProperties();
    }
    return this;
  }

  initProperties(){
    this.initialized = true;
    if(!(this.template instanceof GFFObject)){
      return;
    }
    
    /**
     * Parse the Path Points
     */
    if(this.template.RootNode.hasField('Path_Points')){
      const pathPoints = this.template.getFieldByLabel('Path_Points').getChildStructs();
      this.pointCount = pathPoints.length;
      for(let i = 0, len = pathPoints.length; i < len; i++){
        this.points[i] = PathPoint.FromGFFStruct(pathPoints[i]);
        this.points[i].id = i;
        this.points[i].setArea(this.area);
      }
    }

    /**
     * Parse the Path Connections
     */
    if(this.template.RootNode.hasField('Path_Conections')){
      const pathConnections = this.template.getFieldByLabel('Path_Conections').getChildStructs();
      this.connectionCount = pathConnections.length;
      for(let i = 0, len = this.points.length; i < len; i++){
        const point = this.points[i];
        if(!point.num_connections) continue;
        
        let connIdx = point.first_connection;
        for(let j = 0; j < point.num_connections; j++){
          const pointIdx = pathConnections[connIdx + j].getFieldByLabel('Destination').getValue();
          point.addConnection(this.points[pointIdx]);
        }
      }
    }

    this.connectionCount = this.points.reduce((sum, p) => {
      return sum + p.connections.length;
    }, 0);

    try{
      this.generatePathHelper();
    }catch(e){
      console.error(e);
    }

    this.setPathHelpersVisibility(EngineDebugController.GetDebugState(EngineDebugType.PATH_FINDING));
  }

  /**
   * Build line segments for the visual helper geometry
   */
  generatePathHelper(){
    const numPoints = this.points.length;
    const pointDataSize = 6;
    const connDataSize = 6;
    const bufferSize = (this.pointCount * pointDataSize) + (this.connectionCount * connDataSize);

    const pointDataStart = 0;
    let connectionIndexStart = (numPoints * 2);

    if(!this.helperColors || this.helperColors.length !== bufferSize){
      this.helperColors = new Float32Array(bufferSize);
    }

    if(!this.helperPositions || this.helperPositions.length !== bufferSize){
      this.helperPositions = new Float32Array(bufferSize);
    }

    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];

      const idx = i * 2;
      const idx2 = idx + 1;

      setVertex(this.helperPositions, idx, point.vector.x, point.vector.y, point.nearestWalkableVector.z);
      
      setVertex(this.helperPositions, idx2, point.vector.x, point.vector.y, point.nearestWalkableVector.z + 0.5);

      setVertex(this.helperColors, idx, 1, 0, 1);

      setVertex(this.helperColors, idx2, 0, 0, 1);

      for(let j = 0; j < point.connections.length; j++){
        const cPoint = point.connections[j];
        const idx3 = connectionIndexStart;
        const idx4 = idx3 + 1;

        setVertex(this.helperPositions, idx3, point.vector.x, point.vector.y, point.nearestWalkableVector.z + 0.5);
        
        setVertex(this.helperPositions, idx4, cPoint.vector.x, cPoint.vector.y, cPoint.nearestWalkableVector.z + 0.5);
  
        setVertex(this.helperColors, idx3, 0, 0, 1);
  
        setVertex(this.helperColors, idx4, 0, 0, 1);
        connectionIndexStart += 2;
      }
    }

    DebugDraw.lines(this.debugDrawId, DebugDrawChannel.PATHS, this.helperPositions, this.helperColors, 0xFFFFFF, {
      visible: DebugDraw.has(this.debugDrawId) ? DebugDraw.isVisible(this.debugDrawId) : true,
    });
  }

  updateTimer: number = 0;
  update(delta: number){
    this.updateTimer -= delta;
    if(this.updateTimer > 0){
      return;
    }
    this.updateTimer = 1;

    if(!this.area || !this.helperColors || !DebugDraw.isVisible(this.debugDrawId))
      return;

    const player = this.area.context.PartyManager.getCurrentPlayer();
    const numPoints = this.points.length;
    let connectionIndexStart = (numPoints * 2);
    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];

      const idx = i * 2;
      const idx2 = idx + 1;

      setVertex(this.helperPositions, idx, point.vector.x, point.vector.y, point.nearestWalkableVector.z);
      
      setVertex(this.helperPositions, idx2, point.vector.x, point.vector.y, point.nearestWalkableVector.z + 0.5);

      if(this.checkLOSP2P(player.position, point.vector)){
        setVertex(this.helperColors, idx, 0, 1, 0);
      }else{
        setVertex(this.helperColors, idx, 1, 0, 1);
      }

      setVertex(this.helperColors, idx2, 0, 0, 1);

      for(let j = 0; j < point.connections.length; j++){
        const cPoint = point.connections[j];
        const idx3 = connectionIndexStart;
        const idx4 = idx3 + 1;

        setVertex(this.helperPositions, idx3, point.vector.x, point.vector.y, point.nearestWalkableVector.z + 0.5);
        
        setVertex(this.helperPositions, idx4, cPoint.vector.x, cPoint.vector.y, cPoint.nearestWalkableVector.z + 0.5);
  
        setVertex(this.helperColors, idx3, 0, 0, 1);
  
        setVertex(this.helperColors, idx4, 0, 0, 1);
        connectionIndexStart += 2;
      }
    }

    DebugDraw.touch(this.debugDrawId);
  }

  #tmpLine = new Line3();
  checkLOSP2P(origin: Vector3, target: Vector3): boolean {
    let has_los = true;

    if(!this.area)
      return has_los;

    this.#tmpLine.start.copy(origin);
    this.#tmpLine.end.copy(target);
    for(let j = 0, len = this.area.walkEdges.length; j < len; j++){
      const edge = this.area.walkEdges[j];

      //Ignore transition edges
      if(edge.transition != -1)
        continue;
      
      if(Utility.LineLineIntersection(this.#tmpLine.start.x, this.#tmpLine.start.y, this.#tmpLine.end.x, this.#tmpLine.end.y, edge.line.start.x, edge.line.start.y, edge.line.end.x, edge.line.end.y)){
        has_los = false;
        break;
      }
    }
    return has_los;
  }

  dispose(){
    DebugDraw.remove(this.debugDrawId);
    this.helperPositions = undefined;
    this.helperColors = undefined;
  }

  setPathHelpersVisibility(state = false){
    DebugDraw.setVisible(this.debugDrawId, state);
  }

  cleanupConnections(){
    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];
      const toPrune: PathPoint[] = [];
      for(let j = 0; j < point.connections.length; j++){
        const con = point.connections[j];
        if(!point.hasLOS(con)){
          toPrune.push(con);
        }
      }
      while(toPrune.length){
        const con = toPrune.pop();
        console.log('los', 'pruning connection', point, con);
        point.removeConnection(con);
        con.removeConnection(point);
      }
    }
  }

  getClosestPathPointData(target = new Vector3): IClosestPathPointData {
    const targetPoint = new Vector3().copy(target);
    targetPoint.z = 0;
    const line3 = new Line3();
    const closest_position_on_line = new Vector3(0, 0, 0);
    let point_a: PathPoint;
    let point_b: PathPoint;
    let distance = Infinity;
    let pDistance = 0;

    const _tempPoint = new Vector3(0, 0, 0);
    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];
      for(let j = 0; j < point.num_connections; j++){
        const connection = point.connections[j];
        line3.set(point.vector, connection.vector);
        line3.closestPointToPoint(targetPoint, true, _tempPoint);
        pDistance = targetPoint.distanceTo(_tempPoint);
        if(pDistance < distance){
          distance = pDistance;
          point_a = point;
          point_b = connection;
          closest_position_on_line.copy(_tempPoint);
        }
      }
    }
    
    return { 
      point_a: point_a, 
      point_b: point_b, 
      closest_position_on_line: closest_position_on_line 
    };
  }

  /**
   * The nearest path point `owner` can walk straight to, looked for in a square
   * around `point` that grows until it holds one. A point only reached through
   * a gap too tight for the walker, or a door that still has to be opened,
   * counts when its square holds nothing better.
   */
  getClosestReachablePathPoint(
    point: Vector3,
    owner?: GameObject
  ): PathPoint | undefined {
    const rest = this.points.map((p) => {
      const dx = p.vector.x - point.x;
      const dy = p.vector.y - point.y;
      return { p, reach: Math.max(Math.abs(dx), Math.abs(dy)), distSq: dx * dx + dy * dy };
    }).sort((a, b) => a.distSq - b.distSq);

    let last = -1;
    for(let i = 1; i <= CLOSEST_POINT_SQUARES; i++){
      const size = i * CLOSEST_POINT_SQUARE_STEP;
      const inSquare = rest.filter(({ reach }) => reach > last && reach <= size);
      last = size;
      const found = inSquare.find(({ p }) => isWalkmeshLineClear(this.area, point, p.vector, owner))
        ?? inSquare.find(({ p }) => isWalkmeshEdgeWalkClear(this.area, point, p.vector, owner));
      if(found) return found.p;
    }
    return undefined;
  }

  getClosestPathPoint(origin: Vector3): PathPoint{
    let point: PathPoint;
    let distance = Infinity;
    for(let i = 0; i < this.points.length; i++){
      const p = this.points[i];
      const d = origin.distanceTo(p.vector);
      if(d < distance){
        point = p;
        distance = d;
      }
    }
    return point;
  }

  /**
   * buildWalkPath (in-area):
   * 1. walk-line clear / hasWalkLineClear → 2-point path when clear
   * 2. Else PathPointDFS (path-point DFS)
   * 3. Else buildGridPath / GridDFS when no PTH / DFS fail
   * 4. Else farthestClearPoint partial (no blind through-wall fallback)
   * Empty path = unreachable (caller should ERROR).
   *
   * @param closeQuarters Leave the path points out of it: a fighter near its goal.
   */
  traverseToPoint(owner: GameObject, origin: Vector3, dest: Vector3, smooth: boolean = true, range: number = 0, closeQuarters: boolean = false): ComputedPath {
    this.reset();

    const originPoint = PathPoint.FromVector3(origin);
    originPoint.setArea(this.area);

    const destPoint = PathPoint.FromVector3(dest);
    destPoint.setArea(this.area);

    const ownerId = owner?.id;
    let pendingDfs = ownerId != null ? this.dfsResumeByOwner.get(ownerId) : undefined;
    // A resume only continues a search with the same endpoints; anything else
    // is a fresh plot and must get the direct-line test.
    if(pendingDfs && (closeQuarters || !dfsResumeMatches(pendingDfs, origin, dest))){
      this.dfsResumeByOwner.delete(ownerId!);
      pendingDfs = undefined;
    }

    // Smooth-only resume — same endpoints, skip DFS (buildWalkPath return-1 mid-smooth)
    const smoothOnly = this.tryResumeSmoothOnly(owner, origin, dest, smooth);
    if(smoothOnly){
      return smoothOnly;
    }

    // Shared tick budget already spent (another owner's slice): return Incomplete
    // without plot-grade hasWalkLineClear — that was the live tar_m02ac spin cost.
    if(isPathPlanBudgetExhausted()){
      const stub = new ComputedPath(owner);
      stub.incomplete = true;
      stub.points = [];
      if(pendingDfs){
        stub.dfsResume = pendingDfs;
      }
      return stub;
    }

    // Incomplete DFS resume: direct-line already failed when search started —
    // do not re-pay hasClearWalkLine every resume frame.
    if(!pendingDfs && hasClearWalkLine(this.area, origin, dest, owner)){
      // Stage 1: walk-line clear / hasWalkLineClear first (fresh plots only)
      this.clearSmoothSession(ownerId);
      return ComputedPath.FromPointsList([originPoint, destPoint]);
    }

    // Stage 2: PTH PathPointDFS when path points exist
    if(this.points.length && !closeQuarters){
      // When the game plots a path: each endpoint joins the PTH graph at its
      // closest path point (nearest walk-line reachable node) — one link, no fan-out.
      const closest_origin_point = this.getClosestReachablePathPoint(origin, owner);
      const closest_destination_point = this.getClosestReachablePathPoint(dest, owner);
      if(!closest_origin_point || !closest_destination_point){
        this.clearSmoothSession(ownerId);
        const gridNoPth = this.gridPathToComputed(owner, origin, dest, originPoint, range);
        if(gridNoPth){
          return this.finishWithSmoothSelection(gridNoPth, owner, origin, dest, smooth);
        }
        return this.partialClearPath(owner, origin, dest, originPoint);
      }

      const resume = pendingDfs;
      // Shared tick budget; 0 means unlimited in pathPointDfsSearch — never pass 0.
      const searchBudget = takePathPlanSearchBudgetMs();
      if(searchBudget <= 0){
        this.clearSmoothSession(ownerId);
        // Empty Incomplete — callers must resume next tick, not drive a stay-put hop.
        const stub = new ComputedPath(owner);
        stub.incomplete = true;
        stub.points = [];
        if(resume){
          stub.dfsResume = resume;
          this.dfsResumeByOwner.set(ownerId!, resume);
        }
        return stub;
      }

      // PTH static edge table backs PathPoint.hasLOS during the DFS.
      ensurePthStaticEdgeTable(this.area, this.points, getPathPersonalSpace(owner));

      const remaining = Math.min(
        PATH_PLAN_SEARCH_SLICE_MS,
        pathPlanBudgetRemainingMs()
      );
      if(remaining <= 0){
        this.clearSmoothSession(ownerId);
        const stub = new ComputedPath(owner);
        stub.incomplete = true;
        stub.points = [];
        if(resume){
          stub.dfsResume = resume;
          this.dfsResumeByOwner.set(ownerId!, resume);
        }
        return stub;
      }
      // Temporary endpoint links go onto the shared PTH nodes only for the
      // duration of the search, and always come off again.
      originPoint.connections = [closest_origin_point];
      closest_origin_point.addConnection(originPoint);
      closest_destination_point.addConnection(destPoint);
      destPoint.addConnection(closest_destination_point);

      const path = new ComputedPath(owner, originPoint, destPoint);
      path.setOwner(owner);
      try{
        path.search({
          resume,
          timeBudgetMs: remaining,
        });
      }finally{
        closest_origin_point.removeConnection(originPoint);
        closest_destination_point.removeConnection(destPoint);
      }

      if(ownerId != null){
        if(path.dfsResume){
          this.dfsResumeByOwner.set(ownerId, path.dfsResume);
        }else{
          this.dfsResumeByOwner.delete(ownerId);
        }
      }

      if(path.points.length){
        // Incomplete DFS — defer SmoothSelection until search finishes
        if(path.incomplete){
          path.realtime = true;
          path.timer = Math.min(path.timer || 20, 8);
          this.clearSmoothSession(ownerId);
          return path;
        }
        return this.finishWithSmoothSelection(path, owner, origin, dest, smooth);
      }

      this.clearSmoothSession(ownerId);
      // Out of time before the first point: the search goes on next tick. It
      // hasn't shown that there is no way.
      if(path.incomplete) return path;
      const gridAfterPth = this.gridPathToComputed(owner, origin, dest, originPoint, range);
      if(gridAfterPth){
        return this.finishWithSmoothSelection(gridAfterPth, owner, origin, dest, smooth);
      }
      return this.partialClearPath(owner, origin, dest, originPoint);
    }

    // Stage 3: no PTH, or a fighter near its goal — buildGridPath
    this.clearSmoothSession(ownerId);
    const gridPath = this.gridPathToComputed(owner, origin, dest, originPoint, range);
    if(gridPath){
      return this.finishWithSmoothSelection(gridPath, owner, origin, dest, smooth);
    }
    return this.partialClearPath(owner, origin, dest, originPoint);
  }

  private endpointsMatch(
    a: Vector3,
    b: Vector3,
    epsSq: number = 0.01
  ): boolean {
    return a.distanceToSquared(b) <= epsSq;
  }

  private clearSmoothSession(ownerId: number | undefined){
    if(ownerId == null) return;
    this.smoothResumeByOwner.delete(ownerId);
    this.smoothCornerResumeByOwner.delete(ownerId);
    this.smoothSessionByOwner.delete(ownerId);
  }

  /**
   * Drop every in-progress plot (DFS resume and smoothing session) held for
   * an owner. Called when its move action ends so a later plot starts fresh.
   */
  clearOwnerPlanState(ownerId: number | undefined){
    if(ownerId == null) return;
    this.dfsResumeByOwner.delete(ownerId);
    this.clearSmoothSession(ownerId);
  }

  /** True when SmoothSelection or SmoothCorner session is held for owner. */
  hasPendingSmoothSession(ownerId: number | undefined): boolean {
    if(ownerId == null) return false;
    return this.smoothSessionByOwner.has(ownerId);
  }

  /**
   * Continue SmoothSelection / SmoothCorner without re-running PathPointDFS when
   * the prior frame returned mid-pipeline.
   */
  private tryResumeSmoothOnly(
    owner: GameObject,
    origin: Vector3,
    dest: Vector3,
    smooth: boolean
  ): ComputedPath | undefined {
    const ownerId = owner?.id;
    if(ownerId == null) return undefined;
    const session = this.smoothSessionByOwner.get(ownerId);
    if(!session) return undefined;
    if(
      !this.endpointsMatch(session.origin, origin) ||
      !this.endpointsMatch(session.dest, dest)
    ){
      this.clearSmoothSession(ownerId);
      return undefined;
    }

    const pathPoints = session.points.map((v) => {
      const p = PathPoint.FromVector3(v);
      p.setArea(this.area);
      return p;
    });
    if(pathPoints.length){
      pathPoints[pathPoints.length - 1].end = true;
    }
    const path = ComputedPath.FromPointsList(pathPoints);
    path.setOwner(owner);

    if(session.stage === "corner"){
      return this.finishWithCornerPass(
        path, owner, origin, dest, smooth,
        session.cornerResume ?? this.smoothCornerResumeByOwner.get(ownerId)
      );
    }

    const resume = this.smoothResumeByOwner.get(ownerId);
    return this.finishWithSmoothSelection(path, owner, origin, dest, smooth, resume);
  }

  /**
   * Run SmoothSelectionRestartable (~10ms). On timeout, persist resume for next
   * frame; on complete, run budgeted SmoothCornerOptimize.
   */
  private finishWithSmoothSelection(
    path: ComputedPath,
    owner: GameObject,
    origin: Vector3,
    dest: Vector3,
    smooth: boolean,
    resume?: SmoothSelectionResume
  ): ComputedPath {
    const ownerId = owner?.id;
    path.prunePathPoints({
      timeBudgetMs: SMOOTH_SELECTION_BUDGET_MS,
      resume: resume ?? (ownerId != null ? this.smoothResumeByOwner.get(ownerId) : undefined),
    });

    if(path.smoothResume && ownerId != null){
      this.smoothResumeByOwner.set(ownerId, path.smoothResume);
      this.smoothCornerResumeByOwner.delete(ownerId);
      this.smoothSessionByOwner.set(ownerId, {
        origin: origin.clone(),
        dest: dest.clone(),
        points: path.points.map((p) => p.vector.clone()),
        stage: "selection",
      });
      path.realtime = true;
      path.timer = Math.min(path.timer || 20, 8);
      return path;
    }

    if(ownerId != null){
      this.smoothResumeByOwner.delete(ownerId);
    }

    if(!smooth){
      this.clearSmoothSession(ownerId);
      return path;
    }

    return this.finishWithCornerPass(path, owner, origin, dest, smooth);
  }

  /**
   * Budgeted SmoothCornerOptimize after selection completes.
   */
  private finishWithCornerPass(
    path: ComputedPath,
    owner: GameObject,
    origin: Vector3,
    dest: Vector3,
    _smooth: boolean,
    resume?: SmoothCornerResume
  ): ComputedPath {
    const ownerId = owner?.id;
    path.smoothCorners({
      timeBudgetMs: SMOOTH_SELECTION_BUDGET_MS,
      resume: resume ?? (ownerId != null ? this.smoothCornerResumeByOwner.get(ownerId) : undefined),
    });

    if(path.smoothCornerResume && ownerId != null){
      this.smoothCornerResumeByOwner.set(ownerId, path.smoothCornerResume);
      this.smoothResumeByOwner.delete(ownerId);
      this.smoothSessionByOwner.set(ownerId, {
        origin: origin.clone(),
        dest: dest.clone(),
        points: path.points.map((p) => p.vector.clone()),
        stage: "corner",
        cornerResume: path.smoothCornerResume,
      });
      path.realtime = true;
      path.timer = Math.min(path.timer || 20, 8);
      return path;
    }

    this.clearSmoothSession(ownerId);
    return path;
  }

  /**
   * Convert buildGridPath world points into a ComputedPath, or undefined.
   */
  private gridPathToComputed(
    owner: GameObject,
    origin: Vector3,
    dest: Vector3,
    originPoint: PathPoint,
    range: number
  ): ComputedPath | undefined {
    const perspace = getPathPersonalSpace(owner as Creature);
    const world = buildGridPath(this.area, origin, dest, {
      owner,
      personalSpace: perspace,
      range,
    });
    if(!world?.length || world.length < 2){
      return undefined;
    }
    const points = world.map((v, idx) => {
      const p = PathPoint.FromVector3(v);
      p.setArea(this.area);
      if(idx === world.length - 1) p.end = true;
      return p;
    });
    // Ensure origin matches
    points[0] = originPoint;
    return ComputedPath.FromPointsList(points);
  }

  /**
   * No way there: go straight towards it as far as the line is clear. When the
   * line leaves the walkable ground itself, the walker stays where it is.
   */
  private partialClearPath(
    owner: GameObject,
    origin: Vector3,
    dest: Vector3,
    originPoint: PathPoint
  ): ComputedPath {
    const options = {
      owner,
      personalSpace: getPathPersonalSpace(owner as Creature),
      checkCreatures: true,
    };
    const leavesGround = hasWalkLineClear(this.area, origin, dest, options).code === WalkLineHitCode.NonWalk;
    const clear = leavesGround ? origin : farthestClearPoint(this.area, origin, dest, options);
    if(clear.distanceToSquared(origin) < 0.01){
      // Stay-put path — never return empty (buildHelperLine / movers expect points)
      const stay = PathPoint.FromVector3(origin);
      stay.setArea(this.area);
      stay.end = true;
      const stayPath = ComputedPath.FromPointsList([originPoint, stay]);
      stayPath.partial = true;
      return stayPath;
    }
    const clearPoint = PathPoint.FromVector3(clear);
    clearPoint.setArea(this.area);
    clearPoint.end = true;
    const path = ComputedPath.FromPointsList([originPoint, clearPoint]);
    path.partial = true;
    return path;
  }

  reset(){
    this.points.map( (p) => {
      p.reset();
    })
  }

}
