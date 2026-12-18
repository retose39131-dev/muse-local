declare module "@novnc/novnc" {
  export default class RFB extends EventTarget {
    constructor(
      target: HTMLElement | string,
      url: string,
      options?: Record<string, unknown>,
    );
    viewOnly: boolean;
    scaleViewport: boolean;
    resizeSession: boolean;
    focusOnClick: boolean;
    clipViewport: boolean;
    disconnect(): void;
    clipboardPasteFrom(text: string): void;
    sendKey(
      keysym: number,
      code: string | null,
      down: boolean,
    ): void;
  }
}
