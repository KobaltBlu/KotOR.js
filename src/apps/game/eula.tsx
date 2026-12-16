import React from "react";

export const EULA_VERSION = '1.1.0';
export const EULA_DATE = '2026-12-16';

export const EULA = () => {
  return (
    <div className="eula">
      <h2>Welcome to KotOR.js</h2>
      <p>
        <sub><i>Version {EULA_VERSION} &middot; {EULA_DATE}</i></sub>
      </p>

      <p>
        KotOR.js is an independent, open-source reimplementation of the Odyssey Engine,
        created to preserve and extend the accessibility of Knights of the Old Republic
        and its sequel on modern platforms.
      </p>
      <p>
        Developed by the community, the project provides a new foundation for
        experiencing, studying, and modding these games.
      </p>

      <h3>Original Game Files</h3>
      <p>
        KotOR.js is a replacement game engine, not a distribution of the original games.
        Playing either title requires a lawfully obtained copy of the corresponding game.
        No proprietary game assets are included with KotOR.js.
      </p>

      <h3>Development and Compatibility</h3>
      <p>
        KotOR.js remains under active development. Certain features may be incomplete,
        and differences in behavior, performance, and compatibility with the original
        games and third-party modifications may occur.
      </p>
      <p>
        Users are encouraged to maintain backups of their game installations, saved
        games, and modifications.
      </p>

      <h3>Open-Source License</h3>
      <p>
        KotOR.js is distributed under the{' '}
        <a
          href="https://github.com/KobaltBlu/KotOR.js/blob/master/LICENSE.md"
          target="_blank"
          rel="noopener noreferrer"
        >
          GNU General Public License v3
        </a>.
        The software is provided without warranty, subject to the terms and limitations
        outlined in that license.
      </p>

      <h3>Independence and Intellectual Property</h3>
      <p>
        KotOR.js is an independent community project and is not affiliated with or
        endorsed by the developers, publishers, or rights holders of the original games.
        All third-party intellectual property remains with its respective rights holders.
      </p>

      <h3>Community and Contributions</h3>
      <p>
        KotOR.js benefits from the knowledge, feedback, and contributions of its
        community. Bug reports, technical discoveries, and contributions are welcome and
        help shape the continued development of the project.
      </p>

      <p>Thank you for supporting the continued development of KotOR.js.</p>
    </div>
  );
};
