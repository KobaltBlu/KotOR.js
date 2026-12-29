import { isMultiplayerGuest, sendOrder } from "@engine/multiplayer/multiplayerRole";
import { makeOrder, OrderKind } from "@engine/multiplayer/orders/Order";
import { packWork, UPGRADE_CHOICES } from "@engine/multiplayer/orders/workOrders";
import { TERMINAL_MESSAGE_COLOR } from "@engine/games/tsl/messageColors";
import { isSameItem } from "@engine/items/itemStacking";
import { isAwayFromParty, storeCompanionGear } from "@engine/games/companionGear";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { ItemProperty } from "@engine/items/ItemProperty";
import { GameMenu, LBL_3DView } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import { MDLLoader, TextureLoader } from "@engine/loaders";
import type { BaseItem } from "@engine/items/BaseItem";
import type { Item } from "@engine/module/Item";
import { OdysseyModel } from "@engine/odyssey";
import {
  UpgradeCategory,
  UpgradeSessionSlot,
  UpgradeComponentChoice,
  UpgradeItemSource,
  TLK_UPGRADES_LABEL,
  applyUpgradeBit,
  TLK_UPGRADE_CANT_EQUIP,
  TLK_UPGRADE_LEVEL_TOO_LOW,
  TLK_NO_DESCRIPTION,
  buildSessionSlots,
  findCrystalRowForItem,
  findInventoryItemByTag,
  findUpgradeRowForType,
  getCrystalTemplate,
  getSlotCount,
  getSlotInfos,
  getUpgradableType,
  listCompatibleComponents,
  reserveInventoryUnit,
  returnInventoryUnit,
  tlk,
} from "@engine/games/itemUpgrade";
import { ModuleCreatureArmorSlot } from "@core/enums/module/ModuleCreatureArmorSlot";
import type { Creature } from "@engine/module/creature/Creature";
import { canCreatureEquipItem } from "@engine/menu/actionMenuUsable";

/** How fast an item with no turntable of its own turns in the preview, in radians a second. */
const PREVIEW_TURN_SPEED = -70 * Math.PI / 180;

/**
 * MenuUpgrade class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuUpgrade.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuUpgrade extends GameMenu {

  LB_ITEMS: GUIListBox;
  LBL_DESCBG_LS: GUILabel;
  LB_DESC_LS: GUIListBox;
  _3D_MODEL: GUILabel;
  _3D_MODEL_LS: GUILabel;
  LBL_UPGRADE31: GUILabel;
  LBL_UPGRADE32: GUILabel;
  LBL_UPGRADE33: GUILabel;
  LBL_UPGRADE41: GUILabel;
  LBL_UPGRADE42: GUILabel;
  LBL_UPGRADE43: GUILabel;
  LBL_UPGRADE44: GUILabel;
  BTN_UPGRADE31: GUIButton;
  BTN_UPGRADE32: GUIButton;
  BTN_UPGRADE33: GUIButton;
  BTN_UPGRADE41: GUIButton;
  BTN_UPGRADE42: GUIButton;
  BTN_UPGRADE43: GUIButton;
  BTN_UPGRADE44: GUIButton;
  LBL_PROPERTY: GUILabel;
  LBL_SLOTNAME: GUILabel;
  LBL_LSSLOTNAME: GUILabel;
  LBL_UPGRADES: GUILabel;
  LBL_UPGRADE_COUNT: GUILabel;
  BTN_ASSEMBLE: GUIButton;
  LBL_TITLE: GUILabel;
  LBL_DESCBG: GUILabel;
  LB_DESC: GUIListBox;
  BTN_BACK: GUIButton;

  category: UpgradeCategory = UpgradeCategory.NONE;
  source: UpgradeItemSource;
  /** Working copy of the item being upgraded. */
  workingItem: Item;
  slots: UpgradeSessionSlot[] = [];
  /** Components taken from inventory during this session (returned on cancel). */
  reservedComponents: Item[] = [];
  /** Components installed at open and handed back to the inventory while editing (taken again on cancel). */
  returnedToInventory: Item[] = [];
  selectedSlotIndex: number = -1;
  showingComponentList: boolean = false;
  componentChoices: UpgradeComponentChoice[] = [];
  originalUpgrades: number = 0;
  originalSlots: number[] = [];
  /** The item's property list when the screen opened; Cancel puts it back (TSL upgrades add properties). */
  originalProperties: ItemProperty[] = [];

  /** on 3D_MODEL / 3D_MODEL_LS. */
  _3dView: LBL_3DView;
  _3dViewRoom: GpuOdysseyModel;
  _3dViewLight: GpuOdysseyModel;
  _3dViewItem: GpuOdysseyModel;
  /** The item is on no turntable, so the preview turns it itself. */
  private previewTurns = false;
  /** Counts preview changes, so a model that loads late never joins a newer one. */
  private previewSerial = 0;

  /** The item as it was picked, before a stack was split for it. */
  sourceId = 0;

  constructor(){
    super();
    this.gui_resref = 'upgrade';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.LB_ITEMS.setProtoBuilder(GUIInventoryItem);
      this.shareDescriptionRow();
      // Pointing at a component describes it; a click fits it.
      this.LB_ITEMS.protoClickSelects = false;
      this.LB_ITEMS.onSelected = (node: any) => {
        this.describeComponent(node);
      };
      this.LB_ITEMS.onClicked = (node: any) => {
        this.onComponentSelected(node);
      };

      const slot3 = [this.BTN_UPGRADE31, this.BTN_UPGRADE32, this.BTN_UPGRADE33];
      const slot4 = [this.BTN_UPGRADE41, this.BTN_UPGRADE42, this.BTN_UPGRADE43, this.BTN_UPGRADE44];
      for(let i = 0; i < slot3.length; i++){
        const btn = slot3[i];
        if(!btn) continue;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onSlotSelected(i);
        });
        btn.addEventListener('hover', () => this.onEnterSlot(i));
      }
      for(let i = 0; i < slot4.length; i++){
        const btn = slot4[i];
        if(!btn) continue;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.onSlotSelected(i);
        });
        btn.addEventListener('hover', () => this.onEnterSlot(i));
      }

      this.BTN_ASSEMBLE.clickSound = 'gui_upgrade';
      this.BTN_ASSEMBLE.addEventListener('click', (e) => {
        e.stopPropagation();
        this.assemble();
      });
      this.BTN_BACK.addEventListener('click', (e) => {
        e.stopPropagation();
        // Back closes an open component list first, then cancels the upgrade.
        if(this.showingComponentList){
          this.closeItems();
          return;
        }
        this.cancelPanel();
      });
      this._button_b = this.BTN_BACK;

      this.init3DPreview().then(() => resolve()).catch(() => resolve());
    });
  }

  /**
   * ctor — both 3D_MODEL scenes load `gui3D_room` + `upgitem_light`.
   */
  async init3DPreview(){
    const lbl = this._3D_MODEL || this._3D_MODEL_LS;
    if(!lbl){ return; }

    this._3dView = new LBL_3DView();
    this._3dView.visible = true;
    // Update3DView FOV ≈ 22.72; LBL_3DView default matches.
    this._3dView.camera.fov = 22.72;
    if(lbl.extent?.width && lbl.extent?.height){
      this._3dView.camera.aspect = lbl.extent.width / lbl.extent.height;
    }
    this._3dView.camera.updateProjectionMatrix();
    this.bind3DViewControl();

    try{
      const roomMdl: OdysseyModel = await MDLLoader.loader.load('gui3D_room');
      this._3dViewRoom = await GameModels.create(roomMdl, { context: this._3dView });
      this._3dView.addModel(this._3dViewRoom);
    }catch(e){
      console.warn('MenuUpgrade: failed to load gui3D_room', e);
    }

    try{
      const lightMdl: OdysseyModel = await MDLLoader.loader.load('upgitem_light');
      this._3dViewLight = await GameModels.create(lightMdl, { context: this._3dView });
      this._3dView.addModel(this._3dViewLight);
    }catch(e){
      console.warn('MenuUpgrade: failed to load upgitem_light', e);
    }

    await TextureLoader.LoadQueue().catch(() => {});
  }

  /** Point the shared GUIScene at the visible 3D_MODEL / 3D_MODEL_LS label. */
  bind3DViewControl(){
    if(!this._3dView){ return; }
    const isLS = this.category === UpgradeCategory.LIGHTSABER;
    const lbl = (isLS ? this._3D_MODEL_LS : this._3D_MODEL) || this._3D_MODEL || this._3D_MODEL_LS;
    if(!lbl){ return; }
    this._3dView.setControl(lbl);
    const other = isLS ? this._3D_MODEL : this._3D_MODEL_LS;
    if(other && other !== lbl){
      other.setFillTarget?.(this._3dView.textureName);
    }
  }

  /**
   * The body and texture armour is shown on: appearance.2da row 137, columns
   * Model{A–J} / TEX{A–J} (A–N in TSL) for the body variation, the texture
   * numbered with the armour's texture variation.
   */
  static getArmorModelAndTextureResRef(
    bodyVariation: number,
    textureVariation: number
  ): { model: string; texture: string } {
    const lastBody = GameState.GameKey === GameEngineType.TSL ? 14 : 10;
    const modelVar = Math.min(Math.max(bodyVariation | 0, 1), lastBody);
    let texVar = textureVariation | 0;
    if(texVar < 1){ texVar = 1; }

    const letter = String.fromCharCode(0x40 + modelVar); // A..N
    const appearance = GameState.TwoDAManager?.datatables?.get('appearance');
    const row = appearance?.getRowByIndex?.(0x89);
    if(!row){
      return { model: '', texture: '' };
    }

    const modelCol = `model${letter.toLowerCase()}`;
    const modelColAlt = `Model${letter}`;
    const texCol = `tex${letter.toLowerCase()}`;
    const texColAlt = `TEX${letter}`;

    let model = String(row[modelCol] ?? row[modelColAlt] ?? '').replace(/\0[\s\S]*$/g, '').trim();
    let texture = String(row[texCol] ?? row[texColAlt] ?? '').replace(/\0[\s\S]*$/g, '').trim();
    if(!model || model === '****'){
      model = '';
    }
    if(!texture || texture === '****'){
      texture = '';
    }else{
      texture = `${texture}${texVar < 10 ? '0' : ''}${texVar}`;
    }
    return { model, texture };
  }

  /** The base item's body letter as a number: A is 1. */
  static bodyVariationIndex(base: BaseItem | undefined): number {
    const letter = String(base?.bodyVar ?? '');
    return letter ? letter.toUpperCase().charCodeAt(0) - 64 : 0;
  }

  /**
   * Update3DView (Aspyr)
   * RemoveModel item, AddModel from GetModelResRef / armor path, camera on
   * camerahook{itemType}, parent to rotatehook{itemType}, play rotate / powered.
   * itemType = baseitem (baseitems.2da itemtype); specials 0+baseId1 → 0a,
   * 4+baseId0x14 → 4a, TSL itemType 0x24..0x26 → hook 31; missing node falls back to camerahook.
   */
  async update3DView(){
    if(!this._3dView || !this.workingItem){ return; }
    const serial = ++this.previewSerial;
    const item = this.workingItem;
    this.bind3DViewControl();

    if(this._3dViewItem){
      this._3dViewItem.parent?.remove?.(this._3dViewItem);
      this._3dView.removeModel(this._3dViewItem);
      this._3dViewItem = undefined;
    }

    const base = this.workingItem.getBaseItem?.() || this.workingItem.baseItem;
    // Format("camerahook%d", *(baseitem)) — itemtype column.
    const itemType = base?.itemType ?? 0;
    const baseId = this.workingItem.getBaseItemId?.() ?? this.workingItem.baseItemId ?? 0;

    let camHook = `camerahook${itemType}`;
    let rotHook = `rotatehook${itemType}`;
    // switch on *(baseitem) with baseId (item) specials:
    if(itemType === 0 && baseId === 1){
      camHook = 'camerahook0a';
      rotHook = 'rotatehook0a';
    }else if(itemType === 4 && baseId === 0x14){
      camHook = 'camerahook4a';
      rotHook = 'rotatehook4a';
    }else if(GameState.GameKey === GameEngineType.TSL && itemType >= 0x24 && itemType <= 0x26){
      camHook = 'camerahook31';
      rotHook = 'rotatehook31';
    }

    const room = this._3dViewRoom;
    // The camera / rotate hooks live in upgitem_light (gui3D_room is just the backdrop).
    const hookModels = [this._3dViewLight, room].filter(Boolean);
    const findHook = (name: string) => {
      for(const model of hookModels){
        const node = model.nodes?.get?.(name);
        if(node) return { model, node };
      }
      return undefined;
    };
    if(hookModels.length){
      const camNode =
        findHook(camHook)?.node ||
        (camHook !== 'camerahook' ? findHook('camerahook')?.node : undefined) ||
        room?.camerahook;
      if(camNode){
        camNode.updateWorldMatrix?.(true, false);
        if(camNode.matrixWorld){
          this._3dView.camera.position.setFromMatrixPosition(camNode.matrixWorld);
          this._3dView.camera.quaternion.setFromRotationMatrix(camNode.matrixWorld);
        }else{
          this._3dView.camera.position.copy(camNode.position);
          this._3dView.camera.quaternion.copy(camNode.quaternion);
        }
        this._3dView.camera.updateProjectionMatrix();
      }
    }

    try{
      item.context = this._3dView as any;
      let itemModel: GpuOdysseyModel | undefined;

      if(this.category === UpgradeCategory.ARMOR){
        const armor = MenuUpgrade.getArmorModelAndTextureResRef(
          MenuUpgrade.bodyVariationIndex(base),
          item.getTextureVariation?.() ?? 1
        );
        if(armor.model){
          try{
            // A texture number the game has no file for shows the body's own first texture.
            if(armor.texture && !(await TextureLoader.Load(armor.texture))){
              armor.texture = `${armor.model}01`;
            }
            const mdl: OdysseyModel = await MDLLoader.loader.load(armor.model);
            itemModel = await GameModels.create(mdl, {
              context: this._3dView,
              lighting: true,
              textureVar: armor.texture || '****',
            });
          }catch(e){
            console.warn('MenuUpgrade: armor appearance model failed, falling back', e);
          }
        }
      }

      if(!itemModel){
        itemModel = await item.loadModel();
      }
      if(!itemModel || serial !== this.previewSerial){ return; }
      this._3dViewItem = itemModel;

      const rot = findHook(rotHook);
      this.previewTurns = !rot;
      if(rot){
        rot.node.add(itemModel);
        rot.model.playAnimation?.('rotate', true);
        rot.model.update?.(1.0);
      }else{
        this._3dView.addModel(itemModel);
      }

      if(base?.poweredItem){
        itemModel.playAnimation?.('powered', true);
      }
      if(this.category === UpgradeCategory.ARMOR){
        itemModel.playAnimation?.('neutral', true);
      }
      itemModel.update?.(1.0);

      await TextureLoader.LoadQueue().catch(() => {});
    }catch(e){
      console.warn('MenuUpgrade: Update3DView failed', e);
    }
  }

  update(delta = 0){
    super.update(delta);
    if(this.previewTurns && this._3dViewItem) this._3dViewItem.rotation.z += PREVIEW_TURN_SPEED * delta;
    this._3dView?.render?.(delta);
  }

  openWithItem(source: UpgradeItemSource, category?: UpgradeCategory) {
    this.source = source;
    this.sourceId = source?.item?.id ?? 0;
    this.category = category
      ? category
      : getUpgradableType(source.item);
    if(this.category === UpgradeCategory.NONE || !source?.item){
      return;
    }
    // In KotOR a saber whose colour crystal isn't known can't be worked on.
    if(
      this.category === UpgradeCategory.LIGHTSABER &&
      GameState.GameKey === GameEngineType.KOTOR &&
      findCrystalRowForItem(source.item) < 0
    ){
      return;
    }

    // Detach one unit of the item for the upgrade session (SplitItem
    // when stacked; otherwise remove from party repository / equipment).
    let working = source.item;
    if(source.equipped && source.creature && source.equipSlot){
      working = source.item = this.takeOff(source.creature, source.equipSlot, working);
    }else if(GameState.InventoryManager.inventory.indexOf(working) >= 0){
      if((working.getStackSize?.() || 1) > 1){
        working = working.split(1);
        source.item = working;
      }else{
        GameState.InventoryManager.removeItem(working);
      }
    }

    this.workingItem = working;
    this.originalUpgrades = source.item.upgrades || 0;
    this.originalSlots = [];
    for(let i = 0; i < 6; i++) this.originalSlots.push(source.item.getUpgradeSlot(i));
    this.originalProperties = [...(source.item.properties || [])];
    this.reservedComponents = [];
    this.returnedToInventory = [];
    this.selectedSlotIndex = -1;
    this.showingComponentList = false;
    this.slots = buildSessionSlots(this.workingItem, this.category);

    this.open();
  }

  /** Take a worn item off its wearer and out of the inventory it lands in. */
  private takeOff(wearer: Creature, slot: number, item: Item): Item {
    if(isAwayFromParty(wearer)){
      // Off the party the item would land in the wearer's own bag: just take it off.
      item.removingFromPossessor = true;
      wearer.unequipSlot(slot);
      item.removingFromPossessor = false;
      return item;
    }
    wearer.unequipSlot(slot);
    // unequip returns item to inventory; pull one unit out for editing.
    if((item.getStackSize?.() || 1) > 1) return item.split(1);
    if(GameState.InventoryManager.inventory.indexOf(item) >= 0){
      GameState.InventoryManager.removeItem(item);
    }else{
      // It joined a stack of the same item: take that unit back out of the stack.
      const stock = GameState.InventoryManager.inventory.find((held) => isSameItem(held, item));
      if(stock) GameState.InventoryManager.removeItem(stock, 1);
    }
    return item;
  }

  open() {
    super.open();
  }

  show() {
    super.show();
    this.showItems(false);
    this.updateSlotIcons();
    this.setDescription(this.workingItem?.getPropertyDescription?.() || '');
    this.BTN_ASSEMBLE.disableSelection = false;
    this.showSlotInfo(0);
    void this.update3DView();
  }

  getSlotButtons(): GUIButton[] {
    if(this.category === UpgradeCategory.LIGHTSABER || this.category === UpgradeCategory.MELEE){
      return [this.BTN_UPGRADE31, this.BTN_UPGRADE32, this.BTN_UPGRADE33];
    }
    return [this.BTN_UPGRADE41, this.BTN_UPGRADE42, this.BTN_UPGRADE43, this.BTN_UPGRADE44];
  }

  getSlotLabels(): GUILabel[] {
    if(this.category === UpgradeCategory.LIGHTSABER || this.category === UpgradeCategory.MELEE){
      return [this.LBL_UPGRADE31, this.LBL_UPGRADE32, this.LBL_UPGRADE33];
    }
    return [this.LBL_UPGRADE41, this.LBL_UPGRADE42, this.LBL_UPGRADE43, this.LBL_UPGRADE44];
  }

  /** ShowItems(showList). */
  showItems(showList: boolean) {
    this.showingComponentList = showList;
    const isLS = this.category === UpgradeCategory.LIGHTSABER;
    const slotCount = getSlotCount(this.category);
    const buttons3 = [this.BTN_UPGRADE31, this.BTN_UPGRADE32, this.BTN_UPGRADE33];
    const labels3 = [this.LBL_UPGRADE31, this.LBL_UPGRADE32, this.LBL_UPGRADE33];
    const buttons4 = [this.BTN_UPGRADE41, this.BTN_UPGRADE42, this.BTN_UPGRADE43, this.BTN_UPGRADE44];
    const labels4 = [this.LBL_UPGRADE41, this.LBL_UPGRADE42, this.LBL_UPGRADE43, this.LBL_UPGRADE44];

    const setVisible = (ctrl: any, visible: boolean) => {
      if(!ctrl) return;
      if(visible) ctrl.show?.(); else ctrl.hide?.();
    };

    if(showList){
      setVisible(this._3D_MODEL, false);
      setVisible(this._3D_MODEL_LS, false);
      setVisible(this.LBL_SLOTNAME, false);
      setVisible(this.LBL_LSSLOTNAME, false);
      setVisible(this.LBL_UPGRADE_COUNT, false);
      setVisible(this.LBL_UPGRADES, false);
      setVisible(this.LBL_PROPERTY, false);
      setVisible(this.BTN_ASSEMBLE, false);
      for(let i = 0; i < 4; i++){
        setVisible(buttons4[i], false);
        setVisible(labels4[i], false);
        if(i < 3){
          setVisible(buttons3[i], false);
          setVisible(labels3[i], false);
        }
      }
      setVisible(this.LB_ITEMS, true);
      return;
    }

    setVisible(this.LB_ITEMS, false);
    setVisible(this.BTN_ASSEMBLE, true);

    if(isLS){
      setVisible(this._3D_MODEL, false);
      setVisible(this._3D_MODEL_LS, true);
      setVisible(this.LBL_SLOTNAME, false);
      setVisible(this.LBL_LSSLOTNAME, true);
      setVisible(this.LBL_UPGRADE_COUNT, false);
      setVisible(this.LBL_UPGRADES, false);
      setVisible(this.LBL_PROPERTY, false);
      setVisible(this.LBL_DESCBG, false);
      setVisible(this.LB_DESC, false);
      setVisible(this.LBL_DESCBG_LS, true);
      setVisible(this.LB_DESC_LS, true);
      for(let i = 0; i < 4; i++){
        setVisible(buttons4[i], false);
        setVisible(labels4[i], false);
      }
      for(let i = 0; i < 3; i++){
        setVisible(buttons3[i], i < slotCount);
        setVisible(labels3[i], i < slotCount);
      }
    }else{
      setVisible(this._3D_MODEL, true);
      setVisible(this._3D_MODEL_LS, false);
      setVisible(this.LBL_SLOTNAME, true);
      setVisible(this.LBL_LSSLOTNAME, false);
      setVisible(this.LBL_UPGRADE_COUNT, true);
      setVisible(this.LBL_UPGRADES, true);
      setVisible(this.LBL_PROPERTY, true);
      setVisible(this.LBL_DESCBG, true);
      setVisible(this.LB_DESC, true);
      setVisible(this.LBL_DESCBG_LS, false);
      setVisible(this.LB_DESC_LS, false);
      for(let i = 0; i < 3; i++){
        setVisible(buttons3[i], false);
        setVisible(labels3[i], false);
      }
      if(this.category === UpgradeCategory.ARMOR){
        // shows slots 1 and 2 of the 4-button group.
        for(let i = 0; i < 4; i++){
          const visible = (i === 1 || i === 2);
          setVisible(buttons4[i], visible);
          setVisible(labels4[i], visible);
        }
      }else if(this.category === UpgradeCategory.MELEE){
        for(let i = 0; i < 4; i++){
          setVisible(buttons4[i], false);
          setVisible(labels4[i], false);
        }
        for(let i = 0; i < 3; i++){
          setVisible(buttons3[i], i < slotCount);
          setVisible(labels3[i], i < slotCount);
        }
      }else{
        for(let i = 0; i < 4; i++){
          setVisible(buttons4[i], i < slotCount);
          setVisible(labels4[i], i < slotCount);
        }
      }
    }

    this.bind3DViewControl();
  }

  /** Map UI button index to session slot index (armor uses buttons 1,2). */
  uiIndexToSlotIndex(uiIndex: number): number {
    if(this.category === UpgradeCategory.ARMOR){
      if(uiIndex === 1) return 0;
      if(uiIndex === 2) return 1;
      return -1;
    }
    return uiIndex;
  }

  onSlotSelected(uiIndex: number) {
    const slotIndex = this.uiIndexToSlotIndex(uiIndex);
    if(slotIndex < 0 || slotIndex >= this.slots.length) return;

    if(this.showingComponentList){
      return;
    }

    this.selectedSlotIndex = slotIndex;
    // K1 weapons and armour have one upgrade per slot: a click puts it in or takes it out.
    // Lightsaber slots (and every TSL slot) open the component list.
    if(this.togglesSlots()){
      this.toggleSlot(slotIndex);
      return;
    }

    this.componentChoices = listCompatibleComponents(
      this.workingItem,
      this.category,
      slotIndex,
      this.slots
    );

    // Build list nodes: Item instances or GUIInventoryItem-compatible stubs.
    const nodes: any[] = this.componentChoices.map((choice, idx) => {
      if(choice.item){
        (choice.item as any).__upgradeChoiceIndex = idx;
        (choice.item as any).__upgradeLocked = !!choice.locked;
        return choice.item;
      }
      return {
        __upgradeChoiceIndex: idx,
        getName: () => choice.isRemove ? ' ' : (choice.label || ' '),
        getIcon: (): string => '',
        getDescription: (): string => '',
        getStackSize: (): number => 1,
      };
    });

    this.LB_ITEMS.setItems(nodes);
    this.showItems(true);
    this.LB_ITEMS.setSelectedControl(0, false);
  }

  /** Describe the component being pointed at; the empty row clears the box. */
  describeComponent(node: any) {
    const choice = this.componentChoices[node?.__upgradeChoiceIndex];
    this.setDescription(choice?.item ? this.getComponentDescription(choice) : '');
  }

  /** The component's own text, after what a power crystal adds to this saber. */
  protected getComponentDescription(choice: UpgradeComponentChoice): string {
    const text = choice.item.getDescription() || tlk(TLK_NO_DESCRIPTION);
    if(this.category !== UpgradeCategory.LIGHTSABER || this.slots[this.selectedSlotIndex]?.info.isCrystal) return text;
    return this.workingItem.getKeyedPropertyString(choice.rowIndex) + text;
  }

  /** K1 non-lightsaber slots toggle their single upgrade instead of listing components. */
  togglesSlots(): boolean {
    return GameState.GameKey !== GameEngineType.TSL && this.category !== UpgradeCategory.LIGHTSABER;
  }

  /** The upgrade.2da row a toggle slot installs. */
  slotUpgradeRow(slot: UpgradeSessionSlot): number {
    return slot.upgradeRow >= 0 ? slot.upgradeRow : findUpgradeRowForType(slot.info.upgradeType);
  }

  /**
   * Put the slot's upgrade in (one unit from the inventory) or take it out
   * (back to the inventory). When the creature wearing the item could no
   * longer equip it, ask first; declining leaves the slot empty.
   */
  toggleSlot(slotIndex: number) {
    const slot = this.slots[slotIndex];
    const item = this.workingItem;
    if(!slot || !item) return;
    const row = this.slotUpgradeRow(slot);
    if(row < 0) return;

    if(slot.component){
      applyUpgradeBit(item, row, false);
      this.releaseComponent(slot.component);
      slot.component = undefined;
      slot.upgradeRow = -1;
      this.refreshSlots(slotIndex);
      return;
    }

    const stock = findInventoryItemByTag(slot.templateTag);
    if(!stock) return;
    applyUpgradeBit(item, row, true);
    const insert = () => {
      const unit = this.takeComponent(stock);
      if(!unit){
        applyUpgradeBit(item, row, false);
        return;
      }
      slot.component = unit;
      slot.upgradeRow = row;
      this.refreshSlots(slotIndex);
    };
    const owner = this.source?.equipped ? this.source.creature : undefined;
    if(owner && !canCreatureEquipItem(owner, item)){
      GameState.MenuManager.InGameConfirm.showConfirmDialog(
        TLK_UPGRADE_CANT_EQUIP,
        insert,
        () => applyUpgradeBit(item, row, false),
      );
      return;
    }
    insert();
  }

  /**
   * Take one unit of a component out of the inventory for the item. A unit
   * handed back earlier this session is simply taken again; anything else is
   * reserved (returned on cancel).
   */
  takeComponent(stock: Item): Item | undefined {
    const tag = (stock.getTag?.() || '').toLowerCase();
    const unit = reserveInventoryUnit(stock);
    if(!unit) return undefined;
    const back = this.returnedToInventory.findIndex((c) => (c.getTag?.() || '').toLowerCase() === tag);
    if(back >= 0){
      this.returnedToInventory.splice(back, 1);
    }else{
      this.reservedComponents.push(unit);
    }
    return unit;
  }

  /** Hand a component back to the inventory. */
  releaseComponent(component: Item) {
    const reserved = this.reservedComponents.indexOf(component);
    if(reserved >= 0){
      this.reservedComponents.splice(reserved, 1);
    }else{
      this.returnedToInventory.push(component);
    }
    returnInventoryUnit(component);
  }

  /** Slot icons, the item description and the slot's details after a change. */
  refreshSlots(slotIndex: number) {
    this.updateSlotIcons();
    this.setDescription(this.workingItem?.getPropertyDescription?.() || '');
    this.showSlotInfo(slotIndex);
  }

  /** CloseItems: back from the component list to the slots. */
  closeItems() {
    this.showItems(false);
    this.updateSlotIcons();
    this.setDescription(this.workingItem?.getPropertyDescription?.() || '');
    if(this.selectedSlotIndex >= 0) this.showSlotInfo(this.selectedSlotIndex);
  }

  onEnterSlot(uiIndex: number) {
    this.showSlotInfo(this.uiIndexToSlotIndex(uiIndex));
  }

  /** The slot's name and, off the lightsaber, the stock count and the properties its upgrade adds. */
  showSlotInfo(slotIndex: number) {
    if(slotIndex < 0 || slotIndex >= this.slots.length) return;
    const slot = this.slots[slotIndex];
    const isLS = this.category === UpgradeCategory.LIGHTSABER;
    const name = tlk(slot.info.nameStrRef);
    if(isLS){
      if(slot.component){
        this.LBL_LSSLOTNAME?.setText(slot.component.getName?.() || name);
      }else{
        this.LBL_LSSLOTNAME?.setText(name);
      }
      return;
    }

    this.LBL_SLOTNAME?.setText(name);
    this.LBL_UPGRADES?.setText(tlk(TLK_UPGRADES_LABEL));
    const inv = slot.templateTag
      ? GameState.InventoryManager.getItemByTag(slot.templateTag)
      : false;
    const count = inv ? inv.getStackSize?.() || 0 : 0;
    this.LBL_UPGRADE_COUNT?.setText(String(count));
    if(this.togglesSlots()){
      this.LBL_PROPERTY?.setText(this.workingItem?.getKeyedPropertyString?.(this.slotUpgradeRow(slot)) || '');
    }else{
      this.LBL_PROPERTY?.setText(slot.component?.getName?.() || '');
    }
  }

  onComponentSelected(node: any) {
    const choiceIndex = node?.__upgradeChoiceIndex;
    if(typeof choiceIndex !== 'number') return;
    const choice = this.componentChoices[choiceIndex];
    if(!choice || this.selectedSlotIndex < 0) return;

    const slot = this.slots[this.selectedSlotIndex];
    if(!slot) return;

    // A component above the item's upgrade level only explains why it cannot go in.
    if(choice.locked){
      GameState.MenuManager.InGameConfirm.setMessageColors?.(TERMINAL_MESSAGE_COLOR);
      GameState.MenuManager.InGameConfirm.fromStringRef(TLK_UPGRADE_LEVEL_TOO_LOW);
      return;
    }

    // Picking what is already installed changes nothing.
    if(choice.item && choice.item === slot.component){
      this.closeItems();
      return;
    }

    // The component in the slot goes back to the inventory.
    if(slot.component){
      this.releaseComponent(slot.component);
    }

    const isTSL = GameState.GameKey === GameEngineType.TSL;
    // RemoveUpgrade: the old component's properties leave the item with it.
    if(isTSL && slot.component && !slot.info.isCrystal){
      this.workingItem.removeUpgradeProperties(this.selectedSlotIndex);
    }

    if(choice.isRemove){
      if(slot.upgradeRow >= 0 && !slot.info.isCrystal){
        applyUpgradeBit(this.workingItem, slot.upgradeRow, false);
        if(isTSL){
          this.workingItem.setUpgradeSlot(this.selectedSlotIndex, -1);
        }
      }
      slot.component = undefined;
      slot.upgradeRow = -1;
    }else if(slot.info.isCrystal){
      if(choice.rowIndex >= 0 && choice.item){
        const taken = this.takeComponent(choice.item);
        this.replaceSaber(getCrystalTemplate(choice.rowIndex, this.workingItem));
        slot.upgradeRow = choice.rowIndex;
        slot.component = taken || choice.item;
      }
    }else{
      if(choice.item && choice.rowIndex >= 0){
        slot.component = this.takeComponent(choice.item) || choice.item;
        if(slot.upgradeRow >= 0){
          applyUpgradeBit(this.workingItem, slot.upgradeRow, false);
        }
        slot.upgradeRow = choice.rowIndex;
        applyUpgradeBit(this.workingItem, choice.rowIndex, true);
        if(isTSL){
          this.workingItem.setUpgradeSlot(this.selectedSlotIndex, choice.rowIndex);
          // AddUpgrade: the component's properties join the item's.
          this.workingItem.addUpgradeProperties(slot.component, this.selectedSlotIndex);
        }
      }
    }

    this.closeItems();
  }

  /** A new colour crystal makes it a different saber at once, with the same upgrades. */
  protected replaceSaber(template: string) {
    const saber = GameState.Module?.Area?.Item?.FromResRef?.(template);
    if(!saber) return;
    const old = this.workingItem;
    const upgradeLevel = saber.upgradeLevel;
    saber.copyUpgradeStateFrom(old);
    saber.upgradeLevel = upgradeLevel;
    saber.identified = 1;
    saber.stolen = old.stolen;
    if(GameState.GameKey === GameEngineType.TSL){
      this.slots.forEach((slot, i) => {
        if(slot.component && !slot.info.isCrystal) saber.addUpgradeProperties(slot.component, i);
      });
    }
    // Loaded, so putting it in the inventory doesn't read the template's upgrades again.
    saber.loaded = true;
    this.workingItem = saber;
    void this.update3DView();
  }

  updateSlotIcons() {
    const labels = this.getSlotLabels();
    const buttons = this.getSlotButtons();
    const infos = getSlotInfos(this.category);

    for(let ui = 0; ui < buttons.length; ui++){
      const slotIndex = this.uiIndexToSlotIndex(ui);
      const btn = buttons[ui];
      const lbl = labels[ui];
      if(slotIndex < 0 || slotIndex >= this.slots.length){
        continue;
      }
      const slot = this.slots[slotIndex];
      const icon = slot.component?.getIcon?.() || infos[slotIndex]?.emptyIcon || '';
      // An empty slot with nothing in the inventory to put in shows faded.
      if(lbl){
        lbl.borderAlpha = this.togglesSlots() && !slot.component && !findInventoryItemByTag(slot.templateTag) ? 0.25 : 1;
      }
      if(btn && icon){
        btn.setFillTextureName?.(icon);
      }
      if(lbl && icon){
        lbl.setFillTextureName?.(icon);
      }
    }
  }

  /** Only the lightsaber description list comes with a row layout; both lists show the same text label. */
  shareDescriptionRow() {
    if(this.LB_DESC && !this.LB_DESC.protoItem && this.LB_DESC_LS?.protoItem){
      this.LB_DESC.protoItem = this.LB_DESC_LS.protoItem;
    }
  }

  setDescription(text: string) {
    const isLS = this.category === UpgradeCategory.LIGHTSABER;
    if(isLS){
      this.LB_DESC_LS?.setItem?.(text || null);
    }else{
      this.LB_DESC?.setItem?.(text || null);
    }
  }

  assemble() {
    if(!this.workingItem || !this.source) return;

    if(isMultiplayerGuest()){
      const chosen = this.slots.map((slot, i) => ({ slot: i, row: slot.upgradeRow }));
      const item = this.sourceId;
      // Everything goes back as it was; the host fits the parts and sends the result.
      this.cancelPanel();
      sendOrder(makeOrder(OrderKind.Upgrade, { item, value: this.category, data: packWork(UPGRADE_CHOICES, chosen) }));
      return;
    }

    this.source.item = this.workingItem;
    // Reserved components stay in the item; handed-back ones stay in the inventory.
    this.reservedComponents = [];
    this.returnedToInventory = [];
    this.finishUpgrading(this.workingItem);
  }

  /**
   * FinishUpgrading: the item goes back on the creature that wore it (to the
   * inventory when it can no longer equip it) or into the inventory, then the
   * item list picks the result up.
   */
  finishUpgrading(item: Item) {
    const source = this.source;
    if(item){
      if(source?.equipped && source.creature && source.equipSlot && canCreatureEquipItem(source.creature, item)){
        const wearer = source.creature;
        void Promise.resolve(wearer.equipItem(source.equipSlot, item)).then(() => storeCompanionGear(wearer));
      }else{
        if(GameState.InventoryManager.inventory.indexOf(item) < 0){
          GameState.InventoryManager.addItem(item);
        }
        const wearer = source?.equipped ? source.creature : undefined;
        const other = wearer && source.equipSlot === ModuleCreatureArmorSlot.RIGHTHAND
          ? wearer.GetItemInSlot(ModuleCreatureArmorSlot.LEFTHAND)
          : undefined;
        if(wearer && other){
          // With nothing left in the main hand, the other weapon moves over to it.
          const moved = this.takeOff(wearer, ModuleCreatureArmorSlot.LEFTHAND, other);
          void Promise.resolve(wearer.equipItem(ModuleCreatureArmorSlot.RIGHTHAND, moved)).then(() => storeCompanionGear(wearer));
        }else{
          storeCompanionGear(source?.creature);
        }
      }
    }
    this.close();
    this.onUpgradeFinished(item);
  }

  /** The screen that opened this one picks the finished item up. */
  onUpgradeFinished(item: Item) {
    GameState.MenuManager.MenuUpgradeItems?.onUpgradeFinished?.(item);
  }

  cancelPanel() {
    // Restore the original item, which a new colour crystal leaves aside.
    const original = this.source?.item;
    if(original){
      original.upgrades = this.originalUpgrades;
      for(let i = 0; i < 6; i++){
        original.setUpgradeSlot(i, this.originalSlots[i] ?? -1);
      }
      if(this.originalProperties) original.properties = [...this.originalProperties];
    }

    // Return reserved components.
    for(let i = 0; i < this.reservedComponents.length; i++){
      returnInventoryUnit(this.reservedComponents[i]);
    }
    this.reservedComponents = [];

    // Components handed back while editing are in the restored item again.
    for(let i = 0; i < this.returnedToInventory.length; i++){
      const stock = findInventoryItemByTag(this.returnedToInventory[i].getTag?.() || '');
      if(stock) reserveInventoryUnit(stock);
    }
    this.returnedToInventory = [];

    // Put the original item back.
    this.finishUpgrading(original);
  }

  close() {
    this.showingComponentList = false;
    this.selectedSlotIndex = -1;
    this.componentChoices = [];
    super.close();
  }

  /** X builds the item with the chosen upgrades. */
  triggerControllerXPress() {
    if(this.BTN_ASSEMBLE?.isVisible()) this.BTN_ASSEMBLE.click();
  }


  /** Pad button symbols drawn on this menu's controls. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'x', this.BTN_ASSEMBLE);
    return glyphs;
  }

}
