import React, { useEffect, useMemo, useState } from "react";
import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { WebAppWindow } from "@core/utility/WebAppWindow";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { PathDirectory } from "@core/filesystem/adapters/PathDirectory";
import { checkGameFolder } from "@core/filesystem/gameFolderCheck";
import { kotorGameFromKey } from "@core/filesystem/gameDetection";
import { useApp } from "@apps/launcher/context/AppContext";

export interface ProfileLaunchButtonsProps {
  profile: any
}

export const ProfileLaunchButtons = function(props: ProfileLaunchButtonsProps) {
  const profile = props.profile;
  const appContext = useApp();
  const [profileCategoriesValue, setProfileCategories] = appContext.profileCategories;
  const isForge = profile.name == "KotOR Forge";

  const [render, rerender] = useState(false);
  const [selectValue, setSelectValue] = useState<any>("js");
  const [forgeSelectValue, setForgeSelectValue] = useState<any>();
  const forgeCompatibleProfiles = useMemo(
    () => (profileCategoriesValue?.game?.profiles || []).filter((p: any) => p.isForgeCompatible),
    [profileCategoriesValue?.game?.profiles]
  );

  useEffect(() => {
    if (!isForge || !forgeCompatibleProfiles.length) return;
    if (forgeSelectValue == null || forgeSelectValue === "") {
      setForgeSelectValue(forgeCompatibleProfiles[0].key);
    }
  }, [isForge, forgeCompatibleProfiles, forgeSelectValue]);

  const isLocateRequired = (ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON && !!profile.locate_required) && !profile.directory

  const launchLabel = profile.category == 'game' ? 'PLAY' : 'OPEN';

  const hasExecutableSupport = (ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON && profile.executable) ? true: false;

  const onSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectValue(e.target.value);
  }

  const onForgeSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    console.log(e.target.value)
    setForgeSelectValue(e.target.value);
  }

  const onLocateClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    btnLocate();
  };

  const onLaunchClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    btnLaunch();
  };

  const btnLocate = () => {
    if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
      window.electron.locate_game_directory(profile).then( async (picked: string) => {
        console.log('directory', picked);
        if(picked){
          // The install may be inside the picked folder or a Mac .app. When it isn't
          // found, the game's own folder screen explains why.
          const check = await checkGameFolder(new PathDirectory(picked), kotorGameFromKey(profile.key));
          const directory = check.root?.path ?? picked;
          ConfigClient.set(`Profiles.${profile.key}.directory`, directory);
          profile.directory = directory;
          rerender(!render);
        }
      }).catch( (e: any) => {
        console.error(e);
      });
    }else{
      // let handle = await window.showDirectoryPicker({
      // mode: "readwrite"
      // });
      // if(handle){
      // if ((await handle.requestPermission({ mode: 'readwrite' })) === 'granted') {
      // ConfigClient.set(`Profiles.${profile.key}.directory_handle`, handle);
      // buildProfileElement(ConfigClient.get(`Profiles.${profile.key}`));
      // setLauncherOption(profile.key);
      // }
      // }
    }
  };

  const btnLaunch = () => {
    let clean_profile = Object.assign({}, profile);
    if(isForge){
      const effectiveGameKey = forgeSelectValue || forgeCompatibleProfiles[0]?.key;
      let clean_game_profile = Object.assign({}, forgeCompatibleProfiles.find( (p: any) => p.key == effectiveGameKey));
      if (!clean_game_profile?.key) return;
      if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
        clean_profile.key = clean_game_profile.key;
        window.electron.launchProfile(clean_profile);
      }else{
        WebAppWindow.launch(clean_profile.launch.path, clean_game_profile.key);
      }
    }else{
      if(hasExecutableSupport && selectValue == 'executable'){
        //TODO: Add EXE/APP Support
      }else{
        if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
          window.electron.launchProfile(clean_profile);
        }else{
          WebAppWindow.launch(clean_profile.launch.path, clean_profile.key);
        }
      }
    }
  };

  if(isLocateRequired){
    return (
      <div className="launch-btns">
        <a href="#" className="btn-launch locate" key="launch-btn-locate" onClick={onLocateClick}>LOCATE</a>
      </div>
    );
  }else{
    return (
      <>
        { hasExecutableSupport ?
          <div className="launch-select">
            <select className="select" onChange={onSelectChange} value={selectValue}>
              <option value="js">{profile.name} - JS</option>
              <option value="executable">{profile.name} - Disk</option>
            </select>
          </div> : isForge ? (
            <div className="launch-select">
              <select className="select" onChange={onForgeSelectChange} value={forgeSelectValue ?? forgeCompatibleProfiles[0]?.key ?? ""}>
                {forgeCompatibleProfiles.map((p: any, index: number) => {
                    return (
                      <option key={p.name} value={p.key}>{p.name}</option>
                    )
                  }
                )}
              </select>
            </div>
          ) : <></>
        }
        <div className="launch-btns">
          <a href="#" className="btn-launch" key="launch-btn-launch" onClick={onLaunchClick}>{launchLabel}</a>
        </div>
      </>  
    );
  }
};