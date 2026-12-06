// The info dialog — this model's stand-in for the reference's
// DialogPanel::Info (endless-sky/source/DialogPanel.cpp): a full-screen text
// panel with one [ ok ] button. The reference uses it for the mission visit
// dialogs (PlayerInfo.cpp:4950-4954), the blocked-mission messages
// (HandleBlockedMissions, :2718) and the deadline-failure messages
// (AdvanceDate, :940-949); so does this app, in the same three places.

import { createScreen, type Panel } from './Panel';

export interface DialogScreenOptions {
  // The dialog text. The reference's paragraphs are joined with line breaks;
  // a multi-paragraph array renders one <p> per paragraph.
  text: string | string[];
  // The header line (the reference's dialog title; empty hides it).
  title?: string;
  onOk: () => void;
}

export class DialogScreen implements Panel {
  readonly element: HTMLElement;
  private onOk: () => void;
  private closed = false;

  constructor(options: DialogScreenOptions) {
    this.element = createScreen('dialog-screen');
    this.onOk = options.onOk;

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

    const ok = document.createElement('button');
    ok.className = 'conversation-done dialog-ok';
    ok.textContent = '[ ok ]';
    ok.addEventListener('click', () => this.accept());
    inner.append(ok);

    this.element.append(inner);
  }

  private accept(): void {
    if (this.closed) return;
    this.closed = true;
    this.onOk();
  }

  mount(): void {
    // The app mounts the screen and plays the enter transition.
  }

  unmount(): void {}

  handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') {
      event.preventDefault();
      this.accept();
      return true;
    }
    return false;
  }
}