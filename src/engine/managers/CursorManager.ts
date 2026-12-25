import { Camera, PerspectiveCamera } from "@gpu/scene/Camera";
import { Node, Scene } from "@gpu/scene/Node";
import type { GUISprite } from "@engine/gui/GUIDrawState";

import { Box3, Raycaster, Vector3 } from "@math";
import { Mouse } from "@engine/controls/Mouse";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { GameEngineType } from "@core/enums/engine";
import { EngineMode } from "@engine/enums/engine";
import type { MenuManager } from "@engine/managers/MenuManager";
import { GameState } from "@engine/runtime/GameState";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { isSceneNode } from "@engine/render/sceneNode";
import { getClientCombatMode } from "@engine/combat/combatEngagement";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";
import { rayHitFloorPolygon } from "@engine/module/triggerPick";
import { GUINode } from "@engine/gui/GUINode";


/** ProcessInput pick range (√900) — XY distance player↔object. */
export const MOUSE_PICK_RANGE = 30;
export const MOUSE_PICK_RANGE_SQ = MOUSE_PICK_RANGE * MOUSE_PICK_RANGE;

/** clear / scale floor distance (√900). */
export const RETICLE_MAX_DISTANCE = 30;
export const RETICLE_MAX_DISTANCE_SQ = 900;

/** World sprite scale that maps to base size 0x40 (64px). */
export const RETICLE_BASE_WORLD_SCALE = 0.5;

export type ReticleKind = 'creature' | 'object';

export type ReticleStyle = {
	/** CursorManager material key */
	material: 'reticleF' | 'reticleH' | 'reticleF2' | 'reticleH2' | 'reticleCombat';
	/** Friendly vs hostile (arrow / nameplate) */
	hostile: boolean;
};

/**
 * combat-reticle size pulse.
 * Timer -1 → start 0.5s swell; while > 0 add up to +64px; then settle.
 */
export class CombatReticlePulse {
	/** -1 = armed to swell, 0 = idle, >0 = pulsing */
	timer: number = 0;

	/** Call when selected target or combat-mode style becomes combatreticle. */
	arm(){
		if(this.timer === 0){
			this.timer = -1;
		}
	}

	reset(){
		this.timer = 0;
	}

	/**
	 * @returns extra pixel size to add this frame
	 */
	update(delta: number, usingCombatReticle: boolean): number {
		if(!usingCombatReticle){
			this.timer = 0;
			return 0;
		}
		if(this.timer <= 0){
			if(this.timer !== -1){
				return 0;
			}
			this.timer = 0.5;
			return 0x40;
		}
		this.timer -= delta;
		if(this.timer <= 0){
			this.timer = 0;
			return 0;
		}
		return Math.floor(this.timer * 128);
	}
}

/**
 * Manages the in-game cursor, reticles, and selection/hover logic.
 *
 * : UpdateStickyTarget
 * UpdateIndicator — distance size, combatreticle pulse, off-screen hide.
 * Mouse hover/click pick: ProcessInput
 * Camera HitCheck then GetStickyMouseThreshhold sticky fallback.
 *
 * @file CursorManager.ts
 * @author KobaltBlu
 * @license GPLv3
 */
export class CursorManager {
	/** Reference to the active `MenuManager` type for UI state checks */
	static MenuManager: typeof MenuManager;

	/** Texture resref for each named cursor or reticle look (e.g., "default", "attack"). */
	static cursorTextures: Map<string, string> = new Map();

	/** Main cursor shown in the UI layer: a plain node carrying a {@link GUISprite}. */
	static cursor: GUINode;
	/** Primary reticle shown over hovered objects */
	static reticle: GUINode;
	/** Secondary reticle shown over selected objects */
	static reticle2: GUINode;
	/** Set by the in-game overlay while its off-screen edge arrow stands in for the selected reticle. */
	static edgeArrowShown = false;
	/** Directional arrow (friendly/hostile) */
	static arrow: GUINode;

	/** Scene node for the currently selected object (reticle anchor) */
	static selected: Node;
	/** Game module object currently selected */
	static selectedObject: GameObject;
	/** Scene node for the currently hovered object (reticle anchor) */
	static hovered: Node;
	/** Game module object currently hovered */
	static hoveredObject: GameObject;

	/** combat-reticle swell */
	static combatReticlePulse = new CombatReticlePulse();
	static lastCombatReticleTargetId: number = -1;

	/** Subset of module objects considered for selection/hover */
	static visibleObjects: GameObject[];

	static #tmpWorld = new Vector3();
	static #tmpHit = new Vector3();
	static #tmpNdc = new Vector3();
	static #tmpBox = new Box3();

	/**
	 * GetStickyMouseThreshhold / Android
	 * `(screenW/10)² + (screenH/10)²` in viewport pixels².
	 */
	static getStickyMouseThresholdSq(screenWidth: number, screenHeight: number): number {
		const w = screenWidth / 10;
		const h = screenHeight / 10;
		return w * w + h * h;
	}

	/** Squared screen-space distance between mouse and projected reticle. */
	static screenDistanceSq(
		mouseX: number,
		mouseY: number,
		screenX: number,
		screenY: number,
	): number {
		const dx = screenX - mouseX;
		const dy = screenY - mouseY;
		return dx * dx + dy * dy;
	}

	/**
	 * ProcessInput gates after a candidate is resolved:
	 * - XY distance to player < 30
	 * - (player - cam) · (obj - cam) >= 0 in XY (same half-space as the player)
	 */
	static passesMousePickGates(
		player: Vector3,
		camera: Vector3,
		object: Vector3,
		maxDistSq: number = MOUSE_PICK_RANGE_SQ,
	): boolean {
		const dx = object.x - player.x;
		const dy = object.y - player.y;
		if(dx * dx + dy * dy > maxDistSq){
			return false;
		}
		const px = player.x - camera.x;
		const py = player.y - camera.y;
		const ox = object.x - camera.x;
		const oy = object.y - camera.y;
		return px * ox + py * oy >= 0;
	}

	/**
	 * pixel size from distance².
	 * Creatures shrink with ×48 toward min 16; doors/placeables/triggers ×32 toward min 32.
	 */
	static getReticlePixelSize(distSq: number, kind: ReticleKind): number {
		const base = 0x40;
		if(distSq >= RETICLE_MAX_DISTANCE_SQ){
			return kind === 'creature' ? 0x10 : 0x20;
		}
		if(distSq > 25){
			const shrink = kind === 'creature' ? 48 : 32;
			return Math.max(
				kind === 'creature' ? 0x10 : 0x20,
				base - Math.floor((Math.sqrt(distSq) - 5) * 0.04 * shrink)
			);
		}
		return base;
	}

	static pixelSizeToWorldScale(pixelSize: number): number {
		return (pixelSize / 0x40) * RETICLE_BASE_WORLD_SCALE;
	}

	static getReticleKind(object: GameObject | undefined): ReticleKind {
		if(isCreature(object)){
			return 'creature';
		}
		return 'object';
	}

	/**
	 * True when client combat_mode would be set
	 * (— controlled PC client combat-mode bit).
	 */
	static isClientCombatMode(): boolean {
		return getClientCombatMode();
	}

	/**
	 * Hostile for reticle fill.
	 * Creatures: live hostile only (dead → friendly loot).
	 * Placeables: locked + useable + non-plot (dual-flag bash path).
	 * Doors: UpdateStickyTarget dual-flag — object-update 0x10 bits
	 * is_hostile (rep < 90 + faction≠) AND hasTrap (trap visible). Locked/Plot unused.
	 */
	static isReticleHostile(object: GameObject | undefined, observer?: GameObject): boolean {
		if(!object) return false;
		const viewer = observer ?? GameState.PartyManager.getCurrentPlayer();
		if(!viewer) return false;

		if(isCreature(object)){
			const cre = object as Creature;
			if(cre.isDead()) return false;
			return cre.isHostile(viewer);
		}

		if(isPlaceable(object)){
			const plc = object as Placeable;
			if(!plc.isUseable()) return false;
			if(plc.plot || plc.isBodyBag || plc.isCorpse) return false;
			return !!plc.locked;
		}

		if(isDoor(object)){
			const door = object as Door;
			if(!door.trapFlag) return false;
			// Trap visible: global latch or DetectedBy list (WriteGameObjUpdate hasTrap bit)
			if(!door.trapDetected && !door.isTrapDetectedBy(viewer)) return false;
			const rep = GameState.FactionManager.GetReputation(door, viewer);
			if(rep >= 90) return false;
			const doorFac = door.faction?.id ?? door.factionId ?? 0;
			const viewFac = viewer.faction?.id ?? (viewer as Creature).factionId ?? 0;
			return doorFac !== viewFac;
		}

		if(isTrigger(object)){
			return !!object.isHostile?.(viewer);
		}

		return false;
	}

	/** Hover reticle (UpdateStickyTarget): friendlyreticle / hostilereticle */
	static getHoverReticleStyle(object: GameObject | undefined): ReticleStyle {
		const hostile = CursorManager.isReticleHostile(object);
		return {
			hostile,
			material: hostile ? 'reticleH' : 'reticleF',
		};
	}

	/**
	 * Selected reticle (UpdateIndicator): friendlyreticle2 / hostilereticle2 / combatreticle.
	 */
	static getSelectedReticleStyle(object: GameObject | undefined): ReticleStyle {
		const hostile = CursorManager.isReticleHostile(object);
		if(!hostile){
			return { hostile: false, material: 'reticleF2' };
		}
		if(
			isCreature(object) &&
			CursorManager.isClientCombatMode()
		){
			return { hostile: true, material: 'reticleCombat' };
		}
		return { hostile: true, material: 'reticleH2' };
	}

	/**
	 * Initializes cursor/reticle materials and sprites, and loads textures.
	 */
	static async init(){
		const tsl = ApplicationProfile.GameKey == GameEngineType.TSL;
		const looks: [string, string][] = [
			['default', 'gui_mp_defaultU'], ['defaultD', 'gui_mp_defaultD'],
			['select', 'gui_mp_selectU'], ['selectD', 'gui_mp_selectD'],
			['door', 'gui_mp_doorU'], ['doorD', 'gui_mp_doorD'],
			['use', 'gui_mp_useU'], ['useD', 'gui_mp_useD'],
			['talk', 'gui_mp_talkU'], ['talkD', 'gui_mp_talkD'],
			['trap', 'gui_mp_dismineU'], ['trapD', 'gui_mp_dismineD'],
			['attack', tsl ? 'gui_mp_killU' : 'gui_mp_attackU'], ['attackD', tsl ? 'gui_mp_killD' : 'gui_mp_attackD'],
			['reticleF', 'friendlyreticle'], ['reticleF2', 'friendlyreticle2'],
			['reticleH', 'hostilereticle'], ['reticleH2', 'hostilereticle2'],
			['reticleCombat', 'combatreticle'],
			['arrowF', 'friendlyarrow'], ['arrowH', 'hostilearrow'],
		];
		for(const [key, resref] of looks){
			CursorManager.cursorTextures.set(key, resref.toLowerCase());
		}

		CursorManager.cursor = CursorManager.createSprite('default');
		// Unfiltered, texel for pixel, as the games draw their cursor.
		(CursorManager.cursor.userData.guiSprite as GUISprite).pixelated = true;
		CursorManager.cursor.scale.set( 32, 32, 1.0 );
		CursorManager.cursor.position.z = 1;
		commitGuiTransform(CursorManager.cursor);

		CursorManager.setCursor('default');

		CursorManager.reticle = CursorManager.createSprite('reticleF');
		CursorManager.reticle2 = CursorManager.createSprite('reticleF2');
		CursorManager.arrow = CursorManager.createSprite('arrowF');

		CursorManager.reticle.scale.set( 0.5, 0.5, 0.5 );
		CursorManager.reticle.name = 'reticle';
		CursorManager.reticle.renderOrder = 1;
		CursorManager.reticle2.scale.set( 0.5, 0.5, 0.5 );
		CursorManager.reticle2.name = 'reticle2';
		CursorManager.reticle2.renderOrder = 1;
		CursorManager.arrow.scale.set( 32.0, 32.0, 1.0 );
		CursorManager.arrow.name = 'arrow';
		// Hidden until something points it at a target; updateCursor doesn't run
		// under the boot movies, where it showed at the centre of the screen.
		CursorManager.arrow.visible = false;
		commitGuiTransform(CursorManager.arrow);
	}

	/** A node drawing one of the named looks as a unit quad. */
	private static createSprite(look: string): GUINode {
		const node = new GUINode();
		node.userData.guiSprite = {
			texture: CursorManager.cursorTextures.get(look) ?? null,
			color: { r: 1, g: 1, b: 1 },
			opacity: 1,
			minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5,
		} satisfies GUISprite;
		return node;
	}

	/** Switch a cursor or reticle node to a named look. */
	private static setLook(node: GUINode | undefined, look: string): void {
		const texture = CursorManager.cursorTextures.get(look);
		const sprite = node?.userData.guiSprite as GUISprite | undefined;
		if(texture && sprite) sprite.texture = texture;
	}

	/**
	 * Sets the current cursor look by name (its pressed variant while the mouse is down).
	 */
	static setCursor(cursor = 'default'){
		CursorManager.setLook(CursorManager.cursor, !Mouse.leftDown ? cursor : cursor+'D');
	}

	/**
	 * Notifies the cursor system that a `GameObject` was destroyed.
	 */
	static notifyObjectDestroyed(object: GameObject){
		if(CursorManager.selectedObject == object){
			CursorManager.selectedObject = undefined;
			CursorManager.combatReticlePulse.reset();
			CursorManager.lastCombatReticleTargetId = -1;
		}
		if(CursorManager.hoveredObject == object){
			CursorManager.hoveredObject = undefined;
		}
		const idx = GameState.GameObjectManager.playerSelectableObjects.indexOf(object);
		if(idx >= 0){
			GameState.GameObjectManager.playerSelectableObjects.splice(idx, 1);
		}
		const idx2 = GameState.GameObjectManager.playerHoverableObjects.indexOf(object);
		if(idx2 >= 0){
			GameState.GameObjectManager.playerHoverableObjects.splice(idx2, 1);
		}
	}

	/**
	 * Sets the primary reticle look by name.
	 */
	static setReticle(reticle = 'reticleF'){
		CursorManager.setLook(CursorManager.reticle, reticle);
	}

	/**
	 * Sets the secondary reticle look by name.
	 */
	static setReticle2(reticle = 'reticleF'){
		CursorManager.setLook(CursorManager.reticle2, reticle);
	}

	static applyReticleScale(sprite: GUINode, object: GameObject | undefined, pulseExtraPx = 0){
		const player = GameState.PartyManager.getCurrentPlayer();
		if(!object || !player || !sprite){
			return;
		}
		const distSq = player.position.distanceToSquared(object.position);
		const px = CursorManager.getReticlePixelSize(distSq, CursorManager.getReticleKind(object)) + pulseExtraPx;
		const s = CursorManager.pixelSizeToWorldScale(Math.max(1, px));
		sprite.scale.set(s, s, s);
	}

	/**
	 * Sets the currently selected object and positions the secondary reticle.
	 * @param options.lookAt - when false, skip creature LookAt (ShowObject arg2=0)
	 */
	public static setReticleSelectedObject(
		object: GameObject | undefined,
		options?: { lookAt?: boolean },
	){
		const doLookAt = options?.lookAt !== false;
		const player = GameState.PartyManager.getCurrentPlayer();
		if(!object){
			// ShowObject(null) → LookAt(OBJECT_INVALID)
			if(player && typeof player.lookAt === 'function'){
				player.lookAt(undefined);
			}
			CursorManager.selectedObject = undefined;
			CursorManager.selected = undefined;
			CursorManager.combatReticlePulse.reset();
			CursorManager.lastCombatReticleTargetId = -1;
			return;
		}
		if(doLookAt && player){
			player.lookAt(object);
		}

		CursorManager.selected = object.getReticleNode();
		if(CursorManager.selected){
			CursorManager.selected.getWorldPosition(CursorManager.reticle2.position);
			CursorManager.selectedObject = object;
		}

		if(BitWise.InstanceOf(object?.objectType, GameObjectType.Placeable) && !object.isUseable()){
			return;
		}

		const style = CursorManager.getSelectedReticleStyle(object);
		if(style.material === 'reticleCombat'){
			if(CursorManager.lastCombatReticleTargetId !== object.id){
				CursorManager.combatReticlePulse.arm();
				CursorManager.lastCombatReticleTargetId = object.id;
			}
		}else{
			CursorManager.combatReticlePulse.reset();
			CursorManager.lastCombatReticleTargetId = -1;
		}
		CursorManager.setReticle2(style.material);
	}

	/**
	 * Sets the currently hovered object and positions the primary reticle.
	 */
	public static setReticleHoveredObject( object: GameObject ){
		if(!object){ return; }

		const canChangeCursor = (CursorManager.hoveredObject == CursorManager.selectedObject);

		CursorManager.hovered = object.getReticleNode();
		if(CursorManager.hovered){
			CursorManager.hovered.getWorldPosition(CursorManager.reticle.position);
			CursorManager.hoveredObject = object;
		}

		if(BitWise.InstanceOf(object?.objectType, GameObjectType.Door)){
			CursorManager.setCursor(canChangeCursor ? 'door' : 'select');
			CursorManager.setReticle(CursorManager.getHoverReticleStyle(object).material);
		}else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Placeable)){
			if(!object.isUseable()){
				return;
			}
			CursorManager.setCursor(canChangeCursor ? 'use' : 'select');
			CursorManager.setReticle(CursorManager.getHoverReticleStyle(object).material);
		}else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Trigger)){
			if(!object.isUseable()){
				return;
			}
			CursorManager.setCursor(canChangeCursor ? 'trap' : 'select');
			CursorManager.setReticle(CursorManager.getHoverReticleStyle(object).material);
		}else if(BitWise.InstanceOf(object?.objectType, GameObjectType.Creature)){
			const player = GameState.PartyManager.getCurrentPlayer();
			const creature = object as Creature;
			const style = CursorManager.getHoverReticleStyle(creature);

			if(style.hostile){
				CursorManager.setCursor(canChangeCursor ? 'attack' : 'select');
			}else if(creature.isDead() && creature.canLootAsCorpse(player)){
				CursorManager.setCursor(canChangeCursor ? 'use' : 'select');
			}else if(creature.isDead()){
				CursorManager.setCursor(canChangeCursor ? 'use' : 'select');
			}else{
				CursorManager.setCursor(canChangeCursor ? 'talk' : 'select');
			}
			CursorManager.setReticle(style.material);
		}
	}

	/**
	 * Per-frame update for cursor/reticles based on UI and world state.
	 */
	static updateCursor(){
		let cursorCaptured = false;
		let guiHoverCaptured = false;

		// ProcessInput / HideMouse while rightClickHeld — skip hover picking.
		// Mouse Look keeps LMB picking active while camera tracks movement; game-wide
		// pointer lock keeps the cursor and picking (only a drag's lock hides them).
		if(Mouse.lockedForLook() || (Mouse.cameraHoldActive && !Mouse.isMouseLookEnabled())){
			CursorManager.setCursor('default');
			CursorManager.hoveredObject = undefined;
			CursorManager.hovered = undefined;
			CursorManager.reticle.visible = false;
			if(GameState.scene_cursor_holder){
				GameState.scene_cursor_holder.visible = false;
			}
			return;
		}

		CursorManager.setCursor('default');
		const cursorHolder = GameState.scene_cursor_holder;
		// On whole pixels, as the game places it: the cursor art then lands
		// texel for pixel, unfiltered, with no blur or fringe at its edges.
		const nextX = Math.round(Mouse.positionViewport.x) - (GameState.ResolutionManager.getViewportWidth()/2) + (32/2);
		const nextY = (Math.round(Mouse.positionViewport.y)*-1) + (GameState.ResolutionManager.getViewportHeight()/2) - (32/2);
		if(cursorHolder.position.x !== nextX || cursorHolder.position.y !== nextY){
			cursorHolder.position.x = nextX;
			cursorHolder.position.y = nextY;
			commitGuiTransform(cursorHolder);
		}

		CursorManager.MenuManager.hoveredGUIElement = undefined;

		// While the pad drives the menus, the resting pointer must not hover
		// (or hover-select list rows) under the pad's focus.
		const padDriven = !!GameState.controls?.controllerHidesCursor && !GameState.controls?.touchInputActive;
		let uiControls = padDriven ? [] : GameState.controls.MenuGetActiveUIElements();
		let controlCount = uiControls.length;
		for(let i = 0; i < controlCount; i++){
			let control = uiControls[i];

			if(!control.isVisible()){
				continue;
			}

			if(BitWise.InstanceOfObject(control, GUIControlTypeMask.GUIListBox) && CursorManager.MenuManager.hoveredGUIElement == undefined){
				CursorManager.MenuManager.hoveredGUIElement = control;
			}

			if((control.widget.parent.type === 'Scene')){
				continue;
			}

			// HandleMouseMove — only selectable controls get mouse-over
			// (GetIsSelectable). Decorative labels under the cursor are skipped.
			if(!guiHoverCaptured && control.receivesGuiMouseHover()){
				let cMenu = control.menu;
				cMenu.setWidgetHoverActive(control, true);
				guiHoverCaptured = true;
			}

			if(typeof control.isClickable == 'function'){
				if(control.isClickable()){
					CursorManager.setCursor('select');
					cursorCaptured = true;
				}
			}
		}

		CursorManager.arrow.visible = false;

		// Hard-target distance / useable clears are owned by DoPassiveSelection
		// (showObject). Soft hover target may still clear here.

		const maxSelectableDistanceSquared = GameState.maxSelectableDistance * GameState.maxSelectableDistance;

		if(CursorManager.hoveredObject){
			if(CursorManager.hoveredObject.position.distanceToSquared(GameState.PartyManager.getCurrentPlayer().position) > maxSelectableDistanceSquared){
				CursorManager.hoveredObject = undefined;
				CursorManager.hovered = undefined;
			}

			if(CursorManager.hoveredObject && !CursorManager.hoveredObject.isUseable()){
				CursorManager.hoveredObject = undefined;
				CursorManager.hovered = undefined;
			}
		}

		if(!cursorCaptured && GameState.Mode == EngineMode.INGAME){
			if(CursorManager.MenuManager.GetCurrentMenu() == CursorManager.MenuManager.InGameOverlay){
				if(GameState.scene_cursor_holder.visible){
					const gameObject = CursorManager.onMouseHitInteractive();
					if(gameObject){
						CursorManager.setReticleHoveredObject(gameObject);
					}else{
						// UpdateStickyTarget hides hover when GetReticlePoint fails / no target
						CursorManager.hoveredObject = undefined;
						CursorManager.hovered = undefined;
					}
				}
				// Hidden cursor: does not auto-acquire hover via nearest;
				// DoPassiveSelection owns selected target presentation.
			}
		}

		const delta = GameState.delta || 0;

		if(GameState.Mode == EngineMode.INGAME && isSceneNode(CursorManager.hovered)){
			CursorManager.hovered.getWorldPosition(CursorManager.#tmpWorld);
			const onScreen = GameState.viewportFrustum?.containsPoint(CursorManager.#tmpWorld) ?? true;
			if(onScreen){
				CursorManager.reticle.position.copy(CursorManager.#tmpWorld);
				CursorManager.reticle.visible = true;
				CursorManager.applyReticleScale(CursorManager.reticle, CursorManager.hoveredObject);
				CursorManager.setReticle(CursorManager.getHoverReticleStyle(CursorManager.hoveredObject).material);
				// GameState.scene does not auto-update world matrices; without this the
				// sprite stays at the origin and is frustum-culled.
				commitGuiTransform(CursorManager.reticle);
			}else{
				CursorManager.reticle.visible = false;
			}
		}else{
			CursorManager.reticle.visible = false;
		}

		if(GameState.Mode == EngineMode.INGAME && isSceneNode(CursorManager.selected) && !CursorManager.MenuManager.MenuContainer.bVisible){
			CursorManager.selected.getWorldPosition(CursorManager.#tmpWorld);
			const onScreen = !CursorManager.edgeArrowShown && (GameState.viewportFrustum?.containsPoint(CursorManager.#tmpWorld) ?? true);
			if(onScreen){
				const style = CursorManager.getSelectedReticleStyle(CursorManager.selectedObject);
				if(style.material === 'reticleCombat'){
					if(CursorManager.lastCombatReticleTargetId !== CursorManager.selectedObject?.id){
						CursorManager.combatReticlePulse.arm();
						CursorManager.lastCombatReticleTargetId = CursorManager.selectedObject?.id ?? -1;
					}
				}else if(CursorManager.lastCombatReticleTargetId !== -1){
					CursorManager.combatReticlePulse.reset();
					CursorManager.lastCombatReticleTargetId = -1;
				}
				const pulsePx = CursorManager.combatReticlePulse.update(delta, style.material === 'reticleCombat');
				CursorManager.reticle2.position.copy(CursorManager.#tmpWorld);
				CursorManager.reticle2.visible = true;
				CursorManager.setReticle2(style.material);
				CursorManager.applyReticleScale(CursorManager.reticle2, CursorManager.selectedObject, pulsePx);
				commitGuiTransform(CursorManager.reticle2);
			}else{
				// Off-screen or outside the arrow box: swaps to edge arrow (InGameOverlay.updateArrow)
				CursorManager.reticle2.visible = false;
			}
		}else{
			CursorManager.reticle2.visible = false;
		}

	}

	/** Shared raycaster for interactable hit-testing */
	static raycaster = new Raycaster();

	/**
	 * Nearest walkmesh occlusion along the current raycaster ray.
	 * Approximates SceneHitCheck room CheckAABBAll + closed-door DWKs.
	 */
	static findNearestSceneOccluder(): { distance: number; door?: GameObject } | undefined {
		const area = GameState.module?.area;
		if(!area) return undefined;

		const raycaster = CursorManager.raycaster;
		let bestDist = Infinity;
		let bestDoor: GameObject | undefined;

		const rooms = area.rooms || [];
		for(let i = 0; i < rooms.length; i++){
			const room: any = rooms[i];
			const wok = room?.collisionManager?.walkmesh;
			if(!wok?.faces?.length) continue;
			const hits = wok.raycast(raycaster, wok.faces) || [];
			for(let h = 0; h < hits.length; h++){
				if(hits[h].distance < bestDist){
					bestDist = hits[h].distance;
					bestDoor = undefined;
				}
			}
		}

		const doorWoks = area.doorWalkmeshes;
		if(doorWoks?.length){
			for(let i = 0; i < doorWoks.length; i++){
				const wok = doorWoks[i];
				if(!wok?.faces?.length) continue;
				const door = wok.gameObject;
				if(
					door &&
					BitWise.InstanceOf(door.objectType, GameObjectType.Door) &&
					(door as Door).isOpen()
				){
					continue;
				}
				const hits = wok.raycast(raycaster) || [];
				for(let h = 0; h < hits.length; h++){
					if(hits[h].distance < bestDist){
						bestDist = hits[h].distance;
						bestDoor = BitWise.InstanceOf(door?.objectType, GameObjectType.Door)
							? (door as Door)
							: undefined;
					}
				}
			}
		}

		if(!Number.isFinite(bestDist) || bestDist === Infinity) return undefined;
		return { distance: bestDist, door: bestDoor };
	}

	/**
	 * Project an object's GetReticlePoint into viewport pixel space.
	 * matches engine behavior GetReticlePoint screen write used by the sticky path.
	 */
	static projectReticleToScreen(
		object: GameObject,
		camera: Camera,
		out: { x: number; y: number },
	): boolean {
		const node = object.getReticleNode?.();
		if(node){
			node.getWorldPosition(CursorManager.#tmpWorld);
		}else{
			CursorManager.#tmpWorld.copy(object.position);
			CursorManager.#tmpWorld.z += 1;
		}

		CursorManager.#tmpNdc.copy(CursorManager.#tmpWorld).project(camera);
		if(!Number.isFinite(CursorManager.#tmpNdc.x) || !Number.isFinite(CursorManager.#tmpNdc.y)){
			return false;
		}

		const vpW = GameState.ResolutionManager.getViewportWidth();
		const vpH = GameState.ResolutionManager.getViewportHeight();
		out.x = (CursorManager.#tmpNdc.x * 0.5 + 0.5) * vpW;
		out.y = (-CursorManager.#tmpNdc.y * 0.5 + 0.5) * vpH;
		return true;
	}

	/**
	 * ProcessInput mouse pick / Android:
	 * 1) Camera HitCheck-style AABB ray against selectable objects (SceneHitCheck
	 * walkmesh occluders reject hits behind geometry)
	 * 2) Sticky fallback — nearest CanSee GetReticlePoint within
	 * GetStickyMouseThreshhold `(w/10)²+(h/10)²`
	 */
	public static onMouseHitInteractive(): GameObject | undefined {
		const player = GameState.PartyManager.getCurrentPlayer();
		const camera = GameState.currentCamera;
		if(!player || !camera){
			return undefined;
		}

		const objects = GameState.GameObjectManager.playerSelectableObjects;
		const objCount = objects.length;
		if(objCount < 1){
			return undefined;
		}

		const farCache = CursorManager.raycaster.far;
		CursorManager.raycaster.far = Math.max(
			(camera as PerspectiveCamera).isPerspectiveCamera ? (camera as PerspectiveCamera).far : 1000,
			GameState.maxSelectableDistance,
		);
		CursorManager.raycaster.setFromCamera(Mouse.position, camera);

		// The walkmeshes only matter once the ray meets an object: most frames it meets none.
		let occluder: ReturnType<typeof CursorManager.findNearestSceneOccluder>;
		let occluderFound = false;
		const sceneOccluder = () => {
			if(!occluderFound){
				occluderFound = true;
				occluder = CursorManager.findNearestSceneOccluder();
			}
			return occluder;
		};
		const ray = CursorManager.raycaster.ray;

		let bestObj: GameObject | undefined;
		let bestDist = Infinity;

		for(let i = 0; i < objCount; i++){
			const obj = objects[i];
			if(!CursorManager.passesMousePickGates(player.position, camera.position, obj.position, MOUSE_PICK_RANGE_SQ)){
				continue;
			}

			// A trigger (a detected trap) is hit on its floor polygon, as in both
			// games. Its box is stretched far up and down for containment tests and
			// would hide everything behind it on screen.
			if(isTrigger(obj) && obj.worldVertices.length >= 3){
				if(!rayHitFloorPolygon(ray, obj.worldVertices, obj.pickTriangles, CursorManager.#tmpHit)){
					continue;
				}
				const dist = ray.origin.distanceTo(CursorManager.#tmpHit);
				if(dist >= bestDist){
					continue;
				}
				const blocker = sceneOccluder();
				if(blocker && dist > blocker.distance){
					continue;
				}
				bestDist = dist;
				bestObj = obj;
				continue;
			}

			// Prefer cached model AABB (Gob bounding volume). Rebuild only if empty.
			let box = obj.box;
			if(!box || box.isEmpty()){
				if(typeof obj.computeBoundingBox === 'function'){
					obj.computeBoundingBox();
					box = obj.box;
				}
			}
			if(!box || box.isEmpty()){
				const radius = typeof obj.getHitDistance === 'function'
					? Math.max(0.25, obj.getHitDistance())
					: 0.5;
				CursorManager.#tmpBox.min.set(
					obj.position.x - radius,
					obj.position.y - radius,
					obj.position.z,
				);
				CursorManager.#tmpBox.max.set(
					obj.position.x + radius,
					obj.position.y + radius,
					obj.position.z + radius * 2,
				);
				box = CursorManager.#tmpBox;
			}
			// The game tests the ray against the model's own mesh. A camera inside a
			// box (a follower standing where the camera sits) is outside the mesh,
			// so that object can't catch the click.
			if(box.containsPoint(ray.origin)){
				continue;
			}
			if(!ray.intersectBox(box, CursorManager.#tmpHit)){
				continue;
			}

			const dist = ray.origin.distanceTo(CursorManager.#tmpHit);
			if(dist >= bestDist){
				continue;
			}
			const blocker = sceneOccluder();
			if(blocker && dist > blocker.distance && blocker.door !== obj){
				continue;
			}
			bestDist = dist;
			bestObj = obj;
		}

		if(bestObj){
			CursorManager.raycaster.far = farCache;
			return bestObj;
		}

		// Sticky fallback — GetStickyMouseThreshhold + GetReticlePoint
		const threshSq = CursorManager.getStickyMouseThresholdSq(
			GameState.ResolutionManager.getViewportWidth(),
			GameState.ResolutionManager.getViewportHeight(),
		);
		const mouseX = Mouse.positionViewport.x;
		const mouseY = Mouse.positionViewport.y;
		const screen = { x: 0, y: 0 };
		const near: GameObject[] = [], nearDist: number[] = [];

		for(let i = 0; i < objCount; i++){
			const obj = objects[i];
			if(!CursorManager.passesMousePickGates(player.position, camera.position, obj.position, MOUSE_PICK_RANGE_SQ)){
				continue;
			}
			if(!CursorManager.projectReticleToScreen(obj, camera, screen)){
				continue;
			}
			const distSq = CursorManager.screenDistanceSq(mouseX, mouseY, screen.x, screen.y);
			if(distSq > threshSq){
				continue;
			}
			near.push(obj);
			nearDist.push(distSq);
		}

		CursorManager.raycaster.far = farCache;
		// The nearest one in sight. The sight line is the dearest test, so it is
		// asked from the nearest out (the earlier of two as near) and stops there.
		for(let left = near.length; left > 0; left--){
			let next = -1;
			for(let i = 0; i < near.length; i++){
				if(nearDist[i] < (next < 0 ? Infinity : nearDist[next])) next = i;
			}
			if(next < 0) break;
			if(GameState.GameObjectManager.canSeeObject(player, near[next])) return near[next];
			nearDist[next] = Infinity;
		}
		return undefined;
	}

}
