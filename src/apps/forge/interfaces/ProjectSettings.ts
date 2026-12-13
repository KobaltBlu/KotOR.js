import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ProjectType } from "@apps/forge/enum/ProjectType";
import type { NWScriptCompileTarget } from "@core/nwscript/compiler/NWScriptCompileTarget";

interface OpenFilesList extends Array<string> { }

interface ModuleEditorSettings {
  open: boolean;
}

export interface ProjectSettings {
  name: string;
  game: GameEngineType;
  type: ProjectType;
  module_editor: ModuleEditorSettings,
  open_files: OpenFilesList,
  /** NWScript compile target: `retail` (BioWare byte parity, default) or `enhanced` (compiler-bug fixes). */
  script_compile_target?: NWScriptCompileTarget,
}