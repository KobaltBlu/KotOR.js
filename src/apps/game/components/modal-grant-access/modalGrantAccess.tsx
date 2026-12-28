import React from "react";
import { KotORModal } from "@apps/game/components/modal/modal";
import { useApp } from "@apps/game/context/AppContext";
import { ApplicationEnvironment } from "@apps/game/KotOR";
import GrantAccessModalContent from "@apps/common/components/grant-access/GrantAccessModalContent";
import * as KotOR from "@apps/game/KotOR";
import type { GameDirectoryAccess } from "@core/filesystem/handles/GameHandles";
import {
  getGameDirectoryAccess, getReconnectableGameDirectory, requestGameDirectoryReconnect, ReconnectableGameDirectory,
} from "@core/filesystem/gameDirectoryAccess";
import ReconnectGameFolderInfo from "@apps/common/components/grant-access/ReconnectGameFolderInfo";
import GameFolderStatus, { FolderStatus } from "@apps/common/components/grant-access/GameFolderStatus";
import GameFolderHelp from "@apps/common/components/grant-access/GameFolderHelp";
import type { GameFolderProblem } from "@core/filesystem/gameFolderCheck";
import { KOTOR_GAME_NAMES } from "@core/filesystem/gameDetection";
import { isVirtualGameHandle } from "@core/filesystem/handles/GameHandles";

/** Problems where "Where is my game folder?" helps, so it opens by itself. */
const FOLDER_HELP_PROBLEMS = new Set<GameFolderProblem['kind']>(['not-install', 'app-without-game', 'inside-install', 'several-installs', 'not-kotor', 'unavailable']);

export const ModalGrantAccess = () => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const [gameKey] = appContext.gameKey;

  const accessModes = React.useMemo<GameDirectoryAccess[]>(
    () => appState.env == ApplicationEnvironment.BROWSER ? KotOR.GameFileSystem.availableDirectoryAccess() : ['readwrite'],
    [appState.env],
  );
  const profile = appState.appProfile;
  const [access, setAccess] = React.useState<GameDirectoryAccess>(() => {
    const stored = getGameDirectoryAccess(profile);
    return accessModes.includes(stored) ? stored : (accessModes[0] ?? 'readwrite');
  });
  // A Firefox / Safari pick from an earlier session: only the folder name was kept.
  // Browsers with the native picker can store a folder, so they get the normal wording.
  const noNativePicker = accessModes.length === 1 && accessModes[0] === 'readonly';
  const reselectName = noNativePicker && profile?.directory_access === 'readonly' && !profile?.directory_handle
    ? String(profile?.directory_name || '') || undefined
    : undefined;

  // A remembered folder whose permission lapsed: offer one-click reconnect before the picker.
  const [reconnect, setReconnect] = React.useState<ReconnectableGameDirectory | undefined>();
  const [checkingReconnect, setCheckingReconnect] = React.useState(appState.env == ApplicationEnvironment.BROWSER);
  React.useEffect(() => {
    if(appState.env != ApplicationEnvironment.BROWSER) return;
    let live = true;
    getReconnectableGameDirectory(profile).then((target) => {
      if(!live) return;
      setReconnect(target);
      setCheckingReconnect(false);
    });
    return () => { live = false; };
  }, []);

  // What the modal says under its text: checking a picked folder, or what was wrong with it.
  const [status, setStatus] = React.useState<FolderStatus | undefined>(
    () => appState.folderProblem ? { problem: appState.folderProblem } : undefined,
  );
  const busy = !!status?.checking;

  /** Check and use a folder; leave the modal up with the reason when it can't be used. */
  const connectFolder = async (handle: FileSystemDirectoryHandle, mode: GameDirectoryAccess) => {
    setStatus({ checking: true });
    let problem: GameFolderProblem | undefined;
    try{
      problem = await appState.attachDirectoryHandle(handle, mode);
    }catch(e){
      console.error(e);
      problem = { kind: 'unavailable', folder: handle.name };
    }
    // On success the modal closes as the game starts loading.
    setStatus(problem ? { problem } : { checking: true });
  }

  const onReconnect = async () => {
    if(!reconnect || busy) return;
    const state = await requestGameDirectoryReconnect(reconnect);
    if(state !== 'granted'){
      console.log(`File System: reconnect ${state}`);
      setStatus({ problem: { kind: 'denied', folder: reconnect.name } });
      setReconnect(undefined);
      return;
    }
    KotOR.EventManager.FireEvent('grant-access.reconnect');
    await connectFolder(reconnect.handle, reconnect.access);
  }

  const onCancel = (e: React.MouseEvent<HTMLButtonElement>) => {
    KotOR.EventManager.FireEvent('grant-access.cancel');
    console.log("File System: access denied");
    alert("You must grant access to your local game directory to continue.");
    appState.quit();
  }

  const pickElectronFolder = async () => {
    let directory: string | undefined;
    try{
      directory = await(window as any).electron.locate_game_directory(appState.appProfile);
    }catch(e){
      console.error(e);
      setStatus({ problem: { kind: 'unavailable' } });
      return;
    }
    if(!directory) return;
    setStatus({ checking: true });
    const problem = await appState.attachDirectoryPath(directory);
    setStatus(problem ? { problem } : { checking: true });
  }

  const pickBrowserFolder = async () => {
    const pick = await KotOR.GameFileSystem.pickGameDirectory(access);
    if(pick.cancelled){
      // Leave the modal (and any earlier message) up so the player can try again.
      console.log("File System: no directory selected");
      return;
    }
    if(pick.problem){
      setStatus({ problem: pick.problem });
      return;
    }
    KotOR.EventManager.FireEvent('grant-access.grant');
    await connectFolder(pick.handle, access);
  }

  const onOk = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if(busy) return;
    console.log("File System: access granted");
    if(appState.env == ApplicationEnvironment.ELECTRON){
      await pickElectronFolder();
    }else if(appState.env == ApplicationEnvironment.BROWSER){
      await pickBrowserFolder();
    }
  }

  // The folder holds the other game: open that game with it instead.
  const switchTarget = status?.problem?.kind === 'other-game' ? appState.pendingGameSwitch : undefined;
  const switchAction = switchTarget && {
    // A Firefox / Safari pick can't survive the reload, so the player chooses it again there.
    label: isVirtualGameHandle(switchTarget.handle)
      ? `Open ${KOTOR_GAME_NAMES[switchTarget.game].short}`
      : `Open ${KOTOR_GAME_NAMES[switchTarget.game].short} with this folder`,
    onClick: () => { void appState.switchToOtherGame(); },
  };
  const statusView = <GameFolderStatus status={status} action={switchAction || undefined} />;

  const browserNoPicker = appState.env == ApplicationEnvironment.BROWSER && !accessModes.length;

  // Avoid flashing the picker wording while the stored folder's permission is checked.
  if(checkingReconnect) return null;

  if(reconnect){
    return (
      <KotORModal
        title="Reconnect Your Game"
        show={true}
        className="forge-style-modal grant-access-modal"
        step="folder"
        onCancel={onCancel}
        onOk={onReconnect}
        cancelText="QUIT"
        okText={busy ? "CHECKING…" : "RECONNECT"}
        okBusy={busy}
      >
        <ReconnectGameFolderInfo
          folderName={reconnect.name}
          readOnly={reconnect.access === 'readonly'}
          onChooseDifferent={() => {
            setAccess(reconnect.access);
            setReconnect(undefined);
          }}
        />
        {statusView}
      </KotORModal>
    );
  }

  return (
    <KotORModal 
      title="Connect Your Game"
      show={true}
      className="forge-style-modal grant-access-modal"
      step="folder"
      onCancel={onCancel}
      onOk={onOk}
      cancelText="QUIT"
      okText={busy ? "CHECKING…" : "SELECT GAME FOLDER"}
      okBusy={busy}
      enableOk={!browserNoPicker}
    >
      <GrantAccessModalContent
        gameKey={gameKey}
        accessModes={appState.env == ApplicationEnvironment.BROWSER ? accessModes : ['readwrite']}
        access={access}
        onAccessChange={setAccess}
        reselectName={reselectName}
      >
        {statusView}
        {!browserNoPicker && <GameFolderHelp gameKey={gameKey} defaultExpanded={!!status?.problem && FOLDER_HELP_PROBLEMS.has(status.problem.kind)} />}
      </GrantAccessModalContent>
    </KotORModal>
  );
};
