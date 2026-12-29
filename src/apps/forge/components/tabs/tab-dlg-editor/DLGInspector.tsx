import React, { useEffect, useId, useRef, useState } from "react";
import { CExoLocStringEditor } from "@apps/forge/components/cexolocstring-editor";
import { useFieldLabel } from "@apps/forge/helpers/useFieldLabel";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { InfoBubble } from "@apps/forge/components/info-bubble/InfoBubble";
import { ResRefInput } from "@apps/forge/components/resref-input/ResRefInput";
import { ScriptResRefInput } from "@apps/forge/components/script-resref-input/ScriptResRefInput";
import { ForgeButton, ForgeColorField, ForgeInput, ForgeNumberField, ForgeSelect, ForgeTwoDAIndexField } from "@apps/forge/components/ui";
import { fitNumber } from "@apps/forge/helpers/gffForm";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { formatDlgNodeLine } from "@apps/forge/dlg/dlgLocString";
import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import { dialogNames } from "@apps/forge/dlg/dlgNames";
import { DLG_HELP } from "@apps/forge/dlg/dlgInspectorHelp";
import { DLG_DELAY_UNSET, type ForgeDLGLink, type ForgeDLGNode, type ForgeDLGScriptParams } from "@apps/forge/dlg/ForgeDLGTypes";
import {
  cameraAnimationHint,
  dialogAnimationRowIndex,
  dialogAnimationStoreValue,
} from "@apps/forge/helpers/twoDAIndexOptions";
import { findQuest, loadJournalQuests, type JournalQuest } from "@apps/forge/helpers/journalQuests";
import { TabDLGEditorState } from "@apps/forge/states/tabs/TabDLGEditorState";

/**
 * Node and conversation inspector for the DLG editor.
 *
 * @file DLGInspector.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const CAMERA_ANGLES = [
  "Random",
  "Speaker",
  "Over-the-shoulder",
  "Two-shot",
  "Animated",
  "Focus / hold",
  "Placeable",
];

const FADE_TYPES = [
  { value: 0, label: "0 · None" },
  { value: 1, label: "1 · Instant out" },
  { value: 2, label: "2 · Instant in" },
  { value: 3, label: "3 · Timed in" },
  { value: 4, label: "4 · Timed out" },
];

const CAM_VID_SENTINELS = [
  { value: -1, label: "None / inherit" },
  { value: -2, label: "Disable" },
];

const PLOT_SENTINELS = [{ value: -1, label: "None" }];
const ALIEN_VO_SENTINELS = [{ value: 0, label: "None" }];

function FieldRow(props: { label: string; info?: string; stacked?: boolean; children: React.ReactNode }) {
  const { labelRef, fieldRef } = useFieldLabel();
  const label = props.info ? (
    <InfoBubble content={props.info} position="right" maxWidth={360}>
      <label ref={labelRef} className="dlg-field__label dlg-field__label--help">{props.label}</label>
    </InfoBubble>
  ) : (
    <label ref={labelRef} className="dlg-field__label">{props.label}</label>
  );
  return (
    <div className={props.stacked ? "dlg-field dlg-field--stack" : "dlg-field"}>
      {label}
      <div ref={fieldRef} className="dlg-field__ctrl">{props.children}</div>
    </div>
  );
}

function NumInput(props: { value: number; onChange: (n: number) => void; step?: number; unsigned?: boolean; list?: string }) {
  const type = (props.step ?? 1) < 1 ? GFFDataType.FLOAT : props.unsigned ? GFFDataType.DWORD : GFFDataType.INT;
  return (
    <ForgeNumberField
      className="forge-input"
      step={String(props.step ?? 1)}
      list={props.list}
      value={props.value}
      onCommit={(n) => props.onChange(fitNumber(type, n))}
    />
  );
}

function TextInput(props: { value: string; onChange: (s: string) => void; maxLength?: number }) {
  return (
    <ForgeInput
      type="text"
      maxLength={props.maxLength}
      value={props.value || ""}
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

/** A tag, with those the dialog already has to pick from. */
function NameInput(props: { dlg: ForgeDLG; value: string; onChange: (s: string) => void }) {
  const listId = useId();
  return (
    <>
      <ForgeInput type="text" list={listId} value={props.value || ""} onChange={(e) => props.onChange(e.target.value)} />
      <datalist id={listId}>
        {dialogNames(props.dlg, props.value).map((name) => <option key={name} value={name} />)}
      </datalist>
    </>
  );
}

function QuestFields(props: {
  quest: string;
  entry: number;
  onQuest: (quest: string) => void;
  onEntry: (entry: number) => void;
}) {
  const listId = useId();
  const [quests, setQuests] = useState<JournalQuest[] | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    void loadJournalQuests().then((found) => { if (!gone) setQuests(found); });
    return () => { gone = true; };
  }, []);
  const quest = findQuest(quests ?? [], props.quest);
  const entry = quest?.entries.find(({ id }) => id === props.entry);
  const unknown = !!quests?.length && !!props.quest.trim();
  return (
    <>
      <FieldRow label="Quest" info={DLG_HELP.quest}>
        <div className="dlg-unset-number">
          <ForgeInput type="text" list={`${listId}-quests`} value={props.quest} onChange={(e) => props.onQuest(e.target.value)} />
          {quest?.name ? <span className="dlg-field__hint">{quest.name}</span> : null}
          {unknown && !quest ? <span className="dlg-field__hint">Not in the journal</span> : null}
          <datalist id={`${listId}-quests`}>
            {quests?.map(({ tag, name }) => <option key={tag} value={tag}>{name}</option>)}
          </datalist>
        </div>
      </FieldRow>
      <FieldRow label="QuestEntry" info={DLG_HELP.questEntry}>
        <div className="dlg-unset-number">
          <NumInput unsigned list={`${listId}-entries`} value={props.entry} onChange={props.onEntry} />
          {entry?.text ? <span className="dlg-field__hint dlg-field__hint--text" title={entry.text}>{entry.text}</span> : null}
          {quest && !entry ? <span className="dlg-field__hint">Not a state of this quest</span> : null}
          <datalist id={`${listId}-entries`}>
            {quest?.entries.map(({ id, text }) => <option key={id} value={id}>{text.slice(0, 80)}</option>)}
          </datalist>
        </div>
      </FieldRow>
    </>
  );
}

function UnsetNumberField(props: {
  value: number;
  unset: number;
  unsetLabel: string;
  unsetInfo?: string;
  onChange: (n: number) => void;
  step?: number;
  unsigned?: boolean;
}) {
  const isUnset = props.value === props.unset;
  return (
    <div className="dlg-unset-number">
      <ForgeCheckbox
        label={props.unsetLabel}
        info={props.unsetInfo}
        value={isUnset}
        onChange={(v) => props.onChange(v ? props.unset : 0)}
      />
      {!isUnset ? (
        <NumInput
          value={props.value}
          step={props.step}
          unsigned={props.unsigned}
          onChange={props.onChange}
        />
      ) : null}
    </div>
  );
}

function ScriptParamsEditor(props: {
  label: string;
  params: ForgeDLGScriptParams;
  onChange: (next: ForgeDLGScriptParams) => void;
}) {
  const p = props.params;
  const set = (partial: Partial<ForgeDLGScriptParams>) => props.onChange({ ...p, ...partial });
  return (
    <div className="dlg-params">
      <div className="dlg-params__title">{props.label}</div>
      <ForgeCheckbox label="Not (invert)" info={DLG_HELP.paramNot} value={!!p.not} onChange={(v) => set({ not: v ? 1 : 0 })} />
      <FieldRow label="Param1" info={DLG_HELP.paramN}><NumInput value={p.param1} onChange={(n) => set({ param1: n })} /></FieldRow>
      <FieldRow label="Param2" info={DLG_HELP.paramN}><NumInput value={p.param2} onChange={(n) => set({ param2: n })} /></FieldRow>
      <FieldRow label="Param3" info={DLG_HELP.paramN}><NumInput value={p.param3} onChange={(n) => set({ param3: n })} /></FieldRow>
      <FieldRow label="Param4" info={DLG_HELP.paramN}><NumInput value={p.param4} onChange={(n) => set({ param4: n })} /></FieldRow>
      <FieldRow label="Param5" info={DLG_HELP.paramN}><NumInput value={p.param5} onChange={(n) => set({ param5: n })} /></FieldRow>
      <FieldRow label="String" info={DLG_HELP.paramString}><TextInput value={p.string} onChange={(s) => set({ string: s })} /></FieldRow>
    </div>
  );
}

function LinkEditor(props: {
  dlg: ForgeDLG;
  owner: ForgeDLGNode | "start";
  link: ForgeDLGLink;
  showK2: boolean;
  tab: TabDLGEditorState;
  onRequestLink: (ownerId: string, linkId?: string) => void;
}) {
  const { dlg, link, showK2, tab } = props;
  const ownerId = props.owner === "start" ? "start" : props.owner.id;
  const target = dlg.getNode(link.targetId);
  return (
    <div className="dlg-link-card">
      <FieldRow label="Goes to" info={DLG_HELP.linkTarget}>
        <div className="dlg-link-card__head">
        <button
          type="button"
          className="dlg-link-card__target"
          title={target ? "Select this line" : undefined}
          disabled={!target}
          onClick={() => tab.select(link.targetId)}
        >
          {target
            ? `${dlg.lineName(target.id)} · ${formatDlgNodeLine(target, tab.textByNodeId) || (target.links.length ? "(continue)" : "(end)")}`
            : `Missing line ${link.unresolvedIndex ?? ""}`}
        </button>
        </div>
      </FieldRow>
      <div className="dlg-link-card__head">
        <ForgeButton type="button" size="sm" onClick={() => props.onRequestLink(ownerId, link.id)}>Change…</ForgeButton>
        <ForgeButton type="button" size="sm" title="Move up" aria-label="Move up" disabled={!dlg.canReorderLink(ownerId, link.id, -1)} onClick={() => tab.reorderLink(ownerId, link.id, -1)}>↑</ForgeButton>
        <ForgeButton type="button" size="sm" title="Move down" aria-label="Move down" disabled={!dlg.canReorderLink(ownerId, link.id, 1)} onClick={() => tab.reorderLink(ownerId, link.id, 1)}>↓</ForgeButton>
        <ForgeButton type="button" size="sm" onClick={() => tab.mutate(() => { dlg.removeLink(link.id); })}>Remove</ForgeButton>
      </div>
      <FieldRow label="Active" info={DLG_HELP.linkActive}>
        <ScriptResRefInput value={link.active} onChange={(e) => tab.mutate(() => { link.active = e.target.value; }, `${link.id}:active`)} />
      </FieldRow>
      <FieldRow label="Comment" info={DLG_HELP.linkComment}>
        <TextInput value={link.comment} onChange={(s) => tab.mutate(() => { link.comment = s; }, `${link.id}:comment`)} />
      </FieldRow>
      {showK2 ? (
        <>
          <FieldRow label="Active2" info={DLG_HELP.linkActive2}>
            <ScriptResRefInput value={link.active2} onChange={(e) => tab.mutate(() => { link.active2 = e.target.value; }, `${link.id}:active2`)} />
          </FieldRow>
          <FieldRow label="Logic" info={DLG_HELP.linkLogic}>
            <ForgeSelect value={link.logic} onChange={(e) => tab.mutate(() => { link.logic = Number(e.target.value); })}>
              <option value={0}>AND</option>
              <option value={1}>OR</option>
            </ForgeSelect>
          </FieldRow>
          <details className="dlg-details">
            <summary>Link params</summary>
            <ScriptParamsEditor
              label="Link params"
              params={link.params}
              onChange={(next) => tab.mutate(() => { link.params = next; }, `${link.id}:params`)}
            />
            <ScriptParamsEditor
              label="Link params 2"
              params={link.params2}
              onChange={(next) => tab.mutate(() => { link.params2 = next; }, `${link.id}:params2`)}
            />
          </details>
        </>
      ) : null}
    </div>
  );
}

function RootInspector(props: { tab: TabDLGEditorState; dlg: ForgeDLG; showK2: boolean }) {
  const { tab, dlg, showK2 } = props;
  const set = <K extends keyof ForgeDLG>(key: K, value: ForgeDLG[K]) => {
    tab.mutate((d) => { (d as ForgeDLG)[key] = value; }, `root:${key}`);
  };
  return (
    <div className="dlg-inspector-pane">
      <FieldRow label="Conversation type" info={DLG_HELP.conversationType}>
        <ForgeSelect value={dlg.conversationType} onChange={(e) => set("conversationType", Number(e.target.value))}>
          <option value={0}>Conversation</option>
          <option value={1}>Computer</option>
        </ForgeSelect>
      </FieldRow>
      <FieldRow label="Computer type" info={DLG_HELP.computerType}>
        <ForgeTwoDAIndexField
          table="comptypes"
          value={dlg.computerType}
          onChange={(n) => set("computerType", n)}
        />
      </FieldRow>
      <FieldRow label="VO_ID" info={DLG_HELP.voId}><TextInput value={dlg.voId} onChange={(s) => set("voId", s)} /></FieldRow>
      <FieldRow label="Camera model" info={DLG_HELP.cameraModel}>
        <ResRefInput kind="mdl" placeholder="Camera MDL" value={dlg.cameraModel} onChange={(e) => set("cameraModel", e.target.value)} />
      </FieldRow>
      <FieldRow label="End conversation" info={DLG_HELP.endConversation}>
        <ScriptResRefInput value={dlg.endConversation} onChange={(e) => set("endConversation", e.target.value)} />
      </FieldRow>
      <FieldRow label="End abort" info={DLG_HELP.endAbort}>
        <ScriptResRefInput value={dlg.endConverAbort} onChange={(e) => set("endConverAbort", e.target.value)} />
      </FieldRow>
      <FieldRow label="Ambient track" info={DLG_HELP.ambientTrack}>
        <ResRefInput kind="audio" placeholder="Stream music" value={dlg.ambientTrack} onChange={(e) => set("ambientTrack", e.target.value)} />
      </FieldRow>
      <ForgeCheckbox label="Skippable" info={DLG_HELP.skippable} value={!!dlg.skippable} onChange={(v) => set("skippable", v ? 1 : 0)} />
      <ForgeCheckbox label="Animated cut" info={DLG_HELP.animatedCut} value={!!dlg.animatedCut} onChange={(v) => set("animatedCut", v ? 1 : 0)} />
      <ForgeCheckbox label="Unequip items" info={DLG_HELP.unequipItems} value={!!dlg.unequipItems} onChange={(v) => set("unequipItems", v ? 1 : 0)} />
      <ForgeCheckbox label="Unequip head item" info={DLG_HELP.unequipHeadItem} value={!!dlg.unequipHeadItem} onChange={(v) => set("unequipHeadItem", v ? 1 : 0)} />
      <FieldRow label="DelayEntry" info={DLG_HELP.delayEntry}>
        <UnsetNumberField
          value={dlg.delayEntry}
          unset={DLG_DELAY_UNSET}
          unsetLabel="Use default"
          unsetInfo={DLG_HELP.delayUnset}
          unsigned
          onChange={(n) => set("delayEntry", n)}
        />
      </FieldRow>
      <FieldRow label="DelayReply" info={DLG_HELP.delayReply}>
        <UnsetNumberField
          value={dlg.delayReply}
          unset={DLG_DELAY_UNSET}
          unsetLabel="Use default"
          unsetInfo={DLG_HELP.delayUnset}
          unsigned
          onChange={(n) => set("delayReply", n)}
        />
      </FieldRow>
      {showK2 ? (
        <>
          <FieldRow label="AlienRaceOwner" info={DLG_HELP.alienRaceOwner}>
            <ForgeTwoDAIndexField
              table="alienvo"
              value={dlg.alienRaceOwner}
              sentinels={ALIEN_VO_SENTINELS}
              onChange={(n) => set("alienRaceOwner", n)}
            />
          </FieldRow>
          <FieldRow label="PostProcOwner" info={DLG_HELP.postProcOwner}><NumInput value={dlg.postProcOwner} onChange={(n) => set("postProcOwner", n)} /></FieldRow>
          <ForgeCheckbox label="RecordNoVO" info={DLG_HELP.recordNoVO} value={!!dlg.recordNoVO} onChange={(v) => set("recordNoVO", v ? 1 : 0)} />
        </>
      ) : null}
      <ForgeCheckbox label="OldHitCheck" info={DLG_HELP.oldHitCheck} value={!!dlg.oldHitCheck} onChange={(v) => set("oldHitCheck", v ? 1 : 0)} />
      <div className="dlg-params__title">Stunt actors</div>
      {dlg.stuntList.map((stunt, i) => (
        <div key={i} className="dlg-stunt-card">
          <FieldRow label="Participant" info={DLG_HELP.stuntParticipant}>
            <NameInput dlg={dlg} value={stunt.participant} onChange={(s) => tab.mutate(() => { dlg.stuntList[i].participant = s; }, `stunt:${i}:participant`)} />
          </FieldRow>
          <FieldRow label="Stunt model" info={DLG_HELP.stuntModel}>
            <ResRefInput kind="mdl" placeholder="Stunt MDL" value={stunt.stuntModel} onChange={(e) => tab.mutate(() => { dlg.stuntList[i].stuntModel = e.target.value; }, `stunt:${i}:stuntModel`)} />
          </FieldRow>
          <ForgeButton type="button" size="sm" onClick={() => tab.mutate(() => { dlg.stuntList.splice(i, 1); })}>Remove</ForgeButton>
        </div>
      ))}
      <ForgeButton type="button" size="sm" onClick={() => tab.mutate(() => { dlg.stuntList.push({ participant: "", stuntModel: "" }); })}>
        Add stunt
      </ForgeButton>
    </div>
  );
}

/** What is selected, and the way back to what was. */
function InspectorBanner(props: { tab: TabDLGEditorState; children: React.ReactNode }) {
  const { tab } = props;
  return (
    <div className="dlg-inspector__banner">
      <span className="dlg-inspector__title">{props.children}</span>
      <ForgeButton type="button" size="sm" title="Back (Alt+Left)" aria-label="Back to the line selected before" disabled={!tab.canStep(-1)} onClick={() => tab.step(-1)}>
        <i className="fa-solid fa-arrow-left" aria-hidden />
      </ForgeButton>
      <ForgeButton type="button" size="sm" title="Forward (Alt+Right)" aria-label="Forward again" disabled={!tab.canStep(1)} onClick={() => tab.step(1)}>
        <i className="fa-solid fa-arrow-right" aria-hidden />
      </ForgeButton>
    </div>
  );
}

function InspectorTabs(props: {
  tabs: Array<{ id: string; label: string }>;
  value: string;
  onChange: (id: string) => void;
}) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const at = props.tabs.findIndex(({ id }) => id === props.value);
    const next = (at + by + props.tabs.length) % props.tabs.length;
    props.onChange(props.tabs[next].id);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className="dlg-inspector__tabs" role="tablist" aria-label="Details" onKeyDown={onKeyDown}>
      {props.tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={props.value === tab.id}
          tabIndex={props.value === tab.id ? 0 : -1}
          className={`dlg-inspector__tab${props.value === tab.id ? " is-active" : ""}`}
          onClick={() => props.onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function NodeInspector(props: {
  tab: TabDLGEditorState;
  dlg: ForgeDLG;
  node: ForgeDLGNode;
  showK2: boolean;
  onRequestLink: (ownerId: string, linkId?: string) => void;
}) {
  const { tab, dlg, node, showK2 } = props;
  const [pane, setPane] = useState<"line" | "links" | "scripts" | "stage">("line");
  const paneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tab.wantsTextFocus) return;
    if (pane !== "line") {
      setPane("line");
      return;
    }
    tab.wantsTextFocus = false;
    paneRef.current?.querySelector("textarea")?.focus();
  });
  const patch = (fn: (n: ForgeDLGNode) => void, field?: string) =>
    tab.mutate(() => fn(node), field && `${node.id}:${field}`);
  const waitBits: Array<{ bit: number; label: string; info: string }> = [
    { bit: 0x01, label: "Wait camera", info: DLG_HELP.waitCamera },
    { bit: 0x02, label: "Wait VO", info: DLG_HELP.waitVO },
    { bit: 0x04, label: "Wait anim", info: DLG_HELP.waitAnim },
    { bit: 0x08, label: "Wait fade", info: DLG_HELP.waitFade },
    { bit: 0x10, label: "Explicit delay", info: DLG_HELP.waitExplicitDelay },
  ];

  return (
    <>
      <InspectorTabs
        tabs={[
          { id: "line", label: "Line" },
          { id: "links", label: "Links" },
          { id: "scripts", label: "Scripts" },
          { id: "stage", label: "Stage" },
        ]}
        value={pane}
        onChange={(id) => setPane(id as typeof pane)}
      />
      <div className="dlg-inspector__body" role="tabpanel" ref={paneRef}>
        {pane === "line" ? (
          <div className="dlg-inspector-pane">
            <FieldRow label="Line text" info={DLG_HELP.text} stacked>
              <CExoLocStringEditor
                value={node.text}
                preview={tab.textByNodeId.get(node.id)}
                onChange={(value) => patch((n) => { n.text = value; }, "text")}
              />
            </FieldRow>
            <FieldRow label="Speaker" info={DLG_HELP.speaker}><NameInput dlg={dlg} value={node.speaker} onChange={(s) => patch((n) => { n.speaker = s; }, "speaker")} /></FieldRow>
            <FieldRow label="Listener" info={DLG_HELP.listener}><NameInput dlg={dlg} value={node.listener} onChange={(s) => patch((n) => { n.listener = s; }, "listener")} /></FieldRow>
            <FieldRow label="Comment" info={DLG_HELP.comment}><TextInput value={node.comment} onChange={(s) => patch((n) => { n.comment = s; }, "comment")} /></FieldRow>
            <ForgeCheckbox label="Unskippable" info={DLG_HELP.unskippable} value={!!node.nodeUnskippable} onChange={(v) => patch((n) => { n.nodeUnskippable = v ? 1 : 0; })} />
            <div className="dlg-params__title">Voice / sound</div>
            <FieldRow label="VO_ResRef" info={DLG_HELP.voResRef}>
              <ResRefInput playable kind="wav" placeholder="VO wav" value={node.voResRef} onChange={(e) => patch((n) => { n.voResRef = e.target.value; }, "voResRef")} />
            </FieldRow>
            <FieldRow label="Sound" info={DLG_HELP.sound}>
              <ResRefInput playable kind="wav" placeholder="Sound wav" value={node.sound} onChange={(e) => patch((n) => { n.sound = e.target.value; }, "sound")} />
            </FieldRow>
            {showK2 ? (
              <>
                <FieldRow label="Emotion" info={DLG_HELP.emotion}>
                  <ForgeTwoDAIndexField
                    table="emotion"
                    value={node.emotion}
                    onChange={(n) => patch((item) => { item.emotion = n; }, "emotion")}
                  />
                </FieldRow>
                <FieldRow label="AlienRaceNode" info={DLG_HELP.alienRaceNode}>
                  <ForgeTwoDAIndexField
                    table="alienvo"
                    value={node.alienRaceNode}
                    sentinels={ALIEN_VO_SENTINELS}
                    onChange={(n) => patch((item) => { item.alienRaceNode = n; }, "alienRaceNode")}
                  />
                </FieldRow>
                <FieldRow label="FacialAnim" info={DLG_HELP.facialAnim}><NumInput value={node.facialAnimation} onChange={(n) => patch((item) => { item.facialAnimation = n; }, "facialAnimation")} /></FieldRow>
                <ForgeCheckbox label="RecordVO" info={DLG_HELP.recordVO} value={!!node.recordVO} onChange={(v) => patch((n) => { n.recordVO = v ? 1 : 0; })} />
                <ForgeCheckbox label="RecordNoVO override" info={DLG_HELP.recordNoVOOverride} value={!!node.recordNoVOOverride} onChange={(v) => patch((n) => { n.recordNoVOOverride = v ? 1 : 0; })} />
                <ForgeCheckbox label="VO text changed" info={DLG_HELP.voTextChanged} value={!!node.voTextChanged} onChange={(v) => patch((n) => { n.voTextChanged = v ? 1 : 0; })} />
              </>
            ) : null}
          </div>
        ) : null}
        {pane === "links" ? (
          <div className="dlg-inspector-pane">
            {node.links.map((link) => (
              <LinkEditor key={link.id} tab={tab} dlg={dlg} owner={node} link={link} showK2={showK2} onRequestLink={props.onRequestLink} />
            ))}
            <div className="dlg-link-card__head">
              <ForgeButton type="button" size="sm" title="Ctrl+Enter" onClick={() => tab.addLineUnder(node.id)}>
                {node.kind === "entry" ? "Add reply" : "Add entry"}
              </ForgeButton>
              <ForgeButton type="button" size="sm" onClick={() => props.onRequestLink(node.id)}>Link existing…</ForgeButton>
            </div>
          </div>
        ) : null}
        {pane === "scripts" ? (
          <div className="dlg-inspector-pane">
            <FieldRow label="Script" info={DLG_HELP.script}>
              <ScriptResRefInput value={node.script} onChange={(e) => patch((n) => { n.script = e.target.value; }, "script")} />
            </FieldRow>
            {showK2 ? (
              <>
                <details className="dlg-details">
                  <summary>Action params</summary>
                  <ScriptParamsEditor label="Action params" params={node.scriptParams} onChange={(next) => patch((n) => { n.scriptParams = next; }, "scriptParams")} />
                </details>
                <FieldRow label="Script2" info={DLG_HELP.script2}>
                  <ScriptResRefInput value={node.script2} onChange={(e) => patch((n) => { n.script2 = e.target.value; }, "script2")} />
                </FieldRow>
                <details className="dlg-details">
                  <summary>Action params 2</summary>
                  <ScriptParamsEditor label="Action params 2" params={node.script2Params} onChange={(next) => patch((n) => { n.script2Params = next; }, "script2Params")} />
                </details>
              </>
            ) : null}
          </div>
        ) : null}
        {pane === "stage" ? (
          <div className="dlg-inspector-pane">
            <div className="dlg-params__title">Camera</div>
            <FieldRow label="Angle" info={DLG_HELP.cameraAngle}>
              <ForgeSelect value={node.cameraAngle} onChange={(e) => patch((n) => { n.cameraAngle = Number(e.target.value); }, "cameraAngle")}>
                {CAMERA_ANGLES.map((label, i) => (
                  <option key={label} value={i}>{i} · {label}</option>
                ))}
              </ForgeSelect>
            </FieldRow>
            <FieldRow label="CameraID" info={DLG_HELP.cameraID}>
              <NumInput value={node.cameraID} onChange={(n) => patch((item) => { item.cameraID = n; }, "cameraID")} />
            </FieldRow>
            <FieldRow label="CameraAnimation" info={DLG_HELP.cameraAnimation}>
              <div className="dlg-unset-number">
                <NumInput value={node.cameraAnimation} onChange={(n) => patch((item) => { item.cameraAnimation = n; }, "cameraAnimation")} />
                <span className="dlg-field__hint">{cameraAnimationHint(node.cameraAnimation)}</span>
              </div>
            </FieldRow>
            <FieldRow label="CamFieldOfView" info={DLG_HELP.camFieldOfView}>
              <UnsetNumberField
                value={node.camFieldOfView}
                unset={-1}
                unsetLabel="Default"
                unsetInfo={DLG_HELP.fovUnset}
                step={0.1}
                onChange={(n) => patch((item) => { item.camFieldOfView = n; }, "camFieldOfView")}
              />
            </FieldRow>
            <FieldRow label="CamVidEffect" info={DLG_HELP.camVidEffect}>
              <ForgeTwoDAIndexField
                table="videoeffects"
                value={node.camVidEffect}
                sentinels={CAM_VID_SENTINELS}
                onChange={(n) => patch((item) => { item.camVidEffect = n; }, "camVidEffect")}
              />
            </FieldRow>
            <div className="dlg-params__title">Animations</div>
            {node.animations.map((animRow, i) => (
              <div key={i} className="dlg-stunt-card">
                <FieldRow label="Animation" info={DLG_HELP.animation}>
                  <ForgeTwoDAIndexField
                    table="dialoganimations"
                    labelColumn="name"
                    value={dialogAnimationRowIndex(animRow.animation)}
                    onChange={(n) => patch((item) => {
                      item.animations[i].animation = dialogAnimationStoreValue(item.animations[i].animation, n);
                    })}
                  />
                </FieldRow>
                <FieldRow label="Participant" info={DLG_HELP.animParticipant}>
                  <div className="dlg-inline-row">
                    <NameInput dlg={dlg} value={animRow.participant} onChange={(s) => patch((item) => { item.animations[i].participant = s; }, `animation:${i}`)} />
                    <ForgeButton type="button" size="sm" onClick={() => patch((item) => { item.animations.splice(i, 1); })}>Remove</ForgeButton>
                  </div>
                </FieldRow>
              </div>
            ))}
            <ForgeButton type="button" size="sm" onClick={() => patch((n) => { n.animations.push({ animation: 0, participant: "" }); })}>
              Add animation
            </ForgeButton>
            <div className="dlg-params__title">Fade / delay</div>
            <FieldRow label="FadeType" info={DLG_HELP.fadeType}>
              <ForgeSelect value={node.fadeType} onChange={(e) => patch((item) => { item.fadeType = Number(e.target.value); }, "fadeType")}>
                {!FADE_TYPES.some((fade) => fade.value === node.fadeType) ? (
                  <option value={node.fadeType}>{node.fadeType} · (unknown)</option>
                ) : null}
                {FADE_TYPES.map((fade) => (
                  <option key={fade.value} value={fade.value}>{fade.label}</option>
                ))}
              </ForgeSelect>
            </FieldRow>
            <FieldRow label="FadeLength" info={DLG_HELP.fadeLength}><NumInput value={node.fadeLength} onChange={(n) => patch((item) => { item.fadeLength = n; }, "fadeLength")} step={0.01} /></FieldRow>
            <FieldRow label="FadeDelay" info={DLG_HELP.fadeDelay}><NumInput value={node.fadeDelay} onChange={(n) => patch((item) => { item.fadeDelay = n; }, "fadeDelay")} step={0.01} /></FieldRow>
            <FieldRow label="Fade color" info={DLG_HELP.fadeColor}>
              <ForgeColorField
                value={node.fadeColor}
                onChange={(rgb) => patch((item) => {
                  item.fadeColor.r = rgb.r;
                  item.fadeColor.g = rgb.g;
                  item.fadeColor.b = rgb.b;
                }, "fadeColor")}
              />
            </FieldRow>
            <FieldRow label="Delay" info={DLG_HELP.delay}>
              <UnsetNumberField
                value={node.delay}
                unset={DLG_DELAY_UNSET}
                unsetLabel="Use default"
                unsetInfo={DLG_HELP.delayUnset}
                unsigned
                onChange={(n) => patch((item) => { item.delay = n; }, "delay")}
              />
            </FieldRow>
            {waitBits.map((bit) => (
              <ForgeCheckbox
                key={bit.bit}
                label={bit.label}
                info={bit.info}
                value={!!(node.waitFlags & bit.bit)}
                onChange={(v) => patch((n) => {
                  n.waitFlags = v ? (n.waitFlags | bit.bit) : (n.waitFlags & ~bit.bit);
                })}
              />
            ))}
            <div className="dlg-params__title">Quest / plot</div>
            <QuestFields
              quest={node.quest}
              entry={node.questEntry}
              onQuest={(s) => patch((n) => { n.quest = s; }, "quest")}
              onEntry={(id) => patch((n) => { n.questEntry = id; }, "questEntry")}
            />
            <FieldRow label="PlotIndex" info={DLG_HELP.plotIndex}>
              <ForgeTwoDAIndexField
                table="plot"
                value={node.plotIndex}
                sentinels={PLOT_SENTINELS}
                onChange={(n) => patch((item) => { item.plotIndex = n; }, "plotIndex")}
              />
            </FieldRow>
            <FieldRow label="Plot XP %" info={DLG_HELP.plotXPPct}><NumInput value={node.plotXPPercentage} onChange={(n) => patch((item) => { item.plotXPPercentage = n; }, "plotXPPercentage")} step={0.01} /></FieldRow>
            {showK2 ? (
              <FieldRow label="PostProcNode" info={DLG_HELP.postProcNode}><NumInput value={node.postProcessNode} onChange={(n) => patch((item) => { item.postProcessNode = n; }, "postProcessNode")} /></FieldRow>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

export function DLGInspector(props: {
  tab: TabDLGEditorState;
  onRequestLink: (ownerId: string, linkId?: string) => void;
}) {
  const tab = props.tab;
  const dlg = tab.dlg;
  const showK2 = dlg.k2Present;
  const node = tab.selectedId && tab.selectedId !== "root" ? dlg.getNode(tab.selectedId) : undefined;
  const [rootPane, setRootPane] = useState<"settings" | "starts">("settings");

  if (!node) {
    return (
      <div className="dlg-inspector">
        <InspectorBanner tab={tab}>Conversation</InspectorBanner>
        <InspectorTabs
          tabs={[
            { id: "settings", label: "Settings" },
            { id: "starts", label: "Starts" },
          ]}
          value={rootPane}
          onChange={(id) => setRootPane(id as typeof rootPane)}
        />
        <div className="dlg-inspector__body" role="tabpanel">
          {rootPane === "settings" ? (
            <RootInspector tab={tab} dlg={dlg} showK2={showK2} />
          ) : (
            <div className="dlg-inspector-pane">
              {dlg.startingLinks.map((link) => (
                <LinkEditor key={link.id} tab={tab} dlg={dlg} owner="start" link={link} showK2={showK2} onRequestLink={props.onRequestLink} />
              ))}
              <div className="dlg-link-card__head">
                <ForgeButton type="button" size="sm" onClick={() => tab.addLineUnder("start")}>Add start</ForgeButton>
                <ForgeButton type="button" size="sm" onClick={() => props.onRequestLink("start")}>Link existing…</ForgeButton>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="dlg-inspector">
      <InspectorBanner tab={tab}>
        {node.kind === "entry" ? "Entry" : "Reply"} {dlg.lineName(node.id).slice(1)}
      </InspectorBanner>
      <NodeInspector tab={tab} dlg={dlg} node={node} showK2={showK2} onRequestLink={props.onRequestLink} />
    </div>
  );
}
