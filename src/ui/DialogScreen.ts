// The info dialog — this model's stand-in for the reference's DialogPanel
// (endless-sky/source/DialogPanel.cpp): a full-screen text panel with one
// [ ok ] button, or — with an onCancel — the confirm/cancel pair the
// reference's DialogPanel::CallFunctionIfOk shows (the mission abort confirm,
// MissionPanel.cpp KeyDown 'A': "Abort mission \"<name>\"?").
//
// The reference uses the info form for the mission visit dialogs
// (PlayerInfo.cpp:4950-4954), the blocked-mission messages
// (HandleBlockedMissions, :2718) and the deadline-failure messages
// (AdvanceDate, :940-949); so does this app, in the same places.

import { createScreen, type Panel } from './Panel';

export interface DialogScreenOptions {
  // The dialog text. The reference's paragraphs are joined with line breaks;
  // a multi-paragraph array renders one <p> per paragraph.
  text: string | string[];
  // The header line (the reference's dialog title; empty hides it).
  title?: string;
  onOk: () => void;
  // Present → the confirm form: a cancel button beside the ok, and Escape
  // cancels (the reference's confirm dialogs bind Escape to cancel). The
  // reference's mission-offer dialog (DialogPanel::MissionOfferDialog,
  // isMission = true) labels its pair "Accept" / "Decline" (DialogPanel.cpp:
  // 305, :311) — okLabel/cancelLabel carry those words; the defaults are the
  // info/confirm forms' "[ ok ]" / "[ cancel ]".
  okLabel?: string;
  cancelLabel?: string;
  onCancel?: () => void;
}

export class DialogScreen implements Panel {
  readonly element: HTMLElement;
  private onOk: () => void;
  private onCancel: (() => void) | null;
  private closed = false;

  constructor(options: DialogScreenOptions) {
    this.element = createScreen('dialog-screen');
    this.onOk = options.onOk;
    this.onCancel = options.onCancel ?? null;
    const okLabel = options.okLabel ?? '[ ok ]';
    const cancelLabel = options.cancelLabel ?? '[ cancel ]';

    const inner = document.createElement('div');
    inner.className = 'dialog-inner';

    if (options.title) {
      const header = document.createElement('div');
      header.className = 'dialog-title';
      header.textContent = options.title;
      inner.append(header);
    }

    const body = document.createElement('div');
    body.className = 'dialog-body';
    const paragraphs = Array.isArray(options.text) ? options.text : [options.text];
    for (const paragraph of paragraphs) {
      const p = document.createElement('p');
      p.textContent = paragraph;
      body.append(p);
    }
    inner.append(body);

    const buttons = document.createElement('div');
    buttons.className = 'dialog-buttons';
    if (this.onCancel) {
      const cancel = document.createElement('button');
      cancel.className = 'conversation-done dialog-cancel';
      cancel.textContent = cancelLabel;
      cancel.addEventListener('click', () => this.cancel());
      buttons.append(cancel);
    }
    const ok = document.createElement('button');
    ok.className = 'conversation-done dialog-ok';
    ok.textContent = okLabel;
    ok.addEventListener('click', () => this.accept());
    buttons.append(ok);
    inner.append(buttons);

    this.element.append(inner);
  }

  private accept(): void {
    if (this.closed) return;
    this.closed = true;
    this.onOk();
  }

  private cancel(): void {
    if (this.closed || !this.onCancel) return;
    this.closed = true;
    this.onCancel();
  }

  mount(): void {
    // The app mounts the screen and plays the enter transition.
  }

  unmount(): void {}

  handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.accept();
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (this.onCancel) this.cancel();
      else this.accept();
      return true;
    }
    return false;
  }
}