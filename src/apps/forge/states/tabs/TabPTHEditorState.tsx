import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import { TabPTHEditor } from "@apps/forge/components/tabs/tab-pth-editor/TabPTHEditor";
import { CameraFocusMode, GroupType, ObjectType, UI3DRenderer, UI3DRendererEventListenerTypes } from "@apps/forge/UI3DRenderer";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import * as KotOR from "@apps/forge/KotOR";
import * as THREE from 'three';
import { Box3, type Intersection, Plane, Raycaster, Vector3 } from "@math";
import { gffFromSnapshot, snapshotGff } from "@apps/forge/helpers/gffUndoSnapshot";
import { pthCanLoadRoomModels } from "@apps/forge/helpers/pthMap2D";
import { utxShouldShow3DPreview } from "@apps/forge/helpers/utxPreview3D";
import { forgeViewportSettings } from "@apps/forge/settings/forgeEditorsSettings";
import {
  ModelViewerLayerKey,
  ModelViewerLayerVisibility,
  TabModelViewerState,
} from "@apps/forge/states/tabs/TabModelViewerState";

const POINT_OFFSET_HEIGHT = 1;

export enum TabPTHEditorControlMode {
  SELECT = 0,
  ADD_POINT = 1,
  ADD_CONNECTION = 2,
  PAN = 3,
};

export class TabPTHEditorState extends TabState {
  tabName: string = `PTH`;
  blueprint: KotOR.GFFObject;

  points: KotOR.PathPoint[] = [];
  ui3DRenderer: UI3DRenderer;
  pathHelperGroup: THREE.Group;
  pointMeshes: THREE.Mesh[] = [];
  connectionLines: THREE.LineSegments;
  layout: KotOR.LYTObject;
  layoutModels: KotOR.OdysseyModel3D[] = [];
  walkmeshes: KotOR.OdysseyWalkMesh[] = [];
  modelViewerLayerVisibility: ModelViewerLayerVisibility = { ...forgeViewportSettings.get().layers };
  roomsLoaded: boolean = false;
  fitPathMap?: () => void;

  controlMode: TabPTHEditorControlMode = TabPTHEditorControlMode.SELECT;
  selectedPointIndex: number = -1;

  box3: Box3 = new Box3();
  center: Vector3 = new Vector3();

  selectedPointA: KotOR.PathPoint;
  selectedPointB: KotOR.PathPoint;
  
  // Ghost preview for point placement
  ghostPreviewMesh: THREE.Mesh;
  previewPosition: Vector3 = new Vector3();
  previewValid: boolean = false;

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    
    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.windowPower = forgeViewportSettings.get().windPower;
    this.ui3DRenderer.setCameraFocusMode(CameraFocusMode.SELECTABLE);
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));

    // Create a group to hold all path visualization elements
    this.pathHelperGroup = new THREE.Group();
    this.ui3DRenderer.scene.add(this.pathHelperGroup);

    this.setContentView(<TabPTHEditor tab={this}></TabPTHEditor>);
    this.openFile();
    this.saveTypes = [
      {
        description: 'Odyssey Pathfinding Blueprint',
        accept: {
          'application/octet-stream': ['.pth']
        }
      }
    ];
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onSelect', this.onSelect.bind(this));

    // Listen to transform controls changes to update point positions
    this.onTransformControlsChange = this.onTransformControlsChange.bind(this);
    this.onTransformControlsMouseDown = this.onTransformControlsMouseDown.bind(this);
    if(this.ui3DRenderer.transformControls){
      this.bindTransformControlsHistory();
    } else {
      this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onCanvasAttached', () => {
        this.bindTransformControlsHistory();
        if(this.roomsLoaded){
          this.updateCameraFocus();
        }
      });
    }

    // Create ghost preview mesh
    const ghostGeometry = new THREE.SphereGeometry(0.5, 16, 16);
    const ghostMaterial = new THREE.MeshBasicMaterial({ 
      color: 0x00ff00,
      wireframe: false,
      transparent: true,
      opacity: 0.5
    });
    this.ghostPreviewMesh = new THREE.Mesh(ghostGeometry, ghostMaterial);
    this.ghostPreviewMesh.visible = false;
    this.pathHelperGroup.add(this.ghostPreviewMesh);
    this.registerGpuViews();

    this.addEventListener('onKeyUp', (e: KeyboardEvent) => {
      if(e.key === 'Escape'){
        this.setControlMode(TabPTHEditorControlMode.SELECT);
        this.selectPoint(-1);
        this.ui3DRenderer.selectObject(undefined);
      } else if(e.key === 'Delete'){
        this.deleteSelectedPoint();
      }
    });
  }

  /** The path as the WebGPU viewport draws it: point spheres (picking selects their mesh) and cyan connections. */
  private registerGpuViews(): void {
    const tab = this;
    this.ui3DRenderer.gpuMarkers.set('pth', function* (): Generator<KotOR.ForgeMarker> {
      for(const mesh of tab.pointMeshes){
        yield { key: mesh, position: mesh.position, radius: 0.5, color: 0x00ff00, visible: mesh.visible };
      }
      const ghost = tab.ghostPreviewMesh;
      if(ghost?.visible){
        yield { key: ghost, position: ghost.position, radius: 0.5, color: 0x00ff00, opacity: 0.5 };
      }
    });
    this.ui3DRenderer.gpuLines.set('pth', (lines) => {
      if(!this.roomsLoaded) return;
      for(const point of this.points){
        const a = point.vector;
        for(const other of point.connections){
          const b = other.vector;
          lines.segment(a.x, a.y, a.z || 0, b.x, b.y, b.z || 0, 0x00ffff);
        }
      }
    });
  }

  public openFile(file?: EditorFile){
    return new Promise<KotOR.GFFObject>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }
  
      if(file instanceof EditorFile){
        if(this.file != file) {
          this.disposeLayout();
          this.roomsLoaded = false;
          this.file = file;
        }
        this.file.isBlueprint = true;
        this.tabName = this.file.getFilename();

        file.readFile().then( async (response) => {
          this.blueprint = new KotOR.GFFObject(response.buffer);
          this.setPropsFromBlueprint();
          this.roomsLoaded = false;
          this.clearUndoHistory();
          this.processEventListener('onEditorFileLoad', [this]);
          this.notifyPathChanged();
          resolve(this.blueprint);
        });
      }
    });
  }

  public setControlMode(mode: any = 0): void {
    this.controlMode = mode;

    this.ui3DRenderer.disableSelection = mode !== TabPTHEditorControlMode.SELECT;
    if(this.ui3DRenderer.disableSelection){
      this.ui3DRenderer.selectObject(undefined);
    }
    // Show/hide ghost preview based on mode
    if(mode === TabPTHEditorControlMode.ADD_POINT){
      this.ghostPreviewMesh.visible = this.previewValid;
    } else {
      this.ghostPreviewMesh.visible = false;
    }
    
    // Clear selection when switching modes
    if(mode !== TabPTHEditorControlMode.ADD_CONNECTION){
      this.selectedPointA = undefined as any;
      this.selectedPointB = undefined as any;
    }
    
    // Detach transform controls when not in SELECT mode
    if(mode !== TabPTHEditorControlMode.SELECT){
      this.ui3DRenderer.transformControls.detach();
      this.selectedPointIndex = -1;
    }
    
    this.processEventListener('onControlModeChange', [mode]); 
  }

  notifyPathChanged(): void {
    this.processEventListener('onPathChanged', [this]);
  }

  private bindTransformControlsHistory(): void {
    const controls = this.ui3DRenderer.transformControls;
    if(!controls) return;
    controls.addEventListener('change', this.onTransformControlsChange);
    controls.addEventListener('mouseDown', this.onTransformControlsMouseDown);
  }

  private markUnsaved(): void {
    if(this.file){
      this.file.unsaved_changes = true;
      this.editorFileUpdated();
    }
  }

  public setPropsFromBlueprint(): void {

    /**
     * Parse the Path Points
     */
    if(this.blueprint.RootNode.hasField('Path_Points')){
      const pathPoints = this.blueprint.getFieldByLabel('Path_Points').getChildStructs();
      for(let i = 0, len = pathPoints.length; i < len; i++){
        this.points[i] = KotOR.PathPoint.FromGFFStruct(pathPoints[i]);
        this.points[i].id = i;
      }
    }

    /**
     * Parse the Path Connections
     */
    if(this.blueprint.RootNode.hasField('Path_Conections')){
      const pathConnections = this.blueprint.getFieldByLabel('Path_Conections').getChildStructs();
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

    // Update visualization after parsing
    this.updatePathVisualization();
    this.notifyPathChanged();
  }

  private updateCameraFocus(): void {
    this.box3 = new Box3();
    for(let i = 0; i < this.points.length; i++){
      this.box3.expandByPoint(this.points[i].vector);
    }
    if(this.box3.isEmpty()){
      this.center.set(0, 0, 0);
    } else {
      this.box3.getCenter(this.center);
    }
    const controls = this.ui3DRenderer.orbitControls;
    if(!controls) return;
    controls.target.copy(this.center);
  }

  private onSelect(intersect: Intersection): void {
    if(this.controlMode === TabPTHEditorControlMode.SELECT){
      // SELECT mode: select points for transform controls
      const pointIndex = pthPointIndexOf(intersect);
      if(pointIndex !== undefined){
        this.selectPoint(pointIndex);
        return;
      }
      this.selectPoint(-1);
    } else if(this.controlMode === TabPTHEditorControlMode.ADD_POINT){
      // POINT mode: add new point on walkable face
      this.handlePointPlacement(intersect);
    } else if(this.controlMode === TabPTHEditorControlMode.ADD_CONNECTION){
      // CONNECTION mode: connect points
      this.handleConnection(intersect);
    }
  }
  
  private handlePointPlacement(_intersect: Intersection | undefined): void {
    const walkableIntersect = this.findWalkableFaceIntersection();
    if(walkableIntersect && walkableIntersect.point){
      this.addPathPoint(walkableIntersect.point);
      return;
    }
    const planeHit = this.findGroundPlaneIntersection();
    if(planeHit){
      this.addPathPoint(planeHit);
    }
  }

  private findGroundPlaneIntersection(): Vector3 | null {
    if(!this.ui3DRenderer.canvas) return null;
    this.ui3DRenderer.raycaster.setFromCamera(KotOR.Mouse.Vector, this.ui3DRenderer.camera);
    const plane = new Plane(new Vector3(0, 0, 1), 0);
    const hit = new Vector3();
    if(this.ui3DRenderer.raycaster.ray.intersectPlane(plane, hit)){
    hit.z = 0;
      return hit;
    }
    return null;
  }
  
  private handleConnection(intersect: Intersection | undefined): void {
    if(!intersect){
      return;
    }
    
    const pointIndex = pthPointIndexOf(intersect);
    if(pointIndex !== undefined && pointIndex >= 0 && pointIndex < this.points.length){
      const clickedPoint = this.points[pointIndex];
      
      if(!this.selectedPointA){
        // First point selected
        this.selectedPointA = clickedPoint;
        this.selectPoint(pointIndex);
      } else if(this.selectedPointA !== clickedPoint){
        // Second point selected - create connection
        this.selectedPointB = clickedPoint;
        this.connectPoints(this.selectedPointA, this.selectedPointB);
        this.selectedPointA = undefined as any;
        this.selectedPointB = undefined as any;
        this.selectPoint(-1);
      } else {
        // Clicked same point - deselect
        this.selectedPointA = undefined as any;
        this.selectPoint(-1);
      }
    } else {
      // Clicked empty space - deselect
      this.selectedPointA = undefined as any;
      this.selectPoint(-1);
    }
  }
  
  private findWalkableFaceIntersection(): Intersection | null {
    if(!this.ui3DRenderer.canvas) return null;
    
    this.ui3DRenderer.raycaster.setFromCamera(KotOR.Mouse.Vector, this.ui3DRenderer.camera);
    
    let closestIntersection: Intersection | null = null;
    let closestDistance = Infinity;
    
    // Raycast against all walkmeshes
    for(let i = 0; i < this.layoutModels.length; i++){
      const model = this.layoutModels[i];
      
      if(model.wok){
        model.updateMatrixWorld(true);
        
        // Get walkable faces
        const tempBox = new Box3();
        const rayOrigin = this.ui3DRenderer.raycaster.ray.origin.clone();
        tempBox.setFromCenterAndSize(rayOrigin, new Vector3(100, 100, 2000));
        let faces = model.wok.getAABBCollisionFaces(tempBox);
        
        if(!faces || faces.length === 0){
          faces = model.wok.walkableFaces;
        }
        
        const intersects = model.wok.raycast(this.ui3DRenderer.raycaster, model.wok.walkableFaces);
        
        if(intersects && intersects.length > 0){
          for(let j = 0; j < intersects.length; j++){
            const intersect = intersects[j];
            // Only consider walkable faces (materialIndex 7 or 2)
            const face = (intersect as any).face;
            if(face && face.walkCheck){
              if(intersect.distance < closestDistance){
                closestDistance = intersect.distance;
                closestIntersection = intersect;
              }
            }
          }
        }
      }
    }
    
    return closestIntersection;
  }
  
  private updateGhostPreview(): void {
    if(this.controlMode !== TabPTHEditorControlMode.ADD_POINT){
      this.ghostPreviewMesh.visible = false;
      return;
    }
    
    if(!this.ui3DRenderer.canvas) return;
    
    const walkableIntersect = this.findWalkableFaceIntersection();
    if(walkableIntersect && walkableIntersect.point){
      this.previewPosition.copy(walkableIntersect.point);
      this.previewPosition.z += POINT_OFFSET_HEIGHT;
      this.ghostPreviewMesh.position.copy(this.previewPosition);
      this.ghostPreviewMesh.visible = true;
      this.previewValid = true;
      return;
    }
    const planeHit = this.findGroundPlaneIntersection();
    if(planeHit){
      this.ghostPreviewMesh.position.set(planeHit.x, planeHit.y, POINT_OFFSET_HEIGHT);
      this.ghostPreviewMesh.visible = true;
      this.previewValid = true;
    } else {
      this.ghostPreviewMesh.visible = false;
      this.previewValid = false;
    }
  }
  
  addPathPoint(position: Vector3): void {
    const newPoint = new KotOR.PathPoint({
      id: this.points.length,
      connections: [],
      first_connection: 0,
      num_connections: 0,
      vector: position.clone()
    });
    newPoint.vector.z += POINT_OFFSET_HEIGHT; // Offset above surface

    this.captureUndoSnapshot();
    this.points.push(newPoint);
    this.updatePathVisualization();
    this.markUnsaved();
    this.notifyPathChanged();
  }
  
  connectPoints(pointA: KotOR.PathPoint, pointB: KotOR.PathPoint): void {
    if(!pointA || !pointB || pointA === pointB) return;

    this.captureUndoSnapshot();
    const alreadyConnected = pointA.connections.indexOf(pointB) >= 0;
    if(alreadyConnected){
      pointA.removeConnection(pointB);
      pointB.removeConnection(pointA);
    } else {
      pointA.addConnection(pointB);
    }
    this.updatePathVisualization();
    this.markUnsaved();
    this.notifyPathChanged();
  }
  
  deleteSelectedPoint(): void {
    // Only delete in SELECT mode
    if(this.controlMode !== TabPTHEditorControlMode.SELECT) return;
    
    const pointToDelete = this.points[this.selectedPointIndex];
    if(!pointToDelete) return;

    this.captureUndoSnapshot();

    // Drop both ends of every edge — neighbors keep reverse refs otherwise and lines linger.
    const connections = pointToDelete.connections.slice();
    for(let i = 0; i < connections.length; i++){
      const connection = connections[i];
      pointToDelete.removeConnection(connection);
      connection.removeConnection(pointToDelete);
    }
    
    // Remove the point from the array
    this.points.splice(this.selectedPointIndex, 1);
    
    // Update IDs for remaining points
    for(let i = 0; i < this.points.length; i++){
      this.points[i].id = i;
    }
    
    // Clear selection
    this.selectPoint(-1);
    
    // Update visualization
    this.updatePathVisualization();
    this.markUnsaved();
    this.notifyPathChanged();
  }

  selectPoint(pointIndex: number = -1): void {
    this.selectedPointIndex = pointIndex;
    const controls = this.ui3DRenderer.transformControls;
    if(controls){
      controls.detach();
    }
    const point = this.points[pointIndex];
    if(point && this.roomsLoaded && controls){
      const mesh = this.pointMeshes[pointIndex] as THREE.Mesh;
      if(mesh){
        controls.attach(mesh);
        controls.size = 0.5;
        controls.showZ = false;
      }
    }
    this.notifyPathChanged();
  }
  
  private onTransformControlsMouseDown(): void {
    if(this.selectedPointIndex < 0) return;
    this.captureCoalescedUndo(`pth-move:${this.selectedPointIndex}`);
  }

  private onTransformControlsChange(): void {
    if(this.selectedPointIndex < 0 || this.selectedPointIndex >= this.points.length) return;
    
    const mesh = this.pointMeshes[this.selectedPointIndex] as THREE.Mesh;
    if(!mesh) return;
    
    const point = this.points[this.selectedPointIndex];
    if(!point) return;

    this.captureCoalescedUndo(`pth-move:${this.selectedPointIndex}`);
    
    // Update point vector from mesh position
    point.vector.copy(mesh.position);
    
    // Update connection lines
    this.updateConnectionLines();
    this.markUnsaved();
    this.notifyPathChanged();
  }

  movePointXY(index: number, x: number, y: number): void {
    const point = this.points[index];
    if(!point) return;
    this.captureCoalescedUndo(`pth-move:${index}`);
    point.vector.x = x;
    point.vector.y = y;
    this.markUnsaved();
    this.notifyPathChanged();
  }
  
  private updateConnectionLines(): void {
    if(!this.connectionLines) return;
    
    const positions: number[] = [];
    const colors: number[] = [];
    
    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];
      for(let j = 0; j < point.connections.length; j++){
        const connectedPoint = point.connections[j];
        
        // Add line from current point to connected point
        positions.push(
          point.vector.x, point.vector.y, point.vector.z || 0,
          connectedPoint.vector.x, connectedPoint.vector.y, connectedPoint.vector.z || 0
        );
        
        // Add colors (cyan for connections)
        colors.push(
          0, 1, 1, // cyan
          0, 1, 1  // cyan
        );
      }
    }
    
    if(positions.length > 0){
      const positionArray = new Float32Array(positions);
      const colorArray = new Float32Array(colors);
      
      const positionAttribute = this.connectionLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      if(positionAttribute && positionAttribute.array.length === positionArray.length){
        // Update existing attribute
        (positionAttribute.array as Float32Array).set(positionArray);
        positionAttribute.needsUpdate = true;
      } else {
        // Recreate attribute if size changed
        this.connectionLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positionArray, 3));
      }
      
      const colorAttribute = this.connectionLines.geometry.getAttribute('color') as THREE.BufferAttribute;
      if(colorAttribute && colorAttribute.array.length === colorArray.length){
        // Update existing attribute
        (colorAttribute.array as Float32Array).set(colorArray);
        colorAttribute.needsUpdate = true;
      } else {
        // Recreate attribute if size changed
        this.connectionLines.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colorArray, 3));
      }
    }
  }

  private updatePathVisualization(): void {
    if(!this.roomsLoaded){
      return;
    }
    // Clear existing meshes
    this.pointMeshes.forEach(mesh => {
      this.ui3DRenderer.selectable.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
    this.pointMeshes = [];

    // Remove existing connection lines
    if(this.connectionLines){
      this.pathHelperGroup.remove(this.connectionLines);
      this.connectionLines.geometry.dispose();
      (this.connectionLines.material as THREE.Material).dispose();
      this.connectionLines = undefined as any;
    }

    if(this.points.length === 0) return;

    // Create shared material for points (geometry will be created per mesh)
    const pointMaterial = new THREE.MeshBasicMaterial({ 
      color: 0x00ff00,
      wireframe: false
    });

    // Create visual indicators for each point
    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];
      const sphereGeometry = new THREE.SphereGeometry(0.5, 16, 16);
      const sphere = new THREE.Mesh(sphereGeometry, pointMaterial);
      sphere.position.set(point.vector.x, point.vector.y, point.vector.z || 0);
      sphere.userData.pointIndex = i;
      this.ui3DRenderer.selectable.add(sphere);
      this.pointMeshes.push(sphere);
    }

    // Create lines for connections
    const connectionGeometry = new THREE.BufferGeometry();
    const positions: number[] = [];
    const colors: number[] = [];

    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];
      for(let j = 0; j < point.connections.length; j++){
        const connectedPoint = point.connections[j];
        
        // Add line from current point to connected point
        positions.push(
          point.vector.x, point.vector.y, point.vector.z || 0,
          connectedPoint.vector.x, connectedPoint.vector.y, connectedPoint.vector.z || 0
        );
        
        // Add colors (cyan for connections)
        colors.push(
          0, 1, 1, // cyan
          0, 1, 1  // cyan
        );
      }
    }

    if(positions.length > 0){
      connectionGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      connectionGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      
      const connectionMaterial = new THREE.LineBasicMaterial({
        vertexColors: true,
        linewidth: 2
      });
      
      this.connectionLines = new THREE.LineSegments(connectionGeometry, connectionMaterial);
      this.pathHelperGroup.add(this.connectionLines);
    }
  }

  public async loadRoomModels(): Promise<boolean> {
    if(!pthCanLoadRoomModels(utxShouldShow3DPreview())){
      return false;
    }
    await this.loadLayoutFile();
    this.roomsLoaded = true;
    this.ui3DRenderer.enabled = true;
    this.updatePathVisualization();
    this.updateCameraFocus();
    this.ui3DRenderer.render();
    this.processEventListener('onRoomsLoaded', [this]);
    return true;
  }

  public unloadRoomModels(): void {
    this.roomsLoaded = false;
    this.disposeLayout();
    this.ui3DRenderer.enabled = false;
    if(this.ui3DRenderer.transformControls){
      this.ui3DRenderer.transformControls.detach();
    }
    this.processEventListener('onRoomsLoaded', [this]);
    this.notifyPathChanged();
  }

  private async loadLayoutFile(): Promise<void> {
    if(!this.file) return;
    if(!utxShouldShow3DPreview()) return;

    try {
      // Get the resref (filename without extension) from the PTH file
      const pthResref = this.file.resref;
      
      if(!pthResref) return;

      // Use ResourceLoader to load the LYT file with the same name
      const lytBuffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.lyt, pthResref);
      
      if(lytBuffer && lytBuffer.length > 0){
        // Parse the LYT file
        this.layout = new KotOR.LYTObject(lytBuffer);
        
        // Load room models
        await this.loadLayoutRooms();
      }
    } catch (error) {
      // LYT file doesn't exist or couldn't be loaded - that's okay
      console.log('Could not load LYT file:', error);
    }
  }

  private async loadLayoutRooms(): Promise<void> {
    // Clear existing room meshes only — do not wipe this.layout (needed below).
    this.disposeLayoutModels();

    if(!this.layout || !this.layout.rooms || this.layout.rooms.length === 0) return;
    if(!utxShouldShow3DPreview()) return;

    // Load each room model
    for(let i = 0; i < this.layout.rooms.length; i++){
      const room = this.layout.rooms[i];
      try {
        const mdl = await KotOR.MDLLoader.loader.load(room.name);
        if(mdl){
          const model = await KotOR.OdysseyModel3D.FromMDL(mdl, {
            context: this.ui3DRenderer,
            manageLighting: true,
            mergeStatic: true,
            disableMatrixUpdate: false,
            editorMode: true
          });
          if(model){
            model.position.copy(room.position);
            
            // Load walkmesh for the room
            try {
              const wokBuffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.wok, room.name.toLowerCase());
              if(wokBuffer && wokBuffer.length > 0){
                const wok = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(wokBuffer));
                model.wok = wok;
                this.ui3DRenderer.unselectable.add(KotOR.WalkmeshRenderAdapter.for(wok).mesh);
                this.walkmeshes.push(wok);
              }
            } catch (wokError) {
              // Walkmesh might not exist for this room - that's okay
              console.log(`No walkmesh found for room: ${room.name}`);
            }
            
            this.ui3DRenderer.addObjectToGroup(model, GroupType.ROOMS);
            this.layoutModels.push(model);
          }
        }
      } catch (error) {
        console.warn(`Could not load room model: ${room.name}`, error);
      }
    }

    // Load textures
    try {
      await KotOR.TextureLoader.LoadQueue();
    } catch (e) {
      console.warn('TabPTHEditorState: texture queue failed', e);
    }

    // Update point Z positions based on walkmesh raycasting
    await this.updatePointsFromWalkmesh();
    this.refreshModelViewerLayers();
  }

  refreshModelViewerLayers(): void {
    TabModelViewerState.applyModelViewerLayers(undefined, this.modelViewerLayerVisibility, {
      layoutGroup: this.ui3DRenderer.group.rooms,
      lightHelpers: this.ui3DRenderer.group.light_helpers,
    });

    for (let i = 0; i < this.layoutModels.length; i++) {
      TabModelViewerState.applyModelViewerLayers(this.layoutModels[i], this.modelViewerLayerVisibility);
    }

    for (let i = 0; i < this.walkmeshes.length; i++) {
      const walkmesh = this.walkmeshes[i];
      if (walkmesh) {
        KotOR.WalkmeshRenderAdapter.for(walkmesh).mesh.visible = this.modelViewerLayerVisibility.walkmeshes;
      }
    }

    this.ui3DRenderer.render();
  }

  setLayerVisibility(key: ModelViewerLayerKey, visible: boolean): void {
    if (this.modelViewerLayerVisibility[key] === visible) return;
    this.modelViewerLayerVisibility[key] = visible;
    this.refreshModelViewerLayers();
    this.processEventListener('onModelViewerLayersChange', [this]);
  }

  toggleLayerVisibility(key: ModelViewerLayerKey): void {
    this.setLayerVisibility(key, !this.modelViewerLayerVisibility[key]);
  }

  setWindPower(power: 0 | 1 | 2): void {
    if (this.ui3DRenderer.windowPower === power) return;
    this.ui3DRenderer.windowPower = power;
    this.processEventListener('onModelViewerLayersChange', [this]);
  }

  private async updatePointsFromWalkmesh(): Promise<void> {
    if(this.points.length === 0 || this.layoutModels.length === 0) return;

    const raycaster = new Raycaster();
    const rayDirection = new Vector3(0, 0, -1); // Point downward
    const rayOrigin = new Vector3();
    const tempBox = new Box3();

    // Loop through all points
    for(let i = 0; i < this.points.length; i++){
      const point = this.points[i];
      let closestIntersection: Intersection | null = null;
      let closestDistance = Infinity;

      // Set ray origin to point position, high above to ensure we start above any geometry
      rayOrigin.set(point.vector.x, point.vector.y, (point.vector.z || 0) + 1000);
      
      raycaster.ray.origin.copy(rayOrigin);
      raycaster.ray.direction.copy(rayDirection);
      raycaster.far = 2000; // Large enough to reach the ground

      // Raycast against all room model walkmeshes
      for(let j = 0; j < this.layoutModels.length; j++){
        const model = this.layoutModels[j];
        
        // Check if model has a walkmesh
        if(model.wok){
          // Update model's world matrix to ensure walkmesh is in correct position
          model.updateMatrixWorld(true);
          
          // Create a small bounding box around the ray origin to get relevant faces
          tempBox.setFromCenterAndSize(rayOrigin, new Vector3(20, 20, 2000));
          let faces = model.wok.getAABBCollisionFaces(tempBox);
          
          // If AABB doesn't return faces, try using all walkable faces
          if(!faces || faces.length === 0){
            faces = model.wok.walkableFaces;
          }
          
          // Raycast against the walkmesh
          const intersects = model.wok.raycast(raycaster, faces);
          
          // Find the closest intersection
          if(intersects && intersects.length > 0){
            for(let k = 0; k < intersects.length; k++){
              const intersect = intersects[k];
              // Only consider intersections that are below the ray origin
              if(intersect.point && intersect.point.z < rayOrigin.z && intersect.distance < closestDistance){
                closestDistance = intersect.distance;
                closestIntersection = intersect;
              }
            }
          }
        }
      }

      // Update point Z position if we found an intersection
      if(closestIntersection && closestIntersection.point){
        point.vector.z = closestIntersection.point.z + POINT_OFFSET_HEIGHT;
      }
    }

    // Update visualization to reflect new Z positions
    this.updatePathVisualization();
  }

  private disposeLayoutModels(): void {
    this.layoutModels.forEach(model => {
      this.ui3DRenderer.removeObjectFromGroup(model, GroupType.ROOMS);
      try {
        model.dispose();
      } catch (e) {
        console.warn('Error disposing layout model:', e);
      }
    });
    this.layoutModels = [];
    this.walkmeshes.forEach((walkmesh) => {
      if(walkmesh){
        // Removes the adapter mesh from its parent and frees its GPU resources.
        KotOR.WalkmeshRenderAdapter.peek(walkmesh)?.dispose();
      }
    });
    this.walkmeshes = [];
  }

  private disposeLayout(): void {
    this.disposeLayoutModels();
    this.layout = undefined as any;
  }
  
  public destroy(): void {
    // Dispose ghost preview
    if(this.ghostPreviewMesh){
      this.pathHelperGroup.remove(this.ghostPreviewMesh);
      this.ghostPreviewMesh.geometry.dispose();
      (this.ghostPreviewMesh.material as THREE.Material).dispose();
    }
    
    super.destroy();
  }

  animate(delta: number = 0){
    // Update ghost preview when in POINT mode
    if(this.controlMode === TabPTHEditorControlMode.ADD_POINT){
      this.updateGhostPreview();
    }
  }

  public show(): void {
    super.show();
    if(this.roomsLoaded){
      this.ui3DRenderer.enabled = true;
      this.ui3DRenderer.render();
    }
  }

  public hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(!!resref && ext == 'pth'){
      this.updateFile();
      return this.blueprint.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  protected captureUndoState(): Uint8Array | undefined {
    this.updateFile();
    return snapshotGff(this.blueprint);
  }

  protected applyUndoState(state: Uint8Array): void {
    this.blueprint = gffFromSnapshot(state);
    this.points = [];
    this.selectedPointIndex = -1;
    this.selectedPointA = undefined as any;
    this.selectedPointB = undefined as any;
    if(this.ui3DRenderer.transformControls){
      this.ui3DRenderer.transformControls.detach();
    }
    this.setPropsFromBlueprint();
    this.markUnsaved();
    this.notifyPathChanged();
  }

  updateFile(){
    const pth = new KotOR.GFFObject();
    pth.FileType = 'PTH ';
    pth.RootNode.type = -1;

    const root = pth.RootNode;
    if(!root) return;

    const pathConnectionsField = root.addField( new KotOR.GFFField(KotOR.GFFDataType.LIST, 'Path_Conections') );
    const pathPointsField = root.addField( new KotOR.GFFField(KotOR.GFFDataType.LIST, 'Path_Points') );
    let connIdx = 0;
    for(let i = 0, len = this.points.length; i < len; i++){
      const point = this.points[i];
      const pathPointStruct = new KotOR.GFFStruct(2);
      pathPointStruct.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'First_Conection', connIdx ) );
      pathPointStruct.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'Conections', point.connections.length ) );
      pathPointStruct.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'X', point.vector.x ) );
      pathPointStruct.addField( new KotOR.GFFField(KotOR.GFFDataType.FLOAT, 'Y', point.vector.y ) );
      pathPointsField?.addChildStruct(pathPointStruct);
      
      for(let j = 0; j < point.connections.length; j++){
        const pathConnectionStruct = new KotOR.GFFStruct(3);
        const destinationPoint = point.connections[j];
        const destinationIndex = this.points.indexOf(destinationPoint);
        pathConnectionStruct.addField( new KotOR.GFFField(KotOR.GFFDataType.DWORD, 'Destination', destinationIndex ) );
        pathConnectionsField?.addChildStruct(pathConnectionStruct);
        connIdx++;
      }
    }

    this.blueprint = pth;
  }
}

/** The path point a selection names: the viewport hands over the picked object (or a raycast hit holding it). */
function pthPointIndexOf(picked: unknown): number | undefined {
  const object = (picked as { object?: THREE.Object3D } | undefined)?.object ?? (picked as THREE.Object3D | undefined);
  const index = object?.userData?.pointIndex;
  return typeof index === 'number' ? index : undefined;
}
