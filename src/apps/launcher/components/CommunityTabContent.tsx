import React, { useCallback, useState } from "react";
import { useApp } from "@apps/launcher/context/AppContext";
import { LightboxComponent } from "@apps/launcher/components/LightboxComponenet";

const LINKS = [
  { name: 'KotOR.js GitHub', url: 'https://github.com/KobaltBlu/KotOR.js', icon: 'fa-brands fa-github' },
  { name: 'SWKotOR.net', url: 'https://swkotor.net', icon: 'fa-solid fa-globe' },
  { name: 'YouTube Channel', url: 'https://www.youtube.com/@KotORjs', icon: 'fa-brands fa-youtube' },
  { name: 'Deadly Stream Forum', url: 'https://deadlystream.com', icon: 'fa-solid fa-globe' },
  { name: 'Discord', url: 'https://discord.com/invite/QxjqVAuN8T', icon: 'fa-brands fa-discord' },
];

export const CommunityTabContent = function(){
  const [videos] = useApp().videos;
  const [videoId, setVideoId] = useState<string>("");

  const onLightboxClose = useCallback(() => setVideoId(""), []);

  return (
    <div id="community">
      <div className="panel">
        <section>
          <h3 className="title">Helpful Links</h3>
          <ul className="link-list">
            {LINKS.map((link) => (
              <li key={link.url}><a href={link.url} target="_new"><i className={link.icon} aria-hidden></i>{link.name}</a></li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="title">Latest Videos</h3>
          <ul className="video-grid">
            {videos.map((video: any) => (
              <li key={video.id}>
                <button type="button" onClick={() => setVideoId(video.id)}>
                  <span className="thumbnail"><img src={video.thumbnail} alt="" loading="lazy" /></span>
                  {video.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <LightboxComponent active={!!videoId} onClose={onLightboxClose} type="ytvideo" src={videoId} />
    </div>
  );
};
