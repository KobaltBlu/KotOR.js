import React from "react";
import { ForgeButton } from "@apps/forge/components/ui";
import { isPickCancelled, pickFile, writePickedFile, type PickedFileType } from "@apps/forge/helpers/pickedFile";
import { askConfirm, askText, notifyError, notifyInfo, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { deleteTemplate, freeTemplateName, keepTemplate, listTemplates, LONGEST_NAME, readTemplate, TEMPLATE_EXT, templateNamed, templateNameProblem, writeTemplate, type KeptTemplate } from "@apps/forge/spell-designer/templates";
import { openTemplate } from "@apps/forge/spell-designer/useTemplate";

const FILE: PickedFileType = { description: "Layer template", mime: "application/octet-stream", extension: `.${TEMPLATE_EXT}` };
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface ToolsProps {
  template: KeptTemplate;
  onRenamed: (template: KeptTemplate) => Promise<void>;
  onDeleted: () => Promise<void>;
}

/** What can be done with a template someone kept. */
export function TemplateTools({ template, onRenamed, onDeleted }: ToolsProps) {
  const { id, name } = template;
  const rename = async (): Promise<void> => {
    try {
      const all = await listTemplates();
      const typed = await askText({
        title: `Rename ${name}`, label: "Name", value: name, maxLength: LONGEST_NAME, confirmLabel: "Rename",
        problem: (value) => {
          const known = templateNamed(value, all);
          return templateNameProblem(value) ?? (known && known.id !== id ? `There is a template called ${known.name} already.` : undefined);
        },
      });
      if (typed === undefined || typed.trim() === name) return;
      await onRenamed(await keepTemplate({ ...template, name: typed.trim() }, id));
    } catch (e) {
      console.error("TemplateTools.rename", e);
      notifyError(`${name} could not be renamed. ${messageOf(e)}`);
    }
  };
  const save = async (): Promise<void> => {
    try {
      await writePickedFile(`${name.replace(/[^\w -]+/g, "_")}.${TEMPLATE_EXT}`, writeTemplate(template), FILE);
      notifySuccess(`${name} was exported.`);
    } catch (e) {
      if (isPickCancelled(e)) return;
      console.error("TemplateTools.save", e);
      notifyError(`${name} could not be exported. ${messageOf(e)}`);
    }
  };
  const remove = async (): Promise<void> => {
    try {
      if (!(await askConfirm({ title: `Delete ${name}?`, message: "It is gone for every project. Effects that have it stay as they are.", confirmLabel: "Delete", danger: true }))) return;
      await deleteTemplate(id);
      await onDeleted();
    } catch (e) {
      console.error("TemplateTools.remove", e);
      notifyError(`${name} could not be deleted. ${messageOf(e)}`);
    }
  };
  return (
    <div className="piece-gallery__template">
      <ForgeButton size="sm" onClick={() => void rename()}>Rename...</ForgeButton>
      <ForgeButton size="sm" title="A file to give to someone else, with its pictures in it" onClick={() => void save()}>Export...</ForgeButton>
      <ForgeButton size="sm" onClick={() => void remove()}>Delete...</ForgeButton>
    </div>
  );
}

const isEqual = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Take in a template's file that someone else made. */
export function ImportTemplate({ onImported }: { onImported: (template: KeptTemplate) => Promise<void> }) {
  const bringIn = async (): Promise<void> => {
    try {
      const file = await pickFile([FILE]);
      if (!file) return;
      const template = readTemplate(file.bytes);
      openTemplate(template);
      const all = await listTemplates();
      const known = templateNamed(template.name, all);
      if (known && isEqual(writeTemplate(known), writeTemplate(template))) {
        notifyInfo(`You have ${known.name} already.`);
        await onImported(known);
        return;
      }
      const kept = await keepTemplate({ ...template, name: freeTemplateName(template.name, all) });
      notifySuccess(known ? `There was another ${template.name}, so this one is called ${kept.name}.` : `${kept.name} was imported.`);
      await onImported(kept);
    } catch (e) {
      if (isPickCancelled(e)) return;
      console.error("ImportTemplate.bringIn", e);
      notifyError(`The file could not be imported. ${messageOf(e)}`);
    }
  };
  return <ForgeButton title="Add a template from a file to your own" onClick={() => void bringIn()}>Import Template...</ForgeButton>;
}
