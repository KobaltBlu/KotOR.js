/**
 * Draws Forge's notices and questions over the whole window.
 *
 * @file ForgeMessagesHost.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { FormEvent, useEffect, useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ForgeButton, ForgeDialog, ForgeInput } from "@apps/forge/components/ui";
import { ForgeMessages, Notice, Question } from "@apps/forge/messages/ForgeMessages";
import "@/apps/forge/components/shell/ForgeMessagesHost.scss";

const NOTICE_ICONS = {
  info: "fa-circle-info",
  success: "fa-circle-check",
  error: "fa-triangle-exclamation",
} as const;

function NoticeRow({ notice }: { notice: Notice }) {
  return (
    <div className={`forge-notice forge-notice--${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      <i className={`fa-solid ${NOTICE_ICONS[notice.kind]} forge-notice__icon`} aria-hidden="true" />
      <span className="forge-notice__text">{notice.text}</span>
      {notice.action ? (
        <button
          type="button"
          className="forge-notice__action"
          onClick={() => {
            ForgeMessages.dismiss(notice.id);
            void notice.action?.run();
          }}
        >
          {notice.action.label}
        </button>
      ) : null}
      <button type="button" className="forge-notice__close" aria-label="Dismiss" onClick={() => ForgeMessages.dismiss(notice.id)}>
        <i className="fa-solid fa-xmark" aria-hidden="true" />
      </button>
    </div>
  );
}

function QuestionDialog({ question }: { question: Question }) {
  const { input } = question;
  const inputId = useId();
  const [value, setValue] = useState(input?.value ?? "");
  const [touched, setTouched] = useState(false);
  const problem = input?.problem?.(value);
  const accept = question.choices[question.choices.length - 1];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!problem) question.answer(accept.id, value);
  };

  return (
    <ForgeDialog show size="sm" backdrop="static" className="forge-question" onHide={() => question.answer()}>
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>{question.title}</ForgeDialog.Title>
      </ForgeDialog.Header>
      <form className="forge-question__form" onSubmit={submit}>
        {question.message || input ? (
          <ForgeDialog.Body>
            {question.message ? <p className="forge-question__message">{question.message}</p> : null}
            {input ? (
              <>
                <label className="forge-question__label" htmlFor={inputId}>{input.label}</label>
                <ForgeInput
                  id={inputId}
                  value={value}
                  maxLength={input.maxLength}
                  data-autofocus
                  aria-invalid={touched && !!problem}
                  aria-describedby={`${inputId}-problem`}
                  onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.target.select()}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setTouched(true); setValue(e.target.value); }}
                />
                <p id={`${inputId}-problem`} className="forge-question__problem" role="alert">{touched ? problem : ""}</p>
              </>
            ) : null}
          </ForgeDialog.Body>
        ) : null}
        <ForgeDialog.Footer>
          {question.choices.map((choice) => (
            <ForgeButton
              key={choice.id}
              type={choice === accept ? "submit" : "button"}
              variant={choice.variant ?? "secondary"}
              data-autofocus={!input && choice === (accept.variant === "danger" ? question.choices[0] : accept) ? "" : undefined}
              disabled={choice === accept && touched && !!problem}
              onClick={choice === accept ? undefined : () => question.answer(choice.id)}
            >
              {choice.label}
            </ForgeButton>
          ))}
        </ForgeDialog.Footer>
      </form>
    </ForgeDialog>
  );
}

export function ForgeMessagesHost() {
  const notices = useSyncExternalStore(ForgeMessages.subscribe, ForgeMessages.getNotices);
  const question = useSyncExternalStore(ForgeMessages.subscribe, ForgeMessages.getQuestion);
  useEffect(() => ForgeMessages.attachHost(), []);

  return (
    <>
      {createPortal(
        <div className="forge-notices">
          {notices.map((notice) => <NoticeRow key={notice.id} notice={notice} />)}
        </div>,
        document.body,
      )}
      {question ? <QuestionDialog key={question.id} question={question} /> : null}
    </>
  );
}
