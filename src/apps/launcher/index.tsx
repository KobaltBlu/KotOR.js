// First, so the browser's one-time install offer is never missed.
import "@apps/launcher/installPrompt";
import React, { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom/client";
import "@/apps/launcher/app.scss";
import { AppProvider, useApp } from "@apps/launcher/context/AppContext";

import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { CategoryMenuItem } from "@apps/launcher/components/CategoryMenuItem";
import { PlanetScene } from "@apps/launcher/components/PlanetScene";
import { StillBackdrop, useStillBackdrop } from "@apps/launcher/components/StillBackdrop";
import { ProfileTabContent } from "@apps/launcher/components/ProfileTabContent";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { WebAppOffline } from "@core/utility/WebAppOffline";
import { Launcher } from "@apps/launcher/context/Launcher";
import { CommunityTabContent } from "@apps/launcher/components/CommunityTabContent";
import DiscordWidget from "@apps/launcher/components/DiscordWidget";
import { InstallAppButton, UpdateNotice } from "@apps/launcher/components/WebAppStatus";
import { NeedKotorPanel } from "@apps/common/components/need-kotor/NeedKotorPanel";

(window as any).Launcher = Launcher;

(window as any).ConfigClient = ConfigClient;

ApplicationProfile.InitEnvironment();

const App = function() {
  const appContext = useApp();
  const [appReady, setAppReady] = useState<boolean>(false);

  const [selectedProfileValue, setSelectedProfile] = appContext.selectedProfile;
  const [profileCategoriesValue, setProfilesCategories] = appContext.profileCategories;
  const [backgroundImageValue, setBackgroundImage] = appContext.backgroundImage;
  const [discordWidgetOpen, setDiscordWidgetOpen] = appContext.discordWidgetOpen;
  const [profilesDrawerOpen, setProfilesDrawerOpen] = appContext.profilesDrawerOpen;
  const [showMenuTopRight, setShowMenuTopRight] = useState(ApplicationProfile.ENV != ApplicationEnvironment.BROWSER);

  const [selectedTab, setSelectedTab] = useState('apps');
  const stillBackdrop = useStillBackdrop();

  let tabRefs: React.RefObject<any>[] = Array(Object.values(profileCategoriesValue).reduce((acc, cat: any) => {
    return acc + cat.profiles.length;
  }, 0)).fill(0).map(i=> React.createRef());

  let resizeEndTimeout: ReturnType<typeof setTimeout>;
  const onResizeEnd = () => {
    console.log('end');
    ConfigClient.set(['Launcher', 'width'], window.outerWidth);
    ConfigClient.set(['Launcher', 'height'], window.outerHeight);
    console.log(tabRefs);
  };

  const onResize = () => {
    clearTimeout(resizeEndTimeout);
    resizeEndTimeout = setTimeout(onResizeEnd, 100);
  };

  // The saved choice only counts until something is selected. The click that
  // focuses the window can select a profile while the settings are being read,
  // and what they hold is then out of date.
  const reselectProfile = () => {
    setSelectedProfile((current: any) => Launcher.GetProfileByKey(
      current?.key ?? ConfigClient.get(['Launcher', 'selected_profile'], 'kotor')
    ));
  };

  const onFocus = () => {
    Launcher.InitProfiles().then( () => {
      setProfilesCategories(Launcher.AppCategories);
      reselectProfile();
      document.body.style.display = '';
      // getProfileByKey;
    })
  };

  const onFullscreenChange = (event: Event) => {
    console.log(document.fullscreenElement);
    console.log("FULL SCREEN CHANGE", event)
    if(document.fullscreenElement == null){
      if(event.target instanceof HTMLVideoElement){
        event.target.volume = 0;
        event.target.loop = true;
        if(event.target.currentTime == event.target.duration){
          event.target.currentTime = 0;
        }
        event.target.play();
      }
    }
  };

  useEffect(() => {
    console.log('sp', selectedProfileValue, tabRefs);

    if(!selectedProfileValue) return;
    if(!tabRefs[selectedProfileValue.id]?.current) return;

    tabRefs[selectedProfileValue.id].current.showTab();
  }, [selectedProfileValue])

  //on-mount
  useEffect(() => {
    console.log(tabRefs);
    window.addEventListener('resize', onResize);
    setShowMenuTopRight(!(ApplicationProfile.ENV == ApplicationEnvironment.BROWSER));
    Launcher.InitProfiles().then( () => {
      setProfilesCategories(Launcher.AppCategories);
      reselectProfile();
      document.body.style.display = '';
      tabRefs = Array(Object.values(Launcher.AppCategories).reduce((acc, cat: any) => {
        return acc + cat.profiles.length;
      }, 0)).fill(0).map(i=> React.createRef());
      console.log(tabRefs);
      setAppReady(true);
    })

    window.addEventListener('focus', onFocus);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    //on-unmount
    return () => {
      // console.log('destruct');
      window.removeEventListener('resize', onResize);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      clearTimeout(resizeEndTimeout);
    }
  }, []);

  useEffect(() => {
    // console.log('cat', appContext.profileCategories);
  }, [appContext.profileCategories])

  const onBtnMinimize = (e: React.MouseEvent<HTMLDivElement>) => {
    // e.preventDefault;
    if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
      window.electron.minimize();
    }
  }
  const onBtnMaximize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
      window.electron.maximize();
    }
  }
  const onBtnClose = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
      window.close();
    }
  }

  const onTabClicked = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const tabId = e.currentTarget.href.split('#').pop();
    if(!tabId){ return; }
    setSelectedTab(tabId);
    setProfilesDrawerOpen(false);
  }

  const onDiscordToggle = (e: React.MouseEvent<HTMLLIElement>) => {
    e.preventDefault();
    setProfilesDrawerOpen(false);
    setDiscordWidgetOpen(!discordWidgetOpen);
  }

  const onProfilesDrawerToggle = (e: React.MouseEvent<HTMLLIElement>) => {
    e.preventDefault();
    setDiscordWidgetOpen(false);
    setProfilesDrawerOpen(!profilesDrawerOpen);
  }

  const onProfilesDrawerBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setProfilesDrawerOpen(false);
  }

  return (
    <>
      <div id="container" className={`${appReady ? 'ready': ''} ${discordWidgetOpen ? 'discord_widget_open' : ''} ${profilesDrawerOpen ? 'profiles_drawer_open' : ''}`} style={{'backgroundImage': backgroundImageValue ? `url("${backgroundImageValue}")` : 'none'}}>
        {stillBackdrop
          ? <StillBackdrop page={selectedTab === 'community' || selectedTab === 'buy' ? selectedTab : selectedProfileValue?.scene} />
          : <PlanetScene scene={selectedProfileValue?.scene} />}
        <div className="launcher-menu">
          <h1 className="sr-only">KotOR.js Web Launcher</h1>
          <div className="launcher-menu-background"></div>
          <div className="menu-accent"><div className="inner"></div></div>
          <ul className="top-nav">
            {selectedTab === 'apps' && (
              <li
                className="tab-btn profiles-drawer-toggle"
                role="button"
                aria-label={profilesDrawerOpen ? "Hide apps menu" : "Show apps menu"}
                aria-expanded={profilesDrawerOpen}
                onClick={onProfilesDrawerToggle}
                title={profilesDrawerOpen ? "Hide apps menu" : "Show apps menu"}
              >
                <i className="fas fa-bars"></i>
              </li>
            )}
            <li className="tab-btn nav-logo"><img src="images/kotor-js-logo.png" alt="KotOR.js" /></li>
            <li className="tab-btn"><a href="#apps" onClick={onTabClicked}>Apps</a></li>
            <li className="tab-btn"><a href="#community" onClick={onTabClicked}>Community</a></li>
            <li className="tab-btn"><a href="#buy" onClick={onTabClicked}>Need KotOR?</a></li>
            <InstallAppButton />
            <li
              className="tab-btn discord-toggle"
              role="button"
              aria-label={discordWidgetOpen ? "Hide Discord" : "Show Discord"}
              onClick={onDiscordToggle}
              title={discordWidgetOpen ? "Hide Discord" : "Show Discord"}
            >
              <i className={`fab fa-discord ${discordWidgetOpen ? 'active' : ''}`}></i>
            </li>
          </ul>
          {showMenuTopRight && (
            <div id="launcher-menu-top-right" className="launcher-menu-top-right">
              <div className="launcher-min" role="button" aria-label="Minimize window" title="Minimize Window" onClick={onBtnMinimize}><i className="fas fa-window-minimize"></i></div>
              <div className="launcher-max" role="button" aria-label="Maximize window" title="Maximize Window" onClick={onBtnMaximize}><i className="far fa-clone"></i></div>
              <div className="launcher-close" role="button" aria-label="Close window" title="Close Window" onClick={onBtnClose}><i className="fas fa-times"></i></div>
            </div>
          )}
        </div>
        <div className="tab-host">
          {(selectedTab == 'apps' && <div className="tab selected">
            <h2 className="sr-only">Apps</h2>
            <div
              className="profiles-drawer-backdrop"
              aria-hidden={!profilesDrawerOpen}
              onClick={onProfilesDrawerBackdrop}
            ></div>
            <div className="launcher-options">
              {Object.values(profileCategoriesValue).map((category: any, i: number) => {
                return (
                  <CategoryMenuItem category={category} key={`cat-menu-item-${i}`}></CategoryMenuItem>
                )
              })}
            </div>
            <div className="launcher-contents">
              {Object.values(profileCategoriesValue).map((category: any, index: number) => {
                return (
                  category.profiles.map((profile: any, index: number) => {
                    return (
                      <ProfileTabContent ref={tabRefs[profile.id]} profile={profile} active={selectedProfileValue == profile ? true : false} key={`profile-content-item-${profile.id}`}></ProfileTabContent>
                    )
                  })
                )
              })}
            </div>
          </div>)}
          {(selectedTab == 'community' && <div className="tab selected">
            <h2 className="sr-only">Community</h2>
            <div className="launcher-contents full-width">
              <CommunityTabContent />
            </div>
          </div>)}
          {(selectedTab == 'buy' && <div className="tab selected">
            <h2 className="sr-only">Need KotOR?</h2>
            <div className="launcher-contents full-width">
              <div className="panel need-kotor-buy-panel">
                <NeedKotorPanel variant="full" />
              </div>
            </div>
          </div>)}
          <div className="version">{process.env.VERSION}</div>
          <UpdateNotice />
        </div>
        <DiscordWidget serverId="739590575359262792" />
      </div>
    </>
  );

}

window.addEventListener('load', () => {
  WebAppOffline.register({ applyUpdates: true });
});

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
( async () => {
  (window as any).launcherView = root.render(
    <React.StrictMode>
      <AppProvider>
        <App />
      </AppProvider>
    </React.StrictMode>
  );
})();
