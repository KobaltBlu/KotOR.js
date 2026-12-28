/**
 * Choose a module to unpack: one of the installed game's, or any archive on
 * the computer. The other archives of the module come along.
 *
 * @file ModuleArchivePicker.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useId, useState } from "react";
import { ForgeButton, ForgeInput } from "@apps/forge/components/ui";
import { ForgeCheckbox } from "@apps/forge/components/forge-checkbox/ForgeCheckbox";
import { ForgeFileSystem } from "@apps/forge/ForgeFileSystem";
import {
  companionFilenames,
  inspectModuleArchive,
  readCompanions,
  type ModuleArchivePreview,
  type NamedArchive,
} from "@apps/forge/helpers/importModuleArchive";
import { listInstalledModules, readInstalledArchive, type InstalledModule } from "@apps/forge/helpers/installedModules";
import { MODULE_ARCHIVE_EXTS, readPickedModuleArchive } from "@apps/forge/helpers/moduleArchivePicker";
import { useForgeHasGameData } from "@apps/forge/helpers/useForgeHasGameData";
import "@/apps/forge/components/modal/ModuleArchivePicker.scss";

export interface PickedModule extends NamedArchive {
  preview: ModuleArchivePreview;
  companions: Array<NamedArchive & { include: boolean }>;
}

export interface ModuleArchivePickerProps {
  value?: PickedModule;
  busy: boolean;
  onChange: (picked: PickedModule | undefined) => void;
}

function describe(preview: ModuleArchivePreview): string {
  const parts = [`${preview.resourceCount} file${preview.resourceCount === 1 ? "" : "s"}`];
  if (preview.entryArea) parts.push(`starts in ${preview.entryArea}`);
  if (!preview.hasModuleIfo) parts.push("no module.ifo");
  return parts.join(", ");
}

export function ModuleArchivePicker({ value, busy, onChange }: ModuleArchivePickerProps) {
  const hasGameData = useForgeHasGameData();
  const filterId = useId();
  const [modules, setModules] = useState<InstalledModule[]>();
  const [filter, setFilter] = useState("");
  const [reading, setReading] = useState("");
  const [error, setError] = useState("");
  const locked = busy || !!reading;

  useEffect(() => {
    if (!hasGameData) return;
    let gone = false;
    listInstalledModules()
      .then((found) => { if (!gone) setModules(found); })
      .catch((e) => {
        console.error("ModuleArchivePicker", e);
        if (!gone) setModules([]);
      });
    return () => { gone = true; };
  }, [hasGameData]);

  const take = async (name: string, read: () => Promise<{ main: NamedArchive; companions: NamedArchive[] } | undefined>) => {
    setError("");
    setReading(name);
    try {
      const found = await read();
      if (!found) return;
      const preview = await inspectModuleArchive(found.main.buffer, found.main.name);
      onChange({ ...found.main, preview, companions: found.companions.map((item) => ({ ...item, include: true })) });
    } catch (e) {
      console.error("ModuleArchivePicker", e);
      setError(`${name} can't be read as a module archive.`);
      onChange(undefined);
    } finally {
      setReading("");
    }
  };

  const takeInstalled = (module: InstalledModule) => take(module.file, async () => {
    const [main, ...companions] = await Promise.all([module.file, ...module.companions].map(readInstalledArchive));
    return { main, companions };
  });

  const takeFile = () => take("The file", async () => {
    const picked = await readPickedModuleArchive(await ForgeFileSystem.OpenFile({ ext: MODULE_ARCHIVE_EXTS }));
    return picked && { main: picked, companions: picked.path ? await readCompanions(picked.path) : [] };
  });

  const addCompanion = async () => {
    const picked = await readPickedModuleArchive(await ForgeFileSystem.OpenFile({ ext: ["rim", "erf"] }));
    if (picked && value) {
      onChange({ ...value, companions: [...value.companions.filter((item) => item.name !== picked.name), { ...picked, include: true }] });
    }
  };

  const query = filter.trim().toLowerCase();
  const shown = (modules ?? []).filter((module) => module.file.toLowerCase().includes(query));
  const missing = value && !value.preview.isCompanionRim
    ? companionFilenames(value.name).filter((name) => !value.companions.some((item) => item.name.toLowerCase() === name.toLowerCase()))
    : [];

  return (
    <div className="module-picker">
      {hasGameData ? (
        <>
          <label htmlFor={filterId}>Installed modules</label>
          <ForgeInput
            id={filterId}
            type="search"
            value={filter}
            placeholder="Filter by name, such as tar_m02"
            disabled={busy}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="module-picker__list" role="group" aria-label="Installed modules">
            {shown.map((module) => (
              <button
                key={module.file}
                type="button"
                className="module-picker__item"
                aria-pressed={value?.name === module.file}
                disabled={locked}
                onClick={() => { void takeInstalled(module); }}
              >
                <span>{module.file}</span>
                {module.companions.length ? <span className="module-picker__detail">+ {module.companions.join(", ")}</span> : null}
              </button>
            ))}
            {!modules ? <p className="module-picker__detail">Looking for modules...</p> : null}
            {modules && !shown.length ? (
              <p className="module-picker__detail">{modules.length ? "No module is named like that." : "The game's modules folder is empty."}</p>
            ) : null}
          </div>
        </>
      ) : null}
      <div className="module-picker__row">
        <ForgeButton onClick={() => { void takeFile(); }} disabled={locked}>Choose a File...</ForgeButton>
        <span aria-live="polite">
          {reading ? `Reading ${reading}...` : value ? <><strong>{value.name}</strong>: {describe(value.preview)}</> : "No module chosen"}
        </span>
      </div>
      {error ? <p className="module-picker__error" role="alert">{error}</p> : null}
      {value?.preview.warnings.map((warning) => <p key={warning} className="module-picker__detail">{warning}</p>)}
      {value?.companions.map((item) => (
        <ForgeCheckbox
          key={item.name}
          label={`Also unpack ${item.name}`}
          value={item.include}
          onChange={(include) => onChange({ ...value, companions: value.companions.map((other) => (other === item ? { ...item, include } : other)) })}
        />
      ))}
      {missing.length && !value?.companions.length ? (
        <div className="module-picker__row">
          <ForgeButton size="sm" onClick={() => { void addCompanion(); }} disabled={locked}>Add Another Archive...</ForgeButton>
          <span className="module-picker__detail">The rest of the module may be in {missing.join(" or ")}.</span>
        </div>
      ) : null}
    </div>
  );
}
